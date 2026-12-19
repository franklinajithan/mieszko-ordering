# MRMS 2.0 bookkeeping coverage
Review against the MRMS 2.0 requirements record. This is development-only; promotion and ordering were not changed. "Present" means code exists, not an office deployment. Live financial and stock actions are not enabled.

| Requirement | Development coverage | Still required |
| --- | --- | --- |
| BK-01, WF-01: morning delivery/exception queue | Store-scoped delivery/import and invoice-register inbox; registered, missing and incomplete references remain distinct | End-to-end booking, credit and payment states and assigned next actions |
| BK-02, SUB-02: Payment Book | Scoped immutable exported Excel snapshot, explicit mapping, source provenance, exact register-reference matches, ambiguous suggestions only | Approved live Google Sheets mapping, confirmed grouping against live deliveries and cross-source conflict detection; internal draft revisions are implemented without altering the original import |
| BK-03, BK-04: manual invoice/scanning | Linked original PDF/JPEG/PNG draft; exact-file duplicates, authorized download; opt-in extraction and review; draft-to-scan exact identifiers | Real approved OCR validation, repeated invoice across different images/sources, review-to-register and multi-invoice grouping |
| BK-05–07, DQ: overview and comparisons | Invoice register and scoped evidence, quantity and cost comparisons, exact draft barcode/supplier code with conflict review, g/kg and each where verified, agreed-price checks | One delivery with unified overview/tabs and net/VAT/booked/credit totals; explicit pack conversion and catalogue suggestions with provenance; do not infer a claim from scan-only gaps |
| BK-08–10, SUB-04: evidence, claim, exports | Office-confirmed issue/photo intake; integer-count claim snapshot tied to a verified receipt count with manual supplier code/validated VAT and downloadable unsent supplier claim text; PDF/Excel invoice comparisons (full or exceptions; Excel quantity and price tabs) | Supplier-specific recipient and templates, attachments selected for mailing, date type, agreed supplier terms, verified sends, credit workflow and complete evidence audit |
| EV-01–03: confirmation | Office quantity/net-kg capture with versioned notes; no shop-link dependency | Store link behind boss approval; marked PDF round trip, typed/photo comparison, document-backed evidence on confirmations |
| EV-04–07: extras and weights | Whole-count extras and uncharged weight separated. Actual net weight retained. Up to and including 0.100 kg short gets unchanged invoice line value; above goes to review without calculating a claim | Offline net/VAT valuation review beyond tolerance rule (whole shortage vs excess), reconciliation to official booking, verify paid/free entries and effective kg price |
| SUB-01: Documents | Store-scoped delivery Documents combines uploads (supplier invoice, delivery note, credit note, other evidence), exact registered invoices and receiving evidence | Access-authorized Payment Book image import and live attachment source verification |
| SUB-03, SUB-05: Submit/audit | Internal review versions and count/issue/claim history; no live update | Exact office destination and Payment Book column mapping, destination-specific attempted/saved receipts and idempotent partial retry, unified timeline |
| PAY-01–04, WF-02–04: settlement/closeout | Imported Payment Book status is not proof. Separate store-scoped payment/credit review supports manually verified GBP source references, split payments, partial allocations and invoice balance; locks both sides and rejects duplicate, conflicting and excess allocations | Bank/credit/statement imports, cross-store payments, refunds, approved reversals/supplier balance closeout and audit exports |

## Development test boundaries
- The count basis and invoice line total are verified and entered by staff; a saved confirmation never changes stock, source data or booking.
- Count-based claim draft creation is blocked for weighed items, missing/tampered count basis, out-of-balance known issues, missing required evidence, or duplicate preparations. A changed count flags earlier drafts for review.
- Reports reflect selected source scans as entered, not proof of quantity or VAT verification. No evidence means no exception-only report. Comparison exports do not include binary evidence. Unsent claim text lists saved evidence by filename so the reviewer can attach it manually.
- Apply the new claim and settlement migrations after the existing receiving evidence migration, on an isolated test environment only. For a pinned checkout use `deploy/check-mrms-pilot-checkout.sh <checkout> <commit>` as a read-only preflight; this is not an Ubuntu deployment script. The office release, original Google Sheet, live AI and sending remain outside this cut.

The settlement screen is an internal reviewed allocation tool, not a bank integration. Source reviewers must use a stable bank source label and transaction ID (not personal account details), or the source supplier credit reference. No money is moved, no booking is posted, and no payment is inferred from Payment Book.

### Payment Book source profiles and grouped review

The export importer accepts up to four separately mapped invoice-number columns. Explicit text references remain on one unchanged source row; a combined amount is not allocated, duplicated, or treated as cash paid. Exact evidence is scoped by store and supplier, with same-day receipts shown for review; ambiguous, repeated or partial coverage remains visible. Old one-reference snapshots still render. Only single-store, one-tab exports are accepted, including rejection of hidden extra tabs.

