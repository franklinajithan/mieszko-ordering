import { cookies } from "next/headers";
import { guardApi } from "@/lib/auth/access";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { claimTextLines, receivingIssueHeader, receivingIssuePhoto, receivingIssuesEnabled, reasons, recordClaimDispatch, saveReceivingClaimDraft, saveReceivingIssue, type IssueReason } from "@/lib/invoices/receiving-issues";
import {duplicateEvidencePhotos} from "@/lib/invoices/evidence-photo-hash";
import { scanMime } from "@/lib/invoices/scan-extraction";
import { saveReceiptConfirmation } from "@/lib/invoices/receipt-confirmations";
const headers={"Cache-Control":"private, no-store"};
const json=(status:number,body:object)=>Response.json(body,{status,headers});
type Params={params:Promise<{id:string}>};
async function session(id:string) {
  const config=browserAuthConfig();
  if(!config||!receivingIssuesEnabled()||!userId(id)) return null;
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const account=await readSession(token);
  return digest&&account&&!account.must_change_password?{digest,origin:config.origin}:null;
}
export const POST=guardApi(async(request:Request,{params}:Params)=>{
  const {id}=await params, auth=await session(id);
  if(!auth||request.headers.get("origin")!==auth.origin||!(await receivingIssueHeader(auth.digest,id))?.can_write) return json(403,{error:"Access denied."});
  try {
    const f=await readWorkbookForm(request,6*1024*1024+16384,"Upload up to three images under 2 MB each.");
    const value=(key:string)=>{const v=f.get(key);return typeof v==="string"?v.trim():"";};
    if(value("action")==="count"){
      const row=value("row"),basis=value("basis"),actual=value("actual"),lineNet=value("lineNet"),note=value("note");
      if(!/^[0-9]{1,3}$/.test(row)||Number(row)<2||Number(row)>501||
        (basis!=="each"&&basis!=="case"&&basis!=="kg")||!/^\d{1,20}(?:\.\d{1,6})?$/.test(actual)||
        !/^\d{1,20}(?:\.\d{1,2})?$/.test(lineNet)||!note||note.length>1000||note.includes("\0")||value("verified")!=="yes"){
        return json(400,{error:"Verify the receipt quantity, invoice basis, exact net line total and supporting count note."});
      }
      const result=await saveReceiptConfirmation(auth.digest,id,{row:Number(row),basis,actual,lineNet,note});
      if(result==="saved") return json(201,{saved:true,posted:false});
      if(result==="forbidden") return json(403,{error:"That invoice line is not available."});
      return json(409,{error:result==="duplicate"?"This count confirmation is already saved.":"Confirm a whole pack count, or select net kilograms."});
    }
    if(value("action")==="dispatch-evidence"){
      const issue=userId(value("issue")),version=value("version"),sentDate=value("sentDate"),sourceReference=value("sourceReference");
      const date=new Date(sentDate+"T00:00:00Z");
      if(!issue||!/^[1-9]\d{0,8}$/.test(version)||!/^\d{4}-\d{2}-\d{2}$/.test(sentDate)||
        sentDate.startsWith("0000")||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==sentDate||!sourceReference||
        sourceReference.length>160||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(sourceReference)||
        value("verified")!=="yes"||f.getAll("photos").length){
        return json(400,{error:"Enter the sent date and message reference, and confirm the Sent folder check."});
      }
      const result=await recordClaimDispatch(auth.digest,id,{issue,version:Number(version),sentDate,sourceReference});
      if(result==="saved"||result==="unchanged") return json(result==="saved"?201:200,{saved:true,status:"recorded_external_send",mailSent:false});
      if(result==="forbidden") return json(403,{error:"That claim is not available for office approval."});
      return json(409,{error:result==="stale"?"The count or draft changed. Refresh and review before recording evidence.":
        result==="date"?"The sent date must fall between the invoice date and today.":
        "Different send evidence is already recorded for this version. Do not resend; raise the difference for review."});
    }
    if (value("action")==="draft") {
      if (request.headers.get("content-type")?.startsWith("multipart/form-data") !== true || f.getAll("photos").length) {
        return json(400,{error:"Select previously saved evidence, not new files."});
      }
      const issue=userId(value("issue")), supplierCode=value("supplierCode"), barcode=value("barcode");
      const basis=value("basis"), vatRate=value("vatRate");
      if(!issue||!supplierCode||supplierCode.length>100||/\p{Cc}/u.test(supplierCode)||
        (barcode&&!/^\d{8,14}$/.test(barcode))||(basis!=="each"&&basis!=="case")||
        !/^\d{1,3}(?:\.\d{1,2})?$/.test(vatRate)||Number(vatRate)>100||value("verified")!=="yes") {
        return json(400,{error:"Confirm the supplier code, quantity/price basis and invoice VAT rate."});
      }
      const result=await saveReceivingClaimDraft(auth.digest,id,{issue,supplierCode,barcode:barcode||null,basis,vatRate});
      if(result==="saved") return json(201,{saved:true,status:"draft",sent:false});
      if(result==="forbidden") return json(403,{error:"That issue is not available."});
      return json(409,{error:result==="evidence"?"Add the required photo or printed date before preparing a draft.":
        result==="count"?"Confirm the matching office count/basis and reconcile affected quantities first.":
        result==="basis"?"Weighed/fractional items need separate review.":"A draft already exists for that issue."});
    }
    const row=value("row"),reason=value("reason"),quantity=value("quantity"),notes=value("notes"),date=value("printedDate"),lot=value("lot");
    if(!/^(?:[2-9]|[1-9]\d{1,2})$/.test(row)||Number(row)>501||!Object.hasOwn(reasons,reason)||
      !/^\d{1,20}(?:\.\d{1,6})?$/.test(quantity)||!/[1-9]/.test(quantity)||!notes||notes.length>1000||
      notes.includes("\0")||lot.length>100||/\p{Cc}/u.test(lot)||f.get("confirmed")!=="yes") {
      return json(400,{error:"Choose an invoice line and reason, and confirm the affected quantity and evidence note."});
    }
    if((date||lot)&&reason!=="short_dated") return json(400,{error:"Record printed dates and lots only for short-dated goods."});
    if(date) {
      const d=new Date(date+"T00:00:00Z");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith("0000")||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)
        return json(400,{error:"Use the printed date when it is readable."});
    }
    const photos=[];
    const uploads=f.getAll("photos");
    if(uploads.length>3) return json(400,{error:"Use up to three photo attachments."});
    for(const file of uploads) {
      if(!(file instanceof File)||file.size<1||file.size>2*1024*1024) return json(400,{error:"Each photo must be under 2 MB."});
      const bytes=Buffer.from(await file.arrayBuffer());
      const type=scanMime(bytes);
      if(type!=="image/jpeg"&&type!=="image/png") return json(400,{error:"Use PNG or JPEG photo files."});
      const name=file.name.split(/[\\/]/).at(-1)?.replace(/\p{Cc}/gu,"").trim().slice(0,180)||"evidence-photo";
      photos.push({name,bytes});
    }
    if(duplicateEvidencePhotos(photos))return json(400,{error:"The same photo was attached more than once. Remove the duplicate and retry."});
    const result=await saveReceivingIssue(auth.digest,id,{row:Number(row),reason:reason as IssueReason,quantity,notes,printedDate:date||null,lot:lot||null,photos});
    if(result==="saved") return json(201,{saved:true});
    if(result==="forbidden") return json(403,{error:"That invoice line is not available."});
    return json(409,{error:result==="duplicate"?"This exact issue is already saved.":"Combined affected quantities exceed the billed units. Check for overlapping items."});
  } catch(error) {
    return json(error instanceof DeliveryInputError?400:503,{error:error instanceof DeliveryInputError?error.message:"Evidence could not be saved. Check the issue list before retrying."});
  }
});
export const GET=guardApi(async(request:Request,{params}:Params)=>{
  const {id}=await params, auth=await session(id);
  const query=new URL(request.url).searchParams;
  if(query.get("download")==="claim"){
    const invoice=auth&&await receivingIssueHeader(auth.digest,id);
    if(!auth||!invoice?.can_export) return json(404,{error:"Invoice unavailable."});
    const claims=await claimTextLines(auth.digest,id);
    if(!claims.length||claims.length>500) return json(409,{error:"No draft lines without a send record are available to download."});
    if(claims.some(c=>c.count_changed)) return json(409,{error:"A physical count changed since a draft was saved. Review the drafts before use."});
    const line=(value:string)=>value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu," ").trim();
    const plain=[
      "UNSENT DRAFT — check the supplier recipient and attachments before sending.",
      "Subject: Delivery claim | "+line(invoice.store)+" | Invoice "+line(invoice.invoice_ref),
      "",
      "Hello,",
      "",
      "Please review the following items against invoice "+line(invoice.invoice_ref)+" for "+line(invoice.store)+
        " (supplier account "+line(invoice.supplier_ref)+").",
      "",
      ...claims.map(c=>[
        reasons[c.reason]+": supplier product "+line(c.supplier_product_code)+" / Item Code "+line(c.item_code)+(c.barcode?" / barcode "+line(c.barcode):""),
        c.quantity+" "+c.basis+" × £"+c.net_cost+" net; claim £"+c.net+" net + £"+c.vat+" VAT = £"+c.gross+" gross.",
        c.files.length?"Evidence to attach: "+c.files.map(line).join(", "):"",
      ].filter(Boolean).join("\n")),
      "",
      "Please confirm the next steps and any credit note reference.",
      "Thank you.",
    ].join("\n");
    return new Response(plain,{headers:{...headers,"Content-Type":"text/plain; charset=utf-8","X-Content-Type-Options":"nosniff",
      "Content-Disposition":`attachment; filename="MRMS-claim-${id}-UNSENT.txt"`}});
  }
  const photo=userId(new URL(request.url).searchParams.get("photo"));
  const original=auth&&photo?await receivingIssuePhoto(auth.digest,id,photo):null;
  if(!original) return new Response(null,{status:404,headers});
  const name=original.name.replace(/[^A-Za-z0-9_.-]/g,"_")||"evidence";
  return new Response(new Uint8Array(original.original_file),{headers:{...headers,"Content-Type":"application/octet-stream",
    "X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="'+name+'"'}});
});
