import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { guardApi } from "@/lib/auth/access";
import { isIsoDateString } from "@/utils/iso-date";

export const runtime = "nodejs";

export const GET = guardApi(async (_request: Request, { params }: { params: Promise<{ date: string }> }) => {
  const { date } = await params;
  if (!isIsoDateString(date)) return Response.json({ error: "Invalid date" }, { status: 400 });
  const name = `Mieszko_Sales_Reports_${date}.zip`;
  let archive;
  try {
    const root = await realpath(/* turbopackIgnore: true */ process.env.MIESZKO_DAILY_REPORT_ROOT || "/home/backend/mieszko-daily-sales-reports/output");
    archive = await open(path.join(root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = await archive.stat();
    if (!info.isFile()) throw new Error("Archive is not a regular file");
    return new Response(Readable.toWeb(archive.createReadStream()) as ReadableStream<Uint8Array>, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Length": String(info.size),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    await archive?.close().catch(() => {});
    return Response.json({ error: "ZIP not available for this date" }, { status: 404 });
  }
});
