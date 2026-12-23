import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { guardApi } from "@/lib/auth/access";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryHistory, deliveryImportsEnabled, deliveryStoreForUpload, saveDeliveryImport, originalDeliveryFile } from "@/lib/deliveries/imports";
import { nebulaEnabled, nebulaChoices, jobHistory, jobFor, queueJob, startSchema, resultRows, originalFile, observedLifecycleFences, lifecycleFenceAllows, type ClosedRecord } from "@/lib/deliveries/nebula-jobs";
import { decodeNebulaWorkbook, nebulaPreview } from "@/lib/deliveries/nebula-workbook";
import { DeliveryInputError } from "@/lib/deliveries/upload";

export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store"};
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
const denied=()=>json({error:"Access denied"},403);
async function context(request:Request){
  if(!nebulaEnabled()||!deliveryImportsEnabled())return null;
  const config=browserAuthConfig();
  if(!config||(request.method==="POST"&&request.headers.get("origin")!==config.origin))return null;
  const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token);
  const account=await readSession(token);
  if(!digest||!account||account.must_change_password||!account.can_manage_users)return null;
  return {digest,account,stores:(await deliveryHistory(digest,null)).stores};
}
const selection=z.object({id:z.string().regex(/^[a-f0-9]{32}$/),index:z.number().int().min(0).max(100000)});
const importSchema=selection.extend({action:z.literal("import")}).strict();
async function readInput(request:Request){
  if(!request.headers.get("content-type")?.startsWith("application/json"))throw new DeliveryInputError("Expected JSON.");
  const reader=request.body?.getReader();
  if(!reader)throw new DeliveryInputError("Empty request.");
  const chunks:Uint8Array[]=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw new DeliveryInputError("Request too large.");}chunks.push(value);}
  try{return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;}catch{throw new DeliveryInputError("Invalid request.");}
}
async function closedArchive(digest:string){
  // The store + delivery number is the source identity, regardless of supplier
  // or date changes. Rank all verified observations before filtering Closed.
  const fences=await observedLifecycleFences();
  const records=await getDb().execute<{store_id:number;delivery:string;id:string;supplier:string;date:string;dispatch:string;verified_at:string;verified_job:string}>(sql`
    WITH latest AS (
      SELECT DISTINCT ON (i.store_id,i.mapping->'nebula'->>'delivery')
        i.store_id,i.mapping->'nebula'->>'delivery' AS delivery,i.id::text AS id,
        i.mapping->'nebula'->>'supplier' AS supplier,i.mapping->'nebula'->>'date' AS date,
        i.mapping->'nebula'->>'dispatch' AS dispatch,e.lifecycle,e.observed_at::text AS verified_at,e.job_id AS verified_job
      FROM mrms_delivery.nebula_lifecycle e JOIN mrms_delivery.imports i ON i.id=e.import_id
      WHERE i.mapping->'nebula'->>'delivery' ~ '^[0-9]{1,20}$'
        AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
        AND mrms_identity.store_session_allows(${digest},'delivery','create',i.store_id)
      ORDER BY i.store_id,i.mapping->'nebula'->>'delivery',e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC
    )
    SELECT store_id,delivery,id,supplier,date,COALESCE(dispatch,'') AS dispatch,verified_at,verified_job
      FROM latest WHERE lifecycle='Closed' AND date IS NOT NULL AND supplier IS NOT NULL
  `);
  const mapped:Record<number,Record<string,ClosedRecord>>={};
  for(const r of records){
    if(!lifecycleFenceAllows(fences,r.store_id,r.delivery,r.verified_at,r.verified_job))continue;
    (mapped[r.store_id]??={})[r.delivery]={id:r.id,supplier:r.supplier,date:r.date,dispatch:r.dispatch,verifiedAt:new Date(r.verified_at).toISOString(),verifiedJob:r.verified_job};
  }
  return mapped;
}
async function archivedLink(result:Awaited<ReturnType<typeof jobFor>>,index:number,digest:string){
  const row=(await resultRows(result)).find(r=>r.index===index);
  if(!row||row.status!=="ARCHIVED_CLOSED"||row.lifecycle!=="Closed")return null;
  const candidate=result.job.closedByStore?.[row.store]?.[row.delivery];
  if(!candidate)return null;
  const current=(await closedArchive(digest))[result.job.storeIds[row.store]]?.[row.delivery];
  if(!current||current.id!==candidate.id)return null;
  const [match]=await getDb().execute<{id:string;row:number}>(sql`
    SELECT i.id::text AS id,min(o.source_row)::int AS row
    FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
    WHERE i.id=${candidate.id} AND i.store_id=${result.job.storeIds[row.store]}
      AND i.mapping->'nebula'->>'delivery'=${row.delivery}
      AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
      AND EXISTS(SELECT 1 FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=i.id AND e.lifecycle='Closed')
    GROUP BY i.id
  `);
  return match??null;
}
export const GET=guardApi(async(request:Request)=>{
  const auth=await context(request);if(!auth)return denied();
  const q=new URL(request.url).searchParams,id=q.get("id");
  try{
    if(!id)return json({...await nebulaChoices(auth.stores),jobs:await jobHistory(auth.account.id,auth.stores)});
    const result=await jobFor(id,auth.account.id,auth.stores);
    if(q.has("index")){
      const parsed=selection.parse({id,index:Number(q.get("index"))});
      const saved=await archivedLink(result,parsed.index,auth.digest);
      const archivedFile=saved?await originalDeliveryFile(auth.digest,saved.id):null;
      const file=archivedFile?{bytes:archivedFile.original_file,name:archivedFile.original_name}:await originalFile(result,parsed.index);
      if(q.get("download")==="1"){
        const name=file.name.replace(/[^a-zA-Z0-9_.-]/g,"_").slice(0,180);
        return new Response(new Uint8Array(file.bytes),{headers:{...headers,"Content-Type":"application/octet-stream","X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="'+name+'"'}});
      }
      const after=Math.max(0,Math.min(10001,Number(q.get("after"))||0));
      return json(await nebulaPreview(file.bytes,Math.floor(after)));
    }
    const all=await resultRows(result);
    const saved=await getDb().execute<{manifest_index:number}>(sql`
      SELECT manifest_index FROM mrms_delivery.nebula_lifecycle WHERE job_id=${result.id}
    `);
    const archived=new Set(saved.map(r=>r.manifest_index));
    const current=all.some(r=>r.status==="ARCHIVED_CLOSED")?await closedArchive(auth.digest):{};
    return json({status:result.status,dryRun:result.job.dryRun,rows:all.map(({file,...row})=>{
      const archive=row.status==="ARCHIVED_CLOSED"&&row.lifecycle==="Closed"&&!!result.job.closedByStore?.[row.store]?.[row.delivery]
        &&current[result.job.storeIds[row.store]]?.[row.delivery]?.id===result.job.closedByStore[row.store][row.delivery].id;
      const stale=row.status==="ARCHIVED_CLOSED"&&!archive;
      return {...row,archived:!stale&&(archived.has(row.index)||archive),
        available:!result.job.dryRun&&["running","completed","partial"].includes(result.status)&&(["DOWNLOADED","SKIPPED"].includes(row.status)||archive),
        ...(stale?{status:"RECHECK_REQUIRED",lifecycle:"Unknown",message:"Saved Closed copy no longer covers the latest source observation. Recheck delivery."}:{})};
    })});
  }catch(error){return json({error:error instanceof DeliveryInputError?error.message:"This run or workbook is unavailable."},400);}
});
export const POST=guardApi(async(request:Request)=>{
  const auth=await context(request);if(!auth)return denied();
  try{
    const body=await readInput(request),start=startSchema.safeParse(body);
    if(start.success){
      const recent=await jobHistory(auth.account.id,auth.stores);
      if(recent.some(x=>x.status==="queued"||x.status==="running"))return json({error:"A download is already queued or running."},409);
      return json({id:await queueJob(start.data,auth.account.id,auth.stores,await closedArchive(auth.digest))},202);
    }
    const selected=importSchema.safeParse(body);
    if(!selected.success)return json({error:"Choose valid shops, dates (up to 31 days), or a downloaded delivery."},400);
    const result=await jobFor(selected.data.id,auth.account.id,auth.stores);
    const archived=await archivedLink(result,selected.data.index,auth.digest);
    if(archived)return json({outcome:"already archived",deliveryUrl:"/deliveries/"+archived.id,invoiceUrl:"/deliveries/"+archived.id+"/invoice-scan/"+archived.row});
    const {record,bytes,name}=await originalFile(result,selected.data.index);
    const store=await deliveryStoreForUpload(auth.digest,result.job.storeIds[record.store]);
    if(!store)return denied();
    const meta={delivery:record.delivery,date:record.date,supplier:record.supplier,dispatch:record.dispatch};
    const parsed=await decodeNebulaWorkbook(bytes,meta,store);
    const outcome=await saveDeliveryImport({digest:auth.digest,store:store.id,name,bytes,mapping:parsed.mapping,rows:parsed.rows});
    if(outcome==="forbidden")return denied();
    const hash=createHash("sha256").update(bytes).digest("hex");
    // A byte-identical file from a different delivery is never implicitly linked.
    const [match]=await getDb().execute<{id:string;row:number}>(sql`
      SELECT i.id::text AS id,min(o.source_row)::int AS row
      FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
      WHERE i.store_id=${store.id} AND i.sha256=${hash}
        AND i.mapping->'nebula'->>'delivery'=${meta.delivery}
        AND i.mapping->'nebula'->>'date'=${meta.date}
        AND i.mapping->'nebula'->>'supplier'=${meta.supplier}
        AND i.mapping->'nebula'->>'dispatch'=${meta.dispatch}
        AND mrms_identity.store_session_allows(${auth.digest},'delivery','view',i.store_id)
      GROUP BY i.id
    `);
    if(!match)return json({error:"Identical workbook already exists without matching verified delivery metadata. Review the existing import before linking."},409);
    if(record.observedAt){
      // A later status can refer to identical workbook bytes. Keep a separate
      // immutable observation instead of mutating existing purchase evidence.
      const [event]=await getDb().execute<{import_id:string}>(sql`
        WITH saved AS (
          INSERT INTO mrms_delivery.nebula_lifecycle(job_id,manifest_index,import_id,lifecycle,observed_at)
          SELECT ${result.id},${selected.data.index},i.id,${record.lifecycle},${record.observedAt}::timestamptz
          FROM mrms_delivery.imports i WHERE i.id=${match.id}
            AND mrms_identity.store_session_allows(${auth.digest},'delivery','create',i.store_id)
          ON CONFLICT(job_id,manifest_index) DO NOTHING RETURNING import_id
        )
        SELECT import_id::text FROM saved
        UNION ALL
        SELECT import_id::text FROM mrms_delivery.nebula_lifecycle
          WHERE job_id=${result.id} AND manifest_index=${selected.data.index}
        LIMIT 1
      `);
      if(!event||event.import_id!==match.id)return json({error:"Lifecycle observation could not be recorded safely."},409);
    }
    return json({outcome,deliveryUrl:"/deliveries/"+match.id,invoiceUrl:"/deliveries/"+match.id+"/invoice-scan/"+match.row});
  }catch(error){return json({error:error instanceof DeliveryInputError?error.message:"Download or import could not be completed. Review server configuration and run history."},400);}
});
