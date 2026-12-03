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
  all_stores: boolean;
  last_login: string | null;
  reset_pending: boolean;
  permissions: string[];
  active_sessions: number;
  locked: boolean;
};

export async function listUsers(token: string, after: string, search = "", status = "") {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  return getDb().transaction(async tx => {
    const [actor] = await administrator(tx, digest, false);
    if (!actor) return null;
    const users = await tx.execute<UserListEntry>(sql`
      SELECT u.id, u.username, u.display_name, u.is_active, u.all_stores,
        EXISTS (SELECT 1 FROM mrms_identity.password_reset_requests q WHERE q.user_id = u.id AND q.resolved_at IS NULL
          AND q.requested_at > statement_timestamp() - interval '7 days') AS reset_pending,
        (SELECT to_char(max(attempted_at) AT TIME ZONE 'Europe/London', 'DD Mon YYYY HH24:MI')
         FROM mrms_identity.login_attempts WHERE user_id = u.id AND outcome = 'success') AS last_login,
        (SELECT count(*)::int FROM mrms_identity.sessions
          WHERE user_id = u.id AND revoked_at IS NULL AND expires_at > statement_timestamp()) AS active_sessions,
        (SELECT count(*) >= 8 FROM mrms_identity.login_attempts WHERE user_id = u.id AND outcome = 'failure'
          AND attempted_at > statement_timestamp() - interval '15 minutes'
          AND attempted_at > COALESCE(u.login_unlocked_at, '-infinity')) AS locked,
        ARRAY(SELECT DISTINCT grant_entry.module || ':' || grant_entry.action
          FROM mrms_identity.user_roles r JOIN mrms_identity.role_permissions grant_entry ON grant_entry.role_code = r.role_code
          WHERE r.user_id = u.id ORDER BY 1) AS permissions,
        ARRAY(SELECT role_code FROM mrms_identity.user_roles WHERE user_id = u.id ORDER BY role_code) AS roles,
        ARRAY(SELECT store_id FROM mrms_identity.user_stores WHERE user_id = u.id ORDER BY store_id) AS stores
      FROM mrms_identity.users u WHERE u.id > ${after}
        AND (strpos(lower(u.username), ${search}) > 0 OR strpos(lower(u.display_name), ${search}) > 0)
        AND (${status} = '' OR u.is_active = (${status} = 'active'))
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
  | { type: "revoke" | "unlock"; id: string }
  | { type: "access"; id: string; name: string; active: boolean; roles: string[]; stores: number[]; allStores: boolean };

async function updateAccess(tx: Transaction, change: Extract<AccountChange, { type: "access" }>) {
  const { id, roles, stores } = change;
  for (const role of roles) {
    if (!(await tx.execute(sql`SELECT 1 FROM mrms_identity.roles WHERE code = ${role}`)).length) return false;
  }
  for (const store of stores) {
    if (!(await tx.execute(sql`SELECT 1 FROM public.stores WHERE id = ${store}`)).length) return false;
  }

  await tx.execute(sql`
    UPDATE mrms_identity.users SET display_name = ${change.name}, is_active = ${change.active}, all_stores = ${change.allStores} WHERE id = ${id}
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
      const [account] = await tx.execute<{ is_active: boolean; all_stores: boolean; roles: string[]; stores: number[] }>(sql`
        SELECT u.is_active, u.all_stores,
          ARRAY(SELECT role_code FROM mrms_identity.user_roles WHERE user_id = u.id ORDER BY role_code) AS roles,
          ARRAY(SELECT store_id FROM mrms_identity.user_stores WHERE user_id = u.id ORDER BY store_id) AS stores
        FROM mrms_identity.users u WHERE u.id = ${target} FOR UPDATE
      `);
      if (!account) return "invalid" as const;

      if (change.type === "unlock") {
        await tx.execute(sql`UPDATE mrms_identity.users SET login_unlocked_at = clock_timestamp() WHERE id = ${target}`);
      }
      if (change.type === "reset") {
        const hash = await hashPassword(change.password);
        await tx.execute(sql`
          UPDATE mrms_identity.users SET password_hash = ${hash}, must_change_password = true,
            password_changed_at = clock_timestamp(), login_unlocked_at = clock_timestamp() WHERE id = ${target}
        `);
        await tx.execute(sql`
          UPDATE mrms_identity.password_reset_requests SET resolved_at = clock_timestamp()
          WHERE user_id = ${target} AND resolved_at IS NULL
        `);
      }
      if (change.type === "access") {
        if (!await updateAccess(tx, change)) return "invalid" as const;
        const events = [];
        if (account.is_active !== change.active) events.push(change.active ? "account_activated" : "account_deactivated");
        if (account.roles.length !== change.roles.length || account.roles.some(role => !change.roles.includes(role))) {
          events.push("user_roles_changed");
        }
        if (account.all_stores !== change.allStores || account.stores.length !== change.stores.length ||
          account.stores.some(store => !change.stores.includes(store))) events.push("user_stores_changed");
        for (const event of events) {
          await tx.execute(sql`
            INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event) VALUES (${actor.id}, ${target}, ${event})
          `);
        }
      }
      if (change.type !== "unlock") await tx.execute(sql`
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

export async function roleMatrix(token: string) {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  return getDb().transaction(async tx => {
    if (!(await administrator(tx, digest, false)).length) return null;
    const roles = await tx.execute<{ code: string; name: string }>(sql`SELECT code, name FROM mrms_identity.roles ORDER BY name`);
    const permissions = await tx.execute<{ module: string; action: string }>(sql`
      SELECT module, action FROM mrms_identity.permissions
      WHERE module IN ('delivery', 'delivery_quality', 'purchase', 'invoice') ORDER BY module, action
    `);
    const grants = await tx.execute<{ role_code: string; module: string; action: string }>(sql`
      SELECT role_code, module, action FROM mrms_identity.role_permissions
      WHERE module IN ('delivery', 'delivery_quality', 'purchase', 'invoice')
    `);
    return { roles, permissions, grants };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function saveRoleGrants(token: string, role: string, grants: string[]) {
  const digest = digestSessionToken(token);
  if (!digest) return "forbidden";
  if (role === "super_admin" || grants.length > 100) return "invalid";

  return getDb().transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${verificationLock})`);
    const [actor] = await administrator(tx, digest, true);
    if (!actor) return "forbidden";
    const [target] = await tx.execute(sql`SELECT code FROM mrms_identity.roles WHERE code = ${role}`);
    if (!target) return "invalid";

    const available = await tx.execute<{ module: string; action: string }>(sql`
      SELECT module, action FROM mrms_identity.permissions
      WHERE module IN ('delivery', 'delivery_quality', 'purchase', 'invoice')
    `);
    const allowed = new Set(available.map(entry => entry.module + ":" + entry.action));
    if (grants.some(grant => !allowed.has(grant))) return "invalid";

    await tx.execute(sql`
      DELETE FROM mrms_identity.role_permissions
      WHERE role_code = ${role} AND module IN ('delivery', 'delivery_quality', 'purchase', 'invoice')
    `);
    for (const grant of grants) {
      const [module, action] = grant.split(":");
      await tx.execute(sql`
        INSERT INTO mrms_identity.role_permissions (role_code, module, action) VALUES (${role}, ${module}, ${action})
      `);
    }
    await tx.execute(sql`
      UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp()
      WHERE revoked_at IS NULL AND user_id IN (
        SELECT user_id FROM mrms_identity.user_roles WHERE role_code = ${role}
      )
    `);
    await tx.execute(sql`
      INSERT INTO mrms_identity.audit_log (actor_id, event, resource)
      VALUES (${actor.id}, 'role_permissions_changed', ${role})
    `);
    return "saved";
  });
}

export type AuditFilters = { before: string | null; event: string; actor: string };

export async function securityAudit(token: string, filters: AuditFilters, exportRows = false) {
  const digest = digestSessionToken(token);
  if (!digest) return null;
  return getDb().transaction(async tx => {
    if (!(await administrator(tx, digest, false)).length) return null;
    return tx.execute<{
      id: string; actor: string | null; target: string | null; event: string; outcome: string;
      resource: string | null; london_time: string; client: string | null;
    }>(sql`
      SELECT log.id, actor.username AS actor, subject.username AS target, log.event, log.outcome, log.resource,
        to_char(log.occurred_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI:SS') AS london_time,
        left(log.client_digest, 12) AS client
      FROM mrms_identity.audit_log log
      LEFT JOIN mrms_identity.users actor ON actor.id = log.actor_id
      LEFT JOIN mrms_identity.users subject ON subject.id = log.subject_user_id
      WHERE (${filters.before}::bigint IS NULL OR log.id < ${filters.before}::bigint)
        AND (${filters.event} = '' OR log.event = ${filters.event})
        AND (${filters.actor} = '' OR actor.username = ${filters.actor})
      ORDER BY log.id DESC LIMIT ${exportRows ? 5001 : 51}
    `);
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
