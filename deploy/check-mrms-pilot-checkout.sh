#!/usr/bin/env bash
# Read-only checkout preflight. Does not build, migrate, edit services or contact the office database.
set -euo pipefail
usage() { printf 'Usage: %s <checkout> <expected-40-character-release-commit>\n' "$0" >&2; exit 2; }
[[ $# == 2 ]] || usage
checkout=$1
expected=$2
[[ "$expected" =~ ^[a-f0-9]{40}$ ]] || usage
actual=$(git -C "$checkout" rev-parse --verify HEAD)
[[ "$actual" == "$expected" ]] || { printf 'Wrong checkout commit: expected %s; got %s\n' "$expected" "$actual" >&2; exit 1; }
[[ -z "$(git -C "$checkout" status --porcelain --untracked-files=no)" ]] ||
  { printf 'Tracked checkout files have local modifications; stop and review.\n' >&2; exit 1; }
for path in package-lock.json \
  migrations/manual/2026-12-19-mrms-invoice-scans.sql \
  migrations/manual/2026-12-19-mrms-delivery-document-kinds.sql \
  migrations/manual/2026-12-19-mrms-order-invoice-evidence.sql \
  migrations/manual/2026-12-19-mrms-order-workbooks.sql \
  migrations/manual/2026-12-19-mrms-payment-book-imports.sql \
  migrations/manual/2026-12-19-mrms-payment-book-reviews.sql \
  migrations/manual/2026-12-19-mrms-payment-book-handoffs.sql \
  migrations/manual/2026-12-19-mrms-receiving-issues.sql \
  migrations/manual/2026-12-19-mrms-claim-drafts.sql \
  migrations/manual/2026-12-19-mrms-claim-dispatch-evidence.sql \
  migrations/manual/2026-12-19-mrms-settlement-review.sql \
  migrations/manual/2026-12-21-mrms-manual-booking-evidence.sql \
  migrations/manual/2026-12-21-mrms-line-allocations.sql \
  migrations/manual/2026-12-22-mrms-claim-credit-allocations.sql \
  migrations/manual/2026-12-22-mrms-claim-followups.sql \
  migrations/manual/2026-12-22-mrms-booking-preflight.sql \
  migrations/manual/2026-12-22-mrms-catalogue-followups.sql \
  migrations/manual/2026-12-22-mrms-invoice-tax-review.sql \
  'src/app/bookkeeping/catalogue/page.tsx' \
  'src/app/deliveries/[id]/catalogue/[row]/page.tsx' \
  'src/app/bookkeeping/closeout/page.tsx' \
  'src/lib/invoices/bookkeeping-closeout.ts' \
  'src/app/invoices/[id]/tax-review/page.tsx' \
  'src/app/invoices/[id]/settlement/page.tsx' \
  'src/app/invoices/[id]/receiving-issues/page.tsx' \
  'src/app/invoices/[id]/order-check/page.tsx'; do
  git -C "$checkout" cat-file -e "$expected:$path" ||
    { printf 'Expected release file is missing: %s\n' "$path" >&2; exit 1; }
done
node_version=$(node --version)
[[ "$node_version" =~ ^v([0-9]+)\.[0-9]+\.[0-9]+$ ]] && (( BASH_REMATCH[1] >= 22 )) ||
  { printf 'Use the approved pilot Node runtime (22 or later); got %s.\n' "$node_version" >&2; exit 1; }
printf 'Checkout preflight passed for %s (%s). No office compatibility check or deployment was performed.\n' "$actual" "$node_version"

