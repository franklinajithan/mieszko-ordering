import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {receivingIssueHeader,receivingIssueLines,receivingIssues,receivingIssuesEnabled,reasons} from "@/lib/invoices/receiving-issues";
import {claimFollowupsEnabled} from "@/lib/invoices/claim-followups";
import {receiptConfirmations} from "@/lib/invoices/receipt-confirmations";
import {ReceiptConfirmationForm} from "@/components/invoices/receipt-confirmation-form";
import {ClaimDispatchEvidenceForm,ClaimDraftForm} from "@/components/invoices/claim-draft-form";
import {ReceivingIssueForm} from "@/components/invoices/receiving-issue-form";

export default async function ReceivingIssuesPage({params,searchParams}:{
  params:Promise<{id:string}>;searchParams:Promise<{page?:string}>;
}) {
  const config=browserAuthConfig(), id=userId((await params).id);
  if(!config||!id||!receivingIssuesEnabled())notFound();
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  if(!digest)redirect("/login");
  const account=await readSession(token);
  if(!account||account.must_change_password)redirect("/account");
  const invoice=await receivingIssueHeader(digest,id);
  if(!invoice)notFound();
  const query=await searchParams;
  const page=typeof query.page==="string"&&/^\d{1,3}$/.test(query.page)?Number(query.page):0;
  const [lines,issues]=await Promise.all([invoice.can_write?receivingIssueLines(digest,id):[],receivingIssues(digest,id,page*50)]);
  const confirmations=await receiptConfirmations(digest,id);
  const endpoint="/api/invoices/"+id+"/receiving-issues";
  return <main className="mx-auto max-w-5xl px-4 py-8">
    <Link prefetch={false} href={"/invoices/"+id} className="underline">Back to invoice</Link>
    <h1 className="mt-2 text-2xl font-semibold">Receiving issues and evidence</h1>
    <p className="mt-2">{invoice.store} · Supplier {invoice.supplier_ref} · Invoice {invoice.invoice_ref}</p>
    <p className="mt-2 text-sm">Record verified differences for office review. These entries are not claims, booking changes or proof of a supplier credit.</p>
    {invoice.can_write&&<ReceiptConfirmationForm endpoint={endpoint} lines={lines}/>}
    <h2 className="mt-5 font-semibold">Office count and weight history</h2>
    {!confirmations.length&&<p>No confirmed counts yet. An unchecked scan is not a physical shortage.</p>}
    <ul className="space-y-2">{confirmations.slice(0,50).map(c=><li key={c.id} className="rounded border p-2">
      <strong>{c.item_code} · billed {c.billed} · received {c.actual} {c.basis}</strong>
      <p>{{agrees:"Quantity agrees",free_quantity:"Extra quantity, no extra charge",uncharged_weight:"Extra weight, no separate free line",within_tolerance:"Within 100 g tolerance, no claim",shortage_review:"Shortage review, no claim amount calculated"}[c.outcome]}</p>
      <p>Original net line value £{c.original_line_net}{c.same_invoice_value?" · proposed line value unchanged":""}</p>
      <p>{c.note} · {c.reviewer} · {new Date(c.confirmed_at).toLocaleString("en-GB",{timeZone:"Europe/London"})}</p>
    </li>)}</ul>
    {confirmations.length>50&&<p>Showing the latest 50 confirmations only.</p>}
    {invoice.can_write&&<ReceivingIssueForm endpoint={endpoint} lines={lines} context={{store:invoice.store,invoice:invoice.invoice_ref,supplier:invoice.supplier_ref}}/>}
    <h2 className="mt-5 text-lg font-semibold">Reported issues</h2>
    {claimFollowupsEnabled()&&<Link className="underline" href={"/invoices/"+id+"/claim-followups"}>Supplier responses and follow-ups</Link>}
    {invoice.can_export&&issues.some(i=>i.draft&&!i.draft.dispatch&&!i.draft.count_changed&&Number(i.draft.quantity)>0)&&<a className="underline" href={endpoint+"?download=claim"}>Download unsent supplier claim text</a>}

    {!issues.length?<p>No reported issues on this page.</p>:<ul className="my-2 space-y-3">{issues.slice(0,50).map(issue=><li key={issue.id} className="rounded border p-3">
      <strong>{issue.item_code} · {reasons[issue.reason]} · {issue.affected_qty}</strong>
      <p>{issue.notes}</p>
      {issue.reason==="short_dated"&&<p>Printed date {issue.printed_date??"unverified"} · Lot {issue.lot??"unverified"}</p>}
      <ul>{issue.photos.map(photo=><li key={photo.id}>{invoice.can_export?
        <a className="underline" href={endpoint+"?photo="+photo.id}>{photo.name}</a>:photo.name}</li>)}</ul>
      {issue.draft ? <section aria-label="Supplier claim draft" className="mt-2 rounded bg-amber-50 p-3">
        <p className="font-medium">{issue.draft.dispatch?"Supplier claim · external send recorded":Number(issue.draft.quantity)===0?"Resolved by confirmed count · no claim to send":"Supplier claim draft · not sent by MRMS"}</p>
        <p className="text-sm">Version {issue.draft.version}{issue.draft.adjusted?" · recalculated from confirmed physical count":""}</p>
        <p>Supplier product code {issue.draft.supplier_product_code} · {issue.draft.quantity} {issue.draft.basis} · Net £{issue.draft.net_value} · VAT £{issue.draft.vat_value} · Gross £{issue.draft.gross_value}</p>
        {issue.draft.count_changed&&<p role="alert">{issue.draft.source_changed?"The delivery was refreshed after this draft.":"The receipt count was revised after this draft."} Do not use it without office review.</p>}
        {issue.draft.barcode && <p>Barcode {issue.draft.barcode}</p>}
        {issue.last_dispatch&&<p className="text-sm">External send recorded for version {issue.last_dispatch.version}: sent {issue.last_dispatch.sent_date}, reference {issue.last_dispatch.source_reference}. Recorded by {issue.last_dispatch.reviewer}. MRMS did not send or verify that email.</p>}
        {issue.last_dispatch&&issue.last_dispatch.version!==issue.draft.version&&<p role="alert">An earlier version was recorded as sent. Check before sending any correction separately.</p>}
        {!issue.draft.dispatch&&<p className="text-sm">Check the amounts against the supplier invoice before sending separately.</p>}
        {!issue.draft.dispatch&&!issue.draft.count_changed&&Number(issue.draft.quantity)>0&&invoice.can_write&&invoice.can_approve&&
          <ClaimDispatchEvidenceForm key={issue.id+":"+issue.draft.version} endpoint={endpoint} issue={issue.id} version={issue.draft.version}/>}
      </section> : null}
      {invoice.can_write && !issue.draft?.adjusted&&<ClaimDraftForm key={issue.id+":"+(issue.draft?.version??0)} endpoint={endpoint} issue={issue.id} revision={Boolean(issue.draft)} />}
    </li>)}</ul>}
    <nav aria-label="Reported issue pages" className="flex gap-4">
      {page>0&&<Link href={"?page="+(page-1)}>Previous page</Link>}
      {issues.length>50&&page<999&&<Link href={"?page="+(page+1)}>Next page</Link>}
    </nav>
  </main>;
}
