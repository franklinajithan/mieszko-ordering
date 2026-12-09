import "server-only";

import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { Socket } from "node:net";

export function mrmsAutomationEnabled(group: "import-worker" | "report-worker" | "sales-report-worker" | "till-receive-worker" | "promotion-worker") {
  if (group === "promotion-worker") return process.env.MRMS_AUTH_ENFORCE === "1" && process.env.MRMS_PROMOTION_AUTOMATION_ENABLED === "1";
  if (group === "till-receive-worker") return process.env.MRMS_AUTH_ENFORCE === "1" && process.env.MRMS_TILL_RECEIVE_AUTOMATION_ENABLED === "1";
  if (group === "sales-report-worker") return process.env.MRMS_AUTH_ENFORCE === "1" && process.env.MRMS_SALES_REPORT_AUTOMATION_ENABLED === "1";
  if (process.env.MRMS_AUTH_ENFORCE !== "1") return true;
  return (group === "import-worker"
    ? process.env.MRMS_IMPORT_AUTOMATION_ENABLED
    : process.env.MRMS_REPORT_AUTOMATION_ENABLED) === "1";
}

export async function mrmsReportPathsAllowed(worker: string, archive: string) {
  if (process.env.MRMS_AUTH_ENFORCE !== "1") return true;
  if (!mrmsAutomationEnabled("report-worker") || !path.isAbsolute(worker) || !path.isAbsolute(archive)) return false;
  try {
    const [app, workerPath, archivePath] = await Promise.all([
      realpath(process.cwd()), realpath(worker), realpath(archive),
    ]);
    const privateArchive = path.join(path.dirname(app), ".mieszko-mrms-automation");
    return workerPath === app &&
      (archivePath === privateArchive || archivePath.startsWith(privateArchive + path.sep));
  } catch {
    return false;
  }
}

export function launchAutomationWorker(
  executable: string, args: string[], options: { env?: NodeJS.ProcessEnv; timeout?: number; input?: string } = {},
) {
  return new Promise<"ready" | "busy" | "unavailable">(resolve => {
    const worker = spawn(executable, args, {
      cwd: process.cwd(), detached: true, env: options.env,
      stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
    });
    const output = worker.stdout!;
    let buffer = "";
    let finished = false;
    function finish(status: "ready" | "busy" | "unavailable") {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      output.removeAllListeners("data");
      if (status === "ready") {
        output.resume();
        if (output instanceof Socket) output.unref();
      } else {
        output.destroy();
      }
      worker.unref();
      resolve(status);
    }
    const timeout = setTimeout(() => {
      worker.kill();
      finish("unavailable");
    }, options.timeout ?? 10_000);
    output.setEncoding("utf8");
    output.on("data", (chunk: string) => {
      buffer += chunk;
      const lineEnd = buffer.indexOf("\n");
      if (lineEnd === -1 && buffer.length < 1024) return;
      const status = buffer.slice(0, lineEnd).trim();
      finish(status === "ready" || status === "busy" ? status : "unavailable");
    });
    worker.once("error", () => finish("unavailable"));
    worker.once("close", code => finish(code === 75 ? "busy" : "unavailable"));
    worker.stdin?.on("error", () => {});
    worker.stdin?.end(options.input);
  });
}
