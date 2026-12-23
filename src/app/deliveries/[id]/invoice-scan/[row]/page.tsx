import Link from "next/link";
import {WorkbookGrid,type GridColumn} from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { userId } from "@/lib/auth/admin-form";
import { readSession } from "@/lib/auth/session";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryScanDetails, providerReady, scanEnabled, scanReceiptEvidence } from "@/lib/invoices/delivery-scans";

import { documentKinds } from "@/lib/invoices/delivery-document-kinds";
import { receivingIssuesEnabled } from "@/lib/invoices/receiving-issues";
import { reconcileFinancials } from "@/lib/invoices/financial-reconciliation";
import {previewReviewedRegistration,reviewedScanRegistrationEnabled} from "@/lib/invoices/reviewed-scan-registration";
import { matchDraftToReceipt } from "@/lib/invoices/draft-receipt-match";

const errors: Record<string, string> = {
  registrationHeld: "Registration held. Verify the latest delivery and the complete original invoice, then review again.",
  registrationDuplicate: "This invoice or original already exists. No duplicate was created.",
  duplicate: "This exact file is already attached to a delivery at this store. No duplicate attachment was created.",
  file: "Choose one PDF, JPG or PNG file under 4 MB.",
  kind: "Choose an available document type.",
  retry: "This scan cannot be started. Check permissions, extraction settings and whether it is already processing or reviewed.",
  busy: "Other uploads are in progress. Please try again.",
  unavailable: "The upload could not be completed. Check the list before retrying.",
};
const statuses: Record<string, string> = {
  unscanned: "Saved · not scanned", scanning: "Scanning", review: "Needs review", failed: "Scan failed · original saved",
};
const draftColumns:GridColumn[]=[{key:"description",label:"Product"},{key:"supplierProductCode",label:"Supplier product code"},
  {key:"barcode",label:"Barcode"},{key:"quantity",label:"Quantity",kind:"number"},{key:"unit",label:"Unit"},{key:"netUnitCost",label:"Net unit cost",kind:"number"},
  {key:"packSize",label:"Printed pack size"},{key:"discount",label:"Printed discount"},{key:"sourcePage",label:"Source page"},{key:"vatRate",label:"VAT rate",kind:"number"},{key:"netLineTotal",label:"Net line total",kind:"number"}];
