# MRMS bookkeeping continuation — 21 December 2026, pass 2

Base: verified remote commit 3df113a488bec6d7fec365296739b476bb0ab0a7. Prior report and all 62 canonical traceability entries read. No restart, live office records, real Sheets request, supplier communication, catalogue or booking writes.

## Scope and verification

- Added a bounded configurable read-only Google Sheets adapter that uses the existing Payment Book validation, snapshots and scoped history. Exact visible sheet ID/title, assigned store and stable archive deduplication tested with mock HTTP responses. Manual import UI conditional on explicit feature flag. No live credential received or used. See MRMS_READ_ONLY_SHEETS_AND_BOOKING.md.
- Added decimal financial preview by VAT rate with attested line nets, discounts and charges, explicit line/rate rounding and signed printed-total residuals. Unverified or missing data yields no calculated final total. A single header adjustment rate each is supported; allocation across multiple rates remains manual. Query-based preview values are not persisted (avoid sensitive URL logging before rollout).
- Explicit checked case counts now supported in invoice draft receipt comparison; the operator must verify printed numeric packs and reported units/costs. kg/g preserved. A standalone line-allocation validator supports explicitly linked many-to-many invoice/receipt quantities and rejects scope, item, conversion, duplicate and over-allocation conflicts. Not yet wired to a persistent multi-invoice editor; no automatic allocation or physical shortage claim.
- Added feature-gated internal booking evidence for an existing reconciled invoice; checklist, exact current review/version, manual external confirmation reference and notes, unknown/checked-absence/confirmed transitions, atomic lock and uniqueness. No external action. Migration added to existing release allowlist; fixture schema exercised.
- Recovered headless Chromium locally using an isolated npm package; no project dependency or release change. Standard Playwright download returned HTTP 403. Browser and HTTP tests exercised a disposable database, not office data.
- Full unit tests: 354/354 in 59 files (30-second limit); optimized build and TypeScript pass. Authenticated bookkeeping system suite: 17/17 including previously blocked queue browser case and new manual booking recovery. Selected unauthenticated legacy regression suite: 11/11 (ordering, promotions, sales/API and wastage). The PDF draft HTTP case was rerun after adding mixed VAT/charge/discount and missing-rate assertions: 1/1 passed. These are selected regressions, not every system test.

## 18 requested priorities

Status: Partial means functionality exists but acceptance incomplete; Pending means no new implementation in this pass; Blocked means live permission/mapping required. All rows are **not deployed**.

| # | Status | Verified progress and remaining |
|---|---|---|
| 1 | Partial; live blocked | Read-only configured Sheet profile, fixed-host GET, store validation, manual import, deterministic history and duplicate guard; three mock fixture tests. Need approved real columns/IDs, token refresh, durable retry log and scheduled job. |
| 2 | Partial; live blocked | Existing generic MSP/Nebula Report 3 workbook mapping, preserved samples and tests; no new proprietary adapter format inferred. Need authorised examples, exact supplier selection/source and worker retry integration. |
| 3 | Partial | Explicit many-to-many quantity allocation validator tested with synthetic deliveries; persistent scoped allocation editor, revision and reconciliation integration still needed. |
| 4 | Partial | Mixed-rate net/VAT/gross arithmetic, signed residual, separately attested single-rate adjustments, explicit case conversion and decimal weight tested. Need multi-rate header allocation, four-source totals, corrections and verified production rules. |
| 5 | Partial; automated blocked | Manual booking evidence checklist, verified external reference, optimistic concurrency and locked duplicate protection, unknown/absence/confirmed workflow passed HTTP test; human confirmation only. Need real destination mapping, correction/reversal, policy and independent read-back. |
| 6 | Partial | Existing workspace plus financial and manual booking panels. 13 dedicated tabs and unified filters/exports not complete. |
| 7 | Partial | Existing barcode/vendor lookup. HO creation, download/rescan workflow still pending. |
| 8 | Partial | Existing unsent claim drafts, receiving evidence and invoice-level credits tested; claim-line allocation/follow-ups/contact-specific reports pending. |
| 9 | Partial | Prior retry/pack/page/discount fields retained; no new provider calls, corrections or cost accounting yet. |
| 10 | Partial | Existing manual photo evidence tested; multi-photo clipboard, barcode OCR and shop drafts pending. |
| 11 | Partial | Existing workbook grid exports and comparison reports retained, new VAT grid XLSX; full combined and standalone PDF parity pending. |
| 12 | Partial | Existing invoice inbox and period sales dashboard browser-tested; unified booking backlog, claim/credit/issue dashboard pending. |
| 13 | Partial | Existing office automation/monitoring unaffected; scheduled Sheet job, failure notifications and Telegram pending. |
| 14 | Dev verified | Recovered Chromium; previously unexecuted inbox browser test passed, plus other bookkeeping browser cases. |
| 15 | Partial | See acceptance cross-check below; not all 19 cases individually satisfied. |
| 16 | Partial | Synthetic Hayes/Watford store separation, split allocation, unrecognised identifier and partial credit test coverage; no real invoices or integrated full workflow across both stores. |
| 17 | Partial verified | Selected regression 11/11, 354/354 full unit suite, sales dashboard 17-case bookkeeping suite. Full system/office run pending. |
| 18 | Dev verified | Existing requirements traceability maintained, continuation committed on a separate development branch. |

