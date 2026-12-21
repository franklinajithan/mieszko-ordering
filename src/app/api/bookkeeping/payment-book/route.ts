import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { guardApi } from "@/lib/auth/access";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError, maxWorkbookSize } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { paymentBookImportsEnabled, paymentBookStores, savePaymentBook } from "@/lib/invoices/payment-book-import";
import { configuredSheetProfiles } from "@/lib/invoices/payment-book-sheets-config";
import { sheetSnapshot } from "@/lib/invoices/payment-book-sheets";
import { paymentBookMapping, readPaymentBook } from "@/lib/invoices/payment-book-workbook";

async function post(request: Request) {
  const config = browserAuthConfig();
  if (!config || !paymentBookImportsEnabled()) return new Response(null,{status:404});
  if (request.headers.get("origin") !== config.origin) return new Response(null,{status:403});
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const account = await readSession(token);
  if (!digest || !account || account.must_change_password) return new Response(null,{status:403});
  const back = (key: string, value: string) => NextResponse.redirect(new URL("/bookkeeping/payment-book?" + new URLSearchParams({[key]:value}), config.origin), {status:303});
  try {
    const form = await readWorkbookForm(request,maxWorkbookSize+16384,"Use a workbook under 4 MB.");
    const store = form.get("store"), raw = form.get("mapping"), file = form.get("workbook");
    if (typeof store !== "string" || !/^\d{1,10}$/.test(store)) return back("error","Choose an assigned store.");
    const allowed = (await paymentBookStores(digest)).find(x=>String(x.id)===store && x.can_import);
    if (!allowed) return new Response(null,{status:403});
    if(form.get("source")==="google"){
      const profile=configuredSheetProfiles().find(p=>p.storeCode===allowed.code);
      if(!profile||file!==null||raw!==null)return back("error","Read-only Sheets profile unavailable.");
      try{
        const snapshot=await sheetSnapshot(profile,process.env.MRMS_PAYMENT_BOOK_SHEETS_ACCESS_TOKEN??"");
        const saved=await savePaymentBook(digest,{...snapshot,store:allowed.id});
        return saved?back("import",String(saved.id)):back("error","Unchanged source snapshot or access changed. Check import history.");
      }catch{return back("error","Sheets read or mapping validation failed. No snapshot imported; check configuration and retry.");}
    }
    if (typeof raw !== "string" || raw.length > 8192 || !(file instanceof File) || !/\.xlsx$/i.test(file.name) ||
        file.size < 1 || file.size > maxWorkbookSize || form.getAll("workbook").length !== 1) return back("error","Choose one XLSX file under 4 MB and a valid mapping.");
    const mapping = paymentBookMapping(raw);
    const bytes = Buffer.from(await file.arrayBuffer());
    const rows = await readPaymentBook(bytes,mapping,allowed.code);
    const name = file.name.split(/[\\/]/).at(-1)?.replace(/\p{Cc}/gu,"").trim().slice(0,180) || "payment-book.xlsx";
    const saved = await savePaymentBook(digest,{ store:allowed.id, name, bytes, mapping, rows });
    return saved ? back("import", String(saved.id)) : back("error","This exact workbook may already exist for the store, or access changed. Check the import history.");
  } catch (error) {
    return back("error",error instanceof DeliveryInputError ? error.message : "The workbook could not be imported. Check history before retrying.");
  }
}
export const POST = guardApi(post);
