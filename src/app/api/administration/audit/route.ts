import { cookies } from "next/headers";
import ExcelJS from "exceljs";
import { guardApi } from "@/lib/auth/access";
import { securityAudit } from "@/lib/auth/admin";
import { auditFilters } from "@/lib/auth/admin-form";
import { browserAuthConfig } from "@/lib/auth/browser-config";
import { readSession } from "@/lib/auth/session";

async function exportAudit(request: Request) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const config = browserAuthConfig();
  if (!config) return new Response(null, { status: 404, headers });
  const token = (await cookies()).get(config.cookie)?.value;
  if (!token || !await readSession(token)) return new Response(null, { status: 401, headers });
  const filters = auditFilters(new URL(request.url).searchParams);
  const rows = await securityAudit(token, filters, true);
  if (!rows) return new Response(null, { status: 403, headers });
  if (rows.length > 5000) return new Response("Narrow the filters to export at most 5,000 events.", { status: 413, headers });

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Security audit");
  sheet.addRow(["Time (UK)", "Actor", "Target", "Event", "Outcome", "Client fingerprint"]);
  for (const row of rows) sheet.addRow([row.london_time, row.actor, row.target ?? row.resource, row.event, row.outcome, row.client]);
  return new Response(new Uint8Array(await workbook.xlsx.writeBuffer()), { headers: {
    ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": 'attachment; filename="mrms-security-audit.xlsx"',
  } });
}

export const GET = guardApi(exportAudit);
