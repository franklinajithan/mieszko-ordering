import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {paymentBookPreview} from "./payment-book-import";
import {paymentBookHandoffTarget} from "./payment-book-handoff-model";

export async function preparePaymentBookHandoff(digest:string,id:string,input:{
  row:number;version:number;deliveryImportId:string;deliveryRef:string;
}) {
  return getDb().transaction(async tx=>{
    // Same parent lock as working-copy review: a newer saved review must invalidate this preview.
    const [actor]=await tx.execute<{reviewer:string}>(sql`
      SELECT se.user_id AS reviewer FROM mrms_invoice.payment_book_imports p
      JOIN mrms_identity.sessions se ON se.token_digest=${digest}
      WHERE p.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',p.store_id)
        AND mrms_identity.store_session_allows(${digest},'delivery','view',p.store_id)
        AND mrms_identity.store_session_allows(${digest},'invoice','approve',p.store_id)
      FOR UPDATE OF p`);
    if(!actor) return "forbidden";
    const detail=await paymentBookPreview(digest,id,tx);
    const row=detail?.rows.find(r=>r.row===input.row);
    if(!row || !detail?.can_review) return "forbidden";
    if(!row.review || row.review.version!==input.version) return "stale";
    const {target}=paymentBookHandoffTarget(row);
    if(!target) return "unresolved";
    if(target.import_id!==input.deliveryImportId || target.reference!==input.deliveryRef) return "stale";
    const [saved]=await tx.execute<{version:number}>(sql`
      INSERT INTO mrms_invoice.payment_book_handoffs(import_id,source_row,version,delivery_import_id,delivery_ref,
        invoice_refs,booking_gbp,claim_gbp,prepared_by)
      SELECT r.import_id,r.source_row,r.version,${target.import_id},${target.reference},r.office_invoice_refs,
        r.draft_booking_gbp,r.draft_claim_gbp,${actor.reviewer}
      FROM mrms_invoice.payment_book_row_reviews r
      WHERE r.import_id=${id} AND r.source_row=${row.row} AND r.version=${input.version}
      ON CONFLICT(import_id,source_row,version) DO NOTHING RETURNING version`);
    if(saved) return "saved";
    return row.handoff?.version===input.version&&row.handoff.deliveryImportId===target.import_id&&row.handoff.deliveryRef===target.reference
      ? "unchanged" : "stale";
  });
}
