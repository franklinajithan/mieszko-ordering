"use client";
import { useState,type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function ReceivingIssueForm({endpoint,lines}:{endpoint:string;lines:{source_row:number;item_code:string;invoiced_units:string}[]}) {
  const router=useRouter();
  const [reason,setReason]=useState("missing");
  const [photos,setPhotos]=useState<File[]>([]);
  const [working,setWorking]=useState(false);
  const [status,setStatus]=useState("");
  function add(files: File[]) {
    if(photos.length+files.length>3 || files.some(file=>!["image/png","image/jpeg"].includes(file.type)||file.size>2*1024*1024)) {
      setStatus("Use up to three PNG or JPEG files, each under 2 MB."); return;
    }
    setPhotos([...photos,...files]);setStatus("");
  }
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(working)return;
    const form=event.currentTarget;
    const data=new FormData(form);
    for(const file of photos)data.append("photos",file);
    setWorking(true);setStatus("");
    try {
      const response=await fetch(endpoint,{method:"POST",body:data});
      const body=await response.json() as {saved?:boolean;error?:string};
      if(!response.ok||!body.saved){setStatus(body.error||"Could not save the issue.");return;}
      form.reset();setReason("missing");setPhotos([]);setStatus("Evidence saved for office review. No claim sent.");router.refresh();
    } catch {setStatus("Connection interrupted. Refresh and check the issue list before retrying.");}
    finally {setWorking(false);}
  }
  return <form onSubmit={save} className="my-4 grid max-w-2xl gap-2 rounded border p-4">
    <label htmlFor="issue-line">Invoice line</label><select id="issue-line" name="row" required className="rounded border p-2">
      <option value="">Choose a line</option>{lines.map(x=><option key={x.source_row} value={x.source_row}>{x.item_code} · {x.invoiced_units} billed</option>)}
    </select>
    <label htmlFor="issue-reason">Issue reason</label>
    <select id="issue-reason" name="reason" value={reason} onChange={e=>setReason(e.target.value)} className="rounded border p-2">
      <option value="missing">Missing / short delivered</option><option value="damaged">Damaged on arrival</option><option value="short_dated">Short-dated</option>
    </select>
    <label htmlFor="issue-qty">Affected quantity (same unit as the invoice)</label><input id="issue-qty" name="quantity" inputMode="decimal" required className="rounded border p-2" />
    {reason==="short_dated"&&<><label htmlFor="issue-date">Printed date, if readable</label>
      <input id="issue-date" type="date" name="printedDate" className="rounded border p-2" />
      <label htmlFor="issue-lot">Batch / lot, if known</label><input id="issue-lot" name="lot" maxLength={100} className="rounded border p-2" /></>}
    <label htmlFor="issue-notes">Evidence note / count source</label><textarea id="issue-notes" name="notes" maxLength={1000} required className="rounded border p-2" />
    <label htmlFor="evidence-paste">Paste WhatsApp photo evidence here, or choose files below.</label>
    <textarea id="evidence-paste" value="" onChange={()=>{}} onPaste={e=>{e.preventDefault();add(Array.from(e.clipboardData.files));}} className="rounded border p-2" />
    <input aria-label="Choose evidence photos" type="file" multiple accept="image/jpeg,image/png" disabled={working}
      onChange={e=>{add(Array.from(e.target.files??[]));e.target.value="";}} />
    <ul>{photos.map((p,i)=><li key={i}>{p.name} · {(p.size/1024).toFixed(0)} KB <button type="button" disabled={working} className="underline" onClick={()=>setPhotos(photos.filter((_,j)=>j!==i))}>Remove</button></li>)}</ul>
    <label><input type="checkbox" name="confirmed" value="yes" required /> I checked the line, unit and affected quantity and did not count the same goods under another reason.</label>
    <button className="w-fit rounded bg-emerald-800 px-3 py-2 text-white disabled:opacity-50" disabled={working}>{working?"Saving…":"Save for office review"}</button>
    {status&&<p role="status">{status}</p>}
  </form>;
}
