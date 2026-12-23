"use client";
import { useEffect, useRef, useState } from "react";

type Choice={key:string;id:number;name:string};
type Job={id:string;status:string;created:string;start:string;end:string;stores:string[];dryRun:boolean};
type Result={index:number;store:string;supplier:string;date:string;delivery:string;dispatch:string;status:string;available:boolean};
type Preview={headers:string[];rows:{row:number;values:string[]}[];total:number};
const API="/api/delivery-imports/nebula";
const field="min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100";
const button="inline-flex min-h-9 items-center justify-center rounded-lg bg-emerald-800 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50";
const secondary="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50";
const PAGE_SIZE=12;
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
  const [imported,setImported]=useState<Record<number,{deliveryUrl:string;invoiceUrl:string;outcome:string}>>({});
  const [query,setQuery]=useState("");
  const [supplierQuery,setSupplierQuery]=useState("");
  const [filter,setFilter]=useState("all"),[page,setPage]=useState(0);
  const [filtersOpen,setFiltersOpen]=useState(true);
  const previewRef=useRef<HTMLDivElement>(null);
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
      setJob(result.id);setRows([]);setStatus("queued");setPage(0);setFilter("all");setQuery("");setFiltersOpen(false);setSelected(null);setPreview(null);setImported({});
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
  const workbooks=rows.filter(r=>["DOWNLOADED","SKIPPED"].includes(r.status)).length;
  const failures=rows.filter(r=>["FAILED","STORE_FAILED","NOT_FOUND"].includes(r.status));
  const matches=rows.filter(r=>r.delivery).filter(r=>[r.store,r.supplier,r.delivery,r.dispatch,r.status].some(v=>(v??"").toLowerCase().includes(query.toLowerCase())));
  const resultList=matches.filter(r=>filter==="all"||filter==="downloaded"&&["DOWNLOADED","SKIPPED"].includes(r.status)||filter==="imported"&&Boolean(imported[r.index])||filter==="errors"&&failures.includes(r));
  const pages=Math.max(1,Math.ceil(resultList.length/PAGE_SIZE));
  const currentPage=Math.min(page,pages-1);
  const shown=resultList.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE);
  return <section id="nebula-download" className="scroll-mt-24 space-y-5">
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div><h2 className="text-xl font-semibold text-slate-900">Nebula delivery downloads</h2>
          <p className="mt-1 text-sm text-slate-500">Download delivery workbooks, review items and attach invoices.</p></div>
        <button type="button" className={secondary} onClick={()=>setFiltersOpen(v=>!v)} aria-expanded={filtersOpen}>{filtersOpen?"Hide filters":"Download filters"}</button>
      </div>
      {error&&<p role="alert" className="mx-5 mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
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
          <button type="button" className={button+" w-full"} disabled={busy||running||!ready||!stores.length||!start||!end||start>end} onClick={launch}>{running?"Downloading…":"Download deliveries"}</button>
        </div>
      </div>}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold text-slate-900">Downloaded deliveries</h3><p className="mt-0.5 text-sm text-slate-500">Review the selected run and prepare invoice evidence.</p></div>
        <button type="button" className={secondary} onClick={()=>refresh().catch(e=>setError(e.message))}>Refresh history</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="text-xs font-medium text-slate-500">Run status</p><p role="status" className={"mt-1 inline-flex rounded-full px-2.5 py-1 text-sm font-semibold "+statusClass(status)}>{job?labelStatus(status||"loading"):"No run"}</p></div>
        <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs font-medium text-emerald-800">Workbooks</p><p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-900">{workbooks}</p></div>
        <div className={"rounded-lg border p-3 "+(failures.length?"border-amber-200 bg-amber-50":"border-slate-200 bg-slate-50")}><p className="text-xs font-medium text-slate-600">Errors</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{failures.length}</p></div>
      </div>
      <div className="mt-4 grid gap-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]">
        <label className="min-w-0"><span className="sr-only">Run history</span><select className={field+" w-full"} value={job} onChange={e=>{setJob(e.target.value);setRows([]);setStatus("");setSelected(null);setPreview(null);setImported({});setPage(0);setQuery("");setFilter("all");}}>
          <option value="">Select a run</option>{jobs.map(j=><option key={j.id} value={j.id}>{formatDate(j.start)} – {formatDate(j.end)} · {j.stores.join(", ")} · {labelStatus(j.id===job&&status?status:j.status)}</option>)}
        </select></label>
        <input aria-label="Search deliveries" className={field+" w-full"} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="Search supplier, delivery or dispatch"/>
        <select aria-label="Filter delivery status" className={field} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}><option value="all">All deliveries</option><option value="downloaded">Downloaded</option><option value="imported">Imported this session</option><option value="errors">Errors</option></select>
      </div>
      {failures.filter(r=>!r.delivery).length>0&&<div role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{failures.filter(r=>!r.delivery).map(r=><div key={r.index}>{r.store}: {labelStatus(r.status)}</div>)}</div>}
      {selected&&preview&&<div ref={previewRef} className="mt-4 scroll-mt-24 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Delivery {selected.delivery} · {selected.supplier}</h3><p className="text-xs text-slate-600">{preview.total} item rows · Margin below 20% highlighted</p></div><button type="button" className={secondary} onClick={()=>{setSelected(null);setPreview(null);}}>Close items</button></div>
        <div className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
          {preview.rows.map(r=><article key={r.row} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
            <p className="text-xs font-medium text-slate-500">Source row {r.row}</p>
            <p className="my-1 break-words text-sm font-semibold text-slate-900">{r.values[preview.headers.indexOf("Item Name (Long)")]||"Item"}</p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">{preview.headers.map((h,i)=>h==="Item Name (Long)"?null:<div key={h} className="min-w-0"><dt className="text-slate-500">{h}</dt><dd className={"break-words font-medium "+(h==="Delivery New Margin"&&r.values[i]!==""&&Number.isFinite(Number(r.values[i]))&&Number(r.values[i])<20?"rounded bg-red-50 px-1 text-red-800":"text-slate-800")}>{r.values[i]||"—"}</dd></div>)}</dl>
          </article>)}
        </div>
        <div className="mt-3 flex items-center gap-2"><button type="button" className={secondary} disabled={busy||preview.rows[0]?.row===2} onClick={()=>view(selected,Math.max(0,(preview.rows[0]?.row??2)-51))}>Previous items</button><button type="button" className={secondary} disabled={busy||!preview.rows.length||(preview.rows.at(-1)?.row??0)>=preview.total+1} onClick={()=>view(selected,preview.rows.at(-1)?.row)}>Next items</button></div>
      </div>}
      <div className="mt-4 flex items-center justify-between text-xs text-slate-500"><span>{resultList.length} deliveries{query?" matching search":""}</span>{resultList.length>0&&<span>{currentPage*PAGE_SIZE+1}–{Math.min((currentPage+1)*PAGE_SIZE,resultList.length)} of {resultList.length}</span>}</div>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map(r=><article key={r.index} className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-300">
          <div className="flex items-center justify-between gap-2"><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{choices.find(s=>s.key===r.store)?.name||r.store}</span><span className={"rounded-full px-2 py-1 text-xs font-medium "+statusClass(r.status)}>{labelStatus(r.status)}</span></div>
          <h4 className="mt-3 min-h-10 break-words text-sm font-semibold leading-5 text-slate-900">{r.supplier||"Unknown supplier"}</h4>
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm"><div><div className="text-xs text-slate-500">Delivery no.</div><div className="mt-0.5 font-semibold tabular-nums text-slate-900">{r.delivery}</div></div><div><div className="text-xs text-slate-500">Date</div><div className="mt-0.5 font-medium tabular-nums">{formatDate(r.date)}</div></div></div>
          <div className="mb-3 mt-3 min-w-0 border-t border-slate-100 pt-2"><p className="text-xs text-slate-500">Dispatch no.</p><p className="mt-0.5 break-words text-sm font-medium text-slate-800">{r.dispatch||"—"}</p></div>
          {r.available&&<div className="mt-auto grid gap-2"><div className="grid grid-cols-2 gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>view(r)}>View items</button><a className={secondary} href={API+"?id="+job+"&index="+r.index+"&download=1"}>Excel</a></div>
            {imported[r.index]?<div className="grid grid-cols-2 gap-2"><a className={secondary} href={imported[r.index].deliveryUrl}>Open delivery</a><a className={button} href={imported[r.index].invoiceUrl}>Upload invoice</a></div>:<button type="button" disabled={busy} className={button} onClick={()=>openInvoice(r)}>Prepare invoice upload</button>}
          </div>}
        </article>)}
      </div>
      {!resultList.length&&<div className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">{running?"Waiting for verified delivery details…":job?"No deliveries match this run or filter.":"Select a run or download deliveries to get started."}</div>}
      {pages>1&&<div className="mt-4 flex items-center justify-between gap-3"><button className={secondary} disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Previous</button><span className="text-sm text-slate-500">Page {currentPage+1} of {pages}</span><button className={secondary} disabled={currentPage+1>=pages} onClick={()=>setPage(currentPage+1)}>Next</button></div>}
    </div>
  </section>;
}
