import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";

export type ReceiptFollowup = {
  row:number;item_code:string;previous_id:string;previous_name:string;
  current_id:string;current_name:string;latest_at:string;billed:string;reported:string;
  confirmed_qty:string|null;confirmed_basis:string|null;status:string;
};

// Derived, stable invoice-line questions. A newer scan is not a physical count.
// Only the latest exact single-group snapshot is considered; split receipts and
// ambiguous groups stay in the separate allocation review workflow.
export function receiptFollowups(digest:string,invoice:string,delivery:string) {
  return getDb().execute<ReceiptFollowup>(sql`
    WITH scoped AS MATERIALIZED (
      SELECT i.id,i.store_id,i.invoice_ref,i.supplier_ref,d.id AS current_id,
        d.original_name AS current_name,d.created_at AS current_at
      FROM mrms_invoice.invoices i JOIN mrms_delivery.imports d ON d.store_id=i.store_id
      WHERE i.id=${invoice} AND d.id=${delivery}
        AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
        AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
    ), groups AS (
      SELECT DISTINCT o.delivery_ref,o.business_date
      FROM scoped s JOIN mrms_delivery.observations o ON o.import_id=s.current_id
        AND o.supplier_ref=s.supplier_ref AND o.normalised_values->>'invoiceNumber'=s.invoice_ref
    ), chosen AS (
      SELECT s.*,g.delivery_ref,g.business_date FROM scoped s CROSS JOIN groups g
      WHERE (SELECT count(*) FROM groups)=1
        AND NOT EXISTS(SELECT 1 FROM mrms_delivery.imports d JOIN mrms_delivery.observations o ON o.import_id=d.id
          WHERE d.store_id=s.store_id AND d.id>s.current_id AND o.supplier_ref=s.supplier_ref
            AND o.delivery_ref=g.delivery_ref AND o.business_date=g.business_date)
        AND NOT EXISTS(SELECT 1 FROM mrms_delivery.imports d JOIN mrms_delivery.observations o ON o.import_id=d.id
          WHERE d.store_id=s.store_id AND o.supplier_ref=s.supplier_ref
            AND o.normalised_values->>'invoiceNumber'=s.invoice_ref
            AND (o.delivery_ref<>g.delivery_ref OR o.business_date<>g.business_date))
    ), previous AS (
      SELECT DISTINCT d.id,d.original_name,d.created_at
      FROM chosen c JOIN mrms_delivery.imports d ON d.store_id=c.store_id AND d.id<c.current_id
      JOIN mrms_delivery.observations o ON o.import_id=d.id AND o.supplier_ref=c.supplier_ref
        AND o.delivery_ref=c.delivery_ref AND o.business_date=c.business_date
        AND o.normalised_values->>'invoiceNumber'=c.invoice_ref
    ), reported AS (
      SELECT o.normalised_values->>'itemCode' AS code,sum(o.delivered_quantity) AS qty
      FROM chosen c JOIN mrms_delivery.observations o ON o.import_id=c.current_id
        AND o.supplier_ref=c.supplier_ref AND o.delivery_ref=c.delivery_ref AND o.business_date=c.business_date
        AND o.normalised_values->>'invoiceNumber'=c.invoice_ref
      GROUP BY o.normalised_values->>'itemCode'
    )
    SELECT l.source_row AS row,l.item_code,p.id::text AS previous_id,p.original_name AS previous_name,
      c.current_id::text,c.current_name,to_char(c.current_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI:SS') AS latest_at,
      trim_scale(l.invoiced_units)::text AS billed,trim_scale(r.qty)::text AS reported,
      trim_scale(v.actual_qty)::text AS confirmed_qty,v.basis AS confirmed_basis,
      CASE WHEN v.id IS NULL THEN 'Physical receipt needs confirmation'
        WHEN v.actual_qty<l.invoiced_units THEN 'Physical count recorded · review separately'
        ELSE 'Physical count recorded · verify basis' END AS status
    FROM chosen c JOIN mrms_invoice.lines l ON l.invoice_id=c.id
    JOIN reported r ON r.code=l.item_code AND r.qty=l.invoiced_units
    JOIN LATERAL (
      SELECT p.* FROM previous p WHERE NOT EXISTS(
        SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id=p.id AND o.supplier_ref=c.supplier_ref
          AND o.delivery_ref=c.delivery_ref AND o.business_date=c.business_date
          AND o.normalised_values->>'invoiceNumber'=c.invoice_ref AND o.normalised_values->>'itemCode'=l.item_code
      ) ORDER BY p.id LIMIT 1
    ) p ON TRUE
    LEFT JOIN LATERAL (
      SELECT v.id,v.actual_qty,v.basis FROM mrms_invoice.receipt_confirmations v
      WHERE v.invoice_id=c.id AND v.line_row=l.source_row AND v.confirmed_at>=p.created_at
      ORDER BY v.id DESC LIMIT 1
    ) v ON TRUE
    ORDER BY l.source_row LIMIT 501
  `);
}
