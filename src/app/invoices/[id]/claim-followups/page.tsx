import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {claimFollowupsEnabled,claimFollowupRows} from "@/lib/invoices/claim-followups";
import {ClaimFollowupGrid} from "@/components/invoices/claim-followup-grid";
import {userId} from "@/lib/auth/admin-form";
import {receivingIssueHeader} from "@/lib/invoices/receiving-issues";
import {claimFollowupHistory} from "@/lib/invoices/claim-followups";
import {followupStatuses} from "@/lib/invoices/claim-followup-model";
import {WorkbookGrid} from "@/components/grid/workbook-grid";

export default async function ClaimFollowupsPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{result?:string}>}){
 const config=browserAuthConfig(),id=userId((await params).id);if(!config||!id||!claimFollowupsEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const invoice=await receivingIssueHeader(digest,id);if(!invoice)notFound();
 const [rows,history]=await Promise.all([claimFollowupRows(digest,id,false),claimFollowupHistory(digest,id)]);
 const result=(await searchParams).result;
 const messages:Record<string,string>={saved:"Supplier response and follow-up recorded.",unchanged:"That follow-up is already recorded.",
 conflict:"A different follow-up was saved. Check the latest revision.",stale:"Claim or physical count changed. Recheck the claim before recording a response.",date:"Follow-up date must not precede the sent claim.",invalid:"Check status, date and note."};
 const available=rows.filter(r=>r.current&&r.due_state!=="Credit attributed");
 return <main className="mx-auto max-w-7xl space-y-4 p-4">
  <nav className="flex flex-wrap gap-4"><Link className="underline" href="/bookkeeping/claims">Claim queue</Link>
   <Link className="underline" href={"/invoices/"+id+"/receiving-issues"}>Receiving issues</Link>
   <Link className="underline" href={"/invoices/"+id+"/settlement"}>Verify credit evidence</Link></nav>
  <h1 className="text-2xl font-semibold">Supplier follow-ups · {invoice.invoice_ref}</h1>
  <p>{invoice.store} · Supplier {invoice.supplier_ref}</p>
  <p>Record supplier replies and planned follow-ups. These records do not send messages, change stock, approve credits or close claims automatically.</p>
  {typeof result==="string"&&Object.hasOwn(messages,result)&&<p role="status">{messages[result]}</p>}
  <ClaimFollowupGrid rows={rows} canExport={invoice.can_export}/>
  {invoice.can_approve&&rows.length<=100&&available.length>0&&<section className="space-y-3 rounded border p-3">
   <h2 className="font-semibold">Record a supplier response</h2>
   <form method="post" encType="multipart/form-data" action={"/api/invoices/"+id+"/claim-followups"} className="grid max-w-2xl gap-3">
    <label>Sent claim<select className="block w-full rounded border p-2" name="claim" required defaultValue=""><option value="">Choose a claim</option>
     {available.map(r=><option key={r.issue} value={[r.issue,r.claim_version,r.revision].join(":")}>{r.item} · claim {r.issue} · {r.remaining} GBP remaining</option>)}</select></label>
    <label>Response<select name="status" className="block w-full rounded border p-2" required defaultValue="">
     <option value="">Choose status</option>{Object.entries(followupStatuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    <label>Next follow-up date (optional)<input name="due" type="date" className="block rounded border p-2"/></label>
    <label>Supplier response or message reference<textarea name="note" required maxLength={1000} className="block w-full rounded border p-2" rows={3}/></label>
    <label><input type="checkbox" name="verified" value="yes" required/> I checked the supplier response or external follow-up evidence.</label>
    <button className="w-fit rounded bg-emerald-800 px-3 py-2 text-white">Save follow-up</button>
   </form>
  </section>}
  <WorkbookGrid title="Supplier response history" canExport={invoice.can_export} scopeLabel="Latest 100 immutable events, including earlier sent versions"
   columns={[{key:"issue",label:"Claim"},{key:"version",label:"Sent version",kind:"number"},{key:"revision",label:"Event",kind:"number"},
    {key:"status",label:"Response"},{key:"due",label:"Next due",kind:"date"},{key:"note",label:"Note"},{key:"actor",label:"Reviewer"},{key:"at",label:"Recorded"}]}
   rows={history.slice(0,100).map(r=>({id:[r.issue,r.claim_version,r.revision].join(":"),cells:{issue:{text:r.issue},version:{text:String(r.claim_version)},revision:{text:String(r.revision)},status:{text:followupStatuses[r.status]},due:{text:r.due??""},note:{text:r.note},actor:{text:r.actor},at:{text:new Date(r.recorded).toLocaleString("en-GB",{timeZone:"Europe/London"})}}}))}/>
  {history.length>100&&<p>Older events remain stored.</p>}
 </main>;
}
