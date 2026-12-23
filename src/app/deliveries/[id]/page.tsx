import Link from "next/link";
import Decimal from "decimal.js";
import {nebulaWorkspace,nebulaReceiptRows,nebulaVersions,nebulaDocumentHistory} from "@/lib/deliveries/nebula-workspace";
import {reviewedScanRegistrationEnabled} from "@/lib/invoices/reviewed-scan-registration";
import {RecheckDelivery} from "@/components/deliveries/recheck-delivery";
import {NebulaReceiptGrid} from "@/components/deliveries/nebula-receipt-grid";
import {providerReady,deliveryScanDetails,scanReceiptEvidence} from "@/lib/invoices/delivery-scans";
import {matchDraftToReceipt,ordinaryShortageCandidate,isWeightedDraft,draftDescriptionCheck,draftSupplierCheck} from "@/lib/invoices/draft-receipt-match";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {LinkedInvoiceSummary} from "@/components/deliveries/linked-invoice-summary";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {userId} from "@/lib/auth/admin-form";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {deliveryImportDetails,deliveryImportsEnabled} from "@/lib/deliveries/imports";
import {deliveryInvoiceTimeline,deliveryWorkspaceDocumentGroups,deliveryWorkspaceInvoiceOverview,deliveryWorkspaceInvoices,deliveryWorkspaceSummary} from "@/lib/deliveries/workspace";
import {allocationsEnabled,deliveryAllocationLinks} from "@/lib/invoices/allocation-register";
import {scanEnabled} from "@/lib/invoices/delivery-scans";
import {invoiceComparison,invoicesEnabled} from "@/lib/invoices/register";
import {bookingEvidenceEnabled,bookingEvidenceView} from "@/lib/invoices/booking-evidence";
import {settlementReview} from "@/lib/invoices/settlement";
import {receivingIssues,reasons,receivingIssuesEnabled} from "@/lib/invoices/receiving-issues";
import {receiptFollowups} from "@/lib/invoices/receipt-followups";
import {catalogueFollowupsEnabled,catalogueFollowupStatuses} from "@/lib/deliveries/catalogue-followups";
import {deliveryCatalogueReview} from "@/lib/deliveries/workspace-catalogue";
import {qualityRules,qualityStatuses} from "@/lib/deliveries/quality-status";
import {orderEvidenceEnabled} from "@/lib/invoices/order-evidence";

const tabs=[{key:"overview",label:"Invoice Overview"},{key:"documents",label:"Invoice Documents"},{key:"discrepancies",label:"Discrepancies"},
  {key:"missing",label:"Missing Products"},{key:"new-products",label:"New Products"},{key:"prices",label:"Price Changes"},{key:"supplier-corrections",label:"Supplier Corrections"},{key:"description-corrections",label:"Description Corrections"},{key:"evidence",label:"Shop Evidence"},{key:"claims",label:"Claims"},{key:"credits",label:"Credit Notes"},{key:"booking",label:"Booking"},{key:"history",label:"Invoice History"}] as const;
const tabGroups=[
  {label:"Review",keys:["overview","documents","discrepancies","missing","prices"]},
  {label:"Catalogue",keys:["new-products","supplier-corrections","description-corrections"]},
  {label:"Evidence & settlement",keys:["evidence","claims","credits","booking","history"]},
] as const;
const cursor=(value:string|undefined)=>typeof value==="string"&&/^\d{1,5}$/.test(value)?Number(value):0;
const cell=(text:string|number|null|undefined,href?:string)=>({text:text==null?"":String(text),...(href?{href}:{})});
const receiptColumns=[{key:"row",label:"Source row",kind:"number" as const},{key:"delivery",label:"Delivery"},
  {key:"day",label:"Business date",kind:"date" as const},{key:"supplier",label:"Supplier"},{key:"product",label:"Product"},
  {key:"code",label:"ItemCode"},{key:"barcode",label:"Barcode"},{key:"qty",label:"Reported receipt",kind:"number" as const},{key:"sourceStatus",label:"Reported source status"}];

