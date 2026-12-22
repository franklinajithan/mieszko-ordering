import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {claimCreditsEnabled,recordClaimCredit} from "@/lib/invoices/claim-credit-allocations";

export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!claimCreditsEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let f:FormData;try{f=await readWorkbookForm(request,8192,"Submit one verified claim credit.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=f.get(k);return typeof v==="string"?v.trim():"";};
 const [rawIssue,rawVersion,...extra]=get("claim").split(":");
 const issue=userId(rawIssue),evidence=userId(get("evidence")),gross=get("gross"),note=get("note");
 if(extra.length||!issue||!evidence||!/^\d{1,9}$/.test(rawVersion??"")||Number(rawVersion)<1||
   !/^\d{1,18}(?:\.\d{1,2})?$/.test(gross)||!/[1-9]/.test(gross)||!note||note.length>1000||get("verified")!=="yes")return new Response(null,{status:400});
 const result=await recordClaimCredit(digest,id,{issue,version:Number(rawVersion),evidence,gross,note});
 if(result==="forbidden")return new Response(null,{status:403});
 return NextResponse.redirect(new URL("/invoices/"+id+"/settlement?creditResult="+encodeURIComponent(result),config.origin),303);
});
