#!/usr/bin/env bash
# Run from a staged release after applying the reviewed identity migration.
# Never allow inherited shell tracing to record credentials.
set +x
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
test -x node_modules/.bin/tsx
exec 3<>/dev/tty
printf 'Initial administrator username: ' >&3
IFS= read -r admin_user <&3
printf 'Initial administrator password: ' >&3
IFS= read -rs admin_password <&3
printf '\nConfirm administrator password: ' >&3
IFS= read -rs admin_confirmation <&3
printf '\n' >&3
exec 3>&-

if [[ "$admin_password" != "$admin_confirmation" ]]; then
  printf 'Passwords did not match.\n' >&2
  exit 1
fi
unset admin_confirmation
printf '%s\0%s' "$admin_user" "$admin_password" | node_modules/.bin/tsx scripts/initialize-mrms-admin.ts
unset admin_password
