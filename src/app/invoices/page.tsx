import Link from "next/link";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { canViewInvoices, invoicesEnabled, invoiceUploadStores, listInvoices } from "@/lib/invoices/register";
import { invoiceColumns } from "@/lib/invoices/workbook";

import { bookkeepingQueueEnabled } from "@/lib/invoices/bookkeeping-queue";

export default async function InvoiceRegister({ searchParams }: {
  searchParams: Promise<{ before?: string; error?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !invoicesEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  if (!await canViewInvoices(digest)) notFound();
  const query = await searchParams;
  const before = userId(query.before ?? null);
  const [stores, results] = await Promise.all([invoiceUploadStores(digest), listInvoices(digest, before)]);
  const rows = results.slice(0, 30);

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <Link href="/account" className="text-sm font-medium text-emerald-800 underline">Your account</Link>
      <h1 className="mt-2 text-2xl font-semibold">Supplier invoices</h1>
      {bookkeepingQueueEnabled() && <Link className="mt-2 inline-block underline" href="/bookkeeping">Bookkeeping inbox</Link>}
      {typeof query.error === "string" && <p role="alert" className="mt-3 rounded bg-amber-50 p-3">{query.error.slice(0, 300)}</p>}
      {stores.length > 0 && <details className="my-5 max-w-xl rounded border border-slate-300 p-4">
        <summary className="cursor-pointer font-semibold">Import invoice workbook</summary>
        <p className="mt-3 text-sm text-slate-700">
          Use an XLSX workbook with an Invoice worksheet and these headings in row one, in order.
        </p>
        <p className="my-2 text-sm font-medium">{invoiceColumns.join(" · ")}</p>
        <p className="text-sm text-slate-700">
          Repeat the store, supplier ID, invoice number and date on each line.
          Format codes as text and enter one line per ItemCode. Use unit quantities and costs excluding VAT.
        </p>
        <form action="/api/invoices" method="post" encType="multipart/form-data" className="mt-4 grid gap-3">
          <div>
            <label htmlFor="invoice-store" className="text-sm font-medium">Store</label>
            <select id="invoice-store" name="store" required className="mt-1 block w-full rounded border p-2">
              <option value="">Select a store</option>
              {stores.map(store => <option value={store.id} key={store.id}>{store.name} ({store.code})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="invoice-workbook" className="text-sm font-medium">Invoice workbook</label>
            <input id="invoice-workbook" name="workbook" type="file" accept=".xlsx" required className="mt-1 block" />
          </div>
          <button className="justify-self-start rounded bg-emerald-800 px-4 py-2 font-medium text-white">Import invoice</button>
        </form>
      </details>}
      {rows.length ? <div className="mt-6">
        <WorkbookGrid title="Invoice register" canExport={false}
          scopeLabel={before ? "Older invoice page · permitted stores" : "Latest invoice page · permitted stores"}
          columns={[
            {key:"invoice",label:"Invoice number"}, {key:"store",label:"Store"},
            {key:"supplier",label:"Supplier ID"}, {key:"day",label:"Invoice date",kind:"date"},
            {key:"review",label:"Review status"},
          ]}
          rows={rows.map(row => ({id:String(row.id),cells:{
            invoice:{text:row.invoice_ref,href:"/invoices/"+row.id},
            store:{text:row.store}, supplier:{text:row.supplier_ref}, day:{text:row.day},
            review:{text:row.outcome === "reconciled" ? "Reconciled" : row.outcome === "needs_review" ? "Needs review" : "Awaiting review"},
          }}))}/>
      </div> : <p className="mt-6">No invoices are available for your stores.</p>}
      {results.length > rows.length && <Link href={`/invoices?before=${rows.at(-1)!.id}`} className="mt-4 inline-block underline">Older invoices</Link>}
    </main>
  );
}
