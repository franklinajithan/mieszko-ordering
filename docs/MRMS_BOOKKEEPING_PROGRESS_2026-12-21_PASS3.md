# MRMS bookkeeping continuation — 21 December 2026, pass 3

Base: 66361cf6db8498e834a795d8e29c4b5ba8749dd9. The Phase 2 report, original saved bookkeeping functional specification (59 separately numbered IN/MA/UI/PR/FI/EV/NP/CL/BK/RE/AD/OP requirements), and original 62-row broader MRMS audit were reviewed. The 62 identifiers in the original saved recheck and current traceability ledger match exactly. These are different numbering systems; do not imply that a 62-row count proves all 59 bookkeeping subrequirements have passed. No live office records or credentials were used.

## Implementation

- Additive allocation revision and receipt-edge tables, preserving the original invoice and scan data. Existing line-allocation validator checks the exact persisted invoice/receipt item, same scope, duplicate pairs and quantity limits. Store lock serializes approvals; invoice lock coordinates normal review and manual booking evidence. Latest approved revision consumes receipt capacity, not drafts; approval revalidates current capacity. Every revision stores author, reason and line links.
- Invoice allocation workspace: real invoice/receipt rows; separate draft and approval; decimal quantity and net value allocated and remaining; history and searchable/filterable/sortable grids, with permitted loaded-row Excel exports. Approved receipt links visible on the delivery overview even when supplier invoice references were absent from the scan.
- Approved revisions reopen the invoice review, and manual booking evidence is blocked for an invoice with allocation approvals until integrated split reconciliation is implemented. No automatic claim or shortage calculation based solely on remaining allocation. No external writes.
- Pilot constraints: identical verified quantity basis only (including decimal weights), ±45-day candidate window, latest delivery snapshots, maximum 200 edges and 1000 candidate rows, 100 displayed history revisions. On conflicting reimports, use an explicit correction/release before assigning a different snapshot. No automatic unit/case inference, supplier alias or line correction; no VAT/charge allocations yet. The editor uses a four-column text entry with adjacent real-data grids rather than spreadsheet cell editing.
- Expanded the existing delivery workspace with five actual-data views. The missing and price tabs reuse the original exact-reference comparison and share filter predicates with XLSX/PDF report routes. Receiving evidence, credits and booking use the existing persisted invoice evidence and link to their existing operational forms. They do not create duplicate records or imply claims are resolved.
- This is an incremental slice, not the complete bookkeeping system. Previous Phase 2 components remain as-is.

## Requested priorities

| # | Status | Evidence and remaining work |
|---|---|---|
| 1 | Partial | Persistent multiple invoices/split receipts, draft/edit/approve, quantity and net value balances, source/revision history and duplicate/over-allocation guards. Automatic recalculation is limited to allocation balances; invoice review reopened. Need case/weight unit metadata, VAT/charges, integrated four-source discrepancy engine and full booking acceptance. |
| 2 | Partial | Ten dedicated delivery tabs, including new Missing Products, Price Changes, Shop Evidence, Credit Notes and Booking. Actual stored rows only; filtered comparison XLSX/PDF reports and reusable grid search/filter/sort. New Products, Supplier Corrections and Description Corrections plus complete PDF/full-delivery export parity remain. |
| 3 | Partial | Existing historical barcode/code lookup; no new HO workflow in this pass. Catalogue authority, alternative names and rescan lifecycle remain. |
| 4 | Partial | Existing claim drafts and invoice-level credit allocation preserved. Claim-line credit lifecycle, supplier response/deadlines and overcharge reports remain. No external emails. |
| 5 | Partial / live blocked | Phase 2 configurable read-only Sheets snapshots remain; persistent scheduler, refresh tokens, retry controls and verified mapping remain. Live disabled. |
| 6 | Partial | Existing extraction and duplicate file detection retained; field corrections, cost and interrupted processing recovery remain. External AI disabled. |
| 7 | Partial | Existing inbox and sales dashboard retained; approved allocation balance visible per invoice/delivery. Unified management dashboard and positive/negative issue count aggregation remain. |
| 8 | Partial | Additive migration wired into disposable schema and pinned release allowlist; 62-item ledger rechecked and 19 acceptance cases cross-referenced. Production grants, staging restore and all original scenarios not yet fully qualified. |

