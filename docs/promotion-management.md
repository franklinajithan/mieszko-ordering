# Promotion management web release

This release is based on `feat/promotion-posters`. The office deployment script applies only the promotion paths and their shared dependencies, even where the development branch contains unrelated report changes. The live Ubuntu Nebula worker and its scheduler require a separate release.

## Office workflow

1. Open **Promotions → Promotion Posters**. Look up a known ItemCode or barcode, search the catalogue, or import the existing A–H spreadsheet format.
2. Use the table checkboxes and bulk controls to enter the offer and dates. An open-ended promotion requires a start date.
3. Check the autosave status or click **Save Data**. The saved draft can contain missing details. The current browser tab also stores pending edits when session storage has space.
4. Add an image to any incomplete row. The promotions editor and bulk importer reuse catalogue image snapshots.
5. Choose **Finalise and Print / PDF** or a download format. Finalising validates all rows and records the offer in the Promotion Register. Use **Reprint saved posters** or **Reprint downloads** for a saved batch that should be reproduced without another register operation.
6. Use the register filters and **Download Excel** for the entire filtered result. Open details to review archived revisions or reopen the associated batch.
7. Use **Catalog → Product Image Library** to find missing images, replace catalogue images or review unmatched ZIP entries.
8. Use **Catalog → Brands** to create canonical names and aliases, assign selected products, and export brand product lists. Changes to a canonical name appear on future catalogue lookups. Prior register snapshots retain their saved names.

The dashboard uses the internal register and saved batches. Its figures count register entries, including separate daily entries for an ItemCode where applicable.

## Release checklist

| Area | Status |
| --- | --- |
| Draft save, row errors, autosave, refresh and history | Implemented. A changed revision returns a conflict and keeps the editor contents. Reopen the latest version from History to resolve the conflict manually. |
| Catalogue search and bulk editing | Implemented for active catalogue products, ItemCodes, barcode or PLU fields, names, brands and supplier codes. The picker requires an explicit choice when there are multiple identifier pairs. There is no separate PLU field in the catalogue schema. Spreadsheet paste applies tab-separated fields to selected rows. Active Nebula offer display depends on staged extraction. |
| Brand management | Implemented with case-insensitive name and alias uniqueness, bulk assignment, reassignment, removal, merges, suggestions, Excel export and transfer into the poster editor. Adding a typed brand to the catalogue uses the Brands page. |
| Image library | Standalone search with thumbnails, missing-image filter, unmatched and ambiguous upload review, individual and ZIP uploads, bounded decoding, immutable snapshots and storage deduplication. If multiple aliases have different legacy images, exact barcode images take precedence. |
| Poster output | Browser print, landscape A4 PDF with 300 DPI-equivalent artwork, JPG and PNG downloads, selected downloads and ZIPs using the original poster markup. A single download is capped at 180 MB. Smaller selections can be exported separately. |
| Promotion Register | Created date in Europe/London, database uniqueness, transactional ItemCode validation, structured offers, archived revisions, status, filtering, pagination and Excel export. For historical poster output, reopen and reprint the saved batch. Archived revisions retain the historical image reference and fields, with no separate one-click revision poster UI. |
| Dashboard | Internal register metrics, draft counts, missing draft images and recent batches. Store metrics, discrepancies and extraction coverage depend on Nebula integration. |
| Calendar | Month, week and list views with offer dates and batch links. Store filters remain open. |
| Promotion Verification | Shop-by-shop comparisons against the most recent captured check for the register’s ItemCode and barcode. Expected store assignments, unexpected/missing classifications and discrepancy export remain open. |
| Active Promotions and Extraction History | Shop and date filters, stale flags, observations, seven-store progress, run history and failed/unverified check details. Active and observation Excel exports include a summary and per-shop sheets. |
| Extraction Pipeline | Separate opt-in worker, four concurrent store browsers, persisted product checkpoints, resume and targeted retry. London-midnight service and timer staged for office validation. The live production checker and its data remain outside this release. |

## Database

Apply [2026-12-01-promotion-drafts.sql](../migrations/manual/2026-12-01-promotion-drafts.sql) first to provision and retain legacy drafts. Then apply the following files in order.

