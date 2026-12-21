import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { guardApi } from "@/lib/auth/access";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { acquireDeliveryScanRetry, finishDeliveryScan, originalScanFile, providerReady, saveDeliveryScan, scanEnabled, scanMaxBytes } from "@/lib/invoices/delivery-scans";
import { documentKinds, type DocumentKind } from "@/lib/invoices/delivery-document-kinds";
import { scanMime } from "@/lib/invoices/scan-extraction";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
let uploads = 0;

async function post(request: Request, { params }: { params: Promise<{ id: string; row: string }> }) {
  const config = browserAuthConfig();
  if (!config || !scanEnabled()) return new Response(null, { status: 404, headers });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403, headers });
  const { id, row } = await params;
  if (!userId(id) || !/^[1-9]\d{0,4}$/.test(row)) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const account = await readSession(token);
  if (!digest || !account || account.must_change_password) return new Response(null, { status: 403, headers });
  function back(key: string, value: string) {
    const url = new URL("/deliveries/" + id + "/invoice-scan/" + row, config!.origin);
    url.searchParams.set(key, value);
    return NextResponse.redirect(url, { status: 303, headers });
  }
  if (uploads >= 2) return back("error", "busy");
  uploads++;
  try {
    const form = await readWorkbookForm(request, scanMaxBytes + 16384, "Upload a file under 4 MB.");
    const retryFields=form.getAll("retryScan");
    if (retryFields.length) {
      const retryId=retryFields.length===1 && typeof retryFields[0]==="string" ? userId(retryFields[0]) : null;
      if (!retryId || form.getAll("invoice").length || !providerReady()) return back("error","retry");
      const attempt=await acquireDeliveryScanRetry(digest,id,Number(row),retryId);
      if (!attempt) return back("error","retry");
      await finishDeliveryScan(attempt.id,attempt.original_file,attempt.mime_type);
      return back("scan",attempt.id);
    }
    const kindFields=form.getAll("documentKind"), requestedKind=kindFields[0]??"invoice";
    if(kindFields.length>1||typeof requestedKind!=="string"||!Object.hasOwn(documentKinds,requestedKind)) return back("error","kind");
    const kind=requestedKind as DocumentKind;
    const files = form.getAll("invoice");
    const file = files[0];
    if (files.length !== 1 || !(file instanceof File) || !file.size || file.size > scanMaxBytes) return back("error", "file");
    const bytes = Buffer.from(await file.arrayBuffer());
    const mime = scanMime(bytes);
    if (!mime) return back("error", "file");
    const name = file.name.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 180) || "invoice";
    const start = kind === "invoice" && providerReady();
    const saved = await saveDeliveryScan(digest, id, Number(row), { name, mime, bytes, kind }, start);
    if (!saved.allowed) return new Response(null, { status: 403, headers });
    if (!saved.id) return back("error", "duplicate");
    if (start) await finishDeliveryScan(saved.id, bytes, mime);
    return back("scan", saved.id);
  } catch (error) {
    if (error instanceof DeliveryInputError) return back("error", "file");
    return back("error", "unavailable");
  } finally {
    uploads--;
  }
}
export const POST = guardApi(post);

export const GET = guardApi(async (request: Request, { params }: { params: Promise<{ id: string; row: string }> }) => {
  const config = browserAuthConfig();
  if (!config || !scanEnabled()) return new Response(null, { status: 404, headers });
  const { id, row } = await params;
  const scan = userId(new URL(request.url).searchParams.get("original"));
  if (!userId(id) || !/^[1-9]\d{0,4}$/.test(row) || !scan) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const account = await readSession(token);
  if (!digest || !account || account.must_change_password) return new Response(null, { status: 403, headers });
  const file = await originalScanFile(digest, id, Number(row), scan);
  if (!file) return new Response(null, { status: 404, headers });
  const fallback = file.file_name.replace(/[^A-Za-z0-9_.-]/g, "_") || "invoice";
  return new Response(new Uint8Array(file.original_file), { headers: { ...headers,
    "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="' + fallback + '"',
    "X-Content-Type-Options": "nosniff",
  } });
});
