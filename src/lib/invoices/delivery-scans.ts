import "server-only";
import type { DocumentKind } from "./delivery-document-kinds";
import type { ReceiptEvidenceLine } from "./draft-receipt-match";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { invoicesEnabled } from "./register";
import { invoiceScanRequest, parseInvoiceResponse, type ExtractedInvoice, type ScanMime } from "./scan-extraction";

export const scanMaxBytes = 4 * 1024 * 1024;
export const scanEnabled = () => invoicesEnabled() && process.env.MRMS_INVOICE_SCAN_ENABLED === "1";
export const providerReady = () => process.env.MRMS_INVOICE_SCAN_ALLOW_EXTERNAL === "1" && !!process.env.OPENAI_API_KEY;
type Target = { store_id: number; store: string; delivery_ref: string; supplier_ref: string; day: string; can_upload: boolean; can_export: boolean };
type Scan = { id: string; document_kind: DocumentKind; file_name: string; status: string; extracted: ExtractedInvoice | null; existing_invoice: string | null; registered_scan: string | null };

function targetCte(digest: string, id: string, row: number) {
  return sql`
    SELECT d.store_id, s.name AS store, o.delivery_ref, o.supplier_ref, o.business_date,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'create', d.store_id) AS can_upload,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'export', d.store_id) AS can_export
    FROM mrms_delivery.imports d
    JOIN mrms_delivery.observations o ON o.import_id = d.id AND o.source_row = ${row}
    JOIN public.stores s ON s.id = d.store_id
    WHERE d.id = ${id}
      AND mrms_identity.store_session_allows(${digest}, 'delivery', 'view', d.store_id)
      AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', d.store_id)
  `;
}

export async function deliveryScanDetails(digest: string, id: string, row: number, scanId: string | null) {
  const [target] = await getDb().execute<Target>(sql`
    SELECT t.*, to_char(t.business_date, 'YYYY-MM-DD') AS day FROM (${targetCte(digest, id, row)}) t
  `);
  if (!target) return null;
  const scans = await getDb().execute<Scan>(sql`
    WITH target AS (${targetCte(digest, id, row)})
    SELECT x.id, x.file_name, x.status, x.document_kind, CASE WHEN x.id = ${scanId}::bigint THEN x.extracted END AS extracted,
      i.id AS existing_invoice, CASE WHEN i.file_sha256=x.file_sha256 THEN i.id::text END AS registered_scan
    FROM target t
    JOIN mrms_invoice.delivery_scans x ON x.store_id = t.store_id
    JOIN mrms_delivery.observations o ON o.import_id = x.import_id AND o.source_row = x.source_row
      AND (o.delivery_ref, o.supplier_ref, o.business_date) = (t.delivery_ref, t.supplier_ref, t.business_date)
    LEFT JOIN mrms_invoice.invoices i ON x.id = ${scanId}::bigint AND i.store_id = t.store_id
      AND i.supplier_ref = t.supplier_ref AND i.invoice_ref = x.extracted->>'invoiceNumber'
    ORDER BY (x.id = ${scanId}::bigint) DESC NULLS LAST, x.id DESC LIMIT 51
  `);
  const registered = await getDb().execute<{id:string; invoice_ref:string; file_name:string}>(sql`
    WITH target AS (${targetCte(digest, id, row)})
    SELECT i.id::text, i.invoice_ref, i.file_name
    FROM target t JOIN mrms_invoice.invoices i ON i.store_id=t.store_id AND i.supplier_ref=t.supplier_ref
    WHERE EXISTS (
      SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id=${id}
        AND (o.delivery_ref,o.supplier_ref,o.business_date)=(t.delivery_ref,t.supplier_ref,t.business_date)
        AND o.normalised_values->>'invoiceNumber'=i.invoice_ref
    ) ORDER BY i.id DESC LIMIT 51
  `);
  return { target, scans, registered };
}

