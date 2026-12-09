import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { apiError, apiOk, parseJson, route } from "@/lib/api/http";
import { mrmsAuthEnforced } from "@/lib/auth/access";
import { scheduleJobs, type AutomationSnapshot, type Schedule, type ScheduleRun } from "@/lib/automation-control";

const jobs = z.enum(Object.keys(scheduleJobs) as [keyof typeof scheduleJobs, ...(keyof typeof scheduleJobs)[]]);
const settings = z.object({
  job: jobs,
  enabled: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  weekday: z.number().int().min(1).max(7).nullable(),
  revision: z.iso.datetime({ offset: true }),
}).refine(row => (row.job === "weekly-wastage") === (row.weekday !== null), "Choose a weekday for weekly wastage.");
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run"), job: jobs }),
  z.object({ action: z.literal("cancel"), id: z.string().regex(/^[1-9]\d{0,17}$/) }),
]);

async function isolated() {
  if (!mrmsAuthEnforced()) return false;
  const [target] = await db.execute<{ active: boolean }>(sql`SELECT current_database() = 'mieszko_mrms_v2' AS active`);
  return target?.active === true;
}

export const GET = route(async () => {
  if (!await isolated()) return apiError("The control centre requires the isolated MRMS database.", 503);
  const schedules = await db.execute<Schedule>(sql`
    SELECT s.job, s.enabled, left(s.london_time::text, 5) AS time, s.weekday,
      to_char(s.changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS changed_at,
      CASE WHEN s.enabled THEN (SELECT min(candidate.slot)
        FROM generate_series(0, 7) AS day(offset_days)
        CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE 'Europe/London')::date + day.offset_days AS date) AS day_local
        CROSS JOIN LATERAL (SELECT (day_local.date + s.london_time) AT TIME ZONE 'Europe/London' AS slot) AS candidate
        WHERE (s.weekday IS NULL OR extract(isodow FROM day_local.date) = s.weekday)
          AND (s.last_slot IS NULL OR s.last_slot < day_local.date)
          AND candidate.slot >= s.changed_at) END::text AS next_at
    FROM mrms_schedules s ORDER BY CASE s.job WHEN 'crm' THEN 1 WHEN 'promotions' THEN 2 ELSE 3 END
  `);
  const runs = await db.execute<ScheduleRun>(sql`
    SELECT id::text, job, trigger_type, status, queued_at::text, started_at::text, finished_at::text
    FROM (
      SELECT *, row_number() OVER (PARTITION BY job ORDER BY id DESC) AS position
      FROM mrms_schedule_runs
    ) history
    WHERE position <= 10 OR status IN ('queued','running')
    ORDER BY history.id DESC
  `);
  const [worker] = await db.execute<NonNullable<AutomationSnapshot["worker"]>>(sql`
    SELECT heartbeat_at::text, heartbeat_at >= now() - interval '45 seconds' AS online, jobs
    FROM mrms_scheduler_status WHERE id
  `);
  const [crm] = await db.execute<AutomationSnapshot["crm"]>(sql`
    SELECT (SELECT count(*)::int FROM stores WHERE is_active AND erp_type='msp') AS stores,
      (SELECT count(*)::int FROM store_crm_settings c JOIN stores s ON s.id = c.store_id
        WHERE c.nightly_enabled AND s.is_active AND s.erp_type='msp') AS eligible,
      count(*) FILTER (WHERE status='queued')::int AS queued,
      count(*) FILTER (WHERE status='failed' AND completed_at >= now() - interval '24 hours')::int AS failed
    FROM data_import_runs WHERE source_type IN ('normal_sales','rtc','wastage','book_stock')
  `);
  return apiOk({ schedules, runs, worker: worker ?? null, crm });
});

export const PUT = route(async request => {
  if (!await isolated()) return apiError("The control centre requires the isolated MRMS database.", 503);
  const parsed = await parseJson(request, settings);
  if (!parsed.ok) return parsed.response;
  const { job, enabled, time, weekday, revision } = parsed.data;
  const changed = await db.transaction(async tx => {
    const [saved] = await tx.execute(sql`
      UPDATE mrms_schedules SET enabled=${enabled}, london_time=${time}::time, weekday=${weekday},
        changed_at=clock_timestamp()
      WHERE job=${job} AND changed_at=${revision}::timestamptz RETURNING job
    `);
    if (saved) await tx.execute(sql`
      UPDATE mrms_schedule_runs SET status='cancelled', finished_at=now()
      WHERE job=${job} AND trigger_type='schedule' AND status='queued'
    `);
    return saved;
  });
  return changed ? apiOk({ job }) : apiError("This schedule changed. Refresh the page and try again.", 409);
});

export const POST = route(async request => {
  if (!await isolated()) return apiError("The control centre requires the isolated MRMS database.", 503);
  const parsed = await parseJson(request, action);
  if (!parsed.ok) return parsed.response;
  if (parsed.data.action === "cancel") {
    const [cancelled] = await db.execute(sql`
      UPDATE mrms_schedule_runs SET status='cancelled', finished_at=now()
      WHERE id=${parsed.data.id}::bigint AND status='queued' RETURNING id::text
    `);
    return cancelled ? apiOk(cancelled) : apiError("The run has already started or ended.", 409);
  }
  const job = parsed.data.job;
  const [worker] = await db.execute(sql`
    SELECT 1 FROM mrms_scheduler_status
    WHERE id AND heartbeat_at >= now()-interval '45 seconds' AND ${job}=ANY(jobs)
  `);
  if (!worker) return apiError("The scheduler is offline or this job has not been configured.", 503);
  const [run] = await db.execute(sql`
    INSERT INTO mrms_schedule_runs (job, trigger_type) VALUES (${job}, 'manual')
    ON CONFLICT DO NOTHING RETURNING id::text
  `);
  return run ? apiOk(run, 202) : apiError("A run for this job is already queued or running.", 409);
});
