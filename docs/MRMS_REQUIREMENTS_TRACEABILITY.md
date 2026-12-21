# MRMS 2.0: requirement-by-requirement audit

Source: [Ajithan’s saved MRMS 2.0 requirements](https://chatgpt.com/space/page_a39737ec68dc819181fcfe59332b0a5c). The table covers every numbered requirement. It describes the development build, not production. **Dev** = supported in this branch with code or tests; **Partial** = useful slice, not the entire acceptance criterion; **Blocked** = deliberately not enabled without a decision, verified data or access; **Hold** = no work on that feature in this pass. A test using synthetic inputs is not evidence that office integrations or source data work.

| Requirement | Status | What exists and what remains |
|---|---|---|
| BK-01 | Dev | Store/date delivery inbox and receipt workspace; no-import coverage is shown as unknown, not zero arrivals. |
| BK-02 | Partial | Immutable Payment Book export copies, up to four explicit invoice references, exact/candidate distinction and no duplication of combined amounts. Live Sheet mapping and confirmed multi-invoice linkage still need verification. |
| BK-03 | Dev | PDF/JPEG/PNG delivery attachment without Payment Book or shop link, original kept and scoped. |
| BK-04 | Partial | Opt-in extraction/review, file-level duplicate checks and register reference warnings. Live AI, equivalent different images and cross-source duplicate resolution not qualified. |
| BK-05 | Partial | Overview, Discrepancies, Documents, Receiving & claims; Excel review. Overview lists exact referenced invoices with verified gross, allocated payments/credits and open balance. Invoice history adds dated review, claim and settlement evidence; no inferred VAT, booking or whole-delivery total. |
| BK-06 | Partial | Exact ItemCode/barcode/supplier-scoped candidate logic and explicit conflicts. Name-only/catalogue suggestions still require approved mapping input; nothing writes automatically. |
| BK-07 | Partial | Confirmed each and g/kg rules, unit/price attestation and separate supplier issue evidence. General verified case-to-each conversion across the reconciliation screen not complete. |
| BK-08 | Partial | Unit-based claim draft with net/VAT/ref, and internal XLSX/PDF reports. No automatic send; consolidated per-delivery commercial report and supplier-address rules not complete. |
| BK-09 | Partial | Missing, damaged, short-dated reasons, affected quantities, photo/date/lot safeguards and overlap protections. Short-date original/date type still needs human verification. |
| BK-10 | Partial | Clipboard/file photo evidence on the invoice line, scoped original access and human review. No WhatsApp monitoring. |
| SH-01 | Dev | Positive observed deliveries select latest barcode by business date plus deterministic import tie-break. |
| SH-02 | Dev | Supplier/code observations stay tied to the latest barcode, with date, source reference and unit/case basis where available. |
| SH-03 | Partial | Grid can copy permitted identifiers; case-review workbook includes store-specific latest observed barcode and supplier code. No automatic Order Sheet write-back from supplier history. |
| OP-01 | Dev | Separate user-selected historical and future windows, stores, suppliers and source coverage. |
| OP-02 | Partial | Order Sheet displays back-data, supplier columns and case information; review workbook adds exact-store observed barcode/date for selected rows. Live supplier-site prices not connected. |
| OP-03 | Dev | Full-case calculation and supplier comparison require matching units/pack; estimated PO appendix does not replace manual order quantities. |
| OP-04 | Partial | Chooses least whole-case net cost only across comparable valid local quotes; filters changed, inactive and expired inputs. Supplier availability and all-in landed-cost comparison remain unknown. |
| OP-05 | Dev | Review workbook groups by store/supplier and carries code, observed barcode if found, cases, rounded units and net estimate. No external orders. |
| OP-06 | Dev | Saved Book Stock, timing/coverage and inbound are distinguished; no missing-stock-as-zero assumption in preflight. |
| OP-07 | Blocked | No approved supplier portal session or verified live account workflow used. Existing quotes come from saved/local imported price lists. |
| OP-08 | Partial | Review workbook groups estimated per-line cheapest whole cases across suppliers. No optimization over unknown minimum, delivery charge, availability, or supplier account terms. |
| OP-09 | Dev | Department/category filter plus explicit coverage and historical dates. |
| OP-10 | Blocked | Pimlico and other account-specific site checks have not been authorized or qualified end to end. |
| OP-11 | Partial | Frozen confirmed order reference, quantity/cost and source workbook per evidence version. Automatic link at placement and full pack/currency snapshots not universal. |
| OP-12 | Partial | Selected confirmed order vs invoice/receipt review; same-invoice split deliveries and overlap protection. Cross-invoice split matching and general pack/VAT cases remain review-only. |
| ADM-01 | Dev | London-date rollover independently of imports; chosen dates/draft edits keep their context. |
| ADM-02 | Dev | Manual and visible-tab refresh; complete single-day evidence gives mapped-item zero, while missing/partial data is labelled. |
| DQ-01 | Blocked | No approved category source/mapping for AI recommendation. |
| DQ-02 | Partial | Exact historical store/supplier/item/barcode/pack code suggestion; conflict guard and source row. Authoritative catalogue maintenance not automated. |
| DQ-03 | Partial | Latest observed barcode and older observations stay separate. No approved master alias register update/merge. |
| DQ-04 | Blocked | Approved supplier/category ranges and atomic catalogue permissions unavailable; no PLU/EAN assigned. |
| DQ-05 | Partial | Scoped evidence review and history without silent edit. Bulk catalogue repair and affected-store posting remain outside pilot. |
| ME-01 | Blocked | No timed pilot on approved office data. Validate against the 24–48-hour baseline before claiming a saving. |
| PAY-01 | Partial | Registration/review and actual bank/credit allocation are distinct. Verified external booking state is not yet connected. |
| PAY-02 | Partial | Approved evidence can be prepared from local CSV and manually matched. No official live bank, statement or credit feed. |
| PAY-03 | Partial | Same-store/supplier payment and credit allocation, cap and uniqueness guards; cross-store, reversals, refunds and overpayments still need review. |
| PAY-04 | Partial | Invoice open balance and settlement history; supplier-wide period closeout, bank/statement matching and full VAT/due-date report remain open. |
| WF-01 | Partial | Invoice Desk defaults to seven days, oldest registration exceptions first, with store and 1/7/14-day filters. True booking, claim and cash states are not yet unified on every row. |
| WF-02 | Partial | Draft, version-specific manual send evidence and invoice-level credit appear together in the delivery history. A supplier reply or credit-to-claim allocation is not inferred. |
| WF-03 | Partial | Versioned draft/evidence, named reviewers, source links, and scoped quality review. Organisation-wide case ownership and bulk review incomplete. |
| WF-04 | Partial | Order preflight and invoice open balances. Weekly/monthly cross-supplier closeout view, automated digests and external checks not active. |
| EV-01 | Hold | Management approval needed before external store links. Office path works without them. |
| EV-02 | Partial | Office actual-count and photo evidence; no management-approved shop round-trip flow. |
| EV-03 | Partial | Explicit unit verification and immutable count revisions; competing photo/text needs human review. No automatic conflict overwrite. |
| EV-04 | Dev | Counted extras distinguished from paid quantity while retaining the original invoice line value; no stock posting. |
| EV-05 | Dev | Inclusive 100g shortfall tolerance, keeps actual net weight and original invoice line value. |
| EV-06 | Blocked | Above threshold goes to review; full shortage vs only excess over tolerance is still unconfirmed. |
| EV-07 | Dev | Uncharged extra weight remains actual net receipt, not a fake free line; original invoice amount retained. |
| SUB-01 | Partial | Private invoice/credit/supporting documents by delivery and exact register links. No live Payment Book image import. |
| SUB-02 | Partial | Internal versioned working copy preserves original imported values. Live source conflicts, source cell identity and linked attachments not fully connected. |
| SUB-03 | Partial | Explicit internal review/handoff of exact delivery and working-copy revision, duplicate/stale protection. No actual Mieszko or Payment Book write, confirmation or partial external retry. |
| SUB-04 | Partial | Unsent claim text and recorded external sent evidence; no emailing by MRMS. Supplier-specific recipient/attachment presets still need source and approval. |
| SUB-05 | Partial | Delivery Invoice history shows registered invoice, this-workbook review versions, confirmed receipt counts, claim draft versions, recorded sends and allocations. Original documents, handoffs, supplier replies and external destination results are not unified here. |
| PR-01 | Hold | Promotion code not changed or requalified in this pass. |
| PR-02 | Hold | Promotion posters/leaflets unchanged. |
| PR-03 | Hold | Promotion history unchanged. |
| PR-04 | Hold | No weekly verification job changed or enabled. |
| PR-05 | Hold | No promotion removal or POS verification performed. |
| DL-01 | Blocked | No approved two-file samples, join rules or label layout for this build. |
| DL-02 | Blocked | No approved issued snapshot source. |
| DL-03 | Blocked | Change-only printing depends on the approved layout and snapshot. |
| DL-04 | Blocked | Samples needed for an end-to-end label test; no labels sent. |

## Release gates
The pinned checkout and synthetic build do not authorize office deployment. Confirm the dedicated office service, approved database and TLS, authenticated smoke testing, real example files/quotes and destination mappings. Keep live integrations off until verified. No supplier order, payment, email, stock or promotion action is performed by this audit.

## Later requests, rechecked separately

All 62 canonical numbered items match this ledger exactly (14 Dev, 32 Partial, 10 Blocked, 6 Hold). The counts are not a completion percentage. Later requests below are not included in the 62.

| Later request | Status | Checked result |
|---|---|---|
| Sales-only dashboard | Dev | Yesterday, last 7 closed days, last Mon–Sun, week-to-date, 14-day daily view and four full weeks by store. Missing/unverified data is distinct from zero. |
| Automation separate from dashboard | Dev | Import monitoring and recovery in Office Operations; CRM scheduling settings in the same navigation area. No office worker was started. |
| Prioritize and fix sidebar | Dev | Dashboard → Bookkeeping → Deliveries → Orders; 47 configured routes retained with existing role/flag rules and independent keyboard scrolling. |
| Click delivery into discrepancy workspace | Dev | Invoice Desk links into Discrepancies with a matching invoice preselected when known; documents, claims and history remain separate tabs. |
| Excel-like site tables | Partial | Key bookkeeping, invoice, delivery, sales, purchase and saved-order review tables share the workbook grid. Specialist entry forms and remaining admin/report grids are not all converted. |
| Whole-site redesign | Partial | [Workspace design](MRMS_OFFICE_WORKSPACE_DESIGN.md) retained; sales dashboard and Invoice Desk are implemented slices. Delivery closeout and order readiness each need additional workflow coverage. |

### Next unresolved gates

- Keep live Payment Book images, booking writes, external email and real-invoice OCR off until source mappings, permissions and sample workflows are verified. Preserve human approval and separate delivery, booking and paid states.
- For live ordering, validate supplier portals, pack/availability, minimum order and delivery charges. Historical/local quotes are not current portal prices.
- Preserve the existing 100g tolerance; leave above-threshold claim amount for an explicit decision. Shop links require management approval; Promotions remain held, and Deli Labels require the agreed source formats, prior-issued snapshot and layout.
- A production approval, verified office service/database/TLS and authenticated smoke test are required before office rollout. No live records were changed in development.

### 21 December continuation, pass 2
See [task and acceptance-test update](MRMS_BOOKKEEPING_PROGRESS_2026-12-21_PASS2.md) and [operator configuration](MRMS_READ_ONLY_SHEETS_AND_BOOKING.md). The 62 canonical status categories above are preserved (no production acceptance inferred). BK-02/SUB-02 now have a mock-tested bounded read-only Sheets adapter and gated manual snapshot route; live mapping, schedule and retry history still missing. BK-05/BK-07 and OP-12 now have attested VAT/pack arithmetic and standalone allocation validation; persistent cross-invoice review still missing. PAY-01/SUB-03/WF-01 now have feature-gated manual external booking evidence with unknown/absence/confirmed transitions and duplicate guards, not automated external booking. Browser launch was repaired in the development environment and the previously blocked inbox test passed. All approval and rollout gates remain.

### 21 December continuation, pass 3

See [pass 3 implementation, acceptance cross-check and staging gates](MRMS_BOOKKEEPING_PROGRESS_2026-12-21_PASS3.md). Verified the same 62 canonical identifiers against the saved recheck; retained their status categories (no broad acceptance promotion). BK-02/BK-05/BK-07/OP-12/WF-03/SUB-05 now have immutable line-allocation revisions with scoped source quantities, separate approval, and approval-triggered review reopening. PAY-01/SUB-03 remain partial: allocated invoices are held from manual booking evidence until the split financial review is integrated. The independent original bookkeeping functional spec has 59 separately numbered identifiers plus 19 pilot tests; the pass 3 report distinguishes those from this broader 62-row ledger. All production gates remain.

Pass 3 additionally exposes filtered missing/price comparison reports and persisted shop evidence, credit and booking tabs. Ten of thirteen delivery sections are present with real data; not all tab acceptance/export criteria satisfied. T04's exact 20-unit split is fixture verified; T19's decimal allocation remains distinct from confirmed physical shortage. No wider ledger status is promoted.
