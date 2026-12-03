import { describe, expect, it } from "vitest";
import { digestSessionToken, hashPassword, issueSessionToken, safeReturnPath, verifyPassword } from "./credentials";

describe("credential primitives", () => {
  it("salts passwords independently and verifies only the original password", async () => {
    const password = "fixture password that is sufficiently long";
    const encoded = await hashPassword(password);
    expect(await hashPassword(password)).not.toBe(encoded);
    expect(await verifyPassword(password, encoded)).toBe(true);
    expect(await verifyPassword(password + "!", encoded)).toBe(false);
    expect(await verifyPassword(password, encoded.replace("scrypt-v1", "unknown"))).toBe(false);
  });

  it("rejects passwords outside the character and byte limits", async () => {
    await expect(hashPassword("short")).rejects.toThrow(RangeError);
    await expect(hashPassword("🙂".repeat(65))).rejects.toThrow(RangeError);
  });

  it("issues a token with an independently storable digest", () => {
    const { token, digest } = issueSessionToken();
    expect(token).not.toBe(digest);
    expect(digestSessionToken(token)).toBe(digest);
    expect(digestSessionToken("invalid")).toBeNull();
  });

  it.each(["//example.org", "/\\example.org", "/a/..//example.org", "https://example.org", "/\texample.org"])(
    "rejects return path %j",
    candidate => expect(safeReturnPath(candidate)).toBe("/"),
  );

  it("retains valid application paths and query strings", () => {
    expect(safeReturnPath("/orders?day=2026-12-03")).toBe("/orders?day=2026-12-03");
  });
});
