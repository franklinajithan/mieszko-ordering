import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {scanEnabled} from "@/lib/invoices/delivery-scans";
import {receivingIssuesEnabled} from "@/lib/invoices/receiving-issues";
import {registerReviewedScan,reviewedScanRegistrationEnabled} from "@/lib/invoices/reviewed-scan-registration";
export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store"};
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string;row:string}>})=>{
 const config=browserAuthConfig(),{id,row}=await params;
 if(!config||!scanEnabled()||!reviewedScanRegistrationEnabled()||!userId(id)||!(/^[1-9]\d{0,4}$/.test(row)))return new Response(null,{status:404,headers});
 if(request.headers.get("origin")!==config.origin)return new Response(null,{status:403,headers});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403,headers});
 let scan:string|null=null;
 const back=(error:string)=>{const u=new URL("/deliveries/"+id+"/invoice-scan/"+row,config.origin);if(scan)u.searchParams.set("scan",scan);u.searchParams.set("error",error);u.hash="reviewed-register";return NextResponse.redirect(u,{status:303,headers});};
 try{
  const f=await readWorkbookForm(request,16384,"Invalid review.");
  if(f.getAll("scan").length!==1||f.getAll("fingerprint").length!==1||f.getAll("verified").length!==1)return back("registrationHeld");
  const raw=f.get("scan"),fp=f.get("fingerprint");
  scan=typeof raw==="string"?userId(raw):null;
  if(!scan||typeof fp!=="string"||! /^[a-f0-9]{64}$/.test(fp)||f.get("verified")!=="yes")return back("registrationHeld");
  const r=await registerReviewedScan(digest,id,Number(row),scan,fp);
  if(r.result==="saved")return NextResponse.redirect(new URL("/invoices/"+r.id+(receivingIssuesEnabled()?"/receiving-issues":""),config.origin),{status:303,headers});
  if(r.result==="forbidden")return new Response(null,{status:403,headers});
  return back(r.result==="duplicate"?"registrationDuplicate":"registrationHeld");
 }catch{return back("registrationHeld");}
});
