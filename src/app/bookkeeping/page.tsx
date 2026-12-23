import { nebulaEnabled } from "@/lib/deliveries/nebula-jobs";
import Link from "next/link";
import {NebulaBookkeeping} from "@/components/deliveries/nebula-bookkeeping";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import {catalogueFollowupsEnabled} from "@/lib/deliveries/catalogue-followups";
import {claimFollowupsEnabled} from "@/lib/invoices/claim-followups";
import { scanEnabled } from "@/lib/invoices/delivery-scans";
import { bookkeepingQueueEnabled, bookkeepingQueue, bookkeepingStores, businessDay, londonBusinessDay, queuePageSize, queueState, lifecycleFilter, lifecycleOptions, type QueueFilter, type QueueState, type LifecycleFilter, type DeliveryLifecycle } from "@/lib/invoices/bookkeeping-queue";

import { addDaysIso } from "@/utils/order-sheet-form";
import { paymentBookImportsEnabled } from "@/lib/invoices/payment-book-import";

const states: [QueueState, string][] = [
  ["reference_missing", "Invoice reference missing"], ["not_registered", "No invoice registered"],
  ["partly_registered", "Some references need review"], ["registered", "Invoices registered"],
];
const descriptions: Record<QueueState, string> = {
  reference_missing:"Find the invoice or check the delivery references.",
  not_registered:"Check the invoice source or attach a draft.",
  partly_registered:"Check missing or unlinked invoice references.",
  registered:"Open the registered invoice to review it.",
};
const lifecycleLabels:Record<LifecycleFilter,string>={review:"Open + unknown / mixed · review",open:"Open · temporary checking",closed:"Closed · history",suspended:"Suspended · hold",deleted:"Deleted · audit",unknown:"Unknown / mixed · review",all:"All reported statuses"};
const rowLifecycle:Record<DeliveryLifecycle,string>={open:"Open · temporary",closed:"Closed · reported",suspended:"Suspended · hold",deleted:"Deleted · audit",unknown:"Unknown / mixed"};
export default async function BookkeepingPage({ searchParams }: {
  searchParams: Promise<{ day?: string; days?: string; store?: string; state?: string; page?: string; lifecycle?:string; mode?:string }>;
}) {
  const config = browserAuthConfig();
  if (!config || !bookkeepingQueueEnabled()) notFound();
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) redirect("/login");
  const account = await readSession(token);
  if (!account || account.must_change_password) redirect("/account");
  const query = await searchParams;
  const stores = await bookkeepingStores(digest);
  if (!stores.length) notFound();
  const selected = stores.find(x => String(x.id) === query.store);
  if (query.store && !selected) notFound();
  const parsedDay = businessDay(query.day);
  const day = parsedDay ?? londonBusinessDay();
  const days = query.days === "14" ? 14 : query.days === "7" ? 7 : query.days === "1" || query.day ? 1 : 7;
  const start = addDaysIso(day,1-days);
  const from = start.startsWith("0000") ? "0001-01-01" : start;
  if(nebulaEnabled()&&query.mode!=="advanced"&&!query.state&&!query.lifecycle)return <NebulaBookkeeping digest={digest} stores={stores} store={selected?.id??null} day={day} from={from} days={days}/>;
  const state = query.state === "all" ? null : queueState(query.state) ?? (query.day ? null : "attention");
  const page = typeof query.page === "string" && /^\d{1,3}$/.test(query.page) ? Number(query.page) : 0;
  const lifecycle=lifecycleFilter(query.lifecycle);
  const result = await bookkeepingQueue({digest, store:selected?.id ?? null, from, day, state, page,lifecycle});
  const rows = result.rows.slice(0, queuePageSize);
  const canOpenDrafts = scanEnabled();
  const gridRows = rows.map(row => {
    const invoiceParts = row.invoices.map(inv => inv.id
      ? { text:inv.reference, href:"/invoices/" + inv.id + "?delivery=" + row.import_id }
      : { text:inv.reference + " · not registered" });
    if (row.missing_ref_count > 0) invoiceParts.push({ text:row.missing_ref_count + " lines without a reference" });
    const held=row.lifecycle==="suspended"||row.lifecycle==="deleted";
    const nextAction = held?"Source held; audit only. Excluded from purchase/order history.":row.lifecycle==="closed"?"Reported closed. Review exact invoice and settlement in closeout.":row.state==="registered"&&row.comparison_due?"Open invoice comparison review.":descriptions[row.state];
    const exactInvoice=row.invoices.length===1?row.invoices[0].id:null;
    const receiptHref="/deliveries/"+row.import_id+"?"+new URLSearchParams({
      tab:"discrepancies",...(exactInvoice?{invoice:exactInvoice}:{}),
    });
    const draftAction = canOpenDrafts && !held && row.lifecycle!=="closed" && row.state !== "registered" ? {
      text:"Open invoice drafts", href:"/deliveries/" + row.import_id + "/invoice-scan/" + row.source_row,
    } : null;
    return {
      id:JSON.stringify([row.store_id,row.day,row.supplier_ref,row.delivery_ref]),
      cells:{
        store:{text:row.store},
        supplier:{text:row.supplier_ref},
        delivery:{text:row.delivery_ref,href:receiptHref},
        day:{text:row.day},
        source:{text:row.source_name,href:"/deliveries/" + row.import_id},
        observed:{text:String(row.observed_count)},
        invoices:{text:invoiceParts.map(part=>part.text).join(" · "),parts:invoiceParts},
        lifecycle:{text:rowLifecycle[row.lifecycle]},comparison:{text:row.comparison_due?row.comparison_due===1?"1 invoice comparison review due":row.comparison_due+" invoice comparison reviews due":"None due among registered references"},
        state:{text:states.find(([key])=>key===row.state)?.[1] ?? row.state},
        next:{text:draftAction ? nextAction + " " + draftAction.text : nextAction,
          parts:draftAction ? [{text:nextAction},draftAction] : undefined},
      },
    };
  });
  const counts = result.counts;
  const lifecycleCounts=result.lifecycle_counts;
  const total = states.reduce((sum,[k]) => sum + (counts[k] ?? 0), 0);
  const attention = total - (counts.registered ?? 0);
  const url = (nextState: QueueFilter | null, nextPage = 0,nextLifecycle:LifecycleFilter=lifecycle) => "/bookkeeping?" + new URLSearchParams({
    day, days:String(days), lifecycle:nextLifecycle,state:nextState??"all", ...(selected ? {store:String(selected.id)} : {}), ...(nextPage ? {page:String(nextPage)} : {}),
  });
  return <main className="mx-auto max-w-7xl space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-label="Invoice desk">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Invoice desk</p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Bookkeeping inbox</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">Start with delivery references that need attention. Registration is separate from source lifecycle, receipt review, booking and payment.</p>
        </div>
        {catalogueFollowupsEnabled()&&<Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/catalogue">Catalogue and HO queue</Link>}
        <Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/closeout">Invoice closeout</Link>
        {claimFollowupsEnabled()&&<Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/claims">Supplier claim follow-ups</Link>}
        {account.can_manage_users && nebulaEnabled() && <Link className="rounded-lg bg-emerald-800 px-3 py-2 text-sm font-medium text-white" href="/deliveries#nebula-download">Download deliveries</Link>}
        {paymentBookImportsEnabled() && <Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800" href="/bookkeeping/payment-book">Payment Book import</Link>}
      </div>
      <p className="mt-3 text-sm text-slate-600">Open is temporary invoice checking; closed history is separate. Unknown/mixed source status needs review. Suspended and deleted are held apart from the default queue.</p>
      <nav aria-label="Delivery lifecycle filters" className="mt-4 flex flex-wrap gap-2">
        {(["open","closed","suspended","deleted","unknown"] as const).map(key=><Link key={key} href={url(null,0,key)} aria-current={lifecycle===key?"page":undefined}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${lifecycle===key?"border-emerald-800 bg-emerald-800 text-white":"border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"}`}>{rowLifecycle[key]} ({lifecycleCounts[key]??0})</Link>)}
        <Link href={url(null,0,"review")} aria-current={lifecycle==="review"?"page":undefined}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${lifecycle==="review"?"border-emerald-800 bg-emerald-800 text-white":"border-slate-200 bg-slate-50 text-slate-700"}`}>Checking queue ({(lifecycleCounts.open??0)+(lifecycleCounts.unknown??0)})</Link>
      </nav>
      <nav aria-label="Invoice work queues" className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {key:"attention" as const,name:"Needs attention",count:attention,
            description:"Missing or not fully registered",tone:"border-amber-200 bg-amber-50"},
          {key:"comparison_due" as const,name:"Comparison review due",count:result.comparison_due_groups,
            description:"Delivery groups with an invoice needing current review",tone:"border-sky-200 bg-sky-50"},
          {key:"registered" as const,name:"Invoices registered",count:counts.registered??0,
            description:"Still check, book and settle separately",tone:"border-emerald-200 bg-emerald-50"},
          {key:null,name:"All imported deliveries",count:total,
            description:"Selected status, stores and dates only",tone:"border-slate-200 bg-slate-50"},
        ].map(card=><Link key={card.name} href={url(card.key)} aria-current={state===card.key?"page":undefined}
          className={`rounded-lg border p-3 text-slate-900 ${card.tone} ${state===card.key?"ring-2 ring-inset ring-emerald-700":"hover:border-slate-400"}`}>
          <span className="text-sm font-semibold">{card.name}</span>
          <span className="mt-1 block text-xl font-semibold tabular-nums">{card.count}</span>
          <span className="mt-1 block text-xs text-slate-600">{card.description}</span>
        </Link>)}
      </nav>
    </section>
    {query.day && !parsedDay && <p role="alert">That date was invalid; showing the current UK business day.</p>}
    <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4" action="/bookkeeping">
      <div><label htmlFor="queue-day" className="block text-sm">Ending on (UK)</label>
        <input id="queue-day" name="day" type="date" defaultValue={day} required className="rounded border p-2" /></div>
      <div><label htmlFor="queue-days" className="block text-sm">Look back</label>
        <select id="queue-days" name="days" defaultValue={days} className="rounded border p-2">
          <option value="1">Selected day</option><option value="7">7 days</option><option value="14">14 days</option>
        </select></div>
      <div><label htmlFor="queue-store" className="block text-sm">Store</label>
        <select id="queue-store" name="store" defaultValue={selected?.id ?? ""} className="rounded border p-2">
          <option value="">All permitted stores</option>{stores.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select></div>
      <div><label htmlFor="queue-lifecycle" className="block text-sm">Delivery lifecycle</label>
        <select id="queue-lifecycle" name="lifecycle" defaultValue={lifecycle} className="rounded border p-2">{lifecycleOptions.map(value=><option key={value} value={value}>{lifecycleLabels[value]}</option>)}</select></div>
      <input type="hidden" name="state" value={state??"all"} />
      <button className="rounded-lg bg-emerald-800 px-4 py-2 text-white">Show deliveries</button>
    </form>
    <nav aria-label="Filter by invoice state" className="flex flex-wrap gap-2">
      {states.slice(0,3).map(([key,label]) => <Link key={key} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm aria-[current=page]:border-emerald-800 aria-[current=page]:font-semibold"
        aria-current={state === key ? "page" : undefined} href={url(key)}>{label} ({counts[key] ?? 0})</Link>)}
    </nav>
    {!rows.length ? <p role="status">{total ? "No deliveries match this filter or page." : "No qualifying delivery imports in this period. Import coverage is unknown; this does not mean no deliveries arrived."}</p> :
      <WorkbookGrid title="Delivery invoice inbox" canExport={false}
        scopeLabel={`Server page ${page+1} · ${days===1?day:from+" to "+day} · ${selected?.name ?? "All permitted stores"} · ${lifecycleLabels[lifecycle]}`}
        columns={[
          {key:"store",label:"Store"}, {key:"delivery",label:"Delivery"}, {key:"day",label:"Business date",kind:"date"},
          {key:"lifecycle",label:"Source lifecycle"},{key:"state",label:"Registration state"}, {key:"comparison",label:"Comparison review"}, {key:"next",label:"Next action"}, {key:"invoices",label:"Invoice references"},
          {key:"supplier",label:"Supplier ID"}, {key:"source",label:"Import source"},
          {key:"observed",label:"Observed lines",kind:"number"},
        ]} rows={gridRows}/>}
    <nav aria-label="Queue pages" className="mt-4 flex gap-4">
      {page > 0 && <Link className="underline" href={url(state,page-1)}>Previous page</Link>}
      {result.rows.length > rows.length && page < 999 && <Link className="underline" href={url(state,page+1)}>Next page</Link>}
    </nav>
  </main>;
}

