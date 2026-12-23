import { guardApi } from "@/lib/auth/access";
import { cookies } from "next/headers";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import {scanMime} from "@/lib/invoices/scan-extraction";
import { invoiceOriginal, invoicesEnabled } from "@/lib/invoices/register";

async function handleGet(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const config = browserAuthConfig();
  if (!config || !invoicesEnabled()) return new Response(null, { status: 404, headers });
  const id = userId((await params).id);
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  const original = id && digest ? await invoiceOriginal(digest, id) : null;
  if (!original) return new Response(null, { status: 404, headers });
  const name = original.file_name.replace(/[^a-zA-Z0-9._ -]/g, "_");
  return new Response(new Uint8Array(original.original_file), {
    headers: {
      ...headers, "Content-Type": scanMime(Buffer.from(original.original_file))??"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}

export const GET = guardApi(handleGet);
