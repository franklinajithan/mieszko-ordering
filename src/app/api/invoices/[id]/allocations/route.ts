import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {allocationsEnabled,saveAllocation,type Edge} from "@/lib/invoices/allocation-register";
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!allocationsEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let form:FormData;try{form=await readWorkbookForm(request,65536,"Allocation revision only.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v.trim():"";};
 const version=get("version"),review=get("review"),mode=get("mode"),note=get("note");
 if(!/^\d{1,9}$/.test(version)||!/^\d{1,9}$/.test(review)||!["draft","approved"].includes(mode)||!note||note.length>1000||get("basis")!=="yes")return new Response(null,{status:400});
 const edges:Edge[]=[];
 if(mode==="draft"){
  const rows=get("edges").split(/\r?\n/).filter(x=>x.trim());
  if(rows.length>200)return new Response(null,{status:400});
  for(const line of rows){
   const [invoiceRow,importId,receiptRow,quantity,...extra]=line.trim().split(/\s+/);
   if(extra.length||!/^\d{1,3}$/.test(invoiceRow)||!userId(importId)||!/^\d{1,9}$/.test(receiptRow)||!/^\d{1,20}(?:\.\d{1,6})?$/.test(quantity))return new Response(null,{status:400});
   edges.push({invoiceRow:Number(invoiceRow),importId,receiptRow:Number(receiptRow),quantity});
  }
 }
 const result=await saveAllocation(digest,id,{version:Number(version),review:Number(review),mode:mode as "draft"|"approved",note,edges});
 if(result==="forbidden")return new Response(null,{status:403});
 if(result!=="saved")return new Response("Allocation rejected. Check current revision, booking status, product identity, quantity basis and available receipt balance.",{status:409});
 return NextResponse.redirect(new URL("/invoices/"+id+"/allocations",config.origin),303);
});
