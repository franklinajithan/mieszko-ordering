#!/usr/bin/env bash
# Read-only. Do not print command lines, dotenv contents, unit files or proxy directives.
set -euo pipefail
export LC_ALL=C GIT_OPTIONAL_LOCKS=0

baseline=832fc79be2147a65a095a95dda2b45b759ed0000
web_unit=mieszko-weekly-wastage-web.service
app=/home/backend/mieszko-weekly-wastage
if command -v systemctl >/dev/null; then
  working_directory=$(systemctl show "$web_unit" -p WorkingDirectory --value 2>/dev/null || true)
  if [[ "$working_directory" == /* && -d "$working_directory" ]]; then
    app=$working_directory
  fi
fi
app=${1:-$app}
cd -- "$app"
app=$(pwd -P)
printf 'Application directory: %s\n' "$app"

section() { printf '\n[%s]\n' "$1"; }

section 'Git and release compatibility'
if [[ "$(git rev-parse --show-toplevel 2>/dev/null || true)" == "$app" ]]; then
  git rev-parse --verify HEAD 2>/dev/null || printf 'No commits in checkout.\n'
  git symbolic-ref --short -q HEAD || printf 'Detached HEAD\n'
  # Exclude ignored paths and suppress unrelated untracked filenames.
  git status --porcelain=v1 --untracked-files=no
  printf 'Untracked paths outside ignored files: '
  git ls-files --others --exclude-standard -z | tr -cd '\000' | wc -c
  if git cat-file -e "$baseline^{commit}" 2>/dev/null; then
    if git merge-base --is-ancestor HEAD "$baseline"; then
      printf 'Checked-out commit is already included in the integration baseline.\n'
    else
      printf 'Review production-only commits before release.\n'
      git diff --name-status --no-renames "$baseline...HEAD" -- 2>/dev/null ||
        printf 'No common history available locally.\n'
    fi
  else
    printf 'Integration baseline absent from local Git objects. Ancestry unverified.\n'
  fi
else
  printf 'Application is not the root of a Git checkout.\n'
fi

section 'Routes and migrations'
for path in src/app app migrations drizzle; do
  if [[ -d "$path" ]]; then
    find "$path" -type f \( -name 'page.tsx' -o -name 'page.js' -o -name 'route.ts' -o -name 'route.js' -o -name '*.sql' \) -print
  fi
done
[[ ! -f schema.sql ]] || printf 'schema.sql\n'

section 'Runtime and installed dependency versions'
if command -v node >/dev/null; then
  node --version
  node <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
if (!fs.existsSync('package.json')) process.exit(0);
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
for (const name of Object.keys(dependencies).sort()) {
  if (!/^(@[\w.-]+\/)?[\w.-]+$/.test(name)) continue;
  let version = 'missing or unavailable';
  try {
    const metadata = JSON.parse(fs.readFileSync(path.join('node_modules', name, 'package.json'), 'utf8'));
    if (/^\d+\.\d+\.\d+([\w.+-]*)$/.test(metadata.version)) version = metadata.version;
  } catch {}
  console.log(name, version);
}
NODE
fi
if command -v python3 >/dev/null; then
  python3 --version
  for interpreter in "$(command -v python3)" .venv/bin/python automation/.venv/bin/python; do
    [[ -x "$interpreter" ]] || continue
    printf 'Python distributions for %s\n' "$interpreter"
    "$interpreter" - <<'PY'
import importlib.metadata as metadata
import re

packages = set()
for distribution in metadata.distributions():
    name = distribution.metadata.get("Name", "")
    version = distribution.version
    if version and re.fullmatch(r"[a-zA-Z0-9_.-]+", name) and re.fullmatch(r"[0-9][a-zA-Z0-9_.+!-]*", version):
        packages.add((name, version))
for name, version in sorted(packages, key=lambda package: package[0].lower()):
    print(name, version)
PY
  done
fi

section 'PostgreSQL structure'
# Use local libpq defaults or an operator-configured local PG service. Never pass a DSN as an argument.
if command -v psql >/dev/null; then
  if ! PGCONNECT_TIMEOUT=4 PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=5000' \
    psql -X --no-password -v ON_ERROR_STOP=1 -P pager=off 2>/dev/null <<'SQL'
SELECT current_setting('server_version') AS server_version;
SELECT table_schema, table_name, ordinal_position, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
  AND table_schema NOT LIKE 'pg_temp_%'
ORDER BY table_schema, table_name, ordinal_position;
SELECT table_schema, table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY table_schema, table_name, constraint_name;
SELECT schemaname, tablename, indexname FROM pg_indexes
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY schemaname, tablename, indexname;
SQL
  then
    printf 'Schema unavailable with current local libpq access.\n'
  fi
else
  printf 'PostgreSQL client unavailable.\n'
fi

section 'Systemd and scheduled jobs'
if command -v systemctl >/dev/null; then
  for scope in system user; do
    options=(--no-pager --plain)
    [[ "$scope" != user ]] || options+=(--user)
    printf '%s units\n' "$scope"
    systemctl "${options[@]}" list-unit-files 'mieszko*' 'nginx.service' 'caddy.service' 'apache2.service' 2>/dev/null || true
    systemctl "${options[@]}" list-units --all 'mieszko*' 'nginx.service' 'caddy.service' 'apache2.service' 2>/dev/null |
      awk '$1 ~ /\.(service|timer|socket)$/ { print $1, $2, $3, $4 }' || true
    systemctl "${options[@]}" list-timers --all 'mieszko*' 2>/dev/null || true
  done
fi
if command -v crontab >/dev/null; then
  crontab -l 2>/dev/null |
    awk '!/^[[:space:]]*(#|$)/ && !/^[[:space:]]*[A-Za-z_][A-Za-z_0-9]*[[:space:]]*=/ { count++ }
      END { print "Current account crontab entries (commands withheld):", count+0 }' || true
fi

section 'Worker process candidates and listening TCP ports'
ps -eo pid=,ppid=,comm= | awk '$3 ~ /^(python[0-9.]*|node|next-server|chromium|chrome|mieszko.*)$/'
if command -v ss >/dev/null; then ss -ltnH 2>/dev/null | awk '{ print $4 }' || printf 'Listening port inventory unavailable.\n'; fi

section 'Reverse proxy configuration locations'
# Enumerate enabled configuration filenames only. Config values may contain credentials.
for path in /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/apache2/sites-enabled /etc/caddy; do
  if [[ -d "$path" ]]; then find "$path" -maxdepth 1 \( -type f -o -type l \) -print; fi
done

section 'Disk and memory'
df -h -- "$app"
if command -v free >/dev/null; then free -h; fi

section 'Persistent storage and backup directory candidates'
for root in "$app" "$HOME" /var/backups /var/lib/mieszko; do
  [[ -d "$root" ]] || continue
  find "$root" -maxdepth 2 \
    \( -name node_modules -o -name .git -o -name .next -o -name .cache \) -prune -o \
    \( -type d -o -type l \) \
    \( -iname '*backup*' -o -iname '*image*' -o -iname '*checkpoint*' -o -iname '*archive*' -o -iname '*upload*' -o -iname '*deploy*' \) -print 2>/dev/null || true
done | sort -u
