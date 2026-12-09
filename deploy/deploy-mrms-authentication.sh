#!/usr/bin/env bash
set +x
set -Eeuo pipefail
umask 077

phase=Preflight
change_phase() {
  phase=$1
  printf '\n===== %s =====\n' "$phase"
}
trap 'status=$?; printf "MRMS failed during %s (line %s, exit %s).\n" "$phase" "$LINENO" "$status" >&2' ERR

commit=${1:?Expected the verified release commit}
site=${2:-/etc/nginx/conf.d/mrms-v2-8444.conf}
[[ "$commit" =~ ^[a-f0-9]{40}$ ]]
[[ "$site" == /etc/nginx/conf.d/mrms-v2-8444.conf || "$site" =~ ^/etc/nginx/sites-enabled/[a-zA-Z0-9._-]+$ ]]
app=/home/backend/mieszko-mrms-v2
db=mieszko_mrms_v2
service=mieszko-mrms-web.service
worker=mieszko-promotion-sync.service
origin=https://192.168.128.139:8444
backup_root=/home/backend/.mrms-auth-backups
drop_dir="/etc/systemd/system/$service.d"
drop="$drop_dir/80-mrms-app-auth.conf"
runtime_env=/etc/mieszko-mrms-auth/mrms-app-auth.env
[[ "$(id -un)" == backend ]]
for utility in git sudo systemctl psql pg_dump pg_restore curl openssl python3 ss flock; do
  command -v "$utility" >/dev/null || { printf 'Required command unavailable: %s\n' "$utility" >&2; exit 1; }
done
change_phase "Preflight"
sudo -v
mkdir -p "$backup_root"
exec 9>"$backup_root/deploy.lock"
flock -n 9
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup=$(mktemp -d "$backup_root/$stamp.XXXXXXXX")
stage=$(mktemp -d /home/backend/.mrms-auth-stage.XXXXXXXX)
previous="$backup/application"
config_path=$(sudo realpath -e "$site")
if [[ "$site" == /etc/nginx/conf.d/mrms-v2-8444.conf ]]; then
  [[ "$config_path" == "$site" ]]
