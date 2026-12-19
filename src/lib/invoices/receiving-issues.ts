import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { invoicesEnabled } from "./register";

export const receivingIssuesEnabled = () => invoicesEnabled() && process.env.MRMS_RECEIVING_ISSUES_ENABLED === "1";
export const reasons = {missing:"Missing / short delivered",damaged:"Damaged on arrival",short_dated:"Short-dated"} as const;
export type IssueReason = keyof typeof reasons;
function scoped(digest: string, invoice: string) {
  return sql`SELECT i.id, i.supplier_ref, i.invoice_ref, s.name AS store,
    mrms_identity.store_session_allows(${digest},'invoice','create',i.store_id) AS can_write,
    mrms_identity.store_session_allows(${digest},'invoice','export',i.store_id) AS can_export
    FROM mrms_invoice.invoices i JOIN public.stores s ON s.id=i.store_id
    WHERE i.id=${invoice} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)`;
}
export async function receivingIssueHeader(digest:string,invoice:string) {
  const [r]=await getDb().execute<{id:string;supplier_ref:string;invoice_ref:string;store:string;can_write:boolean;can_export:boolean}>(scoped(digest,invoice));
  return r;
}
export function receivingIssueLines(digest:string,invoice:string) {
  return getDb().execute<{source_row:number;item_code:string;invoiced_units:string}>(sql`
    WITH allowed AS (${scoped(digest,invoice)}) SELECT l.source_row,l.item_code,l.invoiced_units::text
    FROM allowed a JOIN mrms_invoice.lines l ON l.invoice_id=a.id ORDER BY l.source_row`);
}
type Issue = {id:string;line_row:number;item_code:string;reason:IssueReason;affected_qty:string;notes:string;printed_date:string|null;lot:string|null;photos:{id:string;name:string}[]};
export function receivingIssues(digest:string,invoice:string,offset:number) {
  return getDb().execute<Issue>(sql`
    WITH allowed AS (${scoped(digest,invoice)}), recent AS (
      SELECT r.*, l.item_code FROM allowed a JOIN mrms_invoice.receiving_issues r ON r.invoice_id=a.id
      JOIN mrms_invoice.lines l ON l.invoice_id=r.invoice_id AND l.source_row=r.line_row
      ORDER BY r.id DESC LIMIT 51 OFFSET ${offset}
    )
    SELECT r.id,r.line_row,r.item_code,r.reason,trim_scale(r.affected_qty)::text AS affected_qty,r.notes,r.printed_date::text,r.lot,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id::text,'name',p.name) ORDER BY p.id)
        FROM mrms_invoice.receiving_issue_photos p WHERE p.issue_id=r.id),'[]'::jsonb) AS photos
    FROM recent r ORDER BY r.id DESC`);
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
    const [check]=await tx.execute<{over:boolean;duplicate:boolean}>(sql`
      SELECT l.invoiced_units < COALESCE(sum(r.affected_qty),0) + ${input.quantity}::numeric AS over,
        COALESCE(bool_or(r.request_sha=${hash}),false) AS duplicate
      FROM mrms_invoice.lines l LEFT JOIN mrms_invoice.receiving_issues r
        ON r.invoice_id=l.invoice_id AND r.line_row=l.source_row
      WHERE l.invoice_id=${invoice} AND l.source_row=${input.row} GROUP BY l.invoiced_units`);
    if (check.duplicate) return "duplicate";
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
