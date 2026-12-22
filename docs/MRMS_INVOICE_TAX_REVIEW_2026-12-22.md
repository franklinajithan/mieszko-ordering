# MRMS bookkeeping — invoice financial review

Continues from 2b3f913. The stored invoice quantities and effective net costs form the immutable line basis. An authorised office reviewer verifies each VAT rate against the document, enters any separate header charge/discount by rate, explicitly chooses the original rounding method and records printed net, VAT and gross. Each save creates a new review revision with actor, source hash, per-rate breakdown, calculated total and residual. An incomplete or differing review remains visible and cannot satisfy the strict gate. No VAT rate is inferred.

Enable the UI using MRMS_INVOICES_ENABLED=1 and MRMS_INVOICE_TAX_REVIEW_ENABLED=1. Following migration and a real document pilot, MRMS_BOOKING_REQUIRE_TAX_REVIEW=1 can require the exact current agreeing revision for booking preflight and confirmation. When the optional UI is enabled, a matching review is attached to the preflight if available; a linked revision must stay current even if the strict flag is disabled. Enable both features before enabling the strict policy. Default existing booking policy is preserved. There is no automatic external booking or tax write. Source invoice unit costs must already incorporate line discounts; otherwise the reviewer must resolve the discrepancy rather than alter a total to make it agree.

## Validation
- 32/32 focused invoice and catalogue tests in 10 files, including isolated PGlite migration replay, mixed 0%, 5% and 20% VAT, four header adjustments, incorrect printed total, missing input, unauthorised/cross-store review, stale revision, re-preflight and booking confirmation.
- Strict focused TypeScript checks and TS/TSX syntax checks; release shell syntax and offline release harness.
- Full application build, browser acceptance, real document extraction, production migration, Payment Book confirmation and actual Nebula booking were not run. These remain release gates. This is not a statement of full requirement completion.
