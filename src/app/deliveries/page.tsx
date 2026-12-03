import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { userId } from "@/lib/auth/admin-form";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryHistory, deliveryImportsEnabled } from "@/lib/deliveries/imports";

export default async function DeliveryImportsPage({ searchParams }: {
  searchParams: Promise<{ before?: string; error?: string; result?: string; batch?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const { before, error, result, batch } = await searchParams;
  const counts = typeof batch === "string" ? /^([0-4])-([0-4])-([0-4])$/.exec(batch) : null;
  const { stores, imports } = await deliveryHistory(digest, userId(before ?? null));
  const rows = imports.slice(0, 30);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">Delivery workbook imports</h1>
      {error && <p role="alert" className="mt-3 rounded bg-amber-50 p-3">{error.slice(0, 300)}</p>}
      {result === "saved" && <p role="status" className="mt-3">Workbook imported.</p>}
      {result === "duplicate" && <p role="status" className="mt-3">This workbook was already imported for the selected store.</p>}
      {counts && <p role="status" className="mt-3">{counts[1]} imported · {counts[2]} already imported · {counts[3]} failed</p>}
      {stores.length > 0 && <form action="/api/delivery-imports" method="post" encType="multipart/form-data"
        className="my-5 grid max-w-xl gap-4 rounded-lg border border-slate-300 p-4">
        <div>
          <label htmlFor="delivery-store" className="font-medium">Store</label>
          <select id="delivery-store" name="store" required className="mt-1 block w-full rounded border p-2">
            <option value="">Select a store</option>
            {stores.map(store => <option key={store.id} value={store.id}>{store.name} ({store.code})</option>)}
          </select>
        </div>
        <label className="font-medium">XLSX workbook
          <input name="workbook" type="file" accept=".xlsx" required multiple className="mt-1 block w-full rounded border p-2" />
        </label>
        <label className="font-medium">Column mapping
          <textarea name="mapping" rows={9} maxLength={8192} required className="mt-1 block w-full rounded border p-2 font-mono text-sm"
            aria-describedby="delivery-mapping-help" />
        </label>
        <p id="delivery-mapping-help" className="text-sm text-slate-600">
          Enter JSON with <code>worksheet</code>, <code>headerRow</code>, and <code>columns</code>.
          Map <code>deliveryId</code>, <code>deliveryDate</code>, <code>store</code>, <code>supplierId</code>,
          and <code>deliveredQuantity</code> to your workbook’s exact headings.
          Choose up to four files with the same mapping and store.
        </p>
        <button className="justify-self-start rounded bg-emerald-800 px-4 py-2 font-medium text-white">Import workbook</button>
      </form>}
      <h2 className="mb-2 mt-6 text-lg font-semibold">Import history</h2>
      {rows.length === 0 ? <p>No delivery imports are available for your stores.</p> :
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b"><th className="p-2">Workbook</th><th className="p-2">Store</th>
              <th className="p-2">Rows</th><th className="p-2">Imported (London)</th><th className="p-2">Original</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.id} className="border-b">
              <td className="p-2"><Link className="text-emerald-800 underline" href={`/deliveries/${row.id}`}>{row.name}</Link></td>
              <td className="p-2">{row.store}</td><td className="p-2">{row.count}</td>
              <td className="p-2">{row.local_time}</td>
              <td className="p-2">{row.can_export && <a className="text-emerald-800 underline" href={`/api/delivery-imports/${row.id}`}
                aria-label={`Download ${row.name}`}>Download</a>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      {imports.length > rows.length && <Link className="mt-4 inline-block underline"
        href={`/deliveries?before=${rows.at(-1)!.id}`}>Older imports</Link>}
    </main>
  );
}
