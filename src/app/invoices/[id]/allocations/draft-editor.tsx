"use client";

import {useState, type ReactNode} from "react";
import Decimal from "decimal.js";
import {previewDraft,displayUnits,receiptKey,type Bill,type Candidate} from "@/lib/invoices/draft-preview";

const D = Decimal.clone({precision:60});

export function DraftEditor({initial,bills,receipts,endpoint,approval,children}:{
  endpoint:string; approval:ReactNode; initial:string; bills:Bill[]; receipts:Candidate[]; children:ReactNode;
}) {
  const [text,setText] = useState(initial);
  const [row,setRow] = useState(bills[0]?.row);
  const [key,setKey] = useState("");
  const [quantity,setQuantity] = useState("");
  const draft = previewDraft(text,bills,receipts);
  const bill = bills.find(b=>b.row===row);
  const left = draft.invoice.get(row);
  const matches = receipts.filter(r=>!r.blocked && r.item===bill?.item &&
    (draft.available.get(receiptKey(r))??BigInt(0))>BigInt(0) &&
    !draft.pairs.has(row+":"+receiptKey(r)));
  const source = matches.find(r=>receiptKey(r)===key);
  const capacity = draft.available.get(key);
  const max = left!=null && capacity!=null ? displayUnits(left<capacity?left:capacity) : "";
  const next = [...draft.rows,[row,source?.importId,source?.row,quantity.trim()].join(" ")].join("\n");
  const error = source && quantity ? previewDraft(next,bills,receipts).error : "";
  const field = "block w-full rounded border p-2";
  const pending = Boolean(key || quantity);
  return <>
    <form action={endpoint} method="post" encType="multipart/form-data" className="grid gap-3">
    <p className="text-sm">Choose matching lines with identical units. Save the whole draft before approving it. Approval of an empty draft removes all links.</p>
    <div className="grid gap-3 rounded bg-slate-50 p-3 text-slate-900 sm:grid-cols-2">
      <label>Invoice line<select className={field} value={row} onChange={e=>{
        setRow(Number(e.target.value)); setKey(""); setQuantity("");
      }}>{bills.map(b=><option key={b.row} value={b.row}>Row {b.row} · {b.item} · {b.quantity} invoiced</option>)}</select></label>
      <label>Matching receipt<select className={field} value={key} disabled={!!draft.error} onChange={e=>{
        setKey(e.target.value); setQuantity("");
      }}>
        <option value="">{matches.length?"Choose a delivery":"No unused matching rows"}</option>
        {matches.map(r=><option key={receiptKey(r)} value={receiptKey(r)}>{r.delivery} · {r.day} · import {r.importId} · row {r.row} · {displayUnits(draft.available.get(receiptKey(r))!)} available</option>)}
      </select></label>
      {bill && left!=null && !draft.error && <p className="sm:col-span-2" aria-live="polite">
        Draft remaining on row {row} · {displayUnits(left)} units · £{new D(displayUnits(left)).mul(bill.cost).toFixed(6)} net
      </p>}
      <label>Quantity to link<input className={field} inputMode="decimal" disabled={!source} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
      <div className="flex flex-wrap items-end gap-3">
        {source && <button type="button" className="underline" onClick={()=>setQuantity(max)}>Use maximum {max}</button>}
        <button type="button" className="rounded bg-slate-800 p-2 text-white disabled:opacity-50"
          disabled={!source || !quantity || !!error || !!draft.error}
          onClick={()=>{setText(next);setKey("");setQuantity("");}}>Add link</button>
        {pending && <button type="button" onClick={()=>{setKey("");setQuantity("");}}>Cancel link</button>}
      </div>
    </div>
    <label>Allocation rows<textarea className={field+" font-mono"} name="edges" rows={5} value={text}
      onChange={e=>{setText(e.target.value);setKey("");setQuantity("");}}/></label>
    <p className="text-sm">Edit or paste one link per line in this order — invoice row, import ID, receipt row, quantity. Separate fields with spaces.</p>
    {(draft.error || error) && <p role="alert" className="text-red-800">{draft.error || error}</p>}
    {pending && !error && <p>Add or cancel the selected link before saving.</p>}
    <fieldset disabled={!!draft.error || pending} className="grid gap-3 disabled:opacity-60">{children}</fieldset>
    </form>
    {text===initial && !pending ? approval :
      <button type="button" className="mt-3 underline" onClick={()=>{setText(initial);setKey("");setQuantity("");}}>Discard unsaved edits</button>}
  </>;
}
