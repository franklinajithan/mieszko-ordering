import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { SalesDay } from "./sales-calendar";

export async function loadStoreSales(from:string,until:string) {
  const rows=await db.execute<{
    id:number; name:string; day:string|null; units:string|null; complete:boolean; partial:boolean;
  }>(sql`
    WITH active AS (SELECT id,name FROM stores WHERE is_active),
    actual AS (
      SELECT p.store_id,d.sales_date AS day,SUM(d.sold_qty)::text AS units
      FROM daily_sales d JOIN store_products p ON p.id=d.store_product_id
      JOIN active s ON s.id=p.store_id
      WHERE d.sales_date BETWEEN ${from}::date AND ${until}::date
      GROUP BY p.store_id,d.sales_date
    ), verified AS (
      SELECT r.store_id,r.source_start_date AS day FROM data_import_runs r
      JOIN active s ON s.id=r.store_id
      WHERE r.source_type='normal_sales' AND r.status='success'
        AND r.imported_at IS NOT NULL AND r.source_start_date=r.source_end_date
        AND r.source_start_date BETWEEN ${from}::date AND ${until}::date
        AND (r.details->>'partial_import') IS DISTINCT FROM 'true'
        AND (r.details->>'has_unmatched_products') IS DISTINCT FROM 'true'
        AND COALESCE(r.rejected_row_count,0)=0
      GROUP BY r.store_id,r.source_start_date
    ), partial AS (
      SELECT p.store_id,p.report_date AS day FROM crm_partial_publications p
      JOIN active s ON s.id=p.store_id
      WHERE p.source_type='normal_sales' AND p.report_date BETWEEN ${from}::date AND ${until}::date
    ), dates AS (
      SELECT store_id,day FROM actual UNION SELECT store_id,day FROM verified UNION SELECT store_id,day FROM partial
    )
    SELECT s.id,s.name,d.day::text,a.units,(v.day IS NOT NULL) AS complete,(p.day IS NOT NULL) AS partial
    FROM active s LEFT JOIN dates d ON d.store_id=s.id
    LEFT JOIN actual a USING (store_id,day)
    LEFT JOIN verified v USING (store_id,day)
    LEFT JOIN partial p USING (store_id,day)
    ORDER BY s.name,s.id,d.day
  `);
  const stores=new Map<number,{id:number;name:string;days:Map<string,SalesDay>}>();
  for(const row of rows){
    if(!stores.has(row.id)) stores.set(row.id,{id:row.id,name:row.name,days:new Map()});
    if(row.day)stores.get(row.id)!.days.set(row.day,{units:row.units,complete:row.complete,partial:row.partial});
  }
  return [...stores.values()];
}