else
  [[ "$config_path" == /etc/nginx/sites-available/* || "$config_path" == "$site" ]]
fi
swapped=0
nginx_changed=0
drop_changed=0
smoke_pid=
rollback() {
  local status=$?
  trap - EXIT
  if [[ -n "$smoke_pid" ]]; then kill "$smoke_pid" 2>/dev/null || true; wait "$smoke_pid" 2>/dev/null || true; fi
  if (( status )); then
    printf 'MRMS stopped during %s. Backup: %s\n' "$phase" "$backup" >&2
    set +e
    trap - ERR
    local restored=1
    if [[ -d "$previous" ]]; then swapped=1; fi
    if (( swapped )); then
      if [[ -e "$app" ]]; then mv -T -- "$app" "$backup/failed-release" || restored=0; fi
      mv -T -- "$previous" "$app" || restored=0
    fi
    if (( drop_changed )); then
      if sudo test -f "$backup/unit.conf"; then
        sudo cp -p "$backup/unit.conf" "$drop" || restored=0
      else
        sudo rm -f "$drop" || restored=0
      fi
      if sudo test -f "$backup/auth.env"; then
        sudo cp -p "$backup/auth.env" "$runtime_env" || restored=0
      else
        sudo rm -f "$runtime_env" || restored=0
      fi
      sudo systemctl daemon-reload || restored=0
    fi
    if (( swapped && restored )); then sudo systemctl restart "$service" || restored=0; fi
    if (( nginx_changed )); then
      (sudo cp -p "$backup/nginx.conf" "$config_path" && sudo nginx -t && sudo systemctl reload nginx) || restored=0
    fi
    if (( ! restored )); then
      printf 'Automatic rollback encountered an error. Keep the backup at %s for recovery.\n' "$backup" >&2
    elif (( swapped || nginx_changed || drop_changed )); then
      printf 'Restored MRMS application and service configuration. Additive database changes were retained.\n' >&2
    fi
  fi
  rm -f "$backup/db-url" "$backup/archive-env" "$backup/nginx-authorization" "$backup/mrms-nginx-users"
  if [[ -d "$stage" ]]; then mv "$stage" "$backup/staged-release"; fi
  exit "$status"
}
trap rollback EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

[[ -d "$app" && ! -L "$app" ]]
sudo test -f "$config_path"
[[ "$(systemctl show "$service" -p WorkingDirectory --value)" == "$app" ]]
systemctl is-active --quiet "$service"
sudo nginx -t
original_listener_pids() {
  sudo ss -H -ltnp 'sport = :3100' | grep -oE 'pid=[0-9]+' | sort -u
}
original_pids=$(original_listener_pids)
[[ -n "$original_pids" ]]
worker_pid=$(systemctl show "$worker" -p MainPID --value)
worker_started=$(systemctl show "$worker" -p ExecMainStartTimestampMonotonic --value)
service_pid=$(systemctl show "$service" -p MainPID --value)
node_exe=$(sudo readlink -f "/proc/$service_pid/exe")
[[ "$node_exe" =~ ^/[a-zA-Z0-9._/-]+/node$ && -x "$node_exe" ]]
export PATH="$(dirname "$node_exe"):$PATH"
command -v npm >/dev/null || { printf 'npm is unavailable for the active MRMS Node runtime.\n' >&2; exit 1; }
[[ -z "$(ss -H -ltn 'sport = :13200')" ]]
original_http=$(curl -ksS --max-time 8 -o /dev/null -w '%{http_code}' https://192.168.128.139:8443/)
[[ "$original_http" =~ ^(200|301|302|303|307|308|401)$ ]]

check_basic_challenge() {
  local status
  status=$(curl -ksS --max-time 10 -D "$backup/basic-headers" -o /dev/null -w '%{http_code}' "$origin/login")
  if [[ "$status" != 401 ]] || ! grep -Eiq '^WWW-Authenticate:[[:space:]]*Basic([[:space:]]|$)' "$backup/basic-headers"; then
    printf 'Expected the MRMS HTTPS Basic Authentication challenge on /login. Received HTTP %s.\n' "$status" >&2
    return 1
  fi
}
check_basic_challenge

change_phase "Back up MRMS application and database"
cp -a --reflink=auto -- "$app" "$backup/application-snapshot"
sudo cp -p "$config_path" "$backup/nginx.conf"
if sudo test -f "$drop"; then sudo cp -p "$drop" "$backup/unit.conf"; fi
if sudo test -f "$runtime_env"; then sudo cp -p "$runtime_env" "$backup/auth.env"; fi

# Use the running application's database URL, then require local PostgreSQL and the exact MRMS database.
# Never print the URL, audit key or process environment.
if ! sudo python3 - "$service_pid" > "$backup/db-url" <<'PY_PROCESSES'
import sys
from pathlib import Path
for entry in Path(f'/proc/{int(sys.argv[1])}/environ').read_bytes().split(b'\0'):
    if entry.startswith(b'DATABASE_URL='):
        print(entry.split(b'=', 1)[1].decode())
        sys.exit(0)
sys.exit(1)
PY_PROCESSES
then
  (cd "$app" && "$node_exe" --input-type=commonjs <<'JS_ENV'
require("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
if (!process.env.DATABASE_URL) process.exit(1);
process.stdout.write(process.env.DATABASE_URL + "\n");
JS_ENV
  ) > "$backup/db-url"
fi
db_port=$(python3 - "$backup/db-url" <<'PY_DATABASE'
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
value = Path(sys.argv[1]).read_text().removesuffix('\n')
url = urlsplit(value)
if (url.scheme not in ('postgresql', 'postgres') or url.path != '/mieszko_mrms_v2'
        or url.hostname not in ('localhost', '127.0.0.1', '::1')
        or set(parse_qs(url.query, keep_blank_values=True)) - {'sslmode', 'application_name'}
        or any(char in value for char in '\r\n"\\')):
    raise SystemExit('The active web service does not use the expected local MRMS database.')
print(url.port or 5432)
PY_DATABASE
)
IFS= read -r DATABASE_URL < "$backup/db-url"
rm -f "$backup/db-url"
database_url=$DATABASE_URL
unset DATABASE_URL
sudo -u postgres pg_dump -Fc --no-password -p "$db_port" -d "$db" > "$backup/database.pgdump"
pg_restore -l "$backup/database.pgdump" >/dev/null

change_phase "Stage verified release and check office compatibility"
git -C "$stage" init --quiet
git -C "$stage" fetch --no-tags https://github.com/franklinajithan/mieszko-ordering.git refs/heads/develop/retail-management
git -C "$stage" merge-base --is-ancestor "$commit" FETCH_HEAD
git -C "$stage" checkout --quiet --detach "$commit"
rm -rf -- "$stage/.git"
python3 "$stage/deploy/check-mrms-compatibility.py" "$app" "$stage"
python3 "$stage/deploy/check-mrms-compatibility.py" probes > "$backup/office-route-probes"
sudo cat -- "$config_path" | python3 "$stage/deploy/prepare-mrms-nginx.py" > "$backup/nginx-cutover.conf"

change_phase "Verify existing Nginx credentials before building"
nginx_paths=$(sudo cat -- "$config_path" | python3 -c '
import pathlib, re, sys
config = "\n".join(line.split("#", 1)[0] for line in sys.stdin)
certs = re.findall(r"\bssl_certificate\s+([^;]+);", config)
if len(certs) != 1:
    raise SystemExit("Expected one ssl_certificate in the MRMS Nginx site.")
def absolute(value):
    path = pathlib.Path(value.strip().strip(chr(34)).strip(chr(39)))
    return path if path.is_absolute() else pathlib.Path("/etc/nginx") / path
print(absolute(certs[0]))
users = re.findall(r"\bauth_basic_user_file\s+([^;]+);", config)
if len(users) == 1 and "$" not in users[0]:
    print(absolute(users[0]))
')
mapfile -t nginx_files <<< "$nginx_paths"
sudo openssl x509 -in "${nginx_files[0]}" -outform der > "$backup/mrms-leaf.der"
if [[ -n "${nginx_files[1]:-}" ]] && sudo test -f "${nginx_files[1]}"; then
  sudo cut -d: -f1 -- "${nginx_files[1]}" > "$backup/mrms-nginx-users"
fi
python3 "$stage/deploy/verify-mrms-https.py" preflight "$origin" "$backup/mrms-leaf.der" \
  "$backup/nginx-authorization" "$backup/mrms-nginx-users"


change_phase "Install dependencies and run TypeScript, automated tests and production build"
cd "$stage"
npm ci --include=dev --no-audit --no-fund
npx next typegen
npx tsc --noEmit
python3 tests/support/test_mrms_deploy.py
env -u DATABASE_URL npm run test -- --maxWorkers=2
NEXT_TELEMETRY_DISABLED=1 npm run build

# Existing systemd Environment/EnvironmentFile directives remain loaded. Carry
# the existing Next.js production env files into the built release unchanged.
change_phase "Preserve MRMS runtime configuration"
for filename in .env .env.local .env.production .env.production.local; do
  if [[ -e "$app/$filename" || -L "$app/$filename" ]]; then
    [[ -f "$app/$filename" && ! -L "$app/$filename" && ! -e "$stage/$filename" ]]
    install -m 0600 -- "$app/$filename" "$stage/$filename"
  fi
done
# Separate MRMS automation uses an app-local profile and Python environment.
# Preserve them across releases without consuming production worker files.
for filename in automation/config.local.json automation/env.local.json; do
  if [[ -e "$app/$filename" || -L "$app/$filename" ]]; then
    [[ -f "$app/$filename" && ! -L "$app/$filename" && ! -e "$stage/$filename" ]]
    install -m 0600 -- "$app/$filename" "$stage/$filename"
  fi
done
if [[ -e "$app/.worker-runtime" || -L "$app/.worker-runtime" ]]; then
  [[ -d "$app/.worker-runtime" && ! -L "$app/.worker-runtime" && ! -e "$stage/.worker-runtime" ]]
  cp -a -- "$app/.worker-runtime" "$stage/.worker-runtime"
fi
# Preserve archive paths set by the current service process, including values
# supplied by an existing launch wrapper. Only these read-only settings are carried.
archive_settings=(
  DAILY_WASTAGE_DOWNLOAD_DIRECTORY ITEM_SALES_ENQUIRY_ARCHIVE_DIRECTORY
  WEEKLY_WASTAGE_DIRECTORY MIESZKO_DAILY_REPORT_ROOT REPORT_DOWNLOADER_ARCHIVE_DIRECTORY
  TILL_RECEIVE_STATE_DIRECTORY
)
sudo python3 - "$service_pid" "${archive_settings[@]}" > "$backup/archive-env" <<'PY_ARCHIVES'
import sys
from pathlib import Path

allowed = {name.encode() for name in sys.argv[2:]}
for entry in Path(f'/proc/{int(sys.argv[1])}/environ').read_bytes().split(b'\0'):
    name, separator, value = entry.partition(b'=')
    if separator and name in allowed:
        if any(byte < 32 or byte in b'"\\' for byte in value):
            raise SystemExit(f'Unsupported characters in archive setting {name.decode()}.')
        sys.stdout.buffer.write(entry + b'\0')
PY_ARCHIVES
while IFS= read -r -d '' archive_setting; do
  export "$archive_setting"
done < "$backup/archive-env"

# Keep MRMS-local archives at their configured paths after the directory swap.
"$node_exe" --input-type=commonjs - "$app" "$stage" "${archive_settings[@]}" <<'JS_ARCHIVES'
const fs = require('node:fs');
const path = require('node:path');
const [app, stage, ...settings] = process.argv.slice(2);
require('@next/env').loadEnvConfig(stage, false, { info() {}, error() {} });

const archivePaths = settings.filter(name => process.env[name])
  .map(name => ({ name, installedPath: path.resolve(app, process.env[name]) }))
  .sort((left, right) => left.installedPath.length - right.installedPath.length);
const copied = [];

for (const { name, installedPath } of archivePaths) {
  const relative = path.relative(app, installedPath);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('../')) continue;

  const root = relative.split(path.sep)[0];
  const workerDownloads = relative === 'automation/downloads' || relative.startsWith('automation/downloads/');
  if (!relative || root.startsWith('.') ||
      (!workerDownloads && ['src', 'app', 'pages', 'public', 'migrations', 'sql', 'scripts', 'deploy',
        'node_modules', 'automation'].includes(root))) {
    throw new Error(`Archive path in ${name} overlaps a protected release directory.`);
  }
  const stagedPath = path.join(stage, relative);
  if (!fs.existsSync(installedPath)) continue;
  if (!fs.statSync(installedPath).isDirectory() || fs.realpathSync(installedPath) !== installedPath) {
    throw new Error(`Archive path in ${name} needs manual review before it can be preserved.`);
  }
  if (copied.some(parent => installedPath === parent || installedPath.startsWith(parent + path.sep))) continue;
  if (fs.existsSync(stagedPath)) throw new Error(`Archive path in ${name} conflicts with the staged release.`);
  let parent = stage;
  for (const segment of path.dirname(relative).split(path.sep)) {
    parent = path.join(parent, segment);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent);
    if (!fs.lstatSync(parent).isDirectory()) {
      throw new Error(`Archive path in ${name} conflicts with a staged directory.`);
    }
  }
  fs.cpSync(installedPath, stagedPath, {
    recursive: true, dereference: false, verbatimSymlinks: true, force: false, errorOnExist: true,
  });
  copied.push(installedPath);
}
JS_ARCHIVES

change_phase "Apply additive migrations to the MRMS database"
export DATABASE_URL="$database_url"
unset database_url
# Resolve the app's effective DB role and verify the server and database before any schema changes.
db_role=$(node --input-type=module <<'JS'
import postgres from "postgres";
const client = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 5 });
try {
  const [row] = await client`SELECT current_database() AS name, current_user AS role`;
  if (row.name !== "mieszko_mrms_v2") throw new Error("Unexpected MRMS database");
  process.stdout.write(row.role);
} finally { await client.end(); }
JS
)
db_psql=(sudo -u postgres psql -X -v ON_ERROR_STOP=1 -p "$db_port" -d "$db")
[[ "$("${db_psql[@]}" -Atc 'SELECT current_database()')" == "$db" ]]
# Preserve customised role grants by applying prerequisite scripts only if their schema markers are absent.
apply_if_missing() {
  local marker="$1" migration="$2"
  local result
  result=$("${db_psql[@]}" -Atc "$marker") || return
  if [[ "$result" != t ]]; then
    sed '/^BEGIN;$/d; /^COMMIT;$/d' "migrations/manual/2026-12-03-mrms-$migration.sql"
  fi
}
{
  printf 'BEGIN;\n'
  apply_if_missing "SELECT to_regclass('mrms_identity.users') IS NOT NULL" identity
  apply_if_missing "SELECT to_regprocedure('mrms_identity.store_session_allows(text,text,text,integer)') IS NOT NULL" store-authorization
  apply_if_missing "SELECT to_regclass('mrms_delivery.imports') IS NOT NULL" delivery-import
  apply_if_missing "SELECT to_regclass('mrms_delivery.mrms_purchase_item_history_idx') IS NOT NULL" purchase-history
  apply_if_missing "SELECT to_regclass('mrms_delivery.quality_issues') IS NOT NULL" delivery-quality
  apply_if_missing "SELECT to_regclass('mrms_invoice.invoices') IS NOT NULL" invoices
  apply_if_missing "SELECT to_regclass('mrms_invoice.reviews') IS NOT NULL" invoice-reviews
  sed '/^BEGIN;$/d; /^COMMIT;$/d' migrations/manual/2026-12-03-mrms-authentication-hardening.sql
  sed '/^BEGIN;$/d; /^COMMIT;$/d' migrations/manual/2026-12-03-mrms-office-compatibility.sql
  sed '/^BEGIN;$/d; /^COMMIT;$/d' migrations/manual/2026-12-01-promotion-extraction.sql
  cat migrations/manual/2026-12-09-mrms-promotion-control.sql migrations/manual/2026-12-09-mrms-schedules.sql
  cat <<'SQL'
GRANT SELECT, INSERT, UPDATE ON public.adm_orders, public.adm_shop_assortments,
  public.adm_shop_catalogs, public.promotion_bulk_data TO :"app_role";
GRANT SELECT ON public.nebula_promotion_runs, public.nebula_promotion_deals TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON public.promotion_extraction_runs, public.promotion_extraction_stores,
  public.promotion_extraction_checks, public.promotion_extraction_observations TO :"app_role";
GRANT USAGE ON SEQUENCE public.promotion_extraction_runs_id_seq, public.promotion_extraction_checks_id_seq,
  public.promotion_extraction_observations_id_seq TO :"app_role";
SELECT format('GRANT SELECT ON TABLE %s TO %I', relation, :'app_role')
FROM (
  SELECT to_regclass('public.nebula_promotion_checks') AS relation
  UNION ALL SELECT to_regclass('public.nebula_promotion_retry_queue')
) tables
WHERE relation IS NOT NULL
\gexec
GRANT SELECT, UPDATE ON public.mrms_schedules TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON public.mrms_schedule_runs TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mrms_scheduler_status TO :"app_role";
GRANT USAGE ON SEQUENCE public.mrms_schedule_runs_id_seq TO :"app_role";
GRANT USAGE ON SCHEMA mrms_identity, mrms_delivery, mrms_invoice TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON mrms_identity.users, mrms_identity.sessions,
  mrms_identity.password_reset_requests, mrms_identity.navigation_preferences TO :"app_role";
GRANT SELECT, INSERT ON mrms_identity.login_attempts, mrms_identity.audit_log TO :"app_role";
GRANT SELECT ON mrms_identity.roles, mrms_identity.permissions, mrms_identity.user_store_permissions TO :"app_role";
GRANT SELECT, INSERT, DELETE ON mrms_identity.role_permissions, mrms_identity.user_roles, mrms_identity.user_stores TO :"app_role";
GRANT USAGE ON ALL SEQUENCES IN SCHEMA mrms_identity, mrms_delivery, mrms_invoice TO :"app_role";
GRANT EXECUTE ON FUNCTION mrms_identity.store_session_allows(text,text,text,integer) TO :"app_role";
GRANT EXECUTE ON FUNCTION mrms_delivery.detect_delivery_issues(bigint) TO :"app_role";
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA mrms_delivery, mrms_invoice TO :"app_role";
COMMIT;
SQL
} | "${db_psql[@]}" -v app_role="$db_role"
change_phase "Initialize the MRMS Super Admin if needed"
active_admins=$("${db_psql[@]}" -Atc "SELECT count(*) FROM mrms_identity.user_roles r JOIN mrms_identity.users u ON r.user_id = u.id AND u.is_active WHERE role_code = 'super_admin'")
if [[ "$active_admins" == 0 ]]; then
  assigned_admins=$("${db_psql[@]}" -Atc "SELECT count(*) FROM mrms_identity.user_roles WHERE role_code = 'super_admin'")
  if [[ "$assigned_admins" == 0 ]]; then bash deploy/initialize-admin.sh; else bash deploy/initialize-admin.sh --recover; fi
fi

existing_key=
if sudo test -f "$runtime_env"; then existing_key=$(sudo sed -n 's/^MRMS_AUTH_AUDIT_KEY=\([a-fA-F0-9]\{64\}\)$/\1/p' "$runtime_env"); fi
if [[ ! "$existing_key" =~ ^[a-fA-F0-9]{64}$ ]]; then
  existing_key=$(sudo python3 - "$service_pid" <<'PY'
import re, sys
from pathlib import Path
for item in Path(f'/proc/{int(sys.argv[1])}/environ').read_bytes().split(b'\0'):
    match = re.fullmatch(rb'MRMS_AUTH_AUDIT_KEY=([a-fA-F0-9]{64})', item)
    if match:
        print(match[1].decode())
        break
PY
)
fi
[[ "$existing_key" =~ ^[a-fA-F0-9]{64}$ ]] || existing_key=$(openssl rand -hex 32)
export MRMS_AUTH_ENFORCE=1 MRMS_AUTH_ORIGIN="$origin" MRMS_AUTH_AUDIT_KEY="$existing_key"
export MRMS_AUTH_ALLOW_LOCAL_HTTP=0 MRMS_DELIVERY_IMPORT_ENABLED=1 MRMS_INVOICES_ENABLED=1
export APP_URL="$origin"

check_app() {
  local base="http://127.0.0.1:$1"
  local -a trusted=(-H 'Host: 192.168.128.139:8444' -H 'X-Forwarded-Proto: https' -H 'X-MRMS-Client-IP: 127.0.0.1')
  curl -fsS --retry 8 --retry-delay 1 --retry-connrefused --max-time 10 "${trusted[@]}" "$base/login" -o "$backup/login-check.html"
  grep -q 'MRMS 2.0' "$backup/login-check.html"
  [[ "$(curl -sS --max-time 8 "${trusted[@]}" -w '%{http_code}' -o /dev/null "$base/")" == 303 ]]
  [[ "$(curl -sS --max-time 8 "${trusted[@]}" -w '%{http_code}' -o /dev/null "$base/api/products")" == 401 ]]
  [[ "$(curl -sS --max-time 8 -w '%{http_code}' -o /dev/null "$base/login")" == 503 ]]
  local expected path actual
  while read -r expected path; do
    actual=$(curl -sS --max-time 8 "${trusted[@]}" -w '%{http_code}' -o /dev/null "$base$path")
    if [[ "$actual" != "$expected" ]]; then
      printf 'Guest check for %s expected HTTP %s and received %s.\n' "$path" "$expected" "$actual" >&2
      return 1
    fi
  done < "$backup/office-route-probes"

}

change_phase "Verify staged MRMS login and protected routes"
"$node_exe" node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 13200 > "$backup/stage.log" 2>&1 &
smoke_pid=$!
check_app 13200
# Test a real application sign-in while the existing MRMS service remains live.
python3 - "$origin" <<'PY'
import getpass, http.client, sys, urllib.parse
origin = sys.argv[1]
conn = http.client.HTTPConnection('127.0.0.1', 13200, timeout=15)
headers = {'Host': '192.168.128.139:8444', 'X-Forwarded-Proto': 'https',
           'X-MRMS-Client-IP': '127.0.0.1', 'Origin': origin, 'Content-Type': 'application/x-www-form-urlencoded'}
print('Verify an MRMS Super Admin sign-in. Username: ', end='', file=sys.stderr, flush=True)
with open('/dev/tty', encoding='utf-8') as terminal:
    username = terminal.readline().strip()
password = getpass.getpass('Password: ')
conn.request('POST', '/api/identity', urllib.parse.urlencode(
    {'action':'sign-in','username':username,'password':password}), headers)
resp = conn.getresponse()
cookie = resp.getheader('Set-Cookie', '')
resp.read()
flags = {part.strip().lower() for part in cookie.split(';')[1:]}
if resp.status != 303 or not cookie.startswith('__Host-mrms-session=') or not {'httponly', 'secure', 'samesite=lax', 'path=/'} <= flags:
    raise SystemExit('The MRMS sign-in did not issue the expected cookie.')
headers['Cookie'] = cookie.split(';', 1)[0]
conn.request('GET', '/account', headers=headers)
resp = conn.getresponse()
account = resp.read()
if resp.status != 200:
    raise SystemExit('The verified session could not open My account.')
if b'Change your temporary password' in account:
    replacement = getpass.getpass('Choose your permanent password (at least 15 characters): ')
    confirmation = getpass.getpass('Confirm permanent password: ')
    conn.request('POST', '/api/identity', urllib.parse.urlencode({
        'action': 'change-password', 'current': password, 'replacement': replacement, 'confirmation': confirmation
    }), headers)
    resp = conn.getresponse()
    updated_cookie = resp.getheader('Set-Cookie', '')
    resp.read()
    if resp.status != 303 or not updated_cookie.startswith('__Host-mrms-session='):
        raise SystemExit('The recovered Super Admin must set a new password before release.')
    headers['Cookie'] = updated_cookie.split(';', 1)[0]
del password
conn.request('GET', '/account/users', headers=headers)
resp = conn.getresponse()
resp.read()
if resp.status != 200:
    raise SystemExit('Verify with an active Super Admin who has completed any required password change.')
for path in ('/adm-order', '/adm-order/history', '/active-promotions', '/promotion-bulk-data',
             '/reports/downloader', '/sales-report', '/scheduled-activity',
             '/api/active-promotions/progress', '/api/active-promotions/retry',
             '/api/promotion-bulk-data', '/api/reports/downloader', '/api/sales-report',
             '/api/scheduled-activity/till-receive/schedule'):
    conn.request('GET', path, headers=headers)
    response = conn.getresponse()
    response.read()
    if response.status != 200:
        raise SystemExit(f'Super Admin office check for {path} returned HTTP {response.status}.')
conn.request('POST','/api/identity','action=sign-out', headers)
resp = conn.getresponse()
resp.read()
if resp.status != 303:
    raise SystemExit('The verified session could not sign out.')
PY
kill "$smoke_pid"
wait "$smoke_pid" || true
smoke_pid=

change_phase "Activate the staged MRMS website"
cd /home/backend
python3 "$stage/deploy/check-mrms-compatibility.py" "$app" "$stage"
sudo install -d -m 0750 /etc/mieszko-mrms-auth
sudo install -d -m 0755 "$drop_dir"
drop_changed=1
{
  printf 'DATABASE_URL="%s"\n' "$DATABASE_URL"
  printf 'MRMS_AUTH_ORIGIN=%s\nAPP_URL=%s\nMRMS_AUTH_AUDIT_KEY=%s\n' "$origin" "$origin" "$existing_key"
  printf 'MRMS_AUTH_ENFORCE=1\nMRMS_AUTH_ALLOW_LOCAL_HTTP=0\nMRMS_DELIVERY_IMPORT_ENABLED=1\nMRMS_INVOICES_ENABLED=1\n'
  while IFS= read -r -d '' archive_setting; do
    printf '%s="%s"\n' "${archive_setting%%=*}" "${archive_setting#*=}"
  done < "$backup/archive-env"
} | sudo install -m 0600 /dev/stdin "$runtime_env"
{
  printf '[Service]\nEnvironmentFile=%s\nExecStart=\n' "$runtime_env"
  printf 'ExecStart=%s %s/node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200\n' "$node_exe" "$app"
} | sudo install -m 0644 /dev/stdin "$drop"
sudo systemctl daemon-reload

mv -T -- "$app" "$previous"
swapped=1
mv -T -- "$stage" "$app"
sudo systemctl restart "$service"
check_app 3200
[[ "$(ss -H -ltn 'sport = :3200' | awk '{print $4}')" == 127.0.0.1:3200 ]]

change_phase "Verify MRMS HTTPS with Basic Authentication retained"
nginx_changed=1
sudo cp "$backup/nginx-cutover.conf" "$config_path"
sudo nginx -t
sudo systemctl reload nginx
check_basic_challenge
python3 "$app/deploy/verify-mrms-https.py" cutover "$origin" "$backup/mrms-leaf.der" \
  "$backup/nginx-authorization" "$backup/mrms-nginx-users"

change_phase "Verify original website and promotion extraction"
[[ "$(curl -ksS --max-time 8 -o /dev/null -w '%{http_code}' https://192.168.128.139:8443/)" == "$original_http" ]]
[[ "$(original_listener_pids)" == "$original_pids" ]]
worker_after=$(systemctl show "$worker" -p MainPID --value)
[[ "$(systemctl show "$worker" -p ExecMainStartTimestampMonotonic --value)" == "$worker_started" ]]
if [[ "$worker_after" != "$worker_pid" ]]; then
  # Allow a one-shot worker to finish naturally while the app is building.
  [[ "$worker_after" == 0 && "$worker_pid" != 0 ]]
fi
printf 'MRMS %s is ready. Restore files and the database backup are in %s\n' "$origin" "$backup"
