import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { guardApi } from "@/lib/auth/access";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { orderEvidenceEnabled, recordOrderEvidence } from "@/lib/invoices/order-evidence";
import { parseOrderEvidenceLines } from "@/lib/invoices/order-evidence-input";

async function post(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const config = browserAuthConfig();
  if (!config || !orderEvidenceEnabled()) return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403 });
  const id = userId((await params).id);
  if (!id) return new Response(null, { status: 404 });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const account = await readSession(token);
  if (!digest || !account || account.must_change_password) return new Response(null, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return new Response(null, { status: 415 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > 240000) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    chunks.push(value);
  }
  const data = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  const delivery = userId(data.get("delivery"));
  if (!delivery) return new Response(null, { status: 400 });
  const back = (result: string) => NextResponse.redirect(new URL("/invoices/" + id + "/order-check?delivery=" + delivery + "&result=" + result, config.origin), { status: 303 });
  const orderRef = data.get("orderRef")?.trim();
  const source = data.get("source")?.trim();
  const date = data.get("expectedDate")?.trim();
  const version = data.get("version") || null;
  if (!orderRef || orderRef.length > 100 || !source || source.length > 200 ||
      /\p{Cc}/u.test(orderRef + source) ||
      !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") ||
      (version && !userId(version)) || data.get("basis") !== "confirmed") return back("invalid");
  const day = new Date(date + "T00:00:00Z");
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return back("invalid");
  let lines;
  try { lines = parseOrderEvidenceLines(data.get("lines") ?? ""); }
  catch { return back("invalid"); }
  const result = await recordOrderEvidence(digest, id, delivery, { orderRef, source, expectedDate: date, lines, expectedVersion: version });
  if (result === "forbidden") return new Response(null, { status: 403 });
  return back(result);
}
export const POST = guardApi(post);
