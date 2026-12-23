import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {nebulaChoices,nebulaEnabled} from "./nebula-jobs";
import {scanEnabled} from "../invoices/delivery-scans";
import {deliveryHistory} from "./imports";

export type NebulaDelivery={import_id:string;store_id:number;store:string;delivery:string;supplier:string;day:string;dispatch:string;observed_at:string;net:string|null;first_row:number;items:number;can_upload:boolean};
// Store and exact source Delivery ID are the identity. Observe status before filtering.
function latestNebula(digest:string,store:number|null){return sql`
 SELECT DISTINCT ON (i.store_id,i.mapping->'nebula'->>'delivery') i.id AS import_id,i.store_id,s.name AS store,
 i.mapping->'nebula'->>'delivery' AS delivery,i.mapping->'nebula'->>'supplier' AS supplier,
 i.mapping->'nebula'->>'date' AS day,COALESCE(i.mapping->'nebula'->>'dispatch','') AS dispatch,e.lifecycle,e.observed_at
 FROM mrms_delivery.nebula_lifecycle e JOIN mrms_delivery.imports i ON i.id=e.import_id JOIN public.stores s ON s.id=i.store_id
 WHERE i.mapping->'nebula'->>'delivery' ~ '^[0-9]{1,20}$'
 AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id) ${store===null?sql``:sql`AND i.store_id=${store}`}
 ORDER BY i.store_id,i.mapping->'nebula'->>'delivery',e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC`;}
// Exact printed net column only; missing/unreadable values are not zero.
const netTotal=sql`CASE WHEN count(*)>0 AND bool_and(COALESCE(raw_values->>'Total Net Cost','') ~ '^-?[0-9]{1,20}(\\.[0-9]{1,12})?$') THEN sum(CASE WHEN COALESCE(raw_values->>'Total Net Cost','') ~ '^-?[0-9]{1,20}(\\.[0-9]{1,12})?$' THEN (raw_values->>'Total Net Cost')::numeric END)::text END`;
export function openNebulaDeliveries(digest:string,store:number,from:string,to:string){return getDb().execute<NebulaDelivery>(sql`
 WITH latest AS MATERIALIZED (${latestNebula(digest,store)}) SELECT l.import_id::text,l.store_id,l.store,l.delivery,l.supplier,l.day,l.dispatch,l.observed_at::text,a.net,a.first_row,a.items,(${scanEnabled()} AND mrms_identity.store_session_allows(${digest},'invoice','create',l.store_id)) AS can_upload
 FROM latest l CROSS JOIN LATERAL(SELECT count(*)::int AS items,min(source_row)::int AS first_row,${netTotal} AS net FROM mrms_delivery.observations WHERE import_id=l.import_id AND delivery_ref=l.delivery) a
 WHERE l.lifecycle='Open' AND l.day BETWEEN ${from} AND ${to} AND a.items>0 AND mrms_identity.store_session_allows(${digest},'invoice','view',l.store_id)
 ORDER BY l.day,l.delivery LIMIT 501`);}
