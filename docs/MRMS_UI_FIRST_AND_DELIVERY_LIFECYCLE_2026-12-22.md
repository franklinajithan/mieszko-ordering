# UI-first checkpoint — 22 December 2026

The user prioritised completing the professional UI and left navigation offline first,
then backend integration incrementally. The office Ubuntu server is not needed for this
development stage. Christmas office time is reserved for approved release installation
and live environment qualification, not UI development.

## Implemented UI slice

- Eight left-navigation workspaces: Dashboard & Sales, Bookkeeping, Deliveries, Orders
  & Stock, Promotions, Products & Suppliers, Reports & Automation, Administration.
  All 47 original URLs retained; the existing invoice closeout, claim follow-ups and
  catalogue/HO queue are directly discoverable when their actual feature and store
  permissions permit them. 50 unique destinations. Promotion behaviour unchanged.
- Existing search, favourites, recents, keyboard navigation and compact mode kept.
  Icons and section hierarchy make navigation clearer. The home dashboard remains
  sales-only; automation and work monitoring remain off the sales dashboard.
- All 13 existing delivery workspace sections remain available. Grouped layout:
  Review (overview, documents, discrepancies, missing products, price changes);
  Catalogue (new products, supplier corrections, description corrections);
  Evidence & settlement (shop evidence, claims, credit notes, booking, invoice history).
- The import page displays a clearly labelled lifecycle policy preview (Open, Closed,
  Suspended, Deleted), actual reported status when the optional source status column
  is mapped, mixed/unreported statuses, and a source-status column on the delivery grid.
  The status is source evidence, not verified archive eligibility. No fabricated data.

## New business rule (user confirmed 22 December)

| Source status | Permitted use |
|---|---|
| Open | Temporary working copy for reconciliation against Payment Book or manually attached invoice/scan. Not permanent purchase or supplier/order history. |
| Closed / Close | Verified final delivery snapshot only becomes enduring purchase, supplier ID/code, item code/barcode and cost/order history. |
| Suspended | Hold; not eligible for ordering/purchase history. |
| Deleted | Exclude from derived history/calculations; retain audited original evidence, do not destroy files automatically. |
| Unknown / ambiguous | Never assume Closed; retain for review. |

The same logical delivery may move Open -> Closed. Identify by verified store, supplier,
delivery reference and business date; preserve revisions and prevent duplicate final
publication. Later suspended/deleted/corrected source status must invalidate stale
eligibility without erasing prior evidence. Do not treat source download as physical
receipt, booking, settlement or claim approval. The scheduled downloader must default
to Closed for permanent history and allow Open only as an explicit temporary checking
mode. Real MSP status values/column or UI extraction mapping, revision identity and
existing records require verification. No live status API or source mutation in this
slice. The production archive and order exclusion rule is **not yet enforced** in
all data paths; the temporary/closed separation is a mandatory acceptance gate.

## Verification

Base GitHub 53db12b47efdd7b76428e781cf55f335fc17e6d7. Full clone, dependency
installation and production webpack build now succeeded offline. New UI production
build passed. 385/385 unit tests (69 files) before final presentation changes;
navigation unit reran at 4/4. 11 authenticated UI/API tests passed (one optional
screenshot test skipped) for delivery imports, status evidence, role isolation,
grid Excel export, and desktop/mobile dashboard. Fixed an existing brittle weekday
dashboard assertion: on Tuesday yesterday and week-to-date legitimately both
showed zero; the test now checks the specific yesterday column. Guarded Ubuntu
release harness passed (pin, clean tree, backup, migration allowlist, cutover, rollback).
Screenshots use synthetic workbooks and synthetic sales quantities, not office data.

This is a tested design increment, not full UI/backend acceptance of the 59
bookkeeping requirements, all 19 pilot cases, or the broader 62-item register.
No production deployment or real office writes. Preserve remaining requirements,
complete further UI acceptance and bridge independently verified integrations later.
