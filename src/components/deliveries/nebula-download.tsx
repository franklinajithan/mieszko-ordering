"use client";
import { useEffect, useState } from "react";

type Choice={key:string;id:number;name:string};
type Job={id:string;status:string;created:string;start:string;end:string;stores:string[];dryRun:boolean};
type Result={index:number;store:string;supplier:string;date:string;delivery:string;dispatch:string;status:string;available:boolean};
type Preview={headers:string[];rows:{row:number;values:string[]}[];total:number};
const API="/api/delivery-imports/nebula";
const field="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const button="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium disabled:opacity-50";
function londonDay(){
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const get=(type:string)=>parts.find(p=>p.type===type)?.value??"";
  return [get("year"),get("month"),get("day")].join("-");
}
async function request<T>(url:string,body?:unknown):Promise<T>{
  const res=await fetch(url,{cache:"no-store",...(body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  const data=await res.json();
  if(!res.ok)throw new Error(typeof data.error==="string"?data.error:"Request failed.");
  return data as T;
}
export function NebulaDownload(){
  const [choices,setChoices]=useState<Choice[]>([]),[catalogue,setCatalogue]=useState<string[]>([]);
  const [stores,setStores]=useState<string[]>([]),[suppliers,setSuppliers]=useState<string[]>([]);
  const [start,setStart]=useState(londonDay),[end,setEnd]=useState(londonDay),[delivery,setDelivery]=useState("");
  const [dry,setDry]=useState(false),[jobs,setJobs]=useState<Job[]>([]),[job,setJob]=useState("");
  const [status,setStatus]=useState(""),[rows,setRows]=useState<Result[]>([]),[error,setError]=useState("");
  const [busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const [selected,setSelected]=useState<Result|null>(null),[preview,setPreview]=useState<Preview|null>(null);
  const [imported,setImported]=useState<Record<number,{deliveryUrl:string;invoiceUrl:string;outcome:string}>>({});
  const [query,setQuery]=useState("");
  async function refresh(){
    const x=await request<{stores:Choice[];suppliers:string[];jobs:Job[]}>(API);
    setChoices(x.stores);setCatalogue(x.suppliers);setJobs(x.jobs);setReady(true);
    return x.jobs;
  }
  useEffect(()=>{
    let cancelled=false;
    refresh().then(list=>{if(!cancelled&&list[0])setJob(list[0].id);}).catch(e=>{if(!cancelled)setError(e.message);});
    return()=>{cancelled=true;};
  },[]);
  useEffect(()=>{
    if(!job)return;
    let cancelled=false;
    async function tick(){
      try{const r=await request<{status:string;rows:Result[]}>(API+"?id="+job);if(!cancelled){setRows(r.rows);setStatus(r.status);}}
      catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Unable to check run.");}
    }
    void tick();const timer=setInterval(tick,4000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[job]);
  async function launch(){
    setError("");setBusy(true);
    try{
      const result=await request<{id:string}>(API,{action:"start",stores,suppliers,start,end,deliveryIds:delivery.split(",").map(x=>x.trim()).filter(Boolean),dryRun:dry});
      setJob(result.id);setRows([]);setStatus("queued");setSelected(null);setPreview(null);setImported({});
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:"Unable to queue.");}finally{setBusy(false);}
  }
  async function view(row:Result,after=0){
    setError("");setBusy(true);setSelected(row);setPreview(null);
    try{setPreview(await request<Preview>(API+"?id="+job+"&index="+row.index+"&after="+after));}
    catch(e){setError(e instanceof Error?e.message:"Unable to preview.");}finally{setBusy(false);}
  }
  async function openInvoice(row:Result){
    setError("");setBusy(true);
    try{
      const result=await request<{deliveryUrl:string;invoiceUrl:string;outcome:string}>(API,{action:"import",id:job,index:row.index});
      setImported(prev=>({...prev,[row.index]:result}));
      // The existing authenticated MRMS invoice evidence form stores the original
      // PDF/photo. No AI extraction is enabled by this feature.
    }catch(e){setError(e instanceof Error?e.message:"Unable to import.");}finally{setBusy(false);}
  }
  const running=status==="running"||status==="queued";
  const resultList=rows.filter(r=>r.delivery).filter(r=>[r.store,r.supplier,r.delivery,r.dispatch,r.status].some(v=>v.toLowerCase().includes(query.toLowerCase())));
  return <section id="nebula-download" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-xl font-semibold">Download deliveries from Nebula</h2>
      <p className="text-sm text-slate-600">Download on the office server, review items and attach invoices. No receiving or booking actions are performed.</p></div>
      <button className={secondary} onClick={()=>refresh().catch(e=>setError(e.message))}>Refresh run history</button>
    </div>
    {error&&<p role="alert" className="rounded bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
      <label className="flex flex-col gap-1 text-sm font-medium">Stores
        <select multiple className={field+" h-36"} value={stores} onChange={e=>setStores(Array.from(e.target.selectedOptions,o=>o.value))}>
          {choices.map(s=><option key={s.key} value={s.key}>{s.name}</option>)}
        </select>
        <button className={secondary} onClick={()=>setStores(choices.map(s=>s.key))}>Select all stores</button>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">Suppliers (none selected = all)
        <select multiple className={field+" h-36"} value={suppliers} onChange={e=>setSuppliers(Array.from(e.target.selectedOptions,o=>o.value))}>
          {catalogue.map(s=><option key={s} value={s}>{s}</option>)}
        </select>
        <button className={secondary} onClick={()=>setSuppliers([])}>All suppliers</button>
      </label>
      <div className="space-y-2">
        <label className="flex flex-col gap-1 text-sm font-medium">From<input type="date" value={start} onChange={e=>setStart(e.target.value)} className={field}/></label>
        <label className="flex flex-col gap-1 text-sm font-medium">To<input type="date" value={end} onChange={e=>setEnd(e.target.value)} className={field}/></label>
      </div>
      <div className="space-y-3">
        <label className="flex flex-col gap-1 text-sm font-medium">Delivery numbers (optional)<input value={delivery} onChange={e=>setDelivery(e.target.value)} placeholder="12345, 67890" className={field}/></label>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={dry} onChange={e=>setDry(e.target.checked)}/> Preview only (no Excel export)</label>
        <button className={button} disabled={busy||running||!ready||!stores.length||!start||!end} onClick={launch}>Download deliveries</button>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-3 border-t pt-3">
      <label className="text-sm font-medium">Run history <select className={field} value={job} onChange={e=>{setJob(e.target.value);setRows([]);setStatus("");setSelected(null);setPreview(null);setImported({});}}>
        <option value="">Select a run</option>{jobs.map(j=><option key={j.id} value={j.id}>{j.start} — {j.end} · {j.stores.join(", ")} · {j.status}</option>)}
      </select></label>
      {job&&<span role="status" className="rounded bg-slate-100 px-3 py-2 text-sm font-medium">{status||"Loading"} · {rows.filter(r=>["DOWNLOADED","SKIPPED"].includes(r.status)).length} workbooks · {rows.filter(r=>["FAILED","STORE_FAILED","NOT_FOUND"].includes(r.status)).length} errors</span>}
      <input className={field} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search deliveries"/>
    </div>
    {job&&<div className="overflow-x-auto"><table className="min-w-full border-collapse text-left text-sm">
      <thead className="bg-slate-100"><tr>{["Store","Supplier","Date","Delivery No","Dispatch No","Download status","Actions"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody>{resultList.map(r=><tr key={r.index} className="border-b">
        <td className="p-2">{r.store}</td><td className="p-2">{r.supplier}</td><td className="p-2">{r.date}</td><td className="p-2 font-medium">{r.delivery}</td><td className="p-2">{r.dispatch||"—"}</td><td className="p-2">{r.status}</td>
        <td className="p-2"><div className="flex flex-wrap gap-2">
        {r.available&&<><button className={secondary} disabled={busy} onClick={()=>view(r)}>View items</button>
          <a className={secondary} href={API+"?id="+job+"&index="+r.index+"&download=1"}>Excel</a>
          {imported[r.index]?<><a className={secondary} href={imported[r.index].deliveryUrl}>Open delivery</a><a className={button} href={imported[r.index].invoiceUrl}>Upload PDF / photo</a></>:<button disabled={busy} className={button} onClick={()=>openInvoice(r)}>Import for invoice upload</button>}</>}
        </div></td>
      </tr>)}</tbody></table>
      {!resultList.length&&<p className="p-3 text-sm text-slate-600">{running?"Waiting for verified delivery details.":"No delivery results."}</p>}
      {rows.filter(r=>!r.delivery&&r.status!=="SCAN_ENDED").map(r=><p key={r.index} className="p-2 text-sm">{r.store}: {r.status}</p>)}
    </div>}
    {selected&&preview&&<div className="space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Delivery {selected.delivery} · {selected.supplier} · {preview.total} item rows</h3><button className={secondary} onClick={()=>{setSelected(null);setPreview(null);}}>Close preview</button></div>
      <div className="overflow-x-auto"><table className="min-w-full text-left text-xs"><thead className="bg-slate-100"><tr>{preview.headers.map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead>
      <tbody>{preview.rows.map(r=><tr key={r.row} className="border-b">{r.values.map((v,i)=><td key={i} className={"p-2 "+(preview.headers[i]==="Delivery New Margin"&&v!==""&&Number.isFinite(Number(v))&&Number(v)<20?"bg-red-50 font-semibold text-red-800":"")}>{v}</td>)}</tr>)}</tbody></table></div>
      <div className="flex gap-2"><button className={secondary} disabled={busy||preview.rows[0]?.row===2} onClick={()=>view(selected,Math.max(0,(preview.rows[0]?.row??2)-51))}>Previous</button><button className={secondary} disabled={busy||!preview.rows.length||(preview.rows.at(-1)?.row??0)>=preview.total+1} onClick={()=>view(selected,preview.rows.at(-1)?.row)}>Next</button></div>
      <p className="text-xs text-slate-600">Source margin below 20% is highlighted. Delivered and received quantities are shown separately.</p>
    </div>}
  </section>;
}