export default async function DeliveryInvoiceScanPage({ params, searchParams }: {
  params: Promise<{ id: string; row: string }>;
  searchParams: Promise<{ scan?: string; error?: string; basis?: string; packs?:string; tax?:string; charge?:string; chargeVat?:string; discount?:string; discountVat?:string; rounding?:string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !scanEnabled()) notFound();
  const { id, row } = await params;
  if (!userId(id) || !/^[1-9]\d{0,4}$/.test(row)) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const query = await searchParams;
  const selected = typeof query.scan === "string" ? userId(query.scan) : null;
  const details = await deliveryScanDetails(digest, id, Number(row), selected);
  if (!details) notFound();
  const { target, scans, registered } = details;
  const originalPath = `/api/delivery-imports/${id}/invoice-scan/${row}?original=`;
  const reviewed = scans.find(s => String(s.id) === selected);
  const extracted = reviewed?.extracted;
  const registration=selected&&extracted&&!reviewed?.existing_invoice&&target.can_upload&&reviewedScanRegistrationEnabled()?await previewReviewedRegistration(digest,id,Number(row),selected):null;
  const compared = extracted ? matchDraftToReceipt(extracted.lines, await scanReceiptEvidence(digest,id,Number(row)), query.basis === "confirmed",query.packs==="confirmed") : null;
  const taxPreview=extracted&&query.tax==="confirmed"&&["line","rate"].includes(query.rounding??"") ? reconcileFinancials({
    basisConfirmed:true,rounding:query.rounding==="line"?"line":"rate",
    lines:extracted.lines.map((line,i)=>({id:String(i+1),net:line.netLineTotal,rate:line.vatRate})),
    adjustments:[{kind:"charge",amount:query.charge,rate:query.chargeVat},{kind:"discount",amount:query.discount,rate:query.discountVat}],
    printed:{net:extracted.netTotal,vat:extracted.vatTotal,gross:extracted.grossTotal}}):null;
  const guided = typeof query.error === "string" && Object.hasOwn(errors, query.error) ? errors[query.error] : null;

  return <main className="mx-auto max-w-6xl px-4 py-8">
    <Link className="underline" href={"/deliveries/" + id}>Back to delivery</Link>
    <h1 className="mt-2 text-2xl font-semibold">Delivery documents</h1>
    <p className="mt-2">{target.store} · Delivery {target.delivery_ref} · Supplier {target.supplier_ref} · {target.day}</p>
    {guided && <p role="alert" className="mt-4 text-red-800">{guided}</p>}
    {target.can_upload && <form className="my-5 grid max-w-xl gap-3 rounded border p-4" method="post" encType="multipart/form-data"
      action={"/api/delivery-imports/" + id + "/invoice-scan/" + row}>
      <label htmlFor="document-kind" className="font-medium">Document type</label>
      <select id="document-kind" name="documentKind" className="rounded border p-2">
        {Object.entries(documentKinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>
      <label htmlFor="invoice-file" className="font-medium">Add PDF, JPG or PNG (up to 4 MB)</label>
      <input name="invoice" id="invoice-file" type="file" required accept=".pdf,.jpg,.jpeg,.png" />
      <p className="text-sm text-slate-600">{providerReady()
        ? "Only a supplier invoice is sent to the configured extraction service. Supporting documents stay in MRMS. Nothing is booked automatically."
        : "Automatic scanning is disabled. The original file is saved to this delivery without sending it anywhere."}</p>
      <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Attach document</button>
    </form>}
    <h2 className="mt-5 text-lg font-semibold">Attached originals</h2>
    {scans.length ? <ul className="my-2 space-y-2">{scans.map(s=><li key={s.id} className="rounded border p-3">
      <p className="break-all font-medium">{s.file_name}</p>
      <p>{documentKinds[s.document_kind]} · {s.document_kind==="invoice"?(statuses[s.status]??s.status):"Saved · not scanned"}</p>
      <div className="mt-1 flex flex-wrap gap-3">
        {s.document_kind==="invoice"&&<Link className="underline" href={"?scan="+s.id}>Review invoice draft</Link>}
        {target.can_upload && providerReady() && s.document_kind==="invoice" && ["failed","unscanned"].includes(s.status) &&
          <form method="post" encType="multipart/form-data" action={`/api/delivery-imports/${id}/invoice-scan/${row}`}>
            <input type="hidden" name="retryScan" value={s.id}/>
            <button className="underline" type="submit">{s.status==="failed"?"Retry extraction":"Extract saved invoice"}</button>
          </form>}
        {target.can_export&&<a className="underline" href={originalPath+s.id} aria-label={"Download original "+s.file_name}>Download original</a>}
      </div>
    </li>)}</ul>:<p>No documents attached to this delivery.</p>}
    {scans.length>=51&&<p className="text-sm">Showing recent attachments and the selected draft.</p>}
    <h2 className="mt-5 text-lg font-semibold">Registered invoice evidence</h2>
    <p className="text-sm">Only exact invoice references on this delivery workbook are shown. This is not proof of booking, settlement or a claim.</p>
    {registered.length ? <ul className="my-2 space-y-2">{registered.slice(0,50).map(i=><li key={i.id} className="flex flex-wrap gap-3">
      <Link className="underline" href={"/invoices/"+i.id}>Invoice {i.invoice_ref}</Link>
      {target.can_export&&<a className="underline" href={`/api/invoices/${i.id}/original`}>Download {i.file_name}</a>}
      {receivingIssuesEnabled()&&<Link className="underline" href={`/invoices/${i.id}/receiving-issues`}>Receiving evidence</Link>}
    </li>)}</ul>:<p>No exact registered invoice references on this workbook.</p>}
    {registered.length>50&&<p className="text-sm">Showing the 50 latest matching invoices.</p>}
    {reviewed?.document_kind === "invoice" && <section className="mt-6" aria-labelledby="unverified-invoice">
      <h2 id="unverified-invoice" className="text-lg font-semibold">Scan review: {reviewed.file_name}</h2>
      <p>{statuses[reviewed.status] ?? reviewed.status}. No invoice has been booked or sent.</p>
      {target.can_export && <a className="underline" href={`/api/delivery-imports/${id}/invoice-scan/${row}?original=${reviewed.id}`}>Download original invoice</a>}
      {reviewed.existing_invoice && <p role="alert">This invoice number is already in the <Link prefetch={false} className="underline" href={"/invoices/" + reviewed.existing_invoice}>invoice register</Link> for the delivery supplier. Verify before entering it again.</p>}
      {reviewed.registered_scan&&receivingIssuesEnabled()&&<p className="mt-2"><Link className="rounded bg-emerald-800 px-3 py-2 text-white" href={"/invoices/"+reviewed.registered_scan+"/receiving-issues"}>Review physical count and claims</Link></p>}
      {reviewedScanRegistrationEnabled()&&extracted&&!reviewed.existing_invoice&&<section id="reviewed-register" className="my-4 space-y-2 rounded border bg-white p-4">
        <h3 className="font-semibold">Review & register original invoice in MRMS</h3>
        <p className="text-sm">Nothing is booked, paid or sent. First verify each value against the original supplier PDF/photo. Registration uses only exact unique ItemCodes and one complete invoice on the latest Open delivery.</p>
        {!registration?<p>Registration is held: use the latest Open delivery, one original invoice and an authorised account.</p>:<>
          <WorkbookGrid title="Proposed invoice lines" compact scopeLabel="Invoice units and costs, not physical receipt counts" columns={[{key:"code",label:"ItemCode"},{key:"desc",label:"Invoice product"},{key:"qty",label:"Billed qty",kind:"number"},{key:"basis",label:"Unit"},{key:"cost",label:"Net unit cost",kind:"number"},{key:"net",label:"Printed net",kind:"number"},{key:"origin",label:"Exact identifier evidence"}]} rows={registration.result.rows.map(r=>({id:String(r.source_row),cells:{code:{text:r.item_code},desc:{text:r.description??""},qty:{text:r.invoiced_units},basis:{text:r.basis},cost:{text:r.net_unit_cost},net:{text:r.net},origin:{text:r.origin}}}))}/>
          <p className="text-sm">Reviewed invoice {registration.result.header.reference} · Supplier {registration.result.header.supplier} · {registration.result.header.date} · Net £{registration.result.net}</p>
          {registration.result.errors.length?<><p role="alert" className="font-medium text-amber-900">Resolve these before registering:</p><ul className="list-disc pl-5 text-sm">{registration.result.errors.map((e,i)=><li key={i}>{e}</li>)}</ul></>:
            <form method="post" encType="multipart/form-data" action={"/api/delivery-imports/"+id+"/invoice-scan/"+row+"/register"} className="space-y-2">
              <input type="hidden" name="scan" value={selected!}/><input type="hidden" name="fingerprint" value={registration.fingerprint}/>
              <label className="block text-sm"><input type="checkbox" name="verified" value="yes" required/> I checked the original invoice, store, delivery, supplier, all ItemCodes, the full invoice, quantities, per-unit net costs, and unit basis.</label>
              <button className="rounded bg-emerald-800 px-3 py-2 text-white">Register reviewed invoice</button>
            </form>}
        </>}
      </section>}
      {compared && reviewed && <section className="my-5 rounded border p-4">
        <h3 className="font-semibold">Compare draft against selected receipt</h3>
        <p className="my-2 text-sm">Barcode and supplier code checks use this receipt only. No match does not prove a shortage; a match does not confirm the invoice, store count or cost. Nothing is booked.</p>
        {extracted?.supplierId && extracted.supplierId !== target.supplier_ref && <p role="alert">Printed supplier ID differs from the selected delivery supplier reference. Verify the document belongs to this delivery.</p>}
        {query.basis === "confirmed" ? <p className="my-2 text-sm">
          Comparing reported values on the basis you selected. {query.packs==="confirmed"?"Explicit case pack sizes attested.":"Case conversion withheld."} <Link className="underline" href={"?scan="+reviewed.id}>Hide numeric checks</Link>
        </p> : <form method="get" className="my-3 flex flex-wrap gap-2">
          <input type="hidden" name="scan" value={reviewed.id} />
          <label><input type="checkbox" name="basis" value="confirmed" required /> I verified receipt units, per-unit price basis, tax and currency against the originals.</label>
          <label><input type="checkbox" name="packs" value="confirmed"/> I also verified the numeric pieces-per-case values on both originals wherever a case is used.</label>
          <button className="rounded border px-2 py-1">Compare reported quantities and costs</button>
        </form>}
        <WorkbookGrid title="Invoice draft to receipt checks" canExport={target.can_export} scopeLabel="Selected invoice draft"
          columns={[{key:"line",label:"Draft line"},{key:"identifiers",label:"Invoice identifiers"},{key:"receipt",label:"Receipt source row / ItemCode"},{key:"check",label:"Check"}]}
          rows={compared.rows.map(x=>({id:String(x.invoiceRow),cells:{line:{text:x.invoiceRow+" · "+(x.line.description??"Unreadable description")},
            identifiers:{text:(x.line.barcode??"—")+" / "+(x.line.supplierProductCode??"—")},
            receipt:{text:x.receipt?x.receipt.row+" / "+(x.receipt.item_code??"—")+" · "+(x.receipt.unit??"unit unknown")+" · pack "+(x.receipt.case_size??"—"):""},
            check:{text:[x.label,x.quantityCheck,x.costCheck].filter(Boolean).join("\n")}}}))}/>
        {query.basis==="confirmed" && <div className="my-4">
          <p className="mb-2 text-sm">Net comparison only, in the verified currency and unit basis. Residuals may reflect printed discounts, rounding or extraction errors. Unmatched or incomplete lines are excluded, not zero. This is not a claim or full invoice reconciliation.</p>
          <WorkbookGrid title="Reported net difference breakdown" canExport={target.can_export} scopeLabel="Comparable draft lines only"
            columns={[{key:"line",label:"Draft line"},{key:"invoiceNet",label:"Printed invoice net",kind:"number"},
              {key:"scannedNet",label:"Calculated scanned net",kind:"number"},{key:"gap",label:"Original net gap",kind:"number"},
              {key:"quantityEffect",label:"Quantity effect",kind:"number"},{key:"costEffect",label:"Cost effect",kind:"number"},
              {key:"residual",label:"Unexplained residual",kind:"number"}]}
            rows={compared.rows.map(x=>({id:String(x.invoiceRow),cells:{
              line:{text:x.invoiceRow+" · "+(x.line.description??"Unreadable description")},
              ...Object.fromEntries(Object.entries(x.netEffects??{}).map(([key,value])=>[key,{text:value}]))}}))}/>
        </div>}
        <p className="mt-2 text-sm">{compared.unpaired.length} receipt rows not matched to a unique draft line.</p>
      </section>}
      {extracted && <>
        <p className="my-2 text-sm">Verify every field against the original. A dash means the scan did not find a readable value.</p>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ["Supplier name", extracted.supplierName], ["Supplier ID in document", extracted.supplierId],
            ["Invoice number", extracted.invoiceNumber], ["Invoice date", extracted.invoiceDate],
            ["Currency", extracted.currency], ["Net total", extracted.netTotal],
            ["VAT total", extracted.vatTotal], ["Gross total", extracted.grossTotal],
            ["Delivery address", extracted.deliveryAddress], ["Delivery reference", extracted.deliveryReference],
            ["Order reference", extracted.orderReference], ["Printed discount total", extracted.discountTotal], ["Printed delivery charge", extracted.deliveryCharge],
          ] as const).map(([label, value]) => <div key={label}><dt className="font-medium">{label}</dt><dd>{value ?? "—"}</dd></div>)}
        </dl>
        <section className="my-5 space-y-3 rounded border p-4">
          <h3 className="font-semibold">Financial totals check (read-only)</h3>
          <p className="text-sm">Only enter separate net header adjustments not already included in product line totals. Enter zero explicitly when none apply. For an adjustment spread across several VAT rates, use manual review; this preview accepts one tax rate per adjustment.</p>
          <form method="get" className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="scan" value={reviewed.id}/>
            {query.basis==="confirmed"&&<input type="hidden" name="basis" value="confirmed"/>}
            {query.packs==="confirmed"&&<input type="hidden" name="packs" value="confirmed"/>}
            <label>Separate net delivery charge<input name="charge" required className="block w-full rounded border p-2" defaultValue={query.charge??""}/></label>
            <label>Charge VAT rate (%)<input name="chargeVat" className="block w-full rounded border p-2" defaultValue={query.chargeVat??""}/></label>
            <label>Separate net header discount<input name="discount" required className="block w-full rounded border p-2" defaultValue={query.discount??""}/></label>
            <label>Discount VAT rate (%)<input name="discountVat" className="block w-full rounded border p-2" defaultValue={query.discountVat??""}/></label>
            <label>VAT rounding<select name="rounding" required className="block w-full rounded border p-2" defaultValue={query.rounding??""}><option value="">Verify rounding</option><option value="line">Per line</option><option value="rate">Per VAT rate</option></select></label>
            <label><input type="checkbox" name="tax" value="confirmed" required/> I checked the printed line nets, VAT rates, separate adjustments and rounding.</label>
            <button className="w-fit rounded border px-3 py-2">Check financial totals</button>
          </form>
          {taxPreview&&<div>
            <p role="status">{taxPreview.state==="agrees"?"Reported totals agree":taxPreview.state==="differs"?"Reported totals differ":"Review required"} — not booking approval.</p>
            {taxPreview.issues.length>0&&<ul>{taxPreview.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul>}
            {taxPreview.totals&&<><WorkbookGrid title="VAT rate breakdown" scopeLabel="Attested draft arithmetic" canExport={target.can_export}
              columns={[{key:"rate",label:"VAT %",kind:"number"},{key:"net",label:"Net",kind:"number"},{key:"vat",label:"VAT",kind:"number"},{key:"gross",label:"Gross",kind:"number"}]}
              rows={taxPreview.buckets.map(b=>({id:b.rate,cells:{rate:{text:b.rate},net:{text:b.net},vat:{text:b.vat},gross:{text:b.gross}}}))}/>
              <p>Calculated net {taxPreview.totals.net} · VAT {taxPreview.totals.vat} · Gross {taxPreview.totals.gross}</p>
              <p>Printed less calculated: net {taxPreview.totals.delta.net} · VAT {taxPreview.totals.delta.vat} · Gross {taxPreview.totals.delta.gross}</p></>}
          </div>}
        </section>
        {!extracted.lines.length ? <p className="mt-3">No readable product lines were returned.</p> :
          <WorkbookGrid title="Extracted invoice lines" scopeLabel="Unverified invoice draft" canExport={target.can_export}
            columns={draftColumns} rows={extracted.lines.map((entry,idx)=>({id:String(idx),cells:{
              description:{text:entry.description??""},supplierProductCode:{text:entry.supplierProductCode??""},barcode:{text:entry.barcode??""},
              quantity:{text:entry.quantity??""},unit:{text:entry.unit??""},netUnitCost:{text:entry.netUnitCost??""},
              packSize:{text:entry.packSize??""},discount:{text:entry.discount??""},sourcePage:{text:entry.sourcePage??""},
              vatRate:{text:entry.vatRate??""},netLineTotal:{text:entry.netLineTotal??""}}}))}/>}

      </>}
    </section>}
  </main>;
}
