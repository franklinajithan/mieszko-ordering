import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { invoiceComparison, invoiceEvidenceOptions, invoiceHeader, invoicesEnabled } from "@/lib/invoices/register";

export default async function InvoiceDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ delivery?: string; after?: string; created?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !invoicesEnabled()) notFound();
  const id = userId((await params).id);
  if (!id) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const invoice = await invoiceHeader(digest, id);
  if (!invoice) notFound();
  const query = await searchParams;
  const options = await invoiceEvidenceOptions(digest, id);
  const evidence = options.find(option => option.id === query.delivery);
  const after = typeof query.after === "string" ? query.after.replaceAll("\0", "").slice(0, 512) : "";
  const comparison = await invoiceComparison(digest, id, evidence?.id ?? null, after);
  if (!comparison) notFound();
  const rows = comparison.rows.slice(0, 50);
  const next = comparison.rows.length > rows.length
    ? new URLSearchParams({ ...(evidence && { delivery: evidence.id }), after: rows.at(-1)!.code }) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/invoices" className="text-sm font-medium text-emerald-800 underline">Supplier invoices</Link>
      <h1 className="mt-2 text-2xl font-semibold">Invoice {invoice.invoice_ref}</h1>
      <p className="mt-2">{invoice.store} · Supplier {invoice.supplier_ref} · {invoice.day}</p>
      {query.created === "1" && <p role="status" className="mt-3">Invoice imported.</p>}
      {invoice.can_export && <a className="mt-3 inline-block text-emerald-800 underline" href={`/api/invoices/${id}/original`}>Download original invoice</a>}
      <section className="my-6 rounded border border-slate-300 p-4">
        <h2 className="font-semibold">Delivery evidence</h2>
        {options.length ? <form action={`/invoices/${id}`} className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="invoice-evidence" className="text-sm font-medium">Matching delivery workbook</label>
            <select id="invoice-evidence" name="delivery" defaultValue={evidence?.id ?? ""} className="mt-1 block rounded border p-2">
              <option value="">Select a workbook</option>
              {options.map(option => <option key={option.id} value={option.id}>{option.name} · import {option.id}</option>)}
            </select>
          </div>
          <button className="rounded bg-emerald-800 px-3 py-2 text-white">Compare</button>
        </form> : <p className="mt-2 text-sm">No delivery workbook has a matching store, supplier ID and invoice number.</p>}
        {query.delivery && !evidence && <p role="alert" className="mt-2 text-sm">The selected workbook is unavailable for this invoice.</p>}
        {evidence && <p className="mt-3 text-sm">Check quantity units and VAT treatment against the originals before approving any difference. Delivery prices are the reported unit costs.</p>}
        {comparison.unkeyed > 0 && <p className="mt-2 text-sm text-amber-900">{comparison.unkeyed} delivery rows lack an ItemCode and could not be compared.</p>}
      </section>
      {rows.length ? <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr className="border-b">
            {["ItemCode", "Invoice units", "Reported delivered", "Invoice net unit cost", "Reported delivery unit cost", "Quantity check", "Price check"].map(label =>
              <th className="p-2" key={label}>{label}</th>)}
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.code} className="border-b">
            <td className="p-2">{row.code}</td>
            <td className="p-2">{row.invoice_qty ?? "—"}</td><td className="p-2">{row.delivery_qty ?? "—"}</td>
            <td className="p-2">{row.invoice_cost ?? "—"}</td>
            <td className="p-2">{row.delivery_min_cost === row.delivery_max_cost
              ? row.delivery_min_cost ?? "—" : `${row.delivery_min_cost}–${row.delivery_max_cost}`}</td>
            <td className="p-2">{row.quantity_status}</td>
            <td className="p-2">{row.reported_price_difference === null ? "Unavailable"
              : row.reported_price_difference ? "Reported price differs" : "Reported price agrees"}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No more lines to display.</p>}
      {next && <Link href={`/invoices/${id}?${next}`} className="mt-4 inline-block underline">More lines</Link>}
    </main>
  );
}
