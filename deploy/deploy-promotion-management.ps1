# Windows PowerShell 5.1+ with OpenSSH. Inspect mode makes no server changes.
param(
    [ValidateSet('Inspect', 'Deploy', 'Rollback')]
    [string]$Mode = 'Inspect',
    [ValidatePattern('^(/[A-Za-z0-9_./-]+)?\z')]
    [string]$DatabaseEnvironmentFile = ''
)

$ErrorActionPreference = 'Stop'
$TargetHost = 'backend@192.168.128.139'
$RemoteScript = @'
set -Eeuo pipefail
umask 077

app=/home/backend/mieszko-weekly-wastage
web=mieszko-weekly-wastage-web.service
worker=mieszko-promotion-sync.service
timer=mieszko-promotion-sync.timer
branch=feat/promotion-management
poster_base=167fed5c2c055b528216b6d075c66e0b3f819ccf
production_base=dd9d83c3c6c2c01aa594891b75ead57143af52da
mode=$1
env_file=${2:-}
cd "$app"
test "$(id -un)" = backend
test "$(git rev-parse --show-toplevel)" = "$app"
for program in git systemctl; do command -v "$program" >/dev/null; done
working_directory=$(systemctl --no-pager show "$web" -p WorkingDirectory --value)
if [ -n "$working_directory" ] && [ "$working_directory" != "$app" ]; then
  echo "Web service WorkingDirectory differs from the application path." >&2
  exit 1
fi

inspect() {
  git log -1 --format='Production HEAD %h %s'
  git status --short --branch
  systemctl --no-pager show "$web" "$worker" "$timer" -p Id -p LoadState -p ActiveState -p SubState
  systemctl --no-pager list-timers --all "$timer"
  for candidate in automation/nebula_promotion_sync.py automation/Nebula_Promotion_Multiple_Deals.py; do
    if [ -f "$candidate" ]; then sha256sum "$candidate"; fi
  done
}
inspect
if [ "$mode" = Inspect ]; then exit 0; fi

for program in flock sudo curl; do command -v "$program" >/dev/null; done
root=/home/backend/.mieszko-promotion-deploy
mkdir -p "$root"
exec 9>"$root/deploy.lock"
flock -n 9 || { echo "Another promotion deployment is running." >&2; exit 1; }
sysctl=$(command -v systemctl)
for action in stop start; do
  sudo -n -l "$sysctl" "$action" "$web" >/dev/null
