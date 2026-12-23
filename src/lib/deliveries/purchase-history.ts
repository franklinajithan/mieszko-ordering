import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {observedLifecycleFences} from "./nebula-jobs";
import {closedHistoryPredicate} from "./closed-history";
import { userId } from "@/lib/auth/admin-form";

const identifierFields = {
  item: sql`o.normalised_values->>'itemCode'`,
  barcode: sql`o.normalised_values->>'barcode'`,
  supplier: sql`o.normalised_values->>'supplierProductCode'`,
};

export function purchaseIdentifier(kind?: string): keyof typeof identifierFields {
  if (kind === "barcode" || kind === "supplier") return kind;
  return "item";
}

export function purchaseHistoryCursor(input?: string) {
  if (typeof input !== "string" || !input) return null;
  const [day, sourceId, rowText, extra] = input.split("_");
  if (extra !== undefined || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000")) return null;
  const date = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  const id = userId(sourceId ?? null);
  if (!id || !/^[1-9]\d{0,4}$/.test(rowText ?? "")) return null;
  return { id, day, row: Number(rowText) };
}

export function purchaseStores(digest: string) {
  return getDb().execute<{ id: number; name: string }>(sql`
    SELECT id, name FROM public.stores
    WHERE mrms_identity.store_session_allows(${digest}, 'purchase', 'view', id) ORDER BY name
  `);
}

type PurchaseObservation = {
  import_id: string; row: number; day: string; store: string; supplier: string; product: string | null;
  case_size: string | null; case_cost: string | null; unit_cost: string | null; retail_price: string | null;
};

function permittedPurchaseStores(digest: string, store: number | null) {
  return sql`
    SELECT id, name FROM public.stores
    WHERE mrms_identity.store_session_allows(${digest}, 'purchase', 'view', id)
      ${store === null ? sql`` : sql`AND id = ${store}`}
  `;
}

export async function observedPurchaseHistory(input: {
  digest: string; code: string; kind: keyof typeof identifierFields; store: number | null;
  cursor: ReturnType<typeof purchaseHistoryCursor>;
}) {
  const { digest, code, kind, store, cursor } = input;
  const field = identifierFields[kind];
  const fences=await observedLifecycleFences();
  return getDb().execute<PurchaseObservation>(sql`
    WITH permitted_stores AS MATERIALIZED (${permittedPurchaseStores(digest, store)})
    SELECT o.import_id, o.source_row AS row, to_char(o.business_date, 'YYYY-MM-DD') AS day,
      s.name AS store, COALESCE(o.normalised_values->>'supplierName', o.supplier_ref) AS supplier,
      o.normalised_values->>'productName' AS product, o.normalised_values->>'caseSize' AS case_size,
      o.normalised_values->>'caseCost' AS case_cost, o.normalised_values->>'unitCost' AS unit_cost,
      o.normalised_values->>'retailPrice' AS retail_price
    FROM mrms_delivery.observations o
    JOIN mrms_delivery.imports i ON i.id = o.import_id
    JOIN permitted_stores s ON s.id = i.store_id
    WHERE ${field} = ${code}
      ${closedHistoryPredicate("i",fences)}
      ${cursor ? sql`AND (o.business_date, o.import_id, o.source_row) < (${cursor.day}::date, ${cursor.id}::bigint, ${cursor.row}::integer)` : sql``}
    ORDER BY o.business_date DESC, o.import_id DESC, o.source_row DESC LIMIT 31
  `);
}

export async function observedSupplierMappings(digest: string, code: string, store: number | null) {
  const fences=await observedLifecycleFences();
  return getDb().execute<{
    store_id: number; store: string; supplier_ref: string; item_code: string | null; barcode: string | null;
    case_size: string | null; first_seen: string; last_seen: string;
  }>(sql`
    WITH permitted_stores AS MATERIALIZED (${permittedPurchaseStores(digest, store)}),
    observed AS (
      SELECT s.id AS store_id, s.name AS store, o.supplier_ref, o.business_date,
        o.normalised_values->>'itemCode' AS item_code, o.normalised_values->>'barcode' AS barcode,
        CASE WHEN o.normalised_values->>'caseSize' ~ '^[0-9]+([.][0-9]+)?$'
          THEN trim_scale((o.normalised_values->>'caseSize')::numeric)::text END AS case_size
      FROM mrms_delivery.observations o
      JOIN mrms_delivery.imports i ON i.id = o.import_id
      JOIN permitted_stores s ON s.id = i.store_id
      WHERE (o.normalised_values->>'supplierProductCode') = ${code}
        ${closedHistoryPredicate("i",fences)}
    )
    SELECT store_id, store, supplier_ref, item_code, barcode, case_size,
      to_char(min(business_date), 'YYYY-MM-DD') AS first_seen,
      to_char(max(business_date), 'YYYY-MM-DD') AS last_seen
    FROM observed GROUP BY store_id, store, supplier_ref, item_code, barcode, case_size
    ORDER BY max(business_date) DESC, store_id, supplier_ref, item_code, barcode, case_size LIMIT 20
  `);
}

export const supplierReportPageSize = 50;

export function supplierReportCursor(input?: string) {
  if (typeof input !== "string" || input.length > 8192) return null;
  try {
    const parts: unknown = JSON.parse(input);
    if (!Array.isArray(parts) || parts.length !== 3) return null;
    const [item, supplier, productCode] = parts;
    if (typeof item !== "string" || !item || item.length > 512 ||
        typeof supplier !== "string" || !supplier || supplier.length > 512 ||
        typeof productCode !== "string" || productCode.length > 512 ||
        [item, supplier, productCode].some(value => value.includes("\0"))) return null;
    return { item, supplier, productCode };
  } catch {
    return null;
  }
}

export async function latestBarcodeSuppliers(input: {
  digest: string; store: number | null; item: string;
  after: ReturnType<typeof supplierReportCursor>;
}) {
  const { digest, store, item, after } = input;
  const fences=await observedLifecycleFences();
  return getDb().execute<{
    item_code: string; product_name: string | null; barcode: string; barcode_date: string;
    supplier_id: string; supplier_name: string | null; supplier_product_code: string;
    stores: string; last_seen: string; last_store: string; delivery_ref: string;
    unit_cost: string | null; cost_basis: string | null; case_size: string | null; case_cost: string | null;
  }>(sql`
    WITH permitted_stores AS MATERIALIZED (${permittedPurchaseStores(digest, store)}),
    arrivals AS MATERIALIZED (
      SELECT o.normalised_values->>'itemCode' AS item_code,
        NULLIF(o.normalised_values->>'barcode', '') AS barcode,
        NULLIF(o.normalised_values->>'productName', '') AS product_name,
        NULLIF(o.normalised_values->>'supplierName', '') AS supplier_name,
        COALESCE(o.normalised_values->>'supplierProductCode', '') AS supplier_product_code,
        o.normalised_values->>'unitCost' AS unit_cost,
        o.normalised_values->>'unitOfMeasure' AS cost_basis,
        o.normalised_values->>'caseSize' AS case_size,
        o.normalised_values->>'caseCost' AS case_cost,
        o.delivery_ref, o.supplier_ref AS supplier_id, o.business_date, o.import_id, o.source_row, s.name AS store_name
      FROM mrms_delivery.observations o
      JOIN mrms_delivery.imports i ON i.id = o.import_id
      JOIN permitted_stores s ON s.id = i.store_id
      WHERE o.delivered_quantity > 0
        ${closedHistoryPredicate("i",fences)}
        AND NULLIF(o.normalised_values->>'itemCode', '') IS NOT NULL
        AND NULLIF(o.normalised_values->>'barcode', '') IS NOT NULL
        ${item ? sql`AND (o.normalised_values->>'itemCode') = ${item}` : sql``}
        ${after ? sql`AND (o.normalised_values->>'itemCode') >= ${after.item}` : sql``}
    ),
    latest AS (
      SELECT DISTINCT ON (item_code) item_code, barcode, product_name, business_date
      FROM arrivals
      ORDER BY item_code, business_date DESC, import_id DESC, source_row DESC
    )
    SELECT l.item_code, l.product_name, l.barcode, to_char(l.business_date, 'YYYY-MM-DD') AS barcode_date,
      a.supplier_id, a.supplier_product_code,
      (array_agg(a.supplier_name ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC)
        FILTER (WHERE a.supplier_name IS NOT NULL))[1] AS supplier_name,
      string_agg(DISTINCT a.store_name, ', ' ORDER BY a.store_name) AS stores,
      to_char(max(a.business_date), 'YYYY-MM-DD') AS last_seen,
      (array_agg(a.store_name ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS last_store,
      (array_agg(a.delivery_ref ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS delivery_ref,
      (array_agg(a.unit_cost ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS unit_cost,
      (array_agg(a.cost_basis ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS cost_basis,
      (array_agg(a.case_size ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS case_size,
      (array_agg(a.case_cost ORDER BY a.business_date DESC, a.import_id DESC, a.source_row DESC))[1] AS case_cost
    FROM latest l
    JOIN arrivals a ON a.item_code = l.item_code AND a.barcode = l.barcode
    WHERE true
      ${after ? sql`AND (l.item_code, a.supplier_id, a.supplier_product_code)
        > (${after.item}, ${after.supplier}, ${after.productCode})` : sql``}
    GROUP BY l.item_code, l.product_name, l.barcode, l.business_date, a.supplier_id, a.supplier_product_code
    ORDER BY l.item_code, a.supplier_id, a.supplier_product_code
    LIMIT ${supplierReportPageSize + 1}
  `);
}
