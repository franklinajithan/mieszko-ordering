import { guardApi } from "@/lib/auth/access";
import { randomUUID } from "node:crypto";
import { tillReceiveDirectory, tillReceiveSelection } from "@/services/till-receive.service";
import { z } from "zod";
import { NextResponse } from "next/server";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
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
const input = z.object({
  frequency: z.enum(["1h", "2h", "12h", "nightly"]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  stores: tillReceiveSelection,
  paused: z.boolean(),
});

export const PUT = guardApi(async request => {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid time and at least one store." }, { status: 400 });
  const directory = await tillReceiveDirectory();
  if (!directory) return NextResponse.json({ error: "Schedule storage is unavailable." }, { status: 503 });
  const schedule = { ...parsed.data, updatedAt: new Date().toISOString() };
  const temporary = path.join(directory, `.schedule-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(schedule), { flag: "wx", mode: 0o600 });
    await rename(temporary, path.join(directory, "schedule.json"));
    return NextResponse.json(schedule);
  } catch {
    return NextResponse.json({ error: "Could not save the schedule." }, { status: 503 });
  } finally {
    await unlink(temporary).catch(() => {});
  }
});
