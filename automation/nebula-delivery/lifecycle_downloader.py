"""Wrap the office's private downloader without copying its credentials/config."""
import csv
import importlib.util
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

# Only exact text under a real Status column belonging to the selected row
# is accepted. A missing/ambiguous or icon-only status is Unknown.
STATUS_JS = r"""el => {
  const row = el.closest('tr,[role=row],.jqgrow,.slick-row,.jqx-grid-row');
  if (!row) return 'Unknown';
  const container = row.closest('[role=grid],.ui-jqgrid,.slickgrid-container,.jqx-grid') || row.closest('table');
  if (!container) return 'Unknown';
  const bounds = e => e.getBoundingClientRect();
  const visible = e => bounds(e).width > 0 && bounds(e).height > 0;
  const headers = [...container.querySelectorAll('th,[role=columnheader],.slick-header-column,.jqx-grid-column-header')]
    .filter(e => visible(e) && /^status$/i.test(e.innerText.trim()));
  const cells = [...row.querySelectorAll('td,[role=gridcell],.slick-cell,.jqx-grid-cell')];
  const matches = new Set();
  for (const h of headers) {
    const b = bounds(h), x = b.left + b.width/2;
    for (const c of cells) {
      const p = bounds(c);
      if (!visible(c) || p.left > x || p.right < x) continue;
      for (const node of [c,...c.querySelectorAll('[title],[aria-label]')]) {
        for (const raw of [node.innerText, node.getAttribute('title'),node.getAttribute('aria-label')]) {
          const v = (raw||'').trim().toLowerCase();
          if (['open','closed','suspended','cancelled','delete','deleted'].includes(v))
            matches.add(v === 'delete' ? 'deleted' : v);
        }
      }
    }
  }
  if (matches.size !== 1) return 'Unknown';
  const v = [...matches][0]; return v[0].toUpperCase()+v.slice(1);
}"""

STATUSES = ("Open", "Suspended", "Closed", "Cancelled", "Delete")

