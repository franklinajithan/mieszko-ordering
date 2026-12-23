import "server-only";
import {observedLifecycleFences,type LifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent} from "./reviewed-scan-source";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {receivingIssuesEnabled} from "./receiving-issues";
import {followupDate,followupStatus,type FollowupStatus} from "./claim-followup-model";

export const claimFollowupsEnabled=()=>receivingIssuesEnabled()&&process.env.MRMS_CLAIM_FOLLOWUPS_ENABLED==="1";
export type FollowupRow={issue:string;invoice:string;store:string;supplier:string;reference:string;item:string;claim_version:number;
 sent_date:string;gross:string;credited:string;remaining:string;current:boolean;revision:number;status:FollowupStatus|null;due:string|null;due_state:string;note:string|null};
type History={issue:string;claim_version:number;revision:number;status:FollowupStatus;due:string|null;note:string;actor:string;recorded:string};

function permitted(digest:string,invoice:string|null){
 return sql`SELECT i.id,i.store_id,i.supplier_ref,i.invoice_ref,s.name AS store
 FROM mrms_invoice.invoices i JOIN public.stores s ON s.id=i.store_id
 WHERE mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 ${invoice===null?sql``:sql`AND i.id=${invoice}`}`;
}
function rowsSql(digest:string,invoice:string|null,fences:LifecycleFences){
 return sql`
 WITH allowed AS MATERIALIZED (${permitted(digest,invoice)}), sent AS (
 SELECT r.id AS issue,i.id AS invoice,i.store,i.supplier_ref AS supplier,i.invoice_ref AS reference,l.item_code AS item,
 d.version AS claim_version,d.sent_date,c.net_value+c.vat_value AS gross,
 COALESCE((SELECT sum(a.gross_amount) FROM mrms_invoice.claim_credit_allocations a WHERE a.issue_id=r.id),0) AS credited,
 (c.version=(SELECT max(v.version) FROM mrms_invoice.claim_drafts v WHERE v.issue_id=r.id)
 AND c.confirmation_id=(SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v WHERE v.invoice_id=r.invoice_id AND v.line_row=r.line_row)
 AND ${reviewedScanSourceCurrent(sql`r.invoice_id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=c.confirmation_id)`,fences)}) IS TRUE AS current,
 COALESCE(f.revision,0) AS revision,f.status,f.next_due AS due,f.note
 FROM allowed i JOIN mrms_invoice.receiving_issues r ON r.invoice_id=i.id
 JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
 JOIN LATERAL (SELECT * FROM mrms_invoice.claim_dispatch_evidence v WHERE v.issue_id=r.id ORDER BY version DESC LIMIT 1) d ON TRUE
 JOIN mrms_invoice.claim_drafts c ON c.issue_id=d.issue_id AND c.version=d.version
 LEFT JOIN LATERAL (SELECT * FROM mrms_invoice.claim_followup_events e WHERE e.issue_id=r.id AND e.claim_version=d.version ORDER BY revision DESC LIMIT 1) f ON TRUE
 ), review AS (
 SELECT *,gross-credited AS remaining,CASE WHEN NOT current OR credited>gross THEN 'Review revised claim'
 WHEN gross>0 AND credited=gross THEN 'Credit attributed'
 WHEN due IS NULL THEN 'No follow-up date'
 WHEN due<(clock_timestamp() AT TIME ZONE 'Europe/London')::date THEN 'Overdue'
 WHEN due=(clock_timestamp() AT TIME ZONE 'Europe/London')::date THEN 'Due today'
 ELSE 'Upcoming' END AS due_state FROM sent
 )`;
}
export async function claimFollowupRows(digest:string,invoice:string|null,activeOnly:boolean):Promise<FollowupRow[]>{
 const fences=await observedLifecycleFences();
 return Array.from(await getDb().execute<FollowupRow>(sql`
 ${rowsSql(digest,invoice,fences)}
 SELECT issue::text,invoice::text,store,supplier,reference,item,claim_version,sent_date::text,
 gross::text,credited::text,remaining::text,current,revision,status,due::text,due_state,note
 FROM review WHERE (${!activeOnly} OR due_state<>'Credit attributed')
 ORDER BY CASE due_state WHEN 'Review revised claim' THEN 0 WHEN 'Overdue' THEN 1 WHEN 'Due today' THEN 2 WHEN 'No follow-up date' THEN 3 WHEN 'Upcoming' THEN 4 ELSE 5 END,
 due NULLS LAST,sent_date,issue LIMIT 101`));
}
export async function claimFollowupHistory(digest:string,invoice:string):Promise<History[]>{
 return Array.from(await getDb().execute<History>(sql`
 WITH allowed AS (${permitted(digest,invoice)})
 SELECT f.issue_id::text AS issue,f.claim_version,f.revision,f.status,f.next_due::text AS due,f.note,
 u.display_name AS actor,f.recorded_at::text AS recorded
 FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id
 JOIN mrms_invoice.claim_followup_events f ON f.issue_id=r.id JOIN mrms_identity.users u ON u.id=f.recorded_by
 ORDER BY f.recorded_at DESC,f.issue_id DESC,f.claim_version DESC,f.revision DESC LIMIT 101`));
}
export async function recordClaimFollowup(digest:string,id:string,input:{issue:string;version:number;expected:number;status:FollowupStatus;due:string|null;note:string}){
 if(!followupStatus(input.status)||!input.note.trim()||input.note.length>1000||input.note.includes("\0")||
 (input.due!==null&&!followupDate(input.due))||!Number.isSafeInteger(input.expected)||input.expected<0||!Number.isSafeInteger(input.version)||input.version<1)return "invalid";
 return getDb().transaction(async tx=>{
  const [line]=await tx.execute<{row:number;actor:string}>(sql`
  WITH allowed AS (${permitted(digest,id)})
  SELECT l.source_row AS row,s.user_id::text AS actor FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id AND r.id=${input.issue}
  JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
  JOIN mrms_identity.sessions s ON s.token_digest=${digest}
  WHERE mrms_identity.store_session_allows(${digest},'invoice','approve',a.store_id) FOR UPDATE OF l`);
  if(!line)return "forbidden";
  const fences=await observedLifecycleFences();
  const [sent]=await tx.execute<{version:number;current:boolean;date_ok:boolean}>(sql`
   SELECT d.version,(d.version=(SELECT max(v.version) FROM mrms_invoice.claim_drafts v WHERE v.issue_id=d.issue_id)
     AND c.confirmation_id=(SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v WHERE v.invoice_id=${id} AND v.line_row=${line.row})
     AND ${reviewedScanSourceCurrent(sql`${id}::bigint`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=c.confirmation_id)`,fences)}) IS TRUE AS current,
   (${input.due}::date IS NULL OR ${input.due}::date>=d.sent_date) AS date_ok
   FROM mrms_invoice.claim_dispatch_evidence d JOIN mrms_invoice.claim_drafts c USING(issue_id,version)
   WHERE d.issue_id=${input.issue} ORDER BY d.version DESC LIMIT 1`);
  if(!sent?.current||sent.version!==input.version)return "stale";
  if(!sent.date_ok)return "date";
  const [previous]=await tx.execute<{revision:number;same:boolean}>(sql`
   SELECT revision,status=${input.status} AND next_due IS NOT DISTINCT FROM ${input.due}::date AND note=${input.note} AS same
   FROM mrms_invoice.claim_followup_events WHERE issue_id=${input.issue} AND claim_version=${input.version}
   ORDER BY revision DESC LIMIT 1`);
  if(previous?.same&&previous.revision===input.expected+1)return "unchanged";
  if((previous?.revision??0)!==input.expected)return "conflict";
  if(previous?.same)return "unchanged";
  await tx.execute(sql`INSERT INTO mrms_invoice.claim_followup_events(issue_id,claim_version,revision,status,next_due,note,recorded_by)
   VALUES(${input.issue},${input.version},${input.expected+1},${input.status},${input.due}::date,${input.note},${line.actor})`);
  return "saved";
 });
}
