import { Archive, CirclePause, FileClock, Trash2, ShieldAlert } from "lucide-react";

const stages = [
  {label:"Open", description:"Temporary invoice and receipt comparison", color:"bg-sky-50 text-sky-800 ring-sky-200", icon:FileClock},
  {label:"Closed",description:"Verified final purchase and supplier history",color:"bg-emerald-50 text-emerald-800 ring-emerald-200",icon:Archive},
  {label:"Suspended",description:"Hold for review; not ordering evidence",color:"bg-amber-50 text-amber-900 ring-amber-200",icon:CirclePause},
  {label:"Deleted",description:"Exclude from calculations; retain audit evidence",color:"bg-slate-100 text-slate-700 ring-slate-200",icon:Trash2},
] as const;

export function DeliveryStatusPolicy(){
  return <section aria-label="Delivery status workflow" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold text-slate-900">Delivery lifecycle</h2>
      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-200">Live status mapping pending</span>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {stages.map(({label,description,color,icon:Icon})=><div className="rounded-lg border border-slate-200 p-3" key={label}>
        <span className={"inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold ring-1 "+color}><Icon aria-hidden="true" className="size-3.5"/>{label}</span>
        <p className="mt-2 text-sm text-slate-700">{description}</p>
      </div>)}
    </div>
    <div className="flex gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-950">
      <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0"/>
      <p>Imported source status is displayed when mapped. The MRMS purchase/supplier history and order barcode reports exclude non-closed or ambiguous latest delivery snapshots. Live MSP status mapping, complete download coverage and actual archive publishing still require validation. Unknown workbooks are not labelled Closed.</p>
    </div>
  </section>;
}
