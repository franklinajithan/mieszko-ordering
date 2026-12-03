import { guardApi } from "@/lib/auth/access";
import { cookies } from "next/headers";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { userId } from "@/lib/auth/admin-form";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryImportsEnabled, originalDeliveryFile } from "@/lib/deliveries/imports";

async function handleGet(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) return new Response(null, { status: 404, headers });
  const { id } = await params;
  if (!userId(id)) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) return new Response(null, { status: 404, headers });
  const record = await originalDeliveryFile(digest, id);
  if (!record) return new Response(null, { status: 404, headers });
  const name = record.original_name.replace(/[^a-zA-Z0-9._ -]/g, "_");
  return new Response(new Uint8Array(record.original_file), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}

export const GET = guardApi(handleGet);
