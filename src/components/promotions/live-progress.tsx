'use client';

import { useEffect, useState } from 'react';
import FailedPromotionChecks from './failed-checks';

const STORES = [
  'Hounslow',
  'Streatham',
  'Gravesend',
  'Watford',
  'East Ham',
  'Hayes',
  'Perivale'
];

const PRODUCTS_PER_STORE = 42767;
const MAX_WORKERS = 4;

const format = (n: number) =>
  Number(n || 0).toLocaleString('en-GB');

function duration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '-';
  }

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  return `${h}h ${m}m ${s}s`;
}

function dateTime(value: string | null | undefined) {
  return value
    ? new Date(value).toLocaleString('en-GB')
    : '-';
}

export default function LivePromotionProgress() {
  const [data, setData] = useState<{
    run: {
      id: string;
      status: string;
      started_at: string | null;
      finished_at: string | null;
    } | null;
    shops: Array<{
      store: string;
      checked: number;
      failed: number;
      deals: number;
      last_check: string | null;
      latest: {
        product_name: string | null;
        item_code: string;
        barcode: string | null;
      } | null;
    }>;
    refreshedAt?: string;
  } | null>(null);
  const [sampledAt, setSampledAt] = useState(0);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    let mounted = true;
    let busy = false;

    async function refresh() {
      if (busy) return;
      busy = true;

      try {
        const response = await fetch(
          '/api/active-promotions/progress',
          { cache: 'no-store' }
        );

        if (!response.ok) {
          throw new Error('Progress unavailable');
        }

        const result = await response.json();

        if (mounted) {
          setData(result);
          setError('');
        }
      } catch {
        if (mounted) {
          setError('Unable to refresh live progress');
        }
      } finally {
        if (mounted) setSampledAt(Date.now());
        busy = false;
      }
    }

    refresh();

    const timer = setInterval(refresh, 5000);

    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const run = data?.run;
  const running = run?.status === 'RUNNING';

  const total = PRODUCTS_PER_STORE * STORES.length;

  const shops = STORES.map(name => {
    const record = data?.shops?.find(
      shop => shop.store === name
    );

    const checked = Number(record?.checked || 0);
    const failed = Number(record?.failed || 0);
    const deals = Number(record?.deals || 0);

    const percent = Math.min(
      100,
      checked / PRODUCTS_PER_STORE * 100
    );

    const last = record?.last_check
      ? new Date(record.last_check).getTime()
      : 0;

    const recent = last > 0 &&
      sampledAt - last < 120000;

    let status = 'Waiting';

    if (checked >= PRODUCTS_PER_STORE) {
      status = 'Completed';
    } else if (running && recent) {
      status = 'Extracting';
    } else if (running && checked > 0) {
      status = 'No recent update';
    } else if (!running && checked > 0) {
      status = 'Stopped / Finished';
    } else if (!running) {
      status = 'Not started';
    }

    return {
      name,
      checked,
      failed,
      deals,
      percent,
      status,
      record
    };
  });

  const checked = shops.reduce(
    (n, s) => n + s.checked, 0
  );

  const failed = shops.reduce(
    (n, s) => n + s.failed, 0
  );

  const deals = shops.reduce(
    (n, s) => n + s.deals, 0
  );

  const active = shops.filter(
    s => s.status === 'Extracting'
  ).length;

  const percentage = Math.min(
    100,
    checked / total * 100
  );

  const elapsed = run?.started_at
    ? Math.max(0, (
        new Date(
          run.finished_at || sampledAt
        ).getTime() -
        new Date(run.started_at).getTime()
      ) / 1000)
    : 0;

  const rate = elapsed > 0
    ? checked / elapsed
    : 0;

  const eta = rate > 0
    ? Math.max(0, total - checked) / rate
    : 0;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">

      <div className="flex flex-wrap items-center justify-between gap-3">

        <div>
          <div className="flex items-center gap-2">
            {running && (
              <span className="h-3 w-3 animate-pulse rounded-full bg-emerald-500" />
            )}

            <h2 className="text-lg font-bold text-slate-900">
              Live Extraction Progress
            </h2>
          </div>

          <p className="mt-1 text-xs text-slate-500">
            Nebula promotion synchronisation
            - automatic refresh every 5 seconds
          </p>
        </div>

        <div className="flex items-center gap-3">

          <span className={`rounded-full px-3 py-1 text-xs font-bold ${
            running
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-slate-100 text-slate-700'
          }`}>
            {run?.status || 'NOT STARTED'}
          </span>

          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="rounded-lg border px-3 py-2 text-xs"
          >
            {expanded ? 'Hide details' : 'Show details'}
          </button>

        </div>
      </div>

      {error && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {error}. Displaying last available data.
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-8">

        {[
          ['Active workers', `${active} / ${MAX_WORKERS}`],
          ['Total planned', format(total)],
          ['Checked', format(checked)],
          ['Remaining', format(Math.max(0, total - checked))],
          ['Deals found', format(deals)],
          ['Failed', format(failed)],
          ['Elapsed', duration(elapsed)],
          ['Estimated remaining', rate > 0 && running ? duration(eta) : '-']
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-lg border bg-slate-50 p-3"
          >
            <div className="text-xs text-slate-500">
              {label}
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {value}
            </div>
          </div>
        ))}

      </div>

      <div className="mt-5">

        <div className="mb-2 flex justify-between text-sm">
          <span className="font-semibold">
            Overall progress
          </span>

          <span className="font-bold text-emerald-700">
            {percentage.toFixed(2)}%
          </span>
        </div>

        <div className="h-3 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-emerald-600 transition-all duration-700"
            style={{ width: `${percentage}%` }}
          />
        </div>

      </div>

      {expanded && (
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">

          {shops.map(shop => (
            <div
              key={shop.name}
              className={`rounded-xl border p-4 ${
                shop.status === 'Extracting'
                  ? 'border-emerald-300 bg-emerald-50/30'
                  : 'border-slate-200 bg-white'
              }`}
            >

              <div className="flex items-center justify-between gap-2">

                <div className="flex items-center gap-2">

                  {shop.status === 'Extracting' && (
                    <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  )}

                  <span className="font-bold">
                    {shop.name}
                  </span>

                </div>

                <span className={`text-xs font-semibold ${
                  shop.status === 'Extracting'
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}>
                  {shop.status}
                </span>

              </div>

              <div className="mt-4 flex justify-between text-xs">

                <span>
                  {format(shop.checked)} / {format(PRODUCTS_PER_STORE)}
                </span>

                <span className="font-bold">
                  {shop.percent.toFixed(2)}%
                </span>

              </div>

              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-700"
                  style={{ width: `${shop.percent}%` }}
                />
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-center">

                <div className="rounded-lg bg-slate-100 p-2">
                  <div className="text-xs text-slate-500">
                    Checked
                  </div>
                  <div className="font-bold">
                    {format(shop.checked)}
                  </div>
                </div>

                <div className="rounded-lg bg-emerald-50 p-2">
                  <div className="text-xs text-emerald-700">
                    Deals
                  </div>
                  <div className="font-bold text-emerald-800">
                    {format(shop.deals)}
                  </div>
                </div>

                <div className="rounded-lg bg-red-50 p-2">
                  <div className="text-xs text-red-600">
                    Failed
                  </div>
                  <div className="font-bold text-red-700">
                    {format(shop.failed)}
                  </div>
                </div>

              </div>

              <div className="mt-3 space-y-1 border-t pt-3 text-xs">

                <div className="text-slate-500">
                  Last checked product
                </div>

                <div className="min-h-8 font-semibold">
                  {shop.record?.latest?.product_name || '-'}
                </div>

                <div>
                  ItemCode: {shop.record?.latest?.item_code || '-'}
                </div>

                <div>
                  Barcode: {shop.record?.latest?.barcode || '-'}
                </div>

                <div className="text-slate-500">
                  Last update: {dateTime(shop.record?.last_check)}
                </div>

              </div>

            </div>
          ))}

        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-between gap-2 border-t pt-3 text-xs text-slate-500">

        <span>
          Run started: {dateTime(run?.started_at)}
        </span>

        <span>
          Dashboard refreshed: {dateTime(data?.refreshedAt)}
        </span>

      </div>


      <FailedPromotionChecks
        key={run?.id}
        shops={shops}
        running={running}
      />

    </section>
  );
}
