import { guardApi, disabledOfficeAction } from "@/lib/auth/access";
import { downloadHeaders, recentDownloaderJobs } from "@/services/report-downloader.service";

export const runtime = "nodejs";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: downloadHeaders });
}

async function handleGET() {
  try {
    return reply({ enabled: false, history: await recentDownloaderJobs() });
  } catch {
    return reply({ error: "Could not load download history." }, 503);
  }
}


export const GET = guardApi(async (_request: Request) => handleGET());
export const POST = guardApi(disabledOfficeAction);
