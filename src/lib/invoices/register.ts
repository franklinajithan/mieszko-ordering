import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { readInvoiceWorkbook } from "./workbook";

export function invoicesEnabled() {
  return process.env.MRMS_INVOICES_ENABLED === "1";
}

export async function canViewInvoices(digest: string) {
  const [access] = await getDb().execute<{ allowed: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.stores
      WHERE mrms_identity.store_session_allows(${digest}, 'invoice', 'view', id)) AS allowed
  `);
  return access.allowed;
}

export function invoiceUploadStores(digest: string, store?: number) {
  return getDb().execute<{ id: number; name: string; code: string }>(sql`
    SELECT id, name, code FROM public.stores
    WHERE mrms_identity.store_session_allows(${digest}, 'invoice', 'create', id)
      ${store === undefined ? sql`` : sql`AND id = ${store}`} ORDER BY name
  `);
}

type InvoiceHeader = { id: string; store: string; supplier_ref: string; invoice_ref: string; day: string; can_export: boolean };
const headers = sql`i.id, s.name AS store, i.supplier_ref, i.invoice_ref,
  to_char(i.invoice_date, 'YYYY-MM-DD') AS day`;

export function listInvoices(digest: string, before: string | null) {
  return getDb().execute<Omit<InvoiceHeader, "can_export"> & { outcome: ReviewOutcome | null }>(sql`
    WITH allowed AS MATERIALIZED (
      SELECT id, name FROM public.stores WHERE mrms_identity.store_session_allows(${digest}, 'invoice', 'view', id)
    )
    SELECT ${headers}, r.outcome FROM allowed s CROSS JOIN LATERAL (
      SELECT id, supplier_ref, invoice_ref, invoice_date, review_version FROM mrms_invoice.invoices
      WHERE store_id = s.id ${before ? sql`AND id < ${before}` : sql``}
      ORDER BY id DESC LIMIT 31
    ) i LEFT JOIN mrms_invoice.reviews r ON r.invoice_id = i.id AND r.review_version = i.review_version
    ORDER BY i.id DESC LIMIT 31
  `);
}

export function createInvoice(input: {
  digest: string; store: number; bytes: Buffer; name: string; invoice: Awaited<ReturnType<typeof readInvoiceWorkbook>>;
}) {
  const { digest, store, bytes, name, invoice } = input;
  const digestFile = createHash("sha256").update(bytes).digest("hex");
  return getDb().transaction(async tx => {
    const [result] = await tx.execute<{ permitted: boolean; id: string | null }>(sql`
      WITH allowed AS (
        SELECT user_id FROM mrms_identity.sessions WHERE token_digest = ${digest}
          AND mrms_identity.store_session_allows(${digest}, 'invoice', 'create', ${store})
      ), added AS (
        INSERT INTO mrms_invoice.invoices (store_id, imported_by, supplier_ref, invoice_ref, invoice_date, file_name, file_sha256, original_file)
        SELECT ${store}, user_id, ${invoice.header.supplier}, ${invoice.header.reference}, ${invoice.header.date},
          ${name}, ${digestFile}, ${bytes}
        FROM allowed ON CONFLICT DO NOTHING RETURNING id
      )
      SELECT EXISTS(SELECT 1 FROM allowed) AS permitted, (SELECT id FROM added) AS id
    `);
    if (!result.permitted) return { result: "forbidden" } as const;
    if (!result.id) return { result: "duplicate" } as const;
    await tx.execute(sql`
      INSERT INTO mrms_invoice.lines (invoice_id, source_row, item_code, invoiced_units, net_unit_cost)
      SELECT ${result.id}, source_row, item_code, invoiced_units, net_unit_cost
      FROM jsonb_to_recordset(${JSON.stringify(invoice.lines)}::jsonb)
        AS line(source_row integer, item_code text, invoiced_units numeric, net_unit_cost numeric)
    `);
    return { result: "saved", id: result.id } as const;
  });
}

export async function invoiceHeader(digest: string, id: string) {
  const [data] = await getDb().execute<InvoiceHeader & { can_approve: boolean; review_version: number }>(sql`
    SELECT ${headers}, i.review_version,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'export', i.store_id) AS can_export,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'approve', i.store_id) AS can_approve
    FROM mrms_invoice.invoices i JOIN public.stores s ON s.id = i.store_id
    WHERE i.id = ${id} AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', i.store_id)
  `);
  return data;
}

export async function invoiceOriginal(digest: string, id: string) {
  const [data] = await getDb().execute<{ file_name: string; original_file: Buffer }>(sql`
    SELECT file_name, original_file FROM mrms_invoice.invoices WHERE id = ${id}
      AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', store_id)
      AND mrms_identity.store_session_allows(${digest}, 'invoice', 'export', store_id)
  `);
  return data;
}

export function invoiceEvidenceOptions(digest: string, id: string) {
  return getDb().execute<{ id: string; name: string }>(sql`
    SELECT d.id, d.original_name AS name FROM mrms_invoice.invoices i
    JOIN mrms_delivery.imports d ON d.store_id = i.store_id
    WHERE i.id = ${id} AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', i.store_id)
      AND EXISTS (SELECT 1 FROM mrms_delivery.observations o WHERE o.import_id = d.id
        AND o.supplier_ref = i.supplier_ref AND (o.normalised_values->>'invoiceNumber') = i.invoice_ref)
    ORDER BY d.id DESC LIMIT 30
  `);
}

export type ReconciliationRow = {
  code: string; invoice_qty: string | null; invoice_cost: string | null;
  delivery_qty: string | null; delivery_min_cost: string | null; delivery_max_cost: string | null;
  quantity_status: string; reported_price_difference: boolean | null; reported_net_difference:string|null;
};

function comparisonCtes(digest: string, id: string, evidence: string | null) {
  return sql`
    WITH authorised AS (
      SELECT id, store_id, supplier_ref, invoice_ref FROM mrms_invoice.invoices WHERE id = ${id}
        AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', store_id)
    ), candidates AS MATERIALIZED (
      SELECT NULLIF(o.normalised_values->>'itemCode', '') AS code, o.delivered_quantity AS qty,
        CASE WHEN o.normalised_values->>'unitCost' ~ '^-?[0-9]+([.][0-9]+)?$'
          THEN (o.normalised_values->>'unitCost')::numeric END AS cost
      FROM authorised i JOIN mrms_delivery.imports d ON d.store_id = i.store_id AND d.id = ${evidence}::bigint
      JOIN mrms_delivery.observations o ON o.import_id = d.id AND o.supplier_ref = i.supplier_ref
        AND (o.normalised_values->>'invoiceNumber') = i.invoice_ref
    ), deliveries AS (
      SELECT code, sum(qty) AS qty, min(cost) AS min_cost, max(cost) AS max_cost, count(cost) = count(*) AS complete_prices, sum(qty*cost) AS reported_value
      FROM candidates WHERE code IS NOT NULL GROUP BY code
    ), invoice_lines AS (
      SELECT line.* FROM mrms_invoice.lines line JOIN authorised i ON i.id = line.invoice_id
    ), compared AS (
      SELECT COALESCE(l.item_code, d.code) AS code,
        trim_scale(l.invoiced_units)::text AS invoice_qty, trim_scale(l.net_unit_cost)::text AS invoice_cost,
        trim_scale(d.qty)::text AS delivery_qty, trim_scale(d.min_cost)::text AS delivery_min_cost,
        trim_scale(d.max_cost)::text AS delivery_max_cost,
        CASE WHEN ${evidence === null} THEN 'Select evidence'
          WHEN l.item_code IS NULL THEN 'Delivery only'
          WHEN d.code IS NULL THEN 'Invoice only'
          WHEN l.invoiced_units <> d.qty THEN 'Quantity differs'
          ELSE 'Quantity agrees' END AS quantity_status,
        CASE WHEN d.complete_prices IS TRUE AND l.item_code IS NOT NULL
          THEN l.net_unit_cost <> d.min_cost OR l.net_unit_cost <> d.max_cost
          ELSE NULL END AS reported_price_difference,
        CASE WHEN l.item_code IS NOT NULL AND d.complete_prices IS TRUE
          THEN trim_scale(l.invoiced_units*l.net_unit_cost-d.reported_value)::text END AS reported_net_difference
      FROM invoice_lines l FULL JOIN deliveries d ON l.item_code = d.code
    )`;
}

export type ComparisonSummary = {
  lines:number;issue_lines:number;positive_lines:number;negative_lines:number;unknown_lines:number;
  positive:string;negative:string;net:string;
};
function comparisonSummarySql() {
  return sql`(SELECT jsonb_build_object(
    'lines',count(*)::int,
    'issue_lines',count(*) FILTER(WHERE quantity_status<>'Quantity agrees' OR reported_price_difference IS DISTINCT FROM false)::int,
    'positive_lines',count(*) FILTER(WHERE reported_net_difference::numeric>0)::int,
    'negative_lines',count(*) FILTER(WHERE reported_net_difference::numeric<0)::int,
    'unknown_lines',count(*) FILTER(WHERE reported_net_difference IS NULL)::int,
    'positive',COALESCE(sum(reported_net_difference::numeric) FILTER(WHERE reported_net_difference::numeric>0),0)::text,
    'negative',COALESCE(sum(reported_net_difference::numeric) FILTER(WHERE reported_net_difference::numeric<0),0)::text,
    'net',COALESCE(sum(reported_net_difference::numeric),0)::text)
    FROM compared)`;
}
export type ComparisonSubset = "all" | "missing" | "prices";
function comparisonSubset(subset:ComparisonSubset){
  if(subset==="missing")return sql`AND invoice_qty IS NOT NULL AND (delivery_qty IS NULL OR delivery_qty::numeric < invoice_qty::numeric)`;
  if(subset==="prices")return sql`AND reported_price_difference IS TRUE`;
  return sql``;
}
export async function invoiceComparison(digest: string, id: string, evidence: string | null, after: string, subset:ComparisonSubset="all") {
  const [result] = await getDb().execute<{ unkeyed: number; rows: ReconciliationRow[]; summary:ComparisonSummary }>(sql`
    ${comparisonCtes(digest, id, evidence)}, page AS (
      SELECT * FROM compared WHERE code > ${after} ${comparisonSubset(subset)} ORDER BY code LIMIT 51
    )
    SELECT (SELECT count(*)::int FROM candidates WHERE code IS NULL) AS unkeyed,
      ${comparisonSummarySql()} AS summary,
      COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY code) FROM page), '[]'::jsonb) AS rows
    FROM authorised
  `);
  return result;
}

export async function invoiceReportRows(digest: string, id: string, evidence: string|null, exceptions: boolean, subset:ComparisonSubset="all") {
  const [result]=await getDb().execute<{unkeyed:number;rows:ReconciliationRow[];summary:ComparisonSummary}>(sql`
    ${comparisonCtes(digest,id,evidence)}, report AS (
      SELECT * FROM compared
      WHERE (${!exceptions} OR quantity_status <> 'Quantity agrees' OR reported_price_difference IS DISTINCT FROM FALSE) ${comparisonSubset(subset)}
      ORDER BY code LIMIT 2001
    )
    SELECT (SELECT count(*)::int FROM candidates WHERE code IS NULL) AS unkeyed,
      ${comparisonSummarySql()} AS summary,
      COALESCE((SELECT jsonb_agg(to_jsonb(report) ORDER BY code) FROM report),'[]'::jsonb) AS rows
    FROM authorised a WHERE mrms_identity.store_session_allows(${digest},'invoice','export',a.store_id)
  `);
  return result;
}

type ReviewOutcome = "needs_review" | "reconciled";

export function invoiceReviews(digest: string, id: string, before: number | null) {
  return getDb().execute<{
    version: number; outcome: ReviewOutcome; reviewer: string; day: string; name: string | null; notes: string;
  }>(sql`
    SELECT r.review_version AS version, r.outcome, u.display_name AS reviewer,
      to_char(r.reviewed_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS day,
      d.original_name AS name, r.notes
    FROM mrms_invoice.reviews r
    JOIN mrms_invoice.invoices i ON i.id = r.invoice_id
    JOIN mrms_identity.users u ON u.id = r.reviewer_id
    LEFT JOIN mrms_delivery.imports d ON d.id = r.delivery_import_id
    WHERE i.id = ${id} AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', i.store_id)
      ${before === null ? sql`` : sql`AND r.review_version < ${before}`}
    ORDER BY r.review_version DESC LIMIT 11
  `);
}

export async function recordInvoiceReview(input: {
  digest: string; id: string; version: number; evidence: string | null; outcome: ReviewOutcome; basis: boolean; notes: string;
}) {
  const { digest, id, version, evidence, outcome, basis, notes } = input;
  const [saved] = await getDb().execute<{ invoice_id: string }>(sql`
    ${comparisonCtes(digest, id, evidence)}, changed AS (
      UPDATE mrms_invoice.invoices i SET review_version = i.review_version + 1
      FROM authorised a
      WHERE i.id = a.id AND i.review_version = ${version}
        AND mrms_identity.store_session_allows(${digest}, 'invoice', 'approve', a.store_id)
        AND (${evidence === null} OR EXISTS (SELECT 1 FROM candidates))
        AND (${outcome === "needs_review"} OR (
          ${basis} AND ${evidence !== null}
          AND EXISTS (SELECT 1 FROM invoice_lines)
          AND NOT EXISTS (SELECT 1 FROM candidates WHERE code IS NULL)
          AND NOT EXISTS (
            SELECT 1 FROM compared WHERE quantity_status <> 'Quantity agrees'
              OR reported_price_difference IS DISTINCT FROM false
          )
        ))
      RETURNING i.id, i.review_version
    )
    INSERT INTO mrms_invoice.reviews (invoice_id, review_version, delivery_import_id, reviewer_id, outcome, verified_basis, notes)
    SELECT changed.id, changed.review_version, ${evidence}, session.user_id, ${outcome}, ${basis}, ${notes}
    FROM changed JOIN mrms_identity.sessions session ON session.token_digest = ${digest}
    RETURNING invoice_id
  `);
  return Boolean(saved);
}
