import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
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

export function observedPurchaseHistory(input: {
  digest: string; code: string; kind: keyof typeof identifierFields; store: number | null;
  cursor: ReturnType<typeof purchaseHistoryCursor>;
}) {
  const { digest, code, kind, store, cursor } = input;
  const field = identifierFields[kind];
  return getDb().execute<PurchaseObservation>(sql`
    WITH permitted_stores AS MATERIALIZED (
      SELECT id, name FROM public.stores
      WHERE mrms_identity.store_session_allows(${digest}, 'purchase', 'view', id)
        ${store === null ? sql`` : sql`AND id = ${store}`}
    )
    SELECT o.import_id, o.source_row AS row, to_char(o.business_date, 'YYYY-MM-DD') AS day,
      s.name AS store, COALESCE(o.normalised_values->>'supplierName', o.supplier_ref) AS supplier,
      o.normalised_values->>'productName' AS product, o.normalised_values->>'caseSize' AS case_size,
      o.normalised_values->>'caseCost' AS case_cost, o.normalised_values->>'unitCost' AS unit_cost,
      o.normalised_values->>'retailPrice' AS retail_price
    FROM mrms_delivery.observations o
    JOIN mrms_delivery.imports i ON i.id = o.import_id
    JOIN permitted_stores s ON s.id = i.store_id
    WHERE ${field} = ${code}
      ${cursor ? sql`AND (o.business_date, o.import_id, o.source_row) < (${cursor.day}::date, ${cursor.id}::bigint, ${cursor.row}::integer)` : sql``}
    ORDER BY o.business_date DESC, o.import_id DESC, o.source_row DESC LIMIT 31
  `);
}
