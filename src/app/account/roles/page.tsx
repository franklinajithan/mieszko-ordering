import { AppShell } from "@/components/layout/app-shell";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { roleMatrix } from "@/lib/auth/admin";
import { browserAuthConfig } from "@/lib/auth/browser-config";

const moduleLabels: Record<string, string> = {
  delivery: "Delivery imports", delivery_quality: "Delivery data quality", invoice: "Invoices", purchase: "Purchase history",
};

export default async function RolesPage({ searchParams }: { searchParams: Promise<{ role?: string; result?: string }> }) {
  const config = browserAuthConfig();
  if (!config) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token) redirect("/login");
  const matrix = await roleMatrix(token);
  if (!matrix) notFound();
  const { role, result } = await searchParams;
  const selected = matrix.roles.find(item => item.code === role) ?? matrix.roles.find(item => item.code === "store_manager");
  if (!selected) notFound();

  const content = (
    <div className="mx-auto min-h-screen max-w-4xl px-4 py-8">
      <Link href="/account/users" className="text-sm font-semibold text-blue-800 underline">User management</Link>
      <h1 className="mt-2 text-2xl font-semibold">Roles and permissions</h1>
      <p className="mt-2 text-sm text-slate-600">Grants in these modules apply to the stores assigned to each user.</p>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Role
          <select name="role" defaultValue={selected.code} className="rounded border border-slate-300 p-2">
            {matrix.roles.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select>
        </label>
        <button className="rounded border border-slate-300 px-4 py-2 text-sm">Open role</button>
      </form>
      {result && <p role="status" className="mt-3 text-sm">
        {result === "saved" ? "Permissions saved. Assigned users must sign in again." : "Could not save these permissions."}
      </p>}
      {selected.code === "super_admin" ? (
        <p className="mt-5 text-sm">Super Admin has access to every enabled module and store.</p>
      ) : (
        <form action="/api/identity" method="post" className="mt-5 space-y-4">
          <input name="action" type="hidden" value="save-role-grants" />
          <input name="role" type="hidden" value={selected.code} />
          {Object.entries(moduleLabels).map(([module, label]) => (
            <fieldset key={module} className="flex flex-wrap gap-4 rounded-lg border border-slate-300 p-4">
              <legend className="px-1 font-semibold">{label}</legend>
              {matrix.permissions.filter(permission => permission.module === module).map(permission => (
                <label key={permission.action} className="flex items-center gap-2 text-sm capitalize">
                  <input type="checkbox" name="grant" value={module + ":" + permission.action}
                    defaultChecked={matrix.grants.some(grant => grant.role_code === selected.code &&
                      grant.module === module && grant.action === permission.action)} />
                  {permission.action.replaceAll("_", " ")}
                </label>
              ))}
            </fieldset>
          ))}
          <button className="rounded bg-slate-900 px-4 py-2 font-semibold text-white">Save permissions</button>
        </form>
      )}
    </div>
  );
  return process.env.MRMS_AUTH_ENFORCE === "1" ? <AppShell>{content}</AppShell> : content;
}
