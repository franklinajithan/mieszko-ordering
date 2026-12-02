# Mieszko Promotion Management

The branch delivers the internal promotion workflow. It uses the existing catalogue and PostgreSQL. Start from **Promotions → Promotion Posters** to search or import products, edit an offer in bulk, save an incomplete draft, and generate poster files.

| Area | Release behaviour |
| --- | --- |
| Drafts | Debounced autosave, manual Save Data, same-tab recovery, saved timestamps, row-level errors and optimistic revision checks. Updates to an existing batch must include its current revision. Identical requests can be retried. |
| Products | Debounced, paginated catalogue lookup by name, ItemCode, registered barcode or PLU, brand or supplier code. Identifier strings retain leading zeros. When one barcode maps to several ItemCodes, select the correct pair in the catalogue picker. |
| Bulk edits and imports | Multi-file Excel import, filtered selection, brand selection, bulk price and date changes, open-ended offers, units and removal. Spreadsheet paste applies tab-separated offer fields to selected rows in batch order. |
| Brands | Canonical names and aliases, case-insensitive uniqueness, bulk assignments, merges, suggestions, product list and Excel export. |
| Images | Search and replacement, multi-file and bounded ZIP uploads, missing and ambiguous upload views, and content-addressed poster snapshots. Uploads accept PNG, JPEG and WebP. |
| Posters | A4 landscape print, PDF, 3508 × 2480 JPG and PNG, selected output and ZIP files. Finalise a new draft before reprinting. Historical saved revisions remain eligible for reprinting. |
| Register | One verified ItemCode per Europe/London date, transactional upserts, offer details, prior revisions, filters, pagination, and Excel export. |
| Dashboard and calendar | Internal register and batch metrics. The calendar offers month, week and list views with brand, status, open-ended and expiry filters and links to the batch. Store-level calendars require verified Nebula data. |

See the [implementation reference](promotion-management.md) for detailed routes, schema, operating workflow and remaining items. The [deployment runbook](PROMOTION_DEPLOYMENT.md) and [test report](PROMOTION_TEST_RESULTS.md) describe release scope and validation.

## Nebula integration

The branch contains an opt-in extraction worker, its own additive migration, a London-midnight timer and reporting pages. In an isolated staging environment, `NEXT_PUBLIC_MIESZKO_STAGED_EXTRACTION=1` includes their navigation. The worker queues each store's active catalogue aliases, runs four stores concurrently by default, resumes pending work, and supports retries for failed or unverified checks. The CLI accepts repeatable `--store`, `--workers` (1–7) and `--search-timeout` (5–120 seconds). A stop signal lets each in-flight check finish and preserves the remaining queue. Resuming uses the stores already saved for the interrupted run. Navigation and its build flag do not start the worker.

The reporting pages expose real staged checkpoints, observed deals, store and status filters, observation history, Excel coverage summaries, failed-check exports by run and shop, and an initial register comparison. Failed or unverified searches leave prior observations in place. Comparison never calls an unchecked or uncertain product missing. It is an observation-based comparison for a selected shop.

Production integration still needs the existing Ubuntu worker and systemd definitions, the redacted schema and indexes for `nebula_promotion_runs`, `nebula_promotion_deals` and `nebula_promotion_checks`, and live evidence linking successful and empty responses to the requested barcode. The web script leaves the production extractor and timer alone. Verified absence reconciliation, full deal versioning, expected-store assignments, production scheduler controls and the full-catalogue performance benchmark remain outstanding.

Promotion writes follow the existing office ingress and same-origin protections. The application source lacks employee identity and role-based controls, so the register cannot attribute writes to individual users. Extraction commands are absent from the web release.
