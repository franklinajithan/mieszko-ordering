# Bookkeeping continuation — 22 December 2026

Base: a768f02b0eeb11843fcc16a67d5a0c0620ed8888. Original saved 59-item bookkeeping spec, 19 pilot tests and previous phase reports reviewed. Existing branch retained.

## New application slice
- Delivery workspace now exposes all 13 named sections. New Products lists imported rows missing ItemCode, preserving barcode, reported quantity, cost, supplier code and pack. This is a candidate queue, not evidence of a genuinely new product.
- Supplier Corrections shows existing stored missing/conflicting supplier-code and case-size issues, with current review statuses and links to the existing authorised review/history workflow. No supplier mapping is written.
- Description Corrections shows missing imported names or distinct observed descriptions for an exact item and supplier in the selected workbook; up to five distinct examples. These are not approved replacement names.
- All three use the existing searchable/sortable/filterable workbook grid, scoped current-page XLSX export, paginated source evidence and explicit empty/access states. Supplier quality access is separately checked. No external or catalogue write, no new database migration.
- The 3 sections are initial evidence views, not complete workflows: authoritative catalogue lookup and HO creation/download/rescan, approved supplier mapping, proposed and approved description edits, full PDF/export parity, and global work queues remain.

## Verification
- Four focused SQL tests passed using PGlite, mocked database plumbing and synthetic fixtures: missing-code candidate evidence and pagination, persisted supplier quality issues and pagination, exact same-supplier description variants, store and separate quality access checks. The fixture implements a minimal permission function, not the production role matrix.
- TypeScript transpilation of three changed source/test files reported zero diagnostics. This is a syntax/emit check, not a full TypeScript project check or Next.js build.
- Downloaded matching Next.js 16.5.0 package and consulted its page/server-component guides. Full Git checkout unavailable in this turn (Git HTTPS certificate failure); existing branch read and updated through GitHub connector. No full regression/build or browser/staging test executed in this turn.
- Prior Phase 3 354/354 unit results and 177/183 legacy rerun are historical; full regression gate remains non-green. Prior guided allocation editor and revised-receipt followups remain intact.

## Release priorities
1. Integrate approved split allocations with four-source review and VAT/charges; hold unresolved booking.
2. Finish catalogue lookup/correction/rescan approval, claim-line credit allocation and full reports.
3. Restore a complete project checkout and run full build, regression and authenticated browser tests; fix five reproduced baseline UI assertions.
4. Verify approved real Hayes and Watford sample mappings and permissions in staging. Production stays disabled until approved; no live office records, Sheets, supplier email, payment or booking changed.

This is incremental development, not completion of all 59 requirements or 19 pilot cases.
