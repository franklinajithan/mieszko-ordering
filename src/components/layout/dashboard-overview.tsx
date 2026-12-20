import Link from "next/link";
import { WorkbookGrid } from "@/components/grid/workbook-grid";
import { salesCalendar, salesDay, salesPeriod, weekChange } from "@/lib/dashboard/sales-calendar";
import { loadStoreSales } from "@/lib/dashboard/sales-data";
import { todayIso } from "@/utils/order-sheet-form";

const dateLabel=(day:string)=>new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(day+"T00:00:00Z"));
const rangeLabel=(p:{from:string;until:string})=>dateLabel(p.from)+" to "+dateLabel(p.until);
const cell=(text:string|null)=>({text:text??""});
const number=(key:string,label:string)=>({key,label,kind:"number" as const});
const storeColumn={key:"store",label:"Store"};
const dateColumn=(key:string,label:string)=>({key,label,kind:"date" as const});
const periodCell=(p:ReturnType<typeof salesPeriod>)=>p.total??(p.eligible?`${p.verified}/${p.eligible} verified`:"No closed days");

export async function DashboardOverview({params}:{params:{view?:string|string[];store?:string|string[]}}) {
  const today=todayIso();
  const period=salesCalendar(today);
  let stores:Awaited<ReturnType<typeof loadStoreSales>>;
  try { stores=await loadStoreSales(period.from,period.until); }
  catch {
    return <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">Sales totals are unavailable. No values have been estimated.</p>;
  }
  const view=params.view==="daily"?"daily":params.view==="weekly"?"weekly":"summary";
  const store=stores.find(s=>String(s.id)===params.store);
  const selected=store?[store]:stores;
  const next=(section:string)=>"/?"+new URLSearchParams({view:section,...(store?{store:String(store.id)}:{})});
  const ready=selected.filter(s=>salesDay(s.days.get(period.yesterday)).verified).length;
  return <div className="space-y-5">
    <section aria-label="Sales period overview" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Sales performance</p>
      <h2 className="mt-1 text-2xl font-semibold text-slate-900">Store sales at a glance</h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">Normal Sales quantities only. Today is excluded until the trading day closes. RTC and wastage are not included.</p>
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Yesterday",dateLabel(period.yesterday)],
          ["Yesterday verified",`${ready} / ${selected.length} stores`],
          ["Last 7 closed days",rangeLabel(period.rolling)],
          ["Last Mon–Sun",rangeLabel(period.weekly[0])],
        ].map(([label,value])=><div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 text-sm font-semibold text-slate-900 sm:text-base">{value}</dd>
        </div>)}
      </dl>
    </section>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <nav aria-label="Sales periods" className="flex flex-wrap gap-2">
        {([["summary","Store summary"],["daily","Daily sales"],["weekly","Weekly sales"]] as const).map(([key,label])=><Link key={key} href={next(key)}
          aria-current={view===key?"page":undefined} className={`rounded-lg border px-3 py-2 text-sm font-medium ${view===key?"border-emerald-800 bg-emerald-800 text-white":"border-slate-200 bg-white text-slate-800 hover:bg-slate-100"}`}>{label}</Link>)}
      </nav>
      <form action="/" method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value={view}/>
        <div className="grid gap-1 text-xs font-medium text-slate-600">
          <label htmlFor="dashboard-store">Store</label>
          <select id="dashboard-store" name="store" defaultValue={store?.id??""} className="min-w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
            <option value="">All active stores</option>
            {stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <button className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium">Apply</button>
      </form>
    </div>
    <p className="text-sm text-slate-600">Missing reports are not zero sales. Totals and week-on-week changes appear only when all days in the comparison are verified. Partial daily figures are labelled.</p>
    {view==="summary"&&<WorkbookGrid title="Store sales summary" scopeLabel="Per store · imported sales quantities"
      columns={[storeColumn,number("yesterday","Yesterday"),{key:"status",label:"Yesterday report"},number("rolling","Last 7 closed days"),
        number("previousWeek","Last Mon–Sun"),number("weekToDate","This week to date"),number("change","7-day change (%)")]}
      rows={selected.map(s=>{
        const yesterday=salesDay(s.days.get(period.yesterday)),rolling=salesPeriod(s.days,period.rolling),prior=salesPeriod(s.days,period.prior);
        return{id:String(s.id),cells:{store:cell(s.name),yesterday:cell(yesterday.units),status:cell(yesterday.label),
          rolling:cell(periodCell(rolling)),previousWeek:cell(periodCell(salesPeriod(s.days,period.weekly[0]))),
          weekToDate:cell(periodCell(salesPeriod(s.days,period.weekToDate))),change:cell(weekChange(rolling.total,prior.total))}};
      })}/>}
    {view==="daily"&&<WorkbookGrid title="Daily sales by store" scopeLabel="Last 14 closed dates · imported quantities"
      columns={[storeColumn,dateColumn("day","Trading date"),number("units","Sales quantity"),{key:"status",label:"Report status"}]}
      rows={period.daily.flatMap(day=>selected.map(s=>{
        const value=salesDay(s.days.get(day));
        return{id:s.id+":"+day,cells:{store:cell(s.name),day:cell(day),units:cell(value.units),status:cell(value.label)}};
      }))}/>}
    {view==="weekly"&&<WorkbookGrid title="Weekly sales by store" scopeLabel="Last four completed Monday–Sunday weeks"
      columns={[storeColumn,dateColumn("from","Week starts"),dateColumn("until","Week ends"),number("total","Verified sales quantity"),{key:"coverage",label:"Coverage"}]}
      rows={period.weekly.flatMap(w=>selected.map(s=>{
        const value=salesPeriod(s.days,w);
        return{id:s.id+":"+w.from,cells:{store:cell(s.name),from:cell(w.from),until:cell(w.until),
          total:cell(value.total),coverage:cell(`${value.verified}/7 days verified`)}};
      }))}/>}
  </div>;
}
