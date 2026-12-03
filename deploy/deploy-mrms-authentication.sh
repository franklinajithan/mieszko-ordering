#!/usr/bin/env bash
set +x
set -Eeuo pipefail
umask 077

commit=${1:?Expected the verified release commit}
site=${2:?Expected the enabled MRMS-only Nginx site}
[[ "$commit" =~ ^[a-f0-9]{40}$ && "$site" =~ ^/etc/nginx/sites-enabled/[a-zA-Z0-9._-]+$ ]]
app=/home/backend/mieszko-mrms-v2
db=mieszko_mrms_v2
service=mieszko-mrms-web.service
original=mieszko-weekly-wastage-web.service
worker=mieszko-promotion-sync.service
origin=https://192.168.128.139:8444
backup_root=/home/backend/.mrms-auth-backups
drop_dir="/etc/systemd/system/$service.d"
drop="$drop_dir/80-mrms-app-auth.conf"
runtime_env=/etc/mieszko-mrms-auth/mrms-app-auth.env
[[ "$(id -un)" == backend ]]
for utility in git node npm sudo systemctl psql pg_dump pg_restore curl openssl python3 ss flock; do command -v "$utility" >/dev/null; done
sudo -v
mkdir -p "$backup_root"
exec 9>"$backup_root/deploy.lock"
flock -n 9
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup=$(mktemp -d "$backup_root/$stamp.XXXXXXXX")
stage=$(mktemp -d /home/backend/.mrms-auth-stage.XXXXXXXX)
previous="$backup/application"
config_path=$(sudo realpath "$site")
[[ "$config_path" == /etc/nginx/sites-available/* || "$config_path" == "$site" ]]
swapped=0
nginx_changed=0
drop_changed=0
smoke_pid=
rollback() {
  local status=$?
  trap - EXIT
  if [[ -n "$smoke_pid" ]]; then kill "$smoke_pid" 2>/dev/null || true; wait "$smoke_pid" 2>/dev/null || true; fi
  if (( status )); then
    printf 'MRMS activation stopped. Backup: %s\n' "$backup" >&2
    set +e
    if (( nginx_changed )); then
      sudo cp -p "$backup/nginx.conf" "$config_path" && sudo nginx -t && sudo systemctl reload nginx
    fi
    if (( swapped )); then
      [[ ! -e "$app" ]] || mv "$app" "$backup/failed-release"
      mv "$previous" "$app"
    fi
    if (( drop_changed )); then
      if sudo test -f "$backup/unit.conf"; then sudo cp -p "$backup/unit.conf" "$drop"; else sudo rm -f "$drop"; fi
      if sudo test -f "$backup/auth.env"; then sudo cp -p "$backup/auth.env" "$runtime_env"; else sudo rm -f "$runtime_env"; fi
      sudo systemctl daemon-reload
    fi
    if (( swapped )); then sudo systemctl restart "$service"; fi
  fi
  rm -f "$backup/db-url"
  if [[ -d "$stage" ]]; then mv "$stage" "$backup/staged-release"; fi
  exit "$status"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[[ -d "$app/.git" && ! -L "$app" && -f "$config_path" ]]
[[ "$(systemctl show "$service" -p WorkingDirectory --value)" == "$app" ]]
systemctl is-active --quiet "$service"
systemctl is-active --quiet "$original"
original_pid=$(systemctl show "$original" -p MainPID --value)
worker_pid=$(systemctl show "$worker" -p MainPID --value)
worker_started=$(systemctl show "$worker" -p ExecMainStartTimestampMonotonic --value)
service_pid=$(systemctl show "$service" -p MainPID --value)
node_exe=$(sudo readlink -f "/proc/$service_pid/exe")
[[ "$node_exe" =~ ^/[a-zA-Z0-9._/-]+/node$ && -x "$node_exe" ]]
[[ -z "$(ss -H -ltn 'sport = :13200')" ]]
original_http=$(curl -ksS --max-time 8 -o /dev/null -w '%{http_code}' https://192.168.128.139:8443/)
[[ "$original_http" =~ ^(200|301|302|303|307|308|401)$ ]]

git -C "$app" status --short --untracked-files=normal > "$backup/local-changes.txt"
git -C "$app" ls-files src/app src/proxy.ts migrations > "$backup/local-routes-and-migrations.txt"
printf 'MRMS source changes and route inventory saved to %s\n' "$backup"
# A local copy preserves ignored runtime configuration, report directories, and untracked integrations.
# The original directory stays in place until a verified staging build is ready.
tar -C "$app" --exclude='./node_modules' --exclude='./.next' -cf - . | tar -C "$stage" -xf -
git -C "$stage" fetch --no-tags https://github.com/franklinajithan/mieszko-ordering.git refs/heads/develop/retail-management
git -C "$stage" merge-base --is-ancestor "$commit" FETCH_HEAD
git -C "$stage" -c merge.autostash=false merge --ff-only "$commit"
# Changes to routes, external rewrites, access policy and proxy must be represented in the verified commit.
if ! git -C "$stage" diff --quiet "$commit" -- src/app src/lib/auth src/proxy.ts next.config.ts ||
   [[ -n "$(git -C "$stage" ls-files --others -- src/app src/lib/auth src/proxy.ts)" ]]; then
  printf 'Office-only routes or access configuration need review before this release can protect them. See %s/local-changes.txt.\n' "$backup" >&2
  exit 1
fi
sudo python3 - "$config_path" > "$backup/nginx-cutover.conf" <<'PY_NGINX'
import pathlib, re, sys
site = pathlib.Path(sys.argv[1])
base = site.read_text()
active = '\n'.join(line.split('#', 1)[0] for line in base.splitlines())
if len(re.findall(r'\bserver\s*\{', active)) != 1 or len(re.findall(r'\blocation\s+', active)) != 1:
    raise SystemExit('The enabled site must have one MRMS server and one root location.')
if not re.search(r'\blisten\s+[^;]*\b8444\b[^;]*\bssl\b', active) or re.search(r'\b(?:8443|3100)\b', active):
    raise SystemExit('The site does not look isolated to MRMS HTTPS port 8444.')
if (not re.search(r'\ballow\s+[^;]+;', active) or not re.search(r'\bdeny\s+all;', active)
        or re.search(r'\ballow\s+all;', active)):
    raise SystemExit('Office LAN allow/deny directives need to be verified before Basic authentication is removed.')
if re.search(r'\b(?:include|rewrite|real_ip_header|satisfy|error_page|proxy_cache)\s+', active):
    raise SystemExit('The site has indirect or custom request policy that requires review.')
location = list(re.finditer(r'(?ms)^(?P<indent>[ \t]*)location\s+/\s*\{(?P<body>[^{}]*)^\s*\}', base))
if len(location) != 1 or not re.search(r'(?m)^\s*proxy_pass\s+http://127\.0\.0\.1:3200\s*;', location[0]['body']):
    raise SystemExit('Expected a direct loopback proxy for MRMS at port 3200.')
match = location[0]
indent = match['indent']
body = re.sub(r'(?im)^\s*proxy_set_header\s+(?:Host|X-MRMS-Client-IP|X-Forwarded-(?:Host|Proto|Port|For|Server)|X-Real-IP|Forwarded|Authorization)\s+[^;]+;[ \t]*$', '', match['body'])
proxy_headers = [
    'Host 192.168.128.139:8444', 'X-Forwarded-Host 192.168.128.139:8444',
    'X-Forwarded-Proto https', 'X-Forwarded-Port 8444', 'X-MRMS-Client-IP $realip_remote_addr',
    'X-Forwarded-For $realip_remote_addr', 'X-Real-IP $realip_remote_addr', 'Forwarded ""', 'Authorization ""',
]
headers = '\n'.join(f'{indent}    proxy_set_header {entry};' for entry in proxy_headers)
cutover = re.sub(r'(?im)^\s*auth_basic(?:_user_file)?\s+[^;]+;[ \t]*$', '', body)
updated = base[:match.start()] + f'{indent}location / {{\n{headers}\n{indent}    auth_basic off;\n{cutover.rstrip()}\n{indent}}}' + base[match.end():]
print(updated, end='')
PY_NGINX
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
export DATABASE_URL
sudo -u postgres pg_dump -Fc --no-password -p "$db_port" -d "$db" > "$backup/database.pgdump"
pg_restore -l "$backup/database.pgdump" >/dev/null

cd "$stage"
npm ci --include=dev --no-audit --no-fund
npx next typegen
npx tsc --noEmit
env -u DATABASE_URL npm run test -- --maxWorkers=2
NEXT_TELEMETRY_DISABLED=1 npm run build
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
  if [[ "$("${db_psql[@]}" -Atc "$marker")" != t ]]; then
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
  cat <<'SQL'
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
}

"$node_exe" node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 13200 > "$backup/stage.log" 2>&1 &
smoke_pid=$!
check_app 13200
# Test a real login against the staging process before disabling Nginx Basic Auth.
python3 - "$origin" <<'PY'
import getpass, http.client, sys, urllib.parse
origin = sys.argv[1]
conn = http.client.HTTPConnection('127.0.0.1', 13200, timeout=15)
headers = {'Host': '192.168.128.139:8444', 'X-Forwarded-Proto': 'https',
           'X-MRMS-Client-IP': '127.0.0.1', 'Origin': origin, 'Content-Type': 'application/x-www-form-urlencoded'}
with open('/dev/tty', 'r+') as terminal:
    terminal.write('Verify an MRMS Super Admin sign-in. Username: ')
    terminal.flush()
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
conn.request('GET', '/api/products', headers=headers)
resp = conn.getresponse()
resp.read()
if resp.status != 200:
    raise SystemExit('Verify with an active Super Admin who has completed any required password change.')
conn.request('POST','/api/identity','action=sign-out', headers)
resp = conn.getresponse()
resp.read()
if resp.status != 303:
    raise SystemExit('The verified session could not sign out.')
PY
kill "$smoke_pid"
wait "$smoke_pid" || true
smoke_pid=

cd /home/backend
sudo install -d -m 0750 /etc/mieszko-mrms-auth
sudo install -d -m 0755 "$drop_dir"
drop_changed=1
{
  printf 'DATABASE_URL="%s"\n' "$DATABASE_URL"
  printf 'MRMS_AUTH_ORIGIN=%s\nAPP_URL=%s\nMRMS_AUTH_AUDIT_KEY=%s\n' "$origin" "$origin" "$existing_key"
  printf 'MRMS_AUTH_ENFORCE=1\nMRMS_AUTH_ALLOW_LOCAL_HTTP=0\nMRMS_DELIVERY_IMPORT_ENABLED=1\nMRMS_INVOICES_ENABLED=1\n'
} | sudo install -m 0600 /dev/stdin "$runtime_env"
{
  printf '[Service]\nEnvironmentFile=%s\nExecStart=\n' "$runtime_env"
  printf 'ExecStart=%s %s/node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3200\n' "$node_exe" "$app"
} | sudo install -m 0644 /dev/stdin "$drop"
sudo systemctl daemon-reload

mv "$app" "$previous"
swapped=1
mv "$stage" "$app"
sudo systemctl restart "$service"
check_app 3200
[[ "$(ss -H -ltn 'sport = :3200' | awk '{print $4}')" == 127.0.0.1:3200 ]]

nginx_changed=1
sudo cp "$backup/nginx-cutover.conf" "$config_path"
sudo nginx -t
sudo systemctl reload nginx
[[ "$(curl -ksS --max-time 10 -o /dev/null -w '%{http_code}' "$origin/login")" == 200 ]]
[[ "$(curl -ksS --max-time 10 -o /dev/null -w '%{http_code}' "$origin/api/products")" == 401 ]]
[[ "$(curl -ksS --max-time 8 -o /dev/null -w '%{http_code}' https://192.168.128.139:8443/)" == "$original_http" ]]
[[ "$(systemctl show "$original" -p MainPID --value)" == "$original_pid" ]]
worker_after=$(systemctl show "$worker" -p MainPID --value)
if [[ "$worker_after" != "$worker_pid" ]]; then
  # Allow a one-shot worker to finish naturally while the app is building.
  [[ "$worker_after" == 0 && "$worker_pid" != 0 ]]
  [[ "$(systemctl show "$worker" -p ExecMainStartTimestampMonotonic --value)" == "$worker_started" ]]
fi
printf 'MRMS %s is ready. Restore files and the database backup are in %s\n' "$origin" "$backup"
