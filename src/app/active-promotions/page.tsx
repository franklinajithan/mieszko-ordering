'use client';
import { ExtractionWorkspace } from './workspace';
import LivePromotionProgress from '@/components/promotions/live-progress';

import { AppShell } from '@/components/layout/app-shell';

import {useEffect,useState} from 'react';

type Deal = {
  store:string;
  item_code:string;
  deal_key:string;
  barcode:string;
  product_name:string;
  promotion_name:string;
  formatted_offer:string;
  raw_offer:string;
  activation_setting:string;
  start_date:string|null;
  end_date:string|null;
  until_further_notice:boolean;
  last_verified_at:string;
  last_updated_at:string;
};

type Run = {
  id:string;
  status:string;
  started_at:string;
  finished_at:string|null;
  error:string|null;
};

type Data = {
  rows:Deal[];
  total:number;
  shops:{store:string}[];
  runs:Run[];
};

function date(value:string|null) {
  return value
    ? new Date(value).toLocaleDateString('en-GB',{
        timeZone:'Europe/London'
      })
    : '-';
}

function timestamp(value:string|null) {
  return value
    ? new Date(value).toLocaleString('en-GB',{
        timeZone:'Europe/London'
      })
    : '-';
}

function OfficeActivePromotions({ viewControl }: { viewControl: React.ReactNode }) {

  const [data,D] = useState<Data>({
    rows:[],
    total:0,
    shops:[],
    runs:[]
  });

  const [shop,S] = useState('');
  const [search,Q] = useState('');
  const [page,P] = useState(1);
  const [refresh,R] = useState(0);
  const [error,E] = useState('');
  const [loading,L] = useState(true);

  useEffect(()=>{
    const controller = new AbortController();

    const timer = setTimeout(async()=>{
      try {
        L(true);

        const params = new URLSearchParams({
          shop,
          search,
          page:String(page)
        });

        const res = await fetch(
          '/api/active-promotions?'+params.toString(),
          {
            cache:'no-store',
            signal:controller.signal
          }
        );

        const result = await res.json();

        if(!res.ok) {
          throw Error(result.error || 'Request failed');
        }

        D(result);
        E('');

      } catch(e) {
        if(!controller.signal.aborted) {
          E(String(e));
        }
      } finally {
        if(!controller.signal.aborted) {
          L(false);
        }
      }
    },300);

    return ()=>{
      clearTimeout(timer);
      controller.abort();
    };

  },[shop,search,page,refresh]);

  useEffect(()=>{
    const timer = setInterval(()=>{
      R(v=>v+1);
    },30000);

    return ()=>clearInterval(timer);
  },[]);

  const lastRun = data.runs[0];

  return (
    <AppShell title="Active Promotions" description="Nebula promotion monitoring">
<div className="min-w-0 space-y-4">
{viewControl}
<LivePromotionProgress />

      <div className="space-y-5">

        <div className="rounded-xl bg-emerald-800 p-6 text-white">
          <h1 className="text-2xl font-bold">
            Active Promotions
          </h1>

          <p className="mt-2 text-emerald-100">
            Promotion monitoring by Shop and ItemCode
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">

          <div className="rounded-xl border bg-white p-5">
            <p className="text-sm text-slate-500">
              Active Promotion Deals
            </p>
            <p className="mt-2 text-3xl font-bold text-emerald-700">
              {data.total.toLocaleString()}
            </p>
          </div>

          <div className="rounded-xl border bg-white p-5">
            <p className="text-sm text-slate-500">
              Latest Sync Status
            </p>
            <p className="mt-2 text-xl font-bold">
              {lastRun?.status || 'Not started'}
            </p>
          </div>

          <div className="rounded-xl border bg-white p-5">
            <p className="text-sm text-slate-500">
              Last Sync Started
            </p>
            <p className="mt-2 font-semibold">
              {timestamp(lastRun?.started_at || null)}
            </p>
          </div>

        </div>

        {!lastRun && !error && !loading && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800">
            Database ready. Waiting for the first Nebula
            promotion synchronisation.
          </div>
        )}

        <div className="flex flex-wrap gap-3 rounded-xl border bg-white p-4">

          <select
            value={shop}
            onChange={e=>{
              S(e.target.value);
              P(1);
            }}
            className="rounded-lg border p-2"
          >
            <option value="">All Shops</option>

            {data.shops.map(s=>(
              <option key={s.store} value={s.store}>
                {s.store}
              </option>
            ))}
          </select>

          <input
            value={search}
            onChange={e=>{
              Q(e.target.value);
              P(1);
            }}
            placeholder="Search ItemCode, barcode or product"
            className="min-w-64 flex-1 rounded-lg border p-2"
          />

          <button
            onClick={()=>R(v=>v+1)}
            className="rounded-lg bg-emerald-700 px-5 py-2 text-white"
          >
            Refresh
          </button>

          <a
            href="/promotion-posters"
            className="rounded-lg border px-5 py-2"
          >
            Promotion Posters
          </a>

        </div>

        {error && (
          <div className="rounded-lg bg-red-50 p-4 text-red-700">
            {error}
          </div>
        )}

        {lastRun?.error && (
          <div className="rounded-lg bg-amber-50 p-4">
            {lastRun.error}
          </div>
        )}

        <div className="overflow-auto rounded-xl border bg-white">

          <table className="w-full text-left text-sm">

            <thead className="bg-slate-100">
              <tr>
                {[
                  'Shop',
                  'ItemCode',
                  'Barcode',
                  'Product',
                  'Promotion Name',
                  'Promotion Offer',
                  'Promotion Period',
                  'Last Updated',
                  'Last Verified'
                ].map(h=>(
                  <th
                    key={h}
                    className="whitespace-nowrap p-3"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>

              {data.rows.map(r=>(
                <tr
                  key={r.store+'-'+r.item_code+'-'+r.deal_key}
                  className="border-b hover:bg-slate-50"
                >

                  <td className="p-3">
                    {r.store}
                  </td>

                  <td className="p-3 font-semibold">
                    {r.item_code}
                  </td>

                  <td className="p-3">
                    {r.barcode}
                  </td>

                  <td className="p-3">
                    {r.product_name}
                  </td>

                  <td className="p-3">
                    {r.promotion_name}
                  </td>

                  <td className="whitespace-nowrap p-3 font-bold text-emerald-700">
                    {r.formatted_offer || r.raw_offer}
                  </td>

                  <td className="p-3">
                    {r.until_further_notice
                      ? 'Until Further Notice'
                      : date(r.start_date)+' - '+date(r.end_date)}
                  </td>

                  <td className="whitespace-nowrap p-3">
                    {timestamp(r.last_updated_at)}
                  </td>

                  <td className="whitespace-nowrap p-3">
                    {timestamp(r.last_verified_at)}
                  </td>

                </tr>
              ))}

            </tbody>
          </table>

          {!data.rows.length && (
            <div className="p-10 text-center text-slate-500">
              {loading
                ? 'Loading promotions...'
                : error
                  ? 'Promotion data unavailable'
                  : 'No active promotions available'}
            </div>
          )}

        </div>

        <div className="flex items-center justify-between">

          <button
            disabled={page===1}
            onClick={()=>P(v=>v-1)}
            className="rounded-lg border bg-white px-4 py-2 disabled:opacity-40"
          >
            Previous
          </button>

          <span>
            Page {page} of {Math.max(1,Math.ceil(data.total/100))}
          </span>

          <button
            disabled={page*100>=data.total}
            onClick={()=>P(v=>v+1)}
            className="rounded-lg border bg-white px-4 py-2 disabled:opacity-40"
          >
            Next
          </button>

        </div>

      </div>
    </div>
</AppShell>
  );
}

export default function ActivePromotionsPage() {
  const [observations, setObservations] = useState(false);
  const viewControl = <div className="flex flex-wrap gap-2" aria-label="Promotion data source">
    <button type="button" aria-pressed={!observations} onClick={() => setObservations(false)}
      className="rounded border px-3 py-2 text-sm aria-pressed:bg-slate-100">Office live data</button>
    <button type="button" aria-pressed={observations} onClick={() => setObservations(true)}
      className="rounded border px-3 py-2 text-sm aria-pressed:bg-slate-100">Promotion observations and Excel export</button>
  </div>;
  return observations ? <ExtractionWorkspace mode="active" viewControl={viewControl} /> : <OfficeActivePromotions viewControl={viewControl} />;
}
