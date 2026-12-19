"use client";

import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";

export function ReceiptConfirmationForm({endpoint,lines}:{endpoint:string;lines:{source_row:number;item_code:string;invoiced_units:string}[]}){
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const router=useRouter();
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=event.currentTarget;
    const body=new FormData(form);
    body.set("action","count");
    setBusy(true);
    setMessage("");
    try{
      const response=await fetch(endpoint,{method:"POST",body});
      if(!response.ok){setMessage((await response.json()).error??"Count not saved.");return;}
      form.reset();
      setMessage("Office confirmation saved. No stock or booking changed.");
      router.refresh();
    }catch{setMessage("Unable to confirm the save. Check the confirmation history before retrying.");}
    finally{setBusy(false);}
  }
  return <details className="my-3 rounded border p-3">
    <summary className="cursor-pointer underline">Confirm physical receipt in the office</summary>
    <form className="mt-3 grid gap-2" onSubmit={save}>
      <label>Invoice line <select name="row" required defaultValue="" className="rounded border p-1">
        <option value="">Choose line</option>
        {lines.map(l=><option key={l.source_row} value={l.source_row}>{l.item_code} · billed {l.invoiced_units}</option>)}
      </select></label>
      <label>Verified quantity basis <select name="basis" required defaultValue="" className="rounded border p-1">
        <option value="">Choose basis</option><option value="each">Each</option><option value="case">Case</option><option value="kg">Net kg</option>
      </select></label>
      <label>Actual received <input name="actual" required inputMode="decimal" className="rounded border p-1"/></label>
      <label>Original invoice net line total (£) <input name="lineNet" required inputMode="decimal" className="rounded border p-1"/></label>
      <label>Who counted and what evidence supports it? <textarea name="note" required maxLength={1000} className="block w-full rounded border p-2"/></label>
      <label><input type="checkbox" name="verified" value="yes" required/> I verified the actual count or net weight, same invoice basis and original net line total. Extra goods are not already recorded elsewhere.</label>
      <button disabled={busy} className="w-fit rounded border px-3 py-1">Save confirmation</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
