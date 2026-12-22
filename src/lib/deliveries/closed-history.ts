import {sql} from "drizzle-orm";

// The user requires reported CLOSED delivery history, not open working copies.
// Existing observations remain immutable; eligibility uses the latest imported
// snapshot of the exact logical delivery. Missing/unknown/mixed statuses fail closed.
// This does not validate MSP coverage or physical receipt.
export function closedHistoryPredicate(importAlias:"i"|"d"){
  const outer=sql.identifier(importAlias);
  return sql`
    AND lower(btrim(COALESCE(o.normalised_values->>'status',''))) IN ('close','closed')
    AND NOT EXISTS (
      SELECT 1 FROM mrms_delivery.observations member
      WHERE member.import_id=o.import_id AND member.supplier_ref=o.supplier_ref
        AND member.delivery_ref=o.delivery_ref AND member.business_date=o.business_date
        AND lower(btrim(COALESCE(member.normalised_values->>'status',''))) NOT IN ('close','closed')
    )
    AND NOT EXISTS (
      SELECT 1 FROM mrms_delivery.observations later
      JOIN mrms_delivery.imports later_import ON later_import.id=later.import_id
      WHERE later_import.store_id=${outer}.store_id AND later.import_id>o.import_id
        AND later.supplier_ref=o.supplier_ref AND later.delivery_ref=o.delivery_ref
        AND later.business_date=o.business_date
    )`;
}
