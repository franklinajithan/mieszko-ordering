import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readSession } from "@/lib/auth/session";
import { deliveryImportsEnabled, deliveryStoreForUpload, saveDeliveryImport } from "@/lib/deliveries/imports";
import { decodeDeliveryUpload, DeliveryInputError, maxWorkbookSize, parseDeliveryMapping } from "@/lib/deliveries/upload";

const noStore = { "Cache-Control": "no-store" };
const batchLimit = 2 * maxWorkbookSize;
const requestLimit = batchLimit + 16 * 1024;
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
      throw new DeliveryInputError("Upload up to 8 MB per batch.");
    }
    chunks.push(value);
  }
  try {
    return await new Response(new Uint8Array(Buffer.concat(chunks)), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new DeliveryInputError("The workbook upload could not be read.");
  }
}

async function importWorkbook(
  file: FormDataEntryValue, store: { id: number; name: string; code: string }, digest: string,
  mapping: ReturnType<typeof parseDeliveryMapping>,
) {
  if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size > maxWorkbookSize) {
    throw new DeliveryInputError("Upload an XLSX workbook of up to 4 MB.");
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const rows = await decodeDeliveryUpload(bytes, mapping, store);
  const name = Array.from(file.name).filter(character => (character.codePointAt(0) ?? 0) >= 32)
    .join("").split(/[\\/]/).at(-1)?.slice(0, 180) || "delivery.xlsx";
  return saveDeliveryImport({ digest, store: store.id, name, bytes, mapping, rows });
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

    const files = form.getAll("workbook");
    if (!files.length || files.length > 4 || files.reduce((size, file) => size + (file instanceof File ? file.size : 0), 0) > batchLimit) {
      throw new DeliveryInputError("Choose up to four XLSX workbooks totalling 8 MB or less.");
    }
    const rawMapping = form.get("mapping");
    if (typeof rawMapping !== "string" || rawMapping.length > 8192) throw new DeliveryInputError("Check the workbook column mapping.");
    const mapping = parseDeliveryMapping(rawMapping);
    if (files.length === 1) {
      const result = await importWorkbook(files[0], store, digest, mapping);
      if (result === "forbidden") return new Response(null, { status: 403, headers: noStore });
      return redirect("result", result);
    }

    const counts = { saved: 0, duplicate: 0, failed: 0 };
    let firstError: string | undefined;
    for (const file of files) {
      try {
        const outcome = await importWorkbook(file, store, digest, mapping);
        if (outcome === "forbidden") {
          counts.failed = files.length - counts.saved - counts.duplicate;
          firstError ??= "Upload access is no longer available for this store.";
          break;
        }
        counts[outcome]++;
      } catch (error) {
        counts.failed++;
        firstError ??= error instanceof DeliveryInputError ? error.message : "A workbook could not be saved.";
      }
    }
    const next = new URL("/deliveries", config.origin);
    next.searchParams.set("batch", `${counts.saved}-${counts.duplicate}-${counts.failed}`);
    if (firstError) next.searchParams.set("error", firstError);
    return NextResponse.redirect(next, { status: 303, headers: noStore });
  } catch (error) {
    if (error instanceof DeliveryInputError) return redirect("error", error.message);
    return new Response("The delivery import service is temporarily unavailable.", { status: 503, headers: noStore });
  } finally {
    activeUploads--;
  }
}