export async function saveDeliveryScan(digest: string, id: string, row: number, file: {
  bytes: Buffer; mime: ScanMime; name: string; kind: DocumentKind;
}, startScan: boolean) {
  const hash = createHash("sha256").update(file.bytes).digest("hex");
  const [result] = await getDb().execute<{ allowed: boolean; id: string | null }>(sql`
    WITH target AS (${targetCte(digest, id, row)}), added AS (
      INSERT INTO mrms_invoice.delivery_scans
        (store_id, import_id, source_row, uploaded_by, file_name, file_sha256, mime_type, original_file, document_kind, status)
      SELECT t.store_id, ${id}, ${row}, s.user_id, ${file.name}, ${hash}, ${file.mime}, ${file.bytes}, ${file.kind},
        ${startScan && file.kind === "invoice" ? "scanning" : "unscanned"}
      FROM target t CROSS JOIN mrms_identity.sessions s WHERE t.can_upload AND s.token_digest = ${digest}
      ON CONFLICT (store_id, file_sha256) DO NOTHING RETURNING id
    )
    SELECT EXISTS (SELECT 1 FROM target WHERE can_upload) AS allowed, (SELECT id FROM added) AS id
  `);
  return result;
}

// Reuse the immutable original. One concurrent request can acquire the scan;
 // completed results and in-flight attempts cannot be submitted again.
export async function acquireDeliveryScanRetry(digest: string, id: string, row: number, scanId: string) {
  if (!providerReady()) return null;
  const [attempt] = await getDb().execute<{id:string; original_file:Buffer; mime_type:ScanMime}>(sql`
    WITH target AS (${targetCte(digest,id,row)})
    UPDATE mrms_invoice.delivery_scans x SET status='scanning'
    FROM target t, mrms_delivery.observations o
    WHERE x.id=${scanId} AND x.store_id=t.store_id AND t.can_upload
      AND x.document_kind='invoice' AND x.status IN ('unscanned','failed')
      AND o.import_id=x.import_id AND o.source_row=x.source_row
      AND (o.delivery_ref,o.supplier_ref,o.business_date)=(t.delivery_ref,t.supplier_ref,t.business_date)
    RETURNING x.id::text,x.original_file,x.mime_type
  `);
  return attempt ?? null;
}

export async function finishDeliveryScan(id: string, bytes: Buffer, mime: ScanMime) {
  let extracted: ExtractedInvoice | null = null;
  try {
    if (!providerReady()) throw new Error("Not configured");
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(invoiceScanRequest(bytes, mime, process.env.MRMS_INVOICE_SCAN_MODEL || "gpt-4.1-mini")),
      signal: AbortSignal.timeout(45000), redirect: "error", cache: "no-store",
    });
    if (!response.ok) throw new Error("Extraction unavailable");
    extracted = parseInvoiceResponse(await response.json());
  } catch {
    // The uploaded original is kept for review and no document details are logged.
  }
  await getDb().execute(sql`
    UPDATE mrms_invoice.delivery_scans
    SET status = ${extracted ? "review" : "failed"}, extracted = ${extracted ? JSON.stringify(extracted) : null}::jsonb
    WHERE id = ${id} AND status = 'scanning' AND document_kind = 'invoice'
  `);
}

export async function originalScanFile(digest: string, id: string, row: number, scanId: string) {
  const [file] = await getDb().execute<{ file_name: string; original_file: Buffer }>(sql`
    WITH target AS (${targetCte(digest, id, row)})
    SELECT x.file_name, x.original_file FROM target t
    JOIN mrms_invoice.delivery_scans x ON x.store_id = t.store_id AND x.id = ${scanId}
    JOIN mrms_delivery.observations o ON o.import_id = x.import_id AND o.source_row = x.source_row
      AND (o.delivery_ref, o.supplier_ref, o.business_date) = (t.delivery_ref, t.supplier_ref, t.business_date)
    WHERE mrms_identity.store_session_allows(${digest}, 'invoice', 'export', t.store_id)
  `);
  return file;
}

export function scanReceiptEvidence(digest: string, id: string, row: number) {
  return getDb().execute<ReceiptEvidenceLine>(sql`
    WITH target AS (${targetCte(digest, id, row)})
    SELECT o.source_row AS row, NULLIF(o.normalised_values->>'itemCode','') AS item_code,
      NULLIF(o.normalised_values->>'barcode','') AS barcode, NULLIF(o.normalised_values->>'supplierProductCode','') AS supplier_code,
      NULLIF(o.normalised_values->>'productName','') AS product_name, o.delivered_quantity::text AS quantity, NULLIF(o.normalised_values->>'unitOfMeasure','') AS unit,
      NULLIF(o.normalised_values->>'unitCost','') AS unit_cost, NULLIF(o.normalised_values->>'caseSize','') AS case_size
    FROM target t JOIN mrms_delivery.observations o
      ON o.import_id = ${id} AND (o.delivery_ref,o.supplier_ref,o.business_date)=(t.delivery_ref,t.supplier_ref,t.business_date)
    ORDER BY o.source_row
  `);
}
