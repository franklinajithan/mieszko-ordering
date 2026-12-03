import "server-only";
import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { digestSessionToken, hashPassword, issueSessionToken, verifyPassword } from "./credentials";

export const verificationLock = 185241739;
const fallbackHash = ["scrypt-v1", "0".repeat(32), "0".repeat(64)].join("$");
const hour = 60 * 60;
export const sessionDurations = { standard: 8 * hour, remembered: 7 * 24 * hour };

export type Transaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Account = {
  id: string;
  username: string;
  display_name: string;
  must_change_password: boolean;
};
type PasswordAccount = Account & { password_hash: string; is_active: boolean };

export async function readSession(token?: string): Promise<(Account & { can_manage_users: boolean }) | null> {
  const digest = token && digestSessionToken(token);
  if (!digest) return null;
  const [account] = await getDb().execute<Account & { can_manage_users: boolean }>(sql`
    SELECT u.id, u.username, u.display_name, u.must_change_password,
      NOT u.must_change_password AND EXISTS (
        SELECT 1 FROM mrms_identity.user_roles r WHERE r.user_id = u.id AND r.role_code = 'super_admin'
      ) AS can_manage_users
    FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
    WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL
      AND s.expires_at > statement_timestamp() AND u.is_active
  `);
  return account ?? null;
}

async function issue(tx: Transaction, accountId: string, duration: number) {
  const { token, digest } = issueSessionToken();
  await tx.execute(sql`
    INSERT INTO mrms_identity.sessions (token_digest, user_id, expires_at)
    VALUES (${digest}, ${accountId}, clock_timestamp() + make_interval(secs => ${duration}))
  `);
  return { token, duration };
}

async function audit(tx: Transaction, user: string, event: string, client: string | null = null) {
  await tx.execute(sql`
    INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event, client_digest)
    VALUES (${user}, ${user}, ${event}, ${client})
  `);
}

function rateKeys(secret: string, username: string, network: string) {
  return {
    account: createHmac("sha256", secret).update("account:" + username).digest("hex"),
    network: createHmac("sha256", secret).update("network:" + network).digest("hex"),
  };
}

async function canVerify(tx: Transaction, keys: ReturnType<typeof rateKeys>, username: string) {
  const [counts] = await tx.execute<{ account: number; network: number }>(sql`
    SELECT
      (SELECT count(*)::int FROM mrms_identity.login_attempts
       WHERE account_digest = ${keys.account} AND outcome = 'failure'
         AND attempted_at > statement_timestamp() - interval '15 minutes'
         AND attempted_at > COALESCE(
           (SELECT login_unlocked_at FROM mrms_identity.users WHERE username = ${username}), '-infinity'
         )) AS account,
      (SELECT count(*)::int FROM mrms_identity.login_attempts
       WHERE network_digest = ${keys.network} AND outcome = 'failure'
         AND attempted_at > statement_timestamp() - interval '15 minutes') AS network
  `);
  return counts.account < 8 && counts.network < 40;
}

async function recordAttempt(tx: Transaction, keys: ReturnType<typeof rateKeys>, user: string | null, outcome: "success" | "failure") {
  await tx.execute(sql`
    INSERT INTO mrms_identity.login_attempts (user_id, account_digest, network_digest, outcome)
    VALUES (${user}, ${keys.account}, ${keys.network}, ${outcome})
  `);
}

export function signIn(username: string, password: string, remember: boolean, network: string, secret: string, existingToken?: string) {
  const keys = rateKeys(secret, username, network);
  return getDb().transaction(async tx => {
    const [lock] = await tx.execute<{ acquired: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${verificationLock}) AS acquired`);
    if (!lock.acquired || !await canVerify(tx, keys, username)) return "limited" as const;

    const [account] = await tx.execute<PasswordAccount>(sql`
      SELECT id, username, display_name, password_hash, is_active, must_change_password
      FROM mrms_identity.users WHERE username = ${username} FOR UPDATE
    `);
    const matches = await verifyPassword(password, account?.password_hash ?? fallbackHash);
    if (!account?.is_active || !matches) {
      await recordAttempt(tx, keys, account?.id ?? null, "failure");
      await tx.execute(sql`
        INSERT INTO mrms_identity.audit_log (subject_user_id, event, outcome, client_digest)
        VALUES (${account?.id ?? null}, 'login_failed', 'denied', ${keys.network})
      `);
      return "invalid" as const;
    }
    const existing = existingToken && digestSessionToken(existingToken);
    if (existing) await revoke(tx, existing, account.id);
    await recordAttempt(tx, keys, account.id, "success");
    await audit(tx, account.id, "session_started", keys.network);
    return issue(tx, account.id, remember ? sessionDurations.remembered : sessionDurations.standard);
  });
}

async function revoke(tx: Transaction, digest: string, user?: string) {
  return tx.execute<{ user_id: string }>(sql`
    UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp()
    WHERE token_digest = ${digest} AND revoked_at IS NULL
      ${user ? sql`AND user_id = ${user}` : sql``}
    RETURNING user_id
  `);
}

export async function signOut(token?: string) {
  const digest = token && digestSessionToken(token);
  if (!digest) return;
  await getDb().transaction(async tx => {
    const [session] = await revoke(tx, digest);
    if (session) await audit(tx, session.user_id, "session_ended");
  });
}

export async function changePassword(token: string, current: string, replacement: string, network: string, secret: string) {
  const digest = digestSessionToken(token);
  if (!digest) return "invalid" as const;
  return getDb().transaction(async tx => {
    const [lock] = await tx.execute<{ acquired: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${verificationLock}) AS acquired`);
    if (!lock.acquired) return "limited" as const;

    const [account] = await tx.execute<PasswordAccount>(sql`
      SELECT u.id, u.username, u.display_name, u.password_hash, u.is_active, u.must_change_password
      FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
      WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL
        AND s.expires_at > statement_timestamp() AND u.is_active
      FOR UPDATE OF u, s
    `);
    if (!account) return "invalid" as const;
    const keys = rateKeys(secret, account.username, network);
    if (!await canVerify(tx, keys, account.username)) return "limited" as const;
    if (!await verifyPassword(current, account.password_hash)) {
      await recordAttempt(tx, keys, account.id, "failure");
      return "invalid" as const;
    }
    const hash = await hashPassword(replacement);
    await tx.execute(sql`
      UPDATE mrms_identity.users
      SET password_hash = ${hash}, must_change_password = false, password_changed_at = clock_timestamp()
      WHERE id = ${account.id}
    `);
    await tx.execute(sql`
      UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp()
      WHERE user_id = ${account.id} AND revoked_at IS NULL
    `);
    await audit(tx, account.id, "password_changed");
    return issue(tx, account.id, sessionDurations.standard);
  });
}

