# Promotion management web release

This release is based on `feat/promotion-posters`. The office deployment script applies only the promotion paths and their shared dependencies, even where the development branch contains unrelated report changes. The live Ubuntu Nebula worker and its scheduler require a separate release.

## Office workflow

1. Open **Promotions → Promotion Posters**. Look up a known ItemCode or barcode, search the catalogue, or import the existing A–H spreadsheet format.
2. Use the table checkboxes and bulk controls to enter the offer and dates. An open-ended promotion requires a start date.
3. Check the autosave status or click **Save Data**. The saved draft can contain missing details. The current browser tab also stores pending edits when session storage has space.
4. Add an image to any incomplete row. The promotions editor and bulk importer reuse catalogue image snapshots.
5. Choose **Finalise and Print / PDF** or a download format. Finalising validates all rows and records the offer in the Promotion Register. Use **Reprint saved posters** or **Reprint downloads** for a finalised batch or a saved historical batch that should be reproduced without another register operation.
6. Use the register filters and **Download Excel** for the entire filtered result. Open details to review archived revisions or reopen the associated batch.
7. Use **Catalog → Product Image Library** to find missing images, replace catalogue images or review unmatched ZIP entries.
8. Use **Catalog → Brands** to create canonical names and aliases, assign selected products, and export brand product lists. Changes to a canonical name appear on future catalogue lookups. Prior register snapshots retain their saved names.

The dashboard uses the internal register and saved batches. Its figures count register entries, including separate daily entries for an ItemCode where applicable.

## Release checklist

| Area | Status |
| --- | --- |
| Draft save, row errors, autosave, refresh and history | Implemented. A changed revision returns a conflict and keeps the editor contents. Reopen the latest version from History to resolve the conflict manually. |
| Catalogue search and bulk editing | Implemented for active catalogue products, ItemCodes, barcode or PLU fields, names, brands and supplier codes. The picker requires an explicit choice when there are multiple identifier pairs. There is no separate PLU field in the catalogue schema. Active Nebula offer display and rectangular grid paste remain open. |
| Brand management | Implemented with case-insensitive name and alias uniqueness, bulk assignment, reassignment, removal, merges, suggestions, Excel export and transfer into the poster editor. Adding a typed brand to the catalogue uses the Brands page. |
| Image library | Standalone search with thumbnails, missing-image filter, unmatched and ambiguous upload review, individual and ZIP uploads, bounded decoding, immutable snapshots and storage deduplication. If multiple aliases have different legacy images, exact barcode images take precedence. |
| Poster output | Browser print, landscape A4 PDF with 300 DPI-equivalent artwork, JPG and PNG downloads, selected downloads and ZIPs using the original poster markup. A single download is capped at 180 MB. Smaller selections can be exported separately. |
| Promotion Register | Created date in Europe/London, database uniqueness, transactional ItemCode validation, structured offers, archived revisions, status, filtering, pagination and Excel export. For historical poster output, reopen and reprint the saved batch. Archived revisions retain the historical image reference and fields, with no separate one-click revision poster UI. |
| Dashboard | Internal register metrics, draft counts, missing draft images and recent batches. Store metrics, discrepancies and extraction coverage depend on Nebula integration. |
| Calendar and verification | Month, week and list views use the internal register. Store filters, expectations, historical verification and discrepancy exports require the Nebula integration. |
| Live Nebula monitoring and execution | Blocked on the production sync worker and its database contract. No changes to the production checker, its systemd units, the timer, reconciliation or Nebula store configuration. |

## Database

Apply the files in this order:

1. [2026-12-01-promotion-image-assets.sql](../migrations/manual/2026-12-01-promotion-image-assets.sql) adds immutable, content-addressed raster images. The application reads legacy inline images and snapshots them as needed. Existing batches and image library rows remain.
2. [2026-12-01-promotion-register.sql](../migrations/manual/2026-12-01-promotion-register.sql) adds register, batch finalisation and revision tables. A transaction serialises writes to the same batch. The register's unique `(created_date, item_code)` index serialises concurrent daily registration. The update trigger archives the previous revision before an upsert changes it.
3. [2026-12-01-promotion-brands.sql](../migrations/manual/2026-12-01-promotion-brands.sql) adds canonical brands, aliases and product mappings with foreign keys. A linked product has a single brand across its barcode aliases.

Apply [2026-12-01-promotion-drafts.sql](../migrations/manual/2026-12-01-promotion-drafts.sql) first. It provisions the legacy-compatible draft and catalogue tables and captures the exact saved revision of existing batches once for historical reprints.

Migration files follow the repository's manual SQL convention and can be applied again. The deployment script backs up existing public `promotion_*` tables before applying them. It skips any `nebula_promotion_*` worker tables because this release does not modify them.

## Routes

| Route | Purpose |
| --- | --- |
| `/promotion-posters` | Existing editor, with draft recovery, product picker, bulk edit and export. Supports a direct `?batch=` link. |
| `/promotion-register` | Internal register and revision history. |
| `/promotion-dashboard` | Internal promotion metrics and recent batches. |
| `/promotion-calendar` | Registered start and end dates in month, week and list views. |
| `/product-image-library` | Catalogue image search, missing images and unmatched uploads. |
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

The PostgreSQL additions and new promotion data remain in place on rollback. A pre-release web build may be unable to render image URLs created in this release until the new image handler is restored. The backup files are under the private release directory printed by the script. Keep the data dump for targeted recovery. Restoring the entire dump over live tables could discard entries created after the backup and requires a separate DBA review.

## Verify after deployment

- Confirm the web service and the HTTPS site on port 8443 load.
- Confirm ordering, reports, wastage, ADM ordering and other production-only entries remain accessible.
- Save an incomplete draft, refresh, check the row data and reopen it from History.
- Finalise a test promotion using a verified product, open its register entry, change a price and check its revision. Reprint separately and confirm the register count is unchanged.
- Test a text barcode with its leading zeros. Download filtered Excel and inspect the text identifiers and date cells.
- Replace a catalogue image and reopen a previously saved poster to verify its original image.
- Download a two-row PDF and a selected image ZIP, and review the print layout at actual A4 size.
- Compare the promotion extraction worker and timer state before and after the web release.

## Remaining Nebula work

The Git tree contains `automation/Nebula_Promotion_Multiple_Deals.py`. It does not contain the deployed `nebula_promotion_sync.py`, the running systemd unit and timer definitions, or the DDL for `nebula_promotion_runs`, `nebula_promotion_deals` and `nebula_promotion_checks`. Office SSH was unreachable from the development workspace. The production files to review are the redacted worker source, worker and timer definitions, the tables' schema-only definitions with indexes, and redacted samples of verified deals, verified empty searches, failed searches and interrupted runs.

Those inputs are needed for the seven-store progress dashboard, resume and retry semantics, read-only verification, observation history, and scheduled control actions. Validate queue ownership and stale worker recovery in an isolated database before considering a worker rollout. Leave reconciliation disabled until a verified successful search can be distinguished from an incomplete or stale response.
