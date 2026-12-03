import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync(`migrations/manual/2026-12-03-mrms-${name}.sql`, "utf8");

it("preserves existing identity data and leaves customised role grants intact when reapplied", async () => {
  const db = await PGlite.create();
  try {
    await db.exec("CREATE TABLE public.stores (id integer PRIMARY KEY, is_active boolean NOT NULL); INSERT INTO public.stores VALUES (1, true)");
    await db.exec(migration("identity"));
    await db.exec(migration("store-authorization"));
    await db.exec(`
      INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
      VALUES ('fixture', 'Fixture', repeat('x', 80), false);
      INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event) VALUES (1, 1, 'session_started');
      INSERT INTO mrms_identity.user_roles VALUES (1, 'store_manager');
      INSERT INTO mrms_identity.user_stores VALUES (1, 1);
      INSERT INTO mrms_identity.permissions VALUES ('delivery', 'view');
      INSERT INTO mrms_identity.role_permissions VALUES ('store_manager', 'delivery', 'view');
      INSERT INTO mrms_identity.sessions (token_digest, user_id, expires_at)
      VALUES (repeat('a', 64), 1, clock_timestamp() + interval '1 hour');
    `);
    await db.exec(migration("authentication-hardening"));
    await db.exec("DELETE FROM mrms_identity.role_permissions WHERE role_code = 'auditor';");
    await db.exec(migration("authentication-hardening"));
    expect((await db.query(`
      SELECT name,
        (SELECT all_stores FROM mrms_identity.users WHERE id = 1) AS all_stores,
        (SELECT count(*)::int FROM mrms_identity.audit_log WHERE subject_user_id = 1) AS audit_events,
        (SELECT count(*)::int FROM mrms_identity.role_permissions WHERE role_code = 'auditor') AS auditor_grants,
        mrms_identity.store_session_allows(repeat('a', 64), 'delivery', 'view', 1) AS allowed
      FROM mrms_identity.roles WHERE code = 'office_manager'
    `)).rows).toEqual([{ name: "Head Office Manager", all_stores: false, audit_events: 1, auditor_grants: 0, allowed: true }]);
  } finally {
    await db.close();
  }
});
