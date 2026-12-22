import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {catalogueFollowupsEnabled,saveCatalogueFollowup} from "@/lib/deliveries/catalogue-followups";
import {proposalFields,catalogueClassifications,type CatalogueProposal,type CatalogueAction} from "@/lib/deliveries/catalogue-followup-model";
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string;row:string}>})=>{
 const config=browserAuthConfig(),p=await params,id=userId(p.id);
 if(!config||!id||!/^\d{1,8}$/.test(p.row)||!catalogueFollowupsEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let form:FormData;try{form=await readWorkbookForm(request,16384,"Catalogue review only.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v.trim():"";};
 const action=get("action"),expected=get("expected");
 if(!/^\d{1,9}$/.test(expected)||!["draft","approve","ho_confirmed","download_failed","downloaded","verify_rescan","reopen"].includes(action))return new Response(null,{status:400});
 let proposal:CatalogueProposal|undefined;
 if(action==="draft"){
  const classification=catalogueClassifications.find(c=>c===get("classification"));if(!classification)return new Response(null,{status:400});
  proposal={classification,...Object.fromEntries(proposalFields.map(k=>[k,get(k)||null]))} as CatalogueProposal;
 }
 const result=await saveCatalogueFollowup(digest,id,Number(p.row),{expected:Number(expected),action:action as CatalogueAction,proposal,assignedCode:get("assignedCode"),reference:get("reference"),note:get("note")});
 if(result==="forbidden")return new Response(null,{status:403});
 if(result!=="saved")return new Response("Catalogue review rejected: "+result+". Reopen the page and verify the source, approval fields and latest rescan.",{status:409});
 return NextResponse.redirect(new URL("/deliveries/"+id+"/catalogue/"+p.row,config.origin),303);
});
