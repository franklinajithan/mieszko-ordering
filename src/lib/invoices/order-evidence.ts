import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { OrderEvidenceLine } from "./order-evidence-input";
import { invoicesEnabled } from "./register";

export function orderEvidenceEnabled() {
  return invoicesEnabled() && process.env.MRMS_ORDER_EVIDENCE_ENABLED === "1";
}

function allowedEvidence(digest: string, invoice: string, delivery: string) {
  return sql`
    SELECT i.id AS invoice_id, d.id AS delivery_id, s.name AS store, i.invoice_ref, i.supplier_ref,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'create', i.store_id) AS can_record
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
type EvidenceScope = { invoice_id: string; delivery_id: string; store: string; invoice_ref: string; supplier_ref: string; can_record: boolean };

export async function orderEvidenceScope(digest: string, invoice: string, delivery: string) {
  const [scope] = await getDb().execute<EvidenceScope>(allowedEvidence(digest, invoice, delivery));
  return scope;
}

export async function recordOrderEvidence(digest: string, invoice: string, delivery: string, input: {
  orderRef: string; expectedDate: string; source: string; lines: OrderEvidenceLine[]; expectedVersion: string | null;
}) {
  // Serialise record/retry across all sessions writing this invoice's evidence.
  return getDb().transaction(async tx => {
    const [scope] = await tx.execute<EvidenceScope>(allowedEvidence(digest, invoice, delivery));
    if (!scope?.can_record) return "forbidden";
    await tx.execute(sql`SELECT id FROM mrms_invoice.invoices WHERE id = ${invoice} FOR UPDATE`);
    const [row] = await tx.execute<{ id: string }>(sql`
      SELECT id FROM mrms_invoice.order_evidence WHERE invoice_id = ${invoice} ORDER BY id DESC LIMIT 1
    `);
    if ((row ? String(row.id) : null) !== input.expectedVersion) return "conflict";
    const [saved] = await tx.execute<{ id: string }>(sql`
      WITH permitted AS (${allowedEvidence(digest, invoice, delivery)})
      INSERT INTO mrms_invoice.order_evidence
        (invoice_id, delivery_import_id, recorded_by, order_ref, expected_date, source_ref, lines)
      SELECT p.invoice_id, p.delivery_id, s.user_id, ${input.orderRef}, ${input.expectedDate}::date,
        ${input.source}, ${JSON.stringify(input.lines)}::jsonb
      FROM permitted p JOIN mrms_identity.sessions s ON s.token_digest = ${digest}
      WHERE p.can_record RETURNING id
    `);
    return saved ? "saved" : "forbidden";
  });
}

export async function latestOrderEvidence(digest: string, invoice: string, delivery: string) {
  const [row] = await getDb().execute<{
    id: string; delivery_import_id: string; order_ref: string; expected_day: string; source_ref: string; lines: OrderEvidenceLine[];
  }>(sql`
    WITH permitted AS (${allowedEvidence(digest, invoice, delivery)})
    SELECT e.id, e.delivery_import_id, e.order_ref, to_char(e.expected_date,'YYYY-MM-DD') AS expected_day,
      e.source_ref, e.lines
    FROM permitted p JOIN mrms_invoice.order_evidence e ON e.invoice_id = p.invoice_id
    ORDER BY e.id DESC LIMIT 1
  `);
  return row;
}
