# MRMS bookkeeping — full requirement acceptance register, 22 December 2026

Checked the saved MRMS-Bookkeeping-Requirements.md (19 December 2026, 59 unique numbered requirements and 19 pilot acceptance cases) against the continuation branch at c258c4d, the earlier development coverage, Pass 2/3, 22 December catalogue, split reconciliation, claim credit, evidence/follow-up and booking acceptance reports, and this change. This is not the separate 62-item wider MRMS requirements register. No requirement is marked production accepted solely because a screen or fixture exists.

**Status key:** P = partial implementation, D = development capability exercised for its primary scope (production still unverified), B = blocked by external evidence, permission, infrastructure or office decision, N = substantive workflow not implemented. A row can have both a working internal slice and an external gate. Do not turn these counts into a percentage.

## This pass: invoice closeout

- Added a store-scoped, paginated invoice-date closeout register reachable from the Invoice Desk. Unlike the scanned-delivery inbox it includes registered invoices awaiting receipt evidence. The two views remain separate.
- One row per invoice, not per allocation or receipt; separate latest review, latest recorded external booking evidence, latest approved split revision, invoice line net, recorded booked gross, settlement-verified gross, bank payment, credit, outstanding balance, receiving issues and current sent-claim outstanding amount. Period totals do not multiply gross, credit or claim by receipt count or allocation revision. Unknown settlement gross stays unknown and is counted separately.
- Period, store, literal supplier/invoice/item-code search, independent work filters and page navigation; summary drill-through, actual invoice/booking/settlement/receiving links. Global grid export intentionally disabled until per-store export scope can be applied. No source mutation or claim/payment inference.
- Latest recorded booking evidence is not a fresh source revalidation or closure. A revised review version is flagged; per-invoice booking validation remains the authority for current blockers/readiness. All amounts are GBP, and invoice date—not delivery or payment date—is the explicit period basis.
- New focused database tests cover duplication-safe totals, partial and stale claims, unknown gross, booking outcome independent from payment, search/filter, denied and cross-store scope. Route registered to invoice access. 24/24 focused tests passed across eight files; strict focused TypeScript and changed-page transpilation passed. Existing booking HTTP acceptance scenario extended but not executed in this partial checkout.

## Subsequent 22 December pass: catalogue and HO lifecycle
- Continued from e1f40c7. Implemented versioned proposal, review, manual recorded HO correction/creation, download result, and evidence-bounded rescan status in New Products and correction tabs and a separate catalogue work queue. No automatic catalogue or stock write. See MRMS_CATALOGUE_FOLLOWUPS_2026-12-22.md for boundaries and tests.

## Complete functional cross-check