done
service() { sudo -n "$sysctl" "$@" "$web"; }
health() {
  for attempt in {1..30}; do
    if curl --fail --silent --max-time 3 http://127.0.0.1:3100/setup >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}

db_release() {
  # Read Next's existing production environment or an explicitly supplied local env file.
  # Pass PG credentials through the child environment, never command arguments or logs.
  node - "$1" "$env_file" "$app" "$2" <<'NODE'
const { readFileSync, openSync, closeSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { loadEnvConfig } = require('@next/env');
const { parse } = require('dotenv');
const [dir, envFile, app, action] = process.argv.slice(2);
loadEnvConfig(app, false);
const url = (envFile ? parse(readFileSync(envFile)).DATABASE_URL : process.env.DATABASE_URL);
if (!url) throw new Error('DATABASE_URL unavailable. Specify the existing local database environment file.');
let db;
try {
  db = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(db.protocol) || !db.hostname || !db.pathname.slice(1)) throw new Error();
} catch { throw new Error('DATABASE_URL must be a PostgreSQL URI with a host and database.'); }
const env = {
  ...process.env, PGHOST: db.hostname.replace(/^\[|\]$/g, ''), PGPORT: db.port || '5432',
  PGDATABASE: decodeURIComponent(db.pathname.slice(1)), PGUSER: decodeURIComponent(db.username),
  PGPASSWORD: decodeURIComponent(db.password), PGSSLMODE: db.searchParams.get('sslmode') || 'prefer',
  PGCONNECT_TIMEOUT: '8',
  PGSSLROOTCERT: db.searchParams.get('sslrootcert') || process.env.PGSSLROOTCERT,
  PGSSLCERT: db.searchParams.get('sslcert') || process.env.PGSSLCERT,
  PGSSLKEY: db.searchParams.get('sslkey') || process.env.PGSSLKEY,
};
delete env.DATABASE_URL;
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { env, stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(command + ' failed');
  return result;
}
if (action === 'materialise') {
  run('psql', ['-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT promotion_materialise_legacy_images()']);
  process.exit(0);
}
const names = run('psql', ['-X', '--no-password', '-At', '-v', 'ON_ERROR_STOP=1', '-c',
  "SELECT tablename FROM pg_tables WHERE schemaname='public' AND left(tablename,10)='promotion_'"],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).stdout.trim().split('\n').filter(Boolean);
if (names.some(name => !/^promotion_[a-z0-9_]+$/.test(name))) throw new Error('Unexpected promotion table name');
if (names.length) {
  const file = openSync(dir + '/promotion-data.dump', 'wx', 0o600);
  try { run('pg_dump', ['--format=custom', '--no-password', ...names.flatMap(name => ['--table', 'public.' + name])], { stdio: ['ignore', file, 'inherit'] }); }
  finally { closeSync(file); }
  run('pg_restore', ['--list', dir + '/promotion-data.dump'], { stdio: 'ignore' });
}
run('psql', ['-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-f', 'migrations/manual/2026-12-01-promotion-drafts.sql',
  '-f', 'migrations/manual/2026-12-01-promotion-image-assets.sql',
  '-f', 'migrations/manual/2026-12-01-promotion-register.sql', '-f', 'migrations/manual/2026-12-01-promotion-brands.sql',
  '-f', 'migrations/manual/2026-12-01-promotion-extraction.sql',
  '-f', 'migrations/manual/2026-12-01-promotion-image-rollback.sql']);
NODE
}

restore() {
  local dir=$1 path component
  service stop || return 1
  if [ ! -s "$dir/previous-sha" ]; then
    if ! db_release "$dir" materialise; then
      service start || true
      return 1
    fi
  fi
  while IFS= read -r -d '' path; do
    if [ -f "$dir/files/$path" ]; then
      mkdir -p "$(dirname "$path")"
      cp -p -- "$dir/files/$path" "$path" || return 1
    else
      rm -f -- "$path" || return 1
    fi
  done < "$dir/paths"
  for component in .next node_modules; do
    if [ -e "$dir/runtime/$component" ]; then
      if [ -e "$component" ]; then mv -- "$component" "$dir/failed-$component" || return 1; fi
      mv -- "$dir/runtime/$component" "$component" || return 1
    fi
  done
  if [ -s "$dir/previous-sha" ]; then
    cp "$dir/previous-sha" "$root/current-sha" || return 1
  else
    rm -f "$root/current-sha" || return 1
  fi
  service start && health
}

if [ "$mode" = Rollback ]; then
  test -s "$root/latest"
  dir=$(cat "$root/latest")
  case "$dir" in "$root"/release.*) ;; *) exit 1 ;; esac
  test -f "$dir/deployed"
  while IFS= read -r -d '' path; do
    if [ -f "$dir/applied/$path" ]; then
      [ ! -L "$path" ] && cmp -s -- "$path" "$dir/applied/$path" ||
        { echo "File changed since deployment: $path" >&2; exit 1; }
    elif [ -e "$path" ] || [ -L "$path" ]; then
      echo "File appeared since deployment: $path" >&2
      exit 1
    fi
  done < "$dir/paths"
  restore "$dir"
  rm -f "$dir/deployed" "$root/latest"
  echo "Web rollback complete. PostgreSQL records and promotion extraction were retained."
  exit 0
fi

test "$mode" = Deploy
for program in rsync node npm python3 psql pg_dump pg_restore; do
  if ! command -v "$program" >/dev/null; then echo "Required program unavailable: $program" >&2; exit 1; fi
done
test -d .next
test -d node_modules
git fetch --no-tags origin "refs/heads/$branch"
target=$(git rev-parse FETCH_HEAD)
git merge-base --is-ancestor "$poster_base" "$target"
if [ -s "$root/current-sha" ] && [ "$(cat "$root/current-sha")" = "$target" ]; then
  echo "The feature revision is already deployed."
  exit 0
fi

