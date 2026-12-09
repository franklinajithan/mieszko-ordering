"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, BadgePercent, CalendarDays, Database, ListTodo, Play, RefreshCw, Store, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TillReceivePanel } from "@/components/scheduled-activity/till-receive-panel";
import { scheduleJobs, type AutomationSnapshot, type Schedule, type ScheduleJob, type ScheduleRun } from "@/lib/automation-control";

const icons = { crm: Database, promotions: BadgePercent, "weekly-wastage": Trash2 };
const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const statusText = {
  queued: "Queued", running: "Running", succeeded: "Succeeded", failed: "Failed",
  skipped: "Skipped", cancelled: "Cancelled", interrupted: "Interrupted",
};
const statusStyle = {
  queued: "bg-amber-50 text-amber-800", running: "bg-sky-50 text-sky-800", succeeded: "bg-emerald-50 text-emerald-800",
  failed: "bg-red-50 text-red-800", skipped: "bg-zinc-100 text-zinc-700", cancelled: "bg-zinc-100 text-zinc-700",
  interrupted: "bg-amber-50 text-amber-800",
};
const london = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" });
const formatTime = (value: string | null | undefined) => value ? london.format(new Date(value)) : "—";
const panel = "rounded-2xl border border-zinc-200 bg-white shadow-sm";
const input = "h-9 rounded-lg border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900";

async function requestControl(options?: RequestInit) {
  const response = await fetch("/api/automation/control", { cache: "no-store", ...options });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error || "Automation status is unavailable.");
  return result.data;
}

function ScheduleCard({ schedule, configured, active, latest, pending, update, command }: {
  schedule: Schedule;
  configured: boolean;
  active?: ScheduleRun;
  latest?: ScheduleRun;
  pending: boolean;
  update: (values: Pick<Schedule, "job" | "time" | "weekday" | "enabled"> & { revision: string }) => void;
  command: (data: { action: "run"; job: ScheduleJob } | { action: "cancel"; id: string }) => void;
}) {
  const [time, setTime] = useState(schedule.time);
  const [weekday, setWeekday] = useState(schedule.weekday);
  const [enabled, setEnabled] = useState(schedule.enabled);
  const meta = scheduleJobs[schedule.job];
  const Icon = icons[schedule.job];
  const changed = time !== schedule.time || weekday !== schedule.weekday || enabled !== schedule.enabled;
  const status = active ?? latest;
  return (
    <article className={panel + " flex flex-col p-5"} aria-label={meta.name}>
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-800"><Icon size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-zinc-950">{meta.name}</h3>
          <p className="mt-1 text-sm text-zinc-600">{meta.description}</p>
        </div>
        {status && <span className={"rounded-full px-2 py-1 text-xs font-medium " + statusStyle[status.status]}>{statusText[status.status]}</span>}
      </div>

      <form className="mt-5 flex flex-1 flex-col" onSubmit={event => {
        event.preventDefault();
        update({ job: schedule.job, time, weekday, enabled, revision: schedule.changed_at });
      }}>
        <label className="flex items-center justify-between gap-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm font-medium text-zinc-800">
          Schedule
          <span className="flex items-center gap-2">
            {enabled ? "On" : "Off"}
            <input type="checkbox" role="switch" className="size-4 accent-emerald-700" checked={enabled}
              aria-label={meta.name + " schedule"} onChange={event => setEnabled(event.target.checked)} disabled={pending} />
          </span>
        </label>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {schedule.weekday !== null && (
            <label className="grid gap-1 text-xs font-medium text-zinc-600">Weekday
              <select className={input} value={weekday ?? 1} onChange={event => setWeekday(Number(event.target.value))} disabled={pending}>
                {days.map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
              </select>
            </label>
          )}
          <label className="grid gap-1 text-xs font-medium text-zinc-600">Time (London)
            <input type="time" required className={input} value={time} onChange={event => setTime(event.target.value)} disabled={pending} />
          </label>
          <Button type="submit" variant="outline" size="sm" className="ml-auto" disabled={!changed || pending || !time}>Save schedule</Button>
        </div>
        <dl className="mb-4 mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-zinc-600">Next due</dt>
          <dd className="font-medium text-zinc-800">{schedule.enabled ? formatTime(schedule.next_at) : "Schedule off"}</dd>
          <dt className="text-zinc-600">Worker</dt>
          <dd className="font-medium text-zinc-800">{configured ? "Ready" : "Unavailable"}</dd>
        </dl>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-4">
          <Link href={meta.href} className="inline-flex items-center gap-1 text-sm font-medium text-emerald-800 hover:underline">
            {meta.link} <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          {active?.status === "queued" ? (
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => command({ action: "cancel", id: active.id })}>
              Cancel queued run
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={pending || !configured || Boolean(active)} onClick={() => command({ action: "run", job: schedule.job })}>
              <Play size={14} aria-hidden="true" /> Run now
            </Button>
          )}
        </div>
      </form>
    </article>
  );
}

