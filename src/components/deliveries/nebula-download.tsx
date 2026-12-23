"use client";
import { useEffect, useRef, useState } from "react";
import {WorkbookGrid,type GridColumn,type GridRow} from "../grid/workbook-grid";
import {localGridHref} from "../grid/workbook-grid-model";

type Choice={key:string;id:number;name:string};
type Job={id:string;status:string;created:string;start:string;end:string;stores:string[];dryRun:boolean};
type Result={index:number;store:string;supplier:string;date:string;delivery:string;dispatch:string;status:string;lifecycle:string;observedAt:string|null;archived:boolean;available:boolean};
type Preview={headers:string[];rows:{row:number;values:string[]}[];total:number};
const API="/api/delivery-imports/nebula";
const field="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100";
const button="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-800 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50";
const secondary="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50";
const smallAction="inline-flex items-center rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50";
const primaryAction="inline-flex items-center rounded bg-emerald-800 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-900 disabled:opacity-50";
const deliveryColumns:GridColumn[]=[
  {key:"delivery",label:"Delivery No."},{key:"dispatch",label:"Dispatch No."},{key:"store",label:"Store"},
  {key:"supplier",label:"Supplier"},{key:"date",label:"Date",kind:"date"},{key:"lifecycle",label:"Delivery status"},{key:"status",label:"Download"},
  {key:"items",label:"Items"},{key:"excel",label:"Excel"},{key:"invoice",label:"Invoice (PDF / photo)"}
];
const formatDate=(v:string)=>/^\d{4}-\d{2}-\d{2}$/.test(v)?v.slice(8,10)+"/"+v.slice(5,7)+"/"+v.slice(0,4):v;
const labelStatus=(v:string)=>v.toLowerCase().replace(/_/g," ").replace(/^./,x=>x.toUpperCase());
const statusClass=(v:string)=>["DOWNLOADED","SKIPPED","completed"].includes(v)?"bg-emerald-50 text-emerald-800":/failed|partial|not_found/i.test(v)?"bg-amber-50 text-amber-900":"bg-slate-100 text-slate-700";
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
  const openingRef=useRef(false);
  const [opening,setOpening]=useState<number|null>(null);
  const [lifecycleFilter,setLifecycleFilter]=useState("active");
  const [archive,setArchive]=useState({saved:0,failed:0,total:0,running:false});
  const archived=useRef(new Set<string>());
  const archiveInFlight=useRef(false);
  const [retryArchive,setRetryArchive]=useState(0);
  const [supplierQuery,setSupplierQuery]=useState("");
  const [filtersOpen,setFiltersOpen]=useState(true);
  const previewRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    // A browser Back navigation can restore the page from its back/forward cache.
    const restore=(event:PageTransitionEvent)=>{if(event.persisted){openingRef.current=false;setOpening(null);setBusy(false);}};
    window.addEventListener("pageshow",restore);
    return()=>window.removeEventListener("pageshow",restore);
  },[]);
  useEffect(()=>{if(preview)previewRef.current?.scrollIntoView({behavior:"smooth",block:"start"});},[preview]);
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
      try{const r=await request<{status:string;rows:Result[]}>(API+"?id="+job);if(!cancelled){setRows(r.rows);setStatus(r.status);setJobs(prev=>prev.map(j=>j.id===job?{...j,status:r.status}:j));}}
      catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Unable to check run.");}
    }
    void tick();const timer=setInterval(tick,4000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[job]);
  async function launch(){
    setError("");setBusy(true);
    try{
      const result=await request<{id:string}>(API,{action:"start",stores,suppliers,start,end,deliveryIds:delivery.split(",").map(x=>x.trim()).filter(Boolean),dryRun:dry});
      setJob(result.id);setRows([]);setStatus("queued");setLifecycleFilter("active");setArchive({saved:0,failed:0,total:0,running:false});setFiltersOpen(false);setSelected(null);setPreview(null);
      await refresh();
    }catch(e){setError(e instanceof Error?e.message:"Unable to queue.");}finally{setBusy(false);}
  }
  async function view(row:Result,after=0){
    setError("");setBusy(true);setSelected(row);setPreview(null);
    try{setPreview(await request<Preview>(API+"?id="+job+"&index="+row.index+"&after="+after));}
    catch(e){setError(e instanceof Error?e.message:"Unable to preview.");}finally{setBusy(false);}
  }
  async function openDelivery(row:Result,destination:"delivery"|"invoice"="delivery"){
    if(!row.available||!job||busy||archive.running||openingRef.current)return;
    openingRef.current=true;setOpening(row.index);setError("");setBusy(true);
    try{
      // The existing authorized import endpoint reuses identical verified workbooks.
      // It does not perform receiving, booking or outbound writes.
      const result=await request<{deliveryUrl:string;invoiceUrl:string;outcome:string}>(API,{action:"import",id:job,index:row.index});
      const path=localGridHref(destination==="invoice"?result.invoiceUrl:result.deliveryUrl);
      if(!path||!/^\/deliveries\/[1-9][0-9]{0,18}(?:\/invoice-scan\/\d+)?$/i.test(path))throw new Error("Delivery link unavailable.");
      if(destination==="delivery"&&path.includes("/invoice-scan/"))throw new Error("Unexpected delivery link.");
      if(destination==="invoice"&&!path.includes("/invoice-scan/"))throw new Error("Unexpected invoice link.");
      window.location.assign(path);
    }catch(e){
      setError(e instanceof Error?e.message:"Unable to open delivery.");
      openingRef.current=false;setOpening(null);setBusy(false);
    }
  }
  // Automatically archive completed runs while this authenticated page is open.
  // Archive every observed lifecycle, not only Closed, so a reopened delivery
  // stops qualifying for ordering. Original files remain in the worker archive.
  const archiveCandidates=rows.filter(r=>r.available&&r.observedAt);
  const archiveKey=archiveCandidates.map(r=>r.index+":"+r.observedAt).join(",");
  useEffect(()=>{
    if(!job||!["completed","partial"].includes(status)||archiveInFlight.current||!archiveKey)return;
    let cancelled=false;
    const candidates=archiveCandidates;
    for(const row of candidates)if(row.archived)archived.current.add(job+":"+row.index);
    const run=async()=>{
      archiveInFlight.current=true;
      let saved=candidates.filter(r=>archived.current.has(job+":"+r.index)).length,failed=0;
      setArchive({saved,failed,total:candidates.length,running:true});
      try{
        for(const row of candidates){
          if(cancelled)break;
          const key=job+":"+row.index;
          if(archived.current.has(key))continue;
          try{
            await request(API,{action:"import",id:job,index:row.index});
            archived.current.add(key);saved++;
          }catch{failed++;}
          if(!cancelled)setArchive({saved,failed,total:candidates.length,running:true});
        }
      }finally{
        archiveInFlight.current=false;
        if(!cancelled)setArchive({saved,failed,total:candidates.length,running:false});
      }
    };
    void run();
    return()=>{cancelled=true;};
  // The stable candidate signature prevents every polling refresh from restarting the batch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[job,status,archiveKey,retryArchive]);
  const running=status==="running"||status==="queued";
  const workbooks=rows.filter(r=>["DOWNLOADED","SKIPPED"].includes(r.status)).length;
  const reused=rows.filter(r=>r.status==="ARCHIVED_CLOSED").length;
  const unknown=rows.filter(r=>r.delivery&&(!r.lifecycle||r.lifecycle==="Unknown")).length;
  const failures=rows.filter(r=>["FAILED","STORE_FAILED","NOT_FOUND","NOT_FOUND_ALL"].includes(r.status));
  const allResults=rows.filter(r=>r.delivery);
  const resultList=allResults.filter(r=>lifecycleFilter==="all"||
    (lifecycleFilter==="active"?["Open","Suspended"].includes(r.lifecycle):
    lifecycleFilter==="Unknown"?(!r.lifecycle||r.lifecycle==="Unknown"):r.lifecycle===lifecycleFilter));
  const resultById=new Map(resultList.map(r=>[String(r.index),r]));
  const gridRows:GridRow[]=resultList.map(r=>({id:String(r.index),cells:{
    delivery:{text:r.delivery},store:{text:choices.find(s=>s.key===r.store)?.name||r.store},
    supplier:{text:r.supplier||""},date:{text:r.date},dispatch:{text:r.dispatch||""},
    lifecycle:{text:r.lifecycle||"Unknown"},status:{text:labelStatus(r.status)},items:{text:r.available?"View items":""},
    excel:{text:r.available?"Download":""},invoice:{text:r.available?"Upload PDF / photo":""}
  }}));
  const previewColumns:GridColumn[]=preview?.headers.map((h,i)=>({
    key:String(i),label:h||"Column "+(i+1),
    kind:/margin|quantity|qty|cost|price|value|amount|discount|vat|weight/i.test(h)&&!/code|barcode|name|description/i.test(h)?"number":"text"
  }))??[];
  const previewRows:GridRow[]=preview?.rows.map(r=>({id:String(r.row),cells:Object.fromEntries(r.values.map((v,i)=>[String(i),{text:v??""}]))}))??[];
  return <section id="nebula-download" className="scroll-mt-24 space-y-5">
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h2 className="text-xl font-semibold text-slate-900">Nebula delivery downloads</h2>
          <p className="mt-1 text-sm text-slate-500">Download delivery workbooks, review items and attach invoices.</p></div>
        <button type="button" className={secondary} onClick={()=>setFiltersOpen(v=>!v)} aria-expanded={filtersOpen}>{filtersOpen?"Hide filters":"Download filters"}</button>
      </div>
      {filtersOpen&&<div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-4">
        <div className="min-w-0 space-y-2">
          <label className="text-sm font-semibold text-slate-700">Stores</label>
          <div className="grid grid-cols-2 gap-1.5">
            {choices.map(s=><label key={s.key} className={"flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-2 text-xs "+(stores.includes(s.key)?"border-emerald-300 bg-emerald-50 text-emerald-900":"border-slate-200 bg-white text-slate-700")}><input type="checkbox" className="accent-emerald-700" checked={stores.includes(s.key)} onChange={e=>setStores(prev=>e.target.checked?[...prev,s.key]:prev.filter(x=>x!==s.key))}/><span className="truncate" title={s.name}>{s.name}</span></label>)}
          </div>
          <button type="button" className="text-sm font-medium text-emerald-800 underline-offset-2 hover:underline" onClick={()=>setStores(stores.length===choices.length?[]:choices.map(s=>s.key))}>{stores.length===choices.length?"Clear stores":"Select all stores"}</button>
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor="nebula-supplier-search" className="text-sm font-semibold text-slate-700">Suppliers <span className="font-normal text-slate-500">({suppliers.length||"All"})</span></label>
          <input id="nebula-supplier-search" className={field+" w-full"} value={supplierQuery} onChange={e=>setSupplierQuery(e.target.value)} placeholder="Find supplier"/>
          <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-200 p-1">
            {catalogue.filter(s=>s.toLowerCase().includes(supplierQuery.toLowerCase())).map(s=><label key={s} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-slate-50"><input type="checkbox" className="accent-emerald-700" checked={suppliers.includes(s)} onChange={e=>setSuppliers(prev=>e.target.checked?[...prev,s]:prev.filter(x=>x!==s))}/><span>{s}</span></label>)}
          </div>
          <button type="button" className="text-sm font-medium text-emerald-800 hover:underline" onClick={()=>setSuppliers([])}>All suppliers</button>
        </div>
        <div className="min-w-0 space-y-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">From<input type="date" value={start} onChange={e=>setStart(e.target.value)} className={field+" w-full font-normal"}/></label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">To<input type="date" value={end} onChange={e=>setEnd(e.target.value)} className={field+" w-full font-normal"}/></label>
        </div>
        <div className="min-w-0 space-y-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">Delivery numbers <span className="sr-only">(optional)</span><input className={field+" w-full font-normal"} value={delivery} onChange={e=>setDelivery(e.target.value)} placeholder="Optional: 14566, 14563"/></label>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="accent-emerald-700" checked={dry} onChange={e=>setDry(e.target.checked)}/> Preview only</label>
          <button type="button" className={button+" w-full"} disabled={busy||archive.running||running||!ready||!stores.length||!start||!end||start>end} onClick={launch}>{running?"Downloading…":"Download deliveries"}</button>
        </div>
      </div>}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold text-slate-900">Downloaded deliveries</h3><p className="mt-0.5 text-sm text-slate-500">Click a row to open its delivery workspace, or upload invoice evidence directly.</p></div>
        <button type="button" className={secondary} onClick={()=>refresh().catch(e=>setError(e.message))}>Refresh history</button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2 text-sm">
        <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2"><span className="font-medium text-slate-700">Run history</span><select className={field+" min-w-0 flex-1"} value={job} disabled={busy||archive.running} onChange={e=>{setJob(e.target.value);setRows([]);setStatus("");setLifecycleFilter("active");setArchive({saved:0,failed:0,total:0,running:false});setSelected(null);setPreview(null);}}>
          <option value="">Select a run</option>{jobs.map(j=><option key={j.id} value={j.id}>{formatDate(j.start)} – {formatDate(j.end)} · {j.stores.join(", ")} · {labelStatus(j.id===job&&status?status:j.status)}</option>)}
        </select></label>
        <span role="status" className={"rounded px-2 py-1 text-xs font-semibold "+statusClass(status)}>{job?labelStatus(status||"loading"):"No run"}</span>
        <span className="font-medium text-slate-700">{workbooks} workbooks</span>
        <span className="font-medium text-emerald-800">{reused} already archived</span>
        <span className={failures.length?"font-medium text-amber-800":"text-slate-600"}>{failures.length} errors</span>
      </div>
      {running&&<p role="status" className="mb-2 rounded bg-sky-50 p-2 text-sm text-sky-900">Searching and downloading deliveries. Results appear as each workbook is saved.</p>}
      {unknown>0&&<p className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-900">{unknown} unverified deliveries. <button type="button" className="font-semibold underline" onClick={()=>setLifecycleFilter("Unknown")}>View unverified deliveries</button>. They are excluded from confirmed ordering history.</p>}
      {opening!==null&&<p role="status" className="mb-2 text-sm font-medium text-emerald-800">Opening delivery…</p>}
      {error&&<p role="alert" className="mb-2 rounded bg-amber-50 p-2 text-sm text-amber-900">{error}</p>}
      {failures.filter(r=>!r.delivery).length>0&&<div role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{failures.filter(r=>!r.delivery).map(r=><div key={r.index}>{r.store}: {labelStatus(r.status)}</div>)}</div>}
      {selected&&preview&&<div ref={previewRef} className="mt-4 scroll-mt-24 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Delivery {selected.delivery} · {selected.supplier}</h3><p className="text-xs text-slate-600">{preview.total} item rows · Margin below 20% highlighted</p></div><button type="button" className={secondary} onClick={()=>{setSelected(null);setPreview(null);}}>Close items</button></div>
        <WorkbookGrid key={job+":"+selected.index+":"+(preview.rows[0]?.row??0)} title="Delivery items" columns={previewColumns} rows={previewRows} compact canExport scopeLabel="Current item page"
          renderCell={(row,column)=>{
            const value=row.cells[column.key]?.text??"";
            if(column.label==="Delivery New Margin"&&value!==""&&Number.isFinite(Number(value))&&Number(value)<20)
              return <span className="rounded bg-red-100 px-1.5 py-0.5 font-semibold text-red-800">{value}</span>;
            return undefined;
          }}/>
        <div className="mt-3 flex items-center gap-2"><button type="button" className={secondary} disabled={busy||preview.rows[0]?.row===2} onClick={()=>view(selected,Math.max(0,(preview.rows[0]?.row??2)-51))}>Previous items</button><button type="button" className={secondary} disabled={busy||!preview.rows.length||(preview.rows.at(-1)?.row??0)>=preview.total+1} onClick={()=>view(selected,preview.rows.at(-1)?.row)}>Next items</button></div>
      </div>}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm font-medium">Delivery status
          <select className={field} value={lifecycleFilter} onChange={e=>setLifecycleFilter(e.target.value)}>
            <option value="active">Open + Suspended</option><option value="Open">Open</option><option value="Suspended">Suspended</option>
            <option value="Closed">Closed</option><option value="Unknown">Unknown / unverified</option><option value="Cancelled">Cancelled</option><option value="Deleted">Deleted</option><option value="all">All statuses</option>
          </select>
        </label>
        <span className="text-xs text-slate-600">{allResults.filter(r=>r.lifecycle==="Closed").length} closed · {allResults.filter(r=>!r.lifecycle||r.lifecycle==="Unknown").length} unverified</span>
        {archive.total>0&&<span role="status" className="text-xs text-slate-600">Archived {archive.saved}/{archive.total}{archive.running?" · Saving…":""}{archive.failed?" · "+archive.failed+" need review":""}</span>}
        {archive.failed>0&&!archive.running&&<button type="button" className={smallAction} onClick={()=>setRetryArchive(x=>x+1)}>Retry archive</button>}
      </div>
      <div className="mt-3 min-w-0">
        <WorkbookGrid key={job} title="Delivery results" columns={deliveryColumns} rows={gridRows} compact canExport scopeLabel="Selected download run" requiredColumns={["dispatch","delivery","lifecycle"]} rowTone={row=>resultById.get(row.id)?.lifecycle==="Closed"?"green":undefined}
          canOpenRow={row=>!busy&&!archive.running&&Boolean(resultById.get(row.id)?.available)}
          onRowOpen={row=>{const r=resultById.get(row.id);if(r)void openDelivery(r);}}
          renderCell={(row,column)=>{
            const r=resultById.get(row.id);
            if(!r)return undefined;
            if(column.key==="dispatch")return r.dispatch?.trim()?<span className="font-medium tabular-nums">{r.dispatch}</span>:<span className="text-xs text-amber-800">Not supplied</span>;
            if(column.key==="delivery"&&r.available)return <button type="button" disabled={busy||archive.running} className="font-semibold text-emerald-800 underline underline-offset-2 disabled:opacity-50" onClick={()=>openDelivery(r)}>{r.delivery}</button>;
            if(column.key==="date")return formatDate(r.date);
            if(column.key==="lifecycle")return <span className={"rounded px-1.5 py-0.5 text-xs font-semibold "+(r.lifecycle==="Closed"?"bg-green-200 text-green-950":r.lifecycle==="Open"?"bg-sky-100 text-sky-900":r.lifecycle==="Suspended"?"bg-amber-100 text-amber-900":"bg-slate-200 text-slate-700")}>{r.lifecycle||"Unknown"}</span>;
            if(column.key==="status"&&r.status==="ARCHIVED_CLOSED")return <span className="rounded bg-green-200 px-1.5 py-0.5 text-xs font-semibold text-green-950">Already archived</span>;
            if(column.key==="status")return <span className={"rounded px-1.5 py-0.5 text-xs font-medium "+statusClass(r.status)}>{labelStatus(r.status)}</span>;
            if(!r.available)return undefined;
            if(column.key==="items")return <button type="button" className={smallAction} disabled={busy} onClick={()=>view(r)}>View items</button>;
            if(column.key==="excel")return <a className={smallAction} href={API+"?id="+job+"&index="+r.index+"&download=1"}>Download</a>;
            if(column.key==="invoice")return <button type="button" disabled={busy||archive.running} className={primaryAction} onClick={()=>openDelivery(r,"invoice")}>Upload PDF / photo</button>;
            return undefined;
          }}/>
      </div>

    </div>
  </section>;
}
