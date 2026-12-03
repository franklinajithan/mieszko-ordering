import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { digestSessionToken, hashPassword } from "../../src/lib/auth/credentials";

const db = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", {
  max: 1, prepare: false,
});
const origin = "http://127.0.0.1:3100";
const fixturePassword = "Temporary fixture password";
const updatedPassword = "Replacement fixture password";
const cookieName = "mrms-local-session";

test.afterAll(() => db.end());

test("signs in, changes a temporary password, rotates the session and signs out", async ({ page, request }) => {
  const hash = await hashPassword(fixturePassword);
  await db`INSERT INTO mrms_identity.users (username, display_name, password_hash)
    VALUES ('account.fixture', 'Account Fixture', ${hash})`;
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Username").fill("account.fixture");
  await page.getByLabel("Password", { exact: true }).fill(fixturePassword);
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByLabel(/Remember me/).check();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(/Change your temporary password/)).toBeVisible();

  const remembered = (await page.context().cookies()).find(cookie => cookie.name === cookieName);
  expect(remembered?.httpOnly).toBe(true);
  expect(remembered?.expires).toBeGreaterThan(Date.now() / 1000 + 6 * 24 * 3600);
  const oldDigest = digestSessionToken(remembered!.value);
  expect(oldDigest).toBeTruthy();
  expect(oldDigest).not.toBe(remembered!.value);
  await expect.poll(async () => {
    const [session] = await db`SELECT revoked_at IS NULL AS live FROM mrms_identity.sessions WHERE token_digest = ${oldDigest}`;
    return session?.live;
  }).toBe(true);

  await page.getByLabel("Current password").fill(fixturePassword);
  await page.getByLabel("New password", { exact: true }).fill(updatedPassword);
  await page.getByLabel("Confirm new password").fill(updatedPassword);
  await page.getByRole("button", { name: "Change password", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Password changed.");
  const rotated = (await page.context().cookies()).find(cookie => cookie.name === cookieName);
  expect(rotated!.value).not.toBe(remembered!.value);
  await expect.poll(async () => {
    const [session] = await db`SELECT revoked_at IS NOT NULL AS revoked FROM mrms_identity.sessions WHERE token_digest = ${oldDigest}`;
    return session?.revoked;
  }).toBe(true);

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  const revoked = await request.get("/account", {
    headers: { cookie: `${cookieName}=${rotated!.value}` },
    maxRedirects: 0,
  });
  expect(revoked.headers().location).toBe("/login");
  const [{ event }] = await db`SELECT event FROM mrms_identity.audit_log
    ORDER BY id DESC LIMIT 1`;
  expect(event).toBe("session_ended");
});

test("rejects cross-origin posts and limits repeated password failures", async ({ request }) => {
  const foreign = await request.post("/api/identity", {
    headers: { origin: "https://other.invalid" }, form: { action: "sign-out" },
  });
  expect(foreign.status()).toBe(403);
  const attempted = await db`SELECT count(*)::int AS count FROM mrms_identity.login_attempts WHERE user_id IS NULL`;
  for (let index = 0; index < 9; index++) {
    const response = await request.post("/api/identity", {
      headers: { origin }, maxRedirects: 0,
      form: { action: "sign-in", username: "rate-limit.fixture", password: fixturePassword },
    });
    expect(response.status()).toBe(303);
    expect(response.headers().location).toBe(`${origin}/login?error=${index === 8 ? "limited" : "invalid"}`);
  }
  const [saved] = await db`SELECT count(*)::int AS count FROM mrms_identity.login_attempts WHERE user_id IS NULL`;
  expect(saved.count - attempted[0].count).toBe(8);
});

test("only Super Admin can manage users and cannot remove their own access", async ({ page, request }) => {
  const hash = await hashPassword(fixturePassword);
  const [admin] = await db`INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
    VALUES ('admin.fixture', 'Admin Fixture', ${hash}, false) RETURNING id`;
  await db`INSERT INTO mrms_identity.user_roles (user_id, role_code) VALUES (${admin.id}, 'super_admin')`;

  async function signIn(username: string) {
    const response = await request.post("/api/identity", {
      headers: { origin }, maxRedirects: 0,
      form: { action: "sign-in", username, password: fixturePassword },
    });
    expect(response.headers().location).toBe(`${origin}/account`);
    return response.headers()["set-cookie"].split(";")[0];
  }

  await db`INSERT INTO mrms_identity.users (username, display_name, password_hash)
    VALUES ('unprivileged.fixture', 'Unprivileged Fixture', ${hash})`;
  const regular = await signIn("unprivileged.fixture");
  const denied = await request.post("/api/identity", {
    headers: { origin, cookie: regular }, maxRedirects: 0,
    form: { action: "manage-account", "admin-action": "revoke", user: admin.id },
  });
  expect(denied.status()).toBe(403);

  await page.goto("/login");
  await page.getByLabel("Username").fill("admin.fixture");
  await page.getByLabel("Password", { exact: true }).fill(fixturePassword);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Manage users" }).click();
  await expect(page.getByRole("heading", { name: "User management" })).toBeVisible();
  const createLabel = page.getByText("Create account", { exact: true });
  const create = page.locator("details").filter({ has: createLabel });
  await createLabel.click();
  await create.getByLabel("Username").fill("managed.fixture");
  await create.getByLabel("Display name").fill("Managed Fixture");
  await create.getByLabel("Temporary password", { exact: true }).fill(fixturePassword);
  await create.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByRole("status")).toHaveText("Account changes saved.");
  const managedLabel = page.getByText(/Managed Fixture \(managed.fixture\)/);
  const access = page.locator("details").filter({ has: managedLabel });
  await managedLabel.click();
  await access.getByLabel("Ordering Staff").check();
  await access.getByLabel("Hounslow", { exact: true }).check();
  await access.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByRole("status")).toHaveText("Account changes saved.");
  const [managed] = await db`SELECT u.id, u.must_change_password, r.role_code, s.store_id
    FROM mrms_identity.users u
    JOIN mrms_identity.user_roles r ON r.user_id = u.id
    JOIN mrms_identity.user_stores s ON s.user_id = u.id
    WHERE u.username = 'managed.fixture'`;
  expect(managed).toMatchObject({ must_change_password: true, role_code: "ordering_staff", store_id: 1 });

  const managedSession = await signIn("managed.fixture");
  const reset = await page.request.post("/api/identity", {
    headers: { origin }, maxRedirects: 0,
    form: {
      action: "manage-account", "admin-action": "reset", user: managed.id,
      "temporary-password": updatedPassword,
    },
  });
  expect(reset.headers().location).toBe(`${origin}/account/users?result=saved`);
  const oldSession = await request.get("/account", {
    headers: { cookie: managedSession }, maxRedirects: 0,
  });
  expect(oldSession.headers().location).toBe("/login");

  const self = await page.request.post("/api/identity", {
    headers: { origin }, maxRedirects: 0,
    form: { action: "manage-account", "admin-action": "access", user: admin.id, name: "Admin Fixture" },
  });
  expect(self.headers().location).toBe(`${origin}/account/users?result=self`);
  expect(await db`SELECT role_code FROM mrms_identity.user_roles WHERE user_id = ${admin.id}`).toEqual([
    { role_code: "super_admin" },
  ]);
});
