import Link from "next/link";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import type { GridColumn } from "@/components/grid/workbook-grid-model";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryImportsEnabled } from "@/lib/deliveries/imports";
import { latestBarcodeSuppliers, purchaseStores, supplierReportCursor, supplierReportPageSize } from "@/lib/deliveries/purchase-history";

const route = "/purchase-history/supplier-report";
const columns: GridColumn[] = [
  {key:"item",label:"ItemCode"}, {key:"product",label:"Product"}, {key:"barcode",label:"Latest barcode"},
  {key:"barcodeDate",label:"Barcode delivery date",kind:"date"}, {key:"supplier",label:"Supplier"},
  {key:"supplierId",label:"Supplier ID"}, {key:"supplierCode",label:"Supplier product code"},
  {key:"lastSeen",label:"Last delivery date",kind:"date"}, {key:"lastStore",label:"Last delivery store"},
  {key:"delivery",label:"Delivery reference"}, {key:"unit",label:"Unit cost (recorded)",kind:"number"},
  {key:"basis",label:"Cost basis"}, {key:"pack",label:"Case size",kind:"number"},
  {key:"case",label:"Case cost (recorded)",kind:"number"}, {key:"stores",label:"Stores seen"},
];

export default async function SupplierReportPage({ searchParams }: {
  searchParams: Promise<{ item?: string; store?: string; after?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");

  const query = await searchParams;
  const stores = await purchaseStores(digest);
  if (!stores.length) notFound();
  const store = stores.find(row => String(row.id) === query.store);
  if (query.store && !store) notFound();
  const item = typeof query.item === "string" ? query.item.trim().slice(0, 512) : "";
  const after = supplierReportCursor(query.after);
  const results = await latestBarcodeSuppliers({ digest, store: store?.id ?? null, item, after });
  const rows = results.slice(0, supplierReportPageSize);
  const last = rows.at(-1);
  const filters = new URLSearchParams({ ...(item && { item }), ...(store && { store: String(store.id) }) });
  const first = filters.size ? route + "?" + filters : route;
  const next = last && results.length > rows.length
    ? new URLSearchParams({ ...Object.fromEntries(filters), after: JSON.stringify([last.item_code, last.supplier_id, last.supplier_product_code]) })
    : null;

  return <main className="mx-auto max-w-7xl px-4 py-8">
    <Link href="/purchase-history" className="text-sm font-medium underline">Product purchase history</Link>
    <h1 className="mt-2 text-2xl font-semibold">ItemCode supplier and delivery cost report</h1>
    <p className="mt-2 max-w-4xl text-sm text-slate-600">
      The latest recorded barcode comes from the most recent positive, latest reported-closed delivery with a barcode in the selected stores. Open, Suspended, Deleted, mixed and unmapped status groups are excluded. Newer unimported source observations and unavailable source evidence also hold Nebula history.
      On the same date, later imported rows take priority. Only suppliers observed with that ItemCode and barcode are shown.
      Costs are from each supplier code’s latest matching delivery. A dash means the source did not provide that value.
      Amounts are shown without currency conversion. Treat them as GBP only if confirmed in the source. Compare costs only when currency, cost basis and VAT treatment match.
    </p>
    <form action={route} className="my-5 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <div>
        <label htmlFor="supplier-report-item" className="text-sm font-medium">ItemCode (optional)</label>
        <input id="supplier-report-item" name="item" defaultValue={item} maxLength={512} className="mt-1 block w-full rounded border p-2" />
      </div>
      <div>
        <label htmlFor="supplier-report-store" className="text-sm font-medium">Store</label>
        <select id="supplier-report-store" name="store" defaultValue={store?.id ?? ""} className="mt-1 block w-full rounded border p-2">
          <option value="">All permitted stores</option>
          {stores.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </div>
      <button className="rounded bg-emerald-800 px-4 py-2 font-medium text-white">Filter report</button>
    </form>
    {rows.length ? <WorkbookGrid title="Latest barcode supplier costs" columns={columns} canExport={false}
      scopeLabel={`${store?.name ?? "All permitted stores"} · current server page`}
      rows={rows.map(row=>{
        const values = [row.item_code, row.product_name, row.barcode, row.barcode_date, row.supplier_name,
          row.supplier_id, row.supplier_product_code, row.last_seen, row.last_store, row.delivery_ref,
          row.unit_cost, row.cost_basis, row.case_size, row.case_cost, row.stores];
        return {id:JSON.stringify([row.item_code,row.supplier_id,row.supplier_product_code]),
          cells:Object.fromEntries(columns.map((column,index)=>[column.key,{text:values[index]||"—"}]))};
      })}/> : <p>No matching barcode-bearing deliveries were found.</p>}
    <nav aria-label="Report pages" className="mt-4 flex gap-4">
      {after && <Link className="underline" href={first}>First page</Link>}
      {next && <Link className="underline" href={route + "?" + next}>Next page</Link>}
    </nav>
  </main>;
}
