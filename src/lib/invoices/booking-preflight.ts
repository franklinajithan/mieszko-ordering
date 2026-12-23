import "server-only";
import {createHash} from "node:crypto";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent} from "./reviewed-scan-source";
import {sql} from "drizzle-orm";
import {matchedTaxReview,taxReviewRequired,taxReviewEnabled} from "./invoice-tax-review";
import Decimal from "decimal.js";
import {getDb,type Database} from "@/db/client";
const D=Decimal.clone({precision:60,rounding:Decimal.ROUND_HALF_UP});
type Executor=Pick<Database,"execute">;
export type BookingSnapshot={review_version:number;allocation_version:number|null;line_net:string;gross:string|null;
 lines:number;receipt_rows:number;unmatched:number;bad_receipts:number;different_lines:number;pending_claims:number;
 review_ok:boolean;unresolved_counts:number;claim_state:unknown;receipt_state:[string,number,number|null,string,string,string|null,boolean,string,string][];count_state:unknown};
export type Preflight={version:number;tax_review_version:number|null;review_version:number;allocation_version:number|null;source_sha:string;invoice_line_net:string;net:string;vat:string;gross:string;adjustment:string;pending_claims:number;claim_policy:string;note:string;actor:string;at:string};
export const allowPendingClaims=()=>process.env.MRMS_BOOKING_ALLOW_PENDING_CLAIMS==="1";
export function bookingSnapshotHash(s:BookingSnapshot){return createHash("sha256").update(JSON.stringify(s)).digest("hex");}
export function bookingBlockers(s:BookingSnapshot){
 const reasons:string[]=[];
 if(!s.review_version||!s.review_ok)reasons.push("No current reviewed delivery or approved allocation.");
 if(!s.lines||!s.receipt_rows)reasons.push("Invoice or receipt lines are missing.");
 if(s.unmatched||s.bad_receipts||s.different_lines)reasons.push("Unmatched, stale, over-allocated or financially different receipt lines.");
 if(s.unresolved_counts)reasons.push("A physical receipt confirmation requires unresolved shortage or value review.");
 if(s.pending_claims&&!allowPendingClaims())reasons.push("Outstanding receiving issues or claims block booking under the configured policy.");
 return reasons;
}
// Always re-run from scoped current source records, not the browser preview.
export async function bookingSnapshot(db:Executor,digest:string,id:string):Promise<BookingSnapshot|undefined>{
 const fences=await observedLifecycleFences();
 const [snapshot]=await db.execute<BookingSnapshot>(sql`
 WITH i AS MATERIALIZED (
 SELECT v.*,rv.delivery_import_id,rv.outcome,rv.verified_basis,t.gross_amount
 FROM mrms_invoice.invoices v LEFT JOIN mrms_invoice.reviews rv ON rv.invoice_id=v.id AND rv.review_version=v.review_version
 LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=v.id
 WHERE v.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',v.store_id)
 AND mrms_identity.store_session_allows(${digest},'delivery','view',v.store_id)
 ), approved AS (
 SELECT DISTINCT ON (r.invoice_id) r.invoice_id,r.version,r.review_version
 FROM mrms_invoice.allocation_revisions r JOIN mrms_invoice.invoices v ON v.id=r.invoice_id JOIN i ON i.store_id=v.store_id AND i.supplier_ref=v.supplier_ref
 WHERE r.status='approved' ORDER BY r.invoice_id,r.version DESC
 ), selected AS (SELECT a.* FROM approved a JOIN i ON i.id=a.invoice_id),
 booked_lines AS (SELECT l.* FROM mrms_invoice.lines l JOIN i ON i.id=l.invoice_id),
 receipts AS MATERIALIZED (
 SELECT o.import_id,o.source_row,o.delivery_ref,o.business_date,o.supplier_ref,d.store_id,o.delivered_quantity AS capacity,
 o.delivered_quantity AS qty,NULL::integer AS invoice_row,o.normalised_values->>'itemCode' AS item,o.normalised_values->>'unitCost' AS price
 FROM i JOIN mrms_delivery.imports d ON d.id=i.delivery_import_id AND d.store_id=i.store_id
 JOIN mrms_delivery.observations o ON o.import_id=d.id AND o.supplier_ref=i.supplier_ref AND o.normalised_values->>'invoiceNumber'=i.invoice_ref
 WHERE NOT EXISTS(SELECT 1 FROM selected)
 UNION ALL
 SELECT o.import_id,o.source_row,o.delivery_ref,o.business_date,o.supplier_ref,d.store_id,o.delivered_quantity,
 a.quantity,a.invoice_row,o.normalised_values->>'itemCode',o.normalised_values->>'unitCost'
 FROM selected s JOIN mrms_invoice.allocation_lines a USING(invoice_id,version)
 JOIN mrms_delivery.observations o ON o.import_id=a.import_id AND o.source_row=a.receipt_row JOIN mrms_delivery.imports d ON d.id=o.import_id
 ), checked AS (
 SELECT r.*,l.source_row AS mapped,
 CASE WHEN r.price ~ '^[0-9]{1,20}([.][0-9]{1,12})?$' THEN r.price::numeric END AS parsed_price,
 (r.store_id<>i.store_id OR r.supplier_ref<>i.supplier_ref OR
 (r.invoice_row IS NULL AND (SELECT count(*) FROM booked_lines b WHERE b.item_code=r.item)>1) OR
 EXISTS(SELECT 1 FROM mrms_delivery.observations n JOIN mrms_delivery.imports ni ON ni.id=n.import_id
 WHERE ni.store_id=r.store_id AND n.import_id>r.import_id AND n.business_date=r.business_date AND n.supplier_ref=r.supplier_ref AND n.delivery_ref=r.delivery_ref)
 OR EXISTS(SELECT 1 FROM mrms_invoice.booking_evidence b JOIN mrms_invoice.invoices other ON other.id=b.invoice_id
 JOIN mrms_invoice.reviews rv ON rv.invoice_id=b.invoice_id AND rv.review_version=b.review_version
 WHERE other.id<>i.id AND other.store_id=i.store_id AND other.supplier_ref=i.supplier_ref AND b.outcome IN ('confirmed','unknown')
 AND NOT EXISTS(SELECT 1 FROM mrms_invoice.booking_evidence newer WHERE newer.invoice_id=b.invoice_id AND newer.version>b.version)
 AND rv.delivery_import_id=r.import_id AND other.invoice_ref=(SELECT o.normalised_values->>'invoiceNumber' FROM mrms_delivery.observations o WHERE o.import_id=r.import_id AND o.source_row=r.source_row))
 OR (EXISTS(SELECT 1 FROM selected) AND r.capacity<(SELECT COALESCE(sum(a.quantity),0) FROM approved p
 JOIN mrms_invoice.allocation_lines a USING(invoice_id,version) WHERE a.import_id=r.import_id AND a.receipt_row=r.source_row))
 OR (NOT EXISTS(SELECT 1 FROM selected) AND EXISTS(SELECT 1 FROM approved p JOIN mrms_invoice.allocation_lines a USING(invoice_id,version)
 WHERE a.import_id=r.import_id AND a.receipt_row=r.source_row))) AS invalid
 FROM receipts r CROSS JOIN i LEFT JOIN booked_lines l ON l.item_code=r.item AND (r.invoice_row IS NULL OR r.invoice_row=l.source_row)
 ), compared AS (
 SELECT l.source_row,l.invoiced_units,l.net_unit_cost,COALESCE(sum(c.qty),0) AS received,
 count(c.source_row)=count(c.parsed_price) AND COALESCE(bool_and(c.parsed_price=l.net_unit_cost),false) AS prices_ok
 FROM booked_lines l LEFT JOIN checked c ON c.mapped=l.source_row GROUP BY l.source_row,l.invoiced_units,l.net_unit_cost
 ), claims AS (
 SELECT r.id,r.affected_qty::text,r.reason,d.version,d.confirmation_id,dispatch.version AS sent_version,
 CASE WHEN ${reviewedScanSourceCurrent(sql`r.invoice_id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=d.confirmation_id)`,fences)} THEN (SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v WHERE v.invoice_id=r.invoice_id AND v.line_row=r.line_row) END AS latest_count,
 (d.net_value+d.vat_value)::text AS claim_gross,
 COALESCE((SELECT sum(a.gross_amount) FROM mrms_invoice.claim_credit_allocations a WHERE a.issue_id=r.id),0)::text AS credited
 FROM i JOIN mrms_invoice.receiving_issues r ON r.invoice_id=i.id
 LEFT JOIN LATERAL(SELECT * FROM mrms_invoice.claim_drafts a WHERE a.issue_id=r.id ORDER BY version DESC LIMIT 1)d ON TRUE
 LEFT JOIN mrms_invoice.claim_dispatch_evidence dispatch ON dispatch.issue_id=r.id AND dispatch.version=d.version
 )
 SELECT i.review_version,(SELECT version FROM selected) AS allocation_version,
 COALESCE((SELECT round(sum(invoiced_units*net_unit_cost),2) FROM booked_lines),0)::text AS line_net,i.gross_amount::text AS gross,
 (SELECT count(*)::int FROM booked_lines) AS lines,(SELECT count(*)::int FROM checked) AS receipt_rows,
 (SELECT count(*)::int FROM checked WHERE mapped IS NULL) AS unmatched,
 (SELECT count(*)::int FROM checked WHERE invalid OR parsed_price IS NULL OR qty<=0) AS bad_receipts,
 (SELECT count(*)::int FROM compared WHERE received<>invoiced_units OR NOT prices_ok) AS different_lines,
 (SELECT count(*)::int FROM claims WHERE sent_version IS NULL OR confirmation_id IS DISTINCT FROM latest_count OR claim_gross::numeric IS DISTINCT FROM credited::numeric OR claim_gross::numeric<=0) AS pending_claims,
 (SELECT count(*)::int FROM (SELECT DISTINCT ON (c.line_row) c.line_row,c.outcome,c.same_invoice_value FROM mrms_invoice.receipt_confirmations c WHERE c.invoice_id=i.id ORDER BY c.line_row,c.id DESC) latest WHERE (latest.outcome='shortage_review' OR NOT latest.same_invoice_value) AND NOT EXISTS(SELECT 1 FROM mrms_invoice.receiving_issues r WHERE r.invoice_id=i.id AND r.line_row=latest.line_row)) AS unresolved_counts,
 (${reviewedScanSourceCurrent(sql`i.id`,sql`clock_timestamp()`,fences)} AND CASE WHEN EXISTS(SELECT 1 FROM selected) THEN EXISTS(SELECT 1 FROM selected a WHERE (a.review_version+1=i.review_version OR (i.outcome='reconciled' AND i.verified_basis AND a.review_version<i.review_version)) AND NOT EXISTS(SELECT 1 FROM mrms_invoice.allocation_revisions n WHERE n.invoice_id=a.invoice_id AND n.version>a.version))
 ELSE COALESCE(i.outcome='reconciled' AND i.verified_basis AND i.delivery_import_id IS NOT NULL,false) END) AS review_ok,
 (SELECT COALESCE(jsonb_agg(to_jsonb(claims) ORDER BY id),'[]') FROM claims) AS claim_state,
 (SELECT COALESCE(jsonb_agg(jsonb_build_array(import_id::text,source_row,invoice_row,qty::text,item,price,invalid,delivery_ref,business_date::text) ORDER BY import_id,source_row,invoice_row),'[]') FROM checked) AS receipt_state,
 (SELECT COALESCE(jsonb_agg(jsonb_build_array(v.line_row,v.id::text) ORDER BY v.line_row),'[]') FROM
 (SELECT DISTINCT ON (c.line_row) c.id,c.line_row FROM mrms_invoice.receipt_confirmations c WHERE c.invoice_id=i.id ORDER BY c.line_row,c.id DESC)v) AS count_state
 FROM i`);
 return snapshot;
}
export async function preflightHistory(db:Executor,id:string):Promise<Preflight[]>{
 return db.execute<Preflight>(sql`
 SELECT p.version,p.tax_review_version,p.review_version,p.allocation_version,p.source_sha,p.invoice_line_net::text,
 p.net_amount::text AS net,p.vat_amount::text AS vat,p.gross_amount::text AS gross,p.header_adjustment::text AS adjustment,
 p.pending_claims,p.claim_policy,p.note,u.display_name AS actor,p.recorded_at::text AS at
 FROM mrms_invoice.booking_preflights p JOIN mrms_identity.users u ON u.id=p.actor WHERE p.invoice_id=${id} ORDER BY p.version DESC`);
}
export async function latestPreflight(db:Executor,id:string){return (await preflightHistory(db,id))[0];}
export function preflightCurrent(s:BookingSnapshot,p:Preflight|undefined){
 return !!p&&bookingBlockers(s).length===0&&p.source_sha===bookingSnapshotHash(s)&&p.review_version===s.review_version&&p.allocation_version===s.allocation_version&&
 (!s.pending_claims||p.claim_policy==="approved_pending");
}
export async function bookingLock(db:Executor,digest:string,id:string){
 const [scope]=await db.execute<{store_id:number}>(sql`SELECT store_id FROM mrms_invoice.invoices WHERE id=${id}
 AND mrms_identity.store_session_allows(${digest},'invoice','approve',store_id) AND mrms_identity.store_session_allows(${digest},'delivery','view',store_id)`);
 if(!scope)return null;
 // Same ordering as allocation approval. Lock line evidence writers after invoice.
 await db.execute(sql`SELECT id FROM public.stores WHERE id=${scope.store_id} FOR UPDATE`);
 const [actor]=await db.execute<{store_id:number;actor:string}>(sql`SELECT i.store_id,s.user_id::text AS actor FROM mrms_invoice.invoices i
 JOIN mrms_identity.sessions s ON s.token_digest=${digest} WHERE i.id=${id}
 AND mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id) FOR UPDATE OF i`);
 if(!actor)return null;
 await db.execute(sql`SELECT source_row FROM mrms_invoice.lines WHERE invoice_id=${id} ORDER BY source_row FOR UPDATE`);
 return actor;
}
export async function prepareBooking(digest:string,id:string,input:{expected:number;review:number;net:string;vat:string;gross:string;adjustment:string;claimPolicy:"none"|"approved_pending";note:string}){
 if(![input.net,input.vat,input.gross].every(s=>/^\d{1,18}(?:\.\d{1,2})?$/.test(s))||!/^[-]?\d{1,18}(?:\.\d{1,2})?$/.test(input.adjustment)||!input.note.trim()||input.note.length>1000)return "invalid";
 return getDb().transaction(async tx=>{
  const actor=await bookingLock(tx,digest,id);if(!actor)return "forbidden";
  const [event]=await tx.execute<{outcome:string;gross:string}>(sql`SELECT outcome,gross_amount::text AS gross FROM mrms_invoice.booking_evidence WHERE invoice_id=${id} ORDER BY version DESC LIMIT 1`);
  if(event?.outcome==="unknown")return "conflict";
  if(event?.outcome==="confirmed"&&!new D(event.gross).eq(input.gross))return "conflict";
  const s=await bookingSnapshot(tx,digest,id),prior=await latestPreflight(tx,id);
  if(!s||s.review_version!==input.review||(prior?.version??0)!==input.expected||bookingBlockers(s).length)return "blocked";
  if(!new D(input.net).plus(input.vat).eq(input.gross)||!new D(s.line_net).plus(input.adjustment).eq(input.net)||
   (s.gross!==null&&!new D(s.gross).eq(input.gross))||(s.pending_claims>0&&input.claimPolicy!=="approved_pending"))return "invalid";
  const taxVersion=taxReviewRequired()||taxReviewEnabled()?await matchedTaxReview(tx,digest,id,input):null;
  if(taxReviewRequired()&&taxVersion===null)return "blocked";
  await tx.execute(sql`INSERT INTO mrms_invoice.booking_preflights(invoice_id,version,tax_review_version,review_version,allocation_version,source_sha,invoice_line_net,net_amount,vat_amount,gross_amount,header_adjustment,pending_claims,claim_policy,note,actor)
  VALUES(${id},${input.expected+1},${taxVersion},${s.review_version},${s.allocation_version},${bookingSnapshotHash(s)},${s.line_net},${input.net},${input.vat},${input.gross},${input.adjustment},${s.pending_claims},${input.claimPolicy},${input.note},${actor.actor})`);
  return "saved";
 });
}
