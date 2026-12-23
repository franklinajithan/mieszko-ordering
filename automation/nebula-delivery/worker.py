"""Private on-host Nebula worker. No MRMS or Nebula write credentials are exposed to jobs."""
import csv
import fcntl
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from datetime import date, timedelta

HERE = Path(__file__).resolve().parent
def write(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value), encoding="utf-8")
    tmp.replace(path)

def run(root, job):
    spec = json.loads((job / "request.json").read_text())
    config = json.loads((root / "stores.json").read_text())
    catalogue = {s["name"] for s in json.loads((root / "suppliers.json").read_text())}
    stores = spec["stores"]
    suppliers = spec["suppliers"]
    start, end = date.fromisoformat(spec["start"]), date.fromisoformat(spec["end"])
    if not stores or len(stores) > 7 or any(s not in config for s in stores):
        raise ValueError("invalid shops")
    if len(suppliers) > len(catalogue) or any(s not in catalogue for s in suppliers):
        raise ValueError("invalid suppliers")
    if end < start or end - start > timedelta(days=30):
        raise ValueError("invalid dates")
    output = job / "Deliveries"
    args = [sys.executable, str(HERE / "lifecycle_downloader.py"), str(root / "delivery_downloader.py"), "--config", str(root / "stores.json"),
            "--headless", "--start", start.isoformat(), "--end", end.isoformat(), "--output", str(output)]
    for s in stores: args.extend(["--store", s])
    for s in suppliers: args.extend(["--supplier", s])
    if spec.get("dryRun"): args.append("--dry-run")
    for d in spec.get("deliveryIds", []):
        if not re.fullmatch(r"[0-9]{1,20}", d): raise ValueError("invalid delivery id")
        args.extend(["--delivery-id", d])
    env = dict(os.environ)
    env["NEBULA_PASSWORD"] = (root / "nebula-password").read_text().rstrip("\r\n")
    if not env["NEBULA_PASSWORD"]: raise ValueError("empty credential")
    write(job / "state.json", {"status":"running"})
    with (job / "worker.log").open("w") as log:
        try:
            result = subprocess.run(args, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=7200)
            status = "completed" if result.returncode == 0 else "partial"
        except subprocess.TimeoutExpired:
            status = "partial"
    write(job / "state.json", {"status":status})

def main():
    os.umask(0o077)
    root = Path(sys.argv[1]).resolve()
    jobs = root / "jobs"
    jobs.mkdir(mode=0o700, exist_ok=True)
    with (root / "worker.lock").open("a") as lock:
        try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError: return
        for job in sorted(jobs.iterdir()):
            if not job.is_dir() or not re.fullmatch(r"[a-f0-9]{32}",job.name): continue
            if not (job / "request.json").is_file(): continue
            state = json.loads((job / "state.json").read_text()) if (job / "state.json").exists() else {}
            if state.get("status") == "running":
                write(job / "state.json", {"status":"interrupted"})
                continue
            if state.get("status") != "queued": continue
            try: run(root, job)
            except Exception:
                write(job / "state.json", {"status":"failed"})
            return
if __name__ == "__main__":
    main()
