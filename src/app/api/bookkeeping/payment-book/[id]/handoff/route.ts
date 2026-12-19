import {cookies} from "next/headers";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {paymentBookImportsEnabled} from "@/lib/invoices/payment-book-import";
import {preparePaymentBookHandoff} from "@/lib/invoices/payment-book-handoff";

const json=(status:number,body:object)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
  const config=browserAuthConfig(), id=userId((await params).id);
  if(!config||!id||!paymentBookImportsEnabled()) return json(404,{error:"Internal handoff unavailable."});
  if(request.headers.get("origin")!==config.origin) return json(403,{error:"Access denied."});
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const account=await readSession(token);
  if(!digest||!account||account.must_change_password) return json(403,{error:"Access denied."});
  let form:FormData;
  try{form=await readWorkbookForm(request,8192,"Confirm one internal handoff.");}
  catch{return json(400,{error:"Confirm one internal handoff."});}
  const read=(key:string)=>{const v=form.get(key);return typeof v==="string"?v.trim():"";};
  const row=read("row"), version=read("version"), deliveryRef=read("deliveryRef"), deliveryImportId=userId(read("deliveryImportId"));
  if(!/^[1-9]\d{0,2}$/.test(row)||Number(row)<2||Number(row)>600||!/^[1-9]\d{0,8}$/.test(version)||
    !deliveryImportId||!deliveryRef||deliveryRef.length>512||/\p{Cc}/u.test(deliveryRef)||read("confirm")!=="yes"){
    return json(400,{error:"Check the displayed draft version and exact delivery, then confirm the internal handoff."});
  }
  const result=await preparePaymentBookHandoff(digest,id,{row:Number(row),version:Number(version),deliveryImportId,deliveryRef});
  if(result==="forbidden") return json(404,{error:"Working-copy row unavailable."});
  if(result==="unresolved") return json(409,{error:"The invoice references and delivery must match without ambiguity. Review the source."});
  if(result==="stale") return json(409,{error:"The review or delivery changed. Reload and verify before continuing."});
  return json(result==="saved"?201:200,{saved:true,changed:result==="saved",mieszkoWritten:false,paymentBookWritten:false});
});
