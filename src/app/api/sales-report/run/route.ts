import path from "node:path";
import { readFile } from "node:fs/promises";
import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
import { isIsoDateString } from "@/utils/iso-date";

const root = "/home/backend/mieszko-daily-sales-reports";
const shops = ["Hounslow", "Perivale", "East Ham", "Hayes", "Gravesend", "Watford", "Streatham"];

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = guardApi(async (_request: Request) => {
  try {
    const { pid, date, startedAt } = JSON.parse(await readFile(path.join(root, "manual-run.json"), "utf8"));
    if (!isIsoDateString(date)) throw new Error("Invalid report date");
    let active = false;
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); active = true; } catch { /* The run has ended. */ }
    }
    const log = await readFile(path.join(root, `manual-${date}.log`), "utf8").catch(() => "");
    const lines = log.split("\n");
    const stores = shops.map(name => {
      const label = name === "East Ham" ? "Eastham" : name;
      return {
        name,
        completed: lines.filter(line => line.includes(`[SUCCESS] ${label} |`) || line.includes(`[SKIPPED] ${label} |`)).length,
        failed: lines.filter(line => line.includes(`[STORE ERROR] ${label} |`)).length,
        started: lines.some(line => line.includes(`${label} | Pass`)),
      };
    });
    return Response.json({
      active, run: { date, startedAt }, stores,
      completed: stores.reduce((total, store) => total + store.completed, 0),
      failed: stores.reduce((total, store) => total + store.failed, 0),
      zipConfirmed: log.includes("Daily ZIP:"),
    });
  } catch {
    return Response.json({ active: false, run: null, stores: [], completed: 0, failed: 0, zipConfirmed: false });
  }
});

export const POST = guardApi(disabledOfficeAction);
