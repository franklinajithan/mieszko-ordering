import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {draftQuantity,scanBackedInvoice} from "./reviewed-claim-revision";
import {observedLifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent,reviewedScanClaimBasis} from "./reviewed-scan-source";
import { claimDraftAmount } from "./claim-draft";
import { invoicesEnabled } from "./register";

export const receivingIssuesEnabled = () => invoicesEnabled() && process.env.MRMS_RECEIVING_ISSUES_ENABLED === "1";
export const reasons = {missing:"Missing / short delivered",damaged:"Damaged on arrival",short_dated:"Short-dated"} as const;
export type IssueReason = keyof typeof reasons;
function scoped(digest: string, invoice: string) {
  return sql`SELECT i.id, i.invoice_date, i.supplier_ref, i.invoice_ref, s.name AS store,
    mrms_identity.store_session_allows(${digest},'invoice','create',i.store_id) AS can_write,
    mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id) AS can_export,
    mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve
    FROM mrms_invoice.invoices i JOIN public.stores s ON s.id=i.store_id
    WHERE i.id=${invoice} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)`;
}
export async function receivingIssueHeader(digest:string,invoice:string) {
  const [r]=await getDb().execute<{id:string;supplier_ref:string;invoice_ref:string;store:string;can_write:boolean;can_export:boolean;can_approve:boolean}>(scoped(digest,invoice));
  return r;
}
export function receivingIssueLines(digest:string,invoice:string) {
  return getDb().execute<{source_row:number;item_code:string;invoiced_units:string}>(sql`
    WITH allowed AS (${scoped(digest,invoice)}) SELECT l.source_row,l.item_code,l.invoiced_units::text
    FROM allowed a JOIN mrms_invoice.lines l ON l.invoice_id=a.id ORDER BY l.source_row`);
}
type DispatchEvidence = {version:number;sent_date:string;source_reference:string;recorded_at:string;reviewer:string};
type Draft = {version:number;quantity:string;adjusted:boolean;supplier_product_code:string;barcode:string|null;basis:"each"|"case";vat_rate:string;net_value:string;vat_value:string;gross_value:string;prepared_at:string;count_changed:boolean;source_changed:boolean;dispatch:DispatchEvidence|null};
type Issue = {draft:Draft|null;id:string;line_row:number;item_code:string;reason:IssueReason;affected_qty:string;notes:string;printed_date:string|null;lot:string|null;photos:{id:string;name:string}[];last_dispatch:DispatchEvidence|null};
export async function receivingIssues(digest:string,invoice:string,offset:number) {
  const fences=await observedLifecycleFences();
  return getDb().execute<Issue>(sql`
    WITH allowed AS (${scoped(digest,invoice)}), recent AS (
      SELECT r.*, l.item_code FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id
      JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
      ORDER BY r.id DESC LIMIT 51 OFFSET ${offset}
    )
    SELECT r.id,r.line_row,r.item_code,r.reason,trim_scale(r.affected_qty)::text AS affected_qty,r.notes,r.printed_date::text,r.lot,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id::text,'name',p.name) ORDER BY p.id)
        FROM mrms_invoice.receiving_issue_photos p WHERE p.issue_id=r.id),'[]'::jsonb) AS photos,
      CASE WHEN c.issue_id IS NOT NULL THEN jsonb_build_object(
        'version',c.version,'quantity',trim_scale(${draftQuantity(sql`c`,sql`r`)})::text,'adjusted',c.adjusted_quantity IS NOT NULL,'supplier_product_code',c.supplier_product_code,'barcode',c.barcode,'basis',c.basis,
        'vat_rate',c.vat_rate::text,'net_value',c.net_value::text,'vat_value',c.vat_value::text,
        'gross_value',(c.net_value+c.vat_value)::text,'prepared_at',c.prepared_at::text,
        'dispatch', CASE WHEN ev.version=c.version THEN ev.evidence ELSE NULL END,
        'source_changed',NOT ${reviewedScanSourceCurrent(sql`r.invoice_id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=c.confirmation_id)`,fences)},
        'count_changed',c.confirmation_id IS DISTINCT FROM (SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v
          WHERE v.invoice_id=r.invoice_id AND v.line_row=r.line_row) OR NOT ${reviewedScanSourceCurrent(sql`r.invoice_id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=c.confirmation_id)`,fences)}) ELSE NULL END AS draft, ev.evidence AS last_dispatch
    FROM recent r LEFT JOIN LATERAL (
      SELECT * FROM mrms_invoice.claim_drafts WHERE issue_id=r.id ORDER BY version DESC LIMIT 1
    ) c ON TRUE LEFT JOIN LATERAL (
      SELECT d.version,jsonb_build_object('version',d.version,'sent_date',d.sent_date::text,'source_reference',d.source_reference,
        'recorded_at',d.recorded_at::text,'reviewer',u.display_name) AS evidence
      FROM mrms_invoice.claim_dispatch_evidence d JOIN mrms_identity.users u ON u.id=d.recorded_by
      WHERE d.issue_id=r.id ORDER BY d.version DESC LIMIT 1
    ) ev ON TRUE ORDER BY r.id DESC`);
}
export async function saveReceivingIssue(digest:string,invoice:string,input:{
  row:number;reason:IssueReason;quantity:string;notes:string;printedDate:string|null;lot:string|null;
  photos:{name:string;bytes:Buffer}[];
}) {
  const {photos,...values}=input;
  const hash=createHash("sha256").update(JSON.stringify({...values,photos:photos.map(p=>createHash("sha256").update(p.bytes).digest("hex")).sort()})).digest("hex");
  return getDb().transaction(async tx=>{
    const [line]=await tx.execute<{can_write:boolean}>(sql`
      WITH allowed AS (${scoped(digest,invoice)}) SELECT a.can_write FROM allowed a
      JOIN mrms_invoice.lines l ON l.invoice_id=a.id AND l.source_row=${input.row} WHERE a.can_write FOR UPDATE OF l`);
    if (!line?.can_write) return "forbidden";
    const [check]=await tx.execute<{over:boolean;duplicate:boolean;missing_exists:boolean}>(sql`
      SELECT l.invoiced_units < COALESCE(sum(COALESCE((SELECT latest.adjusted_quantity FROM mrms_invoice.claim_drafts latest WHERE latest.issue_id=r.id ORDER BY latest.version DESC LIMIT 1),r.affected_qty)),0) + ${input.quantity}::numeric AS over,
        COALESCE(bool_or(r.request_sha=${hash}),false) AS duplicate, ${input.reason==="missing"} AND ${scanBackedInvoice(sql`l.invoice_id`)} AND COALESCE(bool_or(r.reason='missing'),false) AS missing_exists
      FROM mrms_invoice.lines l LEFT JOIN mrms_invoice.receiving_issues r
        ON r.invoice_id=l.invoice_id AND r.line_row=l.source_row
      WHERE l.invoice_id=${invoice} AND l.source_row=${input.row} GROUP BY l.invoiced_units,l.invoice_id`);
    if (check.duplicate||check.missing_exists) return "duplicate";
    if (check.over) return "over";
    const [issue]=await tx.execute<{id:string}>(sql`
      WITH allowed AS (${scoped(digest,invoice)}) INSERT INTO mrms_invoice.receiving_issues
      (invoice_id,line_row,reported_by,reason,affected_qty,notes,printed_date,lot,request_sha)
      SELECT a.id,${input.row},s.user_id,${input.reason},${input.quantity}::numeric,${input.notes},${input.printedDate}::date,${input.lot},${hash}
      FROM allowed a JOIN mrms_identity.sessions s ON s.token_digest=${digest} WHERE a.can_write RETURNING id`);
    if (!issue) return "forbidden";
    for (const photo of photos) await tx.execute(sql`INSERT INTO mrms_invoice.receiving_issue_photos(issue_id,name,original_file)
      VALUES (${issue.id},${photo.name},${photo.bytes})`);
    return "saved";
  });
}
export async function receivingIssuePhoto(digest:string,invoice:string,photo:string) {
  const [result]=await getDb().execute<{name:string;original_file:Buffer}>(sql`
    WITH allowed AS (${scoped(digest,invoice)}) SELECT p.name,p.original_file FROM allowed a
    JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id
    JOIN mrms_invoice.receiving_issue_photos p ON p.issue_id=r.id
    WHERE a.can_export AND p.id=${photo}`);
  return result;
}

