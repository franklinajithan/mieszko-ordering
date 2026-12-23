import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {reviseUnsentReviewedClaim} from "./reviewed-claim-revision";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent} from "./reviewed-scan-source";
import {receiptDecision,type ReceiptBasis} from "./receipt-decision";

type Confirmation={id:string;item_code:string;basis:ReceiptBasis;billed:string;actual:string;original_line_net:string;outcome:string;same_invoice_value:boolean;note:string;reviewer:string;confirmed_at:string};
export function receiptConfirmations(digest:string,invoice:string) {
  return getDb().execute<Confirmation>(sql`
    SELECT c.id,l.item_code,c.basis,trim_scale(l.invoiced_units)::text AS billed,
      trim_scale(c.actual_qty)::text AS actual,c.original_line_net::text,c.outcome,c.same_invoice_value,c.note,
      u.display_name AS reviewer,c.confirmed_at::text
    FROM mrms_invoice.invoices i JOIN mrms_invoice.receipt_confirmations c ON c.invoice_id=i.id
    JOIN mrms_invoice.lines l ON l.invoice_id=c.invoice_id AND l.source_row=c.line_row
    JOIN mrms_identity.users u ON u.id=c.confirmed_by
    WHERE i.id=${invoice} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
    ORDER BY c.id DESC LIMIT 51`);
}

export async function saveReceiptConfirmation(digest:string,invoice:string,input:{
  row:number; basis:ReceiptBasis; actual:string; lineNet:string; note:string;
}) {
  return getDb().transaction(async tx=>{
    const [source]=await tx.execute<{billed:string}>(sql`
      SELECT l.invoiced_units::text AS billed FROM mrms_invoice.invoices i
      JOIN mrms_invoice.lines l ON l.invoice_id=i.id AND l.source_row=${input.row}
      WHERE i.id=${invoice} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
      AND mrms_identity.store_session_allows(${digest},'invoice','create',i.store_id) FOR UPDATE OF l`);
    if(!source) return "forbidden";
    const result=receiptDecision(source.billed,input.actual,input.basis);
    if(!result) return "quantity";
    const fences=await observedLifecycleFences();
 const [latest]=await tx.execute<{same:boolean}>(sql`
      SELECT basis=${input.basis} AND actual_qty=${input.actual}::numeric
        AND original_line_net=${input.lineNet}::numeric AND note=${input.note} AND ${reviewedScanSourceCurrent(sql`${invoice}::bigint`,sql`confirmed_at`,fences)} AS same
      FROM mrms_invoice.receipt_confirmations WHERE invoice_id=${invoice} AND line_row=${input.row}
      ORDER BY id DESC LIMIT 1`);
    if(latest?.same) return "duplicate";
    const [inserted]=await tx.execute<{id:string}>(sql`
      INSERT INTO mrms_invoice.receipt_confirmations(invoice_id,line_row,confirmed_by,basis,actual_qty,original_line_net,outcome,same_invoice_value,note)
      SELECT i.id,${input.row},s.user_id,${input.basis},${input.actual}::numeric,${input.lineNet}::numeric,
        ${result.status},${result.sameInvoiceValue},${input.note}
      FROM mrms_invoice.invoices i JOIN mrms_identity.sessions s ON s.token_digest=${digest}
      WHERE i.id=${invoice} AND mrms_identity.store_session_allows(${digest},'invoice','create',i.store_id)
      ON CONFLICT DO NOTHING RETURNING id`);
    if(inserted)await reviseUnsentReviewedClaim(tx,digest,invoice,input.row,String(inserted.id));
    return inserted ? "saved" : "duplicate";
  });
}
