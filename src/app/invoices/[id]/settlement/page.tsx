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
import {settlementReview} from "@/lib/invoices/settlement";

export default async function SettlementPage({params}:{params:Promise<{id:string}>}){
  const config=browserAuthConfig(),id=userId((await params).id);
  if(!config||!id||!invoicesEnabled()) notFound();
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  if(!digest) redirect("/login");
  const session=await readSession(token);
  if(!session||session.must_change_password) redirect("/account");
  const review=await settlementReview(digest,id);
  if(!review) notFound();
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
  </main>;
}
