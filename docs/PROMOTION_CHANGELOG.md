# Promotion management changelog

## 2 December 2026

- Added product search and London observation date ranges to staged extraction reports and Excel exports.

- Added spreadsheet paste for edited offers, dates, open-ended status, brands and units.

- Added a verification workbook for expected and observed promotions, with check timestamps and comparison outcomes.

- Added configurable staged store selection, concurrency and search timeouts, plus graceful interruption and aggregate progress with a 24-hour warning.

- Added a shop filter and Excel export for failed and unverified checks in staged Extraction History.

## 1 December 2026

- Added reliable incomplete drafts, revision checking, session recovery and clearer save failures.
- Integrated canonical brands, aliases, assignments and product image management with the promotion catalogue.
- Preserved the original A4 poster design for print, PDF, high-resolution JPG and PNG, plus selected and ZIP downloads.
- Added the UK-day Promotion Register, row validation, revisions, Excel export and historical reprint eligibility.
- Added internal dashboard metrics and register-backed month, week and list calendar views.
- Added idempotent draft storage migration and Python tests for activation dates and stale or ambiguous extraction results.
- Consolidated reversible Ubuntu deployment in `deploy/deploy-promotion-management.ps1`.
- Added opt-in Nebula staging code for catalogue scans, checkpoints and retries, a UK-midnight timer, and progress, observed deals, observation history and verification reports.
- Added status filters and extraction coverage to staged Excel output. Production integration and verified absence reconciliation remain pending.
