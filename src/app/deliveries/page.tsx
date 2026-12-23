import { NebulaDownload } from "@/components/deliveries/nebula-download";
import { nebulaEnabled } from "@/lib/deliveries/nebula-jobs";
import Link from "next/link";
import {DeliveryStatusPolicy} from "@/components/deliveries/delivery-status-policy";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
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
  const showNebula = account.can_manage_users && nebulaEnabled();
  const { stores, imports } = showNebula ? { stores: [], imports: [] } : await deliveryHistory(digest, userId(before ?? null));
  const rows = imports.slice(0, 30);
  return (
    <main className="mx-auto max-w-[1536px] space-y-5 px-4 py-5 sm:px-6">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight">Delivery workbook imports</h1>
        <p className="mt-1 text-sm text-slate-600">Review source workbooks, verify delivery evidence and trace historical imports by store.</p>
      </header>
      {showNebula && <NebulaDownload/>}
      {!showNebula && <details className="rounded-xl border border-slate-200 bg-white" open>
        <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-slate-700">Delivery lifecycle and source status</summary>
        <div className="px-4 pb-4"><DeliveryStatusPolicy/></div>
      </details>}
      {error && <p role="alert" className="mt-3 rounded bg-amber-50 p-3">{error.slice(0, 300)}</p>}
      {result === "saved" && <p role="status" className="mt-3">Workbook imported.</p>}
      {result === "duplicate" && <p role="status" className="mt-3">This workbook was already imported for the selected store.</p>}
      {counts && <p role="status" className="mt-3">{counts[1]} imported · {counts[2]} already imported · {counts[3]} failed</p>}
      {!showNebula && stores.length > 0 && <details className="rounded-xl border border-slate-200 bg-white" open={!showNebula}><summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-slate-700">Manual Excel workbook import</summary><form action="/api/delivery-imports" method="post" encType="multipart/form-data"
        className="grid max-w-3xl gap-4 p-5">
        <div>
          <h2 className="mb-2 font-semibold">Import source workbook</h2>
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
          Map optional <code>status</code> to the exact MSP status column when present. Choose up to four files with the same mapping and store.
        </p>
        <button className="justify-self-start rounded bg-emerald-800 px-4 py-2 font-medium text-white">Import workbook</button>
      </form></details>}
      {!showNebula && <details className="rounded-xl border border-slate-200 bg-white" open><summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-slate-700">Saved delivery archive / import history</summary>
      <WorkbookGrid title="Delivery import history" scopeLabel="Current history page"
        columns={[{key:"book",label:"Workbook"},{key:"store",label:"Store"},{key:"rows",label:"Rows",kind:"number"},
          {key:"date",label:"Imported (London)"},{key:"status",label:"Source status"},{key:"original",label:"Original"}]}
        rows={rows.map(row=>({id:row.id,cells:{book:{text:row.name,href:`/deliveries/${row.id}`},store:{text:row.store},
          rows:{text:String(row.count)},date:{text:row.local_time},status:{text:row.status_summary?row.status_summary+(row.status_missing?" · Some not supplied":""):"Not supplied"},
          original:row.can_export?{text:"Download "+row.name,href:`/api/delivery-imports/${row.id}`}:{text:"Unavailable"}}}))}/>
      {imports.length > rows.length && <Link className="mt-4 inline-block underline"
        href={`/deliveries?before=${rows.at(-1)!.id}`}>Older imports</Link>}</details>}
    </main>
  );
}
