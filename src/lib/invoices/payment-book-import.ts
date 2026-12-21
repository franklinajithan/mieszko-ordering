import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { bookkeepingQueueEnabled } from "./bookkeeping-queue";
import type { PaymentBookRow, paymentBookMapping } from "./payment-book-workbook";

export const paymentBookImportsEnabled = () => bookkeepingQueueEnabled() && process.env.MRMS_PAYMENT_BOOK_IMPORT_ENABLED === "1";

function allowed(digest: string) {
  return sql`SELECT s.id, s.name, s.code,
    mrms_identity.store_session_allows(${digest},'invoice','create',s.id) AS can_import,
    mrms_identity.store_session_allows(${digest},'invoice','approve',s.id) AS can_review
    FROM public.stores s
    WHERE mrms_identity.store_session_allows(${digest},'invoice','view',s.id)
      AND mrms_identity.store_session_allows(${digest},'delivery','view',s.id)`;
}
export function paymentBookStores(digest: string) {
  return getDb().execute<{id:number;name:string;code:string;can_import:boolean}>(sql`${allowed(digest)} ORDER BY s.name, s.id`);
}
export function paymentBookHistory(digest: string) {
  return getDb().execute<{id:string;name:string;store:string;count:number;at:string}>(sql`
    WITH stores AS (${allowed(digest)})
    SELECT p.id, p.file_name AS name, s.name AS store, jsonb_array_length(p.rows) AS count,
      to_char(p.imported_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI') AS at
    FROM stores s JOIN mrms_invoice.payment_book_imports p ON p.store_id = s.id
    ORDER BY p.id DESC LIMIT 30
  `);
}
export async function savePaymentBook(digest: string, input: {
  store:number; name:string; bytes:Buffer; mapping:ReturnType<typeof paymentBookMapping>; rows:PaymentBookRow[];
}) {
  const [record] = await getDb().execute<{id:string}>(sql`
    WITH stores AS (${allowed(digest)})
    INSERT INTO mrms_invoice.payment_book_imports (store_id, imported_by, file_name, file_sha256, original_file, mapping, rows)
    SELECT st.id, se.user_id, ${input.name}, ${createHash("sha256").update(input.bytes).digest("hex")}, ${input.bytes},
      ${JSON.stringify(input.mapping)}::jsonb, ${JSON.stringify(input.rows)}::jsonb
    FROM stores st JOIN mrms_identity.sessions se ON se.token_digest = ${digest}
    WHERE st.id = ${input.store} AND st.can_import
    ON CONFLICT (store_id, file_sha256) DO NOTHING RETURNING id
  `);
  return record;
}

