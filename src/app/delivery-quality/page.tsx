import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryImportsEnabled, deliveryNavigation } from "@/lib/deliveries/imports";
import { qualityIssues } from "@/lib/deliveries/quality";
import { qualityRules, qualityStatuses, readQualityStatus } from "@/lib/deliveries/quality-status";

export default async function DeliveryQualityPage({ searchParams }: {
  searchParams: Promise<{ status?: string; before?: string; result?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  if (!(await deliveryNavigation(digest)).quality) notFound();

  const search = await searchParams;
  const status = readQualityStatus(search.status);
  const before = userId(search.before ?? null);
  const results = await qualityIssues(digest, status, before);
  const rows = results.slice(0, 30);
  const next = rows.length < results.length
    ? new URLSearchParams({ ...(status && { status }), before: rows.at(-1)!.id }) : null;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">Delivery data quality</h1>
      <p className="mt-2 text-sm text-slate-700">Review anomalies detected in delivery workbook rows.</p>
      {search.result === "not-saved" && <p role="alert" className="my-3 rounded bg-amber-50 p-3">
        The review could not be saved. Reopen the issue to see its current status and available actions.
      </p>}
      <form action="/delivery-quality" className="my-5 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="quality-status" className="block text-sm font-medium">Status</label>
          <select id="quality-status" name="status" defaultValue={status ?? ""} className="mt-1 rounded border border-slate-300 p-2">
            <option value="">All statuses</option>
            {Object.entries(qualityStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <button className="rounded bg-emerald-800 px-4 py-2 text-white">Filter</button>
      </form>
      {rows.length ? <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b">
            {["Issue", "Store", "Supplier", "Severity", "Status", "Assigned to"].map(label => <th className="p-2" key={label}>{label}</th>)}
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.id} className="border-b">
            <td className="p-2"><Link href={`/delivery-quality/${row.id}`} className="font-medium text-emerald-800 underline">
              {qualityRules[row.rule]}
            </Link><p className="text-xs text-slate-600">{row.product ?? row.item_code ?? row.delivery} · row {row.source_row}</p></td>
            <td className="p-2">{row.store}</td><td className="p-2">{row.supplier}</td>
            <td className="p-2 capitalize">{row.severity}</td><td className="p-2">{qualityStatuses[row.status]}</td>
            <td className="p-2">{row.assignee ?? "Unassigned"}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No delivery issues match this filter.</p>}
      {next && <Link className="mt-4 inline-block underline" href={`/delivery-quality?${next}`}>Older issues</Link>}
    </main>
  );
}