## Workspace tabs

| Tab | Scope and status |
|---|---|
| Invoice Overview | Existing exact invoices and settlement plus approved line links; partial complete-delivery totals. |
| Invoice Documents | Existing original document/group and extraction views. |
| Discrepancies | Existing exact-reference comparison; not combined four-source reconciliation. |
| Missing Products | New reported missing/short scan filter, same-scope XLSX/PDF. Does not establish a physical shortage. |
| New Products | Pending dedicated workflow/tab. |
| Price Changes | New reported cost-difference filter and same-scope XLSX/PDF; agreed order cost/margin review still separate. |
| Supplier Corrections | Pending dedicated correction tab; existing historical-code quality review retained. |
| Description Corrections | Pending dedicated correction tab. |
| Shop Evidence | New stored receiving issues and photos grid and existing evidence actions; no PDF or multi-photo clipboard enhancement. |
| Claims | Existing receiving/claim review links and reports; claim line credit lifecycle incomplete. |
| Credit Notes | New stored invoice-level credit allocations, open invoice balance, settlement action; claim-line attribution and PDF pending. |
| Booking | New stored manual booking events, validation link and split-review hold; external automation off. |
| Invoice History | Existing timeline plus allocation history accessible on invoice allocation screen; unified event history pending. |

## Original pilot criteria

| ID | Status | Remaining / evidence |
|---|---|---|
| T01 | Partial | Independent Payment Book and invoice inbox exist; live feed and complete acceptance sequence remain. |
| T02 | Partial | Multiple invoices share one imported receipt with capacity controls; exact four-invoice reference and aggregate Payment Book scenario remains. |
| T03 | Partial | Store isolation and explicit item/supplier scoping; office ambiguity and both-store data pilot remain. |
| T04 | Fixture verified | Watford invoice 20 units, approved 12 then 8 over separate imports; remaining balance falls to zero with one invoice and no receiving claim. Full office acceptance/booking not implied. |
| T05 | Partial | Existing verified pack preview; allocation editor does not convert cases. |
| T06 | Partial | Existing confirmed-order-only imbalance comparison; integrated case remains. |
| T07 | Partial | Existing historical barcode search; store update and rescan unimplemented. |
| T08 | Pending | Full HO entry creation/download/rescan workflow remains. |
| T09 | Partial | Existing photo evidence and claim issue workflow; multi-photo clipboard acceptance remains. |
| T10 | Partial | Required date/evidence check exists; unreadable date extraction and shop query acceptance remain. |
| T11 | Partial | Existing £7 net breakdown; full £7.50 claim and separate order action not proven together. |
| T12 | Partial | Invoice-level partial credits and duplicate protection; claim-line £2.50 residual not fully implemented. |
| T13 | Partial | Duplicate snapshots preserved; allocation revisions reopen invoice review and do not overwrite originals. Universal revised-invoice workflow remains. |
| T14 | Partial | Existing VAT/discount/charge arithmetic; integrated multi-rate header and persisted reconciliation remain. |
| T15 | Partial | Existing manual unknown/absence/confirmation transitions; no authorised destination integration. Allocated invoices deliberately blocked from manual booking evidence pending split review. |
| T16 | Partial | Existing report and grid exports; separate description tab and full combined supplier workbook/PDF parity remain. |
| T17 | Partial | Store-scoped invoice/delivery access and photo protection in existing tests; complete shop-role matrix and pilot permissions remain. |
| T18 | Pending | Unified issue count and opposing financial differences dashboard absent. |
| T19 | Partial | Watford attested same-unit 10.5 billed / 10 allocated at £4 shows 0.5 and £2 unallocated; physical receipt and the above-tolerance claim policy remain separate and unverified. |

## Original functional specification (separate bookkeeping IDs)

The saved functional specification is not identical to the 62-row broader ledger. This cross-check retains every 59 unique numbered ID; none is promoted to full acceptance in this pass.

