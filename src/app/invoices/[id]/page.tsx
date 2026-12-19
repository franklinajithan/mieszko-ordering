import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { invoiceComparison, invoiceEvidenceOptions, invoiceHeader, invoiceReviews, invoicesEnabled } from "@/lib/invoices/register";

import { orderEvidenceEnabled } from "@/lib/invoices/order-evidence";

import { receivingIssuesEnabled } from "@/lib/invoices/receiving-issues";

export default async function InvoiceDetail({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ delivery?: string; after?: string; created?: string; review?: string; reviewBefore?: string }>;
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
  const reviewBefore = typeof query.reviewBefore === "string" && /^\d{1,9}$/.test(query.reviewBefore) ? Number(query.reviewBefore) : null;
  const [comparison, reviews] = await Promise.all([
    invoiceComparison(digest, id, evidence?.id ?? null, after),
    invoiceReviews(digest, id, reviewBefore),
  ]);
  if (!comparison) notFound();
  const rows = comparison.rows.slice(0, 50);
  const next = comparison.rows.length > rows.length
    ? new URLSearchParams({ ...(evidence && { delivery: evidence.id }), after: rows.at(-1)!.code }) : null;
  const olderReviews = reviews.length > 10
    ? new URLSearchParams({ ...(evidence && { delivery: evidence.id }), reviewBefore: String(reviews[9].version) }) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Link href="/invoices" className="text-sm font-medium text-emerald-800 underline">Supplier invoices</Link>
      <h1 className="mt-2 text-2xl font-semibold">Invoice {invoice.invoice_ref}</h1>
      <Link className="mt-2 block underline" href={`/invoices/${id}/settlement`}>Payment and credit review</Link>
      <p className="mt-2">{invoice.store} · Supplier {invoice.supplier_ref} · {invoice.day}</p>
      {receivingIssuesEnabled() && <Link className="mt-3 block underline" href={`/invoices/${id}/receiving-issues`}>Receiving issues and evidence</Link>}
      {query.created === "1" && <p role="status" className="mt-3">Invoice imported.</p>}
      {query.review === "saved" && <p role="status" className="mt-3">Invoice review saved.</p>}
      {query.review === "rejected" && <p role="alert" className="mt-3 rounded bg-amber-50 p-3">
        The review could not be saved. Check your access, the latest review, and the selected evidence.
        Reconciliation requires matching quantities and complete prices on the same basis.
      </p>}
      {invoice.can_export && <a className="mt-3 inline-block text-emerald-800 underline" href={`/api/invoices/${id}/original`}>Download original invoice</a>}
      {invoice.can_export && <nav className="mt-3 flex flex-wrap gap-4 text-sm underline" aria-label="Invoice comparison reports">
        {(["xlsx","pdf"] as const).map(format=><a key={format} href={`/api/invoices/${id}/report?format=${format}${evidence?`&delivery=${evidence.id}`:""}`}>Full comparison {format.toUpperCase()}</a>)}
        {evidence && (["xlsx","pdf"] as const).map(format=><a key={format} href={`/api/invoices/${id}/report?format=${format}&scope=exceptions&delivery=${evidence.id}`}>Exceptions {format.toUpperCase()}</a>)}
      </nav>}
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
        {evidence && orderEvidenceEnabled() && <Link className="mt-3 block underline"
          href={`/invoices/${id}/order-check?delivery=${evidence.id}`}>Compare confirmed order prices</Link>}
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
      {invoice.can_approve && <form action={`/api/invoices/${id}/review`} method="post"
        className="my-6 grid max-w-xl gap-3 rounded border border-slate-300 p-4">
        <h2 className="font-semibold">Record invoice review</h2>
        <input type="hidden" name="version" value={invoice.review_version} />
        {evidence && <input type="hidden" name="delivery" value={evidence.id} />}
        <label htmlFor="invoice-outcome" className="font-medium">Decision</label>
        <select id="invoice-outcome" name="outcome" required defaultValue="" className="rounded border p-2">
          <option value="">Choose a decision</option>
          <option value="needs_review">Needs review</option>
          {evidence && <option value="reconciled">Reconciled</option>}
        </select>
        {evidence && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="basis" /> I verified that delivery quantities use the same units and that costs exclude VAT.
        </label>}
        <label htmlFor="invoice-notes" className="font-medium">Review notes</label>
        <textarea id="invoice-notes" name="notes" required rows={3} maxLength={2000} className="rounded border p-2" />
        <button className="justify-self-start rounded bg-emerald-800 px-4 py-2 text-white">Save review</button>
      </form>}
      <section className="my-6">
        <h2 className="font-semibold">Review history</h2>
        {reviews.length ? <ol className="mt-3 space-y-2">
          {reviews.slice(0, 10).map(review => <li key={review.version} className="rounded border p-3 text-sm">
            <p className="font-medium">{review.outcome === "reconciled" ? "Reconciled" : "Needs review"} · {review.reviewer} · {review.day}</p>
            {review.name && <p className="mt-1">Evidence {review.name}</p>}
            <p className="mt-1 whitespace-pre-wrap break-words">{review.notes}</p>
          </li>)}
        </ol> : <p className="mt-2 text-sm">No reviews recorded.</p>}
        {olderReviews && <Link href={`/invoices/${id}?${olderReviews}`} className="mt-3 inline-block underline">Older reviews</Link>}
      </section>
    </main>
  );
}
