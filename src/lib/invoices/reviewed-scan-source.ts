import {sql,type SQL} from "drizzle-orm";

// This is an additional gate on scan-backed registrations only. Legacy
// workbook registrations keep their original count and claim semantics.
// A newly recorded lifecycle observation, even byte-identical, requires an
// explicitly rechecked physical count before a claim can be used.
export function reviewedScanSourceCurrent(invoice:SQL,confirmedAt:SQL){
 return sql`NOT EXISTS (
   SELECT 1 FROM mrms_invoice.invoices ri
   JOIN mrms_invoice.delivery_scans x ON x.store_id=ri.store_id AND x.file_sha256=ri.file_sha256 AND x.document_kind='invoice'
   JOIN mrms_delivery.imports source ON source.id=x.import_id AND source.store_id=ri.store_id
   JOIN mrms_delivery.observations original ON original.import_id=x.import_id AND original.source_row=x.source_row
   LEFT JOIN LATERAL (
      SELECT e.recorded_at,e.lifecycle
      FROM mrms_delivery.imports later JOIN mrms_delivery.nebula_lifecycle e ON e.import_id=later.id
      WHERE later.store_id=ri.store_id AND later.mapping->'nebula'->>'delivery'=original.delivery_ref
      ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1
   ) latest ON TRUE
   WHERE ri.id=${invoice} AND (latest.recorded_at IS NULL OR latest.lifecycle NOT IN ('Open','Closed')
     OR ${confirmedAt} IS NULL OR latest.recorded_at>${confirmedAt})
 )`;
}
