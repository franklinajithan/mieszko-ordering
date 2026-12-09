'use client';

import { useEffect, useState } from 'react';

type Shop = {
  name: string;
  failed: number;
};

type Props = {
  shops: Shop[];
  running: boolean;
};

export default function FailedPromotionChecks({
  shops,
  running
}: Props) {

  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<{
    queued: number;
    running: number;
    completed: number;
    failed: number;
  } | null>(null);

  const failedShops = shops.filter(
    shop => shop.failed > 0
  );

  const total = failedShops.reduce(
    (sum, shop) => sum + shop.failed, 0
  );

  const selectedTotal = failedShops
    .filter(shop => selected.includes(shop.name))
    .reduce((sum, shop) => sum + shop.failed, 0);

  const allSelected =
    failedShops.length > 0 &&
    failedShops.every(
      shop => selected.includes(shop.name)
    );

  const pending =
    Number(status?.queued || 0) +
    Number(status?.running || 0);

  useEffect(() => {

    let mounted = true;
    let loading = false;

    async function refresh() {

      if (loading) return;

      loading = true;

      try {
        const response = await fetch(
          '/api/active-promotions/retry',
          { cache: 'no-store' }
        );

        if (response.ok && mounted) {
          setStatus(await response.json());
        }
      } catch {
        // Retain last available retry status.
      } finally {
        loading = false;
      }
    }

    refresh();

    const timer = setInterval(refresh, 5000);

    return () => {
      mounted = false;
      clearInterval(timer);
    };

  }, []);

  return (
    <div className="mt-5 rounded-xl border border-red-200 bg-white p-5">

      <div className="flex items-start justify-between gap-3">

        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Failed Promotion Checks
          </h2>

          <p className="mt-1 text-xs text-slate-500">
            Based on your latest extraction results
          </p>
        </div>

        <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-bold text-red-700">
          {total.toLocaleString('en-GB')} failed
        </span>

      </div>

      {failedShops.length > 0 ? (
        <>

          <label className="mt-5 flex cursor-pointer items-center gap-3 border-b pb-3 text-sm font-semibold">

            <input
              type="checkbox"
              className="h-4 w-4 accent-red-600"
              checked={allSelected}
              onChange={event =>
                setSelected(
                  event.target.checked
                    ? failedShops.map(shop => shop.name)
                    : []
                )
              }
            />

            Select all stores

          </label>

          <div className="divide-y">

            {failedShops.map(shop => (

              <label
                key={shop.name}
                className="flex cursor-pointer items-center justify-between gap-3 py-3"
              >

                <span className="flex items-center gap-3 text-sm font-medium">

                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-red-600"
                    checked={selected.includes(shop.name)}
                    onChange={event =>
                      setSelected(previous =>
                        event.target.checked
                          ? [...previous, shop.name]
                          : previous.filter(
                              name => name !== shop.name
                            )
                      )
                    }
                  />

                  {shop.name}

                </span>

                <span className="text-sm font-semibold text-red-700">
                  {shop.failed.toLocaleString('en-GB')} failed
                </span>

              </label>

            ))}

          </div>

          <div className="mt-3 flex items-center justify-between border-t pt-4">

            <span className="text-sm font-medium">
              Selected failed checks
            </span>

            <span className="text-xl font-bold">
              {selectedTotal.toLocaleString('en-GB')}
            </span>

          </div>

          <button
            type="button"
            disabled
            className="mt-4 w-full rounded-lg bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
          >

            {`Retry Failed Checks (${selectedTotal})`}

          </button>

        </>
      ) : (
        <p className="mt-4 text-sm font-medium text-emerald-700">
          No failed promotion checks.
        </p>
      )}

      <p className="mt-3 text-xs text-slate-600">Queueing retries is disabled in MRMS.
        {running && " The office extraction is currently running."}
      </p>

      {status && (
        pending > 0 ||
        status.completed > 0 ||
        status.failed > 0
      ) && (

        <div className="mt-4 grid grid-cols-2 gap-2 border-t pt-4 sm:grid-cols-4">

          {[
            ['Queued', status.queued],
            ['Retrying', status.running],
            ['Verified', status.completed],
            ['Still failed', status.failed]
          ].map(([label, value]) => (

            <div
              key={label}
              className="rounded-lg bg-slate-50 p-3 text-center"
            >

              <div className="text-xs text-slate-500">
                {label}
              </div>

              <div className="mt-1 font-bold">
                {Number(value || 0).toLocaleString('en-GB')}
              </div>

            </div>

          ))}

        </div>

      )}

    </div>
  );
}