dir=$(mktemp -d "$root/release.XXXXXXXX")
stage=$(mktemp -d /home/backend/.mieszko-promotion-stage.XXXXXXXX)
switching=0
cleanup() {
  local code=$?
  trap - EXIT
  if [ "$switching" -eq 1 ]; then
    echo "Release failed after cutover began. Restoring previous web files." >&2
    if ! restore "$dir"; then echo "Rollback could not be verified. Backup: $dir" >&2; fi
  fi
  rm -rf -- "$stage"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Scope the diff to the promotion release and shared files required to run it.
paths=(
  src/app/promotion-posters src/app/promotion-register src/app/promotion-dashboard src/app/promotion-calendar src/app/brands src/app/product-image-library
  src/app/api/promotion-posters src/app/api/promotion-images src/app/api/promotion-register src/app/api/promotion-dashboard src/app/api/promotion-brands
  src/app/active-promotions src/app/extraction-history src/app/promotion-verification src/app/api/promotion-extraction
  automation/promotion_extraction automation/promotion_activation.py
  src/lib/promotions package.json package-lock.json
  ':(glob)migrations/manual/*-promotion-*.sql'
  tests/e2e/promotion-management.spec.ts tests/e2e/promotion-extraction.spec.ts tests/support/test-database.mjs
)
if [ -s "$root/current-sha" ]; then
  bases=("$(cat "$root/current-sha")")
  navigation_base=${bases[0]}
else
  bases=("$poster_base" "$production_base")
  navigation_base=$poster_base
fi
baseline=
for base in "${bases[@]}"; do
  git merge-base --is-ancestor "$base" "$target" || continue
  git diff --binary --no-renames "$base" "$target" -- "${paths[@]}" > "$dir/release.patch"
  git diff --binary --no-renames "$navigation_base" "$target" -- src/components/layout/sidebar-nav.tsx >> "$dir/release.patch"
  if [ -s "$dir/release.patch" ] && git apply --check "$dir/release.patch"; then
    baseline=$base
    break
  fi
done
if [ -z "$baseline" ]; then
  echo "Promotion paths diverge from their supported baselines. No source files or services changed." >&2
  echo "Review differences against the production-only patches before retrying." >&2
  exit 1
fi
{
  git diff --name-only -z --no-renames "$baseline" "$target" -- "${paths[@]}"
  git diff --name-only -z --no-renames "$navigation_base" "$target" -- src/components/layout/sidebar-nav.tsx
} > "$dir/paths"
if [ -s "$root/current-sha" ]; then cp "$root/current-sha" "$dir/previous-sha"; fi
mkdir -p "$dir/files" "$dir/runtime" "$dir/applied"
while IFS= read -r -d '' path; do
  if [ -L "$path" ] || { [ -e "$path" ] && [ ! -f "$path" ]; }; then
    echo "Unexpected file type in release path: $path" >&2
    exit 1
  fi
  if [ -f "$path" ]; then cp -p --parents -- "$path" "$dir/files"; fi
done < "$dir/paths"

git ls-files --cached --others --exclude-standard -z | sort -zu > "$dir/build-inputs"
rsync -a --from0 --files-from="$dir/build-inputs" --ignore-missing-args \
  --exclude='/.env' --exclude='/.env.local' --exclude='/.env.production' --exclude='/.env.production.local' ./ "$stage/"
(
  cd "$stage"
  git apply --check "$dir/release.patch"
  git apply "$dir/release.patch"
  npm ci --include=dev
  npx --no-install tsc --noEmit
  env -u DATABASE_URL npm test
  env -u DATABASE_URL npm run build
  python_exec=python3
  if [ -x "$app/.worker-runtime/venv/bin/python" ]; then
    python_exec="$app/.worker-runtime/venv/bin/python"
  fi
  "$python_exec" -m compileall -q automation
  if [ -d automation/tests ]; then "$python_exec" -m unittest discover -s automation/tests; fi
  "$python_exec" -m unittest automation.promotion_extraction.test_worker

  db_release "$dir" migrate
)

# Verify affected files did not change while the staged build was running.
while IFS= read -r -d '' path; do
  if [ -f "$dir/files/$path" ]; then
    cmp -s -- "$path" "$dir/files/$path" || { echo "File changed during build: $path" >&2; exit 1; }
  elif [ -e "$path" ] || [ -L "$path" ]; then
    echo "File appeared during build: $path" >&2
    exit 1
  fi
done < "$dir/paths"
git apply --check "$dir/release.patch"
service stop
switching=1
git apply "$dir/release.patch"
while IFS= read -r -d '' path; do
  if [ -f "$path" ]; then cp -p --parents -- "$path" "$dir/applied"; fi
done < "$dir/paths"
for component in .next node_modules; do
  mv -- "$component" "$dir/runtime/$component"
  mv -- "$stage/$component" "$component"
done
service start
health
curl --fail --silent --max-time 10 http://127.0.0.1:3100/api/promotion-posters >/dev/null
curl --fail --silent --max-time 10 http://127.0.0.1:3100/api/promotion-register >/dev/null
curl --fail --silent --max-time 10 http://127.0.0.1:3100/api/promotion-dashboard >/dev/null
curl --fail --silent --max-time 10 "http://127.0.0.1:3100/api/promotion-extraction?view=runs&latest=1" >/dev/null
curl --fail --silent --max-time 10 http://127.0.0.1:3100/api/promotion-brands >/dev/null
printf '%s\n' "$target" > "$root/current-sha"
printf '%s\n' "$dir" > "$root/latest"
touch "$dir/deployed"
switching=0
echo "Promotion web release deployed at $target. Backup: $dir"
echo "Promotion extraction and nightly scheduling were left at their existing settings."
systemctl --no-pager show "$worker" "$timer" -p Id -p ActiveState -p SubState
'@

$Payload = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($RemoteScript -replace "`r", "") + "`n"))
$CanonicalMode = switch ($Mode) { 'inspect' { 'Inspect' } 'deploy' { 'Deploy' } 'rollback' { 'Rollback' } }
$RemoteCommand = "bash -o pipefail -c 'base64 -di | bash -s -- $CanonicalMode $DatabaseEnvironmentFile'"
$Payload | & ssh.exe -T -o BatchMode=yes -o ConnectTimeout=10 $TargetHost $RemoteCommand
if ($LASTEXITCODE -ne 0) {
    throw "The promotion operation failed with exit code $LASTEXITCODE."
}
