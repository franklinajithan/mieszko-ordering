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
