# MRMS 2.0 bookkeeping continuation — 21 December 2026

## Decision and scope
Development branch only. No production deployment, live data modification, outbound claim email, AI submission, catalogue writes, Payment Book writes or MSP booking. The latest remote office redesign at bfd5b6f was used; the saved two-commit invoice-history/reference-review patch applied cleanly and superseded the older one-commit patch. The previous audit (62 canonical items) remains the baseline, not a production certification. The separate 19 December bookkeeping functional specification and its acceptance tests T01–T19 were compared with that audit and this code.

## User's ten tasks
Status: **Partial** = development evidence exists, but one or more acceptance criteria are not met; **Pending** = not yet implemented; **Blocked** = requires verified external information/access or operational decision. All rows: production **not deployed / not verified**.

| Task | Status | Existing + new evidence | Tests this pass | Remaining / blocker |
|---|---|---|---|---|
| 1 Data collection | Partial; live connectors blocked | Scoped workbook imports, immutable Payment Book snapshots, duplicate hash protection, explicit exact references and grouped review, import history, narrowly verified legacy reference suggestions. | HTTP delivery, both pilot stores, Payment Book, guarded internal handoff passed. | Approved Sheet IDs/column meanings/supplier aliases, authorised read-only MSP delivery export endpoint and scheduler, stable row IDs, retry/error monitoring, line allocation across multiple invoices and split loads. |
| 2 AI invoice processing | Partial; live provider blocked | PDF/JPEG/PNG original saved; optional extraction and review, unchanged file duplicate guard. Added pack, discount, printed header references/address/charges and source page; legacy drafts readable. Saved failed/unscanned invoice can be acquired atomically for a retry; reviewed/in-flight/support files excluded. | Schema and null/leading-zero tests passed; PDF original, duplicate and disabled-retry HTTP checks passed. | Real multi-page OCR and photo qualification, approved processing policy/credentials, manual correction versions, page split/rotation, detailed VAT by rate, uncertainty fields and extraction-cost/attempt audit, crash-stuck scan recovery. Enabled retry and provider response not integration-tested. |
| 3 Discrepancies | Partial | Exact identifier conflict guard, frozen order comparison, selected split receipt checks, human count confirmation, cost and weight tolerance. New attested draft net breakdown preserves printed net, signed gap, quantity effect, cost effect, residual; missing inputs stay unknown. | £7 gap / £5 quantity / £2 cost / £0 residual and decimal-weight tests; order comparisons passed. | Full four-source line allocations, pack conversion, mixed VAT/discount/charges, promotions/margins, missing/new line classification and whole-delivery totals/claim basis. Never claim from a scan gap. |
| 4 New products | Partial | Exact historical barcode/supplier-code suggestions and conflicts; read-only catalogue evidence. | Historical supplier code and latest barcode HTTP passed. | Cross-catalogue aliases/description candidates, verified HO template, approvals, create/download/shop confirmation/rescan workflow and duplicate guards. |
| 5 Claims | Partial | Missing/damaged/short-date evidence, count-based draft, unsent text, version-specific manual dispatch evidence, credit and settlement allocation cap; invoice history. | Receiving/claims and settlement HTTP passed. | Supplier contacts/terms and email approval/send integration, consolidated supplier-safe PDF/XLSX, replies, claim-line credit allocations, short-date and weight policy. |
| 6 WhatsApp | Partial | Private photo evidence and manual document intake with scoped originals. | Evidence permissions and cross-store file protection passed. | Text/multi-photo clipboard, expiry/barcode OCR and shop queries, redaction, approved direct integration; keep manual route. |
| 7 Booking | Partial; automated destination blocked | Versioned internal Payment Book working copy and exact handoff; review vs payment separate. No booking submission. | Exact/stale/duplicate internal handoff HTTP passed. | Booking checklist, real manual confirmation with external reference, destination mapping and permission, idempotent submission, verified result/unknown recovery. |
| 8 Workspace | Partial | Overview, Discrepancies, Documents, Receiving & claims, Invoice history, linked invoice/order/settlement pages, shared search/filter/sort and permitted Excel grids. New scan draft grid. | HTTP workspace and history evidence; browser queue test could not launch. | All 13 requested dedicated tabs, full-delivery/selected-tab PDF and XLSX, consistent financial rollup, mapping and correction workflows. |
| 9 Management/mobile | Partial | Sales dashboard, invoice inbox, office operations, receipt and credit records. | ADM and historic source tests passed; complete dashboard/mobile qualification pending. | Store booking backlog, unresolved issues/credit aging/recovery/HO tasks, job status, weekly/monthly bookkeeping reports, optional authorised Telegram. |
| 10 Test/deploy | Partial; office rollout blocked | Existing release and rollback runbook retained; no new DB migration. Synthetic Hayes/Watford import and permission test added. | 343/343 unit tests on extended timeout rerun, full optimized build + TS passed, 11/12 selected HTTP/browser cases passed; Chromium launch failed before one test executed. | Real pilot samples, actual PostgreSQL migration/restore rehearsal, full browser/mobile E2E, actual runtime smoke, approval and baseline measurement. |

## Acceptance test cross-check (19 December specification)
No acceptance case is called fully accepted merely because a subset has a passing development test. No real office sample was processed.

