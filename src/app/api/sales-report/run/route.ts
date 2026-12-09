import path from "node:path";
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { guardApi } from "@/lib/auth/access";
import { mrmsAutomationEnabled } from "@/lib/mrms-automation";
import { todayIso } from "@/utils/order-sheet-form";
import { isIsoDateString } from "@/utils/iso-date";

const root = "/home/backend/mieszko-daily-sales-reports";
const python = "/home/backend/mieszko-weekly-wastage/.worker-runtime/venv/bin/python";
const script = path.join(root, "daily_sales_reports.py");
const shops = ["Hounslow", "Perivale", "East Ham", "Hayes", "Gravesend", "Watford", "Streatham"];

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function canStart() {
  if (!mrmsAutomationEnabled("sales-report-worker")) return false;
  return Promise.all([access(python, constants.X_OK), access(script, constants.R_OK)])
    .then(() => true, () => false);
}

export const GET = guardApi(async () => {
  const enabled = await canStart();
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
      enabled, active, run: { date, startedAt }, stores,
      completed: stores.reduce((total, store) => total + store.completed, 0),
      failed: stores.reduce((total, store) => total + store.failed, 0),
      zipConfirmed: log.includes("Daily ZIP:"),
    });
  } catch {
    return Response.json({ enabled, active: false, run: null, stores: [], completed: 0, failed: 0, zipConfirmed: false });
  }
});

export const POST = guardApi(async request => {
  const body = await request.json().catch(() => null);
  const date: unknown = body?.date;
  if (typeof date !== "string" || !isIsoDateString(date) || date >= todayIso()) {
    return Response.json({ error: "Select a previous report date." }, { status: 400 });
  }
  if (!await canStart()) {
    return Response.json({ error: "The office sales report worker is unavailable." }, { status: 503 });
  }

  // The existing nightly unit takes the same flock. Publish the PID only
  // after acquiring it. The shell becomes the downloader via exec.
  const launch = [
    'set -eu',
    'umask 077',
    'temp=$(mktemp "$1/.manual-run.XXXXXXXX")',
    `trap 'rm -f -- "$temp"' EXIT`,
    `printf '{"pid":%d,"date":"%s","startedAt":"%s"}\n' "$$" "$2" "$3" > "$temp"`,
    'mv -f -- "$temp" "$1/manual-run.json"',
    'printf "ready\n"',
    'exec "$4" -u "$5" --date "$2" > "$1/manual-$2.log" 2>&1',
  ].join("\n");
  const result = await new Promise<"ready" | "busy" | "unavailable">(resolve => {
    const worker = spawn("/usr/bin/flock", ["--no-fork", "-n", "-E", "75", path.join(root, "run.lock"),
      "/bin/bash", "-c", launch, "mrms-sales-report", root, date, new Date().toISOString(), python, script],
    { cwd: root, detached: true, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, TZ: "Europe/London" } });
    function finish(status: "ready" | "busy" | "unavailable") {
      clearTimeout(timer);
      worker.stdout.destroy();
      worker.unref();
      resolve(status);
    }
    const timer = setTimeout(() => finish("unavailable"), 5000);
    worker.stdout.once("data", chunk => finish(String(chunk).trim() === "ready" ? "ready" : "unavailable"));
    worker.once("error", () => finish("unavailable"));
    worker.once("exit", code => finish(code === 75 ? "busy" : "unavailable"));
  });
  if (result === "ready") return Response.json({ started: true, date }, { status: 202 });
  if (result === "busy") return Response.json({ error: "Another sales report download is running." }, { status: 409 });
  return Response.json({ error: "The office sales report worker did not start." }, { status: 503 });
});
