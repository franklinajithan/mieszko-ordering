# MRMS integration baseline

The integration branch started at `832fc79be2147a65a095a95dda2b45b759ed0000`. GitHub comparisons confirmed that it includes the exact tips of all three prerequisite branches and is ahead by the commit counts below.

| Branch | Verified tip | Commits ahead |
| --- | --- | ---: |
| Production reference | `dd9d83c3c6c2c01aa594891b75ead57143af52da` | 67 |
| Promotion management | `2a24f2cc557ae2d4c8bc7c13317765e6c46f1cef` | 1 |
| Promotion posters | `167fed5c2c055b528216b6d075c66e0b3f819ccf` | 19 |

## Production compatibility

Run `bash deploy/inspect.sh` on the office server from a trusted copy of this script. It defaults to the web unit's working directory, with an optional application-directory argument. The PostgreSQL section uses local libpq defaults or the operator's existing `PGSERVICE`, with read-only transactions. Review the report on the office network. Compare local route, migration, tracked changes, worker, proxy and storage findings before preparing any release. A missing baseline, missing database access or unidentified storage layout leaves compatibility unverified.

The existing promotion deployment uses a scoped patch against the Ubuntu checkout and explicitly anticipates production-only navigation, draft and Active Promotions changes. Keep the existing worker and its timer untouched. Staged extraction routes are feature-flagged. The delivery report's actual Nebula layout and extraction workflow have not been verified. ADM ordering and the Till Receive Scheduler have other development refs but no dedicated routes in this baseline. Future Deliveries and Not Posted Orders have import APIs and schema entries. Production availability of all four features remains to be checked.

The ADM ordering ref includes `/adm-order` and `/adm-order/history` plus APIs for workbook import, order submission and PDF export. The scheduled Till Receive ref includes `/scheduled-activity`, systemd files and an endpoint that can start the worker. Its origin check and optional token do not establish an operator's identity, store access or permission to execute the job. Compare these refs against the office inventory before integrating them behind the reviewed authorization model.

The seed contains nine rows, including the seven requested Nebula stores and two GloPos stores. Resolve stores against existing ERP type and office configuration. Store IDs and aliases differ across fixtures, seeded records and scheduler code. A real Nebula workbook and verified report workflow are required before an automatic extraction profile can be enabled. The parser fixtures use synthetic headers and an explicit mapping.

## Website routes

- `/active-promotions`
- `/automation`
- `/book-stock`
- `/brands`
- `/daily-sales`
- `/daily-wastage`
- `/data-quality`
- `/departments`
- `/downloads`
- `/extraction-history`
- `/operations`
- `/order-sheet`
- `/orders/[id]`
- `/orders`
- `/`
- `/product-image-library`
- `/products/[id]`
- `/products`
- `/promo-sales`
- `/promotion-calendar`
- `/promotion-dashboard`
- `/promotion-posters`
- `/promotion-register`
- `/promotion-verification`
- `/reports/item-sales-enquiry`
- `/rtc`
- `/setup`
- `/stores`
- `/supplier-codes`
- `/supplier-prices`
- `/unmatched-products`
- `/wastage`
- `/weekly-wastage`

## API routes

- `/api/automation/coverage`
- `/api/automation/imports`
- `/api/automation/stores/[id]`
- `/api/automation/stores`
- `/api/daily-wastage/[date]/[storeId]`
- `/api/daily-wastage/[date]/run`
- `/api/data-operations/book-stock`
- `/api/data-operations/diagnostics`
- `/api/data-operations/recover`
- `/api/data-operations/retry`
- `/api/data-operations/status`
- `/api/data-quality/export`
- `/api/data-quality`
- `/api/departments/[id]`
- `/api/departments/mappings/apply`
- `/api/departments/mappings`
- `/api/departments`
- `/api/download-queue`
- `/api/imports/book-stock/parse`
- `/api/imports/book-stock`
- `/api/imports/daily-sales/parse`
- `/api/imports/daily-sales`
- `/api/imports/future-deliveries`
- `/api/imports/not-posted`
- `/api/imports/parse`
- `/api/imports/promo/parse`
- `/api/imports/promo`
- `/api/imports/rtc/match-barcodes`
- `/api/imports/rtc/parse`
- `/api/imports/rtc`
- `/api/imports/supplier-codes/parse`
- `/api/imports/supplier-codes`
- `/api/imports/supplier-prices`
- `/api/imports/wastage/parse`
- `/api/imports/wastage`
- `/api/operations`
- `/api/order-items/[id]`
- `/api/order-sheet/[id]/draft`
- `/api/order-sheet/book-stock-status`
- `/api/order-sheet/generate`
- `/api/order-sheet/preflight`
- `/api/order-sheet/recovery-status`
- `/api/order-sheet/sales-data-status`
- `/api/order-sheet/supplier-status`
- `/api/orders/[id]/export-dairy`
- `/api/orders/[id]/export-ho-dairy`
- `/api/orders/[id]/export`
- `/api/orders/[id]/periods`
- `/api/orders/[id]`
- `/api/orders/[id]/supplier-orders/[supplierOrderId]/export`
- `/api/orders/[id]/supplier-orders`
- `/api/orders/[id]/suppliers`
- `/api/orders/[id]/validation`
- `/api/orders`
- `/api/products/[id]/barcodes`
- `/api/products/[id]/order-department`
- `/api/products/[id]`
- `/api/products/[id]/supplier-codes`
- `/api/products/catalog`
- `/api/products/import`
- `/api/products`
- `/api/promotion-brands`
- `/api/promotion-dashboard`
- `/api/promotion-extraction`
- `/api/promotion-images`
- `/api/promotion-posters`
- `/api/promotion-register/finalise`
- `/api/promotion-register`
- `/api/reports/item-sales-enquiry/[id]`
- `/api/reports/item-sales-enquiry/archive/[date]`
- `/api/reports/item-sales-enquiry/files/[store]/[date]`
- `/api/reports/item-sales-enquiry`
- `/api/store-products`
- `/api/stores/[id]/book-stock/latest`
- `/api/stores/[id]`
- `/api/stores`
- `/api/suppliers/[id]`
- `/api/suppliers`
- `/api/unmatched-products/approve`
- `/api/unmatched-products/export`
- `/api/unmatched-products/preview/export`
- `/api/unmatched-products/preview`
- `/api/unmatched-products`
- `/api/weekly-wastage/[week]/redownload`
- `/api/weekly-wastage/[week]/zip`

## Existing manual migrations

- `migrations/manual/2026-10-15-book-stock-staging.sql`
- `migrations/manual/2026-10-15-data-import-runs.sql`
- `migrations/manual/2026-10-15-order-stock-options.sql`
- `migrations/manual/2026-10-16-crm-store-settings.sql`
- `migrations/manual/2026-10-16-integration-corrections.sql`
- `migrations/manual/2026-10-16-office-operations.sql`
- `migrations/manual/2026-10-16-supplier-orders-and-manual-quantities.sql`
- `migrations/manual/2026-10-20-partial-crm-imports.sql`
- `migrations/manual/2026-10-20-unmatched-products.sql`
- `migrations/manual/2026-12-01-promotion-brands.sql`
- `migrations/manual/2026-12-01-promotion-drafts.sql`
- `migrations/manual/2026-12-01-promotion-extraction.sql`
- `migrations/manual/2026-12-01-promotion-image-assets.sql`
- `migrations/manual/2026-12-01-promotion-image-rollback.sql`
- `migrations/manual/2026-12-01-promotion-register.sql`
