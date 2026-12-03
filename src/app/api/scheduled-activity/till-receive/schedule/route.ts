import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const dir = process.env.TILL_RECEIVE_STATE_DIRECTORY || path.join(os.homedir(), ".mieszko-till-receive");
const file = path.join(dir, "schedule.json");
const allStores = ["HNS", "PRV", "EHM", "HAY", "GRV", "WAT", "STR"];
const defaults = { frequency: "nightly", time: "00:00", stores: allStores, paused: true, updatedAt: "" };
async function load() {
  try {
    const value = JSON.parse(await readFile(file, "utf8"));
    return {
      frequency: value.frequency ?? defaults.frequency,
      time: value.time ?? defaults.time,
      stores: value.stores ?? defaults.stores,
      paused: value.paused ?? defaults.paused,
      updatedAt: value.updatedAt ?? defaults.updatedAt,
    };
  } catch { return defaults; }
}
async function handleGET() { return NextResponse.json(await load()); }

export const GET = guardApi(async (_request: Request) => handleGET());
export const PUT = guardApi(disabledOfficeAction);