type LinkedReceipt = { reference: string; import_id: string; matches:string[] };
export type WorkingCopyPreview = {version:number;refs:string[];booking:string|null;claim:string|null;note:string;reviewer:string;at:string};
type MatchedRow = PaymentBookRow & {
  review:WorkingCopyPreview|null;
  handoff:{version:number;deliveryImportId:string;deliveryRef:string;reviewer:string;at:string}|null;
  references:string[]; invoices:{reference:string;invoice_id:string|null}[];
  exact:LinkedReceipt[]; candidates:LinkedReceipt[]; repeated_references:string[];
  formatted_candidate:{reference:string;import_id:string;full_ref:string;invoice_id:string}|null;
};
export async function paymentBookPreview(digest: string, id: string, db: Pick<ReturnType<typeof getDb>,"execute"> = getDb()) {
  const [detail] = await db.execute<{name:string;store:string;can_review:boolean;rows:MatchedRow[]}>(sql`
    WITH stores AS (${allowed(digest)}), chosen AS MATERIALIZED (
      SELECT p.id, p.store_id, s.name AS store, p.file_name AS name, p.rows, p.mapping, s.can_review FROM stores s
      JOIN mrms_invoice.payment_book_imports p ON p.store_id = s.id WHERE p.id = ${id}
    ), source_rows AS (
      SELECT q.*,p.store_id,p.id AS import_id,p.mapping,
        CASE WHEN q."references" IS NOT NULL THEN q."references" WHEN q.reference IS NOT NULL THEN jsonb_build_array(q.reference)
          ELSE '[]'::jsonb END AS refs_read
      FROM chosen p CROSS JOIN LATERAL jsonb_to_recordset(p.rows)
        AS q(row integer,supplier text,day text,reference text,"references" jsonb,gross text,reported_status text)
    ), reference_counts AS (
      SELECT q.supplier,x.ref,count(DISTINCT q.row) AS uses
      FROM source_rows q CROSS JOIN LATERAL jsonb_array_elements_text(q.refs_read) AS x(ref)
      GROUP BY q.supplier,x.ref
    ), compared AS (
      SELECT q.row,q.supplier,q.day,q.reference,q.refs_read AS "references",q.gross,q.reported_status,
        links.invoices,links.repeated_references,r.exact,r.candidates,r.formatted_candidate,review.summary AS review,handoff.summary AS handoff
      FROM source_rows q
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('version',x.version,'refs',x.office_invoice_refs,'booking',x.draft_booking_gbp::text,
          'claim',x.draft_claim_gbp::text,'note',x.note,'reviewer',u.display_name,'at',
          to_char(x.reviewed_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI')) AS summary
        FROM mrms_invoice.payment_book_row_reviews x JOIN mrms_identity.users u ON u.id=x.reviewed_by
        WHERE x.import_id=q.import_id AND x.source_row=q.row ORDER BY x.version DESC LIMIT 1
      ) review ON TRUE
      LEFT JOIN LATERAL (
        SELECT jsonb_build_object('version',h.version,'deliveryImportId',h.delivery_import_id::text,'deliveryRef',h.delivery_ref,
          'reviewer',u.display_name,'at',to_char(h.prepared_at AT TIME ZONE 'Europe/London','YYYY-MM-DD HH24:MI')) AS summary
        FROM mrms_invoice.payment_book_handoffs h JOIN mrms_identity.users u ON u.id=h.prepared_by
        WHERE h.import_id=q.import_id AND h.source_row=q.row ORDER BY h.version DESC LIMIT 1
      ) handoff ON TRUE
      CROSS JOIN LATERAL (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('reference',v.ref,'invoice_id',inv.id::text) ORDER BY v.n),'[]'::jsonb) AS invoices,
          COALESCE(jsonb_agg(v.ref ORDER BY v.n) FILTER(WHERE c.uses>1),'[]'::jsonb) AS repeated_references
        FROM jsonb_array_elements_text(q.refs_read) WITH ORDINALITY AS v(ref,n)
        LEFT JOIN mrms_invoice.invoices inv ON inv.store_id=q.store_id AND inv.supplier_ref=q.supplier AND inv.invoice_ref=v.ref
        LEFT JOIN reference_counts c ON c.supplier=q.supplier AND c.ref=v.ref
      ) links
      CROSS JOIN LATERAL (
        WITH receipt AS (
          SELECT DISTINCT ON (o.delivery_ref) o.delivery_ref, d.id
          FROM mrms_delivery.observations o JOIN mrms_delivery.imports d ON d.id=o.import_id
          WHERE d.store_id=q.store_id AND o.supplier_ref=q.supplier AND o.business_date=q.day::date
          ORDER BY o.delivery_ref, d.id DESC
        ), full_refs AS (
          SELECT DISTINCT a.delivery_ref,a.id::text AS import_id,o.normalised_values->>'invoiceNumber' AS ref
          FROM receipt a JOIN mrms_delivery.observations o ON o.import_id=a.id
          WHERE o.supplier_ref=q.supplier AND o.business_date=q.day::date AND o.delivery_ref=a.delivery_ref
        ), formatted AS (
          -- A narrow, explicitly configured review hint. It never joins the exact match set.
          SELECT f.delivery_ref AS reference,f.import_id,f.ref AS full_ref,i.id::text AS invoice_id
          FROM full_refs f JOIN mrms_invoice.invoices i ON i.store_id=q.store_id
            AND i.supplier_ref=q.supplier AND i.invoice_ref=f.ref AND i.invoice_date=q.day::date
          WHERE q.mapping->'verifiedLonReferenceSupplierIds' ? q.supplier
            AND jsonb_array_length(q.refs_read)=1 AND (q.refs_read->>0) ~ '^[0-9]{1,100}$'
            AND f.ref=(q.refs_read->>0)||'/LON/'||to_char(q.day::date,'MM/YYYY')
            AND (SELECT count(*) FROM full_refs x WHERE split_part(x.ref,'/',1)=q.refs_read->>0)=1
            AND (SELECT count(*) FROM mrms_invoice.invoices x WHERE x.store_id=q.store_id AND x.supplier_ref=q.supplier
                 AND x.invoice_date=q.day::date AND split_part(x.invoice_ref,'/',1)=q.refs_read->>0)=1
            AND NOT EXISTS (SELECT 1 FROM reference_counts c WHERE c.supplier=q.supplier AND c.ref=q.refs_read->>0 AND c.uses>1)
            AND NOT EXISTS (SELECT 1 FROM reference_counts c WHERE c.supplier=q.supplier AND c.ref=f.ref)
        ), flags AS (
          SELECT a.delivery_ref AS reference, a.id::text AS import_id, ARRAY(
            SELECT DISTINCT o.normalised_values->>'invoiceNumber' FROM mrms_delivery.observations o
            WHERE o.import_id=a.id AND o.supplier_ref=q.supplier
              AND o.business_date=q.day::date AND o.delivery_ref=a.delivery_ref AND q.refs_read ? (o.normalised_values->>'invoiceNumber')
            ORDER BY 1
          ) AS matches
          FROM receipt a
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object('reference', reference, 'import_id', import_id,'matches',matches) ORDER BY reference)
          FILTER(WHERE cardinality(matches)>0),'[]'::jsonb) AS exact, COALESCE(jsonb_agg(jsonb_build_object('reference', reference, 'import_id', import_id,'matches',matches)
          ORDER BY reference),'[]'::jsonb) AS candidates, (SELECT to_jsonb(f) FROM formatted f LIMIT 1) AS formatted_candidate FROM flags
      ) r
    )
    SELECT p.name, p.store, p.can_review, COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.row) FROM compared x),'[]'::jsonb) AS rows FROM chosen p
  `);
  return detail;
}
