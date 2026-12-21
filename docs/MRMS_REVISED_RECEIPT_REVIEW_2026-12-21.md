# Revised receipt review and opposing financial differences – pilot slice

Base: `ab8fe0e6b014bd112ede6c35cb0f6a4ee4d659eb` on the existing
bookkeeping continuation branch. All records in the new acceptance fixtures are
synthetic. No office data or external actions.

## What is implemented

- Discrepancies shows full selected-invoice counts independent of grid
  pagination: actual reported exception lines (a line with both quantity and
  price issues counts once), positive and negative amounts and line counts,
  non-comparable line count, and net of comparable lines. Line-level signed
  amounts appear only after the same-unit/net-GBP basis is attested in the
  comparison. Amounts are invoice net less reported scan net, not claim or
  settlement amounts. Missing/extra or incomplete-price lines are not assigned
  a fabricated value; unkeyed receipt rows remain separately visible.
- The full or filtered XLSX/PDF report carries the full invoice summary when
  basis is explicitly indicated, and the reported line difference. The report
  is a review preview, not persisted financial approval.
- If an exact item was absent in a prior imported snapshot of an otherwise
  exactly referenced single delivery group and now appears at billed quantity
  in the latest group snapshot, Shop Evidence derives one stable follow-up per
  invoice line. It links the earliest qualifying gap snapshot to the latest
  import and shows the last explicitly recorded count (if one exists since
  the gap). No assertion is made about the meaning of supplier notation.
  Another equivalent snapshot does not duplicate the follow-up.
- The same follow-up appears in the discrepancy view and XLSX/PDF report.
  Recording a count removes the *unconfirmed count* alert, but the historical
  follow-up remains visible, including a lower count requiring separate
  review. No automatic claim, cancellation, supplier communication, credit,
  payment, booking or invoice-review approval. Scope is exact store, invoice,
  supplier, delivery-group identity and date; no alias or split inference.
- No database schema or migration change. Uses existing receipt confirmations
  with receiving evidence flag and store-scoped invoice/delivery permissions.

## Verification

- Production webpack build / TypeScript passed.
- Entire unit suite: 354/354, 59 files (two workers).
- Five focused authenticated HTTP workflows passed: two new regressions plus
  Payment Book, receiving/claim evidence, and exact internal handoff. New
  regressions also reran successfully separately with PDF response check.
- Two snapshot fixture: missing scan clears; exactly one physical-receipt
  question remains in the revised view and XLSX. A third equivalent snapshot
  retains one question; cross-store access denied; no issue automatically
  created. Explicit counts of zero and later full receipt record separately.
- T18 scoped fixture: two matched lines with opposing +£5 and -£5 net
  differences, two exception lines and net 0 in the report; values not shown
  before explicit basis indication.

## Limits

This is a partial development slice, not closure of the 59 bookkeeping
requirements or all 19 pilot cases. T18 proves a single selected invoice and
the direction of signed amounts, not the unified cross-supplier management
dashboard. The derived receipt questions are read-only in the delivery and
report views; do not claim persistent task ownership, deadline, closure,
generalised split/multi-group/revised-invoice handling or a global Invoice
Desk queue. The existing booking and settlement guards are unchanged.
Prior Phase 3 legacy regression failures have not been resolved or rerun
here. No publication, staging or production deployment is implied.
