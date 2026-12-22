import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { invoicesEnabled } from "./register";
import { deliveryImportsEnabled } from "@/lib/deliveries/imports";

export const queuePageSize = 50;
export const bookkeepingQueueEnabled = () => invoicesEnabled() && deliveryImportsEnabled() && process.env.MRMS_BOOKKEEPING_QUEUE_ENABLED === "1";

export function londonBusinessDay(at = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year:"numeric", month:"2-digit", day:"2-digit" });
  const values = Object.fromEntries(formatter.formatToParts(at).map(x => [x.type, x.value]));
  return values.year + "-" + values.month + "-" + values.day;
}
export function businessDay(value?: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

const stateOptions = ["reference_missing", "not_registered", "partly_registered", "registered"] as const;
export type QueueState = typeof stateOptions[number];
export type QueueFilter = QueueState | "attention" | "comparison_due";
export function queueState(input?: string): QueueFilter | null {
  return input === "attention" || input==="comparison_due" ? input : stateOptions.find(value => value === input) ?? null;
}

export const lifecycleOptions=["review","open","closed","suspended","deleted","unknown","all"] as const;
export type LifecycleFilter=typeof lifecycleOptions[number];
export type DeliveryLifecycle=Exclude<LifecycleFilter,"review"|"all">;
export function lifecycleFilter(value?:string):LifecycleFilter {
  return lifecycleOptions.find(status=>status===value)??"review";
}
function permittedStores(digest: string, store: number | null = null) {
  return sql`
    SELECT s.id, s.name FROM public.stores s
    WHERE mrms_identity.store_session_allows(${digest}, 'delivery', 'view', s.id)
      AND mrms_identity.store_session_allows(${digest}, 'invoice', 'view', s.id)
      ${store !== null ? sql`AND s.id = ${store}` : sql``}
  `;
}
export function bookkeepingStores(digest: string) {
  return getDb().execute<{ id: number; name: string }>(sql`${permittedStores(digest)} ORDER BY s.name, s.id`);
}

type InvoiceLink = { reference: string; id: string | null };
type QueueEntry = {
  store: string; store_id: number; delivery_ref: string; day: string; supplier_ref: string;
  source_name: string; import_id: string; source_row: number; observed_count: number; missing_ref_count: number;
  state: QueueState; lifecycle:DeliveryLifecycle; comparison_due:number; invoices: InvoiceLink[];
};

export async function bookkeepingQueue(input: { digest: string; store: number | null; from: string; day: string; state: QueueFilter | null; page: number; lifecycle?:LifecycleFilter }) {
  const { digest, store, from, day, state, page, lifecycle="review" } = input;
  const [result] = await getDb().execute<{ counts: Record<QueueState, number>; lifecycle_counts:Record<DeliveryLifecycle,number>; comparison_due_groups:number; rows: QueueEntry[] }>(sql`
    WITH allowed AS MATERIALIZED (${permittedStores(digest, store)}),
    latest AS (
      SELECT DISTINCT ON (d.store_id, o.business_date, o.supplier_ref, o.delivery_ref)
        d.store_id, a.name AS store, o.supplier_ref, o.delivery_ref, o.business_date,
        d.id AS import_id, d.original_name AS source_name
      FROM mrms_delivery.observations o
      JOIN mrms_delivery.imports d ON d.id = o.import_id
      JOIN allowed a ON a.id = d.store_id
      WHERE o.business_date BETWEEN ${from}::date AND ${day}::date
      ORDER BY d.store_id, o.business_date, o.supplier_ref, o.delivery_ref, d.id DESC
    ), rollup AS (
      SELECT l.store_id, l.store, l.supplier_ref, l.delivery_ref, l.business_date, l.import_id, l.source_name,
        min(o.source_row) AS source_row, count(*)::integer AS observed_count,
        CASE
          WHEN bool_and(lower(btrim(COALESCE(o.normalised_values->>'status','')))='open') THEN 'open'
          WHEN bool_and(lower(btrim(COALESCE(o.normalised_values->>'status',''))) IN ('close','closed')) THEN 'closed'
          WHEN bool_and(lower(btrim(COALESCE(o.normalised_values->>'status','')))='suspended') THEN 'suspended'
          WHEN bool_and(lower(btrim(COALESCE(o.normalised_values->>'status','')))='deleted') THEN 'deleted'
          ELSE 'unknown' END AS lifecycle,
        (count(*) FILTER (WHERE NULLIF(o.normalised_values->>'invoiceNumber','') IS NULL))::integer AS missing_ref_count,
        array_agg(DISTINCT o.normalised_values->>'invoiceNumber' ORDER BY o.normalised_values->>'invoiceNumber')
          FILTER (WHERE NULLIF(o.normalised_values->>'invoiceNumber','') IS NOT NULL) AS refs
      FROM latest l JOIN mrms_delivery.observations o
        ON (o.import_id, o.business_date, o.supplier_ref, o.delivery_ref) =
           (l.import_id, l.business_date, l.supplier_ref, l.delivery_ref)
      GROUP BY l.store_id, l.store, l.supplier_ref, l.delivery_ref, l.business_date, l.import_id, l.source_name
    ), classified AS MATERIALIZED (
      SELECT r.store, r.store_id, r.supplier_ref, r.delivery_ref, r.business_date::text AS day,
        r.import_id::text AS import_id, r.source_name, r.source_row, r.observed_count, r.missing_ref_count,r.lifecycle,
        refs.invoices,refs.comparison_due, CASE
          WHEN refs.total = 0 THEN 'reference_missing'
          WHEN refs.registered = 0 THEN 'not_registered'
          WHEN refs.registered < refs.total OR r.missing_ref_count > 0 THEN 'partly_registered'
          ELSE 'registered' END AS state
      FROM rollup r CROSS JOIN LATERAL (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('reference', ref.code, 'id', i.id::text) ORDER BY ref.code), '[]'::jsonb) AS invoices,
          count(*) AS total, count(i.id) AS registered,
          count(i.id) FILTER(WHERE NOT COALESCE(rv.outcome='reconciled' AND rv.verified_basis AND rv.delivery_import_id=r.import_id,false))::int AS comparison_due
        FROM unnest(r.refs) AS ref(code)
        LEFT JOIN mrms_invoice.invoices i
          ON i.store_id = r.store_id AND i.supplier_ref = r.supplier_ref AND i.invoice_ref = ref.code
        LEFT JOIN mrms_invoice.reviews rv ON rv.invoice_id=i.id AND rv.review_version=i.review_version
      ) refs
    ), scoped_lifecycle AS MATERIALIZED (
      SELECT * FROM classified
      ${lifecycle==="all"?sql``:lifecycle==="review"?sql`WHERE lifecycle IN ('open','unknown')`:sql`WHERE lifecycle=${lifecycle}`}
    )
    SELECT COALESCE((SELECT jsonb_object_agg(state, total) FROM
      (SELECT state, count(*)::integer AS total FROM scoped_lifecycle GROUP BY state) c), '{}'::jsonb) AS counts,
      COALESCE((SELECT jsonb_object_agg(lifecycle,total) FROM (SELECT lifecycle,count(*)::int AS total FROM classified GROUP BY lifecycle) lc),'{}'::jsonb) AS lifecycle_counts,
      (SELECT count(*)::int FROM scoped_lifecycle WHERE comparison_due>0) AS comparison_due_groups,
      COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.sort_key, p.day, p.store, p.store_id, p.supplier_ref, p.delivery_ref) FROM (
        SELECT *, CASE WHEN state = 'registered' THEN 1 ELSE 0 END AS sort_key FROM scoped_lifecycle
        ${state === "attention" ? sql`WHERE state <> 'registered'` : state==="comparison_due"?sql`WHERE comparison_due>0`:state ? sql`WHERE state = ${state}` : sql``}
        ORDER BY sort_key, day, store, store_id, supplier_ref, delivery_ref
        LIMIT ${queuePageSize + 1} OFFSET ${page * queuePageSize}
      ) p), '[]'::jsonb) AS rows
  `);
  return result;
}
