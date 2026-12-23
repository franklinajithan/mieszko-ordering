import "server-only";
import {observedLifecycleFences,type LifecycleFences} from "@/lib/deliveries/nebula-jobs";
import {reviewedScanSourceCurrent} from "./reviewed-scan-source";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";
import {receivingIssuesEnabled} from "./receiving-issues";

export const claimCreditsEnabled=()=>receivingIssuesEnabled()&&process.env.MRMS_CLAIM_CREDIT_ALLOCATIONS_ENABLED==="1";

function scope(digest:string,id:string){
  return sql`SELECT i.id,i.store_id,i.supplier_ref,
    mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve,
    mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id) AS can_export
    FROM mrms_invoice.invoices i WHERE i.id=${id}
    AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)`;
}

function creditEntries(){
  return sql`SELECT a.evidence_id,a.invoice_id,e.source_ref,a.gross_amount,
    COALESCE((SELECT sum(c.gross_amount) FROM mrms_invoice.claim_credit_allocations c WHERE c.evidence_id=a.evidence_id AND c.invoice_id=a.invoice_id),0) AS attributed
    FROM allowed i JOIN mrms_invoice.settlement_allocations a ON a.invoice_id=i.id
    JOIN mrms_invoice.settlement_evidence e ON e.id=a.evidence_id AND e.store_id=i.store_id AND e.supplier_ref=i.supplier_ref
    WHERE e.evidence_type='credit_note'`;
}
function claims(fences:LifecycleFences){
  return sql`SELECT r.id,r.invoice_id,r.line_row,l.item_code,r.reason,d.version,
    d.net_value+d.vat_value AS gross,
    COALESCE((SELECT sum(c.gross_amount) FROM mrms_invoice.claim_credit_allocations c WHERE c.issue_id=r.id),0) AS attributed,
    d.version=(SELECT max(v.version) FROM mrms_invoice.claim_drafts v WHERE v.issue_id=r.id)
      AND d.confirmation_id=(SELECT max(v.id) FROM mrms_invoice.receipt_confirmations v WHERE v.invoice_id=r.invoice_id AND v.line_row=r.line_row)
      AND ${reviewedScanSourceCurrent(sql`r.invoice_id`,sql`(SELECT confirmed_at FROM mrms_invoice.receipt_confirmations WHERE id=d.confirmation_id)`,fences)} AS current
    FROM allowed i JOIN mrms_invoice.receiving_issues r ON r.invoice_id=i.id
    JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
    JOIN LATERAL (
      SELECT d.* FROM mrms_invoice.claim_drafts d JOIN mrms_invoice.claim_dispatch_evidence s USING(issue_id,version)
      WHERE d.issue_id=r.id ORDER BY d.version DESC LIMIT 1
    ) d ON TRUE`;
}
type Credit={id:string;source_ref:string;gross:string;attributed:string;remaining:string};
type Claim={id:string;item_code:string;reason:string;version:number;gross:string;attributed:string;remaining:string;current:boolean};
type Attribution={issue:string;version:number;source_ref:string;gross:string;recorded:string;actor:string;note:string};
type ClaimCreditView={can_approve:boolean;can_export:boolean;credits:Credit[];claims:Claim[];history:Attribution[]};
export async function claimCreditView(digest:string,id:string):Promise<ClaimCreditView|undefined>{
  const fences=await observedLifecycleFences();
  const [view]=await getDb().execute<ClaimCreditView>(sql`
    WITH allowed AS (${scope(digest,id)}), credits AS MATERIALIZED (${creditEntries()}), c AS MATERIALIZED (${claims(fences)})
    SELECT i.can_approve,i.can_export,
      COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM (
        SELECT evidence_id::text AS id,source_ref,gross_amount::text AS gross,attributed::text,(gross_amount-attributed)::text AS remaining
        FROM credits ORDER BY evidence_id LIMIT 101) v),'[]'::jsonb) AS credits,
      COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM (
        SELECT id::text,item_code,reason,version,gross::text,attributed::text,(gross-attributed)::text AS remaining,current
        FROM c ORDER BY id LIMIT 101) v),'[]'::jsonb) AS claims,
      COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.recorded DESC) FROM (
        SELECT a.issue_id::text AS issue,a.claim_version AS version,e.source_ref,a.gross_amount::text AS gross,
          a.recorded_at::text AS recorded,u.display_name AS actor,a.note
        FROM mrms_invoice.claim_credit_allocations a JOIN mrms_invoice.settlement_evidence e ON e.id=a.evidence_id
        JOIN mrms_identity.users u ON u.id=a.recorded_by WHERE a.invoice_id=i.id ORDER BY a.recorded_at DESC LIMIT 100) v),'[]'::jsonb) AS history
    FROM allowed i`);
  return view;
}

// All changes for a single invoice serialise on its existing row (the same lock used by settlement).
// Receipt edits and claim preparation/dispatch serialise on its line, so take that lock too.
export async function recordClaimCredit(digest:string,id:string,input:{issue:string;version:number;evidence:string;gross:string;note:string}){
  if(!/^\d{1,18}(?:\.\d{1,2})?$/.test(input.gross)||!/[1-9]/.test(input.gross)||!input.note.trim()||input.note.length>1000)return "invalid";
  return getDb().transaction(async tx=>{
    const [actor]=await tx.execute<{reviewer:string}>(sql`
      WITH allowed AS (${scope(digest,id)}) SELECT s.user_id::text AS reviewer
      FROM allowed a JOIN mrms_invoice.invoices i ON i.id=a.id
      JOIN mrms_identity.sessions s ON s.token_digest=${digest} WHERE a.can_approve FOR UPDATE OF i`);
    if(!actor)return "forbidden";
    const [line]=await tx.execute<{row:number}>(sql`
      SELECT l.source_row AS row FROM mrms_invoice.receiving_issues r
      JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
      WHERE r.invoice_id=${id} AND r.id=${input.issue} FOR UPDATE OF l`);
    if(!line)return "invalid";
    const fences=await observedLifecycleFences();
    const [check]=await tx.execute<{valid:boolean;duplicate:boolean;fits:boolean}>(sql`
      WITH allowed AS (${scope(digest,id)}), credits AS (${creditEntries()}), c AS (${claims(fences)})
      SELECT COALESCE(c.current AND c.version=${input.version},false) AS valid,
        EXISTS(SELECT 1 FROM mrms_invoice.claim_credit_allocations a
          WHERE a.evidence_id=${input.evidence} AND a.invoice_id=${id} AND a.issue_id=${input.issue}) AS duplicate,
        (${input.gross}::numeric<=c.gross-c.attributed AND ${input.gross}::numeric<=e.gross_amount-e.attributed) AS fits
      FROM c CROSS JOIN credits e WHERE c.id=${input.issue} AND e.evidence_id=${input.evidence}`);
    if(!check?.valid)return "stale";
    if(check.duplicate)return "duplicate";
    if(!check.fits)return "exceeds";
    await tx.execute(sql`INSERT INTO mrms_invoice.claim_credit_allocations
      (evidence_id,invoice_id,issue_id,claim_version,gross_amount,recorded_by,note)
      VALUES(${input.evidence},${id},${input.issue},${input.version},${input.gross},${actor.reviewer},${input.note})`);
    return "saved";
  });
}
