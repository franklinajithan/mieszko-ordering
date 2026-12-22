import Link from "next/link";
import {OfficePageHeader} from "@/components/layout/office-page-header";
import {cookies} from "next/headers";
import {notFound,redirect} from "next/navigation";
import {WorkbookGrid} from "@/components/grid/workbook-grid";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {bookkeepingQueueEnabled,bookkeepingStores,businessDay,londonBusinessDay} from "@/lib/invoices/bookkeeping-queue";
import {bookkeepingCloseout,closeoutFilters,closeoutPageSize,type CloseoutFilter} from "@/lib/invoices/bookkeeping-closeout";
import {addDaysIso} from "@/utils/order-sheet-form";
const filters:Record<CloseoutFilter,string>={all:"All invoices",review:"Review outstanding",booking:"Booking evidence outstanding",unknown:"Unknown booking",claims:"Claims / evidence outstanding",balance:"Known balance outstanding",gross_missing:"Gross not verified"};
export default async function Closeout({searchParams}:{searchParams:Promise<{from?:string;to?:string;store?:string;q?:string;filter?:string;page?:string}>}){
 const config=browserAuthConfig();if(!config||!bookkeepingQueueEnabled())notFound();
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
 if(!digest)redirect("/login");
 const account=await readSession(token);if(!account||account.must_change_password)redirect("/account");
 const q=await searchParams,stores=await bookkeepingStores(digest),store=stores.find(s=>String(s.id)===q.store);
 if(!stores.length||(q.store&&!store))notFound();
 const to=businessDay(q.to)??londonBusinessDay(),from=businessDay(q.from)??addDaysIso(to,-6);
 if(from>to||Date.parse(to)-Date.parse(from)>365*86400000)return <main><Link href="/bookkeeping/closeout">Reset date range</Link><p role="alert">Select a valid date range of no more than 366 days.</p></main>;
 const search=typeof q.q==="string"?q.q.trim().slice(0,100):"";
 const filter=closeoutFilters.find(f=>f===q.filter)??"all";
 const page=typeof q.page==="string"&&/^\d{1,3}$/.test(q.page)?Number(q.page):0;
 const result=await bookkeepingCloseout({digest,store:store?.id??null,from,to,search,filter,page});
 const t=result.totals;
 const href=(next:CloseoutFilter,p=0)=>"/bookkeeping/closeout?"+new URLSearchParams({from,to,store:store?String(store.id):"",q:search,filter:next,page:String(p)});
 const amount=(v:string|null)=>v===null?"Unknown":"£"+v;
 const cell=(v:string|null)=>({text:v??"Unknown"});
 const rows=result.rows.slice(0,closeoutPageSize).map(r=>({id:r.id,cells:{
 store:cell(r.store),supplier:cell(r.supplier),invoice:{text:r.reference,href:"/invoices/"+r.id},day:cell(r.day),
 review:cell(r.review),booking:{text:r.booking+(r.booking_ref?" · "+r.booking_ref:""),href:"/invoices/"+r.id+"#booking-evidence"},
 split:{text:r.allocation_version===null?"No approved split":"Revision "+r.allocation_version,href:r.allocation_version===null?undefined:"/invoices/"+r.id+"/allocations"},
 booked:cell(r.booked_gross),net:cell(r.line_net),gross:cell(r.gross),paid:cell(r.paid),credits:cell(r.credits),balance:{text:r.balance??"Unknown",href:"/invoices/"+r.id+"/settlement"},payment:cell(r.payment),issues:{text:String(r.issues),href:"/invoices/"+r.id+"/receiving-issues"},sent:cell(r.sent_open)
 }}));
 return <main className="mx-auto max-w-7xl space-y-4 p-4">
  <OfficePageHeader title="Invoice closeout" backLabel="Back to delivery inbox" description="Invoice-date period, one row per registered invoice, including those awaiting delivery evidence. Totals are not delivery-date totals. A recorded booking is not proof that its review is still current; open its booking panel to revalidate. Payment evidence and supplier credit remain separate."/>
  <form action="/bookkeeping/closeout" className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
   <label>From <input className="block rounded border p-2" type="date" name="from" defaultValue={from} required/></label>
   <label>To <input className="block rounded border p-2" type="date" name="to" defaultValue={to} required/></label>
   <label>Store <select className="block rounded border p-2" name="store" defaultValue={store?.id??""}><option value="">All permitted stores</option>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label>Supplier, invoice or item code <input name="q" defaultValue={search} maxLength={100} className="block rounded border p-2"/></label>
   <label>Queue <select name="filter" className="block rounded border p-2" defaultValue={filter}>{closeoutFilters.map(f=><option key={f} value={f}>{filters[f]}</option>)}</select></label>
   <button className="rounded bg-emerald-800 px-4 py-2 text-white">Apply</button>
  </form>
  <section aria-label="Period summary" className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
   {[
    ["Invoices",String(t.invoices),"all"],["Settlement-verified gross",amount(t.known_gross),"all"],["Recorded booked gross",amount(t.booked_gross),"all"],["Gross not verified",String(t.gross_missing),"gross_missing"],
    ["Bank payments",amount(t.paid),"all"],["Allocated credits",amount(t.credits),"all"],["Known open balance",amount(t.known_balance),"balance"],
    ["Review outstanding",String(t.review_pending),"review"],["Booking evidence outstanding",String(t.booking_pending),"booking"],
    ["Unknown booking",String(t.booking_unknown),"unknown"],["Outstanding receiving issues",String(t.issues),"claims"],["Current sent claim credit outstanding",amount(t.sent_open),"claims"],
   ].map(([label,value,f])=><Link key={label} href={href(f as CloseoutFilter)} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm hover:border-emerald-400"><span className="text-sm text-slate-600">{label}</span><strong className="block text-lg tabular-nums">{value}</strong></Link>)}
  </section>
  <p className="text-sm">Totals cover the selected dates, stores and search, before queue filtering. Settlement gross and balance totals exclude invoices without verified settlement gross; no estimate is substituted. Claims are not added to invoice balance or treated as paid.</p>
  <p>{result.filtered} invoices match this queue.</p>
  <WorkbookGrid title="Invoice closeout queue" canExport={false} scopeLabel={"Invoice dates "+from+" to "+to+" · page "+(page+1)} columns={[
   {key:"store",label:"Store"},{key:"supplier",label:"Supplier"},{key:"invoice",label:"Invoice"},{key:"day",label:"Invoice date",kind:"date"},
   {key:"review",label:"Receipt review"},{key:"split",label:"Allocation"},{key:"booking",label:"Booking evidence"},{key:"net",label:"Invoice line net GBP",kind:"number"},
   {key:"booked",label:"Recorded booked gross GBP",kind:"number"},{key:"gross",label:"Settlement-verified gross GBP",kind:"number"},{key:"paid",label:"Bank paid GBP",kind:"number"},{key:"credits",label:"Credits GBP",kind:"number"},{key:"balance",label:"Known open GBP",kind:"number"},
   {key:"payment",label:"Payment evidence"},{key:"issues",label:"Outstanding receiving issues",kind:"number"},{key:"sent",label:"Sent claim open GBP",kind:"number"}
  ]} rows={rows}/>
  <nav aria-label="Queue pages" className="flex gap-4">{page>0&&<Link className="underline" href={href(filter,page-1)}>Previous</Link>}{result.rows.length>rows.length&&page<999&&<Link className="underline" href={href(filter,page+1)}>Next</Link>}</nav>
 </main>;
}
