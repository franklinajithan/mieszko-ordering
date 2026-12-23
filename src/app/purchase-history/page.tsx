import Link from "next/link";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryImportsEnabled } from "@/lib/deliveries/imports";
import { observedPurchaseHistory, observedSupplierMappings, purchaseHistoryCursor, purchaseIdentifier, purchaseStores } from "@/lib/deliveries/purchase-history";

export default async function PurchaseHistoryPage({ searchParams }: {
  searchParams: Promise<{ code?: string; kind?: string; store?: string; before?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");

  const query = await searchParams;
  const code = typeof query.code === "string" ? query.code.trim().slice(0, 512) : "";
  const kind = purchaseIdentifier(query.kind);
  const stores = await purchaseStores(digest);
  if (!stores.length) notFound();
  const selected = stores.find(entry => String(entry.id) === query.store);
  if (query.store && !selected) notFound();
  const [observations, mappings] = code ? await Promise.all([
    observedPurchaseHistory({ digest, code, kind, store: selected?.id ?? null, cursor: purchaseHistoryCursor(query.before) }),
    kind === "supplier" && !query.before ? observedSupplierMappings(digest, code, selected?.id ?? null) : [],
  ]) : [[], []];
  const rows = observations.slice(0, 30);
  const last = rows.at(-1);
  const more = last && observations.length > rows.length
    ? new URLSearchParams({ code, kind, ...(selected && { store: String(selected.id) }), before: `${last.day}_${last.import_id}_${last.row}` })
    : null;

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">Product purchase history</h1>
      <Link href="/purchase-history/supplier-report" className="mt-2 inline-block text-sm font-medium text-emerald-800 underline">
        ItemCode supplier and delivery cost report
      </Link>
      <p className="mt-2 text-sm text-slate-600">Only the latest fully reported-closed snapshot of each delivery is eligible; Open, Suspended, Deleted, mixed and unmapped status groups are excluded. A newer source observation awaiting import also holds Nebula history; unavailable source evidence is not treated as confirmed Closed. Prices are historical observations from uploaded delivery workbooks. Amounts are shown as recorded, without currency conversion. Treat amounts as GBP only if confirmed in the source; check unit, pack size and VAT basis before comparing.</p>
      <form className="my-5 grid items-end gap-3 sm:grid-cols-[1fr_1.4fr_1fr_auto]" action="/purchase-history">
        <div>
          <label className="text-sm font-medium" htmlFor="purchase-kind">Identifier type</label>
          <select id="purchase-kind" name="kind" defaultValue={kind} className="mt-1 block w-full rounded border p-2">
            <option value="item">ItemCode</option>
            <option value="barcode">Barcode</option>
            <option value="supplier">Supplier product code</option>
          </select>
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="purchase-code">Product identifier</label>
          <input id="purchase-code" name="code" maxLength={512} required defaultValue={code} className="mt-1 block w-full rounded border p-2" />
        </div>
        <div>
          <label className="text-sm font-medium" htmlFor="purchase-store">Store</label>
          <select id="purchase-store" name="store" defaultValue={selected?.id ?? ""} className="mt-1 block w-full rounded border p-2">
            <option value="">All permitted stores</option>
            {stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}
          </select>
        </div>
        <button className="rounded bg-emerald-800 px-4 py-2 font-medium text-white">Search history</button>
      </form>
      {mappings.length > 0 && <section className="mb-7">
        <WorkbookGrid title="Observed supplier mappings" canExport={false}
          scopeLabel={`${selected?.name ?? "All permitted stores"} · up to 20 most recent combinations`}
          columns={[
            {key:"store",label:"Store"}, {key:"supplier",label:"Supplier ID"}, {key:"item",label:"ItemCode"},
            {key:"barcode",label:"Barcode"}, {key:"pack",label:"Case size",kind:"number"},
            {key:"first",label:"First seen",kind:"date"}, {key:"last",label:"Last seen",kind:"date"},
          ]} rows={mappings.map(row=>({
            id:JSON.stringify([row.store_id,row.supplier_ref,row.item_code,row.barcode,row.case_size]),
            cells:{store:{text:row.store},supplier:{text:row.supplier_ref},item:{text:row.item_code??"—"},
              barcode:{text:row.barcode??"—"},pack:{text:row.case_size??"—"},first:{text:row.first_seen},last:{text:row.last_seen}},
          }))}/>
      </section>}
      {code && (rows.length === 0 ? <p>No purchase observations match this identifier.</p> :
        <WorkbookGrid title="Purchase observations" canExport={false}
          scopeLabel={`${selected?.name ?? "All permitted stores"} · current server page`}
          columns={[
            {key:"day",label:"Date",kind:"date"}, {key:"store",label:"Store"}, {key:"supplier",label:"Supplier"},
            {key:"product",label:"Product"}, {key:"pack",label:"Case size",kind:"number"},
            {key:"case",label:"Case cost (recorded)",kind:"number"}, {key:"unit",label:"Unit cost (recorded)",kind:"number"},
            {key:"retail",label:"Retail price (recorded)",kind:"number"},
          ]} rows={rows.map(row=>({id:`${row.import_id}-${row.row}`,cells:{
            day:{text:row.day},store:{text:row.store},supplier:{text:row.supplier},product:{text:row.product??"—"},
            pack:{text:row.case_size??"—"},case:{text:row.case_cost??"—"},unit:{text:row.unit_cost??"—"},
            retail:{text:row.retail_price??"—"},
          }}))}/>)}
      {more && <Link className="mt-4 inline-block underline" href={`/purchase-history?${more}`}>Older observations</Link>}
    </main>
  );
}
