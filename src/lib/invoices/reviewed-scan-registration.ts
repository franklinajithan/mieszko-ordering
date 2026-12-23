import "server-only";
import {createHash} from "node:crypto";
import {sql} from "drizzle-orm";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {getDb} from "@/db/client";
import {extractedInvoice,scanMime} from "./scan-extraction";
import {createInvoice} from "./register";
import {scanReceiptEvidence} from "./delivery-scans";
import {reviewedScanRegistration} from "./reviewed-scan-registration-model";
import type {ReceiptEvidenceLine} from "./draft-receipt-match";

export const reviewedScanRegistrationEnabled=()=>process.env.MRMS_REVIEWED_SCAN_REGISTER_ENABLED==="1";
type Source={store_id:number;supplier:string;delivery:string;day:string;latest_id:string;job_id:string;manifest_index:number;observed_at:string;file_name:string;file_sha256:string;extracted:unknown;can_write:boolean;invoice_count:number};
async function source(digest:string,id:string,row:number,scan:string){
 const [r]=await getDb().execute<Source>(sql`
 WITH target AS (
  SELECT i.store_id,o.delivery_ref AS delivery,o.supplier_ref AS supplier,o.business_date AS day
  FROM mrms_delivery.imports i JOIN mrms_delivery.observations o ON o.import_id=i.id AND o.source_row=${row}
  WHERE i.id=${id} AND i.mapping->'nebula'->>'delivery'=o.delivery_ref
    AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
    AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 ), latest AS (
  SELECT i.id::text AS latest_id,e.lifecycle,e.job_id,e.manifest_index,e.observed_at, i.mapping->'nebula'->>'supplier' AS supplier, i.mapping->'nebula'->>'date' AS day
  FROM target t JOIN mrms_delivery.imports i ON i.store_id=t.store_id AND i.mapping->'nebula'->>'delivery'=t.delivery
  JOIN mrms_delivery.nebula_lifecycle e ON e.import_id=i.id
  ORDER BY e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC LIMIT 1
 ), documents AS (
  SELECT x.*,o.delivery_ref AS source_delivery,o.supplier_ref AS source_supplier,o.business_date AS source_day FROM target t JOIN mrms_delivery.imports i ON i.store_id=t.store_id AND i.mapping->'nebula'->>'delivery'=t.delivery
  JOIN mrms_invoice.delivery_scans x ON x.import_id=i.id AND x.store_id=t.store_id AND x.document_kind='invoice'
  JOIN mrms_delivery.observations o ON o.import_id=x.import_id AND o.source_row=x.source_row
 )
 SELECT t.store_id,t.supplier,t.delivery,t.day::text,l.latest_id,l.job_id,l.manifest_index,l.observed_at::text,x.file_name,x.file_sha256,x.extracted,
 mrms_identity.store_session_allows(${digest},'invoice','create',t.store_id) AS can_write,
 (SELECT count(*)::int FROM documents) AS invoice_count
 FROM target t CROSS JOIN latest l JOIN documents x ON x.id=${scan}
 WHERE l.latest_id=${id} AND l.lifecycle='Open' AND l.supplier=t.supplier AND l.day=t.day::text AND x.status='review' AND (x.source_delivery,x.source_supplier,x.source_day)=(t.delivery,t.supplier,t.day)
 `);
 return r??null;
}
export async function previewReviewedRegistration(digest:string,id:string,row:number,scan:string){
 if(!reviewedScanRegistrationEnabled())return null;
 const s=await source(digest,id,row,scan);if(!s||!s.can_write||s.invoice_count!==1)return null;
 const fences=await observedLifecycleFences();
 if(!fences.available || fences.rows.some(r=>r.store_id===s.store_id&&r.delivery===s.delivery&&(Date.parse(r.observed_at)>Date.parse(s.observed_at)||(Date.parse(r.observed_at)===Date.parse(s.observed_at)&&(r.job_id!==s.job_id||r.lifecycle!=="Open")))))return null;
 const parsed=extractedInvoice.safeParse(s.extracted);if(!parsed.success)return null;
 const draft=parsed.data;
 const identifiers=draft.lines.flatMap(l=>[l.barcode,l.supplierProductCode]).filter((v):v is string=>!!v);
 const [receipt,historical]=await Promise.all([scanReceiptEvidence(digest,id,row),getDb().execute<Omit<ReceiptEvidenceLine,"row">>(sql`
  WITH latest AS MATERIALIZED (
   SELECT DISTINCT ON (i.mapping->'nebula'->>'delivery') i.id,i.mapping->'nebula'->>'delivery' AS delivery,e.lifecycle,e.job_id,e.observed_at,i.mapping->'nebula'->>'supplier' AS supplier,i.mapping->'nebula'->>'date' AS day
   FROM mrms_delivery.imports i JOIN mrms_delivery.nebula_lifecycle e ON e.import_id=i.id
   WHERE i.store_id=${s.store_id} AND i.mapping->'nebula'->>'delivery' ~ '^[0-9]{1,20}$'
   ORDER BY i.mapping->'nebula'->>'delivery',e.observed_at DESC,e.recorded_at DESC,e.job_id DESC,e.manifest_index DESC
  )
  SELECT DISTINCT o.normalised_values->>'itemCode' AS item_code,o.normalised_values->>'barcode' AS barcode,
   o.normalised_values->>'supplierProductCode' AS supplier_code,o.normalised_values->>'unitOfMeasure' AS unit,
   '0' AS quantity,NULL::text AS unit_cost,o.normalised_values->>'caseSize' AS case_size
  FROM latest l JOIN mrms_delivery.observations o ON o.import_id=l.id
  WHERE l.lifecycle='Closed' AND o.delivery_ref=l.delivery AND o.supplier_ref=l.supplier AND o.business_date::text=l.day
   AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(${JSON.stringify(fences.rows)}::jsonb)
     AS hold(store_id integer,delivery text,observed_at timestamptz,job_id text,lifecycle text)
     WHERE hold.store_id=${s.store_id} AND hold.delivery=l.delivery AND
       (hold.observed_at>l.observed_at OR (hold.observed_at=l.observed_at AND
        (hold.job_id IS DISTINCT FROM l.job_id OR hold.lifecycle IS DISTINCT FROM l.lifecycle))))
   AND o.supplier_ref=${s.supplier} AND o.business_date<=${s.day}::date
   AND (o.normalised_values->>'barcode' IN (SELECT jsonb_array_elements_text(${JSON.stringify(identifiers)}::jsonb))
     OR o.normalised_values->>'supplierProductCode' IN (SELECT jsonb_array_elements_text(${JSON.stringify(identifiers)}::jsonb)))
  ORDER BY item_code,barcode,supplier_code,unit,case_size LIMIT 2001
 `)]);
 const result=reviewedScanRegistration(draft,s.supplier,receipt,historical.map((x,i)=>({...x,row:i+1})));
 if(historical.length>2000)result.errors.push("Too many historical matches; review manually.");
 const fingerprint=createHash("sha256").update(JSON.stringify([id,row,scan,s.job_id,s.manifest_index,s.observed_at,s.file_sha256,draft,result])).digest("hex");
 return {source:s,result,fingerprint};
}
export async function registerReviewedScan(digest:string,id:string,row:number,scan:string,expected:string){
 const p=await previewReviewedRegistration(digest,id,row,scan);if(!p||p.fingerprint!==expected||p.result.errors.length)return {result:"held"} as const;
 const [file]=await getDb().execute<{original_file:Buffer;file_name:string}>(sql`
  SELECT original_file,file_name FROM mrms_invoice.delivery_scans WHERE id=${scan} AND store_id=${p.source.store_id}
   AND file_sha256=${p.source.file_sha256} AND status='review'
   AND mrms_identity.store_session_allows(${digest},'invoice','create',store_id)
 `);
 if(!file||!scanMime(file.original_file)||createHash("sha256").update(file.original_file).digest("hex")!==p.source.file_sha256)return {result:"held"} as const;
 return createInvoice({digest,store:p.source.store_id,bytes:file.original_file,name:file.file_name,invoice:{header:p.result.header,lines:p.result.rows.map(({source_row,item_code,invoiced_units,net_unit_cost})=>({source_row,item_code,invoiced_units,net_unit_cost}))}});
}
