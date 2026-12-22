#!/usr/bin/env bash
# Prepare a pinned private GitHub release, then optionally invoke the guarded
# existing Ubuntu pilot installer. No credentials embedded; no implicit activation.
set -Eeuo pipefail
umask 077
repo='https://github.com/franklinajithan/mieszko-ordering.git'
die(){ printf 'MRMS fetch: %s\n' "$*" >&2; exit 1; }
usage(){
  cat <<'USAGE'
Usage:
  fetch-mrms-bookkeeping-release.sh --prepare CHECKOUT_ROOT RELEASE_SHA
  fetch-mrms-bookkeeping-release.sh --activate CHECKOUT_ROOT RELEASE_SHA RELEASE_ROOT UNIT PGSERVICE DB_NAME PG_PORT SMOKE_SCRIPT
Use a separate private checkout root, not the current service or office repository.
--prepare fetches an exact GitHub commit and runs read-only release preflight.
--activate is explicit and forwards to the existing guarded release script.
Configure authenticated Git access, the dedicated Ubuntu pilot unit/database,
TLS and reviewed smoke verifier before activation. Never put credentials in arguments.
USAGE
}
[[ $# -ge 1 ]] || { usage; exit 2; }
mode=$1
[[ "$mode" == --help ]] && { usage; exit 0; }
[[ ( "$mode" == --prepare && $# == 3 ) || ( "$mode" == --activate && $# == 9 ) ]] || { usage; exit 2; }
[[ "$3" =~ ^[a-f0-9]{40}$ ]] || die 'Supply the approved full commit SHA, not a branch.'
[[ $EUID -ne 0 ]] || die 'Run as the dedicated non-root service account.'
root=$(realpath -e -- "$2") || die 'Create a separate private checkout root first.'
[[ -d "$root" && "$root" != / && ! -L "$2" && -O "$root" ]] || die 'Use an owned, non-symlink checkout root.'
modebits=$(stat -Lc '%a' -- "$root")
(( (8#$modebits & 0022) == 0 )) || die 'Checkout root must not be group/world writable.'
sha=$3
target="$root/$sha"
validate(){
  [[ -d "$target/.git" && ! -L "$target" && -O "$target" ]] || die 'Unexpected existing checkout path.'
  [[ "$(git -C "$target" config --get remote.origin.url)" == "$repo" ]] || die 'Unexpected checkout origin.'
  [[ "$(git -C "$target" rev-parse --verify HEAD)" == "$sha" ]] || die 'Existing checkout commit differs.'
  [[ -z "$(git -C "$target" status --porcelain --untracked-files=all)" ]] || die 'Existing checkout has local changes; do not overwrite.'
}
if [[ -e "$target" || -L "$target" ]]; then
  validate
else
  # Work in a fresh private directory. Only install the fully verified checkout;
  # a failed fetch cannot overwrite or switch an existing release.
  stage=$(mktemp -d "$root/.fetch.XXXXXXXX")
  cleanup(){ rm -rf -- "$stage"; }
  trap cleanup EXIT
  git -C "$stage" init --quiet
  git -C "$stage" remote add origin "$repo"
  git -C "$stage" fetch --quiet --depth 1 --no-tags origin "$sha" || die 'Fetch failed. Check Git credentials, trusted TLS and approved commit.'
  [[ "$(git -C "$stage" rev-parse --verify FETCH_HEAD)" == "$sha" ]] || die 'Fetched commit does not match the pin.'
  git -C "$stage" checkout --quiet --detach "$sha"
  [[ -z "$(git -C "$stage" status --porcelain --untracked-files=all)" ]] || die 'Fetched checkout is not clean.'
  # No clobber even when a concurrent operator has already prepared it.
  mv -T --no-clobber -- "$stage" "$target"
  [[ ! -e "$stage" ]] || die 'Another checkout already exists; rerun --prepare to verify it.'
  trap - EXIT
  validate
fi
script="$target/deploy/release-mrms-bookkeeping.sh"
[[ -f "$script" && ! -L "$script" ]] || die 'Pinned release installer missing.'
bash "$script" --check "$target" "$sha"
if [[ "$mode" == --prepare ]]; then
  printf 'Prepared verified checkout: %s\nNo service, database or live record was changed.\n' "$target"
else
  # The original installer independently checks service identity, exact database,
  # backup, migrations, authenticated smoke test and rollback.
  bash "$script" --activate "$target" "$sha" "$4" "$5" "$6" "$7" "$8" "$9"
fi
