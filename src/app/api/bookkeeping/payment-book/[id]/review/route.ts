import {cookies} from "next/headers";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {paymentBookImportsEnabled} from "@/lib/invoices/payment-book-import";
import {savePaymentBookReview} from "@/lib/invoices/payment-book-review";

const json=(status:number,body:object)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const money=/^\d{1,18}(?:\.\d{1,2})?$/;

export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
  const config=browserAuthConfig(), id=userId((await params).id);
  if(!config||!id||!paymentBookImportsEnabled()) return json(404,{error:"Working copy unavailable."});
  if(request.headers.get("origin")!==config.origin) return json(403,{error:"Access denied."});
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const session=await readSession(token);
  if(!digest||!session||session.must_change_password) return json(403,{error:"Access denied."});

  let form:FormData;
  try{form=await readWorkbookForm(request,8192,"Submit one working-copy review.");}
  catch{return json(400,{error:"Submit one working-copy review."});}
  const read=(key:string)=>{const v=form.get(key);return typeof v==="string"?v.trim():"";};
  const row=read("row"), version=read("version"), booking=read("booking"), claim=read("claim"), note=read("note");
  const fields=form.getAll("invoiceRef");
  const refs=fields.flatMap(x=>typeof x==="string"&&x.trim()?[x.trim()]:[]);
  if(!/^\d{1,3}$/.test(row)||Number(row)<2||Number(row)>600||!/^\d{1,9}$/.test(version)||
    fields.length>4||fields.some(v=>typeof v!=="string")||refs.some(v=>v.length>100||/\p{Cc}/u.test(v))||
    new Set(refs).size!==refs.length||[booking,claim].some(m=>m!==""&&!money.test(m))||
    !note||note.length>1000||note.includes("\0")||read("confirm")!=="yes"){
    return json(400,{error:"Check the separate invoice references, GBP amounts and review note."});
  }
  const outcome=await savePaymentBookReview(digest,id,{row:Number(row),version:Number(version),refs,
    booking:booking||null,claim:claim||null,note});
  if(outcome==="forbidden") return json(404,{error:"Working-copy row unavailable."});
  if(outcome==="stale") return json(409,{error:"Another review was saved. Reload and compare it before retrying."});
  return json(outcome==="saved"?201:200,{saved:true,changed:outcome==="saved",sourceChanged:false});
});