export async function saveReceivingClaimDraft(digest:string, invoice:string, input:{
  issue:string; supplierCode:string; barcode:string|null; basis:"each"|"case"; vatRate:string;
}) {
  return getDb().transaction(async tx => {
    const [source] = await tx.execute<{affected_qty:string;net_unit_cost:string;reason:IssueReason;printed_date:string|null;has_photo:boolean;row:number}>(sql`
      WITH allowed AS (${scoped(digest,invoice)}) SELECT r.affected_qty::text,l.net_unit_cost::text,r.reason,r.printed_date::text,r.line_row AS row,
        EXISTS(SELECT 1 FROM mrms_invoice.receiving_issue_photos p WHERE p.issue_id=r.id) AS has_photo
      FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id AND r.id=${input.issue}
      JOIN mrms_invoice.lines l ON l.invoice_id=a.id AND l.source_row=r.line_row
      WHERE a.can_write FOR UPDATE OF l`);
    if (!source) return "forbidden";
    {const [adjusted]=await tx.execute<{adjusted:boolean}>(sql`SELECT adjusted_quantity IS NOT NULL AS adjusted FROM mrms_invoice.claim_drafts WHERE issue_id=${input.issue} ORDER BY version DESC LIMIT 1`);if(adjusted?.adjusted)return "duplicate";}
    if ((source.reason !== "missing" && !source.has_photo) ||
        (source.reason === "short_dated" && !source.printed_date)) return "evidence";
    const fences=await observedLifecycleFences();
    const [receipt]=await tx.execute<{id:string;basis:string;verified:boolean}>(sql`
      SELECT c.id,c.basis,(
        (SELECT coalesce(sum(z.affected_qty),0) FROM mrms_invoice.receiving_issues z
          WHERE z.invoice_id=c.invoice_id AND z.line_row=c.line_row AND z.reason='missing')
          = greatest(l.invoiced_units-c.actual_qty,0)
        AND (SELECT coalesce(sum(z.affected_qty),0) FROM mrms_invoice.receiving_issues z
          WHERE z.invoice_id=c.invoice_id AND z.line_row=c.line_row AND z.reason<>'missing')
          <= least(l.invoiced_units,c.actual_qty)
        AND ${reviewedScanSourceCurrent(sql`c.invoice_id`,sql`c.confirmed_at`,fences)}
        AND ${reviewedScanClaimBasis(sql`c.invoice_id`,sql`c.line_row`,sql`c.basis`,sql`c.original_line_net`)}
      ) AS verified
      FROM mrms_invoice.receipt_confirmations c JOIN mrms_invoice.lines l ON l.invoice_id=c.invoice_id AND l.source_row=c.line_row
      WHERE c.invoice_id=${invoice} AND c.line_row=${source.row} ORDER BY c.id DESC LIMIT 1`);
    if(!receipt||receipt.basis!==input.basis||!receipt.verified) return "count";
    const amount = claimDraftAmount(source.affected_qty, source.net_unit_cost, input.vatRate);
    if (!amount) return "basis";
    const [previous]=await tx.execute<{version:number;same:boolean}>(sql`
      SELECT version,confirmation_id=${receipt.id}::bigint AND supplier_product_code=${input.supplierCode}
        AND barcode IS NOT DISTINCT FROM ${input.barcode}::text AND basis=${input.basis}
        AND vat_rate=${input.vatRate}::numeric AS same
      FROM mrms_invoice.claim_drafts WHERE issue_id=${input.issue}
      ORDER BY version DESC LIMIT 1`);
    if(previous?.same) return "duplicate";
    const [draft] = await tx.execute<{issue_id:string}>(sql`
      WITH allowed AS (${scoped(digest,invoice)})
      INSERT INTO mrms_invoice.claim_drafts(issue_id,version,confirmation_id,prepared_by,supplier_product_code,barcode,basis,vat_rate,net_value,vat_value)
      SELECT r.id,${(previous?.version??0)+1},${receipt.id},s.user_id,${input.supplierCode},${input.barcode},${input.basis},${input.vatRate}::numeric,
        ${amount.net}::numeric,${amount.vat}::numeric
      FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id AND r.id=${input.issue}
      JOIN mrms_identity.sessions s ON s.token_digest=${digest} WHERE a.can_write
      ON CONFLICT (issue_id,version) DO NOTHING RETURNING issue_id`);
    return draft ? "saved" : "duplicate";
  });
}

