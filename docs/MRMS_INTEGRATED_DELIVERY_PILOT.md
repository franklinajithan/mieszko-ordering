# MRMS 2.0 integrated delivery pilot

This isolated branch brings together the supplier-history report and manual delivery invoice drafts. It adds a three-way comparison screen, not a production booking flow. Test with synthetic inputs. Existing release and office deployment gates still apply.

## Screen and rules

1. Open **Supplier invoices**, select an invoice with a matching delivery workbook, and choose **Compare confirmed order prices**.
2. Confirm the source reference, expected date and comparable quantity/net GBP basis. Enter one line per exact ItemCode as tab-separated code, ordered units and confirmed net price per unit. Save the source as a versioned snapshot. Revisions do not overwrite older evidence.
3. The grid shows ordered units and agreed price, billed units and invoice price, and the selected workbook's reported units and cost. Price variance per billed unit and the full billed-line price effect are separate from receipt discrepancies. A differing billed price is an exception for review, not a claim amount. Unmatched items do not get assumed prices. No calculation is shown when a different receipt import is selected without a newly reviewed order snapshot.
4. Nothing is booked or sent. The pilot requires explicit same-basis attestation, an exact invoice/supplier match in an authorized workbook and both delivery-view and invoice permissions. It does not auto-import placed orders, allocate partial deliveries, confirm physical counts or implement Payment Book write-back. For the next slice, replace pasted order lines with a verified immutable supplier confirmation and add explicit allocation before any claim or live write.

## Staging configuration and release

On an isolated database, apply the existing MRMS identity, store authorization, delivery and invoice migrations in the existing order, then the invoice scan and order invoice evidence migrations. To expose the order check, set `MRMS_INVOICES_ENABLED=1` and `MRMS_ORDER_EVIDENCE_ENABLED=1` in a staging service only. Keep `MRMS_INVOICE_SCAN_ALLOW_EXTERNAL` off until approved data-handling review and a real provider test.

Local release gate: build the app and run the HTTP integration tests for the latest-barcode report, PDF attachment, and order-evidence comparison. Use the existing office Inspect and Status tooling to obtain the approved live inventory independently. An office cutover script must be based on Ajithan's supplied script and verified Ubuntu service, database, backups, Nginx routing and worker ownership. This branch is not a one-command office installer. Do not point tests or fixtures at production.

For the eventual release checkout, run `bash deploy/check-mrms-pilot-checkout.sh <checkout> <approved-release-sha>` as a read-only commit and runtime check. A pass only validates the checkout; it does not verify the office service or permissions.

## Confirmed order XLSX intake

Apply the additive `2026-12-19-mrms-order-workbooks.sql` after the order-evidence migration before enabling this feature. From **Compare confirmed order prices**, upload one authorized, supplier-confirmed workbook with a worksheet named `Confirmed Order` and the following columns in order:

`Store code | Supplier ID | Order reference | Expected delivery | ItemCode | Ordered units | Agreed net unit cost`

Use the exact MRMS store code and supplier ID from the invoice, and text identifiers to preserve zeros. Preview is read-only. After explicit review of the same net GBP unit basis, Save re-parses the same file, validates its fingerprint and stores the original with a new snapshot. An exact duplicate for that invoice/receipt is rejected and older snapshots are preserved. Users with the applicable store export permission can download the original. The manual text option remains. This pilot does not assume arbitrary supplier workbooks or the current Order Sheet export already follow this template.

## Bookkeeping inbox

With delivery imports, invoice register and `MRMS_BOOKKEEPING_QUEUE_ENABLED=1` in the isolated environment, open **Supplier invoices → Bookkeeping inbox**. The queue groups the selected UK business day by authorized store, supplier and delivery reference and uses the latest imported version of each group. It classifies observed references as missing, not registered, partly registered or registered, and exposes the source delivery plus exact-identity invoice links. Non-clean deliveries come first; date, store and status filters keep the morning review focused. The optional invoice draft link appears only when the separate draft feature is enabled.

An import that did not arrive is not a verified business day with zero deliveries. An invoice absent from this register is not necessarily absent from Payment Book, and an exact register hit is not physical confirmation, booking or payment. The queue does not connect Payment Book, claim goods, book invoices, pay or change the source. It uses existing schemas and needs no queue-specific migration. Do not enable it at the office before approved deployment.

## Payment Book Excel copy

Apply `2026-12-19-mrms-payment-book-imports.sql` after the base invoice migrations. With the bookkeeping queue enabled, set `MRMS_PAYMENT_BOOK_IMPORT_ENABLED=1` only in the approved staging environment. Open **Bookkeeping inbox → Payment Book import**, choose an authorized store and map the worksheet/header and required store, supplier, date and invoice reference columns. Gross and reported payment status are optional. Upload an XLSX export of one store with at most 500 rows and text identifiers.

The imported copy retains original bytes, source row and chosen mapping. The preview displays exact store/supplier/invoice register matches and same-day delivery evidence. Multiple exact receipts, duplicate references and weaker same-date/supplier matches remain for review; nothing is allocated or posted. A source status of Paid is displayed only as unverified text. The uploader neither writes to nor signs into Google Sheets. Live export access, image ingestion, working-copy edits, mapping approval and explicit write-back remain separate.

## Receiving issues and photo evidence

Apply `2026-12-19-mrms-receiving-issues.sql` after the base invoice migration and enable `MRMS_RECEIVING_ISSUES_ENABLED=1` in staging. Open **Supplier invoices → Receiving issues and evidence**. Select an exact invoice line, choose Missing, Damaged or Short-dated, and confirm the affected quantity in the invoice's units. Add the physical-count or other evidence note; a printed date and batch are optional for short dates. Paste copied PNG/JPEG photos or use the file picker (up to three, no more than 2 MB each). The original is linked to the issue and its invoice line and can be downloaded only with that store's invoice-export permission.

Each entry is evidence pending office review, not a supplier claim. An exact repeat is rejected, and overlapping total affected quantity cannot exceed the billed quantity. There is no automatic evidence analysis, approval, catalogue change, booking or email sending. Corrections, supplier terms, claim-value approval and email drafting are still separate workflows.

## Deterministic invoice draft to receipt comparison

Open the review of an extracted invoice draft attached to a delivery. The comparison reads only the selected import, delivery reference, day and supplier within the existing invoice and delivery store permissions. Preserve supplier code and barcode as text; classify conflicts, ambiguities, a missing identifier and reused receipt rows separately. The engine does not use names for identity or infer a shortage from unpaired rows.

The reviewer can explicitly confirm the original documents use comparable quantity and net price bases and request numeric checks. The pilot supports exact each, g and kg bases and deterministic conversion between g and kg. Case sizes and other units remain unverified. The confirmation is a read-only preview, not an accounting approval. Supplier/reference conflicts and extracted fields must still be reviewed. No AI service was called for the synthetic comparison tests and no records are booked, changed or sent by the comparison.
