import { cookies } from "next/headers";
import { guardApi } from "@/lib/auth/access";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { receivingIssueHeader, receivingIssuePhoto, receivingIssuesEnabled, reasons, saveReceivingIssue, type IssueReason } from "@/lib/invoices/receiving-issues";
import { scanMime } from "@/lib/invoices/scan-extraction";
const headers={"Cache-Control":"private, no-store"};
const json=(status:number,body:object)=>Response.json(body,{status,headers});
type Params={params:Promise<{id:string}>};
async function session(id:string) {
  const config=browserAuthConfig();
  if(!config||!receivingIssuesEnabled()||!userId(id)) return null;
  const token=(await cookies()).get(config.cookie)?.value;
  const digest=token&&digestSessionToken(token);
  const account=await readSession(token);
  return digest&&account&&!account.must_change_password?{digest,origin:config.origin}:null;
}
export const POST=guardApi(async(request:Request,{params}:Params)=>{
  const {id}=await params, auth=await session(id);
  if(!auth||request.headers.get("origin")!==auth.origin||!(await receivingIssueHeader(auth.digest,id))?.can_write) return json(403,{error:"Access denied."});
  try {
    const f=await readWorkbookForm(request,6*1024*1024+16384,"Upload up to three images under 2 MB each.");
    const value=(key:string)=>{const v=f.get(key);return typeof v==="string"?v.trim():"";};
    const row=value("row"),reason=value("reason"),quantity=value("quantity"),notes=value("notes"),date=value("printedDate"),lot=value("lot");
    if(!/^(?:[2-9]|[1-9]\d{1,2})$/.test(row)||Number(row)>501||!Object.hasOwn(reasons,reason)||
      !/^\d{1,20}(?:\.\d{1,6})?$/.test(quantity)||!/[1-9]/.test(quantity)||!notes||notes.length>1000||
      notes.includes("\0")||lot.length>100||/\p{Cc}/u.test(lot)||f.get("confirmed")!=="yes") {
      return json(400,{error:"Choose an invoice line and reason, and confirm the affected quantity and evidence note."});
    }
    if((date||lot)&&reason!=="short_dated") return json(400,{error:"Record printed dates and lots only for short-dated goods."});
    if(date) {
      const d=new Date(date+"T00:00:00Z");
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.startsWith("0000")||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)
        return json(400,{error:"Use the printed date when it is readable."});
    }
    const photos=[];
    const uploads=f.getAll("photos");
    if(uploads.length>3) return json(400,{error:"Use up to three photo attachments."});
    for(const file of uploads) {
      if(!(file instanceof File)||file.size<1||file.size>2*1024*1024) return json(400,{error:"Each photo must be under 2 MB."});
      const bytes=Buffer.from(await file.arrayBuffer());
      const type=scanMime(bytes);
      if(type!=="image/jpeg"&&type!=="image/png") return json(400,{error:"Use PNG or JPEG photo files."});
      const name=file.name.split(/[\\/]/).at(-1)?.replace(/\p{Cc}/gu,"").trim().slice(0,180)||"evidence-photo";
      photos.push({name,bytes});
    }
    const result=await saveReceivingIssue(auth.digest,id,{row:Number(row),reason:reason as IssueReason,quantity,notes,printedDate:date||null,lot:lot||null,photos});
    if(result==="saved") return json(201,{saved:true});
    if(result==="forbidden") return json(403,{error:"That invoice line is not available."});
    return json(409,{error:result==="duplicate"?"This exact issue is already saved.":"Combined affected quantities exceed the billed units. Check for overlapping items."});
  } catch(error) {
    return json(error instanceof DeliveryInputError?400:503,{error:error instanceof DeliveryInputError?error.message:"Evidence could not be saved. Check the issue list before retrying."});
  }
});
export const GET=guardApi(async(request:Request,{params}:Params)=>{
  const {id}=await params, auth=await session(id);
  const photo=userId(new URL(request.url).searchParams.get("photo"));
  const original=auth&&photo?await receivingIssuePhoto(auth.digest,id,photo):null;
  if(!original) return new Response(null,{status:404,headers});
  const name=original.name.replace(/[^A-Za-z0-9_.-]/g,"_")||"evidence";
  return new Response(new Uint8Array(original.original_file),{headers:{...headers,"Content-Type":"application/octet-stream",
    "X-Content-Type-Options":"nosniff","Content-Disposition":'attachment; filename="'+name+'"'}});
});
