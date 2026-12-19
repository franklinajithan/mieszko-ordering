import Link from "next/link";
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
    <main className="mx-auto max-w-5xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">Product purchase history</h1>
      <Link href="/purchase-history/supplier-report" className="mt-2 inline-block text-sm font-medium text-emerald-800 underline">
        ItemCode supplier and delivery cost report
      </Link>
      <p className="mt-2 text-sm text-slate-600">Prices are historical observations from uploaded delivery workbooks. They show the values recorded in the source.</p>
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
      {mappings.length > 0 && <section className="mb-7 overflow-x-auto" aria-labelledby="supplier-observations">
        <h2 id="supplier-observations" className="text-lg font-semibold">Observed supplier mappings</h2>
        <p className="my-2 text-sm text-slate-600">Up to 20 combinations, ordered by most recent delivery date.</p>
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b">
            {["Store", "Supplier ID", "ItemCode", "Barcode", "Case size", "First seen", "Last seen"].map(label =>
              <th key={label} className="p-2">{label}</th>)}
          </tr></thead>
          <tbody>{mappings.map(row => <tr key={JSON.stringify([row.store_id, row.supplier_ref, row.item_code, row.barcode, row.case_size])}
            className="border-b">
            <td className="p-2">{row.store}</td><td className="p-2">{row.supplier_ref}</td>
            <td className="p-2">{row.item_code ?? "—"}</td><td className="p-2">{row.barcode ?? "—"}</td>
            <td className="p-2">{row.case_size ?? "—"}</td><td className="p-2">{row.first_seen}</td>
            <td className="p-2">{row.last_seen}</td>
          </tr>)}</tbody>
        </table>
      </section>}
      {code && (rows.length === 0 ? <p>No purchase observations match this identifier.</p> :
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b">
              {["Date", "Store", "Supplier", "Product", "Case size", "Case cost", "Unit cost", "Retail price"].map(label =>
                <th key={label} className="p-2">{label}</th>)}
            </tr></thead>
            <tbody>{rows.map(row => <tr key={`${row.import_id}-${row.row}`} className="border-b">
              <td className="p-2">{row.day}</td><td className="p-2">{row.store}</td><td className="p-2">{row.supplier}</td>
              <td className="p-2">{row.product ?? "—"}</td><td className="p-2">{row.case_size ?? "—"}</td>
              <td className="p-2">{row.case_cost ?? "—"}</td><td className="p-2">{row.unit_cost ?? "—"}</td>
              <td className="p-2">{row.retail_price ?? "—"}</td>
            </tr>)}</tbody>
          </table>
        </div>)}
      {more && <Link className="mt-4 inline-block underline" href={`/purchase-history?${more}`}>Older observations</Link>}
    </main>
  );
}
