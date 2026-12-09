'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/app-shell';

const shops = ['Hounslow','Streatham','Gravesend','Watford','East Ham','Hayes','Perivale'];
const control = 'rounded border bg-white px-3 py-2 text-sm disabled:opacity-40';
const dateTime = (value?: string) => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Europe/London' }) : '—';
type Store = {
  shop: string; state: string; planned: number; checked: number; observed: number; failed: number;
  unverified: number; deals: number; barcode?: string; started_at?: string; item_code?: string; product_name?: string; heartbeat_at?: string; error?: string;
};
type Run = { id: string; stop_requested?: boolean; retry_of?: string; worker_limit: number; state: string; trigger_type: string; started_at: string; finished_at?: string; heartbeat_at: string; stores: Store[] };
type Deal = { offer: string; activation: string };
type Promotion = {
  id?: string; shop?: string; item_code: string; barcode?: string; product_name?: string; name?: string; offer?: string;
  activation?: string; observed_at?: string; run_id?: string; status?: string; stale?: boolean; error?: string;
  state?: string; checked_at?: string; attempts?: number; deals?: Deal[]; result?: string;
  expected?: Details;
};
type Details = { name: string; brand: string; start: string; end?: string; open: boolean; price: string };
type Mode = 'active' | 'verification' | 'runs';
const titles = { active: 'Active Promotions', verification: 'Promotion Verification', runs: 'Extraction History' };

function useReport<T>(query: string, interval = 0) {
  const [result, setResult] = useState<{ query: string; rows: T[]; hasNext?: boolean; error?: string; receivedAt: number; automationEnabled?: boolean }>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch('/api/promotion-extraction?' + query, { signal: controller.signal, cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setResult({ query, rows: data.rows, hasNext: data.hasNext, receivedAt: Date.now(), automationEnabled: data.automationEnabled });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ query, rows: [], error: error instanceof Error ? error.message : 'Request failed', receivedAt: Date.now() });
      } finally {
        if (interval && !controller.signal.aborted) timer = setTimeout(refresh, interval);
      }
    }
    if (query) void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query, interval]);
  return result?.query === query ? result : undefined;
}