1. [2026-12-01-promotion-image-assets.sql](../migrations/manual/2026-12-01-promotion-image-assets.sql) adds immutable, content-addressed raster images. The application reads legacy inline images and snapshots them as needed. Existing batches and image library rows remain.
2. [2026-12-01-promotion-register.sql](../migrations/manual/2026-12-01-promotion-register.sql) adds register, batch finalisation and revision tables. A transaction serialises writes to the same batch. The register's unique `(created_date, item_code)` index serialises concurrent daily registration. The update trigger archives the previous revision before an upsert changes it.
3. [2026-12-01-promotion-brands.sql](../migrations/manual/2026-12-01-promotion-brands.sql) adds canonical brands, aliases and product mappings with foreign keys. A linked product has a single brand across its barcode aliases.
4. [2026-12-01-promotion-extraction.sql](../migrations/manual/2026-12-01-promotion-extraction.sql) adds an isolated run, store checkpoint, product check and observation schema. It does not migrate or write the existing `nebula_promotion_*` tables.
5. [2026-12-01-promotion-image-rollback.sql](../migrations/manual/2026-12-01-promotion-image-rollback.sql) adds the legacy image compatibility function.

Migration files follow the repository's manual SQL convention and can be applied again. The deployment script backs up existing public `promotion_*` tables before applying them. It skips any `nebula_promotion_*` worker tables because this release does not modify them.

## Routes

| Route | Purpose |
| --- | --- |
| `/promotion-posters` | Existing editor, with draft recovery, product picker, bulk edit and export. Supports a direct `?batch=` link. |
| `/promotion-register` | Internal register and revision history. |
| `/promotion-dashboard` | Internal promotion metrics and recent batches. |
| `/product-image-library` | Catalogue image search, missing images and unmatched uploads. |
| `/active-promotions` | Latest captured active offers and historical observations, with seven-store progress and Excel export. |
| `/extraction-history` | Recent runs, per-store counts and failed/unverified product checks. |
| `/promotion-verification` | Read-only verification against a selected shop and register date. |
| `/promotion-calendar` | Month, week and list views of registered promotions with batch links. |
| `GET /api/promotion-extraction` | Active offers, observations, workbook export, run progress, failed checks, verification queries. |
| `/brands` | Brand management and brand product export. |
| `GET /api/promotion-posters` | Existing history, batch read and identifier lookup. Adds paginated search using `q`, `page` and optional `brand`. |
| `POST /api/promotion-posters` | Validated draft save. Updating an existing batch requires its saved revision. Identical retries are idempotent. |
| `GET, POST /api/promotion-images` | Existing upload and lookup. GET also serves immutable assets, validated legacy previews and unmatched results. |
| `GET /api/promotion-register` | Filtered rows, record revisions and Excel export. |
| `POST /api/promotion-register/finalise` | Validates and registers a saved revision. |
| `GET /api/promotion-dashboard` | Database-backed internal counters and recent batches. |
| `GET, POST /api/promotion-brands` | Brand queries, export and validated catalogue management actions. |

The application does not supply authenticated employee identities or role checks in the checked-in source. Promotion endpoints follow the same deployment access boundary and use the application's same-origin submission check for writes. `Created by` remains unavailable. Keep the application on its existing restricted office ingress and do not expose Next.js port 3100 publicly. There is no web endpoint that executes service commands.

## Deployment and rollback

Use [deploy-promotion-management.ps1](../deploy/deploy-promotion-management.ps1) from Windows with OpenSSH on the office network.

```powershell
.\deploy-promotion-management.ps1 -Mode Inspect
.\deploy-promotion-management.ps1 -Mode Deploy
```

Inspect shows the current Git status, known worker file hashes, and service and timer status without changing them. Deploy requires backend SSH access, non-interactive permission for `systemctl stop/start` on **the web service only**, Node/npm, Python 3, rsync, and matching PostgreSQL client tools. The script looks for the web app's existing Next.js production dotenv configuration. If the database connection comes from a separate local file, pass `-DatabaseEnvironmentFile /absolute/path/to/existing.env`. The connection string must be a PostgreSQL URI with a TCP host and database. The script passes its credentials in the PostgreSQL client environment.