| ID | Status | Current coverage and remaining acceptance |
|---|---|---|
| IN-01 | P/B | Generic delivery workbook import and source-backed receipt inbox; actual MSP Report 3 supplier/date-range worker and retries need approved live sample/profile. |
| IN-02 | P/B | Read-only configured Sheets adapter, immutable snapshot and row references; actual column mapping, tokens, attachments and schedule not qualified. |
| IN-03 | P | Confirmed order snapshot evidence; submitted order/amendment intake and all reference fields incomplete. |
| IN-04 | P | Original scoped invoice/supporting documents and credit classification; complete multipage reorder, split, replacement and manual correction acceptance missing. |
| IN-05 | P | Clipboard/file multi-photo receiving intake and preview; unattached text/photo inbox and mobile end-to-end acceptance missing. |
| IN-06 | P/B | Historical code/barcode, pack and catalogue evidence; authoritative HO/shop catalogue synchronization and full attribute mappings missing. |
| IN-07 | P/B | Preserved imports and monitoring infrastructure; source-specific schedules, refreshed counts and live retry acceptance outstanding. |
| IN-08 | P | Scanned-only delivery inbox; separate Payment Book and new invoice closeout including unlinked invoices; unified inbox for unmatched orders and photos/suggestions incomplete. |
| IN-09 | P/B | Extraction preview and mixed-rate totals; actual OCR, source field highlighting, persistent corrections and failed page retry/cost tracking incomplete. |
| MA-01 | P | Exact store/supplier/item scope, dates, references; approved supplier aliases and all candidate order/payment links incomplete. |
| MA-02 | P | Explicit reviewer basis and stored approval, ambiguous cases held; complete group matching with totals/order overlap missing. |
| MA-03 | P | Persistent many-to-many invoice/receipt line allocations and quantity/net values; four-invoice fixture and charge/VAT/order/payment combined allocations incomplete. |
| MA-04 | P | File hashes, invoice uniqueness, revision history, allocation correction and preflight reopening; general merge/unlink/supersede and revised source types incomplete. |
| MA-05 | P | Independent order review and invoice-receipt checks, split remainder; order backorder reason and fulfilment lifecycle incomplete. |
| UI-01 | P | Date/store/supplier/invoice/item filters, closeout outcome/claim/credit filters and grid search/sort; owner, richer search, preserved scroll and arbitrary delivery range incomplete. |
| UI-02 | P | Invoice-deduplicated closeout totals, booked gross and settlement gross, independent bank/credit/claim balances; grouped delivery, MSP gross, signed unexplained gap dashboard and task aggregation incomplete. |
| UI-03 | P | 13 actual-data delivery tabs and separate closeout; full order/payment/mapping/weight/other-issue views and one grouped grid with all amounts/owner/actions incomplete. |
| UI-04 | P | Issue reason, receipt/claim versions, follow-up date, keyboard grid; named case ownership, universal state and bulk approval incomplete. |
| PR-01 | P | Exact item comparisons, invoice, receipt, actual counts, claims and allocation grids; all fields in a single product record with order/catalogue/pack/VAT incomplete. |
| PR-02 | P | Exact code and supplier-scoped barcode candidates, ambiguous suggestions; authoritative aliases, variant and approved match workflow incomplete. |
| PR-03 | P | Decimal weight and explicitly attested unit/pack previews, no blind conversion; persisted general case/weight/return conversion through allocation and booking incomplete. |
| FI-01 | P | Decimal mixed VAT preview, manually verified gross/net/VAT/header adjustment and settlement comparison; Persistent rate breakdown and multi-rate charge/discount allocation with opt-in strict booking gate now implemented; source document extraction and full Payment Book check incomplete. |
| FI-02 | P | Signed line differences and split preview with positive/negative counts; original/explained/corrected cross-source financial gap and dashboard incomplete. |
| FI-03 | P | Synthetic quantity/cost effect and split allocated net calculations; versioned mixed-rate adjustment and rounding review implemented; all-source unmatched line and live invoice acceptance incomplete. |
| FI-04 | P | Physical count vs scan separated; damage/short-date/shortage draft, partial line credit and stale claim safeguards; full combined receipt allocation, replacement and overcharge workflows incomplete. |
| FI-05 | P | Decimal quantities and values, explicit pack attestations; configurable supplier rounding/tolerances and above-100g policy incomplete. |
| FI-06 | P | Price changes and prior agreed order evidence; catalogue margin/promotion flag, persistent separate overcharge and approved price change incomplete. |
| EV-01 | P | Multi-photo clipboard/file intake and previews, bounded limits; progress/retry, pasted messages and actual iPhone acceptance incomplete. |
| EV-02 | P | Original private bytes, uploader/history, exact duplicate guard; original sender/time/notes and audited evidence relink incomplete. |
| EV-03 | P | Manual code/count/date/lot evidence and uncertainty safeguards; actual OCR suggestions with confidence and source cross-check not qualified. |
| EV-04 | D | Copyable reason-specific shop query on selected invoice line, known item/store/supplier and quantities, no fabricated code or automatic send; complete live courier/WhatsApp acceptance pending. |
| EV-05 | P | Private original access and manual dispatch evidence; supplier-facing redaction/crop and attachment-preview workflow incomplete. |
| NP-01 | P | Same-store historical barcode/ItemCode across suppliers and scoped supplier-code lookup, actual missing-code candidates with cost, pack and source context; authoritative HO/shop master search and alternative-name search still incomplete. |
| NP-02 | D | Stored classifications, duplicate barcode/open-request guard, explicit approved existing ItemCode and physical-variant review; no authoritative master merge or external update. |
| NP-03 | P | Editable versioned HO entry proposal, unknown fields, invoice/pack/VAT/cost/department/retail/margin, photo reference and genuine scoped XLSX grid export; verified actual photo attachment/HO import format still pending. |
| NP-04 | D/B | Manual authorised HO confirmation and assigned ItemCode, target source store, downloaded/failed/retried and rescan lifecycle, global scoped work queue and history; live HO/shop catalogue updates and multi-store targeting require separate qualification. |
| NP-05 | D/B | Latest exact same-store/supplier/logical-delivery reimport validates positive scanned quantity, barcode, assigned ItemCode and supplier code (and description for description correction); ambiguous or reused rows blocked, later imports reopen active queue. No mutation to original or receiving claims. Actual download/refresh integration and full invoice reconciliation acceptance still pending. |
| CL-01 | P | Missing/damaged/short-dated issues; supplier-specific contacts, deadlines, shelf-life terms and extra claim categories incomplete. |
| CL-02 | P | Confirmed count, exact source line, reason, photo/date/lot safeguards, claim version and quantity cap; generalized approvals/replacement rules incomplete. |
| CL-03 | P | Unsent claim text with source line, cost/VAT/code and manual details; supplier/store grouped drafts, missing code flags, full multi-invoice subtotals incomplete. |
| CL-04 | P/B | Downloadable draft and reports, manual sent evidence; recipient/subject/attachment approval and supplier-facing PDF parity, verified send and unknown outcome recovery incomplete. |
| CL-05 | P | Supplier reply, dispute, rejected/promised credit or replacement, follow-up date and append-only revisions; full cancellation/reopen and verified replacement/return closure incomplete. |
| CL-06 | P | Exact claim-line partial credit, invoice credit cap, prevention of reuse, independent balances; authorised settlement, reversal and verified replacement closure incomplete. |
| BK-01 | P | Explicit versioned preflight, current scope, exact stored split/receipt price and quantity, claims policy, duplicate prevention and financial blockers; optional strict current tax-review gate implemented; fully integrated correction and exception authorisation missing. |
| BK-02 | P | Booking review, net/VAT/gross/adjustment, claim count, source delivery links and history; persistent per-rate totals, residuals and adjustment review implemented; automatic source-document-derived values incomplete. |
| BK-03 | D/B | Manual external observed outcome/reference, unknown recovery requiring checked absence and fresh approval; actual once-only destination submit/read-back not authorised or qualified. |
| BK-04 | P/B | Independent settlement evidence and Payment Book working-copy versions; live approved Sheet compare-and-write with before/after verification not enabled. |
| BK-05 | P | Current booked review closure/reopen without double booking, claims tracked independently; full multi-invoice delivery close and revised source/adjustment lifecycle incomplete. |
| RE-01 | P | Real XLSX and some PDF report routes, per-loaded-grid export scope; all tabs and full delivery combined XLSX/PDF with complete headers not finished. |
| RE-02 | P | New period invoice closeout and existing sales/order reports; complete daily delivery discrepancy/ageing/supplier performance, actual order fulfilment and drill-through incomplete. |
| RE-03 | P | Delivery registration inbox, claim follow-up, new unknown booking and outstanding payment/claim filters; unified assigned tasks, failed import inbox and alerts incomplete. |
| AD-01 | P/B | Existing MRMS role and store authorization, scoped reads/downloads; full HO/office/finance and shop-role acceptance on live accounts required. |
| AD-02 | P/B | Existing store/automation config and explicit pending-claim booking policy; supplier aliases/terms/templates/tolerances and read-only scheduling not all configurable. |
| OP-01 | D/B | Reuses web app, relational DB, auth and store scope; dedicated office service/network/staging validation not performed. |
| OP-02 | P | Stable source, receipt, allocation, invoice, claim, settlement, booking and review IDs; universal lineage, original invoice version and catalogue links incomplete. |
| OP-03 | P | Versioned reviewer and transactional concurrency safeguards; background import/extraction queue, full corrections and retry telemetry incomplete. |
| OP-04 | P/B | Private scoped originals/exports and pinned backup/rollback harness; real grants, retention, restoration and approved AI processing require office validation. |
| OP-05 | P/B | Desktop searchable grids and mobile file intake; full iPhone, concurrent uploads, long invoices, reconnect and failed source tests pending. |
| OP-06 | P | Manual processing and stored scan drafts; extraction costs, page retry, reuse and full correction audit incomplete. |