| IDs | Status | Existing coverage and remaining work |
|---|---|---|
| IN-01 | Partial / live blocked | Generic delivery workbook import; live MSP/Nebula mappings and scheduled fetch unverified. |
| IN-02 | Partial / live blocked | Manual Sheets export/read-only adapter; approved sheet mapping and credential renewal pending. |
| IN-03 | Partial | Existing confirmed order evidence; full amendment and order intake still incomplete. |
| IN-04 | Partial | Original document attachments and separate credit kind; multipage split/reorder workflows pending. |
| IN-05 | Partial | Manual photos and clipboard support; multiple-photo intake pending. |
| IN-06 | Partial | Historical barcode/catalogue evidence; authoritative HO/shop mapping missing. |
| IN-07 | Partial | Import history retained; scheduled per-store refresh and retry incomplete. |
| IN-08 | Partial | Delivery inbox and independent Payment Book evidence; integrated unmatched source queues incomplete. |
| IN-09 | Partial | Existing extraction preview and unknown values; correction history, source highlight and attempts incomplete. |
| MA-01 | Partial | Same-store/supplier/item and bounded date candidates; alias and wider group evidence absent. |
| MA-02 | Partial | Explicit human approval; group totals/order overlap incomplete. |
| MA-03 | Partial | Persisted line quantities and net allocation, duplicate controls; charges/VAT/payment/PO combined allocation incomplete. |
| MA-04 | Partial | Existing deterministic identification, explicit ambiguities; authoritative product equivalence incomplete. |
| MA-05 | Partial | Preserved original and allocation revision links; full correction/reapproval across sources remains. |
| UI-01, UI-02, UI-03, UI-04 | Partial | Ten actual-data tabs, reusable workbook grid and linked actions; three specialist tabs, bulk operations and export parity incomplete. |
| PR-01, PR-02, PR-03 | Partial | Existing product/price comparison and historical code checks; correction, promotion and item-link workflow not complete. |
| FI-01 | Partial | Prior VAT and gross preview; persisted multi-rate and Payment Book cross-check incomplete. |
| FI-02, FI-03 | Partial | Prior signed decomposition and current allocation balances; all original/explained/corrected source differences not unified. |
| FI-04 | Partial | Existing physical-count/claim separation; claim line and credit integration incomplete. |
| FI-05 | Partial | Decimal allocations, no rounding of quantities; full configured tolerance and unit conversion incomplete. |
| FI-06 | Partial | Reported price change filtered tab; agreed price, margin and promotion decisions not unified. |
| EV-01, EV-02, EV-03, EV-04, EV-05 | Partial | Existing receiving photos, file access and evidence tab; multiphoto, OCR, metadata, shop query and redaction incomplete. |
| NP-01, NP-02 | Partial | Existing code/barcode history; alternative descriptions and HO/shop classification incomplete. |
| NP-03, NP-04, NP-05 | Pending | Complete HO entry, approval, creation/download/store rescan workflow and verification. |
| CL-01, CL-02, CL-03, CL-04 | Partial | Existing safe draft, line reasons and reports; supplier rules, overcharge, grouped reports and send approval integration incomplete. |
| CL-05, CL-06 | Partial | Manual send evidence and invoice-level credits; claim-specific lifecycle and allocation incomplete. |
| BK-01, BK-02, BK-03 | Partial / external blocked | Manual checklist, outcome recovery, duplicate guards; split approvals now reopen review and prevent booking. Full booking preview and external read-back not qualified. |
| BK-04, BK-05 | Partial | Payment Book not proof of paid; independent settlements; full close/reopen and verified sheet operations incomplete. |
| RE-01 | Partial | Existing reports plus missing/price XLSX/PDF and loaded-row grid exports; complete delivery and dedicated corrections exports incomplete. |
| RE-02, RE-03 | Partial | Existing invoice inbox/store sales and office automation; unified financial issue, ageing, supplier and Telegram reports remain. |
| AD-01 | Partial | Existing role/store scopes and draft/approve permissions; complete staging access matrix not verified. |
| AD-02 | Partial | Existing local settings and gated source profiles; schedules, aliases, claim rules and retry policy incomplete. |
| OP-01, OP-02 | Partial | Existing MRMS app and additive immutable allocations; full source model and live authorised worker incomplete. |
| OP-03 | Partial | Earlier extraction states and revision guards; background queue and correction history incomplete. |
| OP-04 | Partial | Original documents scoped, external writes off; production grants and backup/restore not verified. |
| OP-05 | Partial | Keyboard workbook grid and browser-tested allocation form; mobile multi-upload and offline preservation incomplete. |
| OP-06 | Partial | Earlier exact-file dedup/retry; extraction costs and correction history incomplete. |