export async function requestPasswordReset(username: string, network: string, secret: string) {
  const { network: client } = rateKeys(secret, username, network);
  await getDb().execute(sql`
    WITH opened AS (
      INSERT INTO mrms_identity.password_reset_requests (user_id, client_digest)
      SELECT id, ${client} FROM mrms_identity.users WHERE username = ${username} AND is_active
      ON CONFLICT (user_id) DO UPDATE SET
        requested_at = clock_timestamp(), resolved_at = NULL, client_digest = excluded.client_digest
      WHERE mrms_identity.password_reset_requests.requested_at < statement_timestamp() - interval '15 minutes'
        AND (mrms_identity.password_reset_requests.resolved_at IS NOT NULL
             OR mrms_identity.password_reset_requests.requested_at < statement_timestamp() - interval '7 days')
      RETURNING user_id
    )
    INSERT INTO mrms_identity.audit_log (subject_user_id, event, client_digest)
    SELECT user_id, 'password_reset_requested', ${client} FROM opened
  `);
}

export async function endSessions(token: string, includeCurrent: boolean) {
  const digest = digestSessionToken(token);
  if (!digest) return false;

  return getDb().transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${verificationLock})`);
    const [account] = await tx.execute<{ id: string }>(sql`
      SELECT u.id FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
      WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL
        AND s.expires_at > statement_timestamp() AND u.is_active
    `);
    if (!account) return false;
    await tx.execute(sql`
      UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp()
      WHERE user_id = ${account.id} AND revoked_at IS NULL
        AND (${includeCurrent} OR token_digest <> ${digest})
    `);
    await audit(tx, account.id, includeCurrent ? "all_sessions_revoked" : "other_sessions_revoked");
    return true;
  });
}

export async function accountDetails(token: string) {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  return getDb().transaction(async tx => {
    const [details] = await tx.execute<{ id: string; roles: string[]; stores: string[]; all_stores: boolean; last_login: string | null }>(sql`
      SELECT u.id,
        ARRAY(SELECT role.name FROM mrms_identity.user_roles r JOIN mrms_identity.roles role ON role.code = r.role_code
          WHERE r.user_id = u.id ORDER BY role.name) AS roles,
        ARRAY(SELECT store.name FROM mrms_identity.user_stores s JOIN public.stores store ON store.id = s.store_id
          WHERE s.user_id = u.id AND store.is_active ORDER BY store.name) AS stores,
        (u.all_stores OR EXISTS (SELECT 1 FROM mrms_identity.user_roles r WHERE r.user_id = u.id AND r.role_code = 'super_admin')) AS all_stores,
        (SELECT to_char(max(attempted_at) AT TIME ZONE 'Europe/London', 'DD Mon YYYY HH24:MI')
         FROM mrms_identity.login_attempts WHERE user_id = u.id AND outcome = 'success') AS last_login
      FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
      WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL
        AND s.expires_at > statement_timestamp() AND u.is_active
    `);
    if (!details) return null;
    const sessions = await tx.execute<{ started: string; expires: string; current: boolean }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'Europe/London', 'DD Mon YYYY HH24:MI') AS started,
        to_char(expires_at AT TIME ZONE 'Europe/London', 'DD Mon YYYY HH24:MI') AS expires,
        token_digest = ${digest} AS current
      FROM mrms_identity.sessions
      WHERE user_id = ${details.id} AND revoked_at IS NULL AND expires_at > statement_timestamp()
      ORDER BY current DESC, created_at DESC LIMIT 50
    `);
    return { ...details, sessions };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
