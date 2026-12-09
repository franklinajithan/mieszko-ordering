export const scheduleJobs = {
  crm: { name: "Nightly CRM imports", description: "Queue Normal Sales, RTC and Wastage for eligible stores.", href: "/automation", link: "Store CRM & Downloads" },
  promotions: { name: "Promotion extraction", description: "Check Nebula promotions and update MRMS observations.", href: "/extraction-history", link: "Extraction history" },
  "weekly-wastage": { name: "Weekly wastage", description: "Generate the previous completed week’s workbooks and ZIP.", href: "/weekly-wastage", link: "Weekly reports" },
} as const;

export type ScheduleJob = keyof typeof scheduleJobs;
export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "skipped" | "cancelled" | "interrupted";
export type Schedule = {
  job: ScheduleJob;
  enabled: boolean;
  time: string;
  weekday: number | null;
  next_at: string | null;
  changed_at: string;
};
export type ScheduleRun = {
  id: string;
  job: ScheduleJob;
  trigger_type: "manual" | "schedule";
  status: RunStatus;
  queued_at: string;
  started_at: string | null;
  finished_at: string | null;
};
export type AutomationSnapshot = {
  schedules: Schedule[];
  runs: ScheduleRun[];
  worker: { heartbeat_at: string; online: boolean; jobs: ScheduleJob[] } | null;
  crm: { stores: number; eligible: number; queued: number; failed: number };
};
