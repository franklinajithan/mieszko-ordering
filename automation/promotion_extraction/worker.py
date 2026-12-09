"""Opt-in promotion worker. Run as a module from the application directory."""
import argparse
import json
import os
import signal
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Event, Thread

import psycopg
from playwright.sync_api import sync_playwright

from automation.promotion_activation import parse_activation
from . import adapter

SHOPS = ("Hounslow", "Streatham", "Gravesend", "Watford", "East Ham", "Hayes", "Perivale")
WORKER_LOCK = 791244130
MAX_WORKERS = 4


def activation(value):
    parsed = parse_activation(value, datetime.now(timezone.utc))
    if parsed.status == "review":
        return "unknown", None, None
    if parsed.start is not None:
        return "dated", parsed.start, parsed.end
    return ("on" if parsed.open_ended else "off"), None, None


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)


def open_run(db, config, scheduled, retry_run, *, shops=SHOPS, worker_limit=MAX_WORKERS):
    with db.transaction():
        current = db.execute("SELECT id FROM promotion_extraction_runs WHERE state='running'").fetchone()
        if current:
            if retry_run:
                raise ValueError("Finish the interrupted run before retrying another run")
            db.execute("UPDATE promotion_extraction_runs SET worker_limit=%s WHERE id=%s", (worker_limit, current[0]))
            return current[0]
        if retry_run:
            previous = db.execute("SELECT id FROM promotion_extraction_runs WHERE id=%s", (retry_run,)).fetchone()
            if not previous:
                raise ValueError("Retry run does not exist")
            if not db.execute(
                "SELECT 1 FROM promotion_extraction_checks WHERE run_id=%s AND state IN ('failed','unverified') LIMIT 1",
                (retry_run,),
            ).fetchone():
                raise ValueError("No failed or unverified checks in that run")
        if scheduled and db.execute(
            """SELECT 1 FROM promotion_extraction_runs WHERE trigger_type='scheduled'
               AND (started_at AT TIME ZONE 'Europe/London')::date=(now() AT TIME ZONE 'Europe/London')::date"""
        ).fetchone():
            return None
        run = db.execute(
            "INSERT INTO promotion_extraction_runs(trigger_type,retry_of,worker_limit) VALUES (%s,%s,%s) RETURNING id",
            ("scheduled" if scheduled else "manual", retry_run, worker_limit),
        ).fetchone()[0]
        for shop in shops:
            position = SHOPS.index(shop) + 1
            db.execute("INSERT INTO promotion_extraction_stores(run_id,position,shop) VALUES (%s,%s,%s)", (run, position, shop))
            if retry_run:
                result = db.execute(
                    """INSERT INTO promotion_extraction_checks(run_id,shop,item_code,barcode,product_name)
                       SELECT %s,shop,item_code,barcode,product_name FROM promotion_extraction_checks
                       WHERE run_id=%s AND shop=%s AND state IN ('failed','unverified')""", (run, retry_run, shop),
                )
            else:
                result = db.execute(
                    """INSERT INTO promotion_extraction_checks(run_id,shop,item_code,barcode,product_name)
                       SELECT %s,%s,upper(s.store_product_code),b.barcode,min(p.name)
                       FROM store_products s JOIN products p ON p.id=s.product_id
                       JOIN product_barcodes b ON b.store_product_id=s.id
                       WHERE s.store_id=%s AND s.is_active AND p.is_active AND b.barcode <> ''
                       GROUP BY upper(s.store_product_code),b.barcode""", (run, shop, config[shop]["store_id"]),
                )
                if not result.rowcount:
                    raise ValueError(f"No active products with barcodes configured for {shop}")
            db.execute("UPDATE promotion_extraction_stores SET planned=%s WHERE run_id=%s AND shop=%s",
                       (result.rowcount, run, shop))
        if retry_run and not db.execute("SELECT 1 FROM promotion_extraction_checks WHERE run_id=%s LIMIT 1", (run,)).fetchone():
            raise ValueError("No retryable checks for the selected stores")
    return run


