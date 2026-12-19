"use client";
import {useState} from "react";
import type {OrderSheetFormState} from "@/types/orderSheet";
import {todayIso} from "@/utils/order-sheet-form";
import {seasonalSettings} from "./seasonal-planning";

export function SeasonalPlanPanel({form,onApply}:{form:OrderSheetFormState;onApply:(patch:Partial<OrderSheetFormState>)=>void}){
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [coverageEnd,setCoverageEnd]=useState("");
  const [message,setMessage]=useState<{error:boolean;text:string}|null>(null);
  return <details className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-4">
    <summary className="cursor-pointer font-semibold text-emerald-900">Seasonal planning setup</summary>
    <p className="mt-2 text-sm">Choose stores, suppliers and departments above. Enter exact historical sales dates and the coverage end. Coverage starts on the selected delivery date ({form.deliveryDate||"not selected"}). Applying replaces the comparison and shortfall periods and turns on Book Stock. It does not generate or send an order.</p>
    <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
      <label className="grid gap-1">Historical sales start<input type="date" className="rounded border bg-white p-2" value={start} onChange={e=>setStart(e.target.value)}/></label>
      <label className="grid gap-1">Historical sales end<input type="date" className="rounded border bg-white p-2" value={end} onChange={e=>setEnd(e.target.value)}/></label>
      <label className="grid gap-1">Coverage end (inclusive)<input type="date" className="rounded border bg-white p-2" value={coverageEnd} onChange={e=>setCoverageEnd(e.target.value)}/></label>
    </div>
    <button type="button" className="mt-3 rounded bg-emerald-800 px-4 py-2 text-sm text-white" onClick={()=>{
      const result=seasonalSettings(form,start,end,coverageEnd,todayIso());
      if(!result.settings){setMessage({error:true,text:result.error});return;}
      onApply(result.settings);
      setMessage({error:false,text:"Windows applied. Review source coverage and generate the draft when ready."});
    }}>Apply seasonal windows</button>
    {message&&<p className="mt-2 text-sm" role={message.error?"alert":"status"}>{message.text}</p>}
  </details>;
}
