import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";

test.skip(process.env.MRMS_TEST_AUTOMATION !== "1", "Requires the isolated automation fixture.");

test("automation uses the MRMS database and accepts only same-origin Super Admin actions", async ({ request }) => {
  const db = postgres("postgresql://postgres:postgres@127.0.0.1:55432/mieszko_mrms_v2?sslmode=disable", { max: 1, prepare: false });
  const origin = "http://127.0.0.1:3100";
  try {
    async function headersFor(role: string) {
      const session = issueSessionToken();
      const [account] = await db`
        INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
        VALUES (${"automation." + role}, 'Automation fixture', repeat('x', 80), false) RETURNING id
      `;
      await db`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${account.id}, ${role})`;
      await db`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
        VALUES (${account.id}, ${session.digest}, now() + interval '1 hour')`;
      return { origin, cookie: "mrms-local-session=" + session.token };
    }
    const admin = await headersFor("super_admin");
    const staff = await headersFor("store_manager");
    const target = "/api/automation/imports";
    const action = { storeIds: [1], feeds: ["normal_sales"], startDate: "2026-01-01", endDate: "2026-01-01" };
    await db`UPDATE stores SET erp_type='msp' WHERE id=1`;
    await db`INSERT INTO store_crm_settings (store_id, crm_url) VALUES (1, 'http://127.0.0.1:3201/')`;
    expect((await request.post(target, { data: action })).status()).toBe(401);
    expect((await request.post(target, { data: action, headers: staff })).status()).toBe(403);
    expect((await request.post(target, { data: action, headers: { ...admin, origin: "https://other.invalid" } })).status()).toBe(403);
    const queued = await request.post(target, { data: action, headers: admin });
    expect(queued.status(), await queued.text()).toBe(202);
    const [row] = await db`SELECT count(*)::int AS count FROM data_import_runs WHERE source_type='normal_sales' AND status='queued'`;
    expect(row.count).toBe(1);

    expect((await request.post("/api/daily-wastage/2099-01-01/run", { headers: admin })).status()).toBe(400);
    expect((await request.post("/api/reports/downloader", { data: {}, headers: admin })).status()).toBe(400);
    const [run] = await db`INSERT INTO promotion_extraction_runs (trigger_type) VALUES ('manual') RETURNING id::text`;
    const stopped = await request.post("/api/promotion-extraction", { data: { action: "stop", run: run.id }, headers: admin });
    expect(stopped.status(), await stopped.text()).toBe(202);
    const [saved] = await db`SELECT stop_requested FROM promotion_extraction_runs WHERE id=${run.id}`;
    expect(saved.stop_requested).toBe(true);
  } finally {
    await db.end();
  }
});
