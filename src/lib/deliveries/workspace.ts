import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";

export async function deliveryWorkspaceSummary(digest:string,id:string){
  const [r]=await getDb().execute<{groups:number;missing_item_codes:number;missing_invoice_refs:number}>(sql`
    SELECT count(DISTINCT (o.supplier_ref,o.delivery_ref,o.business_date))::int AS groups,
      count(*) FILTER(WHERE NULLIF(btrim(o.normalised_values->>'itemCode'),'') IS NULL)::int AS missing_item_codes,
      count(*) FILTER(WHERE NULLIF(btrim(o.normalised_values->>'invoiceNumber'),'') IS NULL)::int AS missing_invoice_refs
    FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
    WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`);
  return r;
}
function scopedWorkspaceInvoices(digest:string,id:string){
  return sql`
    SELECT inv.id,inv.invoice_ref AS reference,inv.supplier_ref AS supplier,inv.invoice_date,
      inv.store_id,inv.review_version,
      mrms_identity.store_session_allows(${digest},'invoice','export',d.store_id) AS can_export
    FROM mrms_delivery.imports d JOIN mrms_invoice.invoices inv ON inv.store_id=d.store_id
    WHERE d.id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',d.store_id)
      AND mrms_identity.store_session_allows(${digest},'invoice','view',d.store_id)
      AND EXISTS(SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id=d.id AND o.supplier_ref=inv.supplier_ref
        AND o.normalised_values->>'invoiceNumber'=inv.invoice_ref)
    ORDER BY inv.id DESC LIMIT 51`;
}
export function deliveryWorkspaceInvoices(digest:string,id:string){
  return getDb().execute<{id:string;reference:string;supplier:string;can_export:boolean}>(sql`
    SELECT id::text,reference,supplier,can_export FROM (${scopedWorkspaceInvoices(digest,id)}) scoped ORDER BY scoped.id DESC`);
}
export function deliveryWorkspaceInvoiceOverview(digest:string,id:string){
  return getDb().execute<{
    id:string;reference:string;supplier:string;invoice_date:string;review:string|null;
    reviewed_here:boolean;gross:string|null;paid:string|null;credits:string|null;open:string|null;
  }>(sql`
    WITH scoped AS (${scopedWorkspaceInvoices(digest,id)})
    SELECT i.id::text,i.reference,i.supplier,i.invoice_date::text,
      r.outcome AS review,COALESCE(r.delivery_import_id=${id},false) AS reviewed_here,
      t.gross_amount::text AS gross,
      CASE WHEN t.gross_amount IS NOT NULL THEN a.paid::text END AS paid,
      CASE WHEN t.gross_amount IS NOT NULL THEN a.credits::text END AS credits,
      (t.gross_amount-a.paid-a.credits)::text AS open
    FROM scoped i
    LEFT JOIN mrms_invoice.reviews r ON r.invoice_id=i.id AND r.review_version=i.review_version
    LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=i.id
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(v.gross_amount) FILTER (WHERE e.evidence_type='bank_payment'),0::numeric(20,2)) AS paid,
        COALESCE(SUM(v.gross_amount) FILTER (WHERE e.evidence_type='credit_note'),0::numeric(20,2)) AS credits
      FROM mrms_invoice.settlement_allocations v
      JOIN mrms_invoice.settlement_evidence e ON e.id=v.evidence_id AND e.store_id=i.store_id AND e.supplier_ref=i.supplier
      WHERE v.invoice_id=i.id
    ) a
    ORDER BY i.id DESC`);
}
export function deliveryWorkspaceDocumentGroups(digest:string,id:string,after:number){
  return getDb().execute<{row:number;reference:string;supplier:string;day:string}>(sql`
    SELECT min(o.source_row) AS row,o.delivery_ref AS reference,o.supplier_ref AS supplier,o.business_date::text AS day
    FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
    WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
      AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
    GROUP BY o.delivery_ref,o.supplier_ref,o.business_date HAVING min(o.source_row)>${after}
    ORDER BY min(o.source_row) LIMIT 31`);
}
