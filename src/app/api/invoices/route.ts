import { guardApi } from "@/lib/auth/access";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError, maxWorkbookSize } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { createInvoice, invoicesEnabled, invoiceUploadStores } from "@/lib/invoices/register";
import { readInvoiceWorkbook } from "@/lib/invoices/workbook";

const headers = { "Cache-Control": "no-store" };
let active = 0;

async function handlePost(request: Request) {
  const config = browserAuthConfig();
  if (!config || !invoicesEnabled()) return new Response(null, { status: 404, headers });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest || !await readSession(token)) return new Response(null, { status: 401, headers });
  const origin = config.origin;

  function failure(reason: string) {
    const url = new URL("/invoices", origin);
    url.searchParams.set("error", reason);
    return NextResponse.redirect(url, { status: 303, headers });
  }

  if (active >= 2) return failure("Other invoice uploads are in progress. Try again shortly.");
  active++;
  try {
    const form = await readWorkbookForm(request, maxWorkbookSize + 16 * 1024, "Upload an XLSX workbook of up to 4 MB.");
    const id = Number(form.get("store"));
    const [store] = Number.isInteger(id) && id > 0 && id <= 2147483647 ? await invoiceUploadStores(digest, id) : [];
    if (!store) return new Response(null, { status: 403, headers });
    const file = form.get("workbook");
    if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || !file.size || file.size > maxWorkbookSize) {
      return failure("Upload an XLSX workbook of up to 4 MB.");
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const invoice = await readInvoiceWorkbook(bytes, store);
    const name = file.name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 180);
    const result = await createInvoice({ digest, store: id, name, bytes, invoice });
    if (result.result === "forbidden") return new Response(null, { status: 403, headers });
    if (result.result === "duplicate") return failure("This invoice reference or workbook has already been imported for the store.");
    return NextResponse.redirect(new URL(`/invoices/${result.id}?created=1`, config.origin), { status: 303, headers });
  } catch (error) {
    if (error instanceof DeliveryInputError) return failure(error.message);
    return new Response("The invoice import service is temporarily unavailable.", { status: 503, headers });
  } finally {
    active--;
  }
}

export const POST = guardApi(handlePost);
