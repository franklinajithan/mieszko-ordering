# Claim-line credit attribution — 22 December 2026

Base: b2b27b85c18a83dbf05b71d35eb4050b2e2c5139. The existing invoice settlement totals, source-note caps, claim draft/dispatch records and approval guards are unchanged.

## Implemented
- Feature-gated finance settlement panel with sent claim balances, recorded credit notes, available amount, remaining claim amount, explicit attribution form and stored reviewer/note/version history. Search/filter/sort and scoped loaded-row workbook exports use the existing grid.
- Attribution uses only a previously verified credit-note allocation on the same invoice, store and supplier. It does not add a second invoice credit or initiate payment. Link is to a recorded sent claim revision; stale counts or superseded draft prevent new attribution, while previous evidence remains visible.
- The separate additive table has foreign keys to settlement allocation, invoice-scoped receiving issue and dispatched claim revision. Duplicate credit/claim pair prevented. Both invoice-level credit capacity and cumulative claim capacity checked while locking invoice and line. Partial credit remains outstanding; later credit notes can be assigned within the remaining amount. No automatic cancellation or payment/booking state or supplier communication.
- Migration included in pinned release allowlist, checkout preflight, fixture and release control-flow test. Default feature flag off: MRMS_CLAIM_CREDIT_ALLOCATIONS_ENABLED=1 only after reviewed migration and staging qualification. Confirm runtime-role SELECT/INSERT permissions on new table and original scoped evidence; no new office grants made.

## Verification
- 12/12 focused tests across claim credit, previous split reconciliation and catalogue review. Claim-credit fixture uses real PGlite SQL and applies new migration twice; it proves £5 attribution against £7.50 sent claim leaves £2.50, rejects duplicate/over-cap/bank/cross-invoice/unauthorised attribution, preserves history after revised count. Minimal fixture role function, not production auth.
- Strict standalone TypeScript no-emit for new financial model and claim-credit source/test passed with repository-compatible DB type stub. Changed route, page, auth and test TS transpilation zero diagnostics. Shell/JS syntax passed. Offline release procedure harness passed with synthetic checkout and mock commands; does not validate real PostgreSQL, grants, systemd, backup or office service.
- No full application checkout/build, browser or pilot run in this turn. No live records changed.
- Remaining: claim lifecycle deadlines and supplier responses, replacement/reversal/disputed settlement policy, full gross/VAT allocation and reports, full catalogue workflows, background extraction/imports and real office credentials/permissions. Not all 59 functional requirements or 19 acceptance scenarios pass. Keep all external writes off until individually approved.

