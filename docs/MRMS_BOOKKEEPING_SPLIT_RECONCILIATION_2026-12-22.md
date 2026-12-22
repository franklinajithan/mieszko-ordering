# Bookkeeping continuation — 22 December 2026, split reconciliation

Base: a5493ac903371fb8318d79393b1ec2da559d43ce. Existing 13 delivery workspace tabs and approved allocation workflow preserved.

## Changes
- The invoice allocation workspace now reads reported receipt unit cost from the current scoped receipt candidates, and recalculates the approved split allocation financial preview from immutable approved line edges (not drafts).
- Displays billed, allocated and remaining quantity; invoice line and allocated/unallocated net values; reported allocated scan net, price effect and signed invoice-less-allocated-scan difference when the operator explicitly attests the price/quantity basis.
- A split 12 + 8 against 20 units closes the remaining allocation, not a claim or physical count. Missing source snapshots, incomplete prices, conflicts with other approved allocations and unverified basis suppress comparable receipt values. Candidate limit suppresses comparison. Positive and negative line counts/amounts remain visible rather than cancelling. Search/filter/sort and scoped grid XLSX available.
- Original invoices, approvals and history are preserved. No schema change, claim creation, credit allocation, catalogue write, payment, booking or external action. Manual booking remains blocked for approved allocations until persisted split review, financial/physical evidence and booking acceptance are complete.

## Verification
- Focused Vitest: 9/9 across this slice's five tests and prior catalogue tab's four SQL tests. New synthetic examples cover the 20-unit split, 7 GBP gap with separate quantity and cost effects, offsetting +/-5, decimal weight, missing or stale source, unknown prices, capacity conflict, basis verification and duplicate link.
- Strict standalone TypeScript no-emit for new model and tests passed; all 4 changed source/test files transpile with no diagnostics. Not a full repository TypeScript or Next build. No authenticated browser or office acceptance tests were run.
- No complete project checkout in this environment; Git remote TLS issue in preceding slice. GitHub connector used for pinned source. Real database schema and scope require staging verification.

## Remaining gates (not complete)
- All 59 functional requirements and 19 acceptance cases must be verified, not inferred from tab count or isolated tests.
- Persisted integrated order/invoice/scan/count/payment scenario including VAT, header charges and credits. Claims need claim-line settlement, supplier response and follow-ups.
- Catalogue lookup and approval lifecycle (new items, aliases, HO download, shop rescan), invoice correction history, multi-photo capture and complete PDF reporting.
- Confirm live Sheet/MSP sources, test read-only schedules and recovery, external action permissions, full regression, real Hayes/Watford pilot and release/restore. Keep external actions disabled until authorised and verified.
