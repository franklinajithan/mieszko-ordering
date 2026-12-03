import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { hashPassword } from "../../src/lib/auth/credentials";

const origin = "https://127.0.0.1:3444";
test.skip(process.env.MRMS_TEST_HTTPS !== "1", "Requires the isolated HTTPS fixture.");

test("issues secure cookies through the proxy and overwrites supplied client IP headers", async ({ playwright }) => {
  const db = postgres("postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable", { max: 1, prepare: false });
  const context = await playwright.request.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    const password = "Temporary fixture password";
    await db`INSERT INTO mrms_identity.users (username, display_name, password_hash, must_change_password)
      VALUES ('tls.fixture', 'TLS Fixture', ${await hashPassword(password)}, false)`;
    const direct = await context.get("http://127.0.0.1:3100/login", { maxRedirects: 0 });
    expect(direct.status()).toBe(503);
    const spoofed = await context.post("/api/identity", {
      headers: { origin, "x-mrms-client-ip": "203.0.113.12", "x-forwarded-for": "203.0.113.12" },
      form: { action: "sign-in", username: "tls.fixture", password }, maxRedirects: 0,
    });
    expect(spoofed.status()).toBe(303);
    const cookie = spoofed.headers()["set-cookie"];
    expect(cookie).toMatch(/^__Host-mrms-session=/);
    expect(cookie.toLowerCase().split(";").map(part => part.trim())).toEqual(
      expect.arrayContaining(["path=/", "httponly", "secure", "samesite=lax"]),
    );
    expect((await context.get("/account")).status()).toBe(200);
    const [attempt] = await db`SELECT network_digest FROM mrms_identity.login_attempts WHERE outcome = 'success'`;
    const key = process.env.MRMS_TEST_AUDIT_KEY!;
    expect(attempt.network_digest).toBe(createHmac("sha256", key).update("network:127.0.0.1").digest("hex"));
  } finally {
    await context.dispose();
    await db.end();
  }
});
