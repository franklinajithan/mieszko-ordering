import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { issueSessionToken } from "../../src/lib/auth/credentials";

test.skip(process.env.MRMS_TEST_AUTOMATION !== "1", "Requires the isolated automation fixture.");

test("automation uses the MRMS database and accepts only same-origin Super Admin actions", async ({ request, page }) => {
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
    const control = "/api/automation/control";
    expect((await request.get(control)).status()).toBe(401);
    expect((await request.get(control, { headers: staff })).status()).toBe(403);
    const initial = await request.get(control, { headers: admin });
    expect(initial.status(), await initial.text()).toBe(200);
    expect((await initial.json()).data.schedules).toHaveLength(3);
    expect((await request.post(control, { headers: admin, data: { action: "run", job: "crm" } })).status()).toBe(503);
    await db`INSERT INTO mrms_scheduler_status (id, heartbeat_at, jobs) VALUES (true, now(), ARRAY['crm'])`;

    const token = admin.cookie.split("=")[1];
    await page.context().addCookies([{ name: "mrms-local-session", value: token, url: origin }]);
    await page.goto("/automation/control");
    await expect(page.getByRole("heading", { name: "Automation Control Centre" })).toBeVisible();
    const crm = page.getByRole("article", { name: "Nightly CRM imports" });
    await crm.getByRole("switch", { name: "Nightly CRM imports schedule" }).check();
    await crm.getByLabel("Time (London)").fill("03:15");
    await crm.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByRole("status")).toContainText("Schedule saved.");
    const [schedule] = await db`SELECT enabled,london_time::text FROM mrms_schedules WHERE job='crm'`;
    expect(schedule).toMatchObject({ enabled: true, london_time: "03:15:00" });

    await crm.getByRole("button", { name: "Run now" }).click();
    await expect(crm.getByRole("button", { name: "Cancel queued run" })).toBeVisible();
    expect((await request.post(control, { headers: admin, data: { action: "run", job: "crm" } })).status()).toBe(409);
    await crm.getByRole("button", { name: "Cancel queued run" }).click();
    await expect(page.getByRole("table").getByText("Cancelled", { exact: true })).toBeVisible();
    const [result] = await db`SELECT status FROM mrms_schedule_runs WHERE job='crm'`;
    expect(result.status).toBe("cancelled");

    await db`INSERT INTO mrms_schedule_runs (job, trigger_type) VALUES ('crm','schedule')`;
    await page.reload();
    await expect(crm.getByRole("switch", { name: "Nightly CRM imports schedule" })).toBeChecked();
    await crm.getByRole("switch", { name: "Nightly CRM imports schedule" }).uncheck();
    await crm.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByRole("status")).toContainText("Schedule saved.");
    const [turnedOff] = await db`SELECT s.enabled, r.status FROM mrms_schedules s JOIN mrms_schedule_runs r USING (job)
      WHERE job='crm' AND r.trigger_type='schedule'`;
    expect(turnedOff).toMatchObject({ enabled: false, status: "cancelled" });

    // A due London slot creates one durable run even after a scheduler restart.
    await db`UPDATE mrms_schedules SET enabled=true, changed_at=now()-interval '2 days', london_time='00:00' WHERE job='crm'`;
    const scheduler = `
import os
import psycopg
from psycopg import ClientCursor
from automation.mrms_scheduler import enqueue_due, claim, finish
with psycopg.connect(os.environ["MRMS_FIXTURE_DSN"], cursor_factory=ClientCursor, autocommit=True) as db:
    enqueue_due(db, ["crm"])
    enqueue_due(db, ["crm"])
    scheduled = claim(db, ["crm"])
    assert len(scheduled) == 1 and scheduled[0][1:] == ("crm", "schedule"), scheduled
    finish(db, scheduled[0][0], "succeeded")
    enqueue_due(db, ["crm"])
    assert claim(db, ["crm"]) == []
`;
    execFileSync("python3", ["-c", scheduler], { env: {
      ...process.env, MRMS_FIXTURE_DSN: "postgresql://postgres:postgres@127.0.0.1:55432/mieszko_mrms_v2?sslmode=disable",
    } });
    await page.reload();
    await expect(page.getByRole("table").getByText("Succeeded", { exact: true })).toBeVisible();


  } finally {
    await db.end();
  }
});
