import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {allocationsEnabled,allocationView} from "@/lib/invoices/allocation-register";

export default async function AllocationPage({params}:{params:Promise<{id:string}>}){
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!allocationsEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const session=await readSession(token);if(!session||session.must_change_password)redirect("/account");
 const view=await allocationView(digest,id);if(!view)notFound();
 const {header:h,latest,revisions,balances,receipts,draft,current,approved,limited}=view;
 const endpoint="/api/invoices/"+id+"/allocations";
 const hidden=<><input type="hidden" name="version" value={latest?.version??0}/><input type="hidden" name="review" value={h.review_version}/></>;
 return <main className="mx-auto max-w-6xl p-4">
  <Link className="underline" href={"/invoices/"+id}>Back to invoice</Link>
  <h1 className="my-3 text-2xl font-semibold">Delivery line allocations · {h.invoice_ref}</h1>
  <p className="mb-3">Supplier {h.supplier_ref} · Approved revision {approved||"none"} · Net values exclude VAT and charges. Unallocated invoice balance is not a confirmed physical shortage or a claim.</p>
  <WorkbookGrid canExport={h.can_export} title="Approved invoice allocation balances" scopeLabel="Stored invoice lines" columns={[
   {key:"row",label:"Invoice row",kind:"number"},{key:"item",label:"Item code"},{key:"quantity",label:"Invoiced quantity",kind:"number"},{key:"allocated",label:"Allocated quantity",kind:"number"},{key:"remaining",label:"Remaining quantity",kind:"number"},{key:"allocatedValue",label:"Allocated net GBP",kind:"number"},{key:"remainingValue",label:"Remaining net GBP",kind:"number"}]}
   rows={balances.map(l=>({id:String(l.row),cells:{row:{text:String(l.row)},item:{text:l.item},quantity:{text:l.quantity},allocated:{text:l.allocated},remaining:{text:l.remaining},allocatedValue:{text:l.allocatedValue},remainingValue:{text:l.remainingValue}}}))}/>
  <WorkbookGrid canExport={h.can_export} title="Current receipt candidates" scopeLabel="Same store, supplier and item; ±45 days" columns={[
   {key:"import",label:"Import ID"},{key:"row",label:"Receipt row",kind:"number"},{key:"delivery",label:"Delivery"},{key:"day",label:"Date"},{key:"item",label:"Item code"},{key:"quantity",label:"Reported quantity",kind:"number"},{key:"available",label:"Available to this invoice",kind:"number"},{key:"status",label:"Status"}]}
   rows={receipts.slice(0,1000).map(r=>({id:r.importId+":"+r.row,cells:{import:{text:r.importId},row:{text:String(r.row)},delivery:{text:r.delivery},day:{text:r.day},item:{text:r.item},quantity:{text:r.quantity},available:{text:r.available},status:{text:r.blocked?"Earlier snapshot allocated to another invoice":"Current snapshot"}}}))}/>
  {limited&&<p role="alert">More than 1,000 source rows matched. Allocation is disabled until the source scope can be narrowed.</p>}
  <section className="my-4 rounded border p-4">
   <h2 className="font-semibold">Approved line links</h2>
   {current.length?<ul>{current.map(e=><li key={e.invoiceRow+":"+e.importId+":"+e.receiptRow}>Invoice row {e.invoiceRow} → import {e.importId}, receipt row {e.receiptRow}: {e.quantity}</li>)}</ul>:<p>No approved line allocations.</p>}
  </section>
  {h.can_approve&&!limited&&<section className="my-4 rounded border p-4">
   <h2 className="font-semibold">Edit allocation draft</h2>
   <p className="my-2 text-sm">Enter one line per product allocation using four space-separated fields: invoice row, import ID, receipt row, quantity. Use the tables above. Keep all allocations you wish to retain; an empty draft removes all links after approval. Only identical, checked quantity units are supported; do not enter case conversions.</p>
   <form action={endpoint} method="post" encType="multipart/form-data" className="grid gap-3">
    {hidden}<input type="hidden" name="mode" value="draft"/>
    <label>Allocation rows<textarea className="block w-full rounded border p-2 font-mono" name="edges" rows={7} defaultValue={draft.map(e=>[e.invoiceRow,e.importId,e.receiptRow,e.quantity].join(" ")).join("\n")}/></label>
    <label>Reason for changes<input className="block w-full rounded border p-2" name="note" required maxLength={1000}/></label>
    <label><input type="checkbox" name="basis" value="yes" required/> I verified identical quantity units against both original documents.</label>
    <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Save allocation draft</button>
   </form>
   {latest?.status==="draft"&&<form action={endpoint} method="post" encType="multipart/form-data" className="mt-5 grid gap-3 border-t pt-4">
    {hidden}<input type="hidden" name="mode" value="approved"/>
    <p>Approve saved draft revision {latest.version}. This replaces the approved allocation and requires a fresh invoice review.</p>
    <label>Approval note<input className="block w-full rounded border p-2" name="note" required maxLength={1000}/></label>
    <label><input type="checkbox" name="basis" value="yes" required/> I checked the saved draft and verified identical quantity units.</label>
    <button className="w-fit rounded bg-emerald-800 px-4 py-2 text-white">Approve saved draft</button>
   </form>}
  </section>}
  <WorkbookGrid canExport={h.can_export} title="Allocation revision history" scopeLabel="Last 100 revisions" columns={[{key:"version",label:"Revision",kind:"number"},{key:"status",label:"Status"},{key:"actor",label:"Reviewer"},{key:"note",label:"Reason"},{key:"date",label:"Recorded"},{key:"links",label:"Line links (invoice → import:row = quantity)"}]}
   rows={revisions.map(r=>({id:String(r.version),cells:{version:{text:String(r.version)},status:{text:r.status},actor:{text:r.actor},note:{text:r.note},date:{text:r.recorded_at},links:{text:r.links}}}))}/>
 </main>;
}
