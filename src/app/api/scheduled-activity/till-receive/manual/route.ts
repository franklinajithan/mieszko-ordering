import { guardApi } from "@/lib/auth/access";
import { startTillReceive, tillReceiveSelection } from "@/services/till-receive.service";
import { z } from "zod";
import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const directory = process.env.TILL_RECEIVE_STATE_DIRECTORY || path.join(os.homedir(), ".mieszko-till-receive");
const progressFile = path.join(directory, "progress.json");
type Entry = { at: string; store: string; mode: string; status: string };
async function handleGET() {
  try {
    const { active, startedAt, current, stores, results, completed, total, mode } =
      JSON.parse(await readFile(progressFile, "utf8"));
    return NextResponse.json({
      active, startedAt, current, stores, completed, total, mode,
      results: (results as Entry[]).map(({ at, store, mode, status }) => ({ at, store, mode, status })),
    });
  }
  catch { return NextResponse.json({ active:false, results:[], stores:[] }); }
}

export const GET = guardApi(async (_request: Request) => handleGET());
const input = z.discriminatedUnion("mode", [
  z.object({ stores: tillReceiveSelection, mode: z.literal("preview") }),
  z.object({ stores: tillReceiveSelection, mode: z.literal("execute"), confirmation: z.literal("RECEIVE") }),
]);

export const POST = guardApi(async request => {
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Select stores and confirm Till Receive." }, { status: 400 });
  const result = await startTillReceive(parsed.data.stores, parsed.data.mode === "preview");
  if (result === "ready") return NextResponse.json({ started: true }, { status: 202 });
  if (result === "busy") return NextResponse.json({ error: "Till Receive is already running." }, { status: 409 });
  return NextResponse.json({ error: "The Till Receive worker is unavailable." }, { status: 503 });
});
