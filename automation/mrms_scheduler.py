"""Dispatch the fixed MRMS job catalogue from its isolated database."""
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
from threading import Event

import psycopg

from .linux_worker import runtime_environment

APP = Path(__file__).resolve().parents[1]
ARCHIVE = APP.parent / ".mieszko-mrms-automation" / "weekly-wastage"
LOCK = 42751120
LEGACY_TIMERS = {
    "crm": "mieszko-mrms-movement-enqueue.timer",
    "promotions": "mieszko-mrms-promotion-extraction.timer",
    "weekly-wastage": "mieszko-mrms-weekly-wastage.timer",
}
JOBS = {
    "crm": ([str(APP / "automation/linux_worker.py"), "--enqueue-yesterday", "--enqueue-only"], 1800),
    "promotions": (["-m", "automation.promotion_extraction.worker", "--schedule-status"], 36 * 3600),
    "weekly-wastage": ([str(APP / "automation/weekly_wastage_job.py"), "--output", str(ARCHIVE)], 18 * 3600),
}


def configured_jobs(env):
    selected = set(env.get("MRMS_SCHEDULER_JOBS", "").split(",")) - {""}
    if not selected or selected - JOBS.keys():
        raise ValueError("Configure the MRMS scheduler job list")
    if "promotions" in selected and (
        env.get("PROMOTION_EXTRACTION_ENABLED") != "1"
        or not env.get("NEBULA_LOGIN_CODE")
        or not Path(env.get("PROMOTION_EXTRACTION_CONFIG", "")).is_file()
    ):
        raise ValueError("The MRMS promotion worker environment is incomplete")
    if "weekly-wastage" in selected and (ARCHIVE.resolve() != ARCHIVE or not ARCHIVE.is_dir()):
        raise ValueError("Create the private MRMS weekly wastage archive")
    for job in sorted(selected):
        result = subprocess.run(["systemctl", "is-active", LEGACY_TIMERS[job]],
                                capture_output=True, text=True, timeout=5)
        if result.returncode not in (3, 4) or result.stdout.strip() not in ("inactive", "failed", "unknown"):
            raise ValueError(f"Disable the legacy MRMS timer {LEGACY_TIMERS[job]} before enabling the control centre")
    return sorted(selected)


def enqueue_due(db, jobs):
    with db.transaction():
        due = db.execute("""
            SELECT s.job, (now() AT TIME ZONE 'Europe/London')::date AS day
            FROM mrms_schedules s
            WHERE s.enabled AND s.job=ANY(%s)
              AND (s.last_slot IS NULL OR s.last_slot < (now() AT TIME ZONE 'Europe/London')::date)
              AND (s.weekday IS NULL OR s.weekday=extract(isodow FROM now() AT TIME ZONE 'Europe/London'))
              AND (((now() AT TIME ZONE 'Europe/London')::date+s.london_time)
                   AT TIME ZONE 'Europe/London') BETWEEN s.changed_at AND now()
            FOR UPDATE OF s SKIP LOCKED
        """, (jobs,)).fetchall()
        for job, day in due:
            queued = db.execute("""
                INSERT INTO mrms_schedule_runs (job, trigger_type) VALUES (%s,'schedule')
                ON CONFLICT DO NOTHING RETURNING id
            """, (job,)).fetchone()
            if queued:
                db.execute("UPDATE mrms_schedules SET last_slot=%s WHERE job=%s", (day, job))


def claim(db, jobs):
    return db.execute("""
        UPDATE mrms_schedule_runs SET status='running', started_at=now()
        WHERE id IN (
            SELECT id FROM mrms_schedule_runs
            WHERE status='queued' AND job=ANY(%s)
            FOR UPDATE SKIP LOCKED
        ) RETURNING id, job, trigger_type
    """, (jobs,)).fetchall()


def finish(db, run, status):
    db.execute("""
        UPDATE mrms_schedule_runs SET status=%s, finished_at=now()
        WHERE id=%s AND status='running'
    """, (status, run))


def signal_worker(process, signum):
    try:
        os.killpg(process.pid, signum)
    except ProcessLookupError:
        pass


def dispatch(db, env, jobs, stop):
    running = {}
    db.execute("""
        UPDATE mrms_schedule_runs SET status='interrupted', finished_at=now()
        WHERE status='running'
    """)
    try:
        while not stop.is_set():
            db.execute("""
                INSERT INTO mrms_scheduler_status (id, heartbeat_at, jobs) VALUES (true,now(),%s)
                ON CONFLICT (id) DO UPDATE SET heartbeat_at=EXCLUDED.heartbeat_at, jobs=EXCLUDED.jobs
            """, (jobs,))
            for run, (process, deadline, terminated) in list(running.items()):
                result = process.poll()
                if result is not None:
                    finish(db, run, "succeeded" if result == 0 and not terminated else "skipped" if result == 75 else "failed")
                    del running[run]
                elif time.monotonic() >= deadline:
                    if terminated:
                        signal_worker(process, signal.SIGKILL)
                    else:
                        signal_worker(process, signal.SIGTERM)
                        running[run] = (process, time.monotonic() + 60, True)
            enqueue_due(db, jobs)
            for run, job, trigger in claim(db, jobs):
                args, timeout = JOBS[job]
                if job == "promotions":
                    args = [*args, "--scheduled" if trigger == "schedule" else "--mrms-web"]
                try:
                    process = subprocess.Popen([sys.executable, *args], cwd=APP, env=env, start_new_session=True)
                except OSError:
                    finish(db, run, "failed")
                    continue
                running[run] = (process, time.monotonic() + timeout, False)
            stop.wait(10)
    finally:
        for process, _, _ in running.values():
            if process.poll() is None:
                signal_worker(process, signal.SIGTERM)
        for run, (process, _, _) in running.items():
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                signal_worker(process, signal.SIGKILL)
                process.wait()
            finish(db, run, "interrupted")
        db.execute("DELETE FROM mrms_scheduler_status WHERE id")


def main():
    try:
        env = runtime_environment(APP, {**os.environ, "MRMS_AUTH_ENFORCE": "1"})
        jobs = configured_jobs(env)
        stop = Event()
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, lambda *_: stop.set())
        with psycopg.connect(env["DATABASE_URL"], autocommit=True, connect_timeout=10) as db:
            if db.execute("SELECT current_database()").fetchone()[0] != "mieszko_mrms_v2":
                raise ValueError("The MRMS scheduler requires the isolated database")
            if not db.execute("SELECT pg_try_advisory_lock(%s)", (LOCK,)).fetchone()[0]:
                raise ValueError("Another MRMS scheduler owns the database lock")
            dispatch(db, env, jobs, stop)
    except (OSError, ValueError, subprocess.SubprocessError, psycopg.Error) as error:
        print(str(error) if isinstance(error, ValueError) else "MRMS scheduler could not access its runtime or database.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
