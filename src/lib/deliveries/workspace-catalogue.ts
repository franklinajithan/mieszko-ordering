import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";

export type CatalogueTab = "new-products" | "supplier-corrections" | "description-corrections";
export type CatalogueReviewRow = {
  key:string; row:number; supplier:string; delivery:string; item:string|null;
  barcode:string|null; product:string|null; supplier_code:string|null;
  cost:string|null; case_size:string|null; quantity:string; reason:string;
  alternatives:string|null; status:string|null; issue_id:string|null;
};

// These are scoped evidence queues, not authoritative catalogue corrections.
// A missing item code alone does not establish that the product is new.
export async function deliveryCatalogueReview(digest:string,id:string,tab:CatalogueTab,after:number){
  const db=getDb();
  const [access]=await db.execute<{can_export:boolean;quality:boolean}>(sql`
    SELECT mrms_identity.store_session_allows(${digest},'delivery','export',i.store_id) AS can_export,
      mrms_identity.store_session_allows(${digest},'delivery_quality','view',i.store_id) AS quality
    FROM mrms_delivery.imports i WHERE i.id=${id}
      AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`);
  if(!access || (tab==="supplier-corrections"&&!access.quality))return null;
  const fields=sql`o.source_row AS row,o.supplier_ref AS supplier,o.delivery_ref AS delivery,
    NULLIF(btrim(o.normalised_values->>'itemCode'),'') AS item,
    NULLIF(btrim(o.normalised_values->>'barcode'),'') AS barcode,
    NULLIF(btrim(o.normalised_values->>'productName'),'') AS product,
    o.normalised_values->>'supplierProductCode' AS supplier_code,
    o.normalised_values->>'unitCost' AS cost,o.normalised_values->>'caseSize' AS case_size,
    o.delivered_quantity::text AS quantity`;
  const scope=sql`i.id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`;
  let rows:CatalogueReviewRow[];
  if(tab==="supplier-corrections"){
    rows=Array.from(await db.execute<CatalogueReviewRow>(sql`
      SELECT q.id::text AS key,${fields},q.rule AS reason,NULL::text AS alternatives,
        q.status,q.id::text AS issue_id
      FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
      JOIN mrms_delivery.quality_issues q ON q.import_id=i.id AND q.source_row=o.source_row
      WHERE ${scope} AND mrms_identity.store_session_allows(${digest},'delivery_quality','view',i.store_id)
        AND q.rule IN ('missing_supplier_code','supplier_code_conflict','case_size_variation')
        AND q.id>${after}
      ORDER BY q.id LIMIT 51`));
  }else if(tab==="new-products"){
    rows=Array.from(await db.execute<CatalogueReviewRow>(sql`
      SELECT o.source_row::text AS key,${fields},'Missing ItemCode — check catalogue' AS reason,
        NULL::text AS alternatives,NULL::text AS status,NULL::text AS issue_id
      FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
      WHERE ${scope} AND o.source_row>${after} AND NULLIF(btrim(o.normalised_values->>'itemCode'),'') IS NULL
      ORDER BY o.source_row LIMIT 51`));
  }else{
    rows=Array.from(await db.execute<CatalogueReviewRow>(sql`
      WITH observed AS MATERIALIZED (
        SELECT o.supplier_ref,o.normalised_values->>'itemCode' AS item,
          NULLIF(btrim(o.normalised_values->>'productName'),'') AS name
        FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
        WHERE ${scope} AND NULLIF(btrim(o.normalised_values->>'itemCode'),'') IS NOT NULL
      ), variants AS (
        SELECT supplier_ref,item,array_to_string((array_agg(DISTINCT name ORDER BY name))[1:5],' | ') AS names
        FROM observed WHERE name IS NOT NULL GROUP BY supplier_ref,item
        HAVING count(DISTINCT name)>1
      )
      SELECT o.source_row::text AS key,${fields},
        CASE WHEN NULLIF(btrim(o.normalised_values->>'productName'),'') IS NULL
          THEN 'Missing imported description' ELSE 'Different observed descriptions' END AS reason,
        v.names AS alternatives,NULL::text AS status,NULL::text AS issue_id
      FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id
      LEFT JOIN variants v ON v.supplier_ref=o.supplier_ref AND v.item=o.normalised_values->>'itemCode'
      WHERE ${scope} AND o.source_row>${after}
        AND (NULLIF(btrim(o.normalised_values->>'productName'),'') IS NULL OR v.item IS NOT NULL)
      ORDER BY o.source_row LIMIT 51`));
  }
  return {rows,canExport:access.can_export};
}
