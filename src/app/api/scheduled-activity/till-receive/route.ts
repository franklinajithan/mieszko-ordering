import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { promisify } from "node:util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const exec = promisify(execFile);
const stores = ["HNS", "PRV", "EHM", "HAY", "GRV", "WAT", "STR"];
const directory = process.env.TILL_RECEIVE_STATE_DIRECTORY || path.join(os.homedir(), ".mieszko-till-receive");
const historyFile = path.join(directory, "history.json");

type Entry = { at: string; store: string; mode: string; status: string; output: string };
async function schedulerStatus() {
  try {
    const unit = await readFile("/etc/systemd/system/mieszko-till-receive-scheduler.service","utf8");
    const { stdout } = await exec("systemctl",["is-active","mieszko-till-receive-scheduler.timer"],{timeout:3000});
    return { enabled: stdout.trim()==="active" && /^Environment=TILL_RECEIVE_EXECUTION_ENABLED=1\s*$/m.test(unit), timerActive:stdout.trim()==="active" };
  } catch { return { enabled:false, timerActive:false }; }
}
async function history(): Promise<Entry[]> {
  try { return JSON.parse(await readFile(historyFile, "utf8")) as Entry[]; }
  catch { return []; }
}
async function handleGET() {
  const scheduler = await schedulerStatus();
  return NextResponse.json({ stores, history: (await history()).slice(0, 40).map(({ at, store, mode, status }) => ({ at, store, mode, status })), executionEnabled:scheduler.enabled, timerActive:scheduler.timerActive });
}

export const GET = guardApi(async (_request: Request) => handleGET());
export const POST = guardApi(disabledOfficeAction);
