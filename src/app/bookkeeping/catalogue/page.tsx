import Link from "next/link";
import {OfficePageHeader} from "@/components/layout/office-page-header";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {bookkeepingStores} from "@/lib/invoices/bookkeeping-queue";
import {catalogueFollowupsEnabled,catalogueFollowupQueue} from "@/lib/deliveries/catalogue-followups";
export default async function CatalogueQueue({searchParams}:{searchParams:Promise<{view?:string;store?:string;after?:string}>}){
 const config=browserAuthConfig();if(!config||!catalogueFollowupsEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const q=await searchParams,stores=await bookkeepingStores(digest),store=stores.find(s=>String(s.id)===q.store);
 if(!stores.length||(q.store&&!store))notFound();
 const active=q.view!=="all",after=typeof q.after==="string"&&/^[1-9][0-9]{0,17}:[1-9][0-9]{0,7}$/.test(q.after)?q.after:null;
 const data=await catalogueFollowupQueue(digest,store?.id??null,active,after),rows=data.slice(0,50);
 const cell=(v:string|number|null)=>({text:v===null?"Unknown":String(v)});
 const link=(cursor?:string)=>"/bookkeeping/catalogue?"+new URLSearchParams({view:active?"active":"all",store:store?String(store.id):"",...(cursor?{after:cursor}:{})});
 return <main className="mx-auto max-w-7xl space-y-4 p-4"><OfficePageHeader title="Catalogue and HO work queue" backLabel="Back to Invoice Desk" description="Stored requests only. Start a new request from a delivery catalogue candidate. Failed downloads and revised rescan evidence remain active. No external changes are made from this queue."/>
  <form action="/bookkeeping/catalogue" className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
   <label>Store<select name="store" defaultValue={store?.id??""} className="block rounded border p-2"><option value="">All permitted stores</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label>View<select name="view" defaultValue={active?"active":"all"} className="block rounded border p-2"><option value="active">Outstanding</option><option value="all">All requests</option></select></label>
   <button className="rounded bg-emerald-800 px-4 py-2 text-white">Apply</button>
  </form>
  <WorkbookGrid title="HO and shop follow-ups" canExport={false} scopeLabel={(store?.name??"All permitted stores")+" · "+(active?"Outstanding":"All requests")}
   columns={[{key:"store",label:"Store"},{key:"supplier",label:"Supplier"},{key:"delivery",label:"Delivery"},{key:"day",label:"Date",kind:"date"},{key:"description",label:"Proposed description"},{key:"barcode",label:"Barcode"},{key:"assigned",label:"HO ItemCode"},{key:"classification",label:"Classification"},{key:"stage",label:"Status"},{key:"version",label:"Revision",kind:"number"},{key:"actor",label:"Latest reviewer"},{key:"at",label:"Last updated"}]}
   rows={rows.map(r=>({id:r.import_id+":"+r.source_row,cells:{store:cell(r.store),supplier:cell(r.supplier),delivery:{text:r.delivery+" / row "+r.source_row,href:"/deliveries/"+r.import_id+"/catalogue/"+r.source_row},day:cell(r.day),description:cell(r.description),barcode:cell(r.barcode),assigned:cell(r.assigned_code),classification:cell(r.classification),stage:cell(r.stale?"Revised rescan — reopen":r.stage.replaceAll("_"," ")),version:cell(r.version),actor:cell(r.actor),at:cell(r.at)}}))}/>
  <nav className="flex gap-4">{after&&<Link className="underline" href={link()}>First page</Link>}{data.length>50&&<Link className="underline" href={link(rows.at(-1)!.import_id+":"+rows.at(-1)!.source_row)}>Next page</Link>}</nav>
 </main>;
}
