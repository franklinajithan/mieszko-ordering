import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";

export async function savePaymentBookReview(digest:string, id:string, input:{
  row:number;version:number;refs:string[];booking:string|null;claim:string|null;note:string;
}){
  return getDb().transaction(async tx=>{
    const [source]=await tx.execute<{id:string;reviewed_by:string}>(sql`
      SELECT p.id,s.user_id AS reviewed_by FROM mrms_invoice.payment_book_imports p
      JOIN mrms_identity.sessions s ON s.token_digest=${digest}
      WHERE p.id=${id}
        AND mrms_identity.store_session_allows(${digest},'invoice','view',p.store_id)
        AND mrms_identity.store_session_allows(${digest},'delivery','view',p.store_id)
        AND mrms_identity.store_session_allows(${digest},'invoice','approve',p.store_id)
        AND EXISTS(SELECT 1 FROM jsonb_to_recordset(p.rows) AS r(row integer) WHERE r.row=${input.row})
      FOR UPDATE OF p`);
    if(!source) return "forbidden";
    const [latest]=await tx.execute<{version:number;same:boolean}>(sql`
      SELECT version,office_invoice_refs=ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.refs)}::jsonb))
        AND draft_booking_gbp IS NOT DISTINCT FROM ${input.booking}::numeric
        AND draft_claim_gbp IS NOT DISTINCT FROM ${input.claim}::numeric AND note=${input.note} AS same
      FROM mrms_invoice.payment_book_row_reviews
      WHERE import_id=${id} AND source_row=${input.row} ORDER BY version DESC LIMIT 1`);
    const version=latest?.version??0;
    if(version!==input.version) return "stale";
    if(latest?.same) return "unchanged";
    await tx.execute(sql`
      INSERT INTO mrms_invoice.payment_book_row_reviews(import_id,source_row,version,office_invoice_refs,draft_booking_gbp,draft_claim_gbp,note,reviewed_by)
      VALUES(${id},${input.row},${version+1},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(input.refs)}::jsonb)),
        ${input.booking}::numeric,${input.claim}::numeric,${input.note},${source.reviewed_by})`);
    return "saved";
  });
}
