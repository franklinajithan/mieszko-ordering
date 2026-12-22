import "server-only";
import {sql} from "drizzle-orm";
import {getDb,type Database} from "@/db/client";
import {catalogueStage,validateProposal,validNote,type CatalogueProposal,type CatalogueAction,type Stage} from "./catalogue-followup-model";
type Executor=Pick<Database,"execute">;
export const catalogueFollowupsEnabled=()=>process.env.MRMS_DELIVERY_IMPORT_ENABLED==="1"&&process.env.MRMS_INVOICES_ENABLED==="1"&&process.env.MRMS_CATALOGUE_FOLLOWUPS_ENABLED==="1";
type Original={store_id:number;store:string;supplier:string;delivery:string;day:string;source_name:string;item:string|null;barcode:string|null;description:string|null;supplier_code:string|null;unit_cost:string|null;quantity:string;case_size:string|null;invoice:string|null;can_edit:boolean;can_approve:boolean;can_export:boolean;actor:string};
type Revision={version:number;stage:Stage;proposal:CatalogueProposal;assigned_code:string|null;evidence_ref:string|null;note:string;rescan_import:string|null;rescan_row:number|null;actor:string;at:string};
type Candidate={import_id:string;source_row:number;item:string;barcode:string|null;description:string|null;supplier_code:string|null;cost:string|null;day:string;delivery:string;supplier:string};
async function original(db:Executor,digest:string,id:string,row:number,lock=false):Promise<Original|undefined>{
 const [r]=await db.execute<Original>(sql`
 SELECT i.store_id,s.name AS store,o.supplier_ref AS supplier,o.delivery_ref AS delivery,o.business_date::text AS day,i.original_name AS source_name,
 NULLIF(btrim(o.normalised_values->>'itemCode'),'') AS item,NULLIF(btrim(o.normalised_values->>'barcode'),'') AS barcode,
 NULLIF(btrim(o.normalised_values->>'productName'),'') AS description,NULLIF(btrim(o.normalised_values->>'supplierProductCode'),'') AS supplier_code,
 o.normalised_values->>'unitCost' AS unit_cost,o.delivered_quantity::text AS quantity,o.normalised_values->>'caseSize' AS case_size,o.normalised_values->>'invoiceNumber' AS invoice,
 mrms_identity.store_session_allows(${digest},'delivery','create',i.store_id) AS can_edit,
 mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve,
 (mrms_identity.store_session_allows(${digest},'delivery','export',i.store_id) AND mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id)) AS can_export,session.user_id::text AS actor
 FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id JOIN public.stores s ON s.id=i.store_id
 JOIN mrms_identity.sessions session ON session.token_digest=${digest}
 WHERE i.id=${id} AND o.source_row=${row} AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
 AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id) ${lock?sql`FOR UPDATE OF o`:sql``}`);
 return r;
}
async function history(db:Executor,id:string,row:number):Promise<Revision[]>{
 return Array.from(await db.execute<Revision>(sql`
 SELECT f.version,f.stage,f.proposal,f.assigned_code,f.evidence_ref,f.note,f.rescan_import::text,f.rescan_row,u.display_name AS actor,f.recorded_at::text AS at
 FROM mrms_delivery.catalogue_followups f JOIN mrms_identity.users u ON u.id=f.actor
 WHERE f.import_id=${id} AND f.source_row=${row} ORDER BY version DESC LIMIT 101`));
}
async function latestImport(db:Executor,s:Original){
 const [latest]=await db.execute<{id:string}>(sql`SELECT max(o.import_id)::text AS id FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id
 WHERE i.store_id=${s.store_id} AND o.supplier_ref=${s.supplier} AND o.delivery_ref=${s.delivery} AND o.business_date=${s.day}::date`);
 return latest?.id??null;
}
export async function catalogueFollowupView(digest:string,id:string,row:number){
 const db=getDb(),s=await original(db,digest,id,row);if(!s)return undefined;
 const revisions=await history(db,id,row),current=revisions[0],latest=await latestImport(db,s);
 const barcode=current?.proposal.barcode??s.barcode,code=current?.proposal.supplierCode??s.supplier_code;
 const candidates:Candidate[]=Array.from(await db.execute<Candidate>(sql`
 SELECT o.import_id::text,o.source_row,o.normalised_values->>'itemCode' AS item,o.normalised_values->>'barcode' AS barcode,o.normalised_values->>'productName' AS description,
 o.normalised_values->>'supplierProductCode' AS supplier_code,o.normalised_values->>'unitCost' AS cost,o.business_date::text AS day,o.delivery_ref AS delivery,o.supplier_ref AS supplier
 FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id
 WHERE i.store_id=${s.store_id} AND NULLIF(btrim(o.normalised_values->>'itemCode'),'') IS NOT NULL
 AND ((${barcode}::text IS NOT NULL AND o.normalised_values->>'barcode'=${barcode}) OR
 (${code}::text IS NOT NULL AND o.supplier_ref=${s.supplier} AND o.normalised_values->>'supplierProductCode'=${code}) OR
 (${s.item}::text IS NOT NULL AND o.normalised_values->>'itemCode'=${s.item}))
 ORDER BY o.business_date DESC,o.import_id DESC,o.source_row LIMIT 50`));
 return {original:s,revisions,current,latest,candidates,stale:current?.stage==="rescan_verified"&&current.rescan_import!==latest};
}
export async function saveCatalogueFollowup(digest:string,id:string,row:number,input:{expected:number;action:CatalogueAction;proposal?:CatalogueProposal;assignedCode?:string;reference?:string;note:string}){
 if(!Number.isSafeInteger(input.expected)||input.expected<0||!validNote(input.note))return "invalid";
 return getDb().transaction(async tx=>{
  const scope=await original(tx,digest,id,row);if(!scope)return "forbidden";
  await tx.execute(sql`SELECT id FROM public.stores WHERE id=${scope.store_id} FOR UPDATE`);
  const s=await original(tx,digest,id,row,true);if(!s)return "forbidden";
  const prior=(await history(tx,id,row))[0],stage=catalogueStage(prior?.stage??null,input.action);
  if((prior?.version??0)!==input.expected||!stage)return "conflict";
  if(input.action==="draft"?!(s.can_edit||s.can_approve):!s.can_approve)return "forbidden";
  const p=input.action==="draft"?input.proposal:prior?.proposal;
  if(!p||!validateProposal(p,input.action==="approve"))return "invalid";
  if(input.action==="approve"&&s.item&&p.classification!=="genuinely_new"&&p.classification!=="additional_barcode"&&p.knownCode!==s.item)return "invalid";
  if(input.action==="approve"){
   const [conflict]=await tx.execute<{blocked:boolean}>(sql`SELECT EXISTS(SELECT 1 FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id
    WHERE i.store_id=${s.store_id} AND o.normalised_values->>'barcode'=${p.barcode}
    AND NULLIF(btrim(o.normalised_values->>'itemCode'),'') IS NOT NULL
    AND (${p.classification}='genuinely_new' OR o.normalised_values->>'itemCode' IS DISTINCT FROM ${p.knownCode})) AS blocked`);
   if(conflict?.blocked)return "blocked";
   if(p.classification==="genuinely_new"){
    const [duplicate]=await tx.execute<{blocked:boolean}>(sql`SELECT EXISTS(SELECT 1 FROM mrms_delivery.catalogue_followups f JOIN mrms_delivery.imports i ON i.id=f.import_id
     WHERE i.store_id=${s.store_id} AND (f.import_id<>${id} OR f.source_row<>${row}) AND f.proposal->>'barcode'=${p.barcode}
     AND f.proposal->>'classification'='genuinely_new' AND f.stage<>'draft'
     AND NOT EXISTS(SELECT 1 FROM mrms_delivery.catalogue_followups n WHERE n.import_id=f.import_id AND n.source_row=f.source_row AND n.version>f.version)) AS blocked`);
    if(duplicate?.blocked)return "blocked";
   }
  }
  let assigned=input.action==="draft"||input.action==="reopen"?null:prior?.assigned_code??null;
  let reference:string|null=null,rescanImport:string|null=null,rescanRow:number|null=null;
  if(input.action==="ho_confirmed"){
   if(!input.assignedCode||!validNote(input.assignedCode,100)||!input.reference||!validNote(input.reference,200))return "invalid";
   if(p.classification!=="genuinely_new"&&input.assignedCode!==p.knownCode)return "invalid";
   assigned=input.assignedCode;reference=input.reference;
  }else if(input.action==="downloaded"||input.action==="download_failed"){
   if(!input.reference||!validNote(input.reference,200))return "invalid";reference=input.reference;
  }else if(input.action==="verify_rescan"){
   const latest=await latestImport(tx,s);
   if(!latest||BigInt(latest)<=BigInt(id)||!assigned||!p.barcode)return "blocked";
   // Check the latest actual import, not a typed assertion. A duplicate/ambiguous barcode cannot prove the exact correction.
   const matches=await tx.execute<{source_row:number;valid:boolean}>(sql`
    SELECT o.source_row,(o.normalised_values->>'itemCode'=${assigned} AND o.normalised_values->>'supplierProductCode'=${p.supplierCode}
    AND (${p.classification}<>'description_correction' OR btrim(o.normalised_values->>'productName')=${p.description}) AND o.delivered_quantity>0) IS TRUE AS valid
    FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id
    WHERE o.import_id=${latest} AND i.store_id=${s.store_id} AND o.supplier_ref=${s.supplier} AND o.delivery_ref=${s.delivery}
    AND o.business_date=${s.day}::date AND o.normalised_values->>'barcode'=${p.barcode}`);
   if(matches.length!==1||!matches[0].valid)return "blocked";
   // A single scan cannot silently close two independent cases for the same logical receipt.
   const [reused]=await tx.execute<{used:boolean}>(sql`SELECT EXISTS(SELECT 1 FROM mrms_delivery.catalogue_followups f
    WHERE f.rescan_import=${latest} AND f.rescan_row=${matches[0].source_row} AND (f.import_id<> ${id} OR f.source_row<>${row})
    AND NOT EXISTS(SELECT 1 FROM mrms_delivery.catalogue_followups n WHERE n.import_id=f.import_id AND n.source_row=f.source_row AND n.version>f.version)) AS used`);
   if(reused?.used)return "blocked";
   rescanImport=latest;rescanRow=matches[0].source_row;
  }
  await tx.execute(sql`INSERT INTO mrms_delivery.catalogue_followups(import_id,source_row,version,stage,proposal,assigned_code,evidence_ref,note,rescan_import,rescan_row,actor)
   VALUES(${id},${row},${input.expected+1},${stage},${JSON.stringify(p)}::jsonb,${assigned},${reference},${input.note},${rescanImport},${rescanRow},${s.actor})`);
  return "saved";
 });
}