export default async function DeliveryImportPage({params,searchParams}:{
  params:Promise<{id:string}>;searchParams:Promise<{tab?:string;after?:string;docAfter?:string;invoice?:string;itemAfter?:string;basis?:string; refreshed?:string; scan?:string; packs?:string}>;
}){
  const config=browserAuthConfig(),id=userId((await params).id);
  if(!config||!id||!deliveryImportsEnabled())notFound();
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  if(!digest)redirect("/login");
  const account=await readSession(token);
  if(!account||account.must_change_password)redirect("/account");
  const q=await searchParams;
  const tab=q.tab==="scanned"||q.tab==="weights"?q.tab:tabs.find(t=>t.key===q.tab)?.key??"overview";
  const rowCursor=tab==="overview"?cursor(q.after):0;
  const detail=await deliveryImportDetails(digest,id,rowCursor);
  if(!detail)notFound();
  const nebula=await nebulaWorkspace(digest,id);
  const simple=!!nebula, activeTab=simple&&!q.tab?"scanned":tab;
  const rawRows=simple&&(activeTab==="scanned"||activeTab==="weights")?await nebulaReceiptRows(digest,id,cursor(q.after)):[];
  const versions=simple&&activeTab==="documents"?await nebulaVersions(digest,id):[];
  const invoiceAccess=invoicesEnabled()&&detail.can_view_invoices;
  const attachmentAccess=invoiceAccess&&scanEnabled();
  const docs=simple&&attachmentAccess?await nebulaDocumentHistory(digest,id):[];
  const uploadTarget=simple&&attachmentAccess&&nebula?.first_row?await deliveryScanDetails(digest,id,nebula.first_row,null):null;
  const invoices=docs.filter(d=>d.kind==="invoice"),refs=invoices.map(d=>d.reference);
  const draftNet=invoices.length&&invoices.length<=200&&invoices.every(d=>d.status==="review"&&d.reference&&d.currency==="GBP"&&d.net!==null&&/^-?\d+(\.\d+)?$/.test(d.net))&&new Set(refs).size===refs.length?invoices.reduce((a,d)=>a.plus(d.net!),new Decimal(0)):null;
  const cash=(value:string|null|Decimal)=>value===null?"Not available":"£"+new Decimal(value).toFixed(2);
  const selectedScan=invoices.find(d=>d.id===q.scan)??(!q.scan&&invoices.length===1?invoices[0]:null);
  const draftDetails=selectedScan&&nebula?.first_row?await deliveryScanDetails(digest,id,nebula.first_row,selectedScan.id):null;
  const draft=draftDetails?.scans.find(d=>String(d.id)===selectedScan?.id)?.extracted;
  // Multiple invoices may share one receipt: never compare each one against the whole receipt as if exclusive.
  const draftComparison=draft&&invoices.length===1&&nebula?.first_row?matchDraftToReceipt(draft.lines,await scanReceiptEvidence(digest,id,nebula.first_row),q.basis==="confirmed",q.packs==="confirmed"):null;
  const missingCandidates=q.basis!=="confirmed"?undefined:draftComparison?.rows.filter(ordinaryShortageCandidate).length;

  const [summary,exact,groups,invoiceOverview]=await Promise.all([
    deliveryWorkspaceSummary(digest,id),
    invoiceAccess?deliveryWorkspaceInvoices(digest,id):[],
    tab==="documents"&&attachmentAccess?deliveryWorkspaceDocumentGroups(digest,id,cursor(q.docAfter)):[],
    invoiceAccess&&tab==="overview"?deliveryWorkspaceInvoiceOverview(digest,id):[],
  ]);
  const catalogueTab=tab==="new-products"||tab==="supplier-corrections"||tab==="description-corrections"?tab:null;
  const catalogueAfter=typeof q.after==="string"&&/^\d{1,15}$/.test(q.after)?Number(q.after):0;
  const catalogue=catalogueTab?await deliveryCatalogueReview(digest,id,catalogueTab,catalogueAfter):null;
  const catalogueRows=catalogue?.rows.slice(0,50)??[];
  const hoStatuses=new Map((catalogueTab&&invoiceAccess&&catalogueFollowupsEnabled()?await catalogueFollowupStatuses(digest,id):[]).map(r=>[r.row,r]));
  const allocationLinks=invoiceAccess&&allocationsEnabled()&&tab==="overview"?await deliveryAllocationLinks(digest,id):[];
  const invoiceId=typeof q.invoice==="string"?userId(q.invoice):null;
  const compareTab=tab==="discrepancies"||tab==="missing"||tab==="prices";
  const evidenceTab=tab==="evidence"||tab==="credits"||tab==="booking";
  const selected=exact.slice(0,50).find(i=>i.id===invoiceId)??(!q.invoice&&exact.length===1?exact[0]:null);
  const verified=q.basis==="confirmed";
  const itemCursor=typeof q.itemAfter==="string"?q.itemAfter.replaceAll("\0","").slice(0,512):"";
  const comparison=selected&&compareTab?await invoiceComparison(digest,selected.id,id,itemCursor,tab==="missing"||tab==="prices"?tab:"all"):null;
  const timeline=selected&&tab==="history"?await deliveryInvoiceTimeline(digest,id,selected.id,receivingIssuesEnabled()):[];
  const credits=selected&&tab==="credits"?await settlementReview(digest,selected.id):null;
  const booking=selected&&tab==="booking"&&bookingEvidenceEnabled()?await bookingEvidenceView(digest,selected.id):null;
  const shopIssues=selected&&tab==="evidence"&&receivingIssuesEnabled()?await receivingIssues(digest,selected.id,cursor(q.after)):[];
  const followups=selected&&(tab==="discrepancies"||tab==="evidence")&&receivingIssuesEnabled()
    ?await receiptFollowups(digest,selected.id,id):[];
  const openFollowups=followups.filter(f=>f.confirmed_qty===null).length;
  const invoicePath=selected?`/invoices/${selected.id}`:"";
  const tabHref=(key:string)=>"?" + new URLSearchParams({tab:key,...(selected?{invoice:selected.id}:{}),...(selectedScan?{scan:selectedScan.id}:{})});
  const receiptRows=detail.rows.slice(0,30), comparisonRows=comparison?.rows.slice(0,50)??[];
  const comparisonQuery=(itemAfter?:string)=>"?"+new URLSearchParams({tab,invoice:selected!.id,
    ...(itemAfter?{itemAfter}:{}),...(verified?{basis:"confirmed"}:{})});
  return <main className={simple?"mx-auto max-w-[1600px] space-y-3":"mx-auto max-w-7xl space-y-5 px-4 py-6"}>
    {simple&&nebula?<header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap justify-between gap-3"><div><Link href="/bookkeeping" className="text-sm text-emerald-800 underline">Back to bookkeeping</Link><h1 className="text-xl font-semibold">{nebula.supplier} · {nebula.delivery}</h1><p className="text-sm text-slate-600">{detail.store} · {nebula.day} · Dispatch {nebula.dispatch||"—"} · {nebula.lifecycle}</p></div><div className="flex flex-wrap items-start gap-2">{detail.can_export&&<a href={`/api/delivery-imports/${id}`} className="rounded border px-3 py-2 text-sm">Delivery Excel</a>}{account.can_manage_users&&nebula.refreshStore&&nebula.latest_id===id&&<RecheckDelivery store={nebula.refreshStore} delivery={nebula.delivery} day={nebula.day}/>}</div></div>
      {nebula.latest_id!==id&&<p className="mt-2 rounded bg-amber-50 p-2 text-sm"><Link className="underline" href={'/deliveries/'+nebula.latest_id}>Open latest copy</Link> · viewing previous evidence</p>}
      {q.refreshed==="1"&&<p role="status" className="mt-2 text-sm text-emerald-800">Latest downloaded copy saved. Review discrepancies and claims again.</p>}
      <dl className="mt-3 grid grid-cols-2 gap-2 rounded border bg-slate-50 p-3 md:grid-cols-4">{[["AI invoice net (draft)",cash(draftNet)],["Delivery net",cash(nebula.net)],["Draft net difference",draftNet!==null&&nebula.net!==null?cash(draftNet.minus(nebula.net)):"Not available"],["Missing candidates",missingCandidates===undefined?"Review required":String(missingCandidates)]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-600">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}</dl>
      {uploadTarget?.target.can_upload&&nebula.first_row&&<form method="post" encType="multipart/form-data" action={`/api/delivery-imports/${id}/invoice-scan/${nebula.first_row}`} className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3"><input type="hidden" name="documentKind" value="invoice"/><label className="grid gap-1 text-sm font-medium">Upload invoice PDF / photo<input name="invoice" type="file" required accept=".pdf,.jpg,.jpeg,.png" className="max-w-full text-sm"/></label><button className="rounded bg-emerald-800 px-4 py-2 text-sm text-white">Submit invoice</button><Link href={`/deliveries/${id}/invoice-scan/${nebula.first_row}`} className="px-2 py-2 text-sm text-emerald-800 underline">Invoice documents & comparison</Link><span className="text-xs text-slate-500">{providerReady()?"Invoice extraction enabled":"Original saved; extraction not enabled"}</span></form>}
    </header>:<header className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <Link href="/deliveries" className="text-sm font-medium text-emerald-800 underline">Delivery imports</Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Delivery workspace</h1>
      <p className="mt-1 break-all text-slate-600">{detail.store} · {detail.name}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3"><p className="inline-flex rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">{detail.status_summary?"Reported MSP status: "+detail.status_summary+(detail.status_missing?" · Some not supplied":""):"MSP delivery status not supplied"}</p>
      {detail.can_export&&<a href={`/api/delivery-imports/${id}`} className="inline-block text-sm font-medium text-emerald-800 underline">Download original workbook</a>}</div>
    </header>}
    {invoiceAccess&&(!simple||activeTab==="overview"||exact.length>0)&&<section aria-label="Invoice context" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Active invoice</p>
        {selected?<Link href={invoicePath+"?delivery="+id} className="mt-1 block break-all font-semibold text-emerald-800 underline">{selected.reference} · Supplier {selected.supplier}</Link>:
          <p className="mt-1 text-sm text-slate-700">{exact.length?"Choose one invoice to review its lines.":"No exact registered invoice for this workbook."}</p>}
      </div>
      {exact.length>1&&<form method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value={tab}/>
        <label className="grid gap-1 text-xs text-slate-600">Change invoice context<select name="invoice" required defaultValue={selected?.id??""} className="max-w-[260px] rounded border border-slate-300 bg-white p-2 text-sm text-slate-900">
          <option value="">Choose registered invoice</option>{exact.slice(0,50).map(i=><option key={i.id} value={i.id}>{i.reference} · {i.supplier}</option>)}</select></label>
        <button className="rounded-md bg-emerald-800 px-3 py-2 text-sm font-medium text-white">Set context</button>
      </form>}
      <p className="text-xs text-slate-500">{exact.length>50?"50+ ":exact.length+" "}exact references · changing the invoice clears comparison basis</p>
    </section>}
    {simple?<nav aria-label="Delivery workspace sections" className="flex overflow-x-auto gap-1 rounded-t-xl border border-slate-200 bg-white px-2 pt-2">{[{key:"scanned",label:"Scanned Delivery"},{key:"discrepancies",label:"Discrepancies"},{key:"prices",label:"Price Issues"},{key:"description-corrections",label:"Description Issues"},{key:"supplier-corrections",label:"Supplier Code Issues"},{key:"weights",label:"Weight Issues"},{key:"claims",label:"Claims"},{key:"documents",label:"Documents"}].map(t=><Link key={t.key} aria-current={activeTab===t.key?"page":undefined} className={"whitespace-nowrap border-b-[3px] px-3 py-3 text-sm font-semibold "+(activeTab===t.key?"border-emerald-700 bg-emerald-50 text-emerald-900":"border-transparent text-slate-700 hover:bg-slate-50")} href={tabHref(t.key)}>{t.label}</Link>)}</nav>:<nav aria-label="Delivery workspace sections" className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm xl:grid-cols-3">
      {tabGroups.map(group=><section key={group.label} aria-label={group.label} className="min-w-0 space-y-2 rounded-lg bg-slate-50 p-2.5">
        <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{group.label}</h2>
        <div className="flex flex-wrap gap-1.5">
          {tabs.filter(t=>(group.keys as readonly string[]).includes(t.key)&&(t.key!=="history"||invoiceAccess)).map(t=><Link key={t.key} href={tabHref(t.key)} aria-current={tab===t.key?"page":undefined}
            className={"rounded-md px-3 py-2 text-sm font-medium ring-1 ring-inset "+(tab===t.key?"bg-emerald-800 text-white ring-emerald-800":"bg-white text-slate-800 ring-slate-200 hover:bg-slate-100")}>{t.label}</Link>)}
        </div>
      </section>)}
    </nav>}
    {!simple&&<dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
      {[["Source rows",detail.count],["Receipt groups",summary?.groups??0],["Rows without ItemCode",summary?.missing_item_codes??0],
        ["Rows without invoice ref",summary?.missing_invoice_refs??0]].map(([label,value])=><div key={label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <dt className="text-slate-600">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
    </dl>}
    {simple&&<details className="rounded border border-slate-200 bg-white p-2 text-sm"><summary className="cursor-pointer font-medium">Other delivery actions</summary><div className="mt-2 flex flex-wrap gap-3">{tabs.filter(t=>["overview","missing","new-products","evidence","credits","booking","history"].includes(t.key)&&(t.key!=="history"||invoiceAccess)).map(t=><Link key={t.key} href={tabHref(t.key)} className="text-emerald-800 underline">{t.label}</Link>)}</div></details>}
    {simple&&(activeTab==="scanned"||activeTab==="weights")&&<section className="space-y-2">{activeTab==="weights"&&<p className="rounded bg-amber-50 p-3 text-sm">Weight comparison needs verified kg units and invoice evidence. Do not infer kg from decimal quantities.</p>}<NebulaReceiptGrid weight={activeTab==="weights"} rows={rawRows.slice(0,200)} count={detail.count} canExport={detail.can_export}/>{rawRows.length>200&&<Link className="underline" href={`?tab=${activeTab}&after=${rawRows[199].row}`}>Next rows</Link>}{cursor(q.after)>0&&<Link className="ml-3 underline" href={`?tab=${activeTab}`}>First rows</Link>}</section>}
    {simple&&activeTab==="documents"&&<section className="space-y-3"><WorkbookGrid title="Original delivery copies" compact scopeLabel="First successful copy and later download observations" columns={[{key:"copy",label:"Copy"},{key:"at",label:"Downloaded"},{key:"state",label:"Status"},{key:"file",label:"Excel"}]} rows={versions.map(v=>({id:v.job_id+":"+v.manifest_index,cells:{copy:cell(v.first?"1st Copy":v.id===id?"Current workbook":"Refresh copy"),at:cell(v.observed_at),state:cell(v.lifecycle),file:v.can_export?cell(v.name,`/api/delivery-imports/${v.id}`):cell("Not permitted")}}))}/><WorkbookGrid title="Attached invoice PDFs and images" compact columns={[{key:"name",label:"Original document"},{key:"kind",label:"Type"},{key:"status",label:"Status"},{key:"review",label:"Review"}]} rows={docs.map(d=>({id:d.id,cells:{name:d.can_export?cell(d.name,`/api/delivery-imports/${d.import_id}/invoice-scan/${d.row}?original=${d.id}`):cell(d.name),kind:cell(d.kind),status:cell(d.status),review:cell("Review draft",`/deliveries/${id}/invoice-scan/${nebula!.first_row}?scan=${d.id}`)}}))}/></section>}
    {simple&&["discrepancies","prices","weights","claims","description-corrections","supplier-corrections"].includes(activeTab)&&docs.length>0&&<section className="rounded-lg border bg-white p-3"><h2 className="font-semibold">Invoice draft comparison</h2><div className="mt-2 flex flex-wrap gap-2">{docs.filter(d=>d.kind==="invoice").map(d=><Link key={d.id} className="rounded border px-2 py-1 text-sm text-emerald-800" href={`/deliveries/${id}/invoice-scan/${nebula!.first_row}?scan=${d.id}`}>{d.reference??d.name} · {d.status}</Link>)}</div></section>}
    {simple&&activeTab==="claims"&&reviewedScanRegistrationEnabled()&&draftDetails&&selectedScan&&<section className="space-x-2 rounded border bg-white p-3"><Link prefetch={false} className="rounded bg-emerald-800 px-3 py-2 text-white" href={draftDetails.scans.find(s=>String(s.id)===selectedScan.id)?.registered_scan?"/invoices/"+draftDetails.scans.find(s=>String(s.id)===selectedScan.id)!.registered_scan+"/receiving-issues":"/deliveries/"+id+"/invoice-scan/"+nebula!.first_row+"?scan="+selectedScan.id+"#reviewed-register"}>Review invoice and physical count before claim</Link><span className="text-sm">No automatic claim or email.</span></section>}
    {simple&&draftComparison&&["discrepancies","prices","weights","claims","description-corrections","supplier-corrections"].includes(activeTab)&&<section className="space-y-2 rounded border border-slate-200 bg-white p-3"><h2 className="font-semibold">AI invoice vs latest delivery (draft)</h2>{q.basis!=="confirmed"&&<form method="get" className="flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="tab" value={activeTab}/><input type="hidden" name="scan" value={selectedScan!.id}/><label><input type="checkbox" name="basis" value="confirmed" required/> Verified units, currency and net price basis</label><label><input type="checkbox" name="packs" value="confirmed"/> Verified pack sizes</label><button className="rounded border px-2 py-1">Compare numeric values</button></form>}
      <WorkbookGrid title={activeTab==="prices"?"Invoice cost checks":activeTab==="weights"?"Weight comparisons":activeTab==="claims"?"Shortage candidates – review only":activeTab==="description-corrections"?"Invoice description checks":activeTab==="supplier-corrections"?"Invoice supplier code checks":"Invoice quantity and identity checks"} compact scopeLabel="Unverified extraction, latest scanned receipt; not physical confirmation" canExport={detail.can_export&&!!draftDetails?.target.can_export} canSaveImage={activeTab==="discrepancies"} columns={[{key:"code",label:"ItemCode"},{key:"supplier",label:"Supplier code"},{key:"product",label:"Invoice product"},{key:"invoice",label:"Invoice qty",kind:"number"},{key:"received",label:"Scanned qty",kind:"number"},{key:"unit",label:"Invoice / scan unit"},{key:"invoiceCost",label:"Invoice cost",kind:"number"},{key:"receiptCost",label:"Scan cost",kind:"number"},{key:"check",label:"Review"},...(activeTab==="description-corrections"?[{key:"scannedName",label:"Scanned description"}]:activeTab==="supplier-corrections"?[{key:"scannedSupplier",label:"Scanned supplier code"},{key:"invoiceBarcode",label:"Invoice barcode"},{key:"scanBarcode",label:"Scan barcode"}]:[])]} rows={draftComparison.rows.filter(r=>activeTab==="weights"?isWeightedDraft(r):activeTab==="claims"?ordinaryShortageCandidate(r):activeTab==="description-corrections"?draftDescriptionCheck(r)!=="Descriptions agree":activeTab==="supplier-corrections"?draftSupplierCheck(r)!=="Supplier codes agree":activeTab==="prices"&&q.basis==="confirmed"?r.costCheck!=="Reported costs agree":true).map(r=>({id:String(r.invoiceRow),cells:{code:cell(r.receipt?.item_code),supplier:cell(r.line.supplierProductCode),product:cell(r.line.description),invoice:cell(r.line.quantity),received:cell(r.receipt?.quantity),unit:cell((r.line.unit??"?")+" / "+(r.receipt?.unit??"?")),invoiceCost:cell(r.line.netUnitCost),receiptCost:cell(r.receipt?.unit_cost),scannedName:cell(r.receipt?.product_name),scannedSupplier:cell(r.receipt?.supplier_code),invoiceBarcode:cell(r.line.barcode),scanBarcode:cell(r.receipt?.barcode),check:cell(activeTab==="description-corrections"?draftDescriptionCheck(r):activeTab==="supplier-corrections"?draftSupplierCheck(r):[r.label,r.quantityCheck,r.costCheck].filter(Boolean).join(" · "))}}))}/>
      {activeTab==="discrepancies"&&draftComparison.unpaired.length>0&&<WorkbookGrid title="Scanned rows without a unique invoice match" compact scopeLabel="Review extra scans or uncertain identity; not necessarily free goods" canExport={detail.can_export&&!!draftDetails?.target.can_export} columns={[{key:"code",label:"ItemCode"},{key:"name",label:"Scanned product"},{key:"supplier",label:"Supplier code"},{key:"barcode",label:"Barcode"},{key:"qty",label:"Scanned qty",kind:"number"},{key:"unit",label:"Unit"}]} rows={draftComparison.unpaired.map(r=>({id:String(r.row),cells:{code:cell(r.item_code),name:cell(r.product_name),supplier:cell(r.supplier_code),barcode:cell(r.barcode),qty:cell(r.quantity),unit:cell(r.unit)}}))}/>}
      {activeTab==="weights"&&<p className="text-sm text-amber-900">Weight discrepancies stay separate from missing-piece claims. Verify the supplier's weight basis and tolerance before claiming.</p>}
      {activeTab==="claims"&&<p className="text-sm text-amber-900">Confirm physical shortages and registered invoice evidence before preparing a supplier claim. A scan mismatch is not a claim. Existing sent evidence is unchanged.</p>}</section>}
    {simple&&invoices.length>1&&["discrepancies","prices","weights","claims","description-corrections","supplier-corrections"].includes(activeTab)&&<p role="status" className="rounded bg-amber-50 p-3 text-sm">Several invoice drafts share this delivery. Review allocation before treating missing lines or totals as a claim.</p>}
    {tab==="overview"&&(!simple||activeTab==="overview")&&<section aria-label="Overview" className="space-y-3">
      <p className="text-sm text-slate-700">A workbook can contain several deliveries. Reported receipt is not a physical count; a reference does not confirm booking or payment.</p>
      {invoiceAccess&&<section aria-label="Invoice and settlement overview" className="space-y-2">
        <h2 className="text-lg font-semibold">Invoice and settlement overview</h2>
        <p className="text-sm text-slate-700">Exact store, supplier and invoice references only. Amounts apply to the whole invoice, not just this workbook. Credits are recorded supplier credit, not claim drafts. VAT and external booking are not verified here.</p>
        {invoiceOverview.length>0&&<LinkedInvoiceSummary invoices={invoiceOverview}/>}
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
      {allocationLinks.length>0&&<WorkbookGrid title="Approved line allocations to this workbook" scopeLabel="Latest approved links; net invoice line values, not gross"
        columns={[{key:"ref",label:"Invoice"},{key:"supplier",label:"Supplier"},{key:"version",label:"Revision",kind:"number"},{key:"lines",label:"Allocated lines",kind:"number"},{key:"value",label:"Allocated net GBP",kind:"number"}]}
        rows={allocationLinks.map(i=>({id:i.id,cells:{ref:cell(i.reference,`/invoices/${i.id}/allocations`),supplier:cell(i.supplier),version:cell(i.version),lines:cell(i.lines),value:cell(i.value)}}))}/>}
      <WorkbookGrid title="Imported receipt rows" scopeLabel="Current page only" canExport={detail.can_export}
        columns={attachmentAccess?[...receiptColumns,{key:"documents",label:"Documents"}]:receiptColumns}
        rows={receiptRows.map(r=>({id:String(r.row),cells:{row:cell(r.row),delivery:cell(r.delivery),day:cell(r.day),supplier:cell(r.supplier),
          product:cell(r.product),code:cell(r.code),barcode:cell(r.barcode),qty:cell(r.quantity),sourceStatus:cell(r.status??"Not supplied"),
          ...(attachmentAccess?{documents:cell("Documents",`/deliveries/${id}/invoice-scan/${r.row}`)}:{})}}))}/>
      {detail.rows.length>receiptRows.length&&<Link className="underline" href={"?tab=overview&after="+receiptRows.at(-1)!.row}>More receipt rows</Link>}
      {rowCursor>0&&<Link className="ml-4 underline" href="?tab=overview">First page</Link>}
    </section>}
    {catalogueTab&&<section aria-label={tabs.find(t=>t.key===tab)!.label} className="space-y-3">
      <h2 className="text-lg font-semibold">{tabs.find(t=>t.key===tab)!.label} · review candidates</h2>
      <p className="text-sm">{catalogueTab==="new-products"?"Imported rows without an ItemCode. Check the barcode and HO/shop catalogue before classifying a product as new. No catalogue creation or shortage is inferred.":catalogueTab==="supplier-corrections"?"Stored supplier-code and pack quality issues for this workbook. Open a review to inspect historical evidence and record the decision.":"Missing descriptions or differing names observed for the same supplier and exact ItemCode within this workbook. These are imported descriptions, not approved replacement names."}</p>
      {!catalogue?<p>Catalogue review is not available for this store or account.</p>:<>
        {catalogueRows.length===0?<p>No review candidates in this page. This does not establish that the catalogue is correct.</p>:
        <WorkbookGrid key={tab} title={tabs.find(t=>t.key===tab)!.label} canExport={catalogue.canExport} scopeLabel="Imported workbook · current page"
          columns={[{key:"row",label:"Source row",kind:"number"},{key:"supplier",label:"Supplier"},{key:"delivery",label:"Delivery"},
            {key:"item",label:"ItemCode"},{key:"barcode",label:"Barcode"},{key:"product",label:"Imported description"},
            {key:"code",label:"Supplier product code"},{key:"pack",label:"Case size",kind:"number"},{key:"quantity",label:"Reported quantity",kind:"number"},
            {key:"cost",label:"Imported unit cost",kind:"number"},{key:"reason",label:"Review reason"},
            ...(catalogueTab==="description-corrections"?[{key:"alternatives",label:"Observed descriptions (up to 5)"}]:[]),
            ...(catalogueTab==="supplier-corrections"?[{key:"status",label:"Review status"},{key:"action",label:"Action"}]:[]),...(invoiceAccess&&catalogueFollowupsEnabled()?[{key:"ho",label:"HO follow-up"}]:[])]}
          rows={catalogueRows.map(r=>({id:r.key,cells:{row:cell(r.row,"/deliveries/"+id+"?tab=overview&after="+Math.max(0,r.row-1)),
            supplier:cell(r.supplier),delivery:cell(r.delivery),item:cell(r.item),barcode:cell(r.barcode),product:cell(r.product),
            code:cell(r.supplier_code),pack:cell(r.case_size),quantity:cell(r.quantity),cost:cell(r.cost),
            reason:cell(qualityRules[r.reason as keyof typeof qualityRules]??r.reason),alternatives:cell(r.alternatives),
            status:cell(r.status?qualityStatuses[r.status as keyof typeof qualityStatuses]??r.status:null),
            ho:cell(hoStatuses.get(r.row)?.stale?"Revised rescan — reopen":hoStatuses.get(r.row)?.stage.replaceAll("_"," ")??"Open catalogue request","/deliveries/"+id+"/catalogue/"+r.row),
            action:cell(r.issue_id?"Open issue review":null,r.issue_id?"/delivery-quality/"+r.issue_id:undefined)}}))}/>}
        {catalogue.rows.length>50&&<Link className="underline" href={"?tab="+tab+"&after="+catalogueRows.at(-1)!.key}>Next page</Link>}
        {catalogueAfter>0&&<Link className="ml-4 underline" href={"?tab="+tab}>First page</Link>}
      </>}
    </section>}
    {compareTab&&<section aria-label={tab==="missing"?"Missing Products":tab==="prices"?"Price Changes":"Discrepancies"} className="space-y-3">
      <h2 className="text-lg font-semibold">{tab==="missing"?"Reported missing or short-scanned invoice lines":tab==="prices"?"Reported invoice and receipt cost differences":"Invoice and receipt comparison"}</h2>
      <p className="text-sm">Only exact workbook invoice references for this store and supplier appear. This is a reported comparison, not the approved split-allocation or physical receipt balance. A difference is not a confirmed shortage or claim.</p>
      {!invoiceAccess?<p>Invoice comparison is not available for this store or account.</p>:!exact.length
        ?<p>No exactly referenced registered invoice is available. Check Documents for drafts and supporting files.</p>:<>
          <form method="get" className="grid max-w-2xl gap-3 rounded-lg border border-slate-200 bg-white p-4">
            <input type="hidden" name="tab" value={tab}/>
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
              {allocationsEnabled()&&<Link className="underline" href={`/invoices/${selected.id}/allocations`}>Delivery line allocations</Link>}
              {receivingIssuesEnabled()&&<Link className="underline" href={`/invoices/${selected.id}/receiving-issues`}>Review confirmed receiving issues</Link>}
              {orderEvidenceEnabled()&&<Link className="underline" href={`/invoices/${selected.id}/order-check?delivery=${id}`}>Compare with confirmed order</Link>}
            </div>
            {!verified&&<p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-950">Reported values only. Quantity and price conclusions are withheld until you verify the basis.</p>}
            {tab==="discrepancies"&&verified&&comparison.summary.lines>0&&<section aria-label="Reported financial issue summary" className="rounded-lg border p-3 space-y-2">
              <h3 className="font-semibold">Reported financial issue summary · full selected invoice</h3>
              <p className="text-sm">Invoice net minus reported scan net, comparable keyed lines only; not a claim, credit or posted balance.</p>
              <dl className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <div><dt>Reported exception lines</dt><dd>{comparison.summary.issue_lines}</dd></div>
                <div><dt>Positive difference lines</dt><dd>{comparison.summary.positive_lines}</dd></div>
                <div><dt>Negative difference lines</dt><dd>{comparison.summary.negative_lines}</dd></div>
                <div><dt>Amount not comparable</dt><dd>{comparison.summary.unknown_lines}</dd></div>
                {comparison.summary.lines>comparison.summary.unknown_lines&&<>
                  <div><dt>Positive difference GBP</dt><dd>{comparison.summary.positive}</dd></div>
                  <div><dt>Negative difference GBP</dt><dd>{comparison.summary.negative}</dd></div>
                  <div><dt>Net of comparable lines GBP</dt><dd>{comparison.summary.net}</dd></div>
                </>}
              </dl>
            </section>}
            {tab==="discrepancies"&&openFollowups>0&&<p role="status" className="rounded bg-amber-50 p-3 text-sm">
              {openFollowups===1?"1 formerly absent scan line now appears at billed quantity":`${openFollowups>=501?"At least 501":openFollowups} formerly absent scan lines now appear at billed quantity`} · Physical receipt needs confirmation.
              {" "}<Link className="underline" href={`?tab=evidence&invoice=${selected.id}`}>Review shop evidence</Link>
            </p>}
            {comparison.unkeyed>0&&<p className="text-sm">{comparison.unkeyed} exactly referenced receipt lines have no ItemCode and are excluded from keyed comparisons.</p>}
            {selected.can_export&&<nav aria-label="Comparison reports" className="flex flex-wrap gap-4 text-sm underline">
              {(["xlsx","pdf"] as const).map(format=><a key={format} href={`/api/invoices/${selected.id}/report?format=${format}${tab==="discrepancies"?"":"&scope="+tab}&delivery=${id}${verified?"&basis=confirmed":""}`}>{tab==="discrepancies"?"Download full comparison":"Download all matching rows"} {format.toUpperCase()}</a>)}
            </nav>}
            <WorkbookGrid key={selected.id+":"+tab} title={tab==="missing"?"Reported missing products":tab==="prices"?"Reported price changes":"Line comparison"} scopeLabel="Selected invoice · current page only" canExport={selected.can_export}
              columns={[{key:"item",label:"ItemCode"},{key:"inQty",label:"Billed quantity",kind:"number"},{key:"rcQty",label:"Reported receipt",kind:"number"},
                {key:"inCost",label:"Invoice net unit cost",kind:"number"},{key:"rcCost",label:"Reported receipt cost"},
                {key:"qtyCheck",label:"Quantity check"},{key:"price",label:"Price check"},...(verified?[{key:"delta",label:"Reported net difference GBP"}]:[])]}
              rows={comparisonRows.map(r=>({id:r.code,cells:{item:cell(r.code),inQty:cell(r.invoice_qty),rcQty:cell(r.delivery_qty),inCost:cell(r.invoice_cost),
                rcCost:cell(r.delivery_min_cost===r.delivery_max_cost?r.delivery_min_cost:[r.delivery_min_cost,r.delivery_max_cost].filter(Boolean).join("–")),
                qtyCheck:cell(verified?r.quantity_status:"Basis not checked"),
                price:cell(!verified||r.reported_price_difference===null?"Not compared":r.reported_price_difference?"Reported price differs":"Reported price agrees"),...(verified?{delta:cell(r.reported_net_difference??"Not comparable")}:{})}}))}/>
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
    {evidenceTab&&<section className="space-y-3">
      <p className="text-sm">These records belong to the selected invoice, not necessarily only this delivery. No external action is performed here.</p>
      {!invoiceAccess||!exact.length?<p>No accessible exact registered invoice for this workbook.</p>:<form method="get" className="flex flex-wrap gap-3 rounded border p-3">
        <input type="hidden" name="tab" value={tab}/>
        <label>Registered invoice <select name="invoice" required defaultValue={selected?.id??""} className="rounded border p-2"><option value="">Choose invoice</option>
          {exact.slice(0,50).map(i=><option key={i.id} value={i.id}>{i.reference} · {i.supplier}</option>)}</select></label>
        <button className="rounded bg-emerald-800 px-3 py-2 text-white">Show invoice records</button>
      </form>}
      {selected&&tab==="credits"&&credits&&<>
        <p>Invoice gross: {credits.total===null?"Not verified":"£"+credits.total} · Credit allocated: £{credits.credits} · Open invoice balance: {credits.open===null?"Unknown":"£"+credits.open}. Credit allocation to a claim is not inferred.</p>
        <Link className="underline" href={invoicePath+"/settlement"}>Review and allocate credit evidence</Link>
        <WorkbookGrid title="Credit notes allocated to invoice" scopeLabel="Latest 100 settlement evidence records; credit notes only" canExport={selected.can_export}
          columns={[{key:"ref",label:"Credit reference"},{key:"amount",label:"Allocated GBP",kind:"number"},{key:"at",label:"Recorded"}]}
          rows={credits.allocations.filter(a=>a.evidence_type==="credit_note").map(a=>({id:a.source_ref,cells:{ref:cell(a.source_ref),amount:cell(a.amount),at:cell(a.recorded)}}))}/>
      </>}
      {selected&&tab==="booking"&&<>
        {booking?<><p>Booking: {booking.events[0]?.outcome==="confirmed"?(booking.closed?"Review closed — verified booking":"Booked — review open"):booking.recovery?"Unknown — destination read-back required":booking.ready?"Preflight approved":"Not approved"} · Outstanding claims/issues: {booking.snapshot.pending_claims}</p>{booking.blockers.map(b=><p key={b}>{b}</p>)}
          <Link className="underline" href={invoicePath+"#booking-evidence"}>Open booking validation and manual evidence</Link>
          <WorkbookGrid title="Recorded booking evidence" scopeLabel="Invoice history; no external write" canExport={selected.can_export}
            columns={[{key:"version",label:"Version",kind:"number"},{key:"status",label:"Outcome"},{key:"ref",label:"External reference"},{key:"gross",label:"Gross GBP",kind:"number"},{key:"actor",label:"Reviewer"},{key:"at",label:"Recorded (UK)"},{key:"note",label:"Evidence note"}]}
            rows={booking.events.map(e=>({id:String(e.version),cells:{version:cell(e.version),status:cell(e.outcome),ref:cell(e.external_ref),gross:cell(e.gross),actor:cell(e.actor),at:cell(e.at),note:cell(e.note)}}))}/>
        </>:<p>Manual booking evidence is unavailable or disabled.</p>}
      </>}
      {selected&&tab==="evidence"&&<>
        {receivingIssuesEnabled()?<>
          {followups.length>0&&<section className="space-y-2">
            <h3 className="font-semibold">Receipt follow-up after revised scan</h3>
            <p className="text-sm">A previously absent line is now reported at billed quantity. The original and latest imports remain linked. Counts are separate from scan data; no claim is created or cancelled.</p>
            <WorkbookGrid title="Physical receipt follow-up" scopeLabel="Latest exact single delivery group; first 500 invoice lines" canExport={selected.can_export}
              columns={[{key:"item",label:"ItemCode"},{key:"previous",label:"Earlier incomplete export"},{key:"current",label:"Latest export"},{key:"at",label:"Latest import (UK)"},{key:"billed",label:"Billed quantity"},{key:"reported",label:"Reported scan"},{key:"actual",label:"Confirmed count"},{key:"status",label:"Receipt review"}]}
              rows={followups.slice(0,500).map(f=>({id:String(f.row),cells:{item:cell(f.item_code),previous:cell(f.previous_name,"/deliveries/"+f.previous_id),current:cell(f.current_name,"/deliveries/"+f.current_id),at:cell(f.latest_at),billed:cell(f.billed),reported:cell(f.reported),actual:cell(f.confirmed_qty===null?"Not confirmed":f.confirmed_qty+" "+f.confirmed_basis),status:cell(f.status,invoicePath+"/receiving-issues")}}))}/>
            {followups.length>500&&<p>More follow-ups exist; this preview is limited to 500.</p>}
          </section>}
          <Link className="underline" href={invoicePath+"/receiving-issues"}>Review or attach shop evidence</Link>
          <WorkbookGrid title="Recorded shop issues and photos" scopeLabel="Invoice receiving issues; current page" canExport={selected.can_export}
            columns={[{key:"item",label:"Item code"},{key:"reason",label:"Reason"},{key:"quantity",label:"Affected quantity",kind:"number"},{key:"date",label:"Printed date"},{key:"notes",label:"Notes"},{key:"photos",label:"Evidence files"}]}
            rows={shopIssues.slice(0,50).map(e=>({id:e.id,cells:{item:cell(e.item_code),reason:cell(reasons[e.reason]),quantity:cell(e.affected_qty),date:cell(e.printed_date),notes:cell(e.notes),
              photos:{text:e.photos.map(p=>p.name).join(", "),parts:e.photos.map(p=>cell(p.name,selected.can_export?`/api/invoices/${selected.id}/receiving-issues?photo=${p.id}`:undefined))}}}))}/>
          {shopIssues.length>50&&<Link className="underline" href={"?tab=evidence&invoice="+selected.id+"&after="+(cursor(q.after)+50)}>More evidence</Link>}
        </>:<p>Receiving evidence is unavailable or disabled.</p>}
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

