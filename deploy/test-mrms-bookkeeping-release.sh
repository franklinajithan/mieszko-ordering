#!/usr/bin/env bash
# Offline control-flow test. Uses a synthetic checkout, fake systemd and fake PostgreSQL executables.
set -Eeuo pipefail
umask 077
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
tmp=$(mktemp -d)
pids="$tmp/pids"
: > "$pids"
cleanup() { while read -r pid; do kill "$pid" 2>/dev/null || true; done < "$pids"; rm -rf -- "$tmp"; }
trap cleanup EXIT
repo="$tmp/source"
mkdir -p "$repo/deploy" "$repo/migrations/manual" "$tmp/bin"
git -C "$repo" init -q
cp "$here/release-mrms-bookkeeping.sh" "$repo/deploy/"
printf '#!/usr/bin/env bash\nexit 0\n' > "$repo/deploy/check-mrms-pilot-checkout.sh"
for file in "$here"/../migrations/manual/2026-12-{19,21,22}-mrms-*.sql; do
  printf 'BEGIN;\nSELECT 1;\nCOMMIT;\n' > "$repo/migrations/manual/$(basename "$file")"
done
commit() { git -C "$repo" add . && git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm fixture; }
commit
sha=$(git -C "$repo" rev-parse HEAD)
script="$repo/deploy/release-mrms-bookkeeping.sh"
"$script" --check "$repo" "$sha" >/dev/null
if "$script" --check "$repo" 0000000000000000000000000000000000000000 >/dev/null 2>&1; then exit 1; fi
touch "$repo/untracked"
if "$script" --check "$repo" "$sha" >/dev/null 2>&1; then exit 1; fi
rm "$repo/untracked"
printf 'BEGIN;\nSELECT 2;\nCOMMIT;\n' > "$repo/migrations/manual/2026-12-19-mrms-unreviewed.sql"
commit
if "$script" --check "$repo" "$(git -C "$repo" rev-parse HEAD)" >/dev/null 2>&1; then exit 1; fi
git -C "$repo" reset --hard -q "$sha"

cat > "$tmp/bin/npm" <<'EOF'
#!/usr/bin/env bash
set -eu
if [[ "$*" == *'run build'* ]]; then mkdir -p .next; echo mock > .next/BUILD_ID; fi
EOF
cat > "$tmp/bin/psql" <<'EOF'
#!/usr/bin/env bash
set -eu
case "$*" in
  *current_database*) echo 'mrms_pilot|127.0.0.1|5432';;
  *to_regclass*) echo t;;
  *--single-transaction*) echo migration >>"$TRACE";;
  *) exit 23;;
esac
EOF
cat > "$tmp/bin/pg_dump" <<'EOF'
#!/usr/bin/env bash
set -eu
echo backup >>"$TRACE"
[[ "${SIM_MODE}" != dumpfail ]] || exit 33
for arg in "$@"; do if [[ "$arg" == --file=* ]]; then printf 'mock data\n' >"${arg#--file=}"; fi; done
EOF
cat > "$tmp/bin/pg_restore" <<'EOF'
#!/usr/bin/env bash
set -eu
[[ "$1" == --list && -s "$2" ]]
echo 'mock backup catalogue'
EOF
cat > "$tmp/bin/systemctl" <<'EOF'
#!/usr/bin/env bash
set -eu
[[ "$1" == --user ]]
shift
case "$1 $3" in
  'show -p')
    case "$4" in
      WorkingDirectory) echo "$PILOT/current";;
      MainPID) cat "$PILOT/pid";;
      *) exit 72;;
    esac;;
  'is-active mrms-bookkeeping-fixture.service') exit 0;;
  'restart ')
    echo restart >>"$TRACE"
    cd "$PILOT/current"
    sleep 240 </dev/null >/dev/null 2>&1 &
    echo $! >"$PILOT/pid"
    echo $! >>"$MOCK_PIDS";;
  *) exit 72;;
esac
EOF
# Avoid $3 access for restart, which legitimately has only two positional arguments.
sed -i 's/"$1 $3"/"$1 ${3:-}"/' "$tmp/bin/systemctl"
cat > "$tmp/smoke" <<'EOF'
#!/usr/bin/env bash
set -eu
echo "$1" >>"$TRACE"
[[ "$1:$SIM_MODE" != activated:smokefail ]]
EOF
chmod 700 "$tmp/bin/"* "$tmp/smoke"
export PATH="$tmp/bin:$PATH" MOCK_PIDS="$pids" DATABASE_URL='postgresql://pilot@127.0.0.1:5432/mrms_pilot'
export MRMS_AUTH_ENFORCE=1 MRMS_AUTH_ORIGIN=https://fixture.invalid MRMS_INVOICE_SCAN_ALLOW_EXTERNAL=0
export MRMS_BOOKKEEPING_QUEUE_ENABLED=1 MRMS_DELIVERY_IMPORT_ENABLED=1 MRMS_INVOICES_ENABLED=1
export MRMS_INVOICE_SCAN_ENABLED=1 MRMS_PAYMENT_BOOK_IMPORT_ENABLED=1 MRMS_RECEIVING_ISSUES_ENABLED=1
run() {
  export SIM_MODE=$1 PILOT="$tmp/pilot-$1" TRACE="$tmp/trace-$1"
  mkdir -p "$PILOT/releases/old"
  ln -s "$PILOT/releases/old" "$PILOT/current"
  systemctl --user restart mrms-bookkeeping-fixture.service
  : >"$TRACE"
  if "$script" --activate "$repo" "$sha" "$PILOT" mrms-bookkeeping-fixture.service fixture mrms_pilot 5432 "$tmp/smoke" >"$tmp/out-$1" 2>&1; then
    [[ "$1" == success ]] || { cat "$tmp/out-$1"; return 1; }
  else
    [[ "$1" != success ]] || { cat "$tmp/out-$1"; return 1; }
  fi
  case "$1" in
    success)
      [[ "$(realpath "$PILOT/current")" == "$PILOT/releases/$sha" ]]
      diff -u <(printf 'baseline\nbackup\nmigration\nrestart\nactivated\n') "$TRACE";;
    dumpfail)
      [[ "$(realpath "$PILOT/current")" == "$PILOT/releases/old" ]]
      diff -u <(printf 'baseline\nbackup\n') "$TRACE";;
    smokefail)
      [[ "$(realpath "$PILOT/current")" == "$PILOT/releases/old" ]]
      diff -u <(printf 'baseline\nbackup\nmigration\nrestart\nactivated\nrestart\nrollback\n') "$TRACE";;
  esac
}
run success
run dumpfail
run smokefail
printf '%s\n' 'Release harness passed: pin, clean checkout, migration allowlist, ordered backup, cutover, failure before switch, rollback.'
