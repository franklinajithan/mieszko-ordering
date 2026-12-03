import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { auditAccessDenied, canAccessScoped, mrmsAuthEnforced, readOnlyMethod, trustedBrowserRequest } from "@/lib/auth/access";
import { isReviewedApiPath, pageModule, scopedModules } from "@/lib/auth/route-catalog";
import { readSession } from "@/lib/auth/session";

const noStore = { "Cache-Control": "private, no-store" };

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (!mrmsAuthEnforced()) {
    if (process.env.DATABASE_URL?.trim() || path === "/setup" || path.startsWith("/setup/")) return NextResponse.next();
    if (path.startsWith("/api/")) {
      return NextResponse.json({
        success: false,
        error: "DATABASE_URL is not set. Configure PostgreSQL — see /setup for instructions.",
      }, { status: 503 });
    }
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  const auth = browserAuthConfig();
  if (!auth || !process.env.DATABASE_URL?.trim() || !trustedBrowserRequest(request, auth)) {
    return new NextResponse("Access service unavailable.", { status: 503, headers: noStore });
  }

  const api = path === "/api" || path.startsWith("/api/");
  const isRead = readOnlyMethod(request.method);
  if ((isRead && (path === "/login" || path === "/login/recovery")) ||
    (path === "/api/identity" && request.method === "POST")) return NextResponse.next({ headers: noStore });

  const go = (destination: string) => NextResponse.redirect(new URL(destination, auth.origin), { status: 303, headers: noStore });

  try {
    const token = request.cookies.get(auth.cookie)?.value;
    const account = await readSession(token);
    if (!account) return api
      ? NextResponse.json({ success: false, error: "Sign-in required." }, { status: 401, headers: noStore })
      : go("/login");

    if (api && isReviewedApiPath(path)) return NextResponse.next({ headers: noStore });
    if (isRead && path === "/account") return NextResponse.next({ headers: noStore });
    if (isRead && account.must_change_password && !api) return go("/account");

    const moduleKey = pageModule(path);
    if (isRead && moduleKey && token) {
      if (scopedModules.has(moduleKey)) {
        const digest = digestSessionToken(token);
        if (digest && await canAccessScoped(digest, moduleKey, "view", moduleKey === "delivery" ? "create" : undefined)) {
          return NextResponse.next({ headers: noStore });
        }
      } else if (account.can_manage_users) {
        return NextResponse.next({ headers: noStore });
      }
    }

    if (path === "/" && isRead) return go("/account");
    await auditAccessDenied(account.id, request, auth);
    if (api) return NextResponse.json({ success: false, error: "Access denied." }, { status: 403, headers: noStore });
    return new NextResponse("Access denied. Open Your account to view available modules.", { status: 403, headers: noStore });
  } catch {
    return new NextResponse("Access service unavailable.", { status: 503, headers: noStore });
  }
}

export const config = {
  matcher: ["/((?!_next/static/|favicon\\.ico$).*)"],
};
