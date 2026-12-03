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

The database keeps original bytes, SHA-256, the selected mapping, and the literal and normalised mapped values. An exact repeat for the same store is idempotent. The whole workbook is rejected when a mapped row is invalid. Revised workbooks with different bytes are separate observations. Reliable reconciliation across revised files needs a verified source line identifier or a reviewed matching rule.

The office's Nebula export format, automation workflow and historical availability still require verification. The staging import does not assume any Nebula column names.
