import {sql,type SQL} from "drizzle-orm";
import type {getDb} from "@/db/client";
import {claimDraftAmount} from "./claim-draft";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent,reviewedScanClaimBasis} from "./reviewed-scan-source";
export function reviewedClaimRevisionsEnabled(){return process.env.MRMS_REVIEWED_SCAN_REGISTER_ENABLED==="1"&&process.env.MRMS_REVIEWED_SCAN_CLAIM_REVISION_ENABLED==="1";}
export function draftQuantity(draft:SQL,issue:SQL){return sql`COALESCE(${draft}.adjusted_quantity,${issue}.affected_qty)`;}
export function scanBackedInvoice(invoice:SQL){return sql`EXISTS(SELECT 1 FROM mrms_invoice.invoices ri JOIN mrms_invoice.delivery_scans x ON x.store_id=ri.store_id AND x.file_sha256=ri.file_sha256 AND x.document_kind='invoice' AND x.status='review' WHERE ri.id=${invoice})`;}
type Executor=Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

// Called only after explicitly recording a fresh physical count while the
// invoice line is locked. No automatic supplier communication, and never
// revise an issue with any recorded external send (even an older version).
export async function reviseUnsentReviewedClaim(tx:Executor,digest:string,invoice:string,row:number,confirmation:string){
 if(!reviewedClaimRevisionsEnabled())return;
 const fences=await observedLifecycleFences();
 const [candidate]=await tx.execute<{issue:string;version:number;supplier:string;barcode:string|null;basis:string;vat:string;net_cost:string;qty:string}>(sql`
   SELECT r.id::text AS issue,d.version,d.supplier_product_code AS supplier,d.barcode,d.basis,d.vat_rate::text AS vat,
    l.net_unit_cost::text AS net_cost,greatest(l.invoiced_units-c.actual_qty,0)::text AS qty
   FROM mrms_invoice.receiving_issues r
   JOIN mrms_invoice.invoices i ON i.id=r.invoice_id
   JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
   JOIN mrms_invoice.receipt_confirmations c ON c.invoice_id=r.invoice_id AND c.line_row=r.line_row AND c.id=${confirmation}
   JOIN LATERAL(SELECT * FROM mrms_invoice.claim_drafts WHERE issue_id=r.id ORDER BY version DESC LIMIT 1)d ON TRUE
   JOIN mrms_invoice.receipt_confirmations previous ON previous.id=d.confirmation_id
   WHERE r.invoice_id=${invoice} AND r.line_row=${row} AND r.reason='missing'
    AND mrms_identity.store_session_allows(${digest},'invoice','create',i.store_id)
    AND ${scanBackedInvoice(sql`i.id`)}
    AND ${reviewedScanSourceCurrent(sql`i.id`,sql`c.confirmed_at`,fences)}
    AND ${reviewedScanClaimBasis(sql`i.id`,sql`c.line_row`,sql`c.basis`,sql`c.original_line_net`)}
    AND c.basis=d.basis AND c.basis IN ('each','case') AND c.original_line_net=previous.original_line_net
    AND c.original_line_net=round(l.invoiced_units*l.net_unit_cost,2)
    AND (SELECT count(*) FROM mrms_invoice.receiving_issues other WHERE other.invoice_id=r.invoice_id AND other.line_row=r.line_row)=1
    AND NOT EXISTS(SELECT 1 FROM mrms_invoice.claim_dispatch_evidence sent WHERE sent.issue_id=r.id)
 `);
 if(!candidate)return;
 const quantity=candidate.qty,zero=/^0(?:\.0+)?$/.test(quantity);
 const amount=zero?{net:"0.00",vat:"0.00"}:claimDraftAmount(quantity,candidate.net_cost,candidate.vat);
 if(!amount)return;
 await tx.execute(sql`
  INSERT INTO mrms_invoice.claim_drafts(issue_id,version,confirmation_id,prepared_by,supplier_product_code,barcode,basis,vat_rate,net_value,vat_value,adjusted_quantity)
  SELECT ${candidate.issue},${candidate.version+1},${confirmation},s.user_id,${candidate.supplier},${candidate.barcode},${candidate.basis},
   ${candidate.vat}::numeric,${amount.net}::numeric,${amount.vat}::numeric,${quantity}::numeric
  FROM mrms_identity.sessions s WHERE s.token_digest=${digest} ON CONFLICT(issue_id,version) DO NOTHING
 `);
}
