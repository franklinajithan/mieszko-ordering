"use client";

import {useState,type FormEvent} from "react";
import {useRouter} from "next/navigation";
import {previewSettlementCsv,settlementCsvLimit,settlementCsvTemplate,type SettlementEvidencePreview} from "@/lib/invoices/settlement-preview";

export function SettlementForm({endpoint,total}:{endpoint:string;total:string|null}){
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [preview,setPreview]=useState<SettlementEvidencePreview[]>([]);
  const [picked,setPicked]=useState<SettlementEvidencePreview|null>(null);
  const [reading,setReading]=useState(false);
  const [fileError,setFileError]=useState("");
  const router=useRouter();
  async function openCsv(file:File|undefined){
    setFileError("");
    setPreview([]);
    setPicked(null);
    if(!file) return;
    setReading(true);
    try{
      if(!/\.csv$/i.test(file.name)||file.size>settlementCsvLimit) throw new Error("Choose a prepared CSV under 64 KB.");
      setPreview(previewSettlementCsv(await file.text()));
    }catch(e){setFileError(e instanceof Error?e.message:"Evidence could not be read.");}
    finally{setReading(false);}
  }
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    setBusy(true);
    setStatus("");
    try{
      const r=await fetch(endpoint,{method:"POST",body:new FormData(form)});
      if(!r.ok) {setStatus((await r.json()).error??"Allocation not saved.");return;}
      form.reset();
      setPicked(null);
      setStatus("Allocation saved in MRMS. No payment was made.");
      router.refresh();
    }catch{setStatus("Save not confirmed. Refresh and check the allocation history.");}
    finally{setBusy(false);}
  }
  return <>
    <details className="my-4 max-w-lg rounded border p-3">
      <summary className="cursor-pointer font-medium">Preview prepared bank or credit evidence CSV</summary>
      <p className="my-2 text-sm">Load only the three template columns. The file stays on this device; choosing a row fills the evidence fields but does not allocate or move money.</p>
      <a className="underline" download="MRMS-settlement-evidence.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(settlementCsvTemplate)}>Download CSV template</a>
      <label className="mt-2 block">Evidence CSV <input type="file" accept=".csv,text/csv" disabled={reading||busy}
        onChange={e=>void openCsv(e.target.files?.[0])}/></label>
      {fileError&&<p role="alert">{fileError}</p>}
      {!!preview.length&&<ul className="mt-2 max-h-72 space-y-1 overflow-auto">
        {preview.map(item=><li key={item.type+item.reference}>
          <button type="button" disabled={busy} onClick={()=>{setPicked(item);setStatus("");}}
            className="break-all text-left underline">{item.type==="bank_payment"?"Bank payment":"Credit note"} · {item.reference} · £{item.amount}</button>
        </li>)}
      </ul>}
    </details>
    <form key={picked?picked.type+":"+picked.reference:"manual"} onSubmit={save} className="my-4 grid max-w-lg gap-3 rounded border p-4">
    <label>Verified evidence type <select required name="evidenceType" defaultValue={picked?.type??""} className="rounded border p-1">
      <option value="">Choose</option><option value="bank_payment">Bank payment</option><option value="credit_note">Supplier credit note</option>
    </select></label>
    <label>Bank source label + unique transaction ID, or supplier credit note reference <input maxLength={150} name="ref" defaultValue={picked?.reference??""} required className="rounded border p-1"/></label>
    <label>Evidence total (£ gross) <input name="sourceAmount" defaultValue={picked?.amount??""} required inputMode="decimal" className="rounded border p-1"/></label>
    <label>Verified invoice total (£ gross) <input name="invoiceAmount" required readOnly={total!==null} defaultValue={total??""} key={total??"new"} inputMode="decimal" className="rounded border p-1"/></label>
    <label>Allocate to this invoice (£ gross) <input name="allocate" required inputMode="decimal" className="rounded border p-1"/></label>
    <label><input type="checkbox" name="verified" required value="yes"/> I verified the original invoice and settlement source, supplier account, store, currency and amounts. This is not a planned Payment Book payment.</label>
    <button disabled={busy} className="w-fit rounded border px-3 py-1">Record allocation</button>
    {status&&<p role="status">{status}</p>}
  </form></>;
}
