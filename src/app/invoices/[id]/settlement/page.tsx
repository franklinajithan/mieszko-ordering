import Link from "next/link";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {SettlementForm} from "@/components/invoices/settlement-form";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {invoicesEnabled} from "@/lib/invoices/register";
import {claimCreditsEnabled,claimCreditView} from "@/lib/invoices/claim-credit-allocations";
import {settlementReview} from "@/lib/invoices/settlement";

export default async function SettlementPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{creditResult?:string}>}){
  const config=browserAuthConfig(),id=userId((await params).id);
  if(!config||!id||!invoicesEnabled()) notFound();
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  if(!digest) redirect("/login");
  const session=await readSession(token);
  if(!session||session.must_change_password) redirect("/account");
  const review=await settlementReview(digest,id);
  if(!review) notFound();
  const attribution=claimCreditsEnabled()?await claimCreditView(digest,id):null;
  const result=(await searchParams).creditResult;
  const messages:Record<string,string>={saved:"Credit attributed to the sent claim; invoice settlement is unchanged.",stale:"Claim or source changed. Recheck the latest sent claim and recorded credit.",duplicate:"This credit has already been attributed to this claim.",exceeds:"Amount exceeds the credit or claim remaining balance.",invalid:"Check the selected claim and evidence."};
  const limited=Boolean(attribution&&(attribution.credits.length>100||attribution.claims.length>100));
  const availableClaims=attribution?.claims.filter(c=>c.current&&Number(c.remaining)>0)??[];
  const availableCredits=attribution?.credits.filter(c=>Number(c.remaining)>0)??[];
  return <main className="mx-auto max-w-5xl px-4 py-8">
    <Link className="underline" href={"/invoices/"+id}>Back to invoice</Link>
    <h1 className="my-2 text-2xl font-semibold">Payment and credit review</h1>
    <p>Invoice {review.invoice_ref} · Supplier {review.supplier_ref}</p>
    <p className="my-3">Independent of delivery matching and booking. This records checked evidence in MRMS, not bank activity.</p>
    {review.total===null?<p>No verified settlement allocation. A Payment Book entry does not mean paid.</p>:
      <p>Invoice £{review.total} · Payment allocated £{review.paid} · Credits allocated £{review.credits} · Open balance £{review.open}</p>}
    {review.can_review&&<SettlementForm endpoint={`/api/invoices/${id}/settlement`} total={review.total}/>}
    <p className="mb-3 text-sm">Only use same-store, same-supplier evidence in this pilot. Cross-store payments, refunds, and allocation reversals need office review outside this screen.</p>
    <WorkbookGrid title="Latest evidence allocations" scopeLabel="Current invoice only"
      columns={[{key:"type",label:"Evidence type"},{key:"ref",label:"Reference"},{key:"amount",label:"Allocated GBP",kind:"number"},{key:"recorded",label:"Recorded (London)"}]}
      rows={review.allocations.map(a=>({id:a.evidence_type+":"+a.source_ref,cells:{type:{text:a.evidence_type==="bank_payment"?"Bank payment":"Supplier credit"},
        ref:{text:a.source_ref},amount:{text:a.amount},recorded:{text:new Date(a.recorded).toLocaleString("en-GB",{timeZone:"Europe/London"})}}}))}/>
    {attribution&&<section className="mt-6 space-y-4 rounded border p-4" aria-label="Claim credit attribution">
      <h2 className="text-lg font-semibold">Claim credit attribution</h2>
      <p className="text-sm">Assign an already allocated supplier credit to a recorded sent claim. This does not add another credit to the invoice or move money. A stale claim remains open for review.</p>
      {typeof result==="string"&&Object.hasOwn(messages,result)&&<p role="status">{messages[result]}</p>}
      {limited&&<p role="alert">More than 100 claims or credits. Review outside this pilot form; new attribution is unavailable here.</p>}
      <WorkbookGrid title="Sent claim balances" scopeLabel="Latest sent revisions · up to 100 claims" canExport={attribution.can_export}
        columns={[{key:"issue",label:"Claim"},{key:"item",label:"ItemCode"},{key:"reason",label:"Reason"},{key:"version",label:"Sent revision",kind:"number"},
          {key:"gross",label:"Sent gross GBP",kind:"number"},{key:"credited",label:"Attributed gross GBP",kind:"number"},{key:"remaining",label:"Remaining gross GBP",kind:"number"},{key:"status",label:"Status"}]}
        rows={attribution.claims.slice(0,100).map(c=>({id:c.id,cells:{issue:{text:c.id,href:"/invoices/"+id+"/receiving-issues"},item:{text:c.item_code},reason:{text:c.reason},version:{text:String(c.version)},
          gross:{text:c.gross},credited:{text:c.attributed},remaining:{text:c.remaining},status:{text:!c.current||Number(c.remaining)<0?"Needs review":Number(c.remaining)===0?"Credit attributed":"Outstanding credit"}}}))}/>
      <WorkbookGrid title="Recorded invoice credits" scopeLabel="Up to 100 already-allocated credit notes" canExport={attribution.can_export}
        columns={[{key:"ref",label:"Credit reference"},{key:"gross",label:"Invoice allocated GBP",kind:"number"},{key:"attributed",label:"Claim attributed GBP",kind:"number"},{key:"remaining",label:"Available for attribution GBP",kind:"number"}]}
        rows={attribution.credits.slice(0,100).map(c=>({id:c.id,cells:{ref:{text:c.source_ref},gross:{text:c.gross},attributed:{text:c.attributed},remaining:{text:c.remaining}}}))}/>
      {attribution.can_approve&&!limited&&availableClaims.length>0&&availableCredits.length>0&&
        <form method="post" action={"/api/invoices/"+id+"/claim-credits"} encType="multipart/form-data" className="grid gap-3 rounded border p-3">
          <label>Sent claim<select name="claim" required defaultValue="" className="block w-full rounded border p-2"><option value="">Choose claim</option>
            {availableClaims.map(c=><option key={c.id} value={c.id+":"+c.version}>{c.item_code} · claim {c.id} · £{c.remaining} outstanding</option>)}</select></label>
          <label>Recorded credit<select name="evidence" required defaultValue="" className="block w-full rounded border p-2"><option value="">Choose credit</option>
            {availableCredits.map(c=><option key={c.id} value={c.id}>{c.source_ref} · £{c.remaining} available</option>)}</select></label>
          <label>Gross GBP attributable to the claim<input name="gross" inputMode="decimal" required pattern="[0-9]{1,18}([.][0-9]{1,2})?" className="block w-full rounded border p-2"/></label>
          <label>Evidence note<input name="note" required maxLength={1000} className="block w-full rounded border p-2"/></label>
          <label><input type="checkbox" name="verified" value="yes" required/> I verified this credit note applies to this claim line and amount.</label>
          <button className="w-fit rounded bg-emerald-800 px-3 py-2 text-white">Record claim credit</button>
        </form>}
      <WorkbookGrid title="Claim credit attribution history" scopeLabel="Latest 100 records" canExport={attribution.can_export}
        columns={[{key:"issue",label:"Claim"},{key:"version",label:"Claim revision",kind:"number"},{key:"ref",label:"Credit reference"},
          {key:"amount",label:"Attributed GBP",kind:"number"},{key:"date",label:"Recorded"},{key:"actor",label:"Reviewer"},{key:"note",label:"Evidence note"}]}
        rows={attribution.history.map(h=>({id:h.issue+":"+h.source_ref,cells:{issue:{text:h.issue},version:{text:String(h.version)},ref:{text:h.source_ref},
          amount:{text:h.gross},date:{text:new Date(h.recorded).toLocaleString("en-GB",{timeZone:"Europe/London"})},actor:{text:h.actor},note:{text:h.note}}}))}/>
    </section>}
  </main>;
}
