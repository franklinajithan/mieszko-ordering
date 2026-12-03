import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { readSession, sessionDurations } from "@/lib/auth/session";

export default async function SecurityPage() {
  const config = browserAuthConfig();
  if (!config) notFound();
  const account = await readSession((await cookies()).get(config.cookie)?.value);
  if (!account) redirect("/login");
  if (!account.can_manage_users) notFound();

  const settings = [
    ["Session lifetime", `${sessionDurations.standard / 3600} hours`],
    ["Remember me", `${sessionDurations.remembered / 86400} days`],
    ["Failed sign-in window", "15 minutes, with separate limits per username and client address"],
    ["Password recovery", "Administrator-issued temporary password, followed by a required password change"],
    ["Session cookies", config.secure ? "HTTPS, HttpOnly, SameSite=Lax" : "Local validation, HttpOnly, SameSite=Lax"],
  ];
  const content = (
    <div className="mx-auto min-h-screen max-w-4xl px-4 py-8">
      <Link href="/account/users" className="text-sm font-semibold text-blue-800 underline">User management</Link>
      <h1 className="mt-2 text-2xl font-semibold">Security settings</h1>
      <dl className="mt-5 divide-y divide-slate-200 rounded-lg border border-slate-300 bg-white px-4">
        {settings.map(([label, value]) => (
          <div key={label} className="grid gap-1 py-3 text-sm sm:grid-cols-2">
            <dt className="font-semibold">{label}</dt><dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  return process.env.MRMS_AUTH_ENFORCE === "1" ? <AppShell>{content}</AppShell> : content;
}
