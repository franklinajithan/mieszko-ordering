"use client";

import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";

export function SettlementForm({endpoint,total}:{endpoint:string;total:string|null}){
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const router=useRouter();
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    setBusy(true);
    setStatus("");
    try{
      const r=await fetch(endpoint,{method:"POST",body:new FormData(form)});
      if(!r.ok) {setStatus((await r.json()).error??"Allocation not saved.");return;}
      form.reset();
      setStatus("Allocation saved in MRMS. No payment was made.");
      router.refresh();
    }catch{setStatus("Save not confirmed. Refresh and check the allocation history.");}
    finally{setBusy(false);}
  }
  return <form onSubmit={save} className="my-4 grid max-w-lg gap-3 rounded border p-4">
    <label>Verified evidence type <select required name="evidenceType" className="rounded border p-1">
      <option value="">Choose</option><option value="bank_payment">Bank payment</option><option value="credit_note">Supplier credit note</option>
    </select></label>
    <label>Bank source label + unique transaction ID, or supplier credit note reference <input maxLength={150} name="ref" required className="rounded border p-1"/></label>
    <label>Evidence total (£ gross) <input name="sourceAmount" required inputMode="decimal" className="rounded border p-1"/></label>
    <label>Verified invoice total (£ gross) <input name="invoiceAmount" required readOnly={total!==null} defaultValue={total??""} key={total??"new"} inputMode="decimal" className="rounded border p-1"/></label>
    <label>Allocate to this invoice (£ gross) <input name="allocate" required inputMode="decimal" className="rounded border p-1"/></label>
    <label><input type="checkbox" name="verified" required value="yes"/> I verified the original invoice and settlement source, supplier account, store, currency and amounts. This is not a planned Payment Book payment.</label>
    <button disabled={busy} className="w-fit rounded border px-3 py-1">Record allocation</button>
    {status&&<p role="status">{status}</p>}
  </form>;
}
