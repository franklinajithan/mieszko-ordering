import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {catalogueFollowupsEnabled,catalogueFollowupView} from "@/lib/deliveries/catalogue-followups";
import {catalogueClassifications,proposalFields,proposalMargin,type ProposalField,type CatalogueAction} from "@/lib/deliveries/catalogue-followup-model";
const labels:Record<ProposalField,string>={barcode:"Barcode / EAN",description:"Proposed description",brand:"Brand",size:"Size",pack:"Pack / case size",unit:"Invoice unit (each/case/kg/g)",supplierCode:"Supplier product code",invoiceRef:"Verified invoice reference",invoiceQuantity:"Invoice quantity",invoiceLineNet:"Invoice line net GBP",caseCost:"Case cost GBP",unitCost:"Invoice unit net cost GBP",vat:"VAT rate %",department:"Department",retail:"Proposed net retail GBP (same invoice unit)",knownCode:"Existing verified ItemCode",photoRef:"Private photo evidence reference"};
const cell=(x:string|number|null|undefined,href?:string)=>({text:x===null||x===undefined?"Unknown":String(x),...(href?{href}:{})});
export default async function CatalogueFollowup({params}:{params:Promise<{id:string;row:string}>}){
 const config=browserAuthConfig(),p=await params,id=userId(p.id);
 if(!config||!id||!/^\d{1,8}$/.test(p.row)||!catalogueFollowupsEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const data=await catalogueFollowupView(digest,id,Number(p.row));if(!data)notFound();
 const {original:s,current,revisions,candidates,latest,stale}=data;
 const actionUrl="/api/delivery-imports/"+id+"/catalogue/"+p.row;
 const value=(key:ProposalField)=>current?.proposal[key]??(current?null:({barcode:s.barcode,description:s.description,supplierCode:s.supplier_code,knownCode:s.item,invoiceRef:s.invoice} as Partial<Record<ProposalField,string|null>>)[key])??"";
 const transitions:{action:CatalogueAction;label:string;reference?:boolean;code?:boolean}[]=
  current?.stage==="draft"?[{action:"approve",label:"Approve proposal after checking physical pack and HO catalogue"}]:
  current?.stage==="approved"?[{action:"ho_confirmed",label:"Record verified HO creation or correction",reference:true,code:true}]:
  current?.stage==="ho_confirmed"||current?.stage==="download_failed"?[{action:"downloaded",label:"Record confirmed shop download",reference:true},{action:"download_failed",label:"Record failed shop download",reference:true}]:
  current?.stage==="downloaded"?[{action:"verify_rescan",label:"Verify latest imported rescan"}]:[];
 if(current&&current.stage!=="draft")transitions.push({action:"reopen",label:"Reopen for correction"});
 return <main className="mx-auto max-w-7xl space-y-5 p-4">
  <Link className="underline" href={"/deliveries/"+id+"?tab=new-products"}>Back to delivery catalogue review</Link>
  <h1 className="text-2xl font-semibold">Catalogue and HO follow-up</h1>
  <p>{s.store} · Supplier {s.supplier} · Delivery {s.delivery} · {s.day} · Source row {p.row}</p>
  <p>Original: {s.description??"Unknown description"} · ItemCode {s.item??"Missing"} · Barcode {s.barcode??"Unknown"} · Supplier code {s.supplier_code??"Unknown"} · Reported quantity {s.quantity} · Reported unit cost {s.unit_cost??"Unknown"}</p>
  <p role="status" className="rounded border p-3">Current status: {current?.stage.replaceAll("_"," ")??"Not started"}{stale?" — newer receipt import exists; reopen and reverify":""}. Latest logical delivery import: {latest??"Unknown"}. This workflow records approval and observed results only; never changes the live catalogue, stock, booking or claim.</p>
  <section className="space-y-2">
   <h2 className="font-semibold">Historical candidate evidence</h2>
   <p>Same store, matching barcode or ItemCode across suppliers, or supplier-specific product code. Not an authoritative HO search. Confirm the physical variant before approving.</p>
   <WorkbookGrid title="Candidate observations" scopeLabel="At most 50 recent exact-code observations" canExport={s.can_export} columns={[
    {key:"item",label:"ItemCode"},{key:"barcode",label:"Barcode"},{key:"description",label:"Description"},{key:"supplierId",label:"Supplier ID"},{key:"supplier",label:"Supplier code"},{key:"cost",label:"Observed unit cost",kind:"number"},{key:"date",label:"Date",kind:"date"},{key:"delivery",label:"Delivery"}
   ]} rows={candidates.map(c=>({id:c.import_id+":"+c.source_row,cells:{item:cell(c.item),barcode:cell(c.barcode),description:cell(c.description),supplierId:cell(c.supplier),supplier:cell(c.supplier_code),cost:cell(c.cost),date:cell(c.day),delivery:cell(c.delivery,"/deliveries/"+c.import_id)}}))}/>
  </section>
  {(s.can_edit||s.can_approve)&&(!current||current.stage==="draft")&&<form action={actionUrl} method="post" encType="multipart/form-data" className="space-y-3 rounded border p-4">
   <h2 className="font-semibold">Editable HO entry proposal</h2>
   <p>Leave unknown fields blank. Approving requires a verified barcode, description, supplier code, invoice reference and financial/quantity basis. Imported receipt values are not automatically invoice values.</p>
   <input type="hidden" name="action" value="draft"/><input type="hidden" name="expected" value={current?.version??0}/>
   <label>Classification<select name="classification" defaultValue={current?.proposal.classification??"unresolved"} className="block w-full rounded border p-2">{catalogueClassifications.map(c=><option key={c} value={c}>{c.replaceAll("_"," ")}</option>)}</select></label>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{proposalFields.map(key=><label key={key}>{labels[key]}<input name={key} defaultValue={value(key)} maxLength={200} className="block w-full rounded border p-2"/></label>)}</div>
   <label>Decision / source notes<textarea required name="note" maxLength={1000} className="block w-full rounded border p-2"/></label>
   <button className="rounded bg-emerald-800 px-4 py-2 text-white">Save proposal revision</button>
  </form>}
  {current&&<section className="space-y-2">
   <h2 className="font-semibold">Saved HO entry sheet · v{current.version}</h2>
   <WorkbookGrid title="HO entry sheet" scopeLabel={s.store+" · "+s.supplier+" · "+s.delivery+" · "+p.row} canExport={s.can_export}
    columns={[{key:"classification",label:"Classification"},{key:"store",label:"Target store"},{key:"supplier",label:"Supplier ID"},{key:"delivery",label:"Delivery"},{key:"row",label:"Source row"},...proposalFields.map(key=>({key,label:labels[key]})),{key:"margin",label:"Proposed net margin %"},{"key":"assigned",label:"HO-assigned ItemCode"},{key:"status",label:"Workflow status"}]}
    rows={[{id:id+":"+p.row,cells:{classification:cell(current.proposal.classification),store:cell(s.store),supplier:cell(s.supplier),delivery:cell(s.delivery),row:cell(p.row),...Object.fromEntries(proposalFields.map(key=>[key,cell(current.proposal[key])])),margin:cell(proposalMargin(current.proposal)),assigned:cell(current.assigned_code),status:cell(current.stage)}}]}/>
   {s.can_approve&&transitions.map(t=><form key={t.action} action={actionUrl} method="post" encType="multipart/form-data" className="grid max-w-xl gap-2 rounded border p-3">
    <h3 className="font-medium">{t.label}</h3><input type="hidden" name="action" value={t.action}/><input type="hidden" name="expected" value={current.version}/>
    {t.code&&<label>Verified HO ItemCode<input required name="assignedCode" maxLength={100} defaultValue={current.proposal.knownCode??""} className="block w-full rounded border p-2"/></label>}
    {t.reference&&<label>External observation / ticket reference<input required name="reference" maxLength={200} className="block w-full rounded border p-2"/></label>}
    <label>Evidence and decision notes<textarea required name="note" maxLength={1000} className="block w-full rounded border p-2"/></label>
    <button className="w-fit rounded border px-3 py-2">{t.label}</button>
   </form>)}
  </section>}
  <section><h2 className="font-semibold">Decision history</h2>{revisions.slice(0,100).map(r=><div key={r.version} className="border-b py-2 text-sm">
   v{r.version} · {r.stage} · {r.actor} · {r.at} · {r.note} {r.evidence_ref&&" · "+r.evidence_ref}
   {r.assigned_code&&" · "+r.assigned_code}{r.rescan_import&&<> · <Link className="underline" href={"/deliveries/"+r.rescan_import}>Verified reimport row {r.rescan_row}</Link></>}
  </div>)}{revisions.length>100&&<p>Only the latest 100 displayed; prior revisions retained.</p>}</section>
 </main>;
}
