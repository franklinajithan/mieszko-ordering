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
  await page.getByLabel("Keep me signed in for seven days").check();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your account" })).toBeVisible();
  await expect(page.getByText(/Change your temporary password/)).toBeVisible();

  const remembered = (await page.context().cookies()).find(cookie => cookie.name === cookieName);
  expect(remembered?.httpOnly).toBe(true);
  expect(remembered?.expires).toBeGreaterThan(Date.now() / 1000 + 6 * 24 * 3600);
  const oldDigest = digestSessionToken(remembered!.value);
  expect(oldDigest).not.toBe(remembered!.value);

  await page.getByLabel("Current password").fill(fixturePassword);
  await page.getByLabel("New password", { exact: true }).fill(updatedPassword);
  await page.getByLabel("Confirm new password").fill(updatedPassword);
  await page.getByRole("button", { name: "Change password", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Password changed.");
  const rotated = (await page.context().cookies()).find(cookie => cookie.name === cookieName);
  expect(rotated!.value).not.toBe(remembered!.value);
  const [old] = await db`SELECT revoked_at FROM mrms_identity.sessions WHERE token_digest = ${oldDigest}`;
  expect(old.revoked_at).toBeTruthy();

  await page.getByRole("button", { name: "Sign out" }).click();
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
