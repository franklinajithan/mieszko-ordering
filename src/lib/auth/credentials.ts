import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const profile = "scrypt-v1";
const options = { N: 2 ** 17, r: 8, p: 1, maxmem: 160 * 1024 * 1024 };
const saltBytes = 16;
const keyBytes = 32;
const maximumPasswordBytes = 256;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyBytes, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** Validate new passwords without trimming or normalising the supplied password. */
export function validateNewPassword(password: string): boolean {
  return Buffer.byteLength(password, "utf8") <= maximumPasswordBytes && [...password].length >= 15;
}

export async function hashPassword(password: string): Promise<string> {
  if (!validateNewPassword(password)) throw new RangeError("Password does not meet length requirements");
  const salt = randomBytes(saltBytes);
  const key = await derive(password, salt);
  return [profile, salt.toString("hex"), key.toString("hex")].join("$");
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  if (Buffer.byteLength(password, "utf8") > maximumPasswordBytes) return false;
  const parts = encoded.split("$");
  if (
    parts.length !== 3 ||
    parts[0] !== profile ||
    !/^[a-f0-9]{32}$/.test(parts[1]) ||
    !/^[a-f0-9]{64}$/.test(parts[2])
  ) return false;

  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  return timingSafeEqual(await derive(password, salt), expected);
}

export function digestSessionToken(token: string): string | null {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return createHash("sha256").update(Buffer.from(token, "hex")).digest("hex");
}

export function issueSessionToken(): { token: string; digest: string } {
  const secret = randomBytes(32);
  return {
    token: secret.toString("hex"),
    digest: createHash("sha256").update(secret).digest("hex"),
  };
}

/** Require an application-relative destination on the configured HTTPS origin. */
export function safeReturnPath(candidate: string | null): string {
  if (!candidate?.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\")) return "/";
  if ([...candidate].some(character => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)) return "/";
  const reference = "https://mieszko.invalid";
  try {
    const url = new URL(candidate, reference);
    if (url.origin !== reference || url.pathname.startsWith("//")) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
