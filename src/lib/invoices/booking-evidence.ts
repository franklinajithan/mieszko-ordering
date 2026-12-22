import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {invoicesEnabled} from "./register";
import {bookingSnapshot,bookingBlockers,bookingLock,latestPreflight,preflightHistory,preflightCurrent,allowPendingClaims,type BookingSnapshot,type Preflight} from "./booking-preflight";
import {matchedTaxReview,taxReviewRequired} from "./invoice-tax-review";
import Decimal from "decimal.js";
import {bookingTransition,type BookingOutcome} from "./booking-evidence-model";
export const bookingEvidenceEnabled=()=>invoicesEnabled()&&process.env.MRMS_MANUAL_BOOKING_EVIDENCE_ENABLED==="1";
type BookingEvent={version:number;review_version:number;preflight_version:number|null;outcome:BookingOutcome;external_ref:string|null;gross:string;note:string;actor:string;at:string};
type BookingView={can_approve:boolean;events:BookingEvent[];snapshot:BookingSnapshot;preflight:Preflight|undefined;history:Preflight[];closed:boolean;blockers:string[];allow_pending_claims:boolean;allocation_hold:boolean;review_version:number;gross:string|null;ready:boolean;recovery:boolean};
export async function bookingEvidenceView(digest:string,id:string):Promise<BookingView|undefined>{
 const db=getDb(),snapshot=await bookingSnapshot(db,digest,id);
 if(!snapshot)return undefined;
 const [r]=await db.execute<{can_approve:boolean;events:BookingEvent[]}>(sql`
 SELECT mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('version',b.version,'review_version',b.review_version,'preflight_version',b.preflight_version,'outcome',b.outcome,'external_ref',b.external_ref,'gross',b.gross_amount::text,'note',b.note,'actor',u.display_name,'at',to_char(b.recorded_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI')) ORDER BY b.version DESC)
 FROM mrms_invoice.booking_evidence b JOIN mrms_identity.users u ON u.id=b.actor WHERE b.invoice_id=i.id),'[]'::jsonb) AS events
 FROM mrms_invoice.invoices i WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`);
 if(!r)return undefined;
 const history=await preflightHistory(db,id),preflight=history[0],blockers=bookingBlockers(snapshot),previous=r.events[0];
 const taxRequired=taxReviewRequired();
 if(taxRequired&&await matchedTaxReview(db,digest,id)===null)blockers.push("Current matching tax review required. Open the invoice VAT and header adjustments review.");
 const taxFresh=taxRequired||preflight?.tax_review_version!=null?!!preflight&&preflight.tax_review_version!=null&&await matchedTaxReview(db,digest,id,preflight,preflight.tax_review_version)!==null:true;
 const fresh=taxFresh&&preflightCurrent(snapshot,preflight)&&!(previous?.outcome==="not_found"&&preflight!.version<=(previous.preflight_version??0));
 const recovery=previous?.outcome==="unknown";
 const closed=previous?.outcome==="confirmed"&&fresh&&snapshot.pending_claims===0&&new Decimal(previous.gross).eq(preflight!.gross);
 return {...r,snapshot,preflight,history,closed,blockers,allow_pending_claims:allowPendingClaims(),allocation_hold:snapshot.allocation_version!==null&&!fresh,
 review_version:snapshot.review_version,gross:recovery?previous.gross:preflight?.gross??snapshot.gross,
 ready:fresh&&previous?.outcome!=="confirmed",recovery};
}
export async function recordBookingEvidence(digest:string,id:string,input:{review:number;version:number;preflight:number;outcome:BookingOutcome;ref:string|null;gross:string;note:string}){
 try{
 return await getDb().transaction(async tx=>{
   const actor=await bookingLock(tx,digest,id);if(!actor)return "forbidden";
   const [prior]=await tx.execute<{version:number;review_version:number;preflight_version:number|null;outcome:BookingOutcome;gross:string}>(sql`
    SELECT version,review_version,preflight_version,outcome,gross_amount::text AS gross FROM mrms_invoice.booking_evidence WHERE invoice_id=${id} ORDER BY version DESC LIMIT 1`);
   if((prior?.version??0)!==input.version||!bookingTransition(prior?.outcome??null,input.outcome))return "conflict";
   let review:number,preflight:number|null;
   if(prior?.outcome==="unknown"){
     // Read-back records a previously uncertain result, not a new booking. Even if source evidence was revised, verify the ORIGINAL attempted amount/revision.
     if(!new Decimal(prior.gross).eq(input.gross)||input.preflight!==(prior.preflight_version??0))return "conflict";
     review=prior.review_version;preflight=prior.preflight_version;
   }else{
     const s=await bookingSnapshot(tx,digest,id),p=await latestPreflight(tx,id);
     if(!s||!p||!preflightCurrent(s,p)||input.review!==s.review_version||input.preflight!==p.version||
      (prior?.outcome==="not_found"&&p.version<=(prior.preflight_version??0))||!new Decimal(p.gross).eq(input.gross))return "conflict";
     if((taxReviewRequired()||p.tax_review_version!=null)&&(p.tax_review_version===null||await matchedTaxReview(tx,digest,id,p,p.tax_review_version)===null))return "conflict";
     review=s.review_version;preflight=p.version;
   }
   await tx.execute(sql`INSERT INTO mrms_invoice.booking_evidence(invoice_id,store_id,version,review_version,preflight_version,outcome,external_ref,gross_amount,note,actor)
    VALUES(${id},${actor.store_id},${input.version+1},${review},${preflight},${input.outcome},${input.ref},${input.gross},${input.note},${actor.actor})`);
   return "saved";
 });
 }catch{return "conflict";}
}
