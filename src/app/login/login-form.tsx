"use client";

import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { PasswordInput } from "./password-input";

export const inputClass = "mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-950 outline-none focus-visible:border-blue-700 focus-visible:ring-2 focus-visible:ring-blue-700/25";

export function LoginForm() {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const reset = () => setPending(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <form method="post" action="/api/identity" className="mt-7 space-y-5"
      onSubmit={event => {
        if (pending) event.preventDefault();
        else setPending(true);
      }}>
      <input type="hidden" name="action" value="sign-in" />
      <div>
        <label htmlFor="username" className="block text-sm font-medium text-slate-800">Username</label>
        <input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
          required maxLength={64} className={inputClass} />
      </div>
      <PasswordInput />
      <div className="flex flex-col gap-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <label className="flex items-center gap-2 text-slate-700">
          <input type="checkbox" name="remember" className="size-4 accent-blue-800" />
          <span>Remember me <span className="text-slate-600">(7 days)</span></span>
        </label>
        <Link href="/login/recovery" className="w-fit font-semibold text-blue-800 underline-offset-4 hover:underline">
          Forgot password?
        </Link>
      </div>
      <button disabled={pending} aria-busy={pending}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 font-semibold text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700 disabled:cursor-wait disabled:opacity-75">
        {pending && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
