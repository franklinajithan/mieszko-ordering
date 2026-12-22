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

## Subsequent pass — reported Closed-only historical eligibility

The MRMS purchase history, supplier-code mappings, latest barcode/supplier-cost
report, whole-case order review barcode, and positive historical supplier-code
suggestions now require a latest fully reported-closed logical delivery snapshot.
The only accepted closed tokens are case-insensitive trimmed `Close` and `Closed`.
Unknown, Open, Suspended, Deleted and mixed-status groups fail closed; a newer
snapshot of the same scoped logical delivery suppresses its older version.
Conservative catalogue conflict detection still considers conflicting observations
rather than offering a misleading positive match. Open sources remain available
for bookkeeping review; no original data is erased. There is no separate final
publication side effect, just eligible historical reads. Existing unmapped legacy
rows no longer count as purchase/ordering evidence; they require verified status
reimport before use. No automatic promotion, booking or claim action.

Tested in disposable DB: Open → Closed → duplicate replay → revised Closed →
Suspended → Deleted; latest status wins, unknown and mixed groups excluded.
Ordering workbook uses the older eligible closed barcode rather than a newer
open one; after the closed group is superseded by Suspended, no barcode is
inferred. Historical supplier suggestions exclude open positive candidates.
Production build and 10 focused authenticated delivery/ordering/quality
workflows passed. Initial quality fixture needed its mapped status heading
added; corrected and reran successfully. No production deployment.

Still required: actual MSP Report 3 worker mode (closed default, open explicit
temporary), validated source status mapping when exports do not include status,
complete source coverage and empty/deleted tombstones, revision identity and
authorised staged migration of previously imported legacy history. The
read-only closed filter cannot detect a source deletion that has not been
reported/imported; it does not prove source completeness.

## Subsequent UI acceptance and release preparation

- A shared invoice context above the 13 delivery tabs makes multi-invoice work
  less repetitive. Exact scoped invoice selection remains selected across
  Documents, Claims, Catalogue, Overview and the other tabs. Change the invoice
  explicitly; navigation clears the quantity/currency/case-basis indication
  instead of reusing it as approval. No data or permission change.
- Browser fixture with two invoices and actual stored lines exercised every
  tab, selected context retention, reset of basis, correct selected comparison
  line, mobile width and another-store denial. All 13 navigation screens
  rendered in the fixture; this is not full functional acceptance of every
  action in every tab. Five existing focused workflows passed; initial
  navigation assertion ran before Next.js completed, fixed the wait and the
  full thirteen-tab test passed in isolation. Production build passed.
- New `deploy/fetch-mrms-bookkeeping-release.sh` prepares a pinned checkout
  directly from the private GitHub repo. No mutable branch, clean checkout only,
  existing Git credentials and trusted TLS, dedicated private local destination.
  It is idempotent for a clean matching checkout and refuses a dirty or wrong
  checkout. `--prepare` is read-only with respect to the service/database;
  explicit `--activate` delegates to the existing guarded installer with
  backup, host/database identity, smoke and rollback checks.
- Tested the wrapper using an isolated local Git repo (pin, reuse, invalid/
  missing pin, dirty refusal, explicit activation arguments), and used it on the
  actual published GitHub SHA 6f18edcb6cab5e128d12937e717b61102652e990 on the
  development Linux environment: checkout and release preflight passed.
  No office credentials used and no activation performed.

Example after obtaining the script from the approved release commit:
```sh
mkdir -p "$HOME/mrms-checkouts" && chmod 700 "$HOME/mrms-checkouts"
bash fetch-mrms-bookkeeping-release.sh --prepare "$HOME/mrms-checkouts" APPROVED_FULL_SHA
```
The final office activation is intentionally not authorised until the dedicated
service, DB, TLS, smoke verifier and accepted release commit are verified.

The full unit suite was rerun after the invoice-context change: 385/385 across
69 files. The legacy regression assertions for import monitoring and partial
reports were adjusted to the user-approved separation: sales-only dashboard,
Normal Sales partial report visible as such, and the detailed data operations
monitor on /operations, including RTC and wastage. The implementation is not
changed to satisfy obsolete dashboard expectations. All 11 focused legacy
tests passed with psycopg installed in a temporary test dependency directory.
A broader legacy-suite rerun is separate from production acceptance.

## Final UI design increment in this development pass

- Invoice Desk now separates reported lifecycle from invoice registration and
  review. Counts and filters cover the latest logical delivery groups in the
  selected store/date range. The default checking queue is Open and
  unknown/mixed; Closed history and Suspended/Deleted audit are separate.
  Held/closed rows do not offer a temporary draft shortcut. A registered
  invoice with no current verified comparison remains visible in a separate
  comparison-review-due queue; this is not a confirmed physical shortage.
- Unified header styling across Invoice Closeout, Supplier Claim Follow-ups,
  Catalogue/HO and Payment Book. Delivery overview includes known subtotals
  for unique displayed linked whole invoices only (not delivery allocated
  totals); unknown invoice amounts stay unknown.
- Order Sheet overview shows selected stores/departments, exact historical
  windows, saved stock availability, freshness of **local** supplier price
  lists and draft line count. The local supplier status list is an Excel-style
  grid; existing specialist editable order grid remains unchanged. Late
  stock/supplier status responses are guarded from replacing the newer
  selection. No order, quote or source data is automatically submitted.
- Production build passed; 385/385 unit tests on the workspace/order changes,
  30/30 authenticated workflows in final combined run with one optional
  screenshot skipped. Fixed test fixture overlap (isolated dates and ADM
  upsert) and earlier PGlite fixture account race; no weakening of app
  boundaries. 11 focused existing browser/order-grid regression tests passed
  on the order UI. Broader legacy run on prior equivalent branch logged
  180/181 pass; the one unchanged promotion-extraction display assertion was
  already failing on the prior baseline. Promotions remain outside the current
  development scope. Guarded checkout/fetch/Ubuntu release harness passed;
  actual pinned GitHub checkout for d6c6a42f111abd9cb532be016ab703df0b52a091
  prepared successfully in the development Linux machine.
- The full application is not certified for production. These are real
  development/UI results, not a claim that the 59 requirements, 19 acceptance
  cases and external integrations are complete.
