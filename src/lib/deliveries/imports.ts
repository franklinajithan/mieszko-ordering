import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { DeliveryWorkbookMapping } from "./workbook";
import type { decodeDeliveryUpload } from "./upload";

export function deliveryImportsEnabled() {
  return process.env.MRMS_DELIVERY_IMPORT_ENABLED === "1";
}

export async function deliveryNavigation(digest: string) {
  const [access] = await getDb().execute<{ delivery: boolean; purchase: boolean; quality: boolean }>(sql`
    SELECT
      EXISTS (SELECT 1 FROM public.stores WHERE
        mrms_identity.store_session_allows(${digest}, 'delivery', 'view', id) OR
        mrms_identity.store_session_allows(${digest}, 'delivery', 'create', id)) AS delivery,
      EXISTS (SELECT 1 FROM public.stores WHERE
        mrms_identity.store_session_allows(${digest}, 'purchase', 'view', id)) AS purchase,
      EXISTS (SELECT 1 FROM public.stores WHERE
        mrms_identity.store_session_allows(${digest}, 'delivery_quality', 'view', id)) AS quality
  `);
  return access;
}

export async function deliveryStoreForUpload(digest: string, store: number) {
  const [entry] = await getDb().execute<{ id: number; name: string; code: string }>(sql`
    SELECT id, name, code FROM public.stores WHERE id = ${store}
      AND mrms_identity.store_session_allows(${digest}, 'delivery', 'create', id)
  `);
  return entry;
}

export async function deliveryHistory(digest: string, before: string | null) {
  const stores = await getDb().execute<{ id: number; name: string; code: string }>(sql`
    SELECT id, name, code FROM public.stores
    WHERE mrms_identity.store_session_allows(${digest}, 'delivery', 'create', id)
    ORDER BY name
  `);
  const imports = await getDb().execute<{
    id: string; name: string; store: string; count: number; local_time: string; can_export: boolean; status_summary:string|null; status_missing:number;
  }>(sql`
    WITH visible_stores AS MATERIALIZED (
      SELECT id, name, mrms_identity.store_session_allows(${digest}, 'delivery', 'export', id) AS can_export
      FROM public.stores WHERE mrms_identity.store_session_allows(${digest}, 'delivery', 'view', id)
    )
    SELECT i.id, i.original_name AS name, s.name AS store, i.row_count AS count,
      to_char(i.created_at AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS local_time,
      s.can_export, status.status_summary, status.status_missing
    FROM visible_stores s CROSS JOIN LATERAL (
      SELECT id, original_name, row_count, created_at FROM mrms_delivery.imports
      WHERE store_id = s.id ${before ? sql`AND id < ${before}` : sql``}
      ORDER BY id DESC LIMIT 31
    ) i CROSS JOIN LATERAL (
      SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),''),', ' ORDER BY NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),'')) AS status_summary,
        count(*) FILTER(WHERE NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),'') IS NULL)::int AS status_missing
      FROM mrms_delivery.observations o WHERE o.import_id=i.id
    ) status
    ORDER BY i.id DESC LIMIT 31
  `);
  return { stores, imports };
}

export async function originalDeliveryFile(digest: string, id: string) {
  const [file] = await getDb().execute<{ original_name: string; original_file: Buffer }>(sql`
    SELECT original_name, original_file FROM mrms_delivery.imports WHERE id = ${id}
      AND mrms_identity.store_session_allows(${digest}, 'delivery', 'export', store_id)
  `);
  return file;
}

type Observation = {
  row: number; delivery: string; day: string; supplier: string; quantity: string;
  code: string | null; barcode: string | null; product: string | null; status:string|null;
};

export async function deliveryImportDetails(digest: string, id: string, after: number) {
  const [detail] = await getDb().execute<{
    name: string; store: string; count: number; can_export: boolean; can_view_invoices: boolean; rows: Observation[]; status_summary:string|null; status_missing:number;
  }>(sql`
    SELECT i.original_name AS name, s.name AS store, i.row_count AS count,
      mrms_identity.store_session_allows(${digest}, 'delivery', 'export', i.store_id) AS can_export,
      mrms_identity.store_session_allows(${digest}, 'invoice', 'view', i.store_id) AS can_view_invoices, page.rows, status.status_summary,status.status_missing
    FROM mrms_delivery.imports i JOIN public.stores s ON s.id = i.store_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.row), '[]'::jsonb) AS rows
      FROM (
        SELECT source_row AS row, delivery_ref AS delivery, to_char(business_date, 'YYYY-MM-DD') AS day,
          supplier_ref AS supplier, delivered_quantity::text AS quantity,
          normalised_values->>'itemCode' AS code, normalised_values->>'barcode' AS barcode,
          normalised_values->>'productName' AS product,NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=mrms_delivery.observations.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),normalised_values->>'status')),'') AS status
        FROM mrms_delivery.observations WHERE import_id = i.id AND source_row > ${after}
        ORDER BY source_row LIMIT 31
      ) row_data
    ) page CROSS JOIN LATERAL (
      SELECT string_agg(DISTINCT NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),''),', ' ORDER BY NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),'')) AS status_summary,
        count(*) FILTER(WHERE NULLIF(btrim(COALESCE((SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=o.import_id ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1),o.normalised_values->>'status')),'') IS NULL)::int AS status_missing
      FROM mrms_delivery.observations o WHERE o.import_id=i.id
    ) status
    WHERE i.id = ${id} AND mrms_identity.store_session_allows(${digest}, 'delivery', 'view', i.store_id)
  `);
  return detail;
}

export function saveDeliveryImport(input: {
  digest: string;
  store: number;
  name: string;
  bytes: Buffer;
  mapping: DeliveryWorkbookMapping;
  rows: Awaited<ReturnType<typeof decodeDeliveryUpload>>;
}) {
  const { digest, store, name, bytes, mapping, rows } = input;
  const hash = createHash("sha256").update(bytes).digest("hex");
  return getDb().transaction(async tx => {
    const [result] = await tx.execute<{ permitted: boolean; id: string | null }>(sql`
      WITH permitted AS (
        SELECT user_id FROM mrms_identity.sessions WHERE token_digest = ${digest}
          AND mrms_identity.store_session_allows(${digest}, 'delivery', 'create', ${store})
      ), inserted AS (
        INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
        SELECT ${store}, user_id, ${name}, ${hash}, ${bytes}, ${JSON.stringify(mapping)}::jsonb, ${rows.length}
        FROM permitted ON CONFLICT (store_id, sha256) DO NOTHING RETURNING id
      )
      SELECT EXISTS (SELECT 1 FROM permitted) AS permitted, (SELECT id FROM inserted) AS id
    `);
    if (!result.permitted) return "forbidden";
    if (!result.id) return "duplicate";
    await tx.execute(sql`
      INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
        delivered_quantity, normalised_values, raw_values)
      SELECT ${result.id}, source_row, delivery_ref, business_date, supplier_ref,
        delivered_quantity, normalised_values, raw_values
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS record(
        source_row integer, delivery_ref text, business_date date, supplier_ref text, delivered_quantity numeric,
        normalised_values jsonb, raw_values jsonb)
    `);
    await tx.execute(sql`SELECT mrms_delivery.detect_delivery_issues(${result.id}::bigint)`);
    return "saved";
  });
}