export async function nebulaWorkspace(digest:string,id:string){
 const [d]=await getDb().execute<{store_id:number;delivery:string;day:string;supplier:string;dispatch:string;lifecycle:string;latest_id:string;observed_at:string;can_refresh:boolean;first_row:number;net:string|null}>(sql`
 WITH input AS(SELECT i.id,i.store_id,i.mapping->'nebula'->>'delivery' AS delivery FROM mrms_delivery.imports i WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)), latest AS MATERIALIZED (${latestNebula(digest,null)})
 SELECT l.store_id,l.delivery,l.day,l.supplier,l.dispatch,l.lifecycle,l.import_id::text AS latest_id,l.observed_at::text,
 mrms_identity.store_session_allows(${digest},'delivery','create',l.store_id) AS can_refresh,a.first_row,a.net FROM input i JOIN latest l ON l.store_id=i.store_id AND l.delivery=i.delivery
 CROSS JOIN LATERAL(SELECT min(source_row)::int AS first_row,${netTotal} AS net FROM mrms_delivery.observations WHERE import_id=${id} AND delivery_ref=l.delivery) a`);
 if(!d)return null;
 let refreshStore:string|null=null;
 if(nebulaEnabled()&&d.can_refresh&&d.lifecycle==='Open'){try{const c=await nebulaChoices((await deliveryHistory(digest,null)).stores);refreshStore=c.stores.find(s=>s.id===d.store_id)?.key??null;}catch{/* no connector configuration */}}
 return {...d,refreshStore};
}
export function nebulaReceiptRows(digest:string,id:string,after:number){return getDb().execute<{row:number;raw:Record<string,string>;qty:string;unit:string|null}>(sql`
 SELECT o.source_row AS row,o.raw_values AS raw,o.delivered_quantity::text AS qty,o.normalised_values->>'unitOfMeasure' AS unit FROM mrms_delivery.observations o JOIN mrms_delivery.imports i ON i.id=o.import_id
 WHERE i.id=${id} AND o.source_row>${after} AND o.delivery_ref=i.mapping->'nebula'->>'delivery' AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
 ORDER BY o.source_row LIMIT 201`);}
export function nebulaVersions(digest:string,id:string){return getDb().execute<{id:string;name:string;lifecycle:string;observed_at:string;first:boolean;can_export:boolean;job_id:string;manifest_index:number}>(sql`
 WITH target AS(SELECT store_id,mapping->'nebula'->>'delivery' AS delivery FROM mrms_delivery.imports WHERE id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',store_id)),
 versions AS(SELECT i.id::text,i.original_name AS name,COALESCE(e.lifecycle,'Unknown (legacy import)') AS lifecycle,COALESCE(e.observed_at,i.created_at) AS observed_at,COALESCE(e.job_id,'legacy-'||i.id::text) AS job_id,COALESCE(e.manifest_index,0) AS manifest_index,
 row_number() OVER(ORDER BY COALESCE(e.observed_at,i.created_at),COALESCE(e.recorded_at,i.created_at),i.id,e.job_id,e.manifest_index)=1 AS first,
 mrms_identity.store_session_allows(${digest},'delivery','export',i.store_id) AS can_export
 FROM target t JOIN mrms_delivery.imports i ON i.store_id=t.store_id AND i.mapping->'nebula'->>'delivery'=t.delivery LEFT JOIN mrms_delivery.nebula_lifecycle e ON e.import_id=i.id)
 SELECT id,name,lifecycle,observed_at::text,first,can_export,job_id,manifest_index FROM versions ORDER BY first DESC,observed_at DESC,job_id DESC,manifest_index DESC LIMIT 201`);}
export function nebulaDocumentHistory(digest:string,id:string){return getDb().execute<{id:string;import_id:string;row:number;name:string;kind:string;status:string;reference:string|null;net:string|null;currency:string|null;can_export:boolean}>(sql`
 WITH target AS(SELECT store_id,mapping->'nebula'->>'delivery' AS delivery FROM mrms_delivery.imports WHERE id=${id} AND mrms_identity.store_session_allows(${digest},'delivery','view',store_id) AND mrms_identity.store_session_allows(${digest},'invoice','view',store_id))
 SELECT s.id::text,s.import_id::text,s.source_row AS row,s.file_name AS name,s.document_kind AS kind,s.status,s.extracted->>'invoiceNumber' AS reference,s.extracted->>'netTotal' AS net,s.extracted->>'currency' AS currency,
 mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id) AS can_export
 FROM target t JOIN mrms_delivery.imports i ON i.store_id=t.store_id AND i.mapping->'nebula'->>'delivery'=t.delivery JOIN mrms_invoice.delivery_scans s ON s.import_id=i.id AND s.store_id=i.store_id
 ORDER BY s.id DESC LIMIT 201`);}
