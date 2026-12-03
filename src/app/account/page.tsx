import { AppShell } from "@/components/layout/app-shell";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { canViewInvoices, invoicesEnabled } from "@/lib/invoices/register";
import { accountDetails, readSession } from "@/lib/auth/session";
import { deliveryImportsEnabled, deliveryNavigation } from "@/lib/deliveries/imports";

const fields = [
  { name: "current", label: "Current password", complete: "current-password" },
  { name: "replacement", label: "New password", complete: "new-password" },
  { name: "confirmation", label: "Confirm new password", complete: "new-password" },
];

export default async function AccountPage({ searchParams }: {
  searchParams: Promise<{ error?: string; changed?: string; revoked?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const account = await readSession(token);
  if (!account) redirect("/login");
  const digest = token && digestSessionToken(token);
  const access = digest && !account.must_change_password && deliveryImportsEnabled() ? await deliveryNavigation(digest) : null;
  const invoiceAccess = digest && !account.must_change_password && invoicesEnabled() && await canViewInvoices(digest);
  const details = token ? await accountDetails(token) : null;
  if (!details) redirect("/login");
  const { error, changed, revoked } = await searchParams;
  const errorMessage = error === "limited" ? "Password verification is temporarily limited. Try again later."
    : error === "rules" ? "Enter a different password of at least 15 characters and confirm it."
    : "The current password was not accepted.";

  const content = (
    <div className="grid min-h-screen place-items-center bg-slate-100 px-4 py-12">
      <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-7 shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-950">Your account</h1>
            <p className="text-sm text-slate-700">{account.display_name}</p>
          </div>
          <form method="post" action="/api/identity">
            <input type="hidden" name="action" value="sign-out" />
            <button className="rounded-md border border-slate-300 px-3 py-2 text-sm">Sign out</button>
          </form>
        </header>
        <dl className="mt-4 grid gap-3 rounded-lg bg-slate-100 p-4 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold">Username</dt><dd>{account.username}</dd></div>
          <div><dt className="font-semibold">Roles</dt><dd>{details.roles.join(", ") || "No roles assigned"}</dd></div>
          <div><dt className="font-semibold">Assigned stores</dt><dd>{details.all_stores ? "All active stores" : details.stores.join(", ") || "No stores assigned"}</dd></div>
          <div><dt className="font-semibold">Last sign-in</dt><dd>{details.last_login ? `${details.last_login} UK time` : "No sign-in recorded"}</dd></div>
        </dl>
        {account.can_manage_users && <Link href="/" className="mr-4 mt-4 inline-block text-sm font-medium text-emerald-800 underline">Management dashboard</Link>}
        {account.can_manage_users && <Link href="/account/users" className="mt-4 inline-block text-sm font-medium text-emerald-800 underline">
          Manage users
        </Link>}
        {(access?.delivery || access?.purchase || access?.quality || invoiceAccess) && <nav aria-label="Retail operations" className="mt-3 flex flex-wrap gap-4">
          {invoiceAccess && <Link href="/invoices" className="text-sm font-medium text-emerald-800 underline">Supplier invoices</Link>}
          {access?.delivery && <Link href="/deliveries" className="text-sm font-medium text-emerald-800 underline">Delivery workbook imports</Link>}
          {access?.quality && <Link href="/delivery-quality" className="text-sm font-medium text-emerald-800 underline">Delivery data quality</Link>}
          {access?.purchase && <Link href="/purchase-history" className="text-sm font-medium text-emerald-800 underline">Product purchase history</Link>}
        </nav>}
        {account.must_change_password && <p className="mt-4 rounded-md bg-amber-50 p-3 text-sm">
          Change your temporary password to activate account access.
        </p>}
        {changed && <p role="status" className="mt-4 text-sm text-emerald-800">Password changed. Other sessions were signed out.</p>}
        {revoked && <p role="status" className="mt-4 text-sm text-emerald-800">Other sessions were signed out.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-red-800">{errorMessage}</p>}
        <h2 id="change-password" className="mt-6 text-lg font-semibold">Change password</h2>
        <form method="post" action="/api/identity" className="mt-3 space-y-4">
          <input type="hidden" name="action" value="change-password" />
          {fields.map(({ name, label, complete }) => (
            <div key={name}>
              <label htmlFor={name} className="block text-sm font-medium text-slate-800">{label}</label>
              <input id={name} name={name} type="password" autoComplete={complete} required maxLength={256}
                minLength={name === "current" ? undefined : 15} className="mt-1 w-full rounded-md border border-slate-300 p-2.5" />
            </div>
          ))}
          <button className="rounded-md bg-emerald-800 px-4 py-2.5 font-medium text-white hover:bg-emerald-900">
            Change password
          </button>
        </form>
        <section className="mt-8 border-t border-slate-200 pt-5" aria-labelledby="active-sessions">
          <h2 id="active-sessions" className="text-lg font-semibold">Active sessions</h2>
          <ul className="my-3 divide-y divide-slate-200 text-sm">
            {details.sessions.map((session, index) => (
              <li key={index} className="py-2">
                {session.current ? "This session" : "Other session"} · Started {session.started} · Expires {session.expires} UK time
              </li>
            ))}
          </ul>
          <form method="post" action="/api/identity" className="flex flex-wrap gap-3">
            {details.sessions.some(session => !session.current) && <button name="action" value="sign-out-others"
              className="rounded border border-slate-300 px-3 py-2 text-sm">Sign out other sessions</button>}
            <button name="action" value="sign-out-everywhere"
              className="rounded border border-slate-300 px-3 py-2 text-sm">Sign out everywhere</button>
          </form>
        </section>
      </section>
    </div>
  );
  return process.env.MRMS_AUTH_ENFORCE === "1" && !account.must_change_password ? <AppShell>{content}</AppShell> : content;
}
