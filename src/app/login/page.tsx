import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { readSession } from "@/lib/auth/session";
import { PasswordInput } from "./password-input";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const config = browserAuthConfig();
  if (!config) notFound();
  if (await readSession((await cookies()).get(config.cookie)?.value)) redirect("/account");
  const { error } = await searchParams;

  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 px-4 py-12">
      <section className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <p className="text-sm font-semibold text-emerald-800">Mieszko Retail Management System</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">Sign in</h1>
        {error && <p role="alert" className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-950">
          {error === "limited" ? "Sign-in is temporarily limited. Try again later." : "The username or password was not accepted."}
        </p>}
        <form method="post" action="/api/identity" className="mt-6 space-y-4">
          <input type="hidden" name="action" value="sign-in" />
          <div>
            <label htmlFor="username" className="block text-sm font-medium text-slate-800">Username</label>
            <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
              required maxLength={64} className="mt-1 w-full rounded-md border border-slate-300 p-2.5" />
          </div>
          <PasswordInput />
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" name="remember" /> Keep me signed in for seven days
          </label>
          <button className="w-full rounded-md bg-emerald-800 px-4 py-2.5 font-medium text-white hover:bg-emerald-900">
            Sign in
          </button>
        </form>
      </section>
    </main>
  );
}
