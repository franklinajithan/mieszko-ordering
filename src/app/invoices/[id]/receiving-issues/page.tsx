import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {receivingIssueHeader,receivingIssueLines,receivingIssues,receivingIssuesEnabled,reasons} from "@/lib/invoices/receiving-issues";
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
  const endpoint="/api/invoices/"+id+"/receiving-issues";
  return <main className="mx-auto max-w-5xl px-4 py-8">
    <Link href={"/invoices/"+id} className="underline">Back to invoice</Link>
    <h1 className="mt-2 text-2xl font-semibold">Receiving issues and evidence</h1>
    <p className="mt-2">{invoice.store} · Supplier {invoice.supplier_ref} · Invoice {invoice.invoice_ref}</p>
    <p className="mt-2 text-sm">Record verified differences for office review. These entries are not claims, booking changes or proof of a supplier credit.</p>
    {invoice.can_write&&<ReceivingIssueForm endpoint={endpoint} lines={lines}/>}
    <h2 className="mt-5 text-lg font-semibold">Reported issues</h2>
    {!issues.length?<p>No reported issues on this page.</p>:<ul className="my-2 space-y-3">{issues.slice(0,50).map(issue=><li key={issue.id} className="rounded border p-3">
      <strong>{issue.item_code} · {reasons[issue.reason]} · {issue.affected_qty}</strong>
      <p>{issue.notes}</p>
      {issue.reason==="short_dated"&&<p>Printed date {issue.printed_date??"unverified"} · Lot {issue.lot??"unverified"}</p>}
      <ul>{issue.photos.map(photo=><li key={photo.id}>{invoice.can_export?
        <a className="underline" href={endpoint+"?photo="+photo.id}>{photo.name}</a>:photo.name}</li>)}</ul>
    </li>)}</ul>}
    <nav aria-label="Reported issue pages" className="flex gap-4">
      {page>0&&<Link href={"?page="+(page-1)}>Previous page</Link>}
      {issues.length>50&&page<999&&<Link href={"?page="+(page+1)}>Next page</Link>}
    </nav>
  </main>;
}
