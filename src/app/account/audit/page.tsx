import { AppShell } from "@/components/layout/app-shell";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { securityAudit } from "@/lib/auth/admin";
import { auditFilters } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const config = browserAuthConfig();
  if (!config) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token) redirect("/login");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(key, value);
  const filters = auditFilters(params);
  const result = await securityAudit(token, filters);
  if (!result) notFound();
  const rows = result.slice(0, 50);
  const query = new URLSearchParams({ event: filters.event, actor: filters.actor });

  const content = (
    <div className="mx-auto min-h-screen max-w-6xl px-4 py-8">
      <Link href="/account/users" className="text-sm font-semibold text-blue-800 underline">User management</Link>
      <h1 className="mt-2 text-2xl font-semibold">Audit logs</h1>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Event code
          <input name="event" defaultValue={filters.event} maxLength={64} className="rounded border border-slate-300 p-2" />
        </label>
        <label className="grid gap-1 text-sm">Actor username
          <input name="actor" defaultValue={filters.actor} maxLength={64} className="rounded border border-slate-300 p-2" />
        </label>
        <button className="rounded bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Filter logs</button>
        <Link href={`/api/administration/audit?${query}`} className="px-2 py-2 text-sm font-semibold text-blue-800 underline">Export Excel</Link>
      </form>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-100">
            <tr>{["Time (UK)", "Actor", "Target", "Event", "Outcome", "Client fingerprint"].map(column => <th key={column} scope="col" className="p-3">{column}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map(row => <tr key={row.id}>
              <td className="whitespace-nowrap p-3">{row.london_time}</td>
              <td className="p-3">{row.actor ?? "—"}</td>
              <td className="p-3">{row.target ?? row.resource ?? "—"}</td>
              <td className="p-3">{row.event}</td>
              <td className="p-3">{row.outcome}</td>
              <td className="p-3">{row.client ?? "—"}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="mt-4 text-sm">No events matched.</p>}
      {result.length > rows.length && <Link href={`/account/audit?${new URLSearchParams({ ...Object.fromEntries(query), before: rows.at(-1)!.id })}`}
        className="mt-5 inline-block text-sm font-semibold text-blue-800 underline">Next page</Link>}
    </div>
  );
  return process.env.MRMS_AUTH_ENFORCE === "1" ? <AppShell>{content}</AppShell> : content;
}
