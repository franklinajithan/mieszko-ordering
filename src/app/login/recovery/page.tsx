import Link from "next/link";
import { notFound } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { AccessLayout } from "../access-layout";

export default async function RecoveryPage({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  if (!browserAuthConfig()) notFound();
  const { submitted } = await searchParams;

  return (
    <AccessLayout>
      <h1 id="access-heading" className="text-3xl font-semibold tracking-tight text-slate-950">Reset your password</h1>
      {submitted ? (
        <p role="status" className="mt-4 rounded-lg bg-blue-50 p-4 text-sm text-slate-800">
          If the username matches an active account, your request is available to a Mieszko administrator.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-slate-600">Ask a Mieszko administrator to issue a temporary password.</p>
          <form method="post" action="/api/identity" className="mt-6 space-y-4">
            <input type="hidden" name="action" value="request-password-reset" />
            <div>
              <label htmlFor="recovery-username" className="block text-sm font-medium text-slate-800">Username</label>
              <input id="recovery-username" name="username" autoComplete="username" autoCapitalize="none"
                spellCheck={false} required maxLength={64} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5" />
            </div>
            <button className="w-full rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white hover:bg-slate-800">
              Request password reset
            </button>
          </form>
        </>
      )}
      <Link href="/login" className="mt-6 inline-block text-sm font-semibold text-blue-800 underline">Back to sign in</Link>
    </AccessLayout>
  );
}
