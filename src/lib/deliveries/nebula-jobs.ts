import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, readdir, mkdir, rename, writeFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const nebulaEnabled = () => process.env.MRMS_NEBULA_DELIVERY_ENABLED === "1" && Boolean(process.env.MRMS_NEBULA_DELIVERY_DIR);
const root = () => {
  const dir = process.env.MRMS_NEBULA_DELIVERY_DIR;
  if (!dir || !path.isAbsolute(dir)) throw new Error("Nebula job directory not configured");
  return dir;
};
const readJson = async (file: string) => JSON.parse(await readFile(file, "utf8")) as unknown;
const storeConfig = z.record(z.string(), z.object({name:z.string(),url:z.string()}));
const suppliersSchema = z.array(z.object({name:z.string()}));
const closedRecord = z.object({id:z.string().regex(/^[1-9][0-9]{0,18}$/),supplier:z.string(),date:z.string(),dispatch:z.string(),verifiedAt:z.string().optional(),verifiedJob:z.string().optional()});
export type ClosedRecord=z.infer<typeof closedRecord>;
const jobSchema = z.object({
  owner:z.string(), stores:z.array(z.string()), storeIds:z.record(z.string(),z.number().int().positive()),
  start:z.string(),end:z.string(),suppliers:z.array(z.string()),deliveryIds:z.array(z.string()),
  dryRun:z.boolean(),created:z.string(),closedByStore:z.record(z.string(),z.record(z.string(),closedRecord)).optional(),
});
export type Job = z.infer<typeof jobSchema>;
export type Shop = {id:number;name:string;code:string};
export async function nebulaChoices(stores:Shop[]) {
  const config = storeConfig.parse(await readJson(path.join(root(),"stores.json")));
  const suppliers = suppliersSchema.parse(await readJson(path.join(root(),"suppliers.json")));
  const available = Object.entries(config).flatMap(([key,value]) => {
    const matches = stores.filter(s=>s.code.toUpperCase()===key.toUpperCase() || s.name.toLowerCase()===value.name.toLowerCase());
    return matches.length===1 ? [{key,id:matches[0].id,name:matches[0].name}] : [];
  });
  return {stores:available,suppliers:suppliers.map(s=>s.name)};
}
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{
  const d = new Date(s+"T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s;
});
export const startSchema = z.object({
  action:z.literal("start"), stores:z.array(z.string()).min(1).max(7),
  suppliers:z.array(z.string()).max(100),deliveryIds:z.array(z.string().regex(/^\d{1,20}$/)).max(100),
  start:day,end:day,dryRun:z.boolean(),
}).strict().refine(v=>v.start<=v.end && Date.parse(v.end)-Date.parse(v.start)<=30*86400000,"Choose at most 31 days");
export async function queueJob(input:z.infer<typeof startSchema>, owner:string, stores:Shop[], archived:Record<number,Record<string,ClosedRecord>>={}) {
  const choices = await nebulaChoices(stores);
  const keys = [...new Set(input.stores)];
  const storeIds:Record<string,number> = {};
  for (const key of keys) {
    const found = choices.stores.find(s=>s.key===key);
    if (!found) throw new Error("Store not permitted");
    storeIds[key]=found.id;
  }
  if (input.suppliers.some(s=>!choices.suppliers.includes(s))) throw new Error("Supplier unavailable");
  const jobs = path.join(root(),"jobs");
  await mkdir(jobs,{recursive:true,mode:0o700});
  const id = randomUUID().replace(/-/g,"");
  const dir=path.join(jobs,id);
  await mkdir(dir,{mode:0o700});
  const closedByStore=Object.fromEntries(keys.map(key=>[key,archived[storeIds[key]]??{}]));
  const spec:Job={owner,stores:keys,storeIds,closedByStore,start:input.start,end:input.end,suppliers:[...new Set(input.suppliers)],deliveryIds:[...new Set(input.deliveryIds)],dryRun:input.dryRun,created:new Date().toISOString()};
  await writeFile(path.join(dir,"request.tmp"),JSON.stringify(spec),{mode:0o600,flag:"wx"});
  await writeFile(path.join(dir,"state.json"),JSON.stringify({status:"queued"}),{mode:0o600,flag:"wx"});
  await rename(path.join(dir,"request.tmp"),path.join(dir,"request.json"));
  return id;
}
const states=z.object({status:z.enum(["queued","running","completed","partial","failed","interrupted"])});
export async function jobFor(id:string,owner:string,stores:Shop[]) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Unknown job");
  const dir=path.join(root(),"jobs",id);
  const job=jobSchema.parse(await readJson(path.join(dir,"request.json")));
  if (job.owner!==owner || Object.values(job.storeIds).some(n=>!stores.some(s=>s.id===n))) throw new Error("Unknown job");
  const {status}=states.parse(await readJson(path.join(dir,"state.json")));
  return {dir,job,status,id};
}
// CSV quoted fields and CRLF from the supplied downloader.
export function parseManifest(text:string):string[][] {
  const rows:string[][]=[]; let row:string[]=[], value="", quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else quoted=false;}else value+=c;}
    else if(c==='"' && value==="") quoted=true;
    else if(c===","){row.push(value);value="";}
    else if(c==="\n"){row.push(value.replace(/\r$/,""));rows.push(row);row=[];value="";}
    else value+=c;
  }
  // Ignore incomplete final row while the worker is writing.
  return rows;
}
export async function resultRows(result:Awaited<ReturnType<typeof jobFor>>) {
  const file=path.join(result.dir,"Deliveries","delivery_manifest.csv");
  let rows:string[][];
  try {
    if((await stat(file)).size>8*1024*1024) throw new Error("Manifest exceeds limit");
    rows=parseManifest(await readFile(file,"utf8"));
  } catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT") return [];throw e;}
  const expected=["store","supplier","delivery_date","delivery_no","dispatch_no","status","file","message"];
  const header=rows.shift();
  const legacy=JSON.stringify(header)===JSON.stringify(expected);
  if(!legacy&&JSON.stringify(header)!==JSON.stringify([...expected,"lifecycle","observed_at"])) return [];
  return rows.flatMap((r,index)=>{
    if(r.length!==(legacy?8:10)||!result.job.stores.includes(r[0])) return [];
    const lifecycle=["Open","Suspended","Closed","Cancelled","Deleted"].includes(r[8])?r[8]:"Unknown";
    const observedAt=r[9]&&Number.isFinite(Date.parse(r[9]))?new Date(r[9]).toISOString():null;
    return [{index,store:r[0],supplier:r[1],date:r[2],delivery:r[3],dispatch:r[4],status:r[5],file:r[6],lifecycle,observedAt}];
  });
}
export async function originalFile(result:Awaited<ReturnType<typeof jobFor>>,index:number) {
  if(!["running","completed","partial"].includes(result.status)||result.job.dryRun) throw new Error("Run not ready");
  const record=(await resultRows(result)).find(r=>r.index===index);
  if(!record||!["DOWNLOADED","SKIPPED"].includes(record.status)||!record.file.toLowerCase().endsWith(".xlsx")) throw new Error("No verified workbook");
  const dir=await realpath(path.join(result.dir,"Deliveries")), file=await realpath(record.file);
  if(!file.startsWith(dir+path.sep)||!(await stat(file)).isFile()||(await stat(file)).size>4*1024*1024) throw new Error("Invalid workbook");
  return {record,bytes:await readFile(file),name:path.basename(file)};
}
export async function jobHistory(owner:string,stores:Shop[]) {
  const jobs=path.join(root(),"jobs");
  let entries:string[];
  try{entries=await readdir(jobs);}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e;}
  const list=await Promise.all(entries.filter(s=>/^[a-f0-9]{32}$/.test(s)).map(id=>jobFor(id,owner,stores).catch(()=>null)));
  return list.filter(x=>x!==null).sort((a,b)=>b.job.created.localeCompare(a.job.created)).slice(0,25).map(x=>({id:x.id,status:x.status,created:x.job.created,start:x.job.start,end:x.job.end,stores:x.job.stores,dryRun:x.job.dryRun}));
}


