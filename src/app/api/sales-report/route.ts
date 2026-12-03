import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { guardApi } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const root = process.env.MIESZKO_DAILY_REPORT_ROOT || "/home/backend/mieszko-daily-sales-reports/output";
const zipPattern = /^Mieszko_Sales_Reports_(\d{4}-\d{2}-\d{2})\.zip$/;

export const GET = guardApi(async (_request: Request) => {
  const files = await readdir(/* turbopackIgnore: true */ root, { withFileTypes: true }).catch(() => []);
  const archives = await Promise.all(files.filter(file => file.isFile() && zipPattern.test(file.name)).map(async file => {
    const name = file.name;
    const date = zipPattern.exec(name)![1];
    const info = await lstat(path.join(/* turbopackIgnore: true */ root, name)).catch(() => null);
    if (!info?.isFile()) return null;
    let manifest = null;
    try {
      const summary = JSON.parse(await readFile(/* turbopackIgnore: true */ path.join(root, date, "manifest.json"), "utf8"));
      manifest = {
        expected: Number.isSafeInteger(summary.expected) ? summary.expected : undefined,
        success: Number.isSafeInteger(summary.success) ? summary.success : undefined,
        failed: Number.isSafeInteger(summary.failed) ? summary.failed : undefined,
        complete: typeof summary.complete === "boolean" ? summary.complete : undefined,
      };
    } catch { /* An archive can exist without a valid manifest. */ }
    return { date, name, size: info.size, created: info.mtime.toISOString(), manifest };
  }));
  return Response.json({
    archives: archives.filter(archive => archive !== null).sort((a, b) => b.date.localeCompare(a.date)),
    configured: files.length > 0,
  });
});
