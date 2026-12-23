import "server-only";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent} from "./reviewed-scan-source";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
export const closeoutPageSize=50;
export const closeoutFilters=["all","review","booking","unknown","claims","balance","gross_missing"] as const;
export type CloseoutFilter=typeof closeoutFilters[number];
type CloseoutRow={id:string;store:string;supplier:string;reference:string;day:string;review:string;booking:string;booking_ref:string|null;booked_gross:string|null;gross:string|null;line_net:string;paid:string;credits:string;balance:string|null;payment:string;issues:number;sent_open:string;allocation_version:number|null};
type CloseoutTotals={invoices:number;booked_gross:string;known_gross:string;gross_missing:number;line_net:string;paid:string;credits:string;known_balance:string;issues:number;sent_open:string;booking_unknown:number;booking_pending:number;review_pending:number};
export async function bookkeepingCloseout(input:{digest:string;store:number|null;from:string;to:string;search:string;filter:CloseoutFilter;page:number}):Promise<{totals:CloseoutTotals;rows:CloseoutRow[];filtered:number}>{
 const {digest,store,from,to,search,filter,page}=input;
 const fences=await observedLifecycleFences();
 const [result]=await getDb().execute<{totals:CloseoutTotals;rows:CloseoutRow[];filtered:number}>(sql`
 WITH allowed AS MATERIALIZED (
  SELECT i.*,s.name AS store FROM mrms_invoice.invoices i JOIN public.stores s ON s.id=i.store_id
  WHERE mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
  AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)
  AND (${store}::int IS NULL OR i.store_id=${store}::int)
  AND i.invoice_date BETWEEN ${from}::date AND ${to}::date
  AND (${search}='' OR strpos(lower(i.supplier_ref),lower(${search}))>0 OR strpos(lower(i.invoice_ref),lower(${search}))>0
   OR EXISTS(SELECT 1 FROM mrms_invoice.lines l WHERE l.invoice_id=i.id AND strpos(lower(l.item_code),lower(${search}))>0))
 ), receipt_claims AS (
  SELECT i.id,r.id AS issue,d.net_value+d.vat_value AS gross,
   (d.version IS NOT NULL AND dispatch.version IS NOT NULL AND d.confirmation_id=(SELECT max(c.id) FROM mrms_invoice.receipt_confirmations c WHERE c.invoice_id=i.id AND c.line_row=r.line_row)
     AND ${reviewedScanSourceCurrent(sql`i.id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=d.confirmation_id)`,fences)}) IS TRUE AS current_sent,
   COALESCE((SELECT sum(a.gross_amount) FROM mrms_invoice.claim_credit_allocations a WHERE a.issue_id=r.id),0) AS credited
  FROM allowed i JOIN mrms_invoice.receiving_issues r ON r.invoice_id=i.id
  LEFT JOIN LATERAL(SELECT * FROM mrms_invoice.claim_drafts d WHERE d.issue_id=r.id ORDER BY version DESC LIMIT 1)d ON TRUE
  LEFT JOIN mrms_invoice.claim_dispatch_evidence dispatch ON dispatch.issue_id=r.id AND dispatch.version=d.version
 ), claim_summary AS (
  SELECT id,count(*) FILTER(WHERE NOT current_sent OR gross IS NULL OR gross<=0 OR credited<>gross)::int AS issues,
   COALESCE(sum(greatest(gross-credited,0)) FILTER(WHERE current_sent),0) AS sent_open FROM receipt_claims GROUP BY id
 ), amounts AS (
  SELECT i.id,coalesce(sum(a.gross_amount) FILTER(WHERE e.evidence_type='bank_payment'),0) AS paid,
   coalesce(sum(a.gross_amount) FILTER(WHERE e.evidence_type='credit_note'),0) AS credits
  FROM allowed i LEFT JOIN mrms_invoice.settlement_allocations a ON a.invoice_id=i.id
  LEFT JOIN mrms_invoice.settlement_evidence e ON e.id=a.evidence_id AND e.store_id=i.store_id AND e.supplier_ref=i.supplier_ref GROUP BY i.id
 ), rows AS MATERIALIZED (
  SELECT i.id::text,i.store,i.supplier_ref AS supplier,i.invoice_ref AS reference,i.invoice_date::text AS day,
   CASE WHEN NOT ${reviewedScanSourceCurrent(sql`i.id`,sql`clock_timestamp()`,fences)} THEN 'Source recheck required'
        WHEN r.outcome='reconciled' AND r.verified_basis THEN 'Reconciled review recorded'
        WHEN r.outcome='needs_review' THEN 'Needs review' ELSE 'Not reviewed' END AS review,
   CASE WHEN b.outcome='unknown' THEN 'Unknown - check destination'
        WHEN b.outcome='confirmed' AND b.review_version<>i.review_version THEN 'Booked - review revised'
        WHEN b.outcome='confirmed' THEN 'External confirmation recorded'
        WHEN b.outcome='not_found' THEN 'Checked absence - reapprove'
        ELSE 'No booking recorded' END AS booking,
   b.external_ref AS booking_ref,CASE WHEN b.outcome='confirmed' THEN b.gross_amount END AS booked_gross,t.gross_amount AS gross,
   COALESCE((SELECT sum(l.invoiced_units*l.net_unit_cost) FROM mrms_invoice.lines l WHERE l.invoice_id=i.id),0) AS line_net,
   m.paid,m.credits,t.gross_amount-m.paid-m.credits AS balance,
   CASE WHEN t.gross_amount IS NULL THEN 'Unknown gross'
        WHEN m.paid=0 AND m.credits=0 THEN 'No settlement evidence'
        WHEN t.gross_amount=m.paid+m.credits AND m.paid=t.gross_amount THEN 'Bank payment evidenced'
        WHEN t.gross_amount=m.paid+m.credits THEN 'Settled with credit'
        WHEN t.gross_amount<m.paid+m.credits THEN 'Settlement conflict'
        ELSE 'Part settled' END AS payment,
   COALESCE(c.issues,0) AS issues,COALESCE(c.sent_open,0) AS sent_open,v.version AS allocation_version
  FROM allowed i LEFT JOIN mrms_invoice.reviews r ON r.invoice_id=i.id AND r.review_version=i.review_version
  LEFT JOIN LATERAL(SELECT outcome,review_version,external_ref,gross_amount FROM mrms_invoice.booking_evidence b WHERE b.invoice_id=i.id ORDER BY version DESC LIMIT 1)b ON TRUE
  LEFT JOIN LATERAL(SELECT version FROM mrms_invoice.allocation_revisions v WHERE v.invoice_id=i.id AND v.status='approved' ORDER BY version DESC LIMIT 1)v ON TRUE
  LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=i.id JOIN amounts m ON m.id=i.id LEFT JOIN claim_summary c ON c.id=i.id
 ), filtered AS MATERIALIZED (
  SELECT * FROM rows WHERE CASE ${filter}
   WHEN 'review' THEN review<>'Reconciled review recorded'
   WHEN 'booking' THEN booking<>'External confirmation recorded'
   WHEN 'unknown' THEN booking='Unknown - check destination'
   WHEN 'claims' THEN issues>0
   WHEN 'balance' THEN balance IS NOT NULL AND balance<>0
   WHEN 'gross_missing' THEN gross IS NULL ELSE TRUE END
 ), page AS (
  SELECT id,store,supplier,reference,day,review,booking,booking_ref,booked_gross::text,gross::text,line_net::text,paid::text,credits::text,balance::text,payment,issues,sent_open::text,allocation_version
  FROM filtered ORDER BY day,store,supplier,reference,id LIMIT ${closeoutPageSize+1} OFFSET ${page*closeoutPageSize}
 )
 SELECT (SELECT jsonb_build_object('invoices',count(*)::int,'booked_gross',coalesce(sum(booked_gross),0)::text,'known_gross',coalesce(sum(gross),0)::text,
 'gross_missing',count(*) FILTER(WHERE gross IS NULL)::int,'line_net',coalesce(sum(line_net),0)::text,
 'paid',coalesce(sum(paid),0)::text,'credits',coalesce(sum(credits),0)::text,'known_balance',coalesce(sum(balance),0)::text,
 'issues',coalesce(sum(issues),0)::int,'sent_open',coalesce(sum(sent_open),0)::text,
 'booking_unknown',count(*) FILTER(WHERE booking='Unknown - check destination')::int,
 'booking_pending',count(*) FILTER(WHERE booking<>'External confirmation recorded')::int,
 'review_pending',count(*) FILTER(WHERE review<>'Reconciled review recorded')::int) FROM rows) AS totals,
 (SELECT count(*)::int FROM filtered) AS filtered,
 COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY day,store,supplier,reference,id) FROM page),'[]'::jsonb) AS rows
 `);
 return result;
}