// A verified source observation is a fence, not an imported workbook or a
// claim. Reuse requires the DB lifecycle event to cover the latest fence.
// Old manifests survive when users leave the page (even failed downloads);
// the worker's atomic hold records cover interrupted detail downloads.
export type LifecycleFence={store_id:number;delivery:string;observed_at:string;job_id:string|null;lifecycle:string};
export type LifecycleFences={available:boolean;rows:LifecycleFence[]};
const MAX_FENCE_BYTES=64*1024*1024;
export async function observedLifecycleFences():Promise<LifecycleFences>{
  const configured=process.env.MRMS_NEBULA_DELIVERY_DIR;
  // With no source storage, withhold Nebula-derived history, not ordinary
  // manual imports. An old Nebula import cannot establish current lifecycle.
  if(!configured)return {available:false,rows:[]};
  const latest=new Map<string,LifecycleFence>();let bytes=0;
  const add=(store_id:number,delivery:string,raw:string,job_id:string|null,lifecycle:string)=>{
    if(!Number.isSafeInteger(store_id)||store_id<1||!/^\d{1,20}$/.test(delivery))throw Error("Invalid observed identity");
    const timestamp=Date.parse(raw);if(!Number.isFinite(timestamp))throw Error("Invalid observation time");
    const observed_at=new Date(timestamp).toISOString(), key=store_id+":"+delivery, old=latest.get(key);
    if(!old||old.observed_at<observed_at)latest.set(key,{store_id,delivery,observed_at,job_id,lifecycle});
    else if(old.observed_at===observed_at&&(old.job_id!==job_id||old.lifecycle!==lifecycle))
      latest.set(key,{store_id,delivery,observed_at,job_id:null,lifecycle:"Unknown"});
  };
  const entries=async(dir:string)=>{
    try{return await readdir(dir,{withFileTypes:true});}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e;}
  };
  const read=async(file:string,max=8*1024*1024)=>{
    const info=await stat(file);bytes+=info.size;
    if(!info.isFile()||info.size>max||bytes>MAX_FENCE_BYTES)throw Error("Lifecycle evidence exceeds readable limit");
    return await readFile(file,"utf8");
  };
  try{
    const base=root();
    // If storage itself is unavailable, fail closed for Nebula history.
    if(!(await stat(base)).isDirectory())throw Error("No lifecycle storage");
    const jobs=await entries(path.join(base,"jobs"));
    if(jobs.length>5000)throw Error("Too many lifecycle jobs");
    const expected=["store","supplier","delivery_date","delivery_no","dispatch_no","status","file","message"];
    for(const entry of jobs){
      if(!entry.isDirectory()||!/^[a-f0-9]{32}$/.test(entry.name))continue;
      const dir=path.join(base,"jobs",entry.name);
      let raw:string;
      try{raw=await read(path.join(dir,"Deliveries","delivery_manifest.csv"));}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")continue;throw e;}
      const job=jobSchema.parse(JSON.parse(await read(path.join(dir,"request.json"))));
      if(job.dryRun)continue;
      const rows=parseManifest(raw),header=rows.shift();
      // Legacy manifests never carried independently observed lifecycle.
      if(JSON.stringify(header)===JSON.stringify(expected))continue;
      if(JSON.stringify(header)!==JSON.stringify([...expected,"lifecycle","observed_at"]))throw Error("Invalid lifecycle manifest");
      for(const r of rows){
        if(r.length!==10)throw Error("Malformed lifecycle row");
        if(!r[9])continue; // no source observation, e.g. not found
        if(!job.stores.includes(r[0])||!job.storeIds[r[0]])throw Error("Unscoped lifecycle row");
        if(r[5]==="ARCHIVED_CLOSED"&&r[8]==="Closed"&&job.closedByStore?.[r[0]]?.[r[3]])continue;
        add(job.storeIds[r[0]],r[3],r[9],entry.name,r[8]);
      }
    }
    // Read independent worker holds LAST: a worker may still be writing a
    // workbook or its manifest while a history request runs.
    const holds=path.join(base,"lifecycle-holds");
    for(const shop of await entries(holds)){
      if(!shop.isDirectory()||!/^\d+$/.test(shop.name))continue;
      for(const row of await entries(path.join(holds,shop.name))){
        if(!row.isFile()||!/^\d{1,20}\.json$/.test(row.name))continue;
        const obj=JSON.parse(await read(path.join(holds,shop.name,row.name),1024)) as {observed_at?:unknown;job_id?:unknown;lifecycle?:unknown};
        if(typeof obj.observed_at!=="string")throw Error("Invalid lifecycle hold");
        add(Number(shop.name),row.name.slice(0,-5),obj.observed_at,
          typeof obj.job_id==="string"&&/^[a-f0-9]{32}$/.test(obj.job_id)?obj.job_id:null,
          typeof obj.lifecycle==="string"?obj.lifecycle:"Unknown");
      }
    }
    return {available:true,rows:[...latest.values()]};
  }catch{return {available:false,rows:[]};}
}
export function lifecycleFenceAllows(fences:LifecycleFences,store_id:number,delivery:string,verifiedAt:string,verifiedJob?:string){
  return fences.available&&fences.rows.every(r=>r.store_id!==store_id||r.delivery!==delivery
    ||Date.parse(r.observed_at)<Date.parse(verifiedAt)
    ||(Date.parse(r.observed_at)===Date.parse(verifiedAt)&&r.lifecycle==="Closed"&&r.job_id===verifiedJob));
}
