"use client";

import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";
import type {WorkingCopyPreview} from "@/lib/invoices/payment-book-import";

export function PaymentBookReviewForm({endpoint,row,references,review}:{
  endpoint:string;row:number;references:string[];review:WorkingCopyPreview|null;
}){
  const router=useRouter();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [failed,setFailed]=useState(false);
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const body=new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    setFailed(false);
    try{
      const result=await fetch(endpoint,{method:"POST",body});
      const data=await result.json();
      if(!result.ok){setFailed(true);setMessage(data.error??"Working copy was not saved.");return;}
      setMessage(data.changed?"Internal draft saved. Neither office source was changed.":"This draft is already saved.");
      router.refresh();
    }catch{setFailed(true);setMessage("Save not confirmed. Reload and check the latest version before retrying.");}
    finally{setBusy(false);}
  }
  const refs=review?.refs??references;
  return <details className="rounded border p-2">
    <summary className="cursor-pointer underline">{review?"Revise internal draft":"Review this row"}</summary>
    <form className="mt-2 grid gap-2" onSubmit={save} key={review?.version??0}>
      <input type="hidden" name="row" value={row}/>
      <input type="hidden" name="version" value={review?.version??0}/>
      <fieldset>
        <legend>Verified invoice references</legend>
        {Array.from({length:4},(_,i)=><label className="block" key={i}>Invoice {i+1} <input name="invoiceRef" maxLength={100} defaultValue={refs[i]??""} className="rounded border p-1"/></label>)}
      </fieldset>
      <label>Proposed booking (£) <input name="booking" inputMode="decimal" defaultValue={review?.booking??""} className="rounded border p-1"/></label>
      <label>Proposed claim (£) <input name="claim" inputMode="decimal" defaultValue={review?.claim??""} className="rounded border p-1"/></label>
      <label>Review evidence and next action <textarea required name="note" maxLength={1000} defaultValue={review?.note??""} className="block w-full rounded border p-1"/></label>
      <label><input type="checkbox" required name="confirm" value="yes"/> Save a draft only. No external update, payment or claim send.</label>
      <button disabled={busy} className="w-fit rounded bg-emerald-800 px-2 py-1 font-medium text-white">Save internal draft</button>
      {message&&<p role={failed?"alert":"status"}>{message}</p>}
    </form>
  </details>;
}
