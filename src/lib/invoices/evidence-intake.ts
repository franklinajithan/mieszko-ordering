export const MAX_EVIDENCE_PHOTOS=3;
export const MAX_EVIDENCE_BYTES=2*1024*1024;
export type EvidenceFile={name:string;size:number;type:string;lastModified:number};
export function validateEvidenceBatch<T extends EvidenceFile>(current:T[],incoming:T[]){
 if(!incoming.length)return {files:current,error:"Clipboard contains no PNG or JPEG photo. Paste text into the evidence note."};
 if(incoming.some(f=>!["image/png","image/jpeg"].includes(f.type)||f.size<1||f.size>MAX_EVIDENCE_BYTES))return {files:current,error:"Each photo must be a PNG or JPEG between 1 byte and 2 MB."};
 // Metadata similarity is advisory only, not a content identity. Retain distinct screenshots.
 if(current.length+incoming.length>MAX_EVIDENCE_PHOTOS)return {files:current,error:"Use up to three photos per issue. Remove one before adding another."};
 return {files:[...current,...incoming],error:""};
}
type ShopLine={item_code:string;invoiced_units:string};
export function shopQuery(input:{store:string;invoice:string;supplier:string;line:ShopLine;reason:string;quantity:string}){
 const {line,store,invoice,supplier,reason,quantity}=input;
 const clean=(s:string)=>s.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu," ").trim();
 const request=reason==="damaged"?"Please confirm the damaged quantity and provide a clear photo of the product and damage.":
 reason==="short_dated"?"Please confirm the affected quantity, printed date, date type (use by or best before), and lot/batch if readable. Please attach a clear label photo.":
 "Please check the physical stock, including any unscanned goods. Confirm the actual received quantity and the barcode on the pack.";
 const qty=/^\d{1,20}(?:\.\d{1,6})?$/.test(quantity)&&/[1-9]/.test(quantity)?quantity:"";
 return ["Hi "+clean(store)+" team,","Please verify the following delivery item:","Invoice: "+clean(invoice),"Supplier: "+clean(supplier),
 "ItemCode: "+clean(line.item_code),"Billed quantity: "+clean(line.invoiced_units),...(qty?["Reported affected quantity: "+qty+" (please confirm)"]:[]),
 request,"Please confirm the unit (pieces, cases or kg) so the office can review the discrepancy. Thank you."].join("\n");
}