function Progress({ history }: { history: boolean }) {
  const result = useReport<Run>(history ? 'view=runs' : 'view=runs&latest=1', history ? 15000 : 5000);
  const [selected, setSelected] = useState('');
  const [checkShop, setCheckShop] = useState('');
  const [page,setPage] = useState(1);
  const [selectedShops, setSelectedShops] = useState(shops);
  const [workers, setWorkers] = useState(4);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const runs = result?.rows ?? [];
  const run = runs.find(r => r.id === selected) ?? runs[0];
  const snapshotTime = result?.receivedAt ?? 0;
  const checkQuery = history && run ? new URLSearchParams({ view: 'checks', run: run.id, shop: checkShop }).toString() : '';
  const failures = useReport<Promotion>(checkQuery ? checkQuery + '&page=' + page : '');
  const stores: Store[] = shops.map(shop => run?.stores.find(store => store.shop === shop) ?? ({
    shop, state: run ? 'Not selected' : 'No run', planned: 0, checked: 0, observed: 0, failed: 0, unverified: 0, deals: 0,
  }));
  const total = stores.reduce((sum,s)=>sum+s.planned,0);
  const finished = stores.reduce((sum,s)=>sum+s.checked,0);
  const elapsedMs = run ? new Date(run.finished_at ?? run.heartbeat_at).getTime() - new Date(run.started_at).getTime() : 0;
  const projectedMs = elapsedMs > 0 && finished >= 20 && total > finished
    ? elapsedMs * total / finished : null;
  const failed = stores.reduce((sum, store) => sum + store.failed, 0);
  const unverified = stores.reduce((sum, store) => sum + store.unverified, 0);
  const deals = stores.reduce((sum, store) => sum + store.deals, 0);
  async function command(action: "start" | "resume" | "stop" | "retry") {
    setSubmitting(true);
    setMessage("");
    try {
      const response = await fetch("/api/promotion-extraction", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, run: run?.id, shops: selectedShops, workers }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Unable to change extraction.");
      setMessage(action === "stop" ? "Stop requested. Current checks can finish before the run pauses." : "Extraction started. Progress will update here.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to change extraction.");
    } finally {
      setSubmitting(false);
    }
  }
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <h2 className="font-semibold">{history ? 'Extraction runs' : 'Live extraction progress'}</h2>
    {result?.automationEnabled && <div className="space-y-3 rounded border p-3">
      <fieldset className="flex flex-wrap gap-3" disabled={submitting}>
        <legend className="mb-2 text-sm font-medium">Stores for new runs and retries</legend>
        {shops.map(shop => <label key={shop} className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={selectedShops.includes(shop)} onChange={event => setSelectedShops(
            event.target.checked ? [...selectedShops, shop] : selectedShops.filter(name => name !== shop))} />{shop}
        </label>)}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">Workers
          <select className={control} value={workers} onChange={event => setWorkers(Number(event.target.value))}>
            {shops.map((shop, index) => <option key={shop} value={index + 1}>{index + 1}</option>)}
          </select>
        </label>
        <button className={control} disabled={submitting || !selectedShops.length || run?.state === "running"} onClick={() => void command("start")}>Run now</button>
        <button className={control} disabled={submitting || run?.state !== "running" || run.stop_requested} onClick={() => void command("stop")}>Stop after current checks</button>
        <button className={control} disabled={submitting || run?.state !== "running"} onClick={() => void command("resume")}>Resume</button>
        <button className={control} disabled={submitting || !run || run.state === "running" || !selectedShops.length || !failed && !unverified}
          onClick={() => void command("retry")}>Retry failed and unverified checks</button>
      </div>
      {message && <p className="text-sm" role="status">{message}</p>}
    </div>}

    {history && runs.length>0 && <label className="flex items-center gap-2">Run<select className={control} value={run?.id} onChange={e=>{setSelected(e.target.value);setPage(1);}}>
      {runs.map(r=><option key={r.id} value={r.id}>#{r.id} · {r.trigger_type}{r.retry_of?' retry of #'+r.retry_of:''} · {r.state} · {dateTime(r.started_at)}</option>)}
    </select></label>}
    <p role="status" className="text-sm">{result?.error || (!result ? 'Loading extraction runs…' : !run ? 'No runs recorded by this worker.' :
      'Run #' + run.id + ' · ' + run.state + ' · ' + finished + '/' + total + ' processed · Last checkpoint ' + dateTime(run.heartbeat_at))}</p>
    {run && <>
      <progress aria-label="Overall extraction progress" className="w-full" max={total || 1} value={finished}/>
      <p className="text-sm">{total ? (100 * finished / total).toFixed(1) : '0'}% · {total - finished} remaining · {failed} failed · {unverified} unverified · {deals} deal observations</p>
      {run.state === 'running' && projectedMs !== null && <p className="text-sm">
        Estimated completion {dateTime(new Date(new Date(run.started_at).getTime() + projectedMs).toISOString())}, based on completed checks.
      </p>}
      {run.state === 'running' && Math.max(elapsedMs, projectedMs ?? 0) >= 86_400_000 &&
        <p className="text-sm text-amber-800">This run has reached or is projected to reach 24 hours. The scheduler prevents overlapping runs.</p>}
    </>}
    {run?.state==='running' && snapshotTime-new Date(run.heartbeat_at).getTime()>180_000 && <p className="text-sm text-amber-800">No recent checkpoint. The worker may be interrupted.</p>}
    {run?.state==='running' && <p className="text-sm">{stores.filter(s=>s.state==='running' && s.heartbeat_at && snapshotTime-new Date(s.heartbeat_at).getTime()<180_000).length}/{run.worker_limit} store workers with recent checkpoints</p>}
    {run && <p className="text-sm">Started {dateTime(run.started_at)}{run.finished_at && ' · Finished '+dateTime(run.finished_at)}</p>}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{stores.map(store=>{
      const minutes = store.started_at && store.heartbeat_at ? (new Date(store.heartbeat_at).getTime()-new Date(store.started_at).getTime())/60000 : 0;
      const rate = minutes>0 && store.checked>=3 ? store.checked/minutes : 0;
      return <div key={store.shop} className="space-y-1 rounded border p-3 text-sm">
      <div className="flex justify-between"><strong>{store.shop}</strong><span>{store.state}</span></div>
      <progress aria-label={store.shop+' progress'} className="w-full" max={store.planned || 1} value={store.checked}/>
      <p>{store.checked}/{store.planned} processed · {store.observed} observed</p>
      <p>{store.failed} failed · {store.unverified} unverified · {store.deals} deals</p>
      {store.item_code && <p>Last check {store.item_code} · {store.barcode} · {store.product_name}</p>}
      {store.heartbeat_at && <p>Checkpoint {dateTime(store.heartbeat_at)}</p>}
      {rate>0 && store.state==='running' && <p>Average {rate.toFixed(1)}/min · {Math.ceil((store.planned-store.checked)/rate)} min remaining at this rate</p>}
      {store.error && <p className="text-amber-800">{store.error}</p>}
    </div>;})}</div>
    {history && run && <div className="space-y-2">
      <h3 className="font-medium">Failed and unverified checks</h3>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">Check shop
          <select className={control} value={checkShop} onChange={event => { setCheckShop(event.target.value); setPage(1); }}>
            <option value="">All shops</option>
            {shops.map(shop => <option key={shop}>{shop}</option>)}
          </select>
        </label>
        <a className={control} href={'/api/promotion-extraction?' + checkQuery + '&format=xlsx'}>Export failed and unverified checks</a>
      </div>
      <p className="text-sm">{failures?.error || (!failures ? 'Loading checks…' : !failures.rows.length ? 'No failed or unverified checks on this page.' : '')}</p>
      <ul className="divide-y">{failures?.rows.map((r,i)=><li key={i} className="py-2 text-sm">{r.shop} · {r.item_code} · {r.barcode} · {r.state} · {r.error}</li>)}</ul>
      <Paging page={page} next={failures?.hasNext} change={setPage}/>
    </div>}
  </section>;
}

function Paging({page,next,change}: {page:number;next?:boolean;change:(page:number)=>void}) {
  return <div className="flex items-center gap-2">
    <button className={control} disabled={page===1} onClick={()=>change(page-1)}>Previous</button><span className="text-sm">Page {page}</span>
    <button className={control} disabled={!next} onClick={()=>change(page+1)}>Next</button>
  </div>;
}

export function ExtractionWorkspace({ mode, viewControl }: { mode: Mode; viewControl?: React.ReactNode }) {
  const [shop,setShop] = useState(mode==='verification' ? shops[0] : '');
  const [date,setDate] = useState('');
  const [from,setFrom] = useState('');
  const [productQuery,setProductQuery] = useState('');
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(1);
  const [observations,setObservations] = useState(false);
  const [status,setStatus] = useState('Active');
  const query = new URLSearchParams({view: observations ? 'observations' : mode,shop,date});
  if (mode === 'active') {
    query.set('status', status);
    if (search) query.set('q', search);
    if (observations && from) query.set('from', from);
  }
  const result = useReport<Promotion>(mode === 'runs' ? '' : query + '&page=' + page);
  return <AppShell title={titles[mode]}><div className="space-y-4">
    {viewControl}
    {(mode==='runs'||mode==='active') && <Progress history={mode==='runs'}/>}
    {mode!=='runs' && <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Shop<select className={control+' block'} value={shop} onChange={e=>{setShop(e.target.value);setPage(1);}}>
          {mode!=='verification' && <option value="">All shops</option>}{shops.map(s=><option key={s}>{s}</option>)}
        </select></label>
        {mode==='active' && observations && <label className="text-sm">From date
          <input className={control+' block'} type="date" max={date||undefined} value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/>
        </label>}
        <label className="text-sm">{mode==='verification'?'Register creation date':observations?'To date':'Report date'}
          <input className={control+' block'} type="date" min={observations ? from||undefined : undefined} value={date} onChange={e=>{setDate(e.target.value);setPage(1);}}/>
        </label>
        {mode==='verification' &&
          <a className={control} href={'/api/promotion-extraction?' + query + '&format=xlsx'}>Export verification results</a>}
        {mode==='active' && <>
          <form className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); setSearch(productQuery.trim()); setPage(1); }}>
            <label className="text-sm">ItemCode, barcode or product
              <input className={control+' block'} type="search" maxLength={100} value={productQuery} onChange={event=>setProductQuery(event.target.value)}/>
            </label>
            <button className={control}>Search</button>
          </form>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={observations} onChange={e=>{setObservations(e.target.checked);setStatus(e.target.checked?'all':'Active');setPage(1);}}/>Observation history</label>
          <label className="text-sm">Status<select className={control+' block'} value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
            <option value="all">All statuses</option><option>Active</option><option>Upcoming</option><option>Expired</option><option>Inactive</option><option>Review</option>
          </select></label>
          <a className="rounded bg-emerald-700 px-3 py-2 text-sm text-white" href={'/api/promotion-extraction?'+query+'&format=xlsx'}>Download Excel</a>
        </>}
      </div>
      {mode==='active' && <p className="text-sm text-slate-600">Active status is based on captured observations. Stale records need a new check. Empty responses do not remove offers.</p>}
      {mode==='verification' && <p className="text-sm text-slate-600">Compares register entries against the selected shop. This comparison does not assign promotions to shops.</p>}
      <p role="status" className="text-sm">{result?.error || (!result?'Loading…':!result.rows.length?'No results for these filters.':'')}</p>
      {result?.rows.length ? <div className="overflow-auto"><table className="w-full text-left text-sm">
        <thead className="bg-slate-100"><tr>{(mode==='active' ? ['Shop','ItemCode / Barcode','Product','Deal','Offer / Activation','Observed status','Checked']
          : ['ItemCode / Barcode','Expected','Observed','Checked','Result']).map(h=><th className="p-2" key={h}>{h}</th>)}</tr></thead>
        <tbody>{result.rows.map((row,index)=><tr key={row.id||index} className="border-t">
          {(mode==='active'
            ? [row.shop,row.item_code+' / '+row.barcode,row.product_name,row.name,[row.offer,row.activation].join(' · '),row.status+(row.stale?' · stale':''),dateTime(row.observed_at)]
            : [row.item_code+' / '+row.barcode,[row.expected?.name,row.expected?.price,row.expected?.start,row.expected?.open?'Open-ended':row.expected?.end].filter(Boolean).join(' · '),
              row.deals?.map(d=>d.offer+' · '+d.activation).join('; ') || '—',dateTime(row.checked_at),row.result]).map((v,i)=><td className="p-2" key={i}>{v}</td>)}
        </tr>)}</tbody>
      </table></div> : null}
      <Paging page={page} next={result?.hasNext} change={setPage}/>
    </section>}
  </div></AppShell>;
}
