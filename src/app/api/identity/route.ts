import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { manageAccount, saveRoleGrants } from "@/lib/auth/admin";
import { accountChange } from "@/lib/auth/admin-form";
import { mrmsAuthEnforced, trustedBrowserRequest } from "@/lib/auth/access";
import { browserAuthConfig, browserNetwork } from "@/lib/auth/browser-config";
import { saveNavigationPreference } from "@/lib/auth/navigation";
import { validateNewPassword } from "@/lib/auth/credentials";
import { readUrlEncodedForm } from "@/lib/http/url-encoded-form";
import { changePassword, endSessions, readSession, requestPasswordReset, signIn, signOut } from "@/lib/auth/session";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const config = browserAuthConfig();
  if (!config) return new Response(null, { status: 404, headers: noStore });
  if (mrmsAuthEnforced() && !trustedBrowserRequest(request, config)) return new Response(null, { status: 503, headers: noStore });
  if (request.headers.get("origin") !== config.origin) {
    return new Response(null, { status: 403, headers: noStore });
  }
  const form = await readUrlEncodedForm(request, 4096);
  if (!form) return new Response(null, { status: 400, headers: noStore });
  const network = browserNetwork(request, config.secure);
  if (!network) return new Response(null, { status: 503, headers: noStore });
  const token = (await cookies()).get(config.cookie)?.value;
  const redirect = (path: string) => NextResponse.redirect(new URL(path, config.origin), { status: 303, headers: noStore });
  const cookieOptions = { httpOnly: true, secure: config.secure, sameSite: "lax" as const, path: "/" };

  try {
    const action = form.get("action");
    if (action !== "sign-in" && action !== "request-password-reset" && !await readSession(token)) {
      return new Response(null, { status: 401, headers: noStore });
    }
    switch (action) {
      case "request-password-reset": {
        const username = (form.get("username") ?? "").trim().toLowerCase();
        if (/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username)) {
          await requestPasswordReset(username, network, config.secret);
        }
        return redirect("/login/recovery?submitted=1");
      }
      case "sign-out-everywhere":
      case "sign-out-others": {
        if (!token || !await endSessions(token, action === "sign-out-everywhere")) {
          return new Response(null, { status: 401, headers: noStore });
        }
        if (action === "sign-out-others") return redirect("/account?revoked=1");
        const response = redirect("/login");
        response.cookies.set(config.cookie, "", { ...cookieOptions, maxAge: 0 });
        return response;
      }
      case "sign-in": {
        const username = (form.get("username") ?? "").trim().toLowerCase();
        const password = form.get("password") ?? "";
        if (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username) || !password || Buffer.byteLength(password) > 256) {
          return redirect("/login?error=invalid");
        }
        const remember = form.get("remember") === "on";
        const result = await signIn(username, password, remember, network, config.secret, token);
        if (typeof result === "string") return redirect(`/login?error=${result}`);
        const response = redirect("/account");
        response.cookies.set(config.cookie, result.token, { ...cookieOptions, ...(remember && { maxAge: result.duration }) });
        return response;
      }
      case "sign-out": {
        await signOut(token);
        const response = redirect("/login");
        response.cookies.set(config.cookie, "", { ...cookieOptions, maxAge: 0 });
        return response;
      }
      case "change-password": {
        if (!token) return redirect("/login");
        const current = form.get("current") ?? "";
        const replacement = form.get("replacement") ?? "";
        if (!validateNewPassword(replacement) || replacement === current || replacement !== form.get("confirmation")) {
          return redirect("/account?error=rules");
        }
        const result = await changePassword(token, current, replacement, network, config.secret);
        if (typeof result === "string") return redirect(`/account?error=${result}`);
        const response = redirect("/account?changed=1");
        response.cookies.set(config.cookie, result.token, cookieOptions);
        return response;
      }
      case "navigation-preference":
        if (!token || !await saveNavigationPreference(token, form)) {
          return new Response(null, { status: 403, headers: noStore });
        }
        return new Response(null, { status: 204, headers: noStore });
      case "save-role-grants": {
        if (!token) return new Response(null, { status: 401, headers: noStore });
        const role = form.get("role") ?? "";
        if (!/^[a-z_]{1,50}$/.test(role)) return redirect("/account/roles?result=invalid");
        const result = await saveRoleGrants(token, role, [...new Set(form.getAll("grant"))]);
        if (result === "forbidden") return new Response(null, { status: 403, headers: noStore });
        return redirect(`/account/roles?role=${role}&result=${result}`);
      }
      case "manage-account": {
        if (!token) return redirect("/login");
        const change = accountChange(form);
        if (!change) return redirect("/account/users?result=invalid");
        const result = await manageAccount(token, change);
        if (result === "forbidden") return new Response(null, { status: 403, headers: noStore });
        return redirect(`/account/users?result=${result}`);
      }
      default:
        return new Response(null, { status: 400, headers: noStore });
    }
  } catch {
    return new Response("Account service is temporarily unavailable.", { status: 503, headers: noStore });
  }
}
