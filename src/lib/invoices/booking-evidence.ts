import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {invoicesEnabled} from "./register";
import {bookingTransition,type BookingOutcome} from "./booking-evidence-model";
export const bookingEvidenceEnabled=()=>invoicesEnabled()&&process.env.MRMS_MANUAL_BOOKING_EVIDENCE_ENABLED==="1";
export async function bookingEvidenceView(digest:string,id:string){
 const [r]=await getDb().execute<{ready:boolean;can_approve:boolean;review_version:number;gross:string|null;events:{version:number;outcome:BookingOutcome;external_ref:string|null;gross:string;note:string;actor:string;at:string}[]}>(sql`
 SELECT i.review_version, COALESCE(rv.outcome='reconciled' AND rv.verified_basis,false) AS ready,
 mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve,t.gross_amount::text AS gross,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('version',b.version,'outcome',b.outcome,'external_ref',b.external_ref,'gross',b.gross_amount::text,'note',b.note,'actor',u.display_name,'at',to_char(b.recorded_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI')) ORDER BY b.version DESC)
 FROM mrms_invoice.booking_evidence b JOIN mrms_identity.users u ON u.id=b.actor WHERE b.invoice_id=i.id),'[]'::jsonb) AS events
 FROM mrms_invoice.invoices i LEFT JOIN mrms_invoice.reviews rv ON rv.invoice_id=i.id AND rv.review_version=i.review_version
 LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=i.id
 WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`);
 if(!r)return r;
 const [schema]=await getDb().execute<{present:boolean}>(sql`SELECT to_regclass('mrms_invoice.allocation_revisions') IS NOT NULL AS present`);
 let allocation_hold=false;
 if(schema?.present){
  const [allocation]=await getDb().execute<{active:boolean}>(sql`SELECT EXISTS(SELECT 1 FROM mrms_invoice.allocation_revisions WHERE invoice_id=${id} AND status='approved') AS active`);
  allocation_hold=Boolean(allocation?.active);
 }
 return {...r,allocation_hold,ready:r.ready&&!allocation_hold};
}
export async function recordBookingEvidence(digest:string,id:string,input:{review:number;version:number;outcome:BookingOutcome;ref:string|null;gross:string;note:string}){
 try{
 return await getDb().transaction(async tx=>{
   const [i]=await tx.execute<{store_id:number;review_version:number;ready:boolean;actor:string;gross_matches:boolean}>(sql`
    SELECT i.store_id,i.review_version,COALESCE(rv.outcome='reconciled' AND rv.verified_basis,false) AS ready,s.user_id AS actor,
    (t.gross_amount IS NULL OR t.gross_amount=${input.gross}::numeric) AS gross_matches
    FROM mrms_invoice.invoices i JOIN mrms_identity.sessions s ON s.token_digest=${digest}
    LEFT JOIN mrms_invoice.reviews rv ON rv.invoice_id=i.id AND rv.review_version=i.review_version
    LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=i.id
    WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id)
    AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id) FOR UPDATE OF i`);
   if(!i)return "forbidden";
   const [schema]=await tx.execute<{present:boolean}>(sql`SELECT to_regclass('mrms_invoice.allocation_revisions') IS NOT NULL AS present`);
   if(schema?.present){
     const [allocation]=await tx.execute<{active:boolean}>(sql`SELECT EXISTS(SELECT 1 FROM mrms_invoice.allocation_revisions WHERE invoice_id=${id} AND status='approved') AS active`);
     if(allocation?.active)return "conflict";
   }
   const [prior]=await tx.execute<{version:number;outcome:BookingOutcome}>(sql`SELECT version,outcome FROM mrms_invoice.booking_evidence WHERE invoice_id=${id} ORDER BY version DESC LIMIT 1`);
   if(!i.ready||!i.gross_matches||i.review_version!==input.review||(prior?.version??0)!==input.version||!bookingTransition(prior?.outcome??null,input.outcome))return "conflict";
   await tx.execute(sql`INSERT INTO mrms_invoice.booking_evidence(invoice_id,store_id,version,review_version,outcome,external_ref,gross_amount,note,actor)
    VALUES(${id},${i.store_id},${input.version+1},${input.review},${input.outcome},${input.ref},${input.gross},${input.note},${i.actor})`);
   return "saved";
 });
 }catch{return "conflict";}
}
