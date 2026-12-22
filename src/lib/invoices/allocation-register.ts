import "server-only";
import Decimal from "decimal.js";
import {sql} from "drizzle-orm";
import {getDb,type Database} from "@/db/client";
import {invoicesEnabled} from "./register";
import {reviewLineAllocations,type AllocationLine} from "./line-allocation";
const D=Decimal.clone({precision:60});
export const allocationsEnabled=()=>invoicesEnabled()&&process.env.MRMS_LINE_ALLOCATIONS_ENABLED==="1";
export type Edge={invoiceRow:number;importId:string;receiptRow:number;quantity:string};
type InvoiceLine={row:number;item:string;quantity:string;cost:string};
type Receipt={importId:string;row:number;item:string;quantity:string;available:string;delivery:string;day:string;blocked:boolean;reportedCost:string|null};
type Revision={version:number;status:"draft"|"approved";review_version:number;note:string;actor:string;recorded_at:string;links:string};
type Header={store_id:number;supplier_ref:string;invoice_ref:string;review_version:number;can_approve:boolean;can_export:boolean;actor:string};
type Executor=Pick<Database,"execute">;
async function header(db:Executor,digest:string,id:string,lock=false){
 const [h]=await db.execute<Header>(sql`SELECT i.store_id,i.supplier_ref,i.invoice_ref,i.review_version,s.user_id::text AS actor,
 mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve, mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id) AS can_export
 FROM mrms_invoice.invoices i JOIN mrms_identity.sessions s ON s.token_digest=${digest}
 WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id) ${lock?sql`FOR UPDATE OF i`:sql``}`);
 return h;
}
async function sources(db:Executor,id:string,h:Header){
 const lines=await db.execute<InvoiceLine>(sql`SELECT source_row AS row,item_code AS item,invoiced_units::text AS quantity,net_unit_cost::text AS cost FROM mrms_invoice.lines WHERE invoice_id=${id} ORDER BY source_row`);
 // Only the current snapshot of a logical delivery is selectable. An approved allocation
 // on a different snapshot must be explicitly corrected before sharing that delivery.
 const receipts=await db.execute<Receipt>(sql`
 WITH approved AS (
  SELECT DISTINCT ON (r.invoice_id) r.invoice_id,r.version FROM mrms_invoice.allocation_revisions r
  JOIN mrms_invoice.invoices i ON i.id=r.invoice_id
  WHERE r.status='approved' AND i.store_id=${h.store_id} AND i.supplier_ref=${h.supplier_ref} AND i.id<>${id}
  ORDER BY r.invoice_id,r.version DESC
 ), used AS (
  SELECT a.import_id,a.receipt_row,a.quantity,o.delivery_ref,o.business_date,o.supplier_ref
  FROM approved p JOIN mrms_invoice.allocation_lines a USING(invoice_id,version)
  JOIN mrms_delivery.observations o ON o.import_id=a.import_id AND o.source_row=a.receipt_row
 )
 SELECT d.import_id::text AS "importId",d.source_row AS row,d.normalised_values->>'itemCode' AS item,
 d.delivered_quantity::text AS quantity,d.delivery_ref AS delivery,d.business_date::text AS day,
 d.normalised_values->>'unitCost' AS "reportedCost",
 (d.delivered_quantity-COALESCE((SELECT sum(u.quantity) FROM used u WHERE u.import_id=d.import_id AND u.receipt_row=d.source_row),0))::text AS available,
 EXISTS(SELECT 1 FROM used u WHERE u.import_id<>d.import_id AND u.delivery_ref=d.delivery_ref AND u.business_date=d.business_date AND u.supplier_ref=d.supplier_ref) AS blocked
 FROM mrms_delivery.observations d JOIN mrms_delivery.imports m ON m.id=d.import_id
 WHERE m.store_id=${h.store_id} AND d.supplier_ref=${h.supplier_ref} AND d.delivered_quantity>0
 AND d.business_date BETWEEN (SELECT invoice_date-45 FROM mrms_invoice.invoices WHERE id=${id}) AND (SELECT invoice_date+45 FROM mrms_invoice.invoices WHERE id=${id})
 AND d.normalised_values->>'itemCode' IN (SELECT item_code FROM mrms_invoice.lines WHERE invoice_id=${id})
 AND NOT EXISTS (SELECT 1 FROM mrms_delivery.observations newer JOIN mrms_delivery.imports nm ON nm.id=newer.import_id
 WHERE nm.store_id=m.store_id AND newer.import_id>d.import_id AND newer.delivery_ref=d.delivery_ref AND newer.business_date=d.business_date AND newer.supplier_ref=d.supplier_ref)
 ORDER BY d.business_date DESC,d.import_id DESC,d.source_row LIMIT 1001`);
 return {lines,receipts};
}
async function history(db:Executor,id:string){
 return db.execute<Revision>(sql`SELECT r.version,r.status,r.review_version,r.note,u.display_name AS actor,r.recorded_at::text,
 COALESCE((SELECT string_agg(a.invoice_row||' → '||a.import_id||':'||a.receipt_row||' = '||a.quantity, E'\\n' ORDER BY a.invoice_row,a.import_id,a.receipt_row)
 FROM mrms_invoice.allocation_lines a WHERE a.invoice_id=r.invoice_id AND a.version=r.version),'(No links)') AS links
 FROM mrms_invoice.allocation_revisions r JOIN mrms_identity.users u ON u.id=r.actor WHERE r.invoice_id=${id} ORDER BY r.version DESC LIMIT 100`);
}
async function edgesAt(db:Executor,id:string,version:number){
 return db.execute<Edge>(sql`SELECT invoice_row AS "invoiceRow",import_id::text AS "importId",receipt_row AS "receiptRow",quantity::text FROM mrms_invoice.allocation_lines
 WHERE invoice_id=${id} AND version=${version} ORDER BY invoice_row,import_id,receipt_row`);
}
function validate(h:Header,lines:InvoiceLine[],receipts:Receipt[],edges:Edge[]){
 const selected=new Set(edges.map(e=>e.importId+":"+e.receiptRow));
 const make=(id:string,item:string,quantity:string):AllocationLine=>({id,store:String(h.store_id),supplier:h.supplier_ref,item,quantity,basis:{unit:"each"}});
 // 'each' here is an equivalence factor of one: operator must verify identical
 // quantity basis (including decimal weights) against both original documents.
 const result=reviewLineAllocations(lines.map(l=>make(String(l.row),l.item,l.quantity)),
 receipts.filter(r=>selected.has(r.importId+":"+r.row)&&!r.blocked).map(r=>make(r.importId+":"+r.row,r.item,r.available)),
 edges.map(e=>({invoiceLine:String(e.invoiceRow),receiptLine:e.importId+":"+e.receiptRow,invoiceQuantity:e.quantity,receiptQuantity:e.quantity})));
 return result;
}
export async function allocationView(digest:string,id:string){
 const db=getDb(),h=await header(db,digest,id);
 if(!h)return null;
 const {lines,receipts}=await sources(db,id,h),revisions=await history(db,id),latest=revisions[0];
 const [approved]=await db.execute<{version:number}>(sql`SELECT version FROM mrms_invoice.allocation_revisions WHERE invoice_id=${id} AND status='approved' ORDER BY version DESC LIMIT 1`);
 const current=approved?await edgesAt(db,id,approved.version):[],draft=latest?.status==="draft"?await edgesAt(db,id,latest.version):current;
 // Display confirmed amounts from immutable edges even if a later import changes candidates.
 const balances=lines.map(l=>{
 const allocated=current.filter(e=>e.invoiceRow===l.row).reduce((n,e)=>n.plus(e.quantity),new D(0));
 const remaining=new D(l.quantity).minus(allocated);
 return {...l,allocated:allocated.toFixed(),remaining:remaining.toFixed(),allocatedValue:allocated.mul(l.cost).toFixed(6),remainingValue:remaining.mul(l.cost).toFixed(6)};
 });
 return {header:h,lines,receipts,revisions,latest,approved:approved?.version??0,current,draft,balances,limited:receipts.length>1000};
}
export async function saveAllocation(digest:string,id:string,input:{version:number;review:number;mode:"draft"|"approved";note:string;edges:Edge[]}){
 try{return await getDb().transaction(async tx=>{
 const first=await header(tx,digest,id);if(!first?.can_approve)return "forbidden";
 // Serialize competing allocations within the store; lock invoice with booking/review writers.
 await tx.execute(sql`SELECT id FROM public.stores WHERE id=${first.store_id} FOR UPDATE`);
 const h=await header(tx,digest,id,true);if(!h?.can_approve)return "forbidden";
 const [latest]=await history(tx,id);
 if((latest?.version??0)!==input.version||h.review_version!==input.review)return "conflict";
 const [booking]=await tx.execute<{outcome:string}>(sql`SELECT outcome FROM mrms_invoice.booking_evidence WHERE invoice_id=${id} ORDER BY version DESC LIMIT 1`);
 if(booking&&booking.outcome!=="not_found")return "conflict";
 if(input.mode==="approved"&&(latest?.status!=="draft"||latest.review_version!==h.review_version))return "conflict";
 const edges=input.mode==="approved"?await edgesAt(tx,id,latest.version):input.edges;
 const {lines,receipts}=await sources(tx,id,h);
 if(receipts.length>1000||validate(h,lines,receipts,edges).state!=="preview")return "invalid";
 const version=input.version+1;
 await tx.execute(sql`INSERT INTO mrms_invoice.allocation_revisions(invoice_id,version,status,review_version,actor,note)
 VALUES(${id},${version},${input.mode},${h.review_version},${h.actor},${input.note})`);
 for(const e of edges)await tx.execute(sql`INSERT INTO mrms_invoice.allocation_lines(invoice_id,version,invoice_row,import_id,receipt_row,quantity)
 VALUES(${id},${version},${e.invoiceRow},${e.importId},${e.receiptRow},${e.quantity})`);
 if(input.mode==="approved"){
 await tx.execute(sql`UPDATE mrms_invoice.invoices SET review_version=review_version+1 WHERE id=${id}`);
 await tx.execute(sql`INSERT INTO mrms_invoice.reviews(invoice_id,review_version,reviewer_id,outcome,verified_basis,notes)
 VALUES(${id},${h.review_version+1},${h.actor},'needs_review',false,${"Allocation revision "+version+" approved; recheck financial and physical discrepancies before booking."})`);
 }
 return "saved";
 });}catch(err){console.error("Allocation transaction failed",err instanceof Error?err.name:"unknown");return "conflict";}
}

