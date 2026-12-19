"use client";

import {useState} from "react";

export function WholeCaseReviewPanel({orderId,dirty}:{orderId:number;dirty:boolean}){
  const [basis,setBasis]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState("");
  async function download(){
    if(!basis||dirty||busy)return;
    setBusy(true);setStatus("");
    try{
      const res=await fetch(`/api/orders/${orderId}/whole-case-review`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sameBasis:true})});
      const result=await res.json();
      if(!res.ok||!result.success)throw new Error(result.error||"Workbook unavailable.");
      const data=Uint8Array.from(atob(result.data.base64),c=>c.charCodeAt(0));
      const url=URL.createObjectURL(new Blob([data],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
      const a=document.createElement("a");a.href=url;a.download=result.data.fileName;document.body.append(a);a.click();a.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),1500);
      setStatus("Review workbook downloaded. Nothing was ordered.");
    }catch(e){setStatus(e instanceof Error?e.message:"Unable to download the review workbook.");}
    finally{setBusy(false);}
  }
  return <details className="rounded-xl border border-slate-200 bg-white p-4">
    <summary className="cursor-pointer font-semibold text-slate-900">Whole-case supplier plan</summary>
    <p className="my-2 text-sm text-slate-700">Review the saved basket by store and supplier. Only prices and packs that still match your local supplier list are considered. It is not a live quote, an all-in landed price or a supplier order.</p>
    {dirty&&<p className="text-sm font-medium text-amber-900">Save changes to use the edited basket.</p>}
    <label className="my-2 block text-sm"><input type="checkbox" checked={basis} onChange={e=>setBasis(e.target.checked)}/> I checked these quantities, prices and supplier packs use the same individual buying unit.</label>
    <button type="button" disabled={!basis||dirty||busy} onClick={()=>void download()} className="rounded-md bg-emerald-800 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{busy?"Checking prices…":"Download review workbook"}</button>
    {status&&<p role="status" className="mt-2 text-sm">{status}</p>}
  </details>;
}
