import {cookies} from "next/headers";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {invoicesEnabled} from "@/lib/invoices/register";
import {allocateSettlement} from "@/lib/invoices/settlement";

const json=(status:number,body:object)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
  const config=browserAuthConfig(), id=userId((await params).id);
  if(!config||!id||!invoicesEnabled()||request.headers.get("origin")!==config.origin) return json(403,{error:"Access denied."});
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const account=await readSession(token);
  if(!digest||!account||account.must_change_password) return json(403,{error:"Access denied."});
  let f:FormData;
  try{f=await readWorkbookForm(request,8192,"Submit one settlement record.");}
  catch{return json(400,{error:"Submit one verified settlement record."});}
  const get=(k:string)=>{const v=f.get(k);return typeof v==="string"?v.trim():"";};
  const evidenceType=get("evidenceType"),ref=get("ref"),sourceAmount=get("sourceAmount"),invoiceAmount=get("invoiceAmount"),allocate=get("allocate");
  if((evidenceType!=="bank_payment"&&evidenceType!=="credit_note")||!ref||ref.length>150||/\p{Cc}/u.test(ref)||
    ![sourceAmount,invoiceAmount,allocate].every(v=>/^\d{1,18}(?:\.\d{1,2})?$/.test(v)&&/[1-9]/.test(v))||get("verified")!=="yes"){
    return json(400,{error:"Enter checked GBP gross amounts and a unique source reference."});
  }
  const result=await allocateSettlement(digest,id,{evidenceType,ref,sourceAmount,invoiceAmount,allocate});
  if(result==="saved") return json(201,{saved:true,moneyMoved:false});
  if(result==="forbidden") return json(403,{error:"Access denied."});
  return json(409,{error:result==="duplicate"?"This evidence is already allocated to this invoice.":result==="source-total"?
    "This source could not be matched to this store, supplier and amount. Check the original evidence.":result==="invoice-total"?
    "This invoice already has a different confirmed total.":"The allocation would exceed the invoice or evidence balance."});
});
