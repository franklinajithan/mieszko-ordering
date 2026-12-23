import {sql,type SQL} from "drizzle-orm";
import type {LifecycleFences} from "@/lib/deliveries/nebula-jobs";

// This is an additional gate on scan-backed registrations only. Legacy
// workbook registrations keep their original count and claim semantics.
// A newly recorded lifecycle observation, even byte-identical, requires an
// explicitly rechecked physical count before a claim can be used.
export function reviewedScanSourceCurrent(invoice:SQL,confirmedAt:SQL,fences:LifecycleFences){
 return sql`NOT EXISTS (
   SELECT 1 FROM mrms_invoice.invoices ri
   JOIN mrms_invoice.delivery_scans x ON x.store_id=ri.store_id AND x.file_sha256=ri.file_sha256 AND x.document_kind='invoice'
   JOIN mrms_delivery.imports source ON source.id=x.import_id AND source.store_id=ri.store_id
   JOIN mrms_delivery.observations original ON original.import_id=x.import_id AND original.source_row=x.source_row
   LEFT JOIN LATERAL (
      SELECT e.recorded_at,e.lifecycle,e.observed_at,e.job_id,
        later.mapping->'nebula'->>'supplier' AS supplier,later.mapping->'nebula'->>'date' AS day
      FROM mrms_delivery.imports later JOIN mrms_delivery.nebula_lifecycle e ON e.import_id=later.id
      WHERE later.store_id=ri.store_id AND later.mapping->'nebula'->>'delivery'=original.delivery_ref
      ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1
   ) latest ON TRUE
   WHERE ri.id=${invoice} AND (latest.recorded_at IS NULL OR latest.lifecycle NOT IN ('Open','Closed')
     OR latest.supplier IS DISTINCT FROM original.supplier_ref OR latest.day IS DISTINCT FROM original.business_date::text
     OR NOT ${fences.available}
     OR EXISTS(SELECT 1 FROM jsonb_to_recordset(${JSON.stringify(fences.rows)}::jsonb)
       AS hold(store_id integer,delivery text,observed_at timestamptz,job_id text,lifecycle text)
       WHERE hold.store_id=ri.store_id AND hold.delivery=original.delivery_ref
         AND (hold.observed_at>latest.observed_at OR
          (hold.observed_at=latest.observed_at AND (hold.job_id IS DISTINCT FROM latest.job_id OR hold.lifecycle IS DISTINCT FROM latest.lifecycle))))
     OR ${confirmedAt} IS NULL OR latest.recorded_at>${confirmedAt})
 )`;
}

// A reviewed scan registration retains the printed line order. Never let a
// count in a different unit or with a different original line value release it.
export function reviewedScanClaimBasis(invoice:SQL,row:SQL,basis:SQL,lineNet:SQL){
 return sql`NOT EXISTS (
   SELECT 1 FROM mrms_invoice.invoices ri
   JOIN mrms_invoice.delivery_scans x ON x.store_id=ri.store_id AND x.file_sha256=ri.file_sha256 AND x.document_kind='invoice'
   JOIN mrms_invoice.lines l ON l.invoice_id=ri.id AND l.source_row=${row}
   WHERE ri.id=${invoice} AND (
     ${basis} IS DISTINCT FROM CASE
       WHEN lower(btrim(x.extracted->'lines'->(l.source_row-2)->>'unit')) IN ('each','ea','piece','pieces','pcs','szt','unit','units') THEN 'each'
       WHEN lower(btrim(x.extracted->'lines'->(l.source_row-2)->>'unit')) IN ('case','cases','carton','cartons') THEN 'case'
       ELSE NULL END
     OR ${lineNet} IS DISTINCT FROM round(l.invoiced_units*l.net_unit_cost,2)
   )
 )`;
}
