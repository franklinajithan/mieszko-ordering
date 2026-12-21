import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {userId} from "@/lib/auth/admin-form";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {deliveryImportDetails,deliveryImportsEnabled} from "@/lib/deliveries/imports";
import {deliveryInvoiceTimeline,deliveryWorkspaceDocumentGroups,deliveryWorkspaceInvoiceOverview,deliveryWorkspaceInvoices,deliveryWorkspaceSummary} from "@/lib/deliveries/workspace";
import {scanEnabled} from "@/lib/invoices/delivery-scans";
import {invoiceComparison,invoicesEnabled} from "@/lib/invoices/register";
import {receivingIssuesEnabled} from "@/lib/invoices/receiving-issues";
import {orderEvidenceEnabled} from "@/lib/invoices/order-evidence";

const tabs=[{key:"overview",label:"Overview"},{key:"discrepancies",label:"Discrepancies"},
  {key:"documents",label:"Documents"},{key:"claims",label:"Receiving & claims"},{key:"history",label:"Invoice history"}] as const;
const cursor=(value:string|undefined)=>typeof value==="string"&&/^\d{1,5}$/.test(value)?Number(value):0;
const cell=(text:string|number|null|undefined,href?:string)=>({text:text==null?"":String(text),...(href?{href}:{})});
const receiptColumns=[{key:"row",label:"Source row",kind:"number" as const},{key:"delivery",label:"Delivery"},
  {key:"day",label:"Business date",kind:"date" as const},{key:"supplier",label:"Supplier"},{key:"product",label:"Product"},
  {key:"code",label:"ItemCode"},{key:"barcode",label:"Barcode"},{key:"qty",label:"Reported receipt",kind:"number" as const}];

