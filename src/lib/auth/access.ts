import "server-only";
import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { browserAuthConfig, browserNetwork } from "./browser-config";
import { digestSessionToken } from "./credentials";
import { apiRule, scopedModules } from "./route-catalog";
import { readSession } from "./session";
import { mrmsAutomationEnabled } from "@/lib/mrms-automation";

export function mrmsAuthEnforced() {
  return process.env.MRMS_AUTH_ENFORCE === "1";
}

export function readOnlyMethod(method: string) {
  return method === "GET" || method === "HEAD";
}

export function trustedBrowserRequest(request: Request, config: NonNullable<ReturnType<typeof browserAuthConfig>>) {
  if (!config.secure) return true;
  return request.headers.get("host")?.toLowerCase() === new URL(config.origin).host &&
    request.headers.get("x-forwarded-proto") === "https" && Boolean(browserNetwork(request, true));
}

export async function canAccessScoped(digest: string, module: string, action: string, alternate?: string) {
  const [row] = await getDb().execute<{ allowed: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.stores
      WHERE mrms_identity.store_session_allows(${digest}, ${module}, ${action}, id)
      OR (${alternate ?? null}::text IS NOT NULL AND
          mrms_identity.store_session_allows(${digest}, ${module}, ${alternate ?? null}, id))
    ) AS allowed
  `);
  return Boolean(row?.allowed);
}

export async function auditAccessDenied(userId: string, request: Request, config: NonNullable<ReturnType<typeof browserAuthConfig>>) {
  const network = browserNetwork(request, config.secure);
  const client = network ? createHmac("sha256", config.secret).update("network:" + network).digest("hex") : null;
  try {
    await getDb().execute(sql`
      INSERT INTO mrms_identity.audit_log (actor_id, subject_user_id, event, outcome, client_digest)
      VALUES (${userId}, ${userId}, 'access_denied', 'denied', ${client})
    `);
  } catch {
    console.error("MRMS could not record a denied request.");
  }
}

function failure(status: number) {
  const error = status === 401 ? "Sign-in required." : status === 403 ? "Access denied." : "Access service unavailable.";
  return NextResponse.json({ success: false, error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function authorizeApi(request: Request) {
  if (!mrmsAuthEnforced()) return null;
  const config = browserAuthConfig();
  if (!config || !trustedBrowserRequest(request, config)) return failure(503);

  try {
    const token = (await cookies()).get(config.cookie)?.value;
    const account = await readSession(token);
    if (!account || !token) return failure(401);
    const url = new URL(request.url);
    const rule = apiRule(url.pathname, request.method, url.searchParams);
    const sameOrigin = readOnlyMethod(request.method) || request.headers.get("origin") === config.origin;
    if (sameOrigin && rule && !account.must_change_password) {
      if (scopedModules.has(rule.module)) {
        const digest = digestSessionToken(token);
        if (digest && await canAccessScoped(digest, rule.module, rule.action)) return null;
      } else if (account.can_manage_users) {
        if (rule.action === "report-worker" || rule.action === "sales-report-worker") {
          if (mrmsAutomationEnabled(rule.action)) return null;
        } else if (rule.action === "import-worker" || rule.action === "till-receive-worker" || rule.action === "promotion-worker") {
          if (mrmsAutomationEnabled(rule.action)) {
            const [target] = await getDb().execute<{ isolated: boolean }>(sql`
              SELECT current_database() = 'mieszko_mrms_v2' AS isolated
            `);
            if (target?.isolated) return null;
            return failure(503);
          }
        } else {
          return null;
        }
      }
    }
    await auditAccessDenied(account.id, request, config);
    return failure(403);
  } catch {
    return failure(503);
  }
}

export function guardApi<RequestType extends Request, Args extends unknown[], Result extends Response>(
  handler: (request: RequestType, ...args: Args) => Promise<Result>,
) {
  return async (request: RequestType, ...args: Args) => {
    const denied = await authorizeApi(request);
    if (denied) return denied;
    const response = await handler(request, ...args);
    if (mrmsAuthEnforced()) response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
}

export async function disabledOfficeAction(_request: Request) {
  return NextResponse.json({ error: "This automation action is disabled in MRMS." }, {
    status: 403, headers: { "Cache-Control": "private, no-store" },
  });
}
