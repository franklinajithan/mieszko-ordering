import "server-only";
import {sql} from "drizzle-orm";
import {getDb} from "@/db/client";

function scope(digest:string,id:string){
  return sql`SELECT i.id,i.store_id,i.supplier_ref,i.invoice_ref,
    mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_review
    FROM mrms_invoice.invoices i WHERE i.id=${id}
    AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)`;
}
type Allocation={evidence_type:string;source_ref:string;amount:string;recorded:string};
export async function settlementReview(digest:string,id:string){
  const [r]=await getDb().execute<{invoice_ref:string;supplier_ref:string;can_review:boolean;total:string|null;paid:string;credits:string;open:string|null;allocations:Allocation[]}>(sql`
    WITH allowed AS (${scope(digest,id)}), entries AS (
      SELECT e.evidence_type,e.source_ref,a.gross_amount AS amount,a.allocated_at AS recorded
      FROM allowed i JOIN mrms_invoice.settlement_allocations a ON a.invoice_id=i.id
      JOIN mrms_invoice.settlement_evidence e ON e.id=a.evidence_id
        AND e.store_id=i.store_id AND e.supplier_ref=i.supplier_ref
    ), totals AS (
      SELECT COALESCE(sum(amount) FILTER (WHERE evidence_type='bank_payment'),0) AS paid,
        COALESCE(sum(amount) FILTER (WHERE evidence_type='credit_note'),0) AS credits FROM entries
    )
    SELECT i.invoice_ref,i.supplier_ref,i.can_review,t.gross_amount::text AS total,
      b.paid::text,b.credits::text,(t.gross_amount-b.paid-b.credits)::text AS open,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('evidence_type',v.evidence_type,'source_ref',v.source_ref,'amount',v.amount::text,
        'recorded',v.recorded::text) ORDER BY v.recorded DESC) FROM (SELECT * FROM entries ORDER BY recorded DESC LIMIT 100) v),'[]'::jsonb) AS allocations
    FROM allowed i CROSS JOIN totals b LEFT JOIN mrms_invoice.settlement_invoice_totals t ON t.invoice_id=i.id`);
  return r;
}

export async function allocateSettlement(digest:string,id:string,input:{
  evidenceType:"bank_payment"|"credit_note"; ref:string; sourceAmount:string; invoiceAmount:string; allocate:string;
}){
  try {
    return await getDb().transaction(async tx=>{
      const [i]=await tx.execute<{store_id:number;supplier_ref:string;reviewer:string}>(sql`
        WITH allowed AS (${scope(digest,id)})
        SELECT a.store_id,a.supplier_ref,s.user_id AS reviewer FROM allowed a
        JOIN mrms_invoice.invoices i ON i.id=a.id JOIN mrms_identity.sessions s ON s.token_digest=${digest}
        WHERE a.can_review FOR UPDATE OF i`);
      if(!i) return "forbidden";
      const [total]=await tx.execute<{same:boolean}>(sql`
        SELECT gross_amount=${input.invoiceAmount}::numeric AS same FROM mrms_invoice.settlement_invoice_totals WHERE invoice_id=${id}`);
      if(total&&!total.same) return "invoice-total";
      await tx.execute(sql`
        INSERT INTO mrms_invoice.settlement_evidence(store_id,supplier_ref,evidence_type,source_ref,gross_amount,recorded_by)
        VALUES(${i.store_id},${i.supplier_ref},${input.evidenceType},${input.ref},${input.sourceAmount}::numeric,${i.reviewer})
        ON CONFLICT DO NOTHING`);
      const [e]=await tx.execute<{id:string;same:boolean}>(sql`
        SELECT id,gross_amount=${input.sourceAmount}::numeric AS same FROM mrms_invoice.settlement_evidence
        WHERE store_id=${i.store_id} AND supplier_ref=${i.supplier_ref} AND evidence_type=${input.evidenceType}
          AND lower(source_ref)=lower(${input.ref}) FOR UPDATE`);
      if(!e?.same) throw new Error("source-total");
      const [check]=await tx.execute<{duplicate:boolean;invoice_over:boolean;source_over:boolean}>(sql`
        SELECT EXISTS(SELECT 1 FROM mrms_invoice.settlement_allocations WHERE evidence_id=${e.id} AND invoice_id=${id}) AS duplicate,
          (SELECT coalesce(sum(gross_amount),0) FROM mrms_invoice.settlement_allocations WHERE invoice_id=${id})
            + ${input.allocate}::numeric > ${input.invoiceAmount}::numeric AS invoice_over,
          (SELECT coalesce(sum(gross_amount),0) FROM mrms_invoice.settlement_allocations WHERE evidence_id=${e.id})
            + ${input.allocate}::numeric > ${input.sourceAmount}::numeric AS source_over`);
      if(check.duplicate) throw new Error("duplicate");
      if(check.invoice_over||check.source_over) throw new Error("exceeds");
      await tx.execute(sql`
        INSERT INTO mrms_invoice.settlement_invoice_totals(invoice_id,gross_amount,verified_by)
        VALUES(${id},${input.invoiceAmount}::numeric,${i.reviewer}) ON CONFLICT DO NOTHING`);
      await tx.execute(sql`
        INSERT INTO mrms_invoice.settlement_allocations(evidence_id,invoice_id,gross_amount,allocated_by)
        VALUES(${e.id},${id},${input.allocate}::numeric,${i.reviewer})`);
      return "saved";
    });
  } catch(error) {
    if(error instanceof Error && ["source-total","duplicate","exceeds"].includes(error.message)) return error.message;
    throw error;
  }
}
