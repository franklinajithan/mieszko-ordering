import Link from "next/link";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { invoiceComparison, invoiceEvidenceOptions, invoiceHeader, invoiceReviews, invoicesEnabled } from "@/lib/invoices/register";

import {bookingEvidenceView,bookingEvidenceEnabled} from "@/lib/invoices/booking-evidence";
import {allocationsEnabled} from "@/lib/invoices/allocation-register";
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
  const booking=bookingEvidenceEnabled()?await bookingEvidenceView(digest,id):null;
  const previous=booking?.events[0];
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
      {allocationsEnabled() && <Link className="mt-2 block underline" href={`/invoices/${id}/allocations`}>Delivery line allocations</Link>}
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
      <WorkbookGrid title="Invoice reconciliation lines" canExport={invoice.can_export} scopeLabel="Current comparison page"
        columns={[{key:"code",label:"ItemCode"},{key:"invoice",label:"Invoice units",kind:"number"},
          {key:"delivery",label:"Reported delivered",kind:"number"},{key:"net",label:"Invoice net unit cost",kind:"number"},
          {key:"receipt",label:"Reported receipt unit cost"},{key:"qty",label:"Quantity check"},{key:"price",label:"Price check"}]}
        rows={rows.map(row=>({id:row.code,cells:{code:{text:row.code},invoice:{text:row.invoice_qty??""},delivery:{text:row.delivery_qty??""},
          net:{text:row.invoice_cost??""},receipt:{text:row.delivery_min_cost===row.delivery_max_cost?row.delivery_min_cost??"":
            [row.delivery_min_cost,row.delivery_max_cost].filter(Boolean).join("–")},qty:{text:row.quantity_status},
          price:{text:row.reported_price_difference===null?"Unavailable":row.reported_price_difference?"Reported price differs":"Reported price agrees"}}}))}/>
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
      {booking&&<section id="booking-evidence" className="my-5 space-y-3 rounded border p-4">
        <h2 className="font-semibold">Manual booking evidence</h2>
        <p className="text-sm">MRMS never submits a booking. Record only an observed external result for this exact invoice. Unknown means check the external system before attempting anything again.</p>
        {booking.allocation_hold&&<p role="status">Booking held: approved split allocations require integrated financial review before booking evidence can be recorded.</p>}
        <p>Current review: {booking.ready?"Reconciled":"Blocked — review required"} · Latest manual evidence: {previous?.outcome??"Not recorded"}</p>
        {booking.events.map(e=><p key={e.version} className="text-sm">v{e.version} · {e.outcome} · {e.external_ref??"No reference"} · £{e.gross} · {e.actor} · {e.at} · {e.note}</p>)}
        {booking.can_approve&&booking.ready&&previous?.outcome!=="confirmed"&&<form method="post" encType="multipart/form-data" action={`/api/invoices/${id}/booking-evidence`} className="grid max-w-xl gap-2">
          <input type="hidden" name="review" value={booking.review_version}/><input type="hidden" name="version" value={previous?.version??0}/>
          <label>Observed outcome<select name="outcome" required className="block w-full rounded border p-2" defaultValue=""><option value="">Choose</option><option value="confirmed">Verified booked in destination</option>{previous?.outcome==="unknown"?<option value="not_found">Checked destination; no booking found</option>:<option value="unknown">Outcome uncertain</option>}</select></label>
          <label>External booking reference (required if confirmed)<input name="ref" className="block w-full rounded border p-2" maxLength={150}/></label>
          <label>Verified invoice gross GBP<input name="gross" required className="block w-full rounded border p-2" defaultValue={booking.gross??""}/></label>
          <label>Evidence/reference details<textarea name="note" required maxLength={1000} className="block w-full rounded border p-2"/></label>
          {([["document","I checked the original invoice and delivery references."],["tax","I checked net, VAT and gross against the original."],["destination","I checked the authorised external destination for existing or uncertain bookings."],["claims","I resolved or obtained approval for outstanding claim and discrepancy handling."]] as const).map(([k,label])=><label key={k}><input type="checkbox" name={k} value="yes" required/> {label}</label>)}
          <button className="w-fit rounded border px-3 py-2">Record external evidence only</button>
        </form>}
      </section>}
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
