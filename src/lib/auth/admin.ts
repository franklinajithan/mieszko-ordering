import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { digestSessionToken, hashPassword } from "./credentials";
import { verificationLock, type Transaction } from "./session";

function administrator(tx: Transaction, digest: string, locking: boolean) {
  return tx.execute<{ id: string }>(sql`
    SELECT u.id FROM mrms_identity.sessions s JOIN mrms_identity.users u ON u.id = s.user_id
    WHERE s.token_digest = ${digest} AND s.revoked_at IS NULL
      AND s.expires_at > statement_timestamp() AND u.is_active AND NOT u.must_change_password
      AND EXISTS (SELECT 1 FROM mrms_identity.user_roles r WHERE r.user_id = u.id AND r.role_code = 'super_admin')
    ${locking ? sql`FOR UPDATE OF u, s` : sql``}
  `);
}

type UserListEntry = {
  id: string;
  username: string;
  display_name: string;
  is_active: boolean;
  roles: string[];
  stores: number[];
};

export async function listUsers(token: string, after: string) {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  return getDb().transaction(async tx => {
    const [actor] = await administrator(tx, digest, false);
    if (!actor) return null;
    const users = await tx.execute<UserListEntry>(sql`
      SELECT u.id, u.username, u.display_name, u.is_active,
        ARRAY(SELECT role_code FROM mrms_identity.user_roles WHERE user_id = u.id ORDER BY role_code) AS roles,
        ARRAY(SELECT store_id FROM mrms_identity.user_stores WHERE user_id = u.id ORDER BY store_id) AS stores
      FROM mrms_identity.users u WHERE u.id > ${after}
      ORDER BY u.id LIMIT 31
    `);
    const roles = await tx.execute<{ code: string; name: string }>(sql`SELECT code, name FROM mrms_identity.roles ORDER BY name`);
    const stores = await tx.execute<{ id: number; name: string }>(sql`SELECT id, name FROM public.stores ORDER BY name`);
    const audit = await tx.execute<{ id: string; actor: string | null; subject: string | null; event: string; london_time: string }>(sql`
      SELECT log.id, actor.username AS actor, subject.username AS subject, log.event,
        to_char(log.occurred_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS london_time
      FROM mrms_identity.audit_log log
      LEFT JOIN mrms_identity.users actor ON actor.id = log.actor_id
      LEFT JOIN mrms_identity.users subject ON subject.id = log.subject_user_id
      ORDER BY log.id DESC LIMIT 20
    `);
    const attempts = await tx.execute<{ id: string; username: string | null; outcome: string; london_time: string }>(sql`
      SELECT log.id, u.username, log.outcome,
        to_char(log.attempted_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS london_time
      FROM mrms_identity.login_attempts log LEFT JOIN mrms_identity.users u ON u.id = log.user_id
      ORDER BY log.id DESC LIMIT 20
    `);
    return { users, roles, stores, audit, attempts, actor: actor.id };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export type AccountChange =
  | { type: "create"; username: string; name: string; password: string }
  | { type: "reset"; id: string; password: string }
  | { type: "revoke"; id: string }
  | { type: "access"; id: string; name: string; active: boolean; roles: string[]; stores: number[] };

async function updateAccess(tx: Transaction, change: Extract<AccountChange, { type: "access" }>) {
  const { id, roles, stores } = change;
  for (const role of roles) {
    if (!(await tx.execute(sql`SELECT 1 FROM mrms_identity.roles WHERE code = ${role}`)).length) return false;
  }
  for (const store of stores) {
    if (!(await tx.execute(sql`SELECT 1 FROM public.stores WHERE id = ${store}`)).length) return false;
  }

  await tx.execute(sql`
    UPDATE mrms_identity.users SET display_name = ${change.name}, is_active = ${change.active} WHERE id = ${id}
  `);
  await tx.execute(sql`DELETE FROM mrms_identity.user_roles WHERE user_id = ${id}`);
  for (const role of roles) {
    await tx.execute(sql`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${id}, ${role})`);
  }
  await tx.execute(sql`
    DELETE FROM mrms_identity.user_stores WHERE user_id = ${id}
    AND NOT (store_id = ANY(ARRAY[${sql.join(stores.map(store => sql`${store}`), sql`, `)}]::integer[]))
  `);
  for (const store of stores) {
    await tx.execute(sql`
      INSERT INTO mrms_identity.user_stores (user_id, store_id) VALUES (${id}, ${store}) ON CONFLICT DO NOTHING
    `);
  }
  return true;
}

export function manageAccount(token: string, change: AccountChange) {
  const digest = digestSessionToken(token);
  if (!digest) return Promise.resolve("forbidden" as const);

  return getDb().transaction(async tx => {
    const [lock] = await tx.execute<{ acquired: boolean }>(sql`SELECT pg_try_advisory_xact_lock(${verificationLock}) AS acquired`);
    if (!lock.acquired) return "busy" as const;
    const [actor] = await administrator(tx, digest, true);
    if (!actor) return "forbidden" as const;

    let target: string;
    if (change.type === "create") {
      const hash = await hashPassword(change.password);
      const [created] = await tx.execute<{ id: string }>(sql`
        INSERT INTO mrms_identity.users (username, display_name, password_hash)
        VALUES (${change.username}, ${change.name}, ${hash})
        ON CONFLICT (username) DO NOTHING RETURNING id
      `);
      if (!created) return "duplicate" as const;
      target = created.id;
    } else {
      target = change.id;
      if (target === actor.id) return "self" as const;
      const [account] = await tx.execute(sql`SELECT id FROM mrms_identity.users WHERE id = ${target} FOR UPDATE`);
      if (!account) return "invalid" as const;

      if (change.type === "reset") {
        const hash = await hashPassword(change.password);
        await tx.execute(sql`
          UPDATE mrms_identity.users SET password_hash = ${hash}, must_change_password = true,
            password_changed_at = clock_timestamp() WHERE id = ${target}
        `);
      }
      if (change.type === "access" && !await updateAccess(tx, change)) return "invalid" as const;
      await tx.execute(sql`
        UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp()
        WHERE user_id = ${target} AND revoked_at IS NULL
      `);
    }
    await tx.execute(sql`
      INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event)
      VALUES (${actor.id}, ${target}, ${"admin_" + change.type})
    `);
    return "saved" as const;
  });
}
