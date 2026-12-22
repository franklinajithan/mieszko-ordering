import Link from "next/link";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import {catalogueFollowupsEnabled} from "@/lib/deliveries/catalogue-followups";
import {claimFollowupsEnabled} from "@/lib/invoices/claim-followups";
import { scanEnabled } from "@/lib/invoices/delivery-scans";
import { bookkeepingQueueEnabled, bookkeepingQueue, bookkeepingStores, businessDay, londonBusinessDay, queuePageSize, queueState, type QueueFilter, type QueueState } from "@/lib/invoices/bookkeeping-queue";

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
export default async function BookkeepingPage({ searchParams }: {
  searchParams: Promise<{ day?: string; days?: string; store?: string; state?: string; page?: string }>;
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
  const state = query.state === "all" ? null : queueState(query.state) ?? (query.day ? null : "attention");
  const page = typeof query.page === "string" && /^\d{1,3}$/.test(query.page) ? Number(query.page) : 0;
  const result = await bookkeepingQueue({digest, store:selected?.id ?? null, from, day, state, page});
  const rows = result.rows.slice(0, queuePageSize);
  const canOpenDrafts = scanEnabled();
  const gridRows = rows.map(row => {
    const invoiceParts = row.invoices.map(inv => inv.id
      ? { text:inv.reference, href:"/invoices/" + inv.id + "?delivery=" + row.import_id }
      : { text:inv.reference + " · not registered" });
    if (row.missing_ref_count > 0) invoiceParts.push({ text:row.missing_ref_count + " lines without a reference" });
    const nextAction = descriptions[row.state];
    const exactInvoice=row.invoices.length===1?row.invoices[0].id:null;
    const receiptHref="/deliveries/"+row.import_id+"?"+new URLSearchParams({
      tab:"discrepancies",...(exactInvoice?{invoice:exactInvoice}:{}),
    });
    const draftAction = canOpenDrafts && row.state !== "registered" ? {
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
        state:{text:states.find(([key])=>key===row.state)?.[1] ?? row.state},
        next:{text:draftAction ? nextAction + " " + draftAction.text : nextAction,
          parts:draftAction ? [{text:nextAction},draftAction] : undefined},
      },
    };
  });
  const counts = result.counts;
  const total = states.reduce((sum,[k]) => sum + (counts[k] ?? 0), 0);
  const attention = total - (counts.registered ?? 0);
  const url = (nextState: QueueFilter | null, nextPage = 0) => "/bookkeeping?" + new URLSearchParams({
    day, days:String(days), state:nextState??"all", ...(selected ? {store:String(selected.id)} : {}), ...(nextPage ? {page:String(nextPage)} : {}),
  });
  return <main className="mx-auto max-w-7xl space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-label="Invoice desk">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Invoice desk</p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Bookkeeping inbox</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">Start with delivery references that need attention. Registration is separate from receipt review, booking and payment.</p>
        </div>
        {catalogueFollowupsEnabled()&&<Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/catalogue">Catalogue and HO queue</Link>}
        <Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/closeout">Invoice closeout</Link>
        {claimFollowupsEnabled()&&<Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium" href="/bookkeeping/claims">Supplier claim follow-ups</Link>}
        {paymentBookImportsEnabled() && <Link className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800" href="/bookkeeping/payment-book">Payment Book import</Link>}
      </div>
      <nav aria-label="Invoice work queues" className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          {key:"attention" as const,name:"Needs attention",count:attention,
            description:"Missing or not fully registered",tone:"border-amber-200 bg-amber-50"},
          {key:"registered" as const,name:"Invoices registered",count:counts.registered??0,
            description:"Still check, book and settle separately",tone:"border-emerald-200 bg-emerald-50"},
          {key:null,name:"All imported deliveries",count:total,
            description:"Selected stores and dates only",tone:"border-slate-200 bg-slate-50"},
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
      <input type="hidden" name="state" value={state??"all"} />
      <button className="rounded-lg bg-emerald-800 px-4 py-2 text-white">Show deliveries</button>
    </form>
    <nav aria-label="Filter by invoice state" className="flex flex-wrap gap-2">
      {states.slice(0,3).map(([key,label]) => <Link key={key} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm aria-[current=page]:border-emerald-800 aria-[current=page]:font-semibold"
        aria-current={state === key ? "page" : undefined} href={url(key)}>{label} ({counts[key] ?? 0})</Link>)}
    </nav>
    {!rows.length ? <p role="status">{total ? "No deliveries match this filter or page." : "No qualifying delivery imports in this period. Import coverage is unknown; this does not mean no deliveries arrived."}</p> :
      <WorkbookGrid title="Delivery invoice inbox" canExport={false}
        scopeLabel={`Server page ${page+1} · ${days===1?day:from+" to "+day} · ${selected?.name ?? "All permitted stores"}`}
        columns={[
          {key:"store",label:"Store"}, {key:"delivery",label:"Delivery"}, {key:"day",label:"Business date",kind:"date"},
          {key:"state",label:"Registration state"}, {key:"next",label:"Next action"}, {key:"invoices",label:"Invoice references"},
          {key:"supplier",label:"Supplier ID"}, {key:"source",label:"Import source"},
          {key:"observed",label:"Observed lines",kind:"number"},
        ]} rows={gridRows}/>}
    <nav aria-label="Queue pages" className="mt-4 flex gap-4">
      {page > 0 && <Link className="underline" href={url(state,page-1)}>Previous page</Link>}
      {result.rows.length > rows.length && page < 999 && <Link className="underline" href={url(state,page+1)}>Next page</Link>}
    </nav>
  </main>;
}

