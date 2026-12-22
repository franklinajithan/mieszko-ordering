import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {claimFollowupsEnabled,recordClaimFollowup} from "@/lib/invoices/claim-followups";
import {followupStatus,followupDate} from "@/lib/invoices/claim-followup-model";
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!claimFollowupsEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let f:FormData;try{f=await readWorkbookForm(request,8192,"Submit one verified follow-up.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=f.get(k);return typeof v==="string"?v.trim():"";};
 const [rawIssue,version,revision,...extra]=get("claim").split(":"),issue=userId(rawIssue);
 const status=followupStatus(get("status")),due=get("due"),note=get("note");
 if(extra.length||!issue||!/^\d{1,9}$/.test(version??"")||Number(version)<1||!/^\d{1,9}$/.test(revision??"")||
   !status||(due&&!followupDate(due))||!note||note.length>1000||note.includes("\0")||get("verified")!=="yes")return new Response(null,{status:400});
 const result=await recordClaimFollowup(digest,id,{issue,version:Number(version),expected:Number(revision),status,due:due||null,note});
 if(result==="forbidden")return new Response(null,{status:403});
 return NextResponse.redirect(new URL("/invoices/"+id+"/claim-followups?result="+encodeURIComponent(result),config.origin),303);
});
