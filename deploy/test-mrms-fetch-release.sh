#!/usr/bin/env bash
# Local fake Git remote only. Exercises wrapper without contacting office or GitHub.
set -Eeuo pipefail
umask 077
script=$(realpath "$(dirname "$0")/fetch-mrms-bookkeeping-release.sh")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
repo="$work/fake-repo"
root="$work/checkouts"
mkdir "$repo" "$root"
git -C "$repo" init --quiet
mkdir "$repo/deploy"
cat > "$repo/deploy/release-mrms-bookkeeping.sh" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$(git -C "$2" rev-parse HEAD)" == "$3" ]]
printf '%s\n' "$1" >> "$MOCK_LOG"
if [[ "$1" == --activate ]]; then
  [[ $# == 9 && "$4" == '/test/release' && "$5" == 'mrms-bookkeeping-test.service' && "$6" == 'test-service' && "$7" == 'test_db' && "$8" == '5432' && "$9" == '/test/smoke' ]]
fi
MOCK
git -C "$repo" add .
git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit --quiet -m fixture
sha=$(git -C "$repo" rev-parse HEAD)
export MOCK_LOG="$work/actions"
# Use Git's documented URL rewrite ONLY for this isolated fake repository.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$repo.insteadOf" GIT_CONFIG_VALUE_0='https://github.com/franklinajithan/mieszko-ordering.git'
export GIT_ALLOW_PROTOCOL=file
bash "$script" --prepare "$root" "$sha"
[[ "$(git -C "$root/$sha" rev-parse HEAD)" == "$sha" ]]
[[ "$(cat "$MOCK_LOG")" == --check ]]
bash "$script" --prepare "$root" "$sha"
[[ "$(grep -c '^--check$' "$MOCK_LOG")" == 2 ]]
if bash "$script" --prepare "$root" main; then exit 1; fi
if bash "$script" --prepare "$root" "$(printf 'f%.0s' {1..40})"; then exit 1; fi
[[ -d "$root/$sha" ]]
touch "$root/$sha/local-edit"
if bash "$script" --prepare "$root" "$sha"; then exit 1; fi
rm "$root/$sha/local-edit"
bash "$script" --activate "$root" "$sha" /test/release mrms-bookkeeping-test.service test-service test_db 5432 /test/smoke
[[ "$(grep -c '^--activate$' "$MOCK_LOG")" == 1 ]]
printf '%s\n' 'Fetch wrapper harness passed: exact pin, reuse, bad SHA refusal, dirty refusal, explicit activation forwarding.'