## Original acceptance scenarios (development evidence is not a production pass)

| ID | Status | Evidence / remaining |
|---|---|---|
| T01 | Partial | Separate Payment Book and delivery inbox plus invoice closeout; actual pre-scan Payment Book flow and live match not qualified. |
| T02 | Partial | Persistent many-to-many sources and one-invoice-per-row closeout; exact four-invoice Hayes scenario and combined amounts need full system test. |
| T03 | Partial | Scoped matching and ambiguity rules; new closeout scope tests exclude another shop, actual two-load ambiguity not fully tested. |
| T04 | Fixture | Prior approved 12+8 allocation reaches zero remaining, current booking source validates exact split; pilot real-source run still required. |
| T05 | Partial | Prior attested case/piece preview; general persistent conversion and booking not accepted. |
| T06 | Partial | Prior order-only discrepancy comparison; full scenario still required. |
| T07 | Fixture/partial | Same-store cross-supplier exact barcode lookup prevents duplicate creation; manual correction/approval/download and exact new import verification implemented, authoritative HO lookup and live store run pending. |
| T08 | Fixture | Versioned HO entry/approval/creation evidence/assigned code/download failure and successful retry/rescan exercised with synthetic SQL; actual HO and store integration and full browser test still pending. |
| T09 | Partial | Multi-photo intake and separate damage claim; real clipboard plus claim E2E not run. |
| T10 | Partial | Date/evidence safeguards and shop query; unreadable photo OCR needs acceptance. |
| T11 | Partial | Prior £7 gap calculation; complete £7.50 claim and order follow-up together not proven. |
| T12 | Fixture | Prior £5 of £7.50 claim credit leaves £2.50; cap and duplicate guard, new closeout preserves £2.50. |
| T13 | Partial | File dedup and revision/preflight reopen; general corrected invoice document flow incomplete. |
| T14 | Partial | Persistent mixed-rate tax and multi-adjustment review with exact printed totals and stale approval booking rejection tested in isolated database; real invoice and payment book pilot pending. |
| T15 | Fixture/manual | Prior unknown read-back, checked absence, reapproval and duplicate guard; new query shows unknown independent of payment. External connector timeout/read-back not tested. |
| T16 | Partial | Some scoped XLSX/PDF exports; all requested tab/full supplier output not validated. |
| T17 | Fixture | Synthetic scope tests for invoice and closeout; full live store-role and direct evidence URLs still require E2E. |
| T18 | Partial | Earlier opposing +/-5 split preview tests retain both issue counts; unified signed discrepancy dashboard not completed. |
| T19 | Fixture/partial | Earlier decimal 10.5 vs 10 allocation at £4 shows 0.5 and £2. Physical claim tolerance policy not fully decided. |

