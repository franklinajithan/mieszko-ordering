import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {observedLifecycleFences} from "./nebula-jobs";
import {closedHistoryPredicate} from "./closed-history";
import type {ExactSupplierObservation} from "./catalogue-suggestion";

export async function exactSupplierCodeEvidence(digest:string,issue:string){
  const fences=await observedLifecycleFences();
  return getDb().execute<ExactSupplierObservation>(sql`
    WITH target AS MATERIALIZED (
      SELECT d.store_id,o.supplier_ref,NULLIF(o.normalised_values->>'itemCode','') AS item_code,
        NULLIF(o.normalised_values->>'barcode','') AS barcode,
        CASE WHEN o.normalised_values->>'caseSize' ~ '^[0-9]+([.][0-9]+)?$'
          THEN (o.normalised_values->>'caseSize')::numeric END AS case_size,
        o.business_date,o.import_id,o.source_row
      FROM mrms_delivery.quality_issues q JOIN mrms_delivery.imports d ON d.id=q.import_id
      JOIN mrms_delivery.observations o ON o.import_id=q.import_id AND o.source_row=q.source_row
      WHERE q.id=${issue} AND q.rule='missing_supplier_code' AND NULLIF(o.normalised_values->>'supplierProductCode','') IS NULL
        AND mrms_identity.store_session_allows(${digest},'delivery_quality','view',d.store_id)
        AND mrms_identity.store_session_allows(${digest},'delivery','view',d.store_id)
    ), matching AS (
      SELECT DISTINCT ON (o.normalised_values->>'supplierProductCode')
        o.normalised_values->>'supplierProductCode' AS code,o.import_id::text,o.source_row AS row,
        o.business_date::text AS day,t.store_id,t.supplier_ref,t.item_code
      FROM target t JOIN mrms_delivery.imports d ON d.store_id=t.store_id
      JOIN mrms_delivery.observations o ON o.import_id=d.id AND o.supplier_ref=t.supplier_ref
        AND o.normalised_values->>'itemCode'=t.item_code AND o.normalised_values->>'barcode'=t.barcode
      WHERE t.case_size>0 AND o.delivered_quantity>0
        ${closedHistoryPredicate("d",fences)} AND NULLIF(o.normalised_values->>'supplierProductCode','') IS NOT NULL
        AND (CASE WHEN o.normalised_values->>'caseSize' ~ '^[0-9]+([.][0-9]+)?$'
          THEN (o.normalised_values->>'caseSize')::numeric END)=t.case_size
        AND (o.business_date,o.import_id,o.source_row)<(t.business_date,t.import_id,t.source_row)
      ORDER BY o.normalised_values->>'supplierProductCode',o.business_date DESC,o.import_id DESC,o.source_row DESC
      LIMIT 2
    )
    SELECT m.code,m.import_id,m.row,m.day,EXISTS(
      SELECT 1 FROM mrms_delivery.imports d JOIN mrms_delivery.observations o ON o.import_id=d.id
      WHERE d.store_id=m.store_id AND o.supplier_ref=m.supplier_ref AND o.normalised_values->>'supplierProductCode'=m.code
        AND NULLIF(o.normalised_values->>'itemCode','') IS NOT NULL AND o.normalised_values->>'itemCode'<>m.item_code
    ) AS reused FROM matching m ORDER BY m.code`);
}
