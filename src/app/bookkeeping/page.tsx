import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { scanEnabled } from "@/lib/invoices/delivery-scans";
import { bookkeepingQueueEnabled, bookkeepingQueue, bookkeepingStores, businessDay, londonBusinessDay, queuePageSize, queueState, type QueueState } from "@/lib/invoices/bookkeeping-queue";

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
  searchParams: Promise<{ day?: string; store?: string; state?: string; page?: string }>;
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
  const state = queueState(query.state);
  const page = typeof query.page === "string" && /^\d{1,3}$/.test(query.page) ? Number(query.page) : 0;
  const result = await bookkeepingQueue({digest, store:selected?.id ?? null, day, state, page});
  const rows = result.rows.slice(0, queuePageSize);
  const counts = result.counts;
  const total = states.reduce((sum,[k]) => sum + (counts[k] ?? 0), 0);
  const url = (nextState: QueueState | null, nextPage = 0) => "/bookkeeping?" + new URLSearchParams({
    day, ...(selected ? {store:String(selected.id)} : {}), ...(nextState ? {state:nextState} : {}), ...(nextPage ? {page:String(nextPage)} : {}),
  });
  return <main className="mx-auto max-w-7xl px-4 py-8">
    <h1 className="text-2xl font-semibold">Bookkeeping inbox</h1>
    {paymentBookImportsEnabled() && <Link className="mt-2 inline-block underline" href="/bookkeeping/payment-book">Payment Book import</Link>}
    <p className="mt-2 text-sm">See which imported deliveries have a registered invoice and what needs attention. Blank or unregistered references do not prove missing goods. Registered does not mean checked, booked or paid.</p>
    {query.day && !parsedDay && <p role="alert">That date was invalid; showing the current UK business day.</p>}
    <form className="my-5 flex flex-wrap items-end gap-3" action="/bookkeeping">
      <div><label htmlFor="queue-day" className="block text-sm">Business date</label>
        <input id="queue-day" name="day" type="date" defaultValue={day} required className="rounded border p-2" /></div>
      <div><label htmlFor="queue-store" className="block text-sm">Store</label>
        <select id="queue-store" name="store" defaultValue={selected?.id ?? ""} className="rounded border p-2">
          <option value="">All permitted stores</option>{stores.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select></div>
      {state && <input type="hidden" name="state" value={state} />}
      <button className="rounded bg-emerald-800 px-4 py-2 text-white">Show deliveries</button>
    </form>
    <nav aria-label="Filter by invoice state" className="mb-5 flex flex-wrap gap-2">
      <Link className="rounded border p-2" aria-current={!state ? "page" : undefined} href={url(null)}>All deliveries ({total})</Link>
      {states.map(([key,label]) => <Link key={key} className="rounded border p-2"
        aria-current={state === key ? "page" : undefined} href={url(key)}>{label} ({counts[key] ?? 0})</Link>)}
    </nav>
    {!rows.length ? <p role="status">{total ? "No deliveries match this filter or page." : "No qualifying delivery imports for this date. Import coverage is unknown; this does not mean no deliveries arrived."}</p> :
      <div className="overflow-x-auto"><table className="w-full text-left text-sm" aria-label="Delivery invoice inbox">
        <thead><tr>{["Store / supplier", "Delivery", "Import source", "Invoice references", "State and next action"].map(h =>
          <th scope="col" key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={JSON.stringify([row.store_id,row.supplier_ref,row.delivery_ref])} className="border-t align-top">
          <td className="p-2">{row.store}<br />Supplier {row.supplier_ref}</td>
          <th scope="row" className="p-2">{row.delivery_ref}<br /><span className="font-normal">{row.day}</span></th>
          <td className="p-2"><Link className="underline" href={"/deliveries/" + row.import_id}>{row.source_name}</Link><br />{row.observed_count} observed lines</td>
          <td className="p-2">{row.invoices.map(inv => <div key={inv.reference}>{inv.id ?
            <Link className="underline" href={"/invoices/" + inv.id + "?delivery=" + row.import_id}>{inv.reference}</Link> : inv.reference + " · not registered"}</div>)}
            {row.missing_ref_count > 0 && <div>{row.missing_ref_count} lines without a reference</div>}</td>
          <td className="p-2"><strong>{states.find(([key]) => key === row.state)?.[1]}</strong><br />{descriptions[row.state]}
            {row.state !== "registered" && scanEnabled() && <div><Link className="underline"
              href={"/deliveries/" + row.import_id + "/invoice-scan/" + row.source_row}>Open invoice drafts</Link></div>}</td>
        </tr>)}</tbody>
      </table></div>}
    <nav aria-label="Queue pages" className="mt-4 flex gap-4">
      {page > 0 && <Link className="underline" href={url(state,page-1)}>Previous page</Link>}
      {result.rows.length > rows.length && page < 999 && <Link className="underline" href={url(state,page+1)}>Next page</Link>}
    </nav>
  </main>;
}
