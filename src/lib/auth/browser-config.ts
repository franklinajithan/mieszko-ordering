import "server-only";
import { isIP } from "node:net";

/** Enable the account UI only with a verified origin and a separate audit key. */
export function browserAuthConfig() {
  const secret = process.env.MRMS_AUTH_AUDIT_KEY;
  const configured = process.env.MRMS_AUTH_ORIGIN;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret) || !configured) return null;

  try {
    const url = new URL(configured);
    const loopback = url.hostname === "127.0.0.1" && process.env.MRMS_AUTH_ALLOW_LOCAL_HTTP === "1";
    if (url.origin !== configured || (url.protocol !== "https:" && !(loopback && url.protocol === "http:"))) return null;
    const secure = url.protocol === "https:";
    return { secret, origin: url.origin, secure, cookie: secure ? "__Host-mrms-session" : "mrms-local-session" };
  } catch {
    return null;
  }
}

export function browserNetwork(request: Request, secure: boolean) {
  if (!secure) return "127.0.0.1";
  const address = request.headers.get("x-mrms-client-ip")?.trim();
  if (!address) return null;
  const version = isIP(address);
  if (version === 4) return address;
  if (version === 6 && !address.includes("%")) return new URL(`http://[${address}]`).hostname;
  return null;
}