Deploy tries the compatible promotion baseline before the production branch baseline. It uses a scoped checked patch and stops before applying source changes if local patches conflict. Review and integrate conflicts in a development branch with those production changes available. The script builds in a separate directory as backend, runs TypeScript and Vitest, builds Next.js, validates the Python source and runs the Python unittest suite. It backs up affected files, dependencies, the prior build and existing promotion tables. Cutover stops and starts the web service. Active promotion extraction and its timer are left running independently.

If web cutover or health checks fail, the script attempts to restore the previous files and start the prior web build. To restore the most recent successful release manually:

```powershell
.\deploy-promotion-management.ps1 -Mode Rollback
```

The PostgreSQL additions and new promotion data remain in place on rollback. When restoring the original pre-release web build, the script stops the web service and materialises deduplicated image references into byte-identical inline data URLs for the legacy image library and draft batch readers before restoring files. Asset bytes and register history remain in PostgreSQL. If an image reference cannot be resolved, the conversion transaction fails and the script attempts to restart the current build. Supply the same database environment file for rollback if one was used for deployment. Inline images can temporarily increase table and draft payload sizes. The backup files are under the private release directory printed by the script. Keep the data dump for targeted recovery.

## Verify after deployment

- Confirm the web service and the HTTPS site on port 8443 load.
- Confirm ordering, reports, wastage, ADM ordering and other production-only entries remain accessible.
- Save an incomplete draft, refresh, check the row data and reopen it from History.
- Finalise a test promotion using a verified product, open its register entry, change a price and check its revision. Reprint separately and confirm the register count is unchanged.
- Test a text barcode with its leading zeros. Download filtered Excel and inspect the text identifiers and date cells.
- Replace a catalogue image and reopen a previously saved poster to verify its original image.
- Download a two-row PDF and a selected image ZIP, and review the print layout at actual A4 size.
- Compare the promotion extraction worker and timer state before and after the web release.

## Opt-in Nebula extraction

The new worker code and unit templates are available on the development branch for a separate staging rollout. The web deployment excludes the staging routes and worker and leaves its navigation disabled. The existing Ubuntu worker can continue using its current files and tables. The checked-in extractor does not establish a live contract with that worker, and the development workspace could not reach office SSH. Existing production observations do not appear automatically in the new reporting tables.

Validate the staged worker against an authorised office test profile before scheduling it. Confirm the identity of the result barcode and deal ID, detail-page freshness, timing, navigation, and explicitly distinguish a recent positive response from a stale response. The new browser adapter uses selectors present in the checked-in adapter. Empty responses are unverified and never remove or deactivate an earlier observation. Only a later captured explicit Off or a captured elapsed end time suppresses a deal from the active view. A newer failed, empty or incomplete check can make the previous observation stale. No historical backfill is inferred.

The worker snapshots active catalogue ItemCode/barcode pairs into PostgreSQL and assigns stores in the existing office order with a maximum of four threads and one sequential search per store. Transactions update observations, a check result and live store counters together. A run interrupted before completion stays running in the database, and a subsequent invocation resumes pending work. A separate retry creates a linked run containing only failed and unverified rows. The locks protect the new worker against overlapping invocations of itself. They cannot detect the existing Ubuntu worker.

Once live validation is complete and the owner has approved the cutover, independently confirm the existing worker and timer will not overlap. Use the existing approved secrets mechanism to set `DATABASE_URL`, `NEBULA_LOGIN_CODE`, `PROMOTION_EXTRACTION_ENABLED=1` and `PROMOTION_EXTRACTION_CONFIG`. The latter points to private JSON mapping the seven displayed shop names to objects containing an authorised `url` and a unique catalogue `store_id`. Run the module from the app directory as backend using the worker virtual environment.

```bash
.worker-runtime/venv/bin/python -m automation.promotion_extraction.worker
.worker-runtime/venv/bin/python -m automation.promotion_extraction.worker --retry-run RUN_ID
```

For scheduled operation use the staged `mieszko-promotion-extraction-v2` unit and timer templates only after the cutover review. The timer uses `Europe/London` midnight and the service uses `/etc/mieszko/promotion-extraction-v2.env`. Inspect the service path, environment and timer before enabling. Web controls, pause/stop UI, proven empty-response reconciliation, production backfill and real-catalogue performance validation are outstanding. XLSX exports include the latest eligible run’s planned, checked, observed, failed and unverified counts. Exports are limited to 25,000 rows per request, so large exports should be narrowed by shop or observation date.
