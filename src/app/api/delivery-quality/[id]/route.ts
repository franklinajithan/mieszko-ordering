import { guardApi } from "@/lib/auth/access";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { deliveryImportsEnabled } from "@/lib/deliveries/imports";
import { recordQualityReview } from "@/lib/deliveries/quality";
import { readQualityStatus } from "@/lib/deliveries/quality-status";
import { readUrlEncodedForm } from "@/lib/http/url-encoded-form";

async function handlePost(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const config = browserAuthConfig();
  if (!config || !deliveryImportsEnabled()) return new Response(null, { status: 404, headers });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403, headers });
  const id = userId((await params).id);
  if (!id) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) return new Response(null, { status: 401, headers });

  const form = await readUrlEncodedForm(request, 25000);
  const next = readQualityStatus(form?.get("status"));
  const revision = form?.get("revision") ?? "";
  const notes = form?.get("notes")?.trim() ?? "";
  if (!next || !/^\d{1,9}$/.test(revision) || !notes || notes.length > 2000 || notes.includes("\0")) {
    return new Response("Select a review decision and enter notes of up to 2,000 characters.", { status: 400, headers });
  }

  const saved = await recordQualityReview(digest, id, Number(revision), next, notes);
  if (!saved) return NextResponse.redirect(new URL("/delivery-quality?result=not-saved", config.origin), { status: 303, headers });
  return NextResponse.redirect(new URL(`/delivery-quality/${id}?result=saved`, config.origin), { status: 303, headers });
}

export const POST = guardApi(handlePost);
