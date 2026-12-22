import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {prepareBooking} from "@/lib/invoices/booking-preflight";
import {bookingEvidenceEnabled,recordBookingEvidence} from "@/lib/invoices/booking-evidence";
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!bookingEvidenceEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let form:FormData;try{form=await readWorkbookForm(request,8192,"Booking evidence only.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v.trim():"";};
 if(get("action")==="prepare"){
  const review=get("review"),expected=get("preflight"),net=get("net"),vat=get("vat"),gross=get("gross"),adjustment=get("adjustment"),note=get("note"),claimPolicy=get("claimPolicy");
  if(!/^\d{1,9}$/.test(review)||!/^\d{1,9}$/.test(expected)||!(claimPolicy==="none"||claimPolicy==="approved_pending")||
   !["document","tax","destination","claims"].every(k=>get(k)==="yes"))return new Response(null,{status:400});
  const result=await prepareBooking(digest,id,{review:Number(review),expected:Number(expected),net,vat,gross,adjustment,note,claimPolicy});
  if(result==="forbidden")return new Response(null,{status:403});
  if(result!=="saved")return new Response("Booking preflight rejected. Check current source, figures, claim policy and approval history.",{status:409});
  return NextResponse.redirect(new URL("/invoices/"+id+"#booking-evidence",config.origin),303);
 }
 const preflight=get("preflight");
 const review=get("review"),version=get("version"),outcome=get("outcome"),ref=get("ref"),gross=get("gross"),note=get("note");
 if(!/^\d{1,9}$/.test(preflight)||!/^\d{1,9}$/.test(review)||!/^\d{1,9}$/.test(version)||!["unknown","confirmed","not_found"].includes(outcome)||
 (outcome==="confirmed"&&!ref)||ref.length>150||/\p{Cc}/u.test(ref)||!/^\d{1,18}(?:\.\d{1,2})?$/.test(gross)||!note||note.length>1000||
 !["document","tax","destination","claims"].every(k=>get(k)==="yes"))return new Response(null,{status:400});
 const result=await recordBookingEvidence(digest,id,{review:Number(review),version:Number(version),preflight:Number(preflight),outcome:outcome as "unknown"|"confirmed"|"not_found",ref:ref||null,gross,note});
 if(result==="forbidden")return new Response(null,{status:403});
 if(result!=="saved")return new Response("Stale or conflicting booking evidence. Check the current history before retrying.",{status:409});
 return NextResponse.redirect(new URL("/invoices/"+id+"#booking-evidence",config.origin),303);
});
