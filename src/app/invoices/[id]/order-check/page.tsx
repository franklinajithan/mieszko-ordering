import Link from "next/link";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { invoiceComparison } from "@/lib/invoices/register";
import { latestOrderEvidence, orderEvidenceEnabled, orderEvidenceScope, splitOrderReceiptOptions, splitOrderReceiptRows } from "@/lib/invoices/order-evidence";
import {openOrderBalance} from "@/lib/invoices/open-order-balance";
import { orderVariance } from "@/lib/invoices/order-evidence-input";

import { OrderWorkbookUpload } from "@/components/invoices/order-workbook-upload";

export default async function OrderCheckPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ delivery?: string; after?: string; result?: string; receipt?:string|string[]; receiptBasis?:string }>;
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
  const options=usable?await splitOrderReceiptOptions(digest,id):[];
  const choices=options.some(o=>o.id===delivery)?options:[{id:delivery,name:"Current receipt import"},...options];
  const requested=Array.isArray(query.receipt)?query.receipt:typeof query.receipt==="string"?[query.receipt]:[];
  const selected=[...new Set(requested.length?requested:[delivery])];
  const selectionOkay=selected.length<=8&&selected.every(ref=>choices.some(o=>o.id===ref));
  const receiptLines=usable&&selectionOkay&&query.receiptBasis==="confirmed"?await splitOrderReceiptRows(digest,id,selected):[];
  const validRows=receiptLines.length<=5000&&selected.every(ref=>receiptLines.some(line=>line.import_id===ref));
  const balance=usable&&selectionOkay&&validRows?openOrderBalance(snapshot.lines,receiptLines,query.receiptBasis==="confirmed"):null;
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
    <WorkbookGrid title="Order invoice delivery comparison" scopeLabel="Current comparison page" canExport={scope.can_export}
      columns={[{key:"item",label:"ItemCode"},{key:"ordered",label:"Ordered units",kind:"number"},{key:"billed",label:"Billed units",kind:"number"},
        {key:"receipt",label:"Reported receipt",kind:"number"},{key:"agreed",label:"Agreed net/unit",kind:"number"},{key:"net",label:"Billed net/unit",kind:"number"},
        {key:"reported",label:"Reported receipt cost"},{key:"priceDiff",label:"Price difference/unit",kind:"number"},
        {key:"billedDiff",label:"Difference on billed units",kind:"number"},{key:"qty",label:"Receipt quantity check"}]}
      rows={rows.map(row=>{
        const quote=quotes.get(row.code),variance=orderVariance(quote?.netUnitCost??null,row.invoice_cost,row.invoice_qty);
        return {id:row.code,cells:{item:{text:row.code},ordered:{text:quote?.quantity??""},billed:{text:row.invoice_qty??""},receipt:{text:row.delivery_qty??""},
          agreed:{text:quote?.netUnitCost??""},net:{text:row.invoice_cost??""},reported:{text:row.delivery_min_cost===row.delivery_max_cost?row.delivery_min_cost??"":
            [row.delivery_min_cost,row.delivery_max_cost].filter(Boolean).join("–")},priceDiff:{text:variance?.unit??""},billedDiff:{text:variance?.billedLine??""},qty:{text:row.quantity_status}}};
      })}/>
    {comparison.rows.length > rows.length && <Link className="underline" href={"?"+new URLSearchParams({delivery, after:rows.at(-1)!.code})}>More comparable lines</Link>}
    {usable&&<section aria-labelledby="open-order-title" className="mb-5 rounded border p-4">
      <h2 id="open-order-title" className="text-lg font-semibold">Open order balance · review only</h2>
      <p className="my-2 text-sm">Compare up to eight imports with the same supplier and invoice references. Confirm the quantity basis on all documents. This does not create a shortage, backorder or stock adjustment.</p>
      <form method="get" className="my-3 grid gap-2">
        <input type="hidden" name="delivery" value={delivery}/>
        <fieldset className="grid max-h-52 gap-1 overflow-auto rounded border p-3">
          <legend className="font-medium">Receipt imports, newest first</legend>
          {choices.map(o=><label key={o.id}><input type="checkbox" name="receipt" value={o.id} defaultChecked={selected.includes(o.id)}/> Import {o.id} · {o.name}</label>)}
        </fieldset>
        <label><input type="checkbox" name="receiptBasis" value="confirmed" defaultChecked={query.receiptBasis==="confirmed"} required/> I checked that all documents use the same buying units and these are separate receipts, not replacement exports.</label>
        <button className="w-fit rounded border px-3 py-2">Preview open balance</button>
      </form>
      {!selectionOkay&&<p role="alert">Choose up to eight available receipt imports for this invoice.</p>}
      {selectionOkay&&query.receiptBasis==="confirmed"&&!validRows&&<p role="alert">Receipt evidence is unavailable or the selection is too large. No balance was calculated.</p>}
      {balance?.state==="overlap"&&<p role="alert">Selected imports share a delivery reference. Choose the verified version to avoid counting it twice.</p>}
      {balance?.state==="ready"&&<><p className="my-2 text-sm">A dash means no comparable quantity. Unaccounted units are not proof that they are still due.</p>
        {balance.unkeyed&&<p role="status">Some receipt lines have no ItemCode and need review.</p>}
        <WorkbookGrid title="Open order balance" scopeLabel="Selected receipts only" canExport={scope.can_export}
          columns={[{key:"item",label:"ItemCode"},{key:"ordered",label:"Ordered",kind:"number"},{key:"received",label:"Receipt units",kind:"number"},
            {key:"remaining",label:"Unaccounted units",kind:"number"},{key:"extra",label:"Above order",kind:"number"}]}
          rows={balance.rows.map(r=>({id:r.itemCode,cells:{item:{text:r.itemCode},ordered:{text:r.ordered},received:{text:r.received??""},
            remaining:{text:r.remaining??""},extra:{text:r.excess??""}}}))}/>
      </>}
    </section>}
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