## Original pilot acceptance T01–T19 (dev-only)
| ID | Status | Evidence / gap |
|---|---|---|
| T01 | Partial | Existing independent snapshots and queue; no fabricated receipt; live inbox route pending. |
| T02 | Partial | Four reference mapping and many-to-many validator; persisted 4-invoice allocations pending. |
| T03 | Partial | Same-store scoping, ambiguous match guard and Hayes/Watford isolation verified; full office ambiguity resolution pending. |
| T04 | Partial | Synthetic split quantities with remainder and over-allocation rejection pass; persistent allocation missing. |
| T05 | Partial | Two cases of 12 vs 24 each, prices, attested pack and unknown pack guard unit-tested; real E2E receipt qualification pending. |
| T06 | Partial | Confirmed order evidence and order-only imbalance separated; full worked scenario pending. |
| T07 | Partial | Historical code/barcode tests; HO download and rescan absent. |
| T08 | Pending | Full new product workflow not implemented. |
| T09 | Partial | Existing damage/photo evidence tests; two-photo clipboard pending. |
| T10 | Partial | Existing required evidence safeguards; unreadable date OCR not tested. |
| T11 | Partial | Existing £7 net breakdown tested, integrated proposed claim still not proven. |
| T12 | Partial | Existing partial credit and reuse test at invoice level; claim-line linkage missing. |
| T13 | Partial | Repeated snapshot import blocked, original preserved; revised-invoice approval reopening not universal. |
| T14 | Partial | Mixed VAT rates, separate charge/discount and rounding arithmetic tested; actual multi-rate header allocation and full reconciliation pending. |
| T15 | Partial | Manual unknown result, checked absence and confirmed evidence duplicate rejection HTTP passed; no automated destination submission or simulated external timeout. |
| T16 | Partial | Existing Excel/PDF reports and VAT grid export; correction/full supplier workbook PDF parity pending. |
| T17 | Partial | Scoped document access including Hayes/Watford passed; full shop-role and external evidence access matrix pending. |
| T18 | Pending | Sign-preserving line preview retained; dashboard net-zero issue count missing. |
| T19 | Partial | Decimal weight and 0.5kg allocation residue tested; beyond-100g policy awaits decision. |

## Production gates
No deployment. New booking evidence is disabled unless explicitly enabled. No live Sheets access or token configured. Need real representative mappings (including sheet date/value formatting and supplier IDs), delivery sample, approval/roles, verified external booking policy, service identity and database staging migration/restore and grants check. Existing office release remains backup/rollback governed. Verify full browser suite and source adapter live read-only in isolated pilot before activation; do not enable writes, emails, catalogue changes or automated booking.