Live Office layout verified read-only; no live importer or write-back is active:

| Tab | Observed layout | Must verify before enabling |
| --- | --- | --- |
| Hayes, tab 1014820998 | B delivery date, C supplier label, D/F invoice fields, G booking, H claim, J scan | Supplier label-to-ID mapping; distinguish the roles of D and F rather than interpreting both as distinct invoices |
| Visible Watford, tab 145456273 (exact name includes trailing space) | D/G invoice fields, H booking, I claim, K scan, V–AF image slots | A–C source meaning, roles of D/G, image type/access, supplier label-to-ID mapping |
| Hidden Watford, tab 744673519 | Separate source | Exclude; never select by trimmed or case-folded sheet name |

Use the authorized workbook and stable sheet IDs when adding a read-only source adapter. The header layout is evidence, not an approved import or write mapping. Current validation does not parse invoice lists from unstructured cells, open image links, write to the source, or assign payment. Preserve numeric display text from live sources where available; do not fabricate leading zeros.


### Development release qualification

- The sidebar groups the Bookkeeping inbox, Supplier invoices, and Payment Book imports and remains available while reviewing records. Existing promotion routes and automation are unchanged. Bookkeeping visibility requires both invoice and delivery access to a common store.
- An office reviewer can save and revise a Payment Book row's internal working draft, preserving the source snapshot and earlier draft revisions. Stale edits are rejected. It is not approval to write back, and the original Google Sheet is never edited by this flow.
- The Documents page keeps invoice originals and other supporting documents scoped to the receipt; only supplier invoices can use extraction when separately enabled. Exact register evidence links are not booking proof.
- Verify using `bash deploy/test-mrms-bookkeeping-workmode.sh` in a clean development checkout with Node 22 or newer. Default mode runs a production build and authenticated synthetic HTTP tests; `--browser` also runs browser cases when Playwright Chromium is available. Neither mode uses office credentials.
- See the [office release runbook](MRMS_BOOKKEEPING_OFFICE_RELEASE.md). Office activation still requires the actual dedicated unit, matching database connection, site TLS and an approved smoke verifier. Live Payment Book/MSP write-back, source-image fetching, bank import and the beyond-tolerance claim rule are not included in this qualification.

### Same-day bookkeeping and ordering development pass

- A reviewer can record a sent date and external message reference for a specific current claim draft. Recorded versions are excluded from unsent exports; MRMS never sends the email or verifies a mailbox on its own.
- Settlement accepts a prepared three-column GBP evidence CSV for local preview. No whole bank statement is uploaded. Choosing a line only fills the evidence fields; store-scoped approval, exact references and allocation caps still apply.
- Seasonal setup records the exact historical range, starts future coverage at the selected delivery date, requires departments, and turns on Book Stock in the existing draft generator. It does not leave out existing stock/source preflight checks.
- Whole-case estimates compare total net cost after rounding to the supplier's case size, using valid mapped quotes only, after the reviewer confirms an identical buying basis. They do not silently change existing supplier exports or optimize charges/minimums that have not been verified.
- Open-balance preview compares a confirmed order snapshot with explicitly selected receipt imports carrying the same invoice and supplier. Overlapping delivery references are blocked. Unknown quantities stay unknown, not zero. This does not automatically infer a backorder or combine receipts from different invoices.
- Office activation, live supplier quotes, live Payment Book/MSP updates, bank feeds, and unresolved claim-weight policy still need their separate verified sources and approvals. Promotion was not changed.


### CRM-style review grids and delivery workspace

- Delivery imports open a scoped workspace with Overview, Discrepancies, Documents, and Receiving & claims. Select a registered invoice with an exact supplier/store workbook reference. The discrepancy grid shows reported values; the operator must establish identical unit and price basis before interpreting differences. Missing lines are not automatically shortages.
- The shared grid covers delivery history/receipts/documents/discrepancies, the Bookkeeping inbox, Payment Book history and snapshot, supplier invoice listings/reconciliation, scan review, settlement evidence, saved orders, order-vs-invoice/open balance and purchase supplier/cost history. Order entry retains its specialist grid. The remaining admin/report tables and the promotion area are unchanged in this pass.
- Grids support search within loaded rows, filters, sort, column visibility and keyboard range selection. Clipboard copy and Excel export are offered only where the page has confirmed export permission. Excel exports are current visible rows/columns, not full server results; preserve text Item Codes and barcodes, and export safe quantitative cells as numbers.
- Grids do not edit fields. Payment Book row review opens its existing separate draft editor. Office activation and external systems are unchanged.
