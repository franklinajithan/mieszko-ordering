import Decimal from "decimal.js";
import type {ExtractedInvoice} from "./scan-extraction";
import {matchDraftToReceipt,type ReceiptEvidenceLine} from "./draft-receipt-match";
const D=Decimal.clone({precision:70,rounding:Decimal.ROUND_HALF_UP});
const dec=/^\d{1,20}(?:\.\d{1,6})?$/;
const validId=(s:string|null|undefined):s is string=>!!s&&s.length<=100&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(s)&&s===s.trim();
function countBasis(x:string|null){const v=x?.toLowerCase().trim();return v&&["each","ea","piece","pieces","pcs","szt","unit","units"].includes(v)?"each":v&&["case","cases","carton","cartons"].includes(v)?"case":null;}
function sameCasePack(a:string|null|undefined,b:string|null|undefined){return !!a&&!!b&&dec.test(a)&&dec.test(b)&&new D(a).isInteger()&&new D(a).gt(0)&&new D(a).eq(b);}
function validDate(v:string|null):v is string {if(!v||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith("0000"))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
export type ReviewedRegistrationLine={source_row:number;item_code:string;invoiced_units:string;net_unit_cost:string;basis:"each"|"case";origin:"current receipt"|"verified closed history";description:string|null;net:string};
export function reviewedScanRegistration(draft:ExtractedInvoice,supplier:string,receipt:ReceiptEvidenceLine[],history:ReceiptEvidenceLine[]){
 const errors:string[]=[],rows:ReviewedRegistrationLine[]=[];
 if(!validId(supplier)||!validId(draft.invoiceNumber)||!validDate(draft.invoiceDate)||draft.currency!=="GBP"||(draft.supplierId&&draft.supplierId!==supplier))errors.push("Verify the printed supplier, invoice reference, invoice date and GBP currency.");
 if([draft.discountTotal,draft.deliveryCharge].some(v=>v!==null&&v!==undefined&&(!dec.test(v)||!new D(v).isZero())))errors.push("Separate invoice discounts or delivery charges need manual review.");
 if(!draft.lines.length||draft.lines.length>500)errors.push("An entire invoice of 1–500 lines is required.");
 const matched=matchDraftToReceipt(draft.lines,receipt);
 const historical=matchDraftToReceipt(draft.lines,history);
 const seen=new Set<string>();let total=new D(0);
 for(const m of matched.rows){
   const h=historical.rows[m.invoiceRow-1];const fromHistory=m.state==="not_found"&&h?.state==="match";
   const r=m.state==="match"?m.receipt:fromHistory?h.receipt:null;
   const line=m.line,basis=countBasis(line.unit),q=line.quantity,c=line.netUnitCost,n=line.netLineTotal;
   if(!r||!validId(r.item_code)||seen.has(r.item_code)){errors.push("Line "+m.invoiceRow+": no unique verified ItemCode; resolve identity before registering.");continue;}
   if(!basis||countBasis(r.unit)!==basis||(basis==="case"&&!sameCasePack(line.packSize,r.case_size))||!q||!c||!n||![q,c,n].every(v=>dec.test(v))||!new D(q).isInteger()||new D(q).lte(0)||!new D(n).eq(new D(q).mul(c).toDecimalPlaces(2))){errors.push("Line "+m.invoiceRow+": whole-piece/case quantity, identical unit basis and case pack size, and printed net line arithmetic are required.");continue;}
   seen.add(r.item_code);total=total.plus(n);
   rows.push({source_row:m.invoiceRow+1,item_code:r.item_code,invoiced_units:q,net_unit_cost:c,basis,origin:fromHistory?"verified closed history":"current receipt",description:line.description,net:n});
 }
 if(!draft.netTotal||!dec.test(draft.netTotal)||!total.eq(draft.netTotal)||rows.length!==draft.lines.length)errors.push("Whole invoice net does not reconcile to the reviewed lines (separate charges, discounts, missing lines or rounding need manual review).");
 return {errors,rows,header:{supplier,reference:draft.invoiceNumber??"",date:draft.invoiceDate??""},net:total.toFixed(2)};
}
