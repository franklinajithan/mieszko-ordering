"""Verify the staged release covers the installed MRMS application."""
import hashlib
import json
import os
import re
import sys
from pathlib import Path

OFFICE_ROUTES = (
    'adm-order/history/page.tsx',
    'adm-order/page.tsx',
    'api/active-promotions/progress/route.ts',
    'api/active-promotions/retry/route.ts',
    'api/active-promotions/route.ts',
    'api/adm-order/pdf/route.ts',
    'api/adm-order/route.ts',
    'api/adm-order/workbook/route.ts',
    'api/promotion-bulk-data/route.ts',
    'api/reports/downloader/[id]/route.ts',
    'api/reports/downloader/[id]/zip/route.ts',
    'api/reports/downloader/route.ts',
    'api/sales-report/[date]/route.ts',
    'api/sales-report/route.ts',
    'api/sales-report/run/route.ts',
    'api/scheduled-activity/till-receive/manual/route.ts',
    'api/scheduled-activity/till-receive/route.ts',
    'api/scheduled-activity/till-receive/schedule/route.ts',
    'promotion-bulk-data/page.tsx',
    'reports/downloader/page.tsx',
    'sales-report/page.tsx',
    'scheduled-activity/page.tsx',
)

SOURCE_ROOTS = {'src', 'app', 'pages', 'public', 'sql', 'migrations', 'scripts', 'automation'}
LOCAL_AUTOMATION_DIRS = {'downloads', 'systemd.local', '__pycache__'}
BUILD_CONFIG = re.compile(
    r'^(?:(?:next|drizzle|postcss|tailwind)\.config|middleware|proxy|instrumentation(?:-client)?)\.[^.]+$'
    r'|^(?:package(?:-lock)?\.json|tsconfig(?:\.[^/]+)?\.json|jsconfig\.json|schema\.sql)$'
)


def source_paths(root):
    for entry in sorted(root.iterdir()):
        if BUILD_CONFIG.fullmatch(entry.name):
            yield entry
        if entry.name not in SOURCE_ROOTS:
            continue
        if entry.is_symlink() or not entry.is_dir():
            yield entry
            continue
        for current, dirs, files in os.walk(entry, followlinks=False):
            parent = Path(current)
            for name in sorted(dirs):
                if entry.name == 'automation' and (name.startswith('.') or name in LOCAL_AUTOMATION_DIRS):
                    continue
                if (parent / name).is_symlink():
                    yield parent / name
            dirs[:] = sorted(name for name in dirs if not (parent / name).is_symlink()
                             and (entry.name != 'automation' or
                                  not (name.startswith('.') or name in LOCAL_AUTOMATION_DIRS)))
            for name in sorted(files):
                # Automation runtime settings remain in their existing installation and service.
                if entry.name == 'automation' and (name.startswith('.') or '.local.' in name):
                    continue
                yield parent / name


def sha256(path):
    if path.is_symlink() or not path.is_file():
        return None
    with path.open('rb') as source:
        digest = hashlib.sha256()
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def check(installed, release):
    manifest = release / 'deploy/mrms-office-review.json'
    review = json.loads(manifest.read_text()) if manifest.is_file() else {}
    reviewed = review.get('files', {})
    disabled_worker_source = 'src/services/office-report-worker.ts'
    if not isinstance(reviewed, dict):
        raise SystemExit('The office review manifest must map paths to reviewed digests.')

    errors = []
    stale_reviews = set(reviewed)
    for route in OFFICE_ROUTES:
        if not (release / 'src/app' / route).is_file():
            errors.append(f'Missing required office route: src/app/{route}')
    for local in source_paths(installed):
        path = local.relative_to(installed).as_posix()
        if local.is_symlink() or not local.is_file():
            errors.append(f'Installed source needs manual review (symlink or special file): {path}')
            continue
        old_hash, new_hash = sha256(local), sha256(release / path)
        expected = reviewed.get(path, {})
        hashes_match = expected == {'installed_sha256': old_hash, 'release_sha256': new_hash}
        # The exporter withheld this login field. Keep the verified release component,
        # with the installed file retained in the untouched application backup.
        login_field_replaced = (path == 'src/app/login/password-input.tsx' and new_hash and
                                expected == {'release_sha256': new_hash, 'verified_replacement': True})
        worker_removed = path == disabled_worker_source and not (release / path).exists()
        if login_field_replaced or (hashes_match and (new_hash or worker_removed)):
            stale_reviews.discard(path)
        elif old_hash != new_hash:
            errors.append(f'No reviewed merge for installed file: {path}')
    for path in sorted(stale_reviews):
        errors.append(f'Office review entry no longer matches this installation and release: {path}')
    if errors:
        raise SystemExit('MRMS compatibility blocked:\n' + '\n'.join(errors))


if __name__ == '__main__':
    if sys.argv[1:] == ['probes']:
        for route in OFFICE_ROUTES:
            path, file = route.rsplit('/', 1)
            path = path.replace('[id]', '123').replace('[date]', '2026-12-03')
            print(f'{401 if file == "route.ts" else 303} /{path}')
    else:
        check(Path(sys.argv[1]), Path(sys.argv[2]))