## Executed tests

- Final source production webpack build and TypeScript: pass. In the original and final trees, the unit suite passed 354/354 in 59 files; final rerun with two workers passed after an intermittent parallel Vitest worker exit (352/354 before rerun).
- Final authenticated browser/HTTP: 27 passed, one intentionally skipped optional screenshot test, across independent disposable database runs (14 authenticated identity/delivery/handoff/sales, 12 invoice/audit, 1 HTTPS). Final invoice/audit run was 11 passed with one Chromium navigation abort; that test passed separately, including both filtered-tab export assertions. First expanded test run exposed a finance user without delivery-page permission and a test fixture JSON type error; both fixture setup problems corrected without changing permissions. ADM audit passed in the independent invoice/audit run after a duplicate fixture collision in the combined authenticated run.
- Broader legacy suite initially executed all 183 cases: 126 passed, 57 failed. Many failures were due to missing psycopg in the Python fixture environment; additional Chromium/PGlite errors require triage. Installed psycopg in an isolated temporary test dependency directory, not the project or office. The final full rerun with that isolated dependency finished 177/183 passed, 6 failed. The CRM URL browser crash passed on an isolated rerun (178 of 183 distinct cases therefore observed passing). Five residual UI failures reproduced on the unchanged Phase 2 baseline. The complete single-run suite remains non-green and is not a production qualification.
- Read-only checkout/release preflight passed on feature commit 5fb70a12c809bc8ea738bb6c4e9edd5c7fcc4995, Node v24.24.0. Applied the allocation migration twice in a separate disposable PGlite database and verified the two primary-key indexes plus allocation receipt/approved-revision indexes. No real PostgreSQL office restore or grants were tested.
- Independent Phase 2 baseline (66361cf) build passed. Reproduced the same five existing UI assertions: import-monitoring product-review label, promotion-extraction active deal, and the partial-report totals banner for normal sales, RTC and wastage. The separate CRM URL test's initial browser crash cleared on an isolated pass. The focused dependency-restored worker/wastage/promotion group returned 21 passed and one failure (promotion UI, reproduced on the base).
- All successful browser tests used recovered Chromium in disposable local DB; no office DB or external credentials. Ordering, promotions, sales and wastage have passing existing regressions, but the complete regression gate is NOT green.

## Production preparation

No deployment or live access. Follow the existing [office release procedure](MRMS_BOOKKEEPING_OFFICE_RELEASE.md). New feature flag `MRMS_LINE_ALLOCATIONS_ENABLED=1` only after additive migration and isolated staging approval; leave disabled by default. MRMS authentication and store scopes required. No external Sheets, booking, supplier email, or catalogue write credentials. Keep AI external processing disabled. Before staging: verify runtime role grants for SELECT on scoped original data and stores (store row lock requires UPDATE privilege on at least one store column), INSERT/SELECT on allocation tables and UPDATE on invoice review version / INSERT on reviews. Do not grant these to browser users. Confirm exact privileges with a non-owner runtime role; no office grants changed.

- [ ] Approve commit and dedicated staging service/database; do not point at legacy office service.
- [ ] Back up database with the existing pinned release script; rehearse restore in a separate disposable PostgreSQL database, validate row counts/checksums.
- [ ] Apply migration and check foreign keys, unique keys, permissions and indexes. Validate two concurrent sessions on real PostgreSQL (fixture runs use PGlite).
- [ ] Test Hayes and Watford authorised example invoices and multiple deliveries, revised snapshots, unit/case conversion rules, mixed VAT, claims and partial credits. No external action.
- [ ] Verify role and scope denies via UI, direct API and original-file links, and approve rollout only after all required acceptance items pass.
- [ ] If rollout fails, disable flag, revert app symlink via existing rollback procedure and preserve allocation/review audit tables. Do not drop evidence or restore an earlier database over current office records. Any database restore requires administrator decision and separate reconciliation of records after backup.