type QueueRow={import_id:string;source_row:number;store:string;supplier:string;delivery:string;day:string;stage:Stage;classification:string;description:string|null;barcode:string|null;assigned_code:string|null;version:number;actor:string;at:string;stale:boolean};
export async function catalogueFollowupQueue(digest:string,store:number|null,active:boolean,after:string|null):Promise<QueueRow[]>{
 return Array.from(await getDb().execute<QueueRow>(sql`
 WITH allowed AS MATERIALIZED (
  SELECT i.id,i.store_id,s.name FROM mrms_delivery.imports i JOIN public.stores s ON s.id=i.store_id
  WHERE (${store}::int IS NULL OR i.store_id=${store}::int) AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
  AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 ), current AS (
  SELECT DISTINCT ON(f.import_id,f.source_row) f.*,a.name AS store,a.store_id
  FROM allowed a JOIN mrms_delivery.catalogue_followups f ON f.import_id=a.id
  ORDER BY f.import_id,f.source_row,f.version DESC
 ), classified AS (
  SELECT c.import_id::text,c.source_row,c.store,o.supplier_ref AS supplier,o.delivery_ref AS delivery,o.business_date::text AS day,c.stage,
   c.proposal->>'classification' AS classification,c.proposal->>'description' AS description,c.proposal->>'barcode' AS barcode,c.assigned_code,c.version,u.display_name AS actor,c.recorded_at::text AS at,
   (c.stage='rescan_verified' AND EXISTS(SELECT 1 FROM mrms_delivery.observations n JOIN mrms_delivery.imports i ON i.id=n.import_id
   WHERE i.store_id=c.store_id AND n.supplier_ref=o.supplier_ref AND n.delivery_ref=o.delivery_ref AND n.business_date=o.business_date AND n.import_id>c.rescan_import)) AS stale
  FROM current c JOIN mrms_delivery.observations o ON o.import_id=c.import_id AND o.source_row=c.source_row JOIN mrms_identity.users u ON u.id=c.actor
 )
 SELECT * FROM classified WHERE (NOT ${active} OR stage<>'rescan_verified' OR stale)
 AND (${after}::text IS NULL OR (import_id::bigint,source_row)>(split_part(${after??"0:0"},':',1)::bigint,split_part(${after??"0:0"},':',2)::int))
 ORDER BY import_id::bigint,source_row LIMIT 51`));
}


export async function catalogueFollowupStatuses(digest:string,id:string):Promise<{row:number;stage:Stage;stale:boolean}[]>{
 return Array.from(await getDb().execute<{row:number;stage:Stage;stale:boolean}>(sql`
 WITH scoped AS (SELECT i.id,i.store_id FROM mrms_delivery.imports i WHERE i.id=${id}
  AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
  AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)),
 current AS(SELECT DISTINCT ON(f.source_row) f.*,s.store_id FROM scoped s JOIN mrms_delivery.catalogue_followups f ON f.import_id=s.id ORDER BY f.source_row,f.version DESC)
 SELECT c.source_row AS row,c.stage,(c.stage='rescan_verified' AND EXISTS(SELECT 1 FROM mrms_delivery.observations n JOIN mrms_delivery.imports i ON i.id=n.import_id
 WHERE i.store_id=c.store_id AND n.supplier_ref=o.supplier_ref AND n.delivery_ref=o.delivery_ref AND n.business_date=o.business_date AND n.import_id>c.rescan_import)) AS stale
 FROM current c JOIN mrms_delivery.observations o ON o.import_id=c.import_id AND o.source_row=c.source_row`));
}

