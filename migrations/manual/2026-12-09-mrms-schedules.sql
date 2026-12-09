CREATE TABLE IF NOT EXISTS public.mrms_schedules (
  job text PRIMARY KEY CHECK (job IN ('crm', 'promotions', 'weekly-wastage')),
  enabled boolean NOT NULL DEFAULT false,
  london_time time NOT NULL,
  weekday smallint CHECK (weekday BETWEEN 1 AND 7),
  changed_at timestamptz NOT NULL DEFAULT now(),
  last_slot date,
  CHECK ((job = 'weekly-wastage') = (weekday IS NOT NULL))
);

INSERT INTO public.mrms_schedules (job, london_time, weekday)
VALUES ('crm', '02:00', NULL), ('promotions', '00:00', NULL), ('weekly-wastage', '08:00', 1)
ON CONFLICT (job) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.mrms_schedule_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job text NOT NULL REFERENCES public.mrms_schedules(job),
  trigger_type text NOT NULL CHECK (trigger_type IN ('manual', 'schedule')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed','skipped','cancelled','interrupted')),
  queued_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS mrms_schedule_one_pending
  ON public.mrms_schedule_runs (job) WHERE status IN ('queued','running');

CREATE INDEX IF NOT EXISTS mrms_schedule_recent_runs
  ON public.mrms_schedule_runs (job, id DESC);

CREATE TABLE IF NOT EXISTS public.mrms_scheduler_status (
  id boolean PRIMARY KEY CHECK (id),
  heartbeat_at timestamptz NOT NULL,
  jobs text[] NOT NULL
);
