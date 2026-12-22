import "server-only";
import {createHash} from "node:crypto";
import {sql} from "drizzle-orm";
import Decimal from "decimal.js";
import {getDb,type Database} from "@/db/client";
import {reconcileFinancials,type FinancialInput,type HeaderAdjustment} from "./financial-reconciliation";
const D=Decimal.clone({precision:60,rounding:Decimal.ROUND_HALF_UP});
type Executor=Pick<Database,"execute">;
type Line={row:number;item:string;qty:string;cost:string;net:string};
type Source={store_id:number;supplier:string;reference:string;review_version:number;can_approve:boolean;actor:string;lines:Line[]};
type TaxReview={version:number;review_version:number;source_sha:string;input:FinancialInput;result:ReturnType<typeof reconcileFinancials>;state:string;note:string;actor:string;at:string};
export const taxReviewEnabled=()=>process.env.MRMS_INVOICES_ENABLED==="1"&&process.env.MRMS_INVOICE_TAX_REVIEW_ENABLED==="1";
export const taxReviewRequired=()=>process.env.MRMS_BOOKING_REQUIRE_TAX_REVIEW==="1";
function digestSource(s:Source){return createHash("sha256").update(JSON.stringify({review:s.review_version,lines:s.lines})).digest("hex");}
async function taxSource(db:Executor,digest:string,id:string):Promise<Source|undefined>{
 const [s]=await db.execute<Source>(sql`
 SELECT i.store_id,i.supplier_ref AS supplier,i.invoice_ref AS reference,i.review_version,
 mrms_identity.store_session_allows(${digest},'invoice','approve',i.store_id) AS can_approve,session.user_id::text AS actor,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('row',l.source_row,'item',l.item_code,'qty',l.invoiced_units::text,'cost',l.net_unit_cost::text,'net',(l.invoiced_units*l.net_unit_cost)::text) ORDER BY l.source_row)
 FROM mrms_invoice.lines l WHERE l.invoice_id=i.id),'[]'::jsonb) AS lines
 FROM mrms_invoice.invoices i JOIN mrms_identity.sessions session ON session.token_digest=${digest}
 WHERE i.id=${id} AND mrms_identity.store_session_allows(${digest},'invoice','view',i.store_id)
 AND mrms_identity.store_session_allows(${digest},'delivery','view',i.store_id)`);
 return s;
}
async function history(db:Executor,id:string):Promise<TaxReview[]>{
 return Array.from(await db.execute<TaxReview>(sql`SELECT t.version,t.review_version,t.source_sha,t.input,t.result,t.state,t.note,u.display_name AS actor,t.recorded_at::text AS at
 FROM mrms_invoice.tax_reviews t JOIN mrms_identity.users u ON u.id=t.actor WHERE t.invoice_id=${id} ORDER BY version DESC LIMIT 101`));
}
export async function taxReviewView(digest:string,id:string){
 const db=getDb(),source=await taxSource(db,digest,id);if(!source)return undefined;
 const revisions=await history(db,id),current=revisions[0];
 return {source,revisions,current,fresh:!!current&&current.source_sha===digestSource(source)};
}
export function parseAdjustments(text:string):HeaderAdjustment[]|null{
 if(text.length>4000)return null;
 const rows=text.trim()?text.trim().split(/\r?\n/):[];
 if(rows.length>50)return null;
 const out:HeaderAdjustment[]=[];
 for(const row of rows){
  const [kind,rate,amount,...rest]=row.trim().split(/\s+/);
  if(rest.length||!(kind==="charge"||kind==="discount")||!/^\d{1,3}(?:\.\d{1,6})?$/.test(rate??"")||!/^\d{1,18}(?:\.\d{1,2})?$/.test(amount??"")||new D(rate).gt(100))return null;
  out.push({kind,amount,rate});
 }
 return out;
}
export async function saveTaxReview(digest:string,id:string,input:{expected:number;review:number;rates:Record<string,string>;adjustments:HeaderAdjustment[];printed:FinancialInput["printed"];rounding:"line"|"rate";basis:boolean;note:string}){
 if(!Number.isSafeInteger(input.expected)||input.expected<0||!input.note.trim()||input.note.length>1000||!input.basis||input.adjustments.length>50||
 !(input.rounding==="line"||input.rounding==="rate")||!Object.values(input.printed).every(v=>typeof v==="string"&&/^\d{1,18}(?:\.\d{1,2})?$/.test(v)))return "invalid";
 return getDb().transaction(async tx=>{
  const first=await taxSource(tx,digest,id);if(!first?.can_approve)return "forbidden";
  await tx.execute(sql`SELECT id FROM public.stores WHERE id=${first.store_id} FOR UPDATE`);
  await tx.execute(sql`SELECT id FROM mrms_invoice.invoices WHERE id=${id} FOR UPDATE`);
  await tx.execute(sql`SELECT source_row FROM mrms_invoice.lines WHERE invoice_id=${id} ORDER BY source_row FOR UPDATE`);
  const s=await taxSource(tx,digest,id),prior=(await history(tx,id))[0];
  if(!s?.can_approve)return "forbidden";
  if(s.review_version!==input.review||(prior?.version??0)!==input.expected)return "conflict";
  if(!s.lines.length||s.lines.length>500||Object.keys(input.rates).length!==s.lines.length||
     s.lines.some(l=>!Object.hasOwn(input.rates,String(l.row))))return "invalid";
  // Invoice net costs are immutable, and must already reflect line discounts. Never overwrite them.
  const financial:FinancialInput={lines:s.lines.map(l=>({id:String(l.row),net:l.net,rate:input.rates[String(l.row)]??null})),
   adjustments:input.adjustments,printed:input.printed,basisConfirmed:true,rounding:input.rounding};
  const result=reconcileFinancials(financial);
  await tx.execute(sql`INSERT INTO mrms_invoice.tax_reviews(invoice_id,version,review_version,source_sha,input,result,state,note,actor)
   VALUES(${id},${input.expected+1},${s.review_version},${digestSource(s)},${JSON.stringify(financial)}::jsonb,${JSON.stringify(result)}::jsonb,${result.state},${input.note},${s.actor})`);
  return "saved";
 });
}
// Version and all amounts must agree with the current immutable source. Recompute from stored input, do not trust a browser or result JSON.
export async function matchedTaxReview(db:Executor,digest:string,id:string,amounts?:{net:string;vat:string;gross:string;adjustment:string},version?:number|null):Promise<number|null>{
 const s=await taxSource(db,digest,id);if(!s)return null;
 const p=(await history(db,id))[0];if(!p||p.state!=="agrees"||p.source_sha!==digestSource(s)||(version!==undefined&&p.version!==version))return null;
 const r=reconcileFinancials(p.input);
 if(r.state!=="agrees"||!r.totals)return null;
 const adjustment=p.input.adjustments.reduce((sum,a)=>sum.plus(new D(a.amount??"0").times(a.kind==="discount"?-1:1)),new D(0));
 if(amounts&&(!new D(r.totals.net).eq(amounts.net)||!new D(r.totals.vat).eq(amounts.vat)||!new D(r.totals.gross).eq(amounts.gross)||!adjustment.eq(amounts.adjustment)))return null;
 return p.version;
}
