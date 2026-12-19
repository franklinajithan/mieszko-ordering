import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { OrderEvidenceLine } from "./order-evidence-input";
import type { ReceiptBalanceLine } from "./open-order-balance";
import { invoicesEnabled } from "./register";

export function orderEvidenceEnabled() {
  return invoicesEnabled() && process.env.MRMS_ORDER_EVIDENCE_ENABLED === "1";
}

function allowedEvidence(digest: string, invoice: string, delivery: string) {
  return sql`
    SELECT i.id AS invoice_id, d.id AS delivery_id, s.name AS store, s.code AS store_code, i.invoice_ref, i.supplier_ref,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'create', i.store_id) AS can_record,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'export', i.store_id) AS can_export
    FROM mrms_invoice.invoices i
    JOIN mrms_delivery.imports d ON d.id = ${delivery} AND d.store_id = i.store_id
    JOIN public.stores s ON s.id = i.store_id
    WHERE i.id = ${invoice}
      AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', i.store_id)
      AND mrms_identity.store_session_allows(${digest}, 'delivery', 'view', i.store_id)
      AND EXISTS (SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id = d.id
        AND o.supplier_ref = i.supplier_ref AND o.normalised_values->>'invoiceNumber' = i.invoice_ref)
  `;
}
type EvidenceScope = { invoice_id: string; delivery_id: string; store: string; store_code: string; invoice_ref: string; supplier_ref: string; can_record: boolean; can_export: boolean };

export async function orderEvidenceScope(digest: string, invoice: string, delivery: string) {
  const [scope] = await getDb().execute<EvidenceScope>(allowedEvidence(digest, invoice, delivery));
  return scope;
}

export async function recordOrderEvidence(digest: string, invoice: string, delivery: string, input: {
  orderRef: string; expectedDate: string; source: string; lines: OrderEvidenceLine[]; expectedVersion: string | null;
  file?: { name: string; sha: string; bytes: Buffer };
}) {
  // Serialise record/retry across all sessions writing this invoice's evidence.
  return getDb().transaction(async tx => {
    const [scope] = await tx.execute<EvidenceScope>(allowedEvidence(digest, invoice, delivery));
    if (!scope?.can_record) return "forbidden";
    await tx.execute(sql`SELECT id FROM mrms_invoice.invoices WHERE id = ${invoice} FOR UPDATE`);
    if (input.file) {
      const [existing] = await tx.execute<{ id: string }>(sql`
        SELECT id FROM mrms_invoice.order_evidence WHERE invoice_id = ${invoice}
          AND delivery_import_id = ${delivery} AND source_file_sha256 = ${input.file.sha}
      `);
      if (existing) return "duplicate";
    }
    const [row] = await tx.execute<{ id: string }>(sql`
      SELECT id FROM mrms_invoice.order_evidence WHERE invoice_id = ${invoice} ORDER BY id DESC LIMIT 1
    `);
    if ((row ? String(row.id) : null) !== input.expectedVersion) return "conflict";
    const [saved] = await tx.execute<{ id: string }>(sql`
      WITH permitted AS (${allowedEvidence(digest, invoice, delivery)})
      INSERT INTO mrms_invoice.order_evidence
        (invoice_id, delivery_import_id, recorded_by, order_ref, expected_date, source_ref, lines, source_file_name, source_file_sha256, source_file)
      SELECT p.invoice_id, p.delivery_id, s.user_id, ${input.orderRef}, ${input.expectedDate}::date,
        ${input.source}, ${JSON.stringify(input.lines)}::jsonb, ${input.file?.name ?? null}, ${input.file?.sha ?? null}, ${input.file?.bytes ?? null}
      FROM permitted p JOIN mrms_identity.sessions s ON s.token_digest = ${digest}
      WHERE p.can_record RETURNING id
    `);
    return saved ? "saved" : "forbidden";
  });
}

export async function latestOrderEvidence(digest: string, invoice: string, delivery: string) {
  const [row] = await getDb().execute<{
    id: string; delivery_import_id: string; order_ref: string; expected_day: string; source_ref: string; source_file_name: string | null; lines: OrderEvidenceLine[];
  }>(sql`
    WITH permitted AS (${allowedEvidence(digest, invoice, delivery)})
    SELECT e.id, e.delivery_import_id, e.order_ref, to_char(e.expected_date,'YYYY-MM-DD') AS expected_day,
      e.source_ref, e.source_file_name, e.lines
    FROM permitted p JOIN mrms_invoice.order_evidence e ON e.invoice_id = p.invoice_id
    ORDER BY e.id DESC LIMIT 1
  `);
  return row;
}

export async function originalOrderEvidence(digest: string, invoice: string, delivery: string, evidence: string) {
  const [result] = await getDb().execute<{ source_file_name: string; source_file: Buffer }>(sql`
    WITH permitted AS (${allowedEvidence(digest, invoice, delivery)})
    SELECT e.source_file_name, e.source_file
    FROM permitted p JOIN mrms_invoice.order_evidence e ON e.invoice_id = p.invoice_id AND e.delivery_import_id = p.delivery_id
    WHERE p.can_export AND e.id = ${evidence} AND e.source_file IS NOT NULL
  `);
  return result;
}

export function splitOrderReceiptOptions(digest:string,invoice:string){
  return getDb().execute<{id:string;name:string}>(sql`
    SELECT d.id::text,d.original_name AS name FROM mrms_invoice.invoices i
    JOIN mrms_delivery.imports d ON d.store_id=i.store_id
    WHERE i.id=${invoice}
      AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
      AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
      AND EXISTS(SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id=d.id
        AND o.supplier_ref=i.supplier_ref AND o.normalised_values->>'invoiceNumber'=i.invoice_ref)
    ORDER BY d.id DESC LIMIT 30`);
}

export function splitOrderReceiptRows(digest:string,invoice:string,imports:string[]){
  if(imports.length<1||imports.length>8)return Promise.resolve([] as ReceiptBalanceLine[]);
  const ids=sql.join(imports.map(id=>sql`${id}::bigint`),sql`, `);
  return getDb().execute<ReceiptBalanceLine>(sql`
    SELECT d.id::text AS import_id,o.delivery_ref,o.business_date::text AS business_day,
      NULLIF(o.normalised_values->>'itemCode','') AS item_code,
      CASE WHEN bool_or(o.delivered_quantity<0 OR o.delivered_quantity IS NULL) THEN 'invalid'
        ELSE trim_scale(sum(o.delivered_quantity))::text END AS quantity
    FROM mrms_invoice.invoices i JOIN mrms_delivery.imports d ON d.store_id=i.store_id AND d.id IN (${ids})
    JOIN mrms_delivery.observations o ON o.import_id=d.id AND o.supplier_ref=i.supplier_ref
      AND o.normalised_values->>'invoiceNumber'=i.invoice_ref
    WHERE i.id=${invoice}
      AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
      AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
    GROUP BY d.id,o.delivery_ref,o.business_date,NULLIF(o.normalised_values->>'itemCode','')
    ORDER BY d.id,o.delivery_ref,o.business_date,item_code LIMIT 5001`);
}
