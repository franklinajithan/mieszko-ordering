import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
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
export const POST = guardApi(disabledOfficeAction);
