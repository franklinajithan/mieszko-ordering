#!/usr/bin/env bash
# Pin and qualify a dedicated MRMS bookkeeping service. No office/proxy/worker discovery or writes.
set -Eeuo pipefail
umask 077

die() { printf 'MRMS release: %s\n' "$*" >&2; exit 1; }
usage() {
  cat <<'EOF'
Usage:
  release-mrms-bookkeeping.sh --check CHECKOUT RELEASE_SHA
  release-mrms-bookkeeping.sh --activate CHECKOUT RELEASE_SHA RELEASE_ROOT UNIT PGSERVICE DB_NAME PG_PORT SMOKE_SCRIPT
Run --activate only on the approved Ubuntu pilot host as the dedicated service user.
RELEASE_ROOT must have releases/ and a current symlink into releases/.
UNIT must be the preconfigured mrms-bookkeeping-*.service user unit.
SMOKE_SCRIPT is an independently reviewed private executable; see the runbook.
EOF
}
[[ $# -ge 1 ]] || { usage; exit 2; }
mode=$1
[[ "$mode" == --help ]] && { usage; exit 0; }
[[ ( "$mode" == --check && $# == 3 ) || ( "$mode" == --activate && $# == 9 ) ]] || { usage; exit 2; }
[[ "$3" =~ ^[a-f0-9]{40}$ ]] || die 'Expected a full release commit SHA.'
checkout=$(realpath -e -- "$2") || die 'Checkout not found.'
release=$3
[[ "$(git -C "$checkout" rev-parse HEAD)" == "$release" ]] || die 'Checkout HEAD does not match the approved release.'
[[ -z "$(git -C "$checkout" status --porcelain --untracked-files=all)" ]] || die 'Use a clean dedicated checkout.'
git -C "$checkout" cat-file -e "$release:deploy/check-mrms-pilot-checkout.sh" || die 'Missing pinned checkout validator.'
bash "$checkout/deploy/check-mrms-pilot-checkout.sh" "$checkout" "$release"
migrations=(
  2026-12-19-mrms-invoice-scans.sql
  2026-12-19-mrms-order-invoice-evidence.sql
  2026-12-19-mrms-order-workbooks.sql
  2026-12-19-mrms-payment-book-imports.sql
  2026-12-19-mrms-receiving-issues.sql
  2026-12-19-mrms-claim-drafts.sql
  2026-12-19-mrms-claim-dispatch-evidence.sql
  2026-12-19-mrms-settlement-review.sql
)
if [[ "$(git -C "$checkout" cat-file -t "$release:migrations/manual/2026-12-19-mrms-delivery-document-kinds.sql" 2>/dev/null || true)" == blob ]]; then
  migrations=("${migrations[0]}" 2026-12-19-mrms-delivery-document-kinds.sql "${migrations[@]:1}")
fi
[[ "$(git -C "$checkout" cat-file -t "$release:migrations/manual/2026-12-19-mrms-payment-book-reviews.sql" 2>/dev/null || true)" != blob ]] ||
  migrations+=(2026-12-19-mrms-payment-book-reviews.sql)
migrations+=(2026-12-19-mrms-payment-book-handoffs.sql)
migrations+=(2026-12-21-mrms-manual-booking-evidence.sql)
migrations+=(2026-12-21-mrms-line-allocations.sql)
migrations+=(2026-12-22-mrms-claim-credit-allocations.sql)
migrations+=(2026-12-22-mrms-claim-followups.sql)
migrations+=(2026-12-22-mrms-booking-preflight.sql)
migrations+=(2026-12-22-mrms-catalogue-followups.sql)
migrations+=(2026-12-22-mrms-invoice-tax-review.sql)
# Never silently omit a new bookkeeping migration from an approved release.
known=$(printf '%s\n' "${migrations[@]}" | sort)
seen=$(git -C "$checkout" ls-tree --name-only "$release" migrations/manual/ |
  sed -n 's#^migrations/manual/\(2026-12-\(19\|21\|22\)-mrms-.*\.sql\)$#\1#p' | sort)
[[ "$known" == "$seen" ]] || die 'Unreviewed or missing migrations; reconcile the ordered release list.'
for name in "${migrations[@]}"; do
  git -C "$checkout" cat-file -e "$release:migrations/manual/$name" || die "Missing $name"
  [[ "$(head -n1 "$checkout/migrations/manual/$name")" == 'BEGIN;' &&
     "$(tail -n1 "$checkout/migrations/manual/$name")" == 'COMMIT;' ]] || die "Unsupported transaction wrapper: $name"
  if sed '1d;$d' "$checkout/migrations/manual/$name" | grep -Ei '^[[:space:]]*(BEGIN|START TRANSACTION|COMMIT|END|ROLLBACK|ABORT)[[:space:]]*;' >/dev/null; then
    die "Unexpected transaction directive: $name"
  fi
done
if [[ "$mode" == --check ]]; then
  printf '%s\n' 'Read-only release preflight passed. This does not validate the office host or enable the pilot.'
  exit 0
fi

[[ $EUID -ne 0 ]] || die 'Use the dedicated non-root pilot service account.'
[[ "$(uname -s)" == Linux ]] || die 'Activation requires the approved Ubuntu host.'
for utility in systemctl npm pg_dump pg_restore psql flock tar mv readlink stat timeout; do
  command -v "$utility" >/dev/null || die "Required command unavailable: $utility"
done
root=$(realpath -e -- "$4") || die 'Release root not found.'
unit=$5 pg_service=$6 db=$7 pg_port=$8
smoke=$(realpath -e -- "$9") || die 'Independent smoke verifier not found.'
[[ "$unit" =~ ^mrms-bookkeeping-[a-zA-Z0-9_-]+\.service$ ]] || die 'Refusing to manage a non-bookkeeping pilot unit.'
[[ "$pg_service" =~ ^[[:alnum:]_-]+$ && "$db" =~ ^[[:alnum:]_-]+$ ]] || die 'Invalid libpq service or database name.'
[[ "$pg_port" =~ ^[1-9][0-9]{0,4}$ ]] && (( pg_port <= 65535 )) || die 'Invalid PostgreSQL port.'
private_path() {
  local modebits
  [[ -O "$1" ]] || return 1
  modebits=$(stat -Lc '%a' -- "$1")
  (( (8#$modebits & 0022) == 0 ))
}
[[ "$root" != / && -d "$root/releases" && ! -L "$root/releases" &&
   -L "$root/current" && -f "$smoke" && -x "$smoke" ]] || die 'Provision a dedicated release root and a smoke verifier first.'
for path in "$root" "$root/releases" "$smoke" "$(dirname -- "$smoke")"; do
  private_path "$path" || die 'Release and smoke paths must be owned by the operator and not group/world-writable.'
done
[[ ! -L "$root/.release.lock" ]] || die 'Unexpected release lock symlink.'
exec 9>>"$root/.release.lock"
flock -n 9 || die 'Another release is running.'
previous=$(realpath -e -- "$root/current") || die 'Current release link is broken.'
[[ "$previous" == "$root/releases/"* && -d "$previous" ]] || die 'Current release must be inside the managed releases directory.'
target="$root/releases/$release"
[[ ! -e "$target" && ! -L "$target" ]] || die 'A target directory already exists. Reconcile the prior attempt before retrying.'
ctl() { systemctl --user "$@"; }
[[ "$(ctl show "$unit" -p WorkingDirectory --value)" == "$root/current" ]] ||
  die 'Pilot unit WorkingDirectory must be the managed current link.'
ctl is-active --quiet "$unit" || die 'Existing pilot service must be healthy and active.'
pid=$(ctl show "$unit" -p MainPID --value)
[[ "$pid" =~ ^[1-9][0-9]*$ && "$(readlink -f -- "/proc/$pid/cwd")" == "$previous" ]] ||
  die 'Existing service process did not resolve to the managed release.'

# Match the running instance and backup connection without printing a URL or credentials.
verify_process() {
  local pid=$1
  node - "$pid" "$db" "$pg_port" <<'JS'
const fs = require("node:fs");
try {
  const [pid, db, port] = process.argv.slice(2);
  const entries = fs.readFileSync("/proc/" + pid + "/environ", "utf8").split("\0").filter(Boolean);
  const env = Object.fromEntries(entries.map(x => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=")+1)]));
  const u = new URL(env.DATABASE_URL);
  const https = new URL(env.MRMS_AUTH_ORIGIN);
  if (!["postgresql:","postgres:"].includes(u.protocol) || u.hostname !== "127.0.0.1" ||
      decodeURIComponent(u.pathname) !== "/" + db || (u.port || "5432") !== port ||
      [...u.searchParams.keys()].some(k => !["sslmode","connect_timeout","application_name"].includes(k)) ||
      env.MRMS_AUTH_ENFORCE !== "1" || env.MRMS_AUTH_ALLOW_LOCAL_HTTP === "1" ||
      env.MRMS_INVOICE_SCAN_ALLOW_EXTERNAL !== "0" || https.protocol !== "https:") process.exit(1);
  for (const k of ["MRMS_BOOKKEEPING_QUEUE_ENABLED","MRMS_DELIVERY_IMPORT_ENABLED","MRMS_INVOICES_ENABLED",
    "MRMS_INVOICE_SCAN_ENABLED","MRMS_PAYMENT_BOOK_IMPORT_ENABLED","MRMS_RECEIVING_ISSUES_ENABLED"]) {
    if (env[k] !== "1") process.exit(1);
  }
} catch { process.exit(1); }
JS
}
verify_process "$pid" || die 'Configure the dedicated pilot service with enforced HTTPS auth, local pilot DB and external extraction off.'
# Require an independently reviewed, pinned-to-host smoke run before any migration or switching.
timeout 45 "$smoke" baseline "$previous" "$unit" || die 'Existing pilot smoke verification failed.'
# Do not let a libpq service, PGHOSTADDR, or other environment silently choose a different host.
dsn="service=$pg_service host=127.0.0.1 hostaddr=127.0.0.1 port=$pg_port dbname=$db"
sql() { psql -X -w --set=ON_ERROR_STOP=1 --dbname="$dsn" "$@"; }
identity=$(sql -Atq -c 'SELECT current_database(),inet_server_addr()::text,inet_server_port()') ||
  die 'Cannot validate the libpq service.'
case "$identity" in
  "$db|127.0.0.1/32|$pg_port"|"$db|127.0.0.1|$pg_port") ;;
  *) die 'libpq service does not match the expected local pilot database.' ;;
esac
signature=$(sql -Atq -c "SELECT to_regclass('mrms_invoice.invoices') IS NOT NULL AND to_regclass('mrms_delivery.observations') IS NOT NULL AND to_regclass('mrms_identity.users') IS NOT NULL") ||
  die 'Cannot check schema prerequisites.'
[[ "$signature" == t ]] || die 'Qualified baseline schema is missing; no bootstrap is performed.'

work=$(mktemp -d "$root/.stage.XXXXXXXX")
backup=$(mktemp -d "$root/.backup.XXXXXXXX")
link="$work/current"
switched=0
phase=prepare
finish() {
  local rc=$?
  trap - EXIT
  if (( rc != 0 )); then
    printf 'MRMS release failed during %s. Evidence and any database snapshot: %s\n' "$phase" "$backup" >&2
    if (( switched )); then
      if ln -s -- "$previous" "$link" && mv -Tf -- "$link" "$root/current" && ctl restart "$unit" &&
         timeout 45 "$smoke" rollback "$previous" "$unit"; then
        printf '%s\n' 'Previous application restored and verified. Applied additive migrations remain.' >&2
      else
        printf '%s\n' 'Manual recovery is required. Do not restore the database over new transactions.' >&2
      fi
    fi
  fi
  # Keep backups and failed pinned release for inspection; clean only the private staging area.
  rm -rf -- "$work"
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$work/app"
git -C "$checkout" archive "$release" | tar -x -C "$work/app"
printf '%s\n' "$release" >"$work/app/.mrms-release-sha"
printf '%s\n' "$previous" >"$backup/previous-release"
printf '%s\n' "$release" >"$backup/requested-release"
phase=build
(
  cd "$work/app"
  env -i HOME="$work" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 npm ci --no-audit --no-fund
  env -i HOME="$work" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 npm run test -- --maxWorkers=2
  env -i HOME="$work" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 npm run build -- --webpack
) >"$backup/build.log" 2>&1
[[ -s "$work/app/.next/BUILD_ID" ]] || die 'Production build has no BUILD_ID.'
mv -T -- "$work/app" "$target"

phase=backup
pg_dump -w -Fc --dbname="$dsn" --file="$backup/database.pgdump"
[[ -s "$backup/database.pgdump" ]] || die 'Database backup was empty.'
pg_restore --list "$backup/database.pgdump" > "$backup/database.contents"
[[ -s "$backup/database.contents" ]] || die 'Backup verification failed.'
phase=migrate
{
  printf "%s\n" "SET LOCAL lock_timeout='7s';" "SET LOCAL statement_timeout='90s';" \
    "SELECT pg_advisory_xact_lock(497382431);"
  for name in "${migrations[@]}"; do
    printf '\n-- %s\n' "$name"
    sed '1d;$d' "$target/migrations/manual/$name"
  done
} >"$work/migrations.sql"
sql --single-transaction --file="$work/migrations.sql" >"$backup/migrations.log" 2>&1

phase=activate
ln -s -- "$target" "$link"
# Set the rollback guard before the switch; a failed move is safe to reconcile.
switched=1
mv -Tf -- "$link" "$root/current"
ctl restart "$unit"
phase=authenticate
pid=
for _ in {1..12}; do
  pid=$(ctl show "$unit" -p MainPID --value)
  if [[ "$pid" =~ ^[1-9][0-9]*$ && "$(readlink -f -- "/proc/$pid/cwd" 2>/dev/null || true)" == "$target" ]]; then break; fi
  pid=
  sleep 1
done
[[ -n "$pid" ]] || die 'Restarted process did not adopt the requested release.'
verify_process "$pid" || die 'Restarted process did not retain the approved safety settings.'
timeout 90 "$smoke" activated "$target" "$unit" || die 'Authenticated pilot smoke failed.'
printf 'MRMS bookkeeping pilot release %s verified. Backup: %s\n' "$release" "$backup"

