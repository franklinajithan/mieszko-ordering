import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { guardApi } from "@/lib/auth/access";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { DeliveryInputError, maxWorkbookSize } from "@/lib/deliveries/upload";
import { readWorkbookForm } from "@/lib/http/workbook-form";
import { orderEvidenceEnabled, orderEvidenceScope, originalOrderEvidence, recordOrderEvidence } from "@/lib/invoices/order-evidence";
import { readOrderWorkbook } from "@/lib/invoices/order-workbook";

type Params = { params: Promise<{ id: string }> };
const headers = { "Cache-Control": "private, no-store" };
const reply = (status: number, body: object) => Response.json(body, { status, headers });
async function context(id: string) {
  const config = browserAuthConfig();
  if (!config || !orderEvidenceEnabled() || !userId(id)) return null;
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const account = await readSession(token);
  return digest && account && !account.must_change_password ? { digest, origin: config.origin } : null;
}

async function post(request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await context(id);
  if (!auth || request.headers.get("origin") !== auth.origin) return reply(403, { error: "Access denied." });
  const delivery = userId(new URL(request.url).searchParams.get("delivery"));
  if (!delivery) return reply(400, { error: "Select receipt evidence first." });
  const scope = await orderEvidenceScope(auth.digest, id, delivery);
  if (!scope?.can_record) return reply(403, { error: "This invoice and receipt pair is not available for editing." });
  try {
    const form = await readWorkbookForm(request, maxWorkbookSize + 16384, "Use one workbook under 4 MB.");
    const files = form.getAll("workbook");
    const file = files[0];
    if (files.length !== 1 || !(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size < 1 || file.size > maxWorkbookSize) {
      return reply(400, { error: "Choose one .xlsx workbook under 4 MB." });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const sha = createHash("sha256").update(bytes).digest("hex");
    const name = file.name.split(/[\\/]/).at(-1)?.replace(/\p{Cc}/gu, "").trim().slice(0, 180) || "confirmed-order.xlsx";
    const parsed = await readOrderWorkbook(bytes, { storeCode: scope.store_code, supplier: scope.supplier_ref });
    if (form.get("action") === "preview") return reply(200, { ...parsed, sha, name });
    if (form.get("action") !== "save" || form.get("basis") !== "confirmed" || form.get("sha") !== sha) {
      return reply(400, { error: "Review this workbook preview and confirm the price basis before saving." });
    }
    const rawVersion = form.get("version");
    const version = typeof rawVersion === "string" && rawVersion ? userId(rawVersion) : null;
    if (rawVersion && !version) return reply(400, { error: "The previous snapshot reference is invalid." });
    const result = await recordOrderEvidence(auth.digest, id, delivery, {
      ...parsed, expectedVersion: version, source: name, file: { name, sha, bytes },
    });
    if (result === "saved") return reply(200, { saved: true });
    if (result === "forbidden") return reply(403, { error: "Access changed; nothing was saved." });
    return reply(409, { error: result === "duplicate" ? "This exact workbook is already attached to this receipt." : "A newer snapshot exists. Refresh and review before saving." });
  } catch (error) {
    if (error instanceof DeliveryInputError) return reply(400, { error: error.message });
    return reply(503, { error: "Workbook processing failed. Check the saved evidence before retrying." });
  }
}
async function get(request: Request, { params }: Params) {
  const { id } = await params;
  const auth = await context(id);
  const query = new URL(request.url).searchParams;
  const delivery = userId(query.get("delivery"));
  const evidence = userId(query.get("original"));
  if (!auth || !delivery || !evidence) return new Response(null, { status: 404, headers });
  const original = await originalOrderEvidence(auth.digest, id, delivery, evidence);
  if (!original) return new Response(null, { status: 404, headers });
  const name = original.source_file_name.replace(/[^A-Za-z0-9_.-]/g, "_") || "confirmed-order.xlsx";
  return new Response(new Uint8Array(original.source_file), { headers: {
    ...headers, "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="' + name + '"',
    "X-Content-Type-Options": "nosniff",
  } });
}
export const POST = guardApi(post);
export const GET = guardApi(get);
