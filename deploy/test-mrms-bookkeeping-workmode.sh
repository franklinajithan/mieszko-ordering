#!/usr/bin/env bash
# Isolated test-only workflow. Never deploys, starts office jobs or sets up live credentials.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
case "${1:-}" in
  '') mode=api ;;
  --browser) mode=browser ;;
  *) printf 'Usage: %s [--browser]\n' "$0" >&2; exit 2 ;;
esac
if [[ $# -gt 1 ]]; then exit 2; fi
command -v node >/dev/null && command -v npm >/dev/null
node -e 'if (+process.versions.node.split(".")[0] < 22) { console.error("Use Node 22 or newer."); process.exit(1); }'
for f in .env .env.local .env.production .env.production.local .env.test .env.test.local; do
  if [[ -e "$f" || -L "$f" ]]; then
    printf 'Stop: %s exists. Use a fresh development checkout without office secrets.\n' "$f" >&2
    exit 1
  fi
done
unset DATABASE_URL OPENAI_API_KEY MRMS_AUTH_AUDIT_KEY MRMS_TEST_AUDIT_KEY MRMS_TEST_HTTPS
export MRMS_INVOICE_SCAN_ALLOW_EXTERNAL=0
if [[ ! -x node_modules/.bin/playwright ]] || ! sha256sum --status --check node_modules/.mrms-workmode-lock 2>/dev/null; then
  npm ci --no-audit --no-fund
  sha256sum package-lock.json > node_modules/.mrms-workmode-lock
fi
npm run test -- src/lib/dashboard src/lib/invoices src/components/layout/navigation.test.ts src/components/order-sheet/seasonal-planning.test.ts src/components/grid/workbook-grid-model.test.ts src/services/orders/whole-case-plan.test.ts src/lib/adm/calendar.test.ts src/lib/deliveries/catalogue-suggestion.test.ts
npm run build -- --webpack
args=(tests/e2e/mrms-invoices.spec.ts tests/e2e/mrms-delivery-import.spec.ts tests/e2e/mrms-payment-book-handoff.spec.ts tests/e2e/mrms-requirements-audit.spec.ts tests/e2e/mrms-store-sales-dashboard.spec.ts)
if [[ $mode == api ]]; then
  args+=(-g 'reports the latest barcode|attaches a PDF|compares confirmed order|prioritizes incomplete invoice|Payment Book|records separate receiving|allocates verified|internal Payment Book handoff|whole-case workbook|ADM verified zeros|historical supplier-code|Hayes and Watford pilot|manual booking evidence|Hayes allocation revisions|Watford pilot allocates')
fi
MRMS_TEST_ENFORCE=1 ./node_modules/.bin/playwright test "${args[@]}"
printf 'MRMS bookkeeping %s tests passed using synthetic data. No office deployment was performed.\n' "$mode"