def save_check(db, check_id, run, shop, state, deals, error):
    with db.transaction():
        changed = db.execute(
            """UPDATE promotion_extraction_checks SET state=%s,attempts=attempts+1,checked_at=now(),
               error=%s,deal_count=%s WHERE id=%s AND run_id=%s AND shop=%s AND state='pending'""",
            (state, error, len(deals), check_id, run, shop),
        )
        if not changed.rowcount:
            return
        for key, name, offer, raw in deals:
            kind, start, end = activation(raw)
            db.execute(
                """INSERT INTO promotion_extraction_observations
                   (check_id,deal_key,name,offer,activation,activation_kind,starts_at,ends_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
                (check_id, key, name, offer, raw, kind, start, end),
            )
        db.execute(
            """UPDATE promotion_extraction_stores SET heartbeat_at=now(),checked=checked+1,
               observed=observed+%s,failed=failed+%s,unverified=unverified+%s,deals=deals+%s
               WHERE run_id=%s AND shop=%s""",
            (int(state == "observed"), int(state == "failed"), int(state == "unverified"), len(deals), run, shop),
        )
        db.execute("UPDATE promotion_extraction_runs SET heartbeat_at=now() WHERE id=%s", (run,))


def scan_store(run, shop, settings, *, stop=None, timeout=20):
    if stop is not None and stop.is_set():
        return
    with connect() as db:
        position = SHOPS.index(shop) + 1
        if not db.execute("SELECT pg_try_advisory_lock(%s,%s)", (WORKER_LOCK, position)).fetchone()[0]:
            raise RuntimeError(f"Another worker holds the {shop} checkpoint lease")
        db.execute(
            """UPDATE promotion_extraction_stores SET state='running',started_at=coalesce(started_at,now()),
               heartbeat_at=now() WHERE run_id=%s AND shop=%s AND state IN ('running','waiting')""", (run, shop),
        )
        with sync_playwright() as playwright:
            browser = None
            try:
                consecutive_failures = 0
                while stop is None or not stop.is_set():
                    pending = db.execute(
                        """SELECT id,barcode FROM promotion_extraction_checks WHERE run_id=%s AND shop=%s
                           AND state='pending' ORDER BY id LIMIT 100""", (run, shop),
                    ).fetchall()
                    if not pending:
                        break
                    if browser is None:
                        browser = playwright.chromium.launch(headless=True)
                        page = browser.new_page()
                        adapter.login(page, settings["url"])
                        adapter.open_promotion(page)
                    for check_id, barcode in pending:
                        if stop is not None and stop.is_set():
                            return
                        try:
                            deals = adapter.extract_deals(page, barcode, timeout, 0, include_id=True)
                        except Exception:
                            save_check(db, check_id, run, shop, "failed", [], "Nebula search or deal detail failed")
                            # Reset the browser for the next check. Do not mask an outage by
                            # marking the remaining catalogue products as checked.
                            browser.close()
                            browser = None
                            consecutive_failures += 1
                            if consecutive_failures >= 3:
                                raise RuntimeError(f"Repeated search failures in {shop}; pending work retained")
                            break
                        # The checked-in adapter cannot bind an empty result to this request.
                        consecutive_failures = 0
                        state = "observed" if deals else "unverified"
                        save_check(db, check_id, run, shop, state, deals, None if deals else "Empty response not verified")
            finally:
                if browser is not None:
                    browser.close()
        if stop is not None and stop.is_set():
            return
        db.execute(
            """UPDATE promotion_extraction_stores SET state=CASE WHEN EXISTS (
                 SELECT 1 FROM promotion_extraction_checks WHERE run_id=%s AND shop=%s AND state IN ('failed','unverified')
               ) THEN 'partial' ELSE 'complete' END, heartbeat_at=now() WHERE run_id=%s AND shop=%s""",
            (run, shop, run, shop),
        )


def scan_all(run, config, *, shops=SHOPS, worker_limit=MAX_WORKERS, stop=None, timeout=20):
    with ThreadPoolExecutor(max_workers=worker_limit) as pool:
        jobs = [pool.submit(scan_store, run, shop, config[shop], stop=stop, timeout=timeout) for shop in shops]
        for job in jobs:
            job.result()



def watch_stop(run, stop, done):
    while not done.wait(2):
        try:
            with connect() as connection:
                row = connection.execute(
                    "SELECT stop_requested FROM promotion_extraction_runs WHERE id=%s", (run,)
                ).fetchone()
                if not row or row[0]:
                    stop.set()
                    return
        except psycopg.Error:
            # Workers also persist their checkpoints. Avoid stopping on one transient polling error.
            continue

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--scheduled", action="store_true")
    parser.add_argument("--retry-run", type=int)
    parser.add_argument("--store", choices=SHOPS, action="append", help="Repeat to select stores for a new run")
    parser.add_argument("--workers", choices=range(1, len(SHOPS) + 1), type=int, default=MAX_WORKERS)
    parser.add_argument("--search-timeout", type=int, default=20)
    parser.add_argument("--mrms-web", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--schedule-status", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    mrms = os.environ.get("MRMS_AUTH_ENFORCE") == "1"
    if (args.mrms_web or args.resume or args.schedule_status) and not mrms:
        parser.error("MRMS mode requires the isolated deployment")
    if not 5 <= args.search_timeout <= 120:
        parser.error("Search timeout must be between 5 and 120 seconds")
    if args.scheduled and args.retry_run:
        parser.error("Scheduled runs cannot be retries")
    if os.environ.get("PROMOTION_EXTRACTION_ENABLED") != "1" or not adapter.LOGIN_CODE:
        parser.error("Explicit activation and the existing Nebula login secret are required")
    config = json.loads(Path(os.environ["PROMOTION_EXTRACTION_CONFIG"]).read_text())
    if set(config) != set(SHOPS) or len({int(v["store_id"]) for v in config.values()}) != len(SHOPS):
        parser.error("Configure exactly seven distinct store IDs")
    for v in config.values():
        v["store_id"] = int(v["store_id"])
        if v["store_id"] < 1 or not v["url"].startswith(("https://", "http://")):
            parser.error("Invalid store configuration")
    stop = Event()
    for signum in (signal.SIGTERM, signal.SIGINT):
        signal.signal(signum, lambda *_: stop.set())
    shops = tuple(shop for shop in SHOPS if not args.store or shop in args.store)
    with connect() as db:
        if mrms and db.execute("SELECT current_database()").fetchone()[0] != "mieszko_mrms_v2":
            parser.error("MRMS promotion worker requires the isolated database")
        if not db.execute("SELECT pg_try_advisory_lock(%s)", (WORKER_LOCK,)).fetchone()[0]:
            print("busy" if args.mrms_web else "Promotion extraction already running", flush=True)
            return 75 if args.schedule_status else None
        if mrms:
            current = db.execute(
                "SELECT id, stop_requested FROM promotion_extraction_runs WHERE state='running'"
            ).fetchone()
            if args.resume and not current:
                return
            if current and ((current[1] or args.mrms_web) and not args.resume):
                print("busy" if args.mrms_web else "Extraction is paused", flush=True)
                return 75 if args.schedule_status else None
            if current and args.resume:
                db.execute("UPDATE promotion_extraction_runs SET stop_requested=false WHERE id=%s", (current[0],))
        run = open_run(db, config, args.scheduled, args.retry_run, shops=shops, worker_limit=args.workers)
        if run is None:
            return 75 if args.schedule_status else None
        if args.mrms_web:
            print("ready", flush=True)
        run_shops = tuple(row[0] for row in db.execute(
            "SELECT shop FROM promotion_extraction_stores WHERE run_id=%s ORDER BY position", (run,),
        ))
        done = Event()
        if mrms:
            Thread(target=watch_stop, args=(run, stop, done), daemon=True).start()
        try:
            scan_all(run, config, shops=run_shops, worker_limit=args.workers, stop=stop, timeout=args.search_timeout)
        finally:
            done.set()
        if stop.is_set():
            print("Promotion extraction stopped; pending checks are available to resume")
            return 75 if args.schedule_status else None
        db.execute(
            """UPDATE promotion_extraction_runs SET finished_at=now(), state=CASE WHEN EXISTS (
                 SELECT 1 FROM promotion_extraction_stores WHERE run_id=%s AND state='partial'
               ) THEN 'partial' ELSE 'complete' END WHERE id=%s""", (run, run),
        )


if __name__ == "__main__":
    raise SystemExit(main())
