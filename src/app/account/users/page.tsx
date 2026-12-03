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
  searchParams: Promise<{ after?: string; result?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token) redirect("/login");
  const { after, result } = await searchParams;
  const data = await listUsers(token, userId(after ?? null) ?? "0");
  if (!data) notFound();
  const { roles, stores, actor } = data;
  const users = data.users.slice(0, 30);

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">User management</h1>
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
      <ul className="space-y-3">
        {users.map(user => (
          <li key={user.id} className="rounded-lg border border-slate-300 p-4">
            <details>
              <summary className="cursor-pointer font-medium">{user.display_name} ({user.username}) · {user.is_active ? "Active" : "Inactive"}</summary>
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
                  <button name="admin-action" value="revoke" className="rounded border px-3 py-1.5">Revoke sessions</button>
                </form>
              </>}
            </details>
          </li>
        ))}
      </ul>
      {data.users.length > users.length && <Link href={`/account/users?after=${users.at(-1)!.id}`} className="mt-4 inline-block underline">Next page</Link>}
      <details className="my-4 rounded-lg border border-slate-300 p-4">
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
    </main>
  );
}