def main():
    source = Path(sys.argv.pop(1)).resolve()
    sys.path.insert(0, str(source.parent))
    spec = importlib.util.spec_from_file_location("office_delivery_downloader", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    output = Path(sys.argv[sys.argv.index("--output")+1]).resolve()
    request = json.loads((output.parent / "request.json").read_text(encoding="utf-8"))
    closed = request.get("closedByStore", {})
    store_ids = request.get("storeIds", {})
    dry_run = bool(request.get("dryRun"))
    def hold_path(store, delivery):
        # The worker already runs under its private job directory and lock.
        # Match exact numeric delivery number and the server-assigned store ID.
        store_id = store_ids.get(store)
        if not isinstance(store_id, int) or isinstance(store_id, bool) or store_id < 1 or not re.fullmatch(r"[0-9]{1,20}", delivery):
            raise RuntimeError("Cannot verify source observation identity.")
        return output.parent.parent.parent / "lifecycle-holds" / str(store_id) / (delivery + ".json")

    def observed_time(value):
        return datetime.fromisoformat(value.replace("Z", "+00:00"))

    def current_archive(reuse, hold):
        if not reuse or not reuse.get("verifiedAt"):
            return False
        try:
            data = json.loads(hold.read_text())
            observed, verified = observed_time(data["observed_at"]), observed_time(reuse["verifiedAt"])
            return observed < verified or (observed == verified and data.get("lifecycle") == "Closed"
                                           and bool(data.get("job_id")) and data.get("job_id") == reuse.get("verifiedJob"))
        except FileNotFoundError:
            return True
        except (ValueError, OSError, KeyError, TypeError):
            return False

    def persist_hold(hold, observed, lifecycle):
        hold.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        tmp = hold.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump({"observed_at": observed, "lifecycle": lifecycle, "job_id": output.parent.name}, f)
            f.flush()
            os.fsync(f.fileno())
        tmp.replace(hold)
        # Ensure the atomic rename survives an interrupted detail download.
        fd = os.open(hold.parent, os.O_RDONLY)
        try: os.fsync(fd)
        finally: os.close(fd)

    seen = {}
    phases = {}
    phase = "Open"
    missing_count = 0
    current_settings = {}
    original_click = module.click_view_delivery
    original_detail = module.download_detail
    original_dropdown = module.dropdown
    original_preserved = module.filters_preserved
    original_run_store = module.run_store

    def status_controls(frame, settings, change):
        button = module.selector_override(frame, settings, "status_control")
        if not button:
            button = module.near_label(frame, "Status", "button.ui-multiselect, [role=combobox]")
        button.click()
        try:
            all_controls = {}
            for name in STATUSES:
                pattern = module.exact_text(name)
                checks = [x for x in module.visible(frame.get_by_label(pattern)) if x.evaluate("(e)=>e.type==='checkbox'")]
                if len(checks) != 1:
                    checks = []
                    for candidate in module.visible(frame.locator("label").filter(has_text=pattern)):
                        inputs = candidate.locator("input[type=checkbox]")
                        if inputs.count() == 1 and inputs.is_visible():
                            checks.append(inputs)
                if len(checks) != 1:
                    raise RuntimeError("Cannot verify exact " + name + " status filter.")
                all_controls[name] = checks[0]
            if change:
                for name, checkbox in all_controls.items():
                    if checkbox.is_checked() != (name == phase):
                        checkbox.set_checked(name == phase)
            valid = all(c.is_checked() == (name == phase) for name, c in all_controls.items())
            if change and not valid:
                raise RuntimeError("Single lifecycle filter did not persist.")
            return valid
        finally:
            button.click()

    def dropdown(frame, settings, key, label, labels):
        if label != "Status":
            return original_dropdown(frame, settings, key, label, labels)
        status_controls(frame, settings, True)

    def preserved(frame, start, end, expected_suppliers):
        try:
            return original_preserved(frame,start,end,expected_suppliers) and status_controls(frame,current_settings,False)
        except Exception:
            return False

    def click(page, frame, settings, delivery_id, store):
        if not status_controls(frame, settings, False):
            raise RuntimeError("Selected lifecycle filter changed before opening delivery.")
        controls = [c for c in module.list_controls(frame, settings) if module.row_id(c, settings) == delivery_id]
        if len(controls) != 1:
            raise RuntimeError("Cannot verify the delivery row.")
        direct = "Unknown"
        try:
            direct = controls[0].evaluate(STATUS_JS)
        except Exception:
            pass
        key = (store, delivery_id)
        earlier = phases.get(key)
        lifecycle = phase if direct in ("Unknown",phase) and (not earlier or earlier == phase) else "Unknown"
        phases[key] = phase
        reuse = closed.get(store, {}).get(delivery_id) if lifecycle == "Closed" and not earlier else None
        observed = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        if not dry_run:
            hold = hold_path(store, delivery_id)
            if reuse and not current_archive(reuse, hold):
                reuse = None
            if not reuse:
                persist_hold(hold, observed, lifecycle)
        seen[key] = (lifecycle, observed, reuse)
        if reuse:
            module.progress(store, "Delivery "+delivery_id+": already archived Closed; no detail or Excel download.")
            return
        return original_click(page, frame, settings, delivery_id, store)

    def detail(page,settings,store,delivery_id,start,end,out,log,dry,suppliers=None):
        reuse = seen.get((store,delivery_id), ("Unknown","",None))[2]
        if reuse:
            module.log_record(log,store,delivery_id,"ARCHIVED_CLOSED","Already saved; no repeat download",
                supplier=reuse["supplier"],delivery_date=reuse["date"],dispatch=reuse["dispatch"])
            return
        return original_detail(page,settings,store,delivery_id,start,end,out,log,dry,suppliers)

    def append(path, record):
        nonlocal missing_count
        if record["status"] == "NOT_FOUND":
            missing_count += 1
            return # aggregate across all three independently filtered searches
        lifecycle, observed, _ = seen.get((record["store"],record["delivery_no"]), ("Unknown","",None))
        record = {**record, "lifecycle": lifecycle, "observed_at": observed}
        fields = ["store","supplier","delivery_date","delivery_no","dispatch_no","status","file","message","lifecycle","observed_at"]
        exists = path.exists()
        with path.open("a", encoding="utf-8", newline="") as fp:
            writer = csv.DictWriter(fp, fieldnames=fields)
            if not exists: writer.writeheader()
            writer.writerow(record)

    def run_store(browser,store,settings,start,end,suppliers,ids,out,log,dry,limit):
        nonlocal phase, missing_count, current_settings
        current_settings = settings
        failures = 0
        for phase in ("Open","Suspended","Closed"):
            missing_count = 0
            module.progress(store, "Verified lifecycle search: "+phase)
            phase_dir = out / phase.lower()
            phase_dir.mkdir(parents=True,exist_ok=True)
            failures += max(0, original_run_store(browser,store,settings,start,end,suppliers,ids,phase_dir,log,dry,limit)-missing_count)
        absent = ids-{d for (s,d) in seen if s==store}
        if absent:
            module.log_record(log,store,status="NOT_FOUND_ALL",message=", ".join(sorted(absent)))
            failures += 1
        return failures

    module.dropdown = dropdown
    module.filters_preserved = preserved
    module.click_view_delivery = click
    module.download_detail = detail
    module.append_log = append
    module.run_store = run_store
    return module.main()

if __name__ == "__main__":
    sys.exit(main())