## Mandatory release barriers

1. Complete authoritative catalogue/HO integrations and wider approval scope, integrated all-source reconciliation and persisted corrections, issue ownership and report parity. Do not confuse broad tab availability with working end-to-end features.
2. Obtain approved representative Hayes and Watford Report 3, Payment Book, purchase order, credit and invoice mappings; confirm supplier terms and conversion/rounding rules.
3. Obtain explicitly approved, destination-specific booking/read-back, Sheet write and supplier email workflow access for outbound integrations. Preserve read-only defaults; never enable live mutation on speculative mappings.
4. Restore trusted Git HTTPS certificate chain and complete checkout. Run full Next.js production build, entire unit and authenticated E2E suite, fix previously recorded baseline regression failures. Current tests use synthetic SQL fixtures and focused source, not the full app.
5. Test isolated staging database migrations/grants/restore, service identity, TLS, real store role scope and the 19 pilot cases. Only then deploy the approved release. No live business record was changed in this pass.

## Subsequent 22 December pass: financial review and booking gate
- Versioned original invoice arithmetic review with per-line VAT, multiple separately rated header charges and discounts, printed totals, explicit rounding basis, residuals and history. Strict booking gate is opt-in and references the exact currently matching revision. See MRMS_INVOICE_TAX_REVIEW_2026-12-22.md; not a production acceptance.
