"""Wrap the office's private downloader without copying its credentials/config."""
import csv
import importlib.util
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

def main():
    source = Path(sys.argv.pop(1)).resolve()
    sys.path.insert(0, str(source.parent))
    spec = importlib.util.spec_from_file_location("office_delivery_downloader", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    seen = {}
    original = module.click_view_delivery

    def click(page, frame, settings, delivery_id, store):
        # Record only from the exact independently identified View Delivery row.
        status = "Unknown"
        try:
            controls = [c for c in module.list_controls(frame, settings)
                        if module.row_id(c, settings) == delivery_id]
            if len(controls) == 1:
                status = controls[0].evaluate(STATUS_JS)
        except Exception:
            pass
        seen[(store, delivery_id)] = (status, datetime.now(timezone.utc).isoformat())
        return original(page, frame, settings, delivery_id, store)

    def append(path, record):
        lifecycle, observed = seen.get((record["store"],record["delivery_no"]), ("Unknown",""))
        record = {**record, "lifecycle": lifecycle, "observed_at": observed}
        fields = ["store","supplier","delivery_date","delivery_no","dispatch_no","status","file","message","lifecycle","observed_at"]
        exists = path.exists()
        with path.open("a", encoding="utf-8", newline="") as fp:
            writer = csv.DictWriter(fp, fieldnames=fields)
            if not exists: writer.writeheader()
            writer.writerow(record)

    module.click_view_delivery = click
    module.append_log = append
    return module.main()

if __name__ == "__main__":
    sys.exit(main())
