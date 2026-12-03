#!/usr/bin/env bash
# Read-only check of the existing application on loopback.
set -euo pipefail

port=${1:-3100}
if [[ ! "$port" =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  printf 'Expected a loopback TCP port from 1 to 65535.\n' >&2
  exit 2
fi
command -v curl >/dev/null
status=$(curl --noproxy '*' --silent --connect-timeout 2 --max-time 5 \
  --output /dev/null --write-out '%{http_code}' "http://127.0.0.1:$port/setup") || {
  printf 'Loopback readiness request failed.\n' >&2
  exit 1
}
if [[ "$status" != 200 ]]; then
  printf 'Loopback readiness returned HTTP %s.\n' "$status" >&2
  exit 1
fi
printf 'Loopback readiness returned HTTP 200.\n'
