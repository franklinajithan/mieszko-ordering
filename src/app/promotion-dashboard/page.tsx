'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppShell } from '@/components/layout/app-shell';

const figures = {
  created_today: 'Registered today',
  created_this_week: 'Registered this week',
  expiring_today: 'Expiring today',
  expiring_in_three_days: 'Expiring in the next three days',
  upcoming: 'Upcoming',
  open_ended: 'Active open-ended offers',
  open_drafts: 'Draft batches',
  rows_missing_images: 'Draft rows missing images',
};
type Dashboard = Record<keyof typeof figures, number> & {
  batches: { id: string; updated_at: string; count: number; draft: boolean }[];
};

export default function PromotionDashboardPage() {
  const [data, setData] = useState<Dashboard>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/promotion-dashboard', { signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        setData(result);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Unable to load promotions');
      }
    })();
    return () => controller.abort();
  }, []);
  return <AppShell title="Promotion Dashboard" description="Promotion register figures and recent poster batches">
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link className="rounded bg-emerald-700 px-3 py-2 text-white" href="/promotion-posters">Open Promotion Posters</Link>
        <Link className="rounded border bg-white px-3 py-2" href="/promotion-register">View register and download reports</Link>
      </div>
      {!data ? <p role="status">{error || 'Loading promotions…'}</p> : <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(figures) as (keyof typeof figures)[]).map(key=><div className="rounded-xl border bg-white p-4" key={key}>
            <p className="text-sm text-slate-600">{figures[key]}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{data[key].toLocaleString('en-GB')}</p>
          </div>)}
        </div>
        <section className="rounded-xl border bg-white p-4">
          <h2 className="mb-2 font-semibold">Recent batches</h2>
          {data.batches.length ? <ul className="divide-y">
            {data.batches.map(batch=><li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{batch.count} products · {batch.draft ? 'Draft' : 'Finalised'} · {new Date(batch.updated_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</span>
              <a className="text-emerald-800 underline" href={'/promotion-posters?batch='+encodeURIComponent(batch.id)}>Open batch</a>
            </li>)}
          </ul> : <p className="text-sm text-slate-600">No saved poster batches.</p>}
        </section>
      </>}
    </div>
  </AppShell>;
}
