import {CalendarRange,Database,ShoppingCart,Tags,Store,AlertTriangle} from "lucide-react";
import type {BookStockStatusRow,OrderSheetFormState,SupplierDataStatusRow} from "@/types/orderSheet";

export function OrderReadinessSummary({form,stockRows,stockLoading,supplierRows,supplierLoading,draftRows,warnings}:{
  form:OrderSheetFormState;stockRows:BookStockStatusRow[];stockLoading:boolean;
  supplierRows:SupplierDataStatusRow[];supplierLoading:boolean;draftRows:number;warnings:number;
}){
  const stock=stockRows.filter(r=>form.storeIds.includes(r.storeId));
  const suppliers=supplierRows.filter(r=>form.supplierIds.includes(r.supplierId));
  const present=stock.filter(r=>r.available).length;
  const current=suppliers.filter(r=>r.status==="current").length;
  const stale=suppliers.filter(r=>r.status==="stale").length;
  const missing=form.supplierIds.length-current-stale;
  const validWindows=form.comparisonPeriods.filter(p=>p.startDate&&p.endDate&&p.startDate<=p.endDate).length;
  const cards=[
    {label:"Planning scope",value:`${form.storeIds.length} stores · ${form.departmentIds.length} departments`,detail:`${form.supplierIds.length} selected suppliers`,icon:Store},
    {label:"Historical sales",value:`${validWindows} of ${form.comparisonPeriods.length} date windows`,detail:"Selected dates only; data coverage verified by preflight.",icon:CalendarRange},
    {label:"Book stock",value:!form.includeBookStock?"Not included":stockLoading?"Checking uploads…":`${present}/${form.storeIds.length} available`,detail:"Saved uploads; verify the actual date and freshness.",icon:Database},
    {label:"Supplier price lists",value:supplierLoading?"Checking local lists…":`${current}/${form.supplierIds.length} current locally`,detail:supplierLoading?"Checking stored price data":`${stale} stale · ${missing} missing/unknown. Not live supplier quotes.`,icon:Tags},
    {label:"Draft order",value:`${draftRows} lines`,detail:warnings?`${warnings} source warnings to review`:"No order is sent automatically.",icon:ShoppingCart},
  ];
  return <section aria-label="Order planning overview" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Orders &amp; stock</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">Order planning overview</h2>
        <p className="mt-1 text-sm text-slate-600">Choose the period, stores, departments and suppliers before generating an order draft.</p>
      </div>
      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">Delivery: {form.deliveryDate||"Not selected"}</span>
    </div>
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {cards.map(({label,value,detail,icon:Icon})=><div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <dt className="flex items-center gap-2 text-xs font-medium text-slate-600"><Icon aria-hidden="true" className="size-4 shrink-0 text-emerald-800"/>{label}</dt>
        <dd className="mt-2 text-base font-semibold tabular-nums text-slate-900">{value}</dd>
        <dd className="mt-1 text-xs leading-relaxed text-slate-600">{detail}</dd>
      </div>)}
    </dl>
    <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>This overview does not approve an order. Check sales gaps, stock dates, valid same-unit case prices, availability, delivery fees and supplier minimums before placing any order.</p>
  </section>;
}