export function AutomationControl() {
  const [snapshot, setSnapshot] = useState<AutomationSnapshot>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const [version, reload] = useState(0);
  const [tab, setTab] = useState<"schedules" | "till">("schedules");
  const [filter, setFilter] = useState<ScheduleJob | "all">("all");

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data = await requestControl({ signal: controller.signal });
        if (!controller.signal.aborted) { setSnapshot(data); setError(""); }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Automation status is unavailable.");
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 8000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [version]);

  async function submit(method: "POST" | "PUT", body: object, success: string) {
    setPending(true);
    setNotice("");
    try {
      await requestControl({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setSnapshot(await requestControl());
      setNotice(success);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Unable to save the change.");
    } finally {
      setPending(false);
    }
  }

  const online = Boolean(snapshot?.worker?.online && !error);
  const runs = snapshot?.runs ?? [];
  const active = runs.filter(run => run.status === "queued" || run.status === "running");
  const shownRuns = runs.filter(run => filter === "all" || run.job === filter);
  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3">
        <div className="flex flex-wrap gap-2" aria-label="Automation views">
          <Button variant={tab === "schedules" ? "default" : "ghost"} aria-pressed={tab === "schedules"} onClick={() => setTab("schedules")}><CalendarDays size={16} /> Schedules & history</Button>
          <Button variant={tab === "till" ? "default" : "ghost"} aria-pressed={tab === "till"} onClick={() => setTab("till")}><Store size={16} /> Till Receive</Button>
        </div>
        <Button variant="outline" onClick={() => reload(value => value + 1)} disabled={pending}><RefreshCw size={16} /> Refresh status</Button>
      </div>

      {tab === "till" ? <TillReceivePanel /> : <>
        {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-zinc-200 bg-white p-3 text-sm text-zinc-800">{notice}</p>}
        {!snapshot && !error && <p role="status" className="text-sm text-zinc-600">Loading automation status…</p>}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Scheduler", value: !snapshot ? "—" : online ? "Online" : "Offline", detail: snapshot?.worker ? "Last heartbeat " + formatTime(snapshot.worker.heartbeat_at) : "Waiting for worker heartbeat", icon: Activity },
            { label: "Schedules on", value: snapshot ? snapshot.schedules.filter(row => row.enabled).length : "—", detail: active.length + " queued or running", icon: CalendarDays },
            { label: "Nightly CRM stores", value: snapshot ? snapshot.crm.eligible + " / " + snapshot.crm.stores : "—", detail: "Eligible Nebula stores", icon: Store },
            { label: "CRM queue", value: snapshot?.crm.queued ?? "—", detail: snapshot ? snapshot.crm.failed + " failed in the past 24 hours" : "Awaiting import data", icon: ListTodo },
          ].map(metric => <div key={metric.label} className={panel + " flex gap-3 p-4"}>
            <span className="h-fit rounded-lg bg-zinc-100 p-2 text-zinc-700"><metric.icon size={17} aria-hidden="true" /></span>
            <div><p className="text-sm text-zinc-600">{metric.label}</p><p className="text-2xl font-semibold text-zinc-950">{metric.value}</p><p className="text-xs text-zinc-600">{metric.detail}</p></div>
          </div>)}
        </div>

        <section aria-labelledby="automation-schedules" className="space-y-3">
          <div><h2 id="automation-schedules" className="text-lg font-semibold">Job schedules</h2>
            <p className="text-sm text-zinc-600">Switching a schedule off cancels its queued scheduled run. Work already running can finish.</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {snapshot?.schedules.map(schedule => <ScheduleCard key={schedule.job + schedule.changed_at} schedule={schedule}
              configured={online && Boolean(snapshot.worker?.jobs.includes(schedule.job))}
              active={active.find(run => run.job === schedule.job)} latest={runs.find(run => run.job === schedule.job)} pending={pending}
              update={values => void submit("PUT", values, "Schedule saved.")}
              command={data => void submit("POST", data, data.action === "run" ? "Run queued." : "Queued run cancelled.")} />)}
          </div>
        </section>

        <section className={panel} aria-labelledby="automation-history">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <h2 id="automation-history" className="text-lg font-semibold">Run history</h2>
            <label className="flex items-center gap-2 text-sm text-zinc-600">Job
              <select className={input} value={filter} onChange={event => setFilter(event.target.value as ScheduleJob | "all")}>
                <option value="all">All jobs</option>
                {Object.entries(scheduleJobs).map(([id, meta]) => <option key={id} value={id}>{meta.name}</option>)}
              </select>
            </label>
          </div>
          {shownRuns.length ? <div className="overflow-x-auto"><table className="min-w-full whitespace-nowrap text-left text-sm">
            <thead className="bg-zinc-50 text-zinc-600"><tr>{["Job", "Trigger", "Status", "Queued (UK)", "Finished (UK)"].map(label => <th key={label} scope="col" className="px-4 py-2 font-medium">{label}</th>)}</tr></thead>
            <tbody>{shownRuns.map(run => <tr key={run.id} className="border-t border-zinc-100">
              <td className="px-4 py-3 font-medium">{scheduleJobs[run.job].name}</td>
              <td className="px-4 py-3 capitalize">{run.trigger_type === "schedule" ? "Scheduled" : "Manual"}</td>
              <td className="px-4 py-3"><span className={"rounded-full px-2 py-1 text-xs font-medium " + statusStyle[run.status]}>{statusText[run.status]}</span></td>
              <td className="px-4 py-3">{formatTime(run.queued_at)}</td>
              <td className="px-4 py-3">{formatTime(run.finished_at)}</td>
            </tr>)}</tbody>
          </table></div> : <p className="border-t border-zinc-100 px-4 py-5 text-sm text-zinc-600">No runs recorded{filter === "all" ? "." : " for this job."}</p>}
        </section>

        <nav aria-label="Related automation workflows" className="flex flex-wrap gap-3">
          {[["/automation", "Store CRM & Downloads"], ["/downloads", "Download Queue"], ["/operations", "Import monitoring"], ["/sales-report", "Sales Report"], ["/reports/downloader", "Report Downloader"]]
            .map(([href, label]) => <Link key={href} href={href} className="inline-flex items-center gap-1 rounded-lg border bg-white px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50">{label}<ArrowUpRight size={14} /></Link>)}
        </nav>
      </>}
    </div>
  );
}
