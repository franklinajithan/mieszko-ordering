#!/usr/bin/env bash
set +x
set -euo pipefail

mode=${1:-bootstrap}
if [[ $# -gt 1 || ( "$mode" != bootstrap && "$mode" != --recover ) ]]; then
  printf 'Usage: bash deploy/initialize-admin.sh [--recover]\n' >&2
  exit 2
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
test -x node_modules/.bin/tsx
exec 3<>/dev/tty
printf 'Super Admin username: ' >&3
IFS= read -r admin_user <&3
printf 'Display name: ' >&3
IFS= read -r admin_name <&3
printf 'Password (at least 15 characters): ' >&3
IFS= read -rs admin_password <&3
printf '\nConfirm password: ' >&3
IFS= read -rs admin_confirmation <&3
printf '\n' >&3
exec 3>&-

if [[ "$admin_password" != "$admin_confirmation" ]]; then
  printf 'Passwords did not match.\n' >&2
  exit 1
fi
unset admin_confirmation
printf '%s\0%s\0%s' "$admin_user" "$admin_name" "$admin_password" |
  node_modules/.bin/tsx scripts/initialize-mrms-admin.ts "$mode"
unset admin_password
