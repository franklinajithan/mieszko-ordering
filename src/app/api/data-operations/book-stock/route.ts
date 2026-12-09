import { readFile } from "node:fs/promises";
import path from "node:path";
import { isSameOriginSubmission } from "@/lib/api/same-origin";
import { NextResponse } from "next/server";
import { z } from "zod";
import { queueBookStockRefresh } from "@/services/data-import-run.service";
import { route, parseJson } from "@/lib/api/http";

const schema = z.object({ storeId: z.number().int().positive() });

/**
 * Queues an office-local job. No CRM call is made by this web request.
 * Uses the existing application route wrapper for access control/error handling.
 */
export const POST = route(async (request) => {
  // Reject cross-site browser submissions; this is CSRF protection, not user authorization.
  if (!isSameOriginSubmission(request)) {
    return NextResponse.json({success:false,error:"Cross-origin requests are not permitted."},{status:403});
  }
  const parsed = await parseJson(request, schema);
  if (!parsed.ok) return parsed.response;
  if (process.env.MRMS_AUTH_ENFORCE === "1") {
    const config = await readFile(path.join(process.cwd(), "automation/config.local.json"), "utf8")
      .then(JSON.parse).catch(() => null);
    const feed = config?.store_defaults?.feeds?.book_stock;
    if (feed?.includes_negative_stock !== true || !Array.isArray(feed.command) || !feed.command.length) {
      return NextResponse.json({
        success: false,
        error: "MRMS needs a verified Book Stock downloader that includes negative stock.",
      }, { status: 503 });
    }
  }
  const queued = await queueBookStockRefresh(parsed.data.storeId);
  return NextResponse.json({
    success: true,
    queued: true,
    runId: queued.runId,
    alreadyQueued: queued.alreadyQueued,
    message: queued.alreadyQueued
      ? "A book-stock refresh is already queued or running."
      : "Book-stock refresh queued for the office worker.",
  }, { status: queued.alreadyQueued ? 200 : 202 });
});
