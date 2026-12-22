# MRMS bookkeeping booking acceptance — 22 December 2026

Continues d1eb3c93; no production deployment or external booking performed.

| Requirement | Implementation / boundary |
| --- | --- |
| BK-01: validation & authorisation | Store-scoped approval, source delivery and approved split-line reconciliation, duplicate/over-allocation and stale evidence checks, original invoice / destination attestations, immutable versioned approval, financial totals checked against line net, signed evidenced header adjustment and stored gross when present. Exact receipt price and quantity basis required; unresolved differences block. |
| BK-02: preview | Invoice and delivery Booking views expose review/allocation version, line net, receipt links, quantity/price blocker counts, claim count, approved net/VAT/gross/adjustment and audit history. Pending claims block by default; MRMS_BOOKING_ALLOW_PENDING_CLAIMS=1 permits explicit approval only, not automatic claim closure. |
| BK-03: manual recording & recovery | Current versioned preflight required, manual observed outcome/reference, unique confirmed invoice/reference, uncertain outcome can be read back even after source changes; checked absence requires another preflight. No destination write, automatic posting or retry. |
| BK-04: payment | Existing payment / credit review remains independent; approving or confirming booking does not record payment or modify a Sheet. |
| BK-05: closure | Booking view derives closed from verified destination evidence, current approved financial preflight, matching gross and zero pending claims. Source change reopens review without clearing confirmation or allowing another booking. Post-booking review can reapprove unchanged gross; a changed gross needs separate adjustment handling outside this workflow. |

## Verification
- 17 focused tests covering booking and adjacent invoice functionality (PGlite with synthetic fixtures); new migration applied twice.
- Focused TypeScript check passed; shell syntax and offline release control-flow harness passed.
- Existing Playwright booking test updated to exercise explicit preflight, recover uncertain outcome and demand a fresh approval before retry; full end-to-end suite and full production build not run in this restricted checkout.
- Migration included in the release allowlist, pilot checkout and disposable full test-database initialization. Requires migration before enabling manual booking evidence.
- Approval records attest original invoice VAT/header amounts manually; no OCR-derived tax verification or approved external posting/read-back connector. Manual destination checks must be performed by an authorised staff member. The live pilot needs an approved release, real-store reconciliation and end-to-end acceptance before claiming full production readiness.
