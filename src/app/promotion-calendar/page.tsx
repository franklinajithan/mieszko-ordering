'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AppShell } from '@/components/layout/app-shell';

type View = 'month' | 'week' | 'list';
type Entry = {
  id: string;
  item_code: string;
  batch_id: string;
  status: string;
  payload: { name: string; brand: string; price: string; start: string; end: string | null; open: boolean };
};

const button = 'rounded-md border bg-white px-3 py-2 text-sm disabled:opacity-40';
const ukDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(new Date());
const iso = (date: Date) => date.toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function shift(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + count);
  return iso(date);
}

function period(day: string, view: View) {
  if (view === 'week') {
    const offset = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;
    const start = shift(day, -offset);
    return { start, end: shift(start, 6) };
  }
  const date = new Date(day.slice(0, 7) + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { start: day.slice(0, 7) + '-01', end: iso(date) };
}

export default function PromotionCalendarPage() {
  const [today] = useState(ukDay);
  const [day, setDay] = useState(today);
  const [view, setView] = useState<View>('month');
  const [brand, setBrand] = useState('');
  const [status, setStatus] = useState('');
  const [scope, setScope] = useState('period');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ rows: Entry[]; hasNext: boolean }>({ rows: [], hasNext: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { start, end } = period(day, view);
  const week = period(today, 'week');
  const query = new URLSearchParams({ brand, status, page: String(page), sort: 'start' });
  if (scope === 'period') {
    query.set('periodStart', start);
    query.set('periodEnd', end);
  } else if (scope === 'open') {
    query.set('open', 'true');
  } else {
    query.set('expiresStart', today);
    query.set('expiresEnd', scope === 'today' ? today : week.end);
  }
  const url = '/api/promotion-register?' + query;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch(url, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load offers');
        setResult(data);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load offers');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [url]);

  function navigate(direction: number) {
    if (view === 'week') setDay(shift(start, direction * 7));
    else {
      const date = new Date(start + 'T00:00:00Z');
      date.setUTCMonth(date.getUTCMonth() + direction);
      setDay(iso(date));
    }
    setPage(1);
  }

  const cells: string[] = [];
  for (let date = start; date <= end; date = shift(date, 1)) cells.push(date);
  const blanks = (new Date(start + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const summary = shortDate.format(new Date(start)) + ' – ' + shortDate.format(new Date(end)) + ' ' + end.slice(0, 4);
  const list = view === 'list' || scope !== 'period';

  return <AppShell title="Promotion Calendar" description="Planned dates from the internal Promotion Register.">
    <div className="space-y-4">
      <section className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
        <label className="grid gap-1 text-sm">View<select className={button} value={view} onChange={event => {
          setView(event.target.value as View); setScope('period'); setPage(1);
        }}><option value="month">Month</option><option value="week">Week</option><option value="list">List</option></select></label>
        <label className="grid gap-1 text-sm">Offers<select className={button} value={scope} onChange={event => { setScope(event.target.value); setPage(1); }}>
          <option value="period">Displayed period</option><option value="today">Expiring today</option>
          <option value="week">Expiring this week</option><option value="open">Open-ended</option>
        </select></label>
        <label className="grid gap-1 text-sm">Brand<input className={button} maxLength={120} value={brand} onChange={event => { setBrand(event.target.value); setPage(1); }} /></label>
        <label className="grid gap-1 text-sm">Status<select className={button} value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option><option>Active</option><option>Upcoming</option><option>Expired</option>
        </select></label>
      </section>
      {scope === 'period' && <div className="flex flex-wrap items-center gap-2">
        <button className={button} onClick={() => navigate(-1)}>Previous period</button>
        <button className={button} onClick={() => { setDay(today); setPage(1); }}>Today</button>
        <button className={button} onClick={() => navigate(1)}>Next period</button>
        <h2 className="font-semibold">{summary}</h2>
      </div>}
      <p role="status" className="text-sm">{error || (loading ? 'Loading offers…' : result.rows.length ? '' : 'No offers in this selection.')}</p>
      {!loading && !error && (list ? <div className="max-h-[560px] overflow-auto rounded-xl border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-slate-100"><tr>{['Product', 'Brand', 'Offer', 'Starts', 'Ends', 'Status'].map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
          <tbody>{result.rows.map(row => <tr key={row.id} className="border-b">
            <td className="p-2"><Link className="font-medium text-emerald-800 underline" href={'/promotion-posters?batch=' + encodeURIComponent(row.batch_id)}>{row.payload.name}</Link><div>{row.item_code}</div></td>
            <td className="p-2">{row.payload.brand}</td><td className="p-2">{row.payload.price}</td>
            <td className="p-2">{shortDate.format(new Date(row.payload.start))}</td>
            <td className="p-2">{row.payload.end ? shortDate.format(new Date(row.payload.end)) : 'Until further notice'}</td><td className="p-2">{row.status}</td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="overflow-auto rounded-xl border bg-white">
        <div className="grid min-w-[700px] grid-cols-7">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(label => <div key={label} className="bg-slate-100 p-2 text-sm font-medium">{label}</div>)}
          {Array.from({ length: blanks }, (_, index) => <div key={'blank-' + index} className="border bg-slate-50" />)}
          {cells.map(date => <div key={date} className={'min-h-24 border p-2 text-xs ' + (date === today ? 'bg-emerald-50' : '')}>
            <div className="mb-1 font-semibold">{shortDate.format(new Date(date))}</div>
            {result.rows.flatMap(row => {
              const label = [row.payload.start === date ? 'Starts' : '', row.payload.end === date ? 'Ends' : ''].filter(Boolean).join(' / ');
              if (!label && !(date === start && row.payload.start < date && (!row.payload.end || row.payload.end >= date))) return [];
              return [<Link key={row.id} title={row.payload.name} className="my-1 block truncate rounded bg-slate-100 px-1.5 py-1 text-emerald-900"
                href={'/promotion-posters?batch=' + encodeURIComponent(row.batch_id)}>{label || 'Continues'} · {row.payload.name}</Link>];
            })}
          </div>)}
        </div>
      </div>)}
      <div className="flex items-center gap-2">
        <button className={button} disabled={page === 1 || loading} onClick={() => setPage(value => value - 1)}>Previous offers</button>
        <span className="text-sm">Page {page}</span>
        <button className={button} disabled={!result.hasNext || loading} onClick={() => setPage(value => value + 1)}>Next offers</button>
      </div>
    </div>
  </AppShell>;
}
