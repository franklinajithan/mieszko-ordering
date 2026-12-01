'use client';

import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/app-shell';

type Details = { name: string; brand: string; weight: string; image?: string; price: string; unit: string; start: string; end: string | null; open: boolean };
type Entry = { id: string; created_date: string; created_at: string; item_code: string; barcode: string; batch_id: string; revision: number; status: string; payload: Details };
type Revision = { revision: number; batch_id: string; archived_at: string; barcode: string; payload: Details };
const fields = { q: '', start: '', end: '', brand: '', status: '', batch: '', sort: '' };
const input = 'rounded border border-slate-300 bg-white px-3 py-2';
const button = 'rounded border border-slate-300 bg-white px-3 py-2 disabled:opacity-40';
const date = (value: string | null) => value?.split('-').reverse().join('/') || '—';
const period = (p: Details) => date(p.start) + (p.open ? ' · Until further notice' : ' – ' + date(p.end));
const ukTimestamp = (value: string) => new Date(value).toLocaleString('en-GB', { timeZone: 'Europe/London' });

function datePreset(preset: string) {
  if (!preset) return { start: '', end: '' };
  const today = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(new Date()) + 'T00:00:00Z');
  const start = new Date(today);
  if (preset === 'yesterday') start.setUTCDate(start.getUTCDate() - 1);
  if (preset === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (preset === 'month') start.setUTCDate(1);
  return { start: start.toISOString().slice(0, 10), end: (preset === 'yesterday' ? start : today).toISOString().slice(0, 10) };
}

export default function PromotionRegisterPage() {
  const [filters, setFilters] = useState(fields);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Entry[]>([]);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, selectId] = useState('');
  const [details, setDetails] = useState<{ record: Entry; revisions: Revision[] }>();
  const [detailError, setDetailError] = useState('');
  const query = new URLSearchParams(filters).toString();

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch('/api/promotion-register?' + query + '&page=' + page, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setRows(data.rows);
        setHasNext(data.hasNext);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load promotions');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [page, query]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/promotion-register?id=' + selectedId, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setDetails(data);
      } catch (error) {
        if (!controller.signal.aborted) setDetailError(error instanceof Error ? error.message : 'Unable to load details');
      }
    })();
    return () => controller.abort();
  }, [selectedId]);

  function update(values: Partial<typeof fields>) {
    setPage(1);
    setFilters(previous => ({ ...previous, ...values }));
  }

  return <AppShell title="Promotion Register" description="Finalised promotions and their revisions">
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4 text-sm">
        <label>Search<input className={input+' block'} value={filters.q} onChange={e=>update({ q: e.target.value })} placeholder="ItemCode, barcode or name"/></label>
        <label>From<input className={input+' block'} type="date" value={filters.start} onChange={e=>update({ start: e.target.value })}/></label>
        <label>To<input className={input+' block'} type="date" value={filters.end} onChange={e=>update({ end: e.target.value })}/></label>
        <label>Period<select className={input+' block'} value="" onChange={e=>update(datePreset(e.target.value))}>
          <option value="" disabled>Select period</option><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This week</option><option value="month">This month</option><option value="all">All dates</option>
        </select></label>
        <label>Brand<input className={input+' block'} value={filters.brand} onChange={e=>update({ brand: e.target.value })}/></label>
        <label>Batch ID<input className={input+' block'} value={filters.batch} onChange={e=>update({ batch: e.target.value })}/></label>
        <label>Status<select className={input+' block'} value={filters.status} onChange={e=>update({ status: e.target.value })}><option value="">All</option><option>Active</option><option>Upcoming</option><option>Expired</option></select></label>
        <label>Sort<select className={input+' block'} value={filters.sort} onChange={e=>update({ sort: e.target.value })}><option value="">Newest</option><option value="oldest">Oldest</option><option value="item">ItemCode</option></select></label>
        <a className="rounded bg-emerald-700 px-3 py-2 text-white" href={'/api/promotion-register?'+query+'&format=xlsx'}>Download Excel</a>
      </div>
      <p role="status">{loading ? 'Loading promotions…' : error || (!rows.length ? 'No finalised promotions match these filters.' : '')}</p>
      {!error && rows.length > 0 && <div className="max-h-[60vh] overflow-auto rounded-xl border bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 bg-slate-100"><tr>{['Created', 'ItemCode', 'Barcode', 'Product', 'Brand', 'Offer', 'Period', 'Status', ''].map(heading=><th className="p-3" key={heading}>{heading}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr className="border-t" key={row.id}>
            {[date(row.created_date), row.item_code, row.barcode, row.payload.name, row.payload.brand, row.payload.price, period(row.payload), row.status].map((value,i)=><td className="px-3 py-2" key={i}>{value}</td>)}
            <td className="p-2"><button className={button} onClick={()=>{ setDetails(undefined); setDetailError(''); selectId(row.id); }}>Details</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
      <div className="flex items-center gap-3 text-sm"><button className={button} disabled={loading||page===1} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page}</span><button className={button} disabled={loading||!hasNext} onClick={()=>setPage(page+1)}>Next</button></div>
      {selectedId && <section className="space-y-3 rounded-xl border bg-white p-4" aria-label="Promotion details">
        <div className="flex justify-between"><h2 className="font-semibold">Promotion details</h2><button className={button} onClick={()=>selectId('')}>Close</button></div>
        {detailError || (!details ? 'Loading details…' : <>
          <p>{details.record.item_code} · {details.record.payload.name} · {details.record.payload.price}</p>
          <p>{period(details.record.payload)} · Revision {details.record.revision} · Created {ukTimestamp(details.record.created_at)}</p>
          <a className="text-emerald-800 underline" href={'/promotion-posters?batch='+details.record.batch_id}>Open promotion batch</a>
          <h3 className="font-semibold">Previous revisions</h3>
          {details.revisions.length ? <ul>{details.revisions.map(revision=><li key={revision.revision} className="border-t py-2 text-sm">Revision {revision.revision} · {revision.payload.price} · {period(revision.payload)} · Archived {ukTimestamp(revision.archived_at)}</li>)}</ul> : <p>No earlier revisions.</p>}
        </>)}
      </section>}
    </div>
  </AppShell>;
}
