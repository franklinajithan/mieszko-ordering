import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { hashPassword, issueSessionToken } from "../../src/lib/auth/credentials";

const db = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", { max: 1, prepare: false });
const origin = "http://127.0.0.1:3100";
const password = "Temporary fixture password";
const active = process.env.MRMS_TEST_ENFORCE === "1" && process.env.MRMS_TEST_HTTPS !== "1";
test.skip(!active, "Requires the isolated enforcement fixture.");
test.afterAll(() => db.end());

async function account(username: string, role: string, expired = false) {
  const security = issueSessionToken();
  const [row] = await db`INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
    VALUES (${username}, ${username}, ${await hashPassword(password)}, false) RETURNING id`;
  await db`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${row.id}, ${role})`;
  await db`INSERT INTO mrms_identity.user_stores (user_id, store_id) VALUES (${row.id}, 1)`;
  if (expired) {
    await db`INSERT INTO mrms_identity.sessions (user_id, token_digest, created_at, expires_at)
      VALUES (${row.id}, ${security.digest}, clock_timestamp() - interval '2 hours', clock_timestamp() - interval '1 hour')`;
  } else {
    await db`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
      VALUES (${row.id}, ${security.digest}, clock_timestamp() + interval '1 hour')`;
  }
  return { id: String(row.id), ...security, cookie: `mrms-local-session=${security.token}` };
}

test("enforces pages, APIs, expiry, navigation, CSRF and automation isolation", async ({ request, page }) => {
  const regular = await account("restricted.fixture", "store_manager");
  const superUser = await account("privileged.fixture", "super_admin");
  const expired = await account("expired.fixture", "store_manager", true);
  const headers = { origin, cookie: superUser.cookie };
  const unauthenticated = await request.get("/daily-sales", { maxRedirects: 0 });
  expect(unauthenticated.status()).toBe(303);
  expect(new URL(unauthenticated.headers().location, origin).pathname).toBe("/login");
  expect((await request.get("/api/products")).status()).toBe(401);
  expect((await request.get("/api/products", { headers: { cookie: expired.cookie } })).status()).toBe(401);
  expect((await request.get("/api/products", { headers: { cookie: regular.cookie } })).status()).toBe(403);
  expect((await request.get("/api/products", { headers })).status()).toBe(200);
  expect((await request.get("/api/unknown", { headers })).status()).toBe(403);
  expect((await request.post("/api/products", { headers: { ...headers, origin: "https://foreign.invalid" } })).status()).toBe(403);
  expect((await request.post("/api/download-queue", { headers })).status()).toBe(403);
  expect((await request.post("/api/daily-wastage/2026-11-30/run", { headers })).status()).toBe(403);
  expect((await request.get("/api/administration/audit", { headers })).headers()["content-type"]).toContain("spreadsheetml");

  await page.goto("/login");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.context().addCookies([{ name: "mrms-local-session", value: regular.token, url: origin }]);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/account$/);
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav.getByRole("button", { name: "Delivery Management" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Sales Management" })).toHaveCount(0);
  await expect(nav.getByRole("button", { name: "System Administration" })).toHaveCount(0);
  await expect(page.locator("dd").getByText("Hounslow", { exact: true })).toBeVisible();
});

test("deduplicates recovery requests and revokes other sessions", async ({ request }) => {
  const session = await account("recover.fixture", "store_manager");
  for (const username of ["recover.fixture", "unknown.fixture", "recover.fixture"]) {
    const response = await request.post("/api/identity", {
      headers: { origin }, form: { action: "request-password-reset", username }, maxRedirects: 0,
    });
    expect(response.headers().location).toBe(origin + "/login/recovery?submitted=1");
  }
  expect(await db`SELECT user_id FROM mrms_identity.password_reset_requests WHERE resolved_at IS NULL`).toEqual([{ user_id: session.id }]);

  const other = issueSessionToken();
  await db`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
    VALUES (${session.id}, ${other.digest}, clock_timestamp() + interval '1 hour')`;
  const response = await request.post("/api/identity", { headers: { origin, cookie: session.cookie },
    form: { action: "sign-out-others" }, maxRedirects: 0 });
  expect(response.headers().location).toContain("revoked=1");
  const [revoked] = await db`SELECT revoked_at FROM mrms_identity.sessions WHERE token_digest = ${other.digest}`;
  expect(revoked.revoked_at).toBeTruthy();
  expect((await request.get("/account", { headers: { cookie: session.cookie } })).status()).toBe(200);
});

test("role changes revoke sessions and all-store assignments keep explicit store denials", async ({ request }) => {
  const manager = await account("role-editor.fixture", "super_admin");
  const employee = await account("all-store.fixture", "assistant_store_manager");
  await db`UPDATE mrms_identity.users SET all_stores = true WHERE id = ${employee.id}`;
  const headers = { origin, cookie: manager.cookie };
  const response = await request.post("/api/identity", {
    headers, form: { action: "save-role-grants", role: "assistant_store_manager", grant: "delivery:view" },
    maxRedirects: 0,
  });
  expect(response.headers().location).toContain("result=saved");
  const [revoked] = await db`SELECT revoked_at FROM mrms_identity.sessions WHERE token_digest = ${employee.digest}`;
  expect(revoked.revoked_at).toBeTruthy();

  const newSession = issueSessionToken();
  await db`INSERT INTO mrms_identity.sessions (user_id, token_digest, expires_at)
    VALUES (${employee.id}, ${newSession.digest}, clock_timestamp() + interval '1 hour')`;
  await db`INSERT INTO mrms_identity.user_store_permissions (user_id, store_id, module, action, may_access)
    VALUES (${employee.id}, 1, 'delivery', 'view', false)`;
  const [scope] = await db`SELECT mrms_identity.store_session_allows(${newSession.digest}, 'delivery', 'view', 1) AS hounslow,
    mrms_identity.store_session_allows(${newSession.digest}, 'delivery', 'view', 2) AS streatham`;
  expect(scope).toEqual({ hounslow: false, streatham: true });
});

test("captures desktop and mobile sign-in and the user management screen", async ({ page }) => {
  test.skip(!process.env.MRMS_SCREENSHOTS, "Screenshots are generated on demand.");
  const admin = await account("office.admin", "super_admin");
  const folder = process.env.MRMS_SCREENSHOTS!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.screenshot({ path: folder + "/MRMS-Login-Desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Sign in" })).toBeInViewport();
  await page.screenshot({ path: folder + "/MRMS-Login-Mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().addCookies([{ name: "mrms-local-session", value: admin.token, url: origin }]);
  await page.goto("/account/users");
  await expect(page.getByRole("heading", { name: "User management" })).toBeVisible();
  await page.getByText("Create account", { exact: true }).click();
  await page.screenshot({ path: folder + "/MRMS-User-Management.png", fullPage: true });
});
