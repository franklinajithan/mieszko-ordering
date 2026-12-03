import { guardApi } from "@/lib/auth/access";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { userId } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { digestSessionToken } from "@/lib/auth/credentials";
import { readUrlEncodedForm } from "@/lib/http/url-encoded-form";
import { invoicesEnabled, recordInvoiceReview } from "@/lib/invoices/register";

async function handlePost(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const config = browserAuthConfig();
  if (!config || !invoicesEnabled()) return new Response(null, { status: 404, headers });
  if (request.headers.get("origin") !== config.origin) return new Response(null, { status: 403, headers });
  const id = userId((await params).id);
  if (!id) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  const digest = token && digestSessionToken(token);
  if (!digest) return new Response(null, { status: 401, headers });

  const form = await readUrlEncodedForm(request, 25000);
  const outcome = form?.get("outcome");
  const version = form?.get("version") ?? "";
  const requested = form?.get("delivery") ?? "";
  const evidence = userId(requested);
  const notes = form?.get("notes")?.trim() ?? "";
  const basis = form?.get("basis") === "on";
  if ((outcome !== "needs_review" && outcome !== "reconciled") || !/^\d{1,9}$/.test(version) ||
      (requested && !evidence) || !notes || notes.length > 2000 || notes.includes("\0")) {
    return new Response("Select a decision and enter review notes of up to 2,000 characters.", { status: 400, headers });
  }

  const saved = await recordInvoiceReview({ digest, id, version: Number(version), evidence, outcome, basis, notes });
  const next = new URL(`/invoices/${id}`, config.origin);
  if (evidence) next.searchParams.set("delivery", evidence);
  next.searchParams.set("review", saved ? "saved" : "rejected");
  return NextResponse.redirect(next, { status: 303, headers });
}

export const POST = guardApi(handlePost);
