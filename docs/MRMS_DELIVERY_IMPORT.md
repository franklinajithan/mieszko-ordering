# MRMS mapped delivery workbook import

This feature records observations from one store in a manually uploaded XLSX workbook. Enable it for staging with `MRMS_DELIVERY_IMPORT_ENABLED=1` after configuring the browser account flow and applying the identity, store authorization and delivery import migrations in that order. The account page links to `/deliveries`.

Use the store's configured name or code in the mapped store column. Every row must match the selected store. Excel date cells and `YYYY-MM-DD` text dates are accepted. Keep identifiers as text or use a zero-padded numeric format of at most 15 digits. Use plain decimals without currency symbols. Uploads are limited to 4 MiB, 10,000 worksheet rows and 256 columns. The importer checks ZIP and XML sizes and accepts XML-only XLSX packages. Split larger workbooks and remove embedded images or other binary parts before import.

The following mapping illustrates the configuration shape. Its headings are synthetic. Adjust each value to the corresponding heading in the actual workbook.

```json
{
  "worksheet": "Example",
  "headerRow": 1,
  "columns": {
    "deliveryId": "Example delivery reference",
    "deliveryDate": "Example business date",
    "store": "Example shop",
    "supplierId": "Example supplier reference",
    "deliveredQuantity": "Example quantity",
    "barcode": "Example barcode",
    "supplierProductCode": "Example vendor product code"
  }
}
```

The delivery migration grants view and create to Delivery Operator, view and original download to Store Manager, and all three to Office Manager. These roles need an active store assignment. Super Admin uses the existing all-store authorization policy. Explicit store permission overrides continue to apply. Original downloads require the export permission for that store and return an attachment.

The database keeps original bytes, SHA-256, the selected mapping, and the literal and normalised mapped values. An exact repeat for the same store is idempotent. The whole workbook is rejected when a mapped row is invalid. A batch can contain up to four workbooks sharing the mapping and store, with an 8 MiB combined limit. Each workbook commits independently, and the result reports imports, duplicates and failures. Revised workbooks with different bytes are separate observations. Reliable reconciliation across revised files needs a verified source line identifier or a reviewed matching rule.

The office's Nebula export format, automation workflow and historical availability still require verification. The staging import does not assume any Nebula column names.

## Product purchase history

Apply the purchase history migration after the delivery import migration. Finance, Office Manager and Store Manager can view prices for their assigned stores. Search by exact ItemCode, barcode or supplier product code. Map these optional columns in the delivery workbook to make the corresponding searches available. The view retains the source case size, case cost, unit cost and retail price, including explicit zeroes. A blank value appears as a dash.

The report uses historical observations. Where source VAT treatment, discounts or delivery charges are unknown, it displays the reported values and makes no conversion to a comparable landed cost. Current supplier quotations and cheapest-supplier recommendations remain outside this report.

## ItemCode supplier and delivery cost report

Open the report from Product purchase history. It reads positive deliveries with a recorded ItemCode and barcode from the selected, permitted stores. The latest delivery date determines the barcode for each ItemCode; when dates tie, the most recently imported source row wins. The report shows only supplier IDs and supplier product codes actually recorded for that barcode and ItemCode. It keeps different supplier codes separate and shows the unit/case costs, store and reference from the latest matching supplier delivery.

Map the optional `unitOfMeasure` field to the source cost-basis column (for example, Each or KG) where available. Blank values are not inferred or replaced by older costs. The report does not modify stock, supplier mappings, invoices or delivery records.

### Ordering follow-up (not implemented by the report)

An order can use the report's barcode or a selected supplier's product code, but the recorded delivery cost is not a current quote. Use the existing Order Sheet quote comparison for ordering recommendations: compare only valid quotes for the requested delivery date and the same confirmed product and unit basis. Link an observed supplier ID/code to an orderable supplier mapping only after the match is verified. If a quote or match is missing, show that explicitly; never present the historical cost as today's price or place the order from the report.

## Delivery data quality review

Apply `2026-12-03-mrms-delivery-quality.sql` after the delivery and purchase history migrations and before enabling delivery imports. The migration inspects previously archived workbooks. The import transaction runs the same detector for each new workbook and stores its flags atomically with the workbook.

The queue flags missing supplier product codes only when that column was mapped. It also flags negative reported case, unit or retail prices, and within-workbook conflicts where the same supplier and code have different ItemCodes or positive case sizes. Case sizes expressed as `6` and `6.0` compare equally. The conflict evidence gives examples from the workbook. Treat these flags as candidates for investigation, including possible returns or legitimate changes.

Finance, Store Manager and Office Manager can view the queue in their assigned stores. Store Manager can begin an investigation and record notes. Office Manager can also confirm, dismiss, resolve or reopen an issue. Super Admin retains all-store access. Starting or reopening an investigation assigns it to the acting reviewer. Each change requires a note and saves an append-only event with the reviewer, time and status. A stale form cannot overwrite a newer decision.

The Account page links to the delivery review queue when the session has permission. Decisions record internal review outcomes. Any change to Nebula or an ERP record remains a separate authorized process.

A supplier product code search also shows the 20 most recently observed combinations of store, supplier ID, ItemCode, barcode and case size, with first and last delivery dates. A code used by two suppliers appears under each supplier independently. These combinations describe delivery evidence and do not change supplier master data.
