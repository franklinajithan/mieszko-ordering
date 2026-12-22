import Decimal from "decimal.js";
type InvoiceAmount={id:string;gross:string|null;paid:string|null;credits:string|null;open:string|null};
const D=Decimal.clone({precision:60});
export function LinkedInvoiceSummary({invoices}:{invoices:InvoiceAmount[]}){
  // These are whole-invoice amounts, not allocated physical delivery costs.
  // Do not double-count receipt rows or pretend an unverified gross is zero.
  const shown=[...new Map(invoices.slice(0,50).map(row=>[row.id,row])).values()];
  const known=shown.filter(row=>row.gross!==null&&row.paid!==null&&row.credits!==null&&row.open!==null);
  const money=(field:"gross"|"paid"|"credits"|"open")=>known.length
    ?"£"+known.reduce((sum,row)=>sum.plus(row[field]!),new D(0)).toFixed(2):"Not verified";
  const cards=[
    ["Linked invoice count",String(shown.length)],["Verified gross subtotal",money("gross")],
    ["Bank payment evidence",money("paid")],["Credit evidence",money("credits")],
    ["Known open balance",money("open")],["Unverified amount",String(shown.length-known.length)]
  ];
  return <section aria-label="Linked whole-invoice summary" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <h3 className="font-semibold text-slate-900">Linked whole-invoice summary</h3>
    <p className="text-sm text-slate-600">Known subtotals only; {known.length} of {shown.length} displayed invoices have verified amounts. These are not per-delivery totals, invoice posting proof or claim settlement. {invoices.length>50?"Only the latest 50 exact invoice links are included.":""}</p>
    <dl className="grid grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-6">
      {cards.map(([label,value])=><div className="rounded-lg border border-slate-100 bg-slate-50 p-3" key={label}>
        <dt className="text-xs font-medium text-slate-600">{label}</dt><dd className="mt-1 text-base font-semibold tabular-nums text-slate-900">{value}</dd>
      </div>)}
    </dl>
  </section>;
}
