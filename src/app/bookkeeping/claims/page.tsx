import Link from "next/link";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {claimFollowupsEnabled,claimFollowupRows} from "@/lib/invoices/claim-followups";
import {ClaimFollowupGrid} from "@/components/invoices/claim-followup-grid";
export default async function ClaimQueue({searchParams}:{searchParams:Promise<{view?:string}>}){
 const config=browserAuthConfig();if(!config||!claimFollowupsEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const all=(await searchParams).view==="all";
 const rows=await claimFollowupRows(digest,null,!all);
 return <main className="mx-auto max-w-7xl space-y-4 p-4">
  <Link className="underline" href="/bookkeeping">Back to Invoice Desk</Link>
  <h1 className="text-2xl font-semibold">Supplier claim follow-ups</h1>
  <p>Only recorded sent claims from your permitted stores. Promised credits and replacements are not verified settlements. Dates use UK business time.</p>
  <nav className="flex flex-wrap gap-4"><Link className="underline" aria-current={!all?"page":undefined} href="?view=active">Needs attention</Link>
  <Link className="underline" aria-current={all?"page":undefined} href="?view=all">All sent claims</Link></nav>
  <ClaimFollowupGrid rows={rows}/>
 </main>;
}