export default async function DeliveryImportPage({params,searchParams}:{
  params:Promise<{id:string}>;searchParams:Promise<{tab?:string;after?:string;docAfter?:string;invoice?:string;itemAfter?:string;basis?:string}>;
}){
  const config=browserAuthConfig(),id=userId((await params).id);
  if(!config||!id||!deliveryImportsEnabled())notFound();
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  if(!digest)redirect("/login");
  const account=await readSession(token);
  if(!account||account.must_change_password)redirect("/account");
  const q=await searchParams,tab=tabs.find(t=>t.key===q.tab)?.key??"overview";
  const rowCursor=tab==="overview"?cursor(q.after):0;
  const detail=await deliveryImportDetails(digest,id,rowCursor);
  if(!detail)notFound();
  const invoiceAccess=invoicesEnabled()&&detail.can_view_invoices;
  const attachmentAccess=invoiceAccess&&scanEnabled();
  const [summary,exact,groups,invoiceOverview]=await Promise.all([
    deliveryWorkspaceSummary(digest,id),
    invoiceAccess&&tab!=="overview"?deliveryWorkspaceInvoices(digest,id):[],
    tab==="documents"&&attachmentAccess?deliveryWorkspaceDocumentGroups(digest,id,cursor(q.docAfter)):[],
    invoiceAccess&&tab==="overview"?deliveryWorkspaceInvoiceOverview(digest,id):[],
  ]);
  const invoiceId=typeof q.invoice==="string"?userId(q.invoice):null;
  const selected=tab==="discrepancies"||tab==="history"?(exact.slice(0,50).find(i=>i.id===invoiceId)??(!q.invoice&&exact.length===1?exact[0]:null)):null;
  const verified=q.basis==="confirmed";
  const itemCursor=typeof q.itemAfter==="string"?q.itemAfter.replaceAll("\0","").slice(0,512):"";
  const comparison=selected&&tab==="discrepancies"?await invoiceComparison(digest,selected.id,id,itemCursor):null;
  const timeline=selected&&tab==="history"?await deliveryInvoiceTimeline(digest,id,selected.id,receivingIssuesEnabled()):[];
  const invoicePath=selected?`/invoices/${selected.id}`:"";
  const receiptRows=detail.rows.slice(0,30), comparisonRows=comparison?.rows.slice(0,50)??[];
  const comparisonQuery=(itemAfter?:string)=>"?"+new URLSearchParams({tab:"discrepancies",invoice:selected!.id,
    ...(itemAfter?{itemAfter}:{}),...(verified?{basis:"confirmed"}:{})});
  return <main className="mx-auto max-w-7xl space-y-5 px-4 py-6">
    <header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <Link href="/deliveries" className="text-sm font-medium text-emerald-800 underline">Delivery imports</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Delivery workspace</h1>
      <p className="mt-1 break-all text-slate-600">{detail.store} · {detail.name}</p>
      {detail.can_export&&<a href={`/api/delivery-imports/${id}`} className="mt-2 inline-block text-sm font-medium text-emerald-800 underline">Download original workbook</a>}
    </header>
    <nav aria-label="Delivery workspace sections" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
      {tabs.filter(t=>t.key!=="history"||invoiceAccess).map(t=><Link key={t.key} href={"?tab="+t.key+(selected&&(t.key==="history"||t.key==="discrepancies")?"&invoice="+selected.id:"")} aria-current={tab===t.key?"page":undefined}
        className={"rounded-md px-3 py-2 text-sm font-medium "+(tab===t.key?"bg-emerald-800 text-white":"bg-white text-slate-800 hover:bg-slate-100")}>{t.label}</Link>)}
    </nav>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
      {[["Source rows",detail.count],["Receipt groups",summary?.groups??0],["Rows without ItemCode",summary?.missing_item_codes??0],
        ["Rows without invoice ref",summary?.missing_invoice_refs??0]].map(([label,value])=><div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <dt className="text-slate-600">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    {tab==="overview"&&<section aria-label="Overview" className="space-y-3">
      <p className="text-sm text-slate-700">A workbook can contain several deliveries. Reported receipt is not a physical count; a reference does not confirm booking or payment.</p>
      {invoiceAccess&&<section aria-label="Invoice and settlement overview" className="space-y-2">
        <h2 className="text-lg font-semibold">Invoice and settlement overview</h2>
        <p className="text-sm text-slate-700">Exact store, supplier and invoice references only. Amounts apply to the whole invoice, not just this workbook. Credits are recorded supplier credit, not claim drafts. VAT and external booking are not verified here.</p>
        {invoiceOverview.length===0?<p className="text-sm">No exact registered invoice for this workbook.</p>:
          <WorkbookGrid title="Linked invoices and settlement" scopeLabel="Latest 50 exact references · whole invoice values in GBP"
            columns={[{key:"ref",label:"Invoice"},{key:"supplier",label:"Supplier"},{key:"date",label:"Invoice date",kind:"date"},
              {key:"comparison",label:"Receipt review"},{key:"gross",label:"Verified gross £",kind:"number"},
              {key:"paid",label:"Payment allocated £",kind:"number"},{key:"credit",label:"Credit allocated £",kind:"number"},
              {key:"balance",label:"Open balance £",kind:"number"},{key:"status",label:"Settlement evidence"}]}
            rows={invoiceOverview.slice(0,50).map(i=>({id:i.id,cells:{
              ref:cell(i.reference,`/invoices/${i.id}?delivery=${id}`),supplier:cell(i.supplier),date:cell(i.invoice_date),
              comparison:cell(i.reviewed_here?(i.review==="reconciled"?"Reconciled here":"Needs review"):i.review?"Latest review is not tied to this workbook":"Not reviewed"),
              gross:cell(i.gross),paid:cell(i.paid),credit:cell(i.credits),balance:cell(i.open,`/invoices/${i.id}/settlement`),
              status:cell(i.gross===null?"No verified gross amount":i.open==="0.00"?"Fully allocated":"Open balance"),
            }}))}/>}
        {invoiceOverview.length>50&&<p className="text-sm">More exact references exist. Use Supplier invoices to find older records.</p>}
      </section>}
      <WorkbookGrid title="Imported receipt rows" scopeLabel="Current page only" canExport={detail.can_export}
        columns={attachmentAccess?[...receiptColumns,{key:"documents",label:"Documents"}]:receiptColumns}
        rows={receiptRows.map(r=>({id:String(r.row),cells:{row:cell(r.row),delivery:cell(r.delivery),day:cell(r.day),supplier:cell(r.supplier),
          product:cell(r.product),code:cell(r.code),barcode:cell(r.barcode),qty:cell(r.quantity),
          ...(attachmentAccess?{documents:cell("Documents",`/deliveries/${id}/invoice-scan/${r.row}`)}:{})}}))}/>
      {detail.rows.length>receiptRows.length&&<Link className="underline" href={"?tab=overview&after="+receiptRows.at(-1)!.row}>More receipt rows</Link>}
      {rowCursor>0&&<Link className="ml-4 underline" href="?tab=overview">First page</Link>}
    </section>}
    {tab==="discrepancies"&&<section aria-label="Discrepancies" className="space-y-3">
      <h2 className="text-lg font-semibold">Invoice and receipt comparison</h2>
      <p className="text-sm">Only exact workbook invoice references for this store and supplier appear. A difference is not a confirmed shortage.</p>
      {!invoiceAccess?<p>Invoice comparison is not available for this store or account.</p>:!exact.length
        ?<p>No exactly referenced registered invoice is available. Check Documents for drafts and supporting files.</p>:<>
          <form method="get" className="grid max-w-2xl gap-3 rounded-lg border border-slate-200 bg-white p-4">
            <input type="hidden" name="tab" value="discrepancies"/>
            <label className="grid gap-1">Registered invoice <select name="invoice" defaultValue={selected?.id??""} required className="rounded border p-2">
              <option value="">Choose invoice</option>{exact.slice(0,50).map(i=><option key={i.id} value={i.id}>{i.reference} · Supplier {i.supplier}</option>)}
            </select></label>
            <label><input type="checkbox" name="basis" value="confirmed" defaultChecked={verified}/> I verified the same units, pack basis and net GBP prices across the invoice and receipt.</label>
            <button className="w-fit rounded bg-emerald-800 px-3 py-2 text-white">Compare selected invoice</button>
          </form>
          {q.invoice&&!selected&&<p role="alert">That invoice is not an available exact reference for this workbook.</p>}
          {exact.length>50&&<p className="text-sm">Showing the 50 latest exact references.</p>}
          {selected&&comparison&&<>
            <div className="flex flex-wrap gap-4 text-sm">
              <Link className="underline" href={`/invoices/${selected.id}?delivery=${id}`}>Open invoice {selected.reference}</Link>
              {receivingIssuesEnabled()&&<Link className="underline" href={`/invoices/${selected.id}/receiving-issues`}>Review confirmed receiving issues</Link>}
              {orderEvidenceEnabled()&&<Link className="underline" href={`/invoices/${selected.id}/order-check?delivery=${id}`}>Compare with confirmed order</Link>}
            </div>
            {!verified&&<p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-950">Reported values only. Quantity and price conclusions are withheld until you verify the basis.</p>}
            {comparison.unkeyed>0&&<p className="text-sm">{comparison.unkeyed} exactly referenced receipt lines have no ItemCode and are excluded from keyed comparisons.</p>}
            <WorkbookGrid key={selected.id} title="Line comparison" scopeLabel="Selected invoice · current page only" canExport={selected.can_export}
              columns={[{key:"item",label:"ItemCode"},{key:"inQty",label:"Billed quantity",kind:"number"},{key:"rcQty",label:"Reported receipt",kind:"number"},
                {key:"inCost",label:"Invoice net unit cost",kind:"number"},{key:"rcCost",label:"Reported receipt cost"},
                {key:"qtyCheck",label:"Quantity check"},{key:"price",label:"Price check"}]}
              rows={comparisonRows.map(r=>({id:r.code,cells:{item:cell(r.code),inQty:cell(r.invoice_qty),rcQty:cell(r.delivery_qty),inCost:cell(r.invoice_cost),
                rcCost:cell(r.delivery_min_cost===r.delivery_max_cost?r.delivery_min_cost:[r.delivery_min_cost,r.delivery_max_cost].filter(Boolean).join("–")),
                qtyCheck:cell(verified?r.quantity_status:"Basis not checked"),
                price:cell(!verified||r.reported_price_difference===null?"Not compared":r.reported_price_difference?"Reported price differs":"Reported price agrees")}}))}/>
            {comparison.rows.length>comparisonRows.length&&<Link className="underline" href={comparisonQuery(comparisonRows.at(-1)!.code)}>More comparison lines</Link>}
            {itemCursor&&<Link className="ml-4 underline" href={comparisonQuery()}>First comparison page</Link>}
          </>}
      </>}
    </section>}
    {tab==="documents"&&<section aria-label="Documents" className="space-y-3">
      {attachmentAccess&&<>
        <WorkbookGrid title="Delivery group documents" scopeLabel="Current group page only"
          columns={[{key:"ref",label:"Delivery reference"},{key:"supplier",label:"Supplier"},{key:"date",label:"Business date",kind:"date"},{key:"open",label:"Action"}]}
          rows={groups.slice(0,30).map(g=>({id:String(g.row),cells:{ref:cell(g.reference),supplier:cell(g.supplier),date:cell(g.day),
            open:cell("Open documents",`/deliveries/${id}/invoice-scan/${g.row}`)}}))}/>
        {groups.length>30&&<Link className="underline" href={"?tab=documents&docAfter="+groups[29].row}>More delivery groups</Link>}
        {cursor(q.docAfter)>0&&<Link className="ml-4 underline" href="?tab=documents">First group page</Link>}
      </>}
      {!invoiceAccess&&<p>Invoice documents are not available for this store or account.</p>}
      {invoiceAccess&&<WorkbookGrid title="Exactly referenced registered invoices" scopeLabel="Latest 50 exact references"
        columns={[{key:"ref",label:"Invoice reference"},{key:"supplier",label:"Supplier"},{key:"original",label:"Original"}]}
        rows={exact.slice(0,50).map(i=>({id:i.id,cells:{ref:cell(i.reference,`/invoices/${i.id}?delivery=${id}`),supplier:cell(i.supplier),
          original:i.can_export?cell("Download original invoice",`/api/invoices/${i.id}/original`):cell("Unavailable")}}))}/>}
    </section>}
    {tab==="history"&&<section aria-label="Invoice history" className="space-y-3">
      <h2 className="text-lg font-semibold">Invoice and settlement timeline</h2>
      <p className="text-sm text-slate-700">Read-only MRMS evidence. Receipt reviews refer to this workbook; claims and settlement belong to the whole invoice. A credit does not prove a claim was settled. External booking and supplier replies are not tracked here.</p>
      {!invoiceAccess?<p>Invoice history is not available for this account.</p>:exact.length===0?
        <p>No exactly referenced registered invoice is available.</p>:<>
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <input type="hidden" name="tab" value="history"/>
          <div className="grid gap-1">
            <label htmlFor="history-invoice">Registered invoice</label>
            <select id="history-invoice" name="invoice" defaultValue={selected?.id??""} required className="rounded border p-2">
              <option value="">Choose invoice</option>
              {exact.slice(0,50).map(i=><option key={i.id} value={i.id}>{i.reference} · Supplier {i.supplier}</option>)}
            </select>
          </div>
          <button className="rounded bg-emerald-800 px-3 py-2 text-white">Show invoice history</button>
        </form>
        {q.invoice&&!selected&&<p role="alert">That invoice is not an available exact reference for this workbook.</p>}
        {selected&&<WorkbookGrid key={selected.id} title="Invoice evidence timeline" scopeLabel="Selected invoice · latest 100 recorded events · UK time"
          columns={[{key:"at",label:"Recorded (UK)"},{key:"event",label:"Event"},{key:"detail",label:"What it shows"},
            {key:"amount",label:"Amount £",kind:"number"}]}
          rows={timeline.slice(0,100).map(e=>({id:e.key,cells:{at:cell(e.at),
            event:cell(e.event,e.destination==="claims"?invoicePath+"/receiving-issues":e.destination==="settlement"?invoicePath+"/settlement":invoicePath+"?delivery="+id),
            detail:cell(e.detail),amount:cell(e.amount)}}))}/>}
        {timeline.length>100&&<p className="text-sm">Older records are available in the invoice evidence screens.</p>}
      </>}
    </section>}
    {tab==="claims"&&<section aria-label="Receiving and claims" className="space-y-3">
      <p className="text-sm">Record verified counts, damage or a short date on the registered invoice. MRMS does not send claims automatically.</p>
      {invoiceAccess&&receivingIssuesEnabled()?<WorkbookGrid title="Receiving and claim review" scopeLabel="Exact registered references"
        columns={[{key:"ref",label:"Invoice reference"},{key:"supplier",label:"Supplier"},{key:"review",label:"Review action"}]}
        rows={exact.slice(0,50).map(i=>({id:i.id,cells:{ref:cell(i.reference),supplier:cell(i.supplier),
          review:cell("Open receiving evidence and claims",`/invoices/${i.id}/receiving-issues`)}}))}/>:
        <p>Receiving and claim review is not available for this account.</p>}
    </section>}
  </main>;
}
