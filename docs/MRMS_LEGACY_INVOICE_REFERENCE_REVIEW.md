# Legacy Payment Book reference review

A Payment Book export may contain only the numeric invoice token while delivery
and invoice-register records retain a longer document reference. This is a
review candidate, not an exact reference or a booking instruction.

- For a store export and an independently verified **numeric supplier ID** using
  the exact `number/LON/MM/YYYY` convention, set the optional top-level
  `verifiedLonReferenceSupplierIds` mapping to that ID as a string. The default
  is unset. Never map a trading group name or infer an identity from branding.
- The source row must contain one short numeric token, including any leading
  zeros. The current same-store, same-supplier, same-day delivery evidence and
  invoice register must each contain exactly one corresponding full reference,
  with the expected month/year. Multiple receipts, multiple candidate refs,
  reused tokens, or a full reference already appearing in the source suppress
  this hint. Unsupported shapes remain ordinary same-day review candidates.
- The hint links to the existing invoice and delivery for review. It does not
  modify the imported row, substitute a reference in a handoff, create a claim,
  book stock or mark settlement. The exact-match requirement for the internal
  handoff remains unchanged.
- This narrow rule has no production supplier account configuration. Validate
  the store's supplier identifier, billing account, reference format and actual
  worksheet headings before enabling. Separate billing identity, ordering
  channel, and shared group/brand; account-specific fees, minimums, quote and
  credit eligibility must not be inferred from a shared group.

Additional acceptance case for a future delivery-revision test (synthetic):
three invoices on one delivery, one confirmed price correction disappears in
the next export, one missing booking becomes a wrongly configured weighed
product (internal unit correction, not a supplier shortage), one confirmed
shortage persists. Preserve the original evidence and claim draft version;
the revised export must not create another claim automatically. A credit
requires explicitly reviewed allocation; a credit is not a payment.

No office data, credentials or real invoice examples are bundled here.
