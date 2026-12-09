import "server-only";

import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { launchAutomationWorker, mrmsAutomationEnabled } from "@/lib/mrms-automation";

export const tillReceiveStores = z.enum(["HNS", "PRV", "EHM", "HAY", "GRV", "WAT", "STR"]);
export const tillReceiveSelection = z.array(tillReceiveStores).min(1).max(7)
  .refine(stores => new Set(stores).size === stores.length);

export async function tillReceiveDirectory() {
  const state = process.env.TILL_RECEIVE_STATE_DIRECTORY;
  if (!mrmsAutomationEnabled("till-receive-worker") || !state || !path.isAbsolute(state)) return null;
  try {
    if (await realpath(state) !== path.resolve(state)) return null;
    await access(state, constants.W_OK | constants.X_OK);
    return state;
  } catch {
    return null;
  }
}

export async function startTillReceive(stores: string[], preview: boolean) {
  const state = await tillReceiveDirectory();
  if (!state || (!preview && process.env.TILL_RECEIVE_EXECUTION_ENABLED !== "1")) return "unavailable";
  const python = path.join(process.cwd(), ".worker-runtime/venv/bin/python");
  const script = path.join(process.cwd(), "automation/till_receive_scheduler.py");
  return launchAutomationWorker(python, [script, ...stores.flatMap(store => ["--store", store]), ...(preview ? ["--preview"] : [])],
    { env: { ...process.env, TILL_RECEIVE_STATE_DIRECTORY: state, TILL_RECEIVE_PYTHON: python } });
}
