# Supplier invoice register

Enable the staging register with `MRMS_INVOICES_ENABLED=1` after configuring browser sign-in and applying the identity, store authorization, delivery import and invoice migrations. Finance and Office Manager can import and download invoice workbooks in their assigned stores. Store Manager can view the register and comparison for assigned stores. Super Admin retains access across stores.

## Import workbook

Use one XLSX file up to 4 MiB with an **Invoice** worksheet and the following columns in this order.

| Store | Supplier ID | Invoice number | Invoice date | ItemCode | Quantity | Net unit cost |
| --- | --- | --- | --- | --- | --- | --- |
| Configured store name or code | ERP supplier reference as text | Supplier invoice reference as text | Excel date or YYYY-MM-DD | ERP product code as text | Positive unit quantity | Nonnegative cost per unit excluding VAT |

Repeat the same store, supplier ID, invoice number and date on each line. The format supports up to 500 rows and one line per exact ItemCode. Quantity and cost support up to six decimal places. Keep codes as text to preserve leading zeros. The register retains the original workbook and rejects repeat file bytes or the same supplier and invoice identifier in the same store. Reissued invoices require explicit review before a future correction workflow can replace or link them.

## Compare with deliveries

Choose one of the most recent archived workbooks containing an exact store, supplier ID and invoice number match. The comparison groups matching rows by ItemCode and presents quantity differences, invoice-only and delivery-only items, missing ItemCodes, and differences in reported unit costs. Rows for other invoices or suppliers in the same workbook are excluded. Revised uploads are considered separately.

The delivery costs come from the selected workbook. Review VAT treatment, quantity units and delivery evidence before approving a comparison. The register does not automatically reconcile invoices from uploaded data.

## Record a review

Apply the invoice reviews migration after the register migration. Finance and Office Manager can record review decisions for their stores. Every decision records the reviewer, London timestamp, notes and selected workbook, when provided. A stale form cannot overwrite a subsequent review.

Reconciliation is an explicit, authorized action. The reviewer must attest that the evidence uses the same quantity units and that costs exclude VAT. The server checks every line in the selected workbook subset and rejects missing or unexpected ItemCodes, incomplete prices, and any quantity or unit-cost discrepancy. When evidence is incomplete, record a Needs review decision and the required follow-up.

## Attach a paper invoice to a delivery

In staging, apply `2026-12-19-mrms-invoice-scans.sql` after the invoice migration. With delivery imports, invoices and `MRMS_INVOICE_SCAN_ENABLED=1` enabled, open **Invoice drafts** from the relevant delivery row. The invoice is scoped by store, supplier, delivery reference and business date so another row of that delivery shows the same drafts. Existing store-specific delivery and invoice permissions apply. Upload one PDF, JPEG or PNG, up to 4 MiB; a byte-identical copy in the same store is rejected.

The default is **save without scanning**. Once company approval for external invoice processing and key configuration are in place, `MRMS_INVOICE_SCAN_ALLOW_EXTERNAL=1` plus a server-side `OPENAI_API_KEY` enables extraction on upload. The optional `MRMS_INVOICE_SCAN_MODEL` chooses the configured supported model. The request sets `store: false`; confirm the account's data handling and retention separately before enabling. Use synthetic invoices for staging. The extracted content is a review draft, not a validated invoice. A matching registered invoice number is a warning only; Payment Book integration and automatic matching/booking are not part of this change.
