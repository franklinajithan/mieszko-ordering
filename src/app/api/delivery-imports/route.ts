import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryImportsEnabled, deliveryStoreForUpload, saveDeliveryImport } from "@/lib/deliveries/imports";
import { decodeDeliveryUpload, DeliveryInputError, maxWorkbookSize, parseDeliveryMapping } from "@/lib/deliveries/upload";

const noStore = { "Cache-Control": "no-store" };
const requestLimit = maxWorkbookSize + 16 * 1024;
let activeUploads = 0;

async function readUpload(request: Request) {
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) throw new DeliveryInputError("Choose a workbook first.");
  const reader = request.body?.getReader();
  if (!reader) throw new DeliveryInputError("Choose a workbook first.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > requestLimit) {
      await reader.cancel();
      throw new DeliveryInputError("Upload an XLSX workbook of up to 4 MB.");
    }
    chunks.push(value);
  }
  try {
    return await new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new DeliveryInputError("The workbook upload could not be read.");
  }
}

export async function POST(request: Request) {
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) return new Response(null, { status: 404, headers: noStore });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403, headers: noStore });

  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest || !await readSession(token)) return new Response(null, { status: 401, headers: noStore });
  const redirect = (key: string, value: string) => {
    const next = new URL("/deliveries", config.origin);
    next.searchParams.set(key, value);
    return NextResponse.redirect(next, { status: 303, headers: noStore });
  };

  if (activeUploads >= 2) return redirect("error", "Two uploads are in progress. Try again shortly.");
  activeUploads++;
  try {
    const form = await readUpload(request);
    const storeId = Number(form.get("store"));
    if (!Number.isInteger(storeId) || storeId < 1 || storeId > 2147483647) throw new DeliveryInputError("Select a store.");
    const store = await deliveryStoreForUpload(digest, storeId);
    if (!store) return new Response(null, { status: 403, headers: noStore });

    const file = form.get("workbook");
    if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size > maxWorkbookSize) {
      throw new DeliveryInputError("Upload an XLSX workbook of up to 4 MB.");
    }
    const rawMapping = form.get("mapping");
    if (typeof rawMapping !== "string" || rawMapping.length > 8192) throw new DeliveryInputError("Check the workbook column mapping.");
    const mapping = parseDeliveryMapping(rawMapping);
    const bytes = Buffer.from(await file.arrayBuffer());
    const rows = await decodeDeliveryUpload(bytes, mapping, store);
    const name = Array.from(file.name).filter(character => (character.codePointAt(0) ?? 0) >= 32)
      .join("").split(/[\\/]/).at(-1)?.slice(0, 180) || "delivery.xlsx";
    const result = await saveDeliveryImport({ digest, store: store.id, name, bytes, mapping, rows });
    if (result === "forbidden") return new Response(null, { status: 403, headers: noStore });
    return redirect("result", result);
  } catch (error) {
    if (error instanceof DeliveryInputError) return redirect("error", error.message);
    return new Response("The delivery import service is temporarily unavailable.", { status: 503, headers: noStore });
  } finally {
    activeUploads--;
  }
}
