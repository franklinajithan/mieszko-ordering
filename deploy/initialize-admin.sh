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
while true; do
  printf 'Super Admin username: ' >&3
  IFS= read -r admin_user <&3
  printf 'Display name: ' >&3
  IFS= read -r admin_name <&3
  printf 'New MRMS password (at least 15 characters, hidden): ' >&3
  IFS= read -rs admin_password <&3
  printf '\nConfirm password: ' >&3
  IFS= read -rs admin_confirmation <&3
  printf '\n' >&3

  if [[ "$admin_password" != "$admin_confirmation" ]]; then
    unset admin_password admin_confirmation
    printf 'Passwords did not match. Try again, or press Ctrl+C to stop.\n' >&2
    continue
  fi
  unset admin_confirmation
  if printf '%s\0%s\0%s' "$admin_user" "$admin_name" "$admin_password" |
      node --import tsx scripts/initialize-mrms-admin.ts "$mode"; then
    unset admin_password
    break
  else
    status=$?
    unset admin_password
    if [[ "$status" -ne 2 ]]; then
      exit "$status"
    fi
    printf 'Try again, or press Ctrl+C to stop.\n' >&2
  fi
done
exec 3>&-
