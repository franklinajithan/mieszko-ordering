import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {guardApi} from "@/lib/auth/access";
import {userId} from "@/lib/auth/admin-form";
import {browserAuthConfig} from "@/lib/auth/browser-config";
import {digestSessionToken} from "@/lib/auth/credentials";
import {readSession} from "@/lib/auth/session";
import {readWorkbookForm} from "@/lib/http/workbook-form";
import {parseAdjustments,saveTaxReview,taxReviewEnabled} from "@/lib/invoices/invoice-tax-review";
export const POST=guardApi(async(request:Request,{params}:{params:Promise<{id:string}>})=>{
 const config=browserAuthConfig(),id=userId((await params).id);
 if(!config||!id||!taxReviewEnabled()||request.headers.get("origin")!==config.origin)return new Response(null,{status:403});
 const token=(await cookies()).get(config.cookie)?.value,digest=token&&digestSessionToken(token),account=await readSession(token);
 if(!digest||!account||account.must_change_password)return new Response(null,{status:403});
 let form:FormData;try{form=await readWorkbookForm(request,131072,"Invoice tax review only.");}catch{return new Response(null,{status:400});}
 const get=(k:string)=>{const v=form.get(k);return typeof v==="string"?v.trim():"";};
 const expected=get("expected"),review=get("review"),rounding=get("rounding"),adjustments=parseAdjustments(get("adjustments"));
 if(!/^\d{1,9}$/.test(expected)||!/^\d{1,9}$/.test(review)||!adjustments||!(rounding==="line"||rounding==="rate")||get("basis")!=="yes")return new Response(null,{status:400});
 const rates:Record<string,string>=Object.create(null);
 for(const [key,value] of form.entries())if(/^vat_[1-9][0-9]{0,5}$/.test(key)){
  if(typeof value!=="string"||value.length>20||Object.hasOwn(rates,key.slice(4)))return new Response(null,{status:400});
  rates[key.slice(4)]=value.trim();
 }
 const result=await saveTaxReview(digest,id,{expected:Number(expected),review:Number(review),rates,adjustments,printed:{net:get("net"),vat:get("vat"),gross:get("gross")},rounding,basis:true,note:get("note")});
 if(result==="forbidden")return new Response(null,{status:403});if(result!=="saved")return new Response("Tax review rejected. Reopen and check the exact current invoice, VAT basis and printed totals.",{status:409});
 return NextResponse.redirect(new URL("/invoices/"+id+"/tax-review",config.origin),303);
});