| ID | Status | Evidence / missing |
|---|---|---|
| T01 | Partial | Payment rows retained independently; no fabricated delivery; inbox-first full workflow not newly qualified. |
| T02 | Partial | Four reference columns and unchanged combined amount; line allocations absent. |
| T03 | Partial | Exact and candidate references scoped; new Hayes/Watford duplicate and isolation test; ambiguity workflow still incomplete. |
| T04 | Partial | Selected split receipt order balance tested; complete invoice allocation missing. |
| T05 | Pending | General attested case-to-each matching not wired. |
| T06 | Partial | Order vs receipt preview, no automatic claim; exact end-to-end scenario not qualified. |
| T07 | Partial | Historical barcode lookup passed; HO download/rescan workflow missing. |
| T08 | Pending | Full new-product workflow absent. |
| T09 | Partial | Damaged receipt and private photo support tested; multi-photo clipboard scenario pending. |
| T10 | Partial | Short-date evidence requirements; unreadable OCR/date-type handling not qualified. |
| T11 | Partial | New unit test £7 / £5 / £2 / £0 reported gap; separate count claims tested elsewhere; integrated £7.50 proposed credit unverified. |
| T12 | Partial | Partial invoice settlement and reuse guards tested; claim-line credit linkage missing. |
| T13 | Partial | Repeat import blocked, current versions; corrected invoice review reopening not universal. |
| T14 | Pending | Mixed VAT, header discounts/charges and totals not fully reconciled. |
| T15 | Blocked | Booking adapter not enabled; no timeout end-to-end test. |
| T16 | Partial | Existing report exports; standalone correction and complete multi-tab/supplier PDF parity not qualified. |
| T17 | Partial | Authenticated cross-store original file denied in Hayes/Watford and receiving evidence test; full shop-role route matrix pending. |
| T18 | Pending | Separate signed line values but net-zero issue count dashboard not qualified. |
| T19 | Partial | Decimal weight breakdown unit test confirms 0.5 kg × £4 = £2 effect; confirmed count policy above 100g remains undecided. |

## Original functional requirements cross-reference
All numbered groups reviewed against the supplied requirements, retaining the more detailed prior 62-item audit at docs/MRMS_REQUIREMENTS_TRACEABILITY.md. No prior Dev status upgraded to production complete.

- IN-01–09: tasks 1, 2, 6 (partial); live sources blocked.
- MA-01–05: tasks 1, 3 (partial); approved mapping and cross-invoice allocations missing.
- UI-01–04: tasks 8, 9 (partial); complete tab set, issue ownership and financial rollup missing.
- PR-01–03 / FI-01–06: tasks 3, 4, 5 (partial); source units and uncertainties remain explicit; general case conversion, VAT and margin pending.
- EV-01–05: task 6 (partial); consented direct messaging integration blocked.
- NP-01–05: task 4 (partial); new entry and downstream lifecycle pending.
- CL-01–06: task 5 (partial); external send requires approval and verified outcome.
- BK-01–05: task 7 (partial); external booking and Sheet writes blocked, independent payment kept.
- RE-01–03 / AD-01–02: tasks 8–10 (partial); full reports, automation settings and phone alerts pending.
- OP-01–06: tasks 1, 2, 10 (partial); existing permissions/privacy, database and release strategy reused. Real worker orchestration, cost monitoring, restore and mobile qualification missing.

Prior audit's ordering/ADM/catalogue/promotion/label items (SH, OP, ADM, DQ, PR, DL), and legacy bookkeeping/payment/workflow/evidence/submission items remain explicitly recorded in the original traceability ledger. Promotions and label deployment were not modified.

## Verification and rollout
- npm ci completed with supplied trusted CA; no office environment file or credentials used.
- Focused suite 41/41; complete test first run 342 pass + 1 existing five-second migration timeout; isolated migration retest passed, then complete suite with 30-second limit 343/343 in 55 files. Timeout change was a command-line test parameter, not a product or configuration change.
- npm run build -- --webpack passed compilation and TypeScript.
- Selected Playwright 11 passed, 1 not executed because /usr/lib/chromium/chromium absent. 11 were authenticated HTTP integration tests using the isolated fixture database; no actual OCR/provider call. Do not describe this as full browser E2E.
- Existing SQL schema unchanged; PGlite fixture setup exercised migrations, not production PostgreSQL restore.
- Existing release procedure: docs/MRMS_BOOKKEEPING_OFFICE_RELEASE.md. Keep feature flags/outbound actions disabled until the approved isolated service, database, TLS, backups, restore and authenticated smoke are verified. No production deployment in this pass.

## Next office dependencies
1. Approve explicit read-only Payment Book mapping for visible Hayes and Watford (including supplier/date/reference and whether amount means booking, invoice, payment or claim), representative source rows and a stable supplier alias list.
2. Provide representative linked invoice, scan, order and physical counts for both stores; agree weight tolerance above 100g, pack basis and supplier claim terms.
3. Confirm authorised AI processing, approved key storage, retention, manual review roles, and external destination policy. Credentials must stay outside repository.
4. Verify dedicated staging unit/DB/TLS and run full system + real sample tests. Capture baseline minutes per delivery and compare with pilot before claiming savings.
