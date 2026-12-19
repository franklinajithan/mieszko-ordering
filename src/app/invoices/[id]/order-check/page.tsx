import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { invoiceComparison } from "@/lib/invoices/register";
import { latestOrderEvidence, orderEvidenceEnabled, orderEvidenceScope } from "@/lib/invoices/order-evidence";
import { orderVariance } from "@/lib/invoices/order-evidence-input";

import { OrderWorkbookUpload } from "@/components/invoices/order-workbook-upload";

export default async function OrderCheckPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ delivery?: string; after?: string; result?: string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !orderEvidenceEnabled()) notFound();
  const id = userId((await params).id);
  const query = await searchParams;
  const delivery = typeof query.delivery === "string" ? userId(query.delivery) : null;
  if (!id || !delivery) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const scope = await orderEvidenceScope(digest, id, delivery);
  if (!scope) notFound();
  const after = typeof query.after === "string" ? query.after.replaceAll("\0", "").slice(0, 512) : "";
  const [snapshot, comparison] = await Promise.all([
    latestOrderEvidence(digest, id, delivery), invoiceComparison(digest, id, delivery, after),
  ]);
  if (!comparison) notFound();
  const usable = snapshot && String(snapshot.delivery_import_id) === delivery;
  const quotes = new Map((usable ? snapshot.lines : []).map(line => [line.itemCode, line]));
  const rows = comparison.rows.slice(0, 50);
  const status = query.result === "saved" ? "Order evidence snapshot saved."
    : query.result === "conflict" ? "Another version was recorded first. Review the saved values before trying again."
    : query.result === "invalid" ? "Check the reference, date, confirmed cost basis and order rows." : null;
  return <main className="mx-auto max-w-7xl px-4 py-8">
    <Link href={"/invoices/" + id + "?delivery=" + delivery} className="underline">Back to invoice</Link>
    <h1 className="mt-2 text-2xl font-semibold">Order, invoice and delivery check</h1>
    <p className="mt-2">{scope.store} · Supplier {scope.supplier_ref} · Invoice {scope.invoice_ref} · Receipt import {delivery}</p>
    {status && <p role="status" className="my-2">{status}</p>}
    <p className="mt-3 text-sm">Pilot: exact ItemCodes on one manually verified order/invoice/receipt set. Prices are net GBP per same confirmed unit. The cost variance uses billed quantity; it is not a shortage claim or an automatic booking correction.</p>
    {snapshot && <p className="mt-3">
      Saved order {snapshot.order_ref} · expected {snapshot.expected_day} · confirmation {snapshot.source_ref} · version {snapshot.id}
    </p>}
    {!usable && <p role="status" className="mt-2 text-amber-900">No agreed-price snapshot for this receipt version. Order variances are not calculated.</p>}
    {comparison.unkeyed > 0 && <p className="mt-2 text-amber-900">{comparison.unkeyed} receipt lines have no ItemCode and need review.</p>}
    <div className="my-5 overflow-x-auto">
      <table aria-label="Order invoice delivery comparison" className="w-full whitespace-nowrap text-left text-sm">
        <thead><tr>{["ItemCode", "Ordered units", "Billed units", "Reported receipt", "Agreed net/unit", "Billed net/unit",
          "Reported receipt cost", "Price difference/unit", "Difference on billed units", "Receipt quantity check"].map(name =>
          <th scope="col" key={name} className="p-2">{name}</th>)}</tr></thead>
        <tbody>{rows.map(row => {
          const quote = quotes.get(row.code);
          const variance = orderVariance(quote?.netUnitCost ?? null, row.invoice_cost, row.invoice_qty);
          return <tr key={row.code} className="border-t"><th scope="row" className="p-2">{row.code}</th>
            {[quote?.quantity, row.invoice_qty, row.delivery_qty, quote?.netUnitCost, row.invoice_cost,
              row.delivery_min_cost === row.delivery_max_cost ? row.delivery_min_cost : row.delivery_min_cost + "–" + row.delivery_max_cost,
              variance?.unit, variance?.billedLine, row.quantity_status].map((value, index) =>
              <td className="p-2" key={index}>{value ?? "—"}</td>)}</tr>;
        })}</tbody>
      </table>
      {!rows.length && <p>No invoice or receipt lines to display.</p>}
    </div>
    {comparison.rows.length > rows.length && <Link className="underline" href={"?"+new URLSearchParams({delivery, after:rows.at(-1)!.code})}>More comparable lines</Link>}
    {scope.can_export && usable && snapshot.source_file_name && <a className="underline" href={`/api/invoices/${id}/order-workbook?delivery=${delivery}&original=${snapshot.id}`}>Download original confirmed workbook</a>}
    {scope.can_record && <OrderWorkbookUpload endpoint={`/api/invoices/${id}/order-workbook?delivery=${delivery}`} version={snapshot?.id ?? ""} />}
    {scope.can_record && <details className="mt-5 rounded border p-4">
      <summary className="cursor-pointer font-semibold">{snapshot ? "Record a revised confirmed order snapshot" : "Record confirmed order prices"}</summary>
      <form action={"/api/invoices/" + id + "/order-evidence"} method="post" className="mt-4 grid max-w-xl gap-2">
        <input type="hidden" name="delivery" value={delivery} />
        <input type="hidden" name="version" value={snapshot?.id ?? ""} />
        <label htmlFor="order-ref">Supplier order reference</label>
        <input id="order-ref" name="orderRef" maxLength={100} required className="rounded border p-2" />
        <label htmlFor="order-date">Expected delivery date</label>
        <input id="order-date" type="date" name="expectedDate" required className="rounded border p-2" />
        <label htmlFor="order-source">Confirmation document reference</label>
        <input id="order-source" name="source" maxLength={200} required className="rounded border p-2" />
        <label htmlFor="order-lines">Order lines (one row per ItemCode: code, quantity, net unit cost, separated by tabs)</label>
        <textarea id="order-lines" name="lines" rows={6} maxLength={100000} required className="rounded border p-2 font-mono" />
        <label><input type="checkbox" name="basis" value="confirmed" required /> I verified the order reference and delivery evidence, and the order and invoice use the same units and net GBP cost basis.</label>
        <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Save confirmed order evidence</button>
      </form>
    </details>}
  </main>;
}
