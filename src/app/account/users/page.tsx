import { AppShell } from "@/components/layout/app-shell";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { listUsers } from "@/lib/auth/admin";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";

const messages: Record<string, string> = {
  saved: "Account changes saved.",
  duplicate: "That username already exists.",
  invalid: "Check the account details and try again.",
  self: "Use Your account to manage your own password and session.",
  busy: "Another account change is in progress. Try again shortly.",
};

export default async function UsersPage({ searchParams }: {
  searchParams: Promise<{ after?: string; result?: string; q?: string; status?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token) redirect("/login");
  const { after, result, q, status } = await searchParams;
  const search = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const filter = status === "active" || status === "inactive" ? status : "";
  const data = await listUsers(token, userId(typeof after === "string" ? after : null) ?? "0", search.toLowerCase(), filter);
  if (!data) notFound();
  const { roles, stores, actor } = data;
  const users = data.users.slice(0, 30);

  const content = (
    <div className="mx-auto min-h-screen max-w-4xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">User management</h1>
      <nav aria-label="Administration" className="mt-3 flex flex-wrap gap-4 text-sm font-semibold text-blue-800">
        <Link href="#store-access">Store access and sessions</Link>
        <Link href="#login-history">Login history</Link>
        <Link href="/account/roles">Roles and permissions</Link>
        <Link href="/account/audit">Audit logs</Link>
        <Link href="/account/security">Security settings</Link>
      </nav>
      <form method="get" className="mt-5 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Find a user
          <input name="q" type="search" defaultValue={search} maxLength={100} className="rounded border border-slate-300 p-2" />
        </label>
        <label className="grid gap-1 text-sm">Status
          <select name="status" defaultValue={filter} className="rounded border border-slate-300 p-2">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <button className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Filter users</button>
      </form>
      {result && Object.hasOwn(messages, result) && <p role="status" className="mt-3">{messages[result]}</p>}
      <details className="my-5 rounded-lg border border-slate-300 p-4">
        <summary className="cursor-pointer font-medium">Create account</summary>
        <form action="/api/identity" method="post" className="mt-4 grid max-w-sm gap-3">
          <input name="action" type="hidden" value="manage-account" />
          <input name="admin-action" type="hidden" value="create" />
          <label>Username <input name="username" required maxLength={64} className="w-full rounded border p-2" /></label>
          <label>Display name <input name="name" required maxLength={160} className="w-full rounded border p-2" /></label>
          <label>Temporary password <input name="temporary-password" type="password" autoComplete="new-password"
            minLength={15} maxLength={256} required className="w-full rounded border p-2" /></label>
          <button className="rounded bg-emerald-800 px-4 py-2 text-white">Create user</button>
        </form>
      </details>
      <ul id="store-access" className="space-y-3">
        {users.map(user => (
          <li key={user.id} className="rounded-lg border border-slate-300 p-4">
            <details>
              <summary className="cursor-pointer font-medium">{user.display_name} ({user.username}) · {user.is_active ? "Active" : "Inactive"}</summary>
              <p className="mt-2 text-sm text-slate-600">
                {user.last_login ? `Last sign-in ${user.last_login} UK · ` : "No sign-in recorded · "}
                {user.active_sessions} active sessions
                {user.locked && " · Temporarily locked"}
                {user.reset_pending && " · Password reset requested"}
              </p>
              <p className="mt-1 text-sm text-slate-600">
                {user.roles.includes("super_admin") ? "All permissions and stores"
                  : `${user.roles.length} roles · ${user.all_stores ? "All stores" : stores.filter(store => user.stores.includes(store.id)).map(store => store.name).join(", ") || "No stores"}`}
              </p>
              {user.permissions.length > 0 && <p className="mt-1 text-sm text-slate-600">
                Role grants {user.permissions.map(permission => permission.replaceAll("_", " ").replace(":", " / ")).join(", ")}
              </p>}
              {user.id === actor ? <p className="mt-3">This is your account.</p> : <>
                <form action="/api/identity" method="post" className="mt-3 space-y-3">
                  <input name="action" type="hidden" value="manage-account" />
                  <input name="admin-action" type="hidden" value="access" />
                  <input name="user" type="hidden" value={user.id} />
                  <label className="block">Display name <input name="name" defaultValue={user.display_name}
                    required maxLength={160} className="rounded border p-1.5" /></label>
                  <label className="block"><input name="active" type="checkbox" defaultChecked={user.is_active} /> Active</label>
                  <fieldset className="grid gap-2 sm:grid-cols-2">
                    <legend className="font-medium">Roles</legend>
                    {roles.map(role => <label key={role.code}><input type="checkbox" name="role" value={role.code}
                      defaultChecked={user.roles.includes(role.code)} /> {role.name}</label>)}
                  </fieldset>
                  <fieldset className="grid gap-2 sm:grid-cols-2">
                    <legend className="font-medium">Stores</legend>
                    <label className="sm:col-span-2"><input type="checkbox" name="all-stores"
                      defaultChecked={user.all_stores} /> All active stores, including new stores</label>
                    {stores.map(store => <label key={store.id}><input type="checkbox" name="store" value={store.id}
                      defaultChecked={user.stores.includes(store.id)} /> {store.name}</label>)}
                  </fieldset>
                  <button className="rounded bg-emerald-800 px-4 py-2 text-white">Save access</button>
                </form>
                <form action="/api/identity" method="post" className="mt-4 flex flex-wrap items-end gap-2">
                  <input name="action" type="hidden" value="manage-account" />
                  <input name="user" type="hidden" value={user.id} />
                  <label>New temporary password <input name="temporary-password" type="password" autoComplete="new-password"
                    minLength={15} maxLength={256} className="block rounded border p-1.5" /></label>
                  <button name="admin-action" value="reset" className="rounded border px-3 py-1.5">Reset password</button>
                  <button name="admin-action" value="unlock" className="rounded border px-3 py-1.5">Unlock account</button>
                  <button name="admin-action" value="revoke" className="rounded border px-3 py-1.5">Revoke sessions</button>
                </form>
              </>}
            </details>
          </li>
        ))}
      </ul>
      {data.users.length > users.length && <Link href={`/account/users?${new URLSearchParams({ after: users.at(-1)!.id, q: search, status: filter })}`} className="mt-4 inline-block underline">Next page</Link>}
      <details id="login-history" className="my-4 rounded-lg border border-slate-300 p-4">
        <summary className="cursor-pointer font-medium">Recent login history</summary>
        {data.attempts.length ? <ul className="mt-3 space-y-1 text-sm">
          {data.attempts.map(row => <li key={row.id}>{row.london_time} · {row.username ?? "Unknown user"} · {row.outcome}</li>)}
        </ul> : <p className="mt-3 text-sm">No attempts recorded.</p>}
      </details>
      <details className="my-4 rounded-lg border border-slate-300 p-4">
        <summary className="cursor-pointer font-medium">Recent security audit</summary>
        {data.audit.length ? <ul className="mt-3 space-y-1 text-sm">
          {data.audit.map(row => <li key={row.id}>
            {row.london_time} · {row.actor ?? "System"} · {row.event.replaceAll("_", " ")} · {row.subject ?? "—"}
          </li>)}
        </ul> : <p className="mt-3 text-sm">No audit events recorded.</p>}
      </details>
    </div>
  );
  return process.env.MRMS_AUTH_ENFORCE === "1" ? <AppShell>{content}</AppShell> : content;
}
