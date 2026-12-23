import {sql} from "drizzle-orm";

// Original imports remain immutable. A verified Nebula observation may record
// a new lifecycle for the exact same workbook, without duplicating its bytes.
function latestStatus(id:ReturnType<typeof sql>){
  return sql`(SELECT e.lifecycle FROM mrms_delivery.nebula_lifecycle e
    WHERE e.import_id=${id} ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1)`;
}
function latestTime(id:ReturnType<typeof sql>,created:ReturnType<typeof sql>){
  return sql`COALESCE((SELECT max(e.observed_at) FROM mrms_delivery.nebula_lifecycle e WHERE e.import_id=${id}),${created})`;
}
// Latest exact logical delivery only; unknown or non-closed states fail closed.
export function closedHistoryPredicate(importAlias:"i"|"d"){
  const outer=sql.identifier(importAlias),current=sql`o.import_id`;
  const status=latestStatus(current);
  return sql`
    AND lower(btrim(COALESCE(${status},o.normalised_values->>'status',''))) IN ('close','closed')
    AND NOT EXISTS (
      SELECT 1 FROM mrms_delivery.observations member
      WHERE member.import_id=o.import_id AND member.supplier_ref=o.supplier_ref
        AND member.delivery_ref=o.delivery_ref AND member.business_date=o.business_date
        AND lower(btrim(COALESCE(${status},member.normalised_values->>'status',''))) NOT IN ('close','closed')
    )
    AND NOT EXISTS (
      SELECT 1 FROM mrms_delivery.observations later
      JOIN mrms_delivery.imports later_import ON later_import.id=later.import_id
      WHERE later_import.store_id=${outer}.store_id AND later.import_id<>o.import_id
        AND (${latestTime(sql`later.import_id`,sql`later_import.created_at`)},later.import_id)>
            (${latestTime(current,sql`(SELECT current_import.created_at FROM mrms_delivery.imports current_import WHERE current_import.id=o.import_id)`)},o.import_id)
        AND later.supplier_ref=o.supplier_ref AND later.delivery_ref=o.delivery_ref
        AND later.business_date=o.business_date
    )`;
}