// The import may not contain the invoice reference: approved edges are independent evidence.
export async function deliveryAllocationLinks(digest:string,importId:string){
 return getDb().execute<{id:string;reference:string;supplier:string;version:number;lines:number;value:string}>(sql`
 WITH approved AS (
  SELECT DISTINCT ON (r.invoice_id) r.invoice_id,r.version FROM mrms_invoice.allocation_revisions r
  JOIN mrms_invoice.invoices i ON i.id=r.invoice_id JOIN mrms_delivery.imports m ON m.id=${importId} AND m.store_id=i.store_id
  WHERE r.status='approved' AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
  AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
  ORDER BY r.invoice_id,r.version DESC
 )
 SELECT i.id::text AS id,i.invoice_ref AS reference,i.supplier_ref AS supplier,p.version,count(*)::int AS lines,
 sum(a.quantity*l.net_unit_cost)::numeric(52,6)::text AS value
 FROM approved p JOIN mrms_invoice.allocation_lines a USING(invoice_id,version)
 JOIN mrms_invoice.invoices i ON i.id=p.invoice_id
 JOIN mrms_invoice.lines l ON l.invoice_id=a.invoice_id AND l.source_row=a.invoice_row
 WHERE a.import_id=${importId} GROUP BY i.id,i.invoice_ref,i.supplier_ref,p.version ORDER BY i.id DESC LIMIT 100`);
}