// Record an operator's observation of a sent message, not a provider confirmation.
export async function recordClaimDispatch(digest:string,invoice:string,input:{
  issue:string;version:number;sentDate:string;sourceReference:string;
}) {
  return getDb().transaction(async tx=>{
    const [line]=await tx.execute<{row:number;date_ok:boolean}>(sql`
      WITH allowed AS (${scoped(digest,invoice)})
      SELECT r.line_row AS row, ${input.sentDate}::date >= a.invoice_date
        AND ${input.sentDate}::date <= (clock_timestamp() AT TIME ZONE 'Europe/London')::date AS date_ok
      FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id AND r.id=${input.issue}
      JOIN mrms_invoice.lines l ON l.invoice_id=a.id AND l.source_row=r.line_row
      WHERE a.can_write AND a.can_approve FOR UPDATE OF l`);
    if(!line) return "forbidden";
    if(!line.date_ok) return "date";
    const fences=await observedLifecycleFences();
    const [draft]=await tx.execute<{version:number;current:boolean}>(sql`
      SELECT version,confirmation_id IS NOT DISTINCT FROM (
        SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v WHERE v.invoice_id=${invoice} AND v.line_row=${line.row}
      ) AND ${reviewedScanSourceCurrent(sql`${invoice}::bigint`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=claim_drafts.confirmation_id)`,fences)} AND COALESCE(adjusted_quantity,1)>0 AS current FROM mrms_invoice.claim_drafts WHERE issue_id=${input.issue} ORDER BY version DESC LIMIT 1`);
    if(!draft||!draft.current||draft.version!==input.version) return "stale";
    const [saved]=await tx.execute<{version:number}>(sql`
      WITH allowed AS (${scoped(digest,invoice)})
      INSERT INTO mrms_invoice.claim_dispatch_evidence(issue_id,version,recorded_by,sent_date,source_reference)
      SELECT r.id,${input.version},s.user_id,${input.sentDate}::date,${input.sourceReference}
      FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id AND r.id=${input.issue}
      JOIN mrms_identity.sessions s ON s.token_digest=${digest}
      WHERE a.can_write AND a.can_approve ON CONFLICT (issue_id,version) DO NOTHING RETURNING version`);
    if(saved) return "saved";
    const [existing]=await tx.execute<{same:boolean}>(sql`SELECT
      sent_date=${input.sentDate}::date AND source_reference=${input.sourceReference} AS same
      FROM mrms_invoice.claim_dispatch_evidence WHERE issue_id=${input.issue} AND version=${input.version}`);
    return existing?.same ? "unchanged" : "exists";
  });
}

type ClaimTextLine={issue_id:string;item_code:string;reason:IssueReason;quantity:string;basis:string;supplier_product_code:string;barcode:string|null;
  net_cost:string;net:string;vat:string;gross:string;files:string[];count_changed:boolean};
export async function claimTextLines(digest:string,invoice:string) {
  const fences=await observedLifecycleFences();
  return getDb().execute<ClaimTextLine>(sql`
    WITH allowed AS (${scoped(digest,invoice)})
    SELECT r.id::text AS issue_id,l.item_code,r.reason,trim_scale(${draftQuantity(sql`c`,sql`r`)})::text AS quantity,c.basis,c.supplier_product_code,c.barcode,
      trim_scale(l.net_unit_cost)::text AS net_cost,c.net_value::text AS net,c.vat_value::text AS vat,(c.net_value+c.vat_value)::text AS gross,
      COALESCE((SELECT jsonb_agg(p.name ORDER BY p.id) FROM mrms_invoice.receiving_issue_photos p WHERE p.issue_id=r.id),'[]'::jsonb) AS files,
      c.confirmation_id IS DISTINCT FROM (SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v
        WHERE v.invoice_id=a.id AND v.line_row=r.line_row) OR NOT ${reviewedScanSourceCurrent(sql`a.id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=c.confirmation_id)`,fences)} AS count_changed
    FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id
    JOIN LATERAL (
      SELECT * FROM mrms_invoice.claim_drafts WHERE issue_id=r.id ORDER BY version DESC LIMIT 1
    ) c ON TRUE
    JOIN mrms_invoice.lines l ON l.invoice_id=a.id AND l.source_row=r.line_row
    WHERE a.can_export AND ${draftQuantity(sql`c`,sql`r`)}>0 AND NOT EXISTS(
      SELECT 1 FROM mrms_invoice.claim_dispatch_evidence d WHERE d.issue_id=c.issue_id AND d.version=c.version
    ) ORDER BY l.source_row,r.id LIMIT 501`);
}
