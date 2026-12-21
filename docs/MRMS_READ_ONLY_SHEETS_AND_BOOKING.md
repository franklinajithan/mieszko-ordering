# Read-only Payment Book adapter and manual booking evidence

Development configuration only. Neither feature is enabled by default. Do not deploy or connect a real sheet until office ownership, access, intended field meanings, retention and profile are approved. No external write method exists in these additions.

## Payment Book

Configure on the server, not in browser input or the repository:

- `MRMS_PAYMENT_BOOK_SHEETS_ENABLED=1` (default off)
- `MRMS_PAYMENT_BOOK_SHEETS_ACCESS_TOKEN`: short-lived Google OAuth access token issued with the Sheets read-only scope `https://www.googleapis.com/auth/spreadsheets.readonly`. Do not commit or log it. Token refresh/service-account exchange is not implemented.
- `MRMS_PAYMENT_BOOK_SHEETS_PROFILES`: JSON array of bounded, approved store profiles. Example only (fake ID):

```json
[
  {
    "storeCode": "0665",
    "spreadsheetId": "REPLACE_WITH_APPROVED_ID",
    "sheetId": 123,
    "endColumn": "F",
    "endRow": 501,
    "mapping": {
      "worksheet": "Payment Book",
      "headerRow": 1,
      "columns": {
        "storeCode": "Store code",
        "supplierId": "Supplier ID",
        "date": "Date",
        "invoiceNumber": "Invoice number",
        "gross": "Gross",
        "paymentStatus": "Payment status"
      }
    }
  }
]
```

Each profile requires a stable numeric sheet ID and an exact visible worksheet title. Set the actual last approved row/column, not an assumed end. Maximum 500 rows after the header; starts at A1. Use formatted text with ISO dates and plain decimal amounts, retaining leading zeroes; unsuitable formats reject the snapshot. Never map booking/claim amount as gross. A reported paid value is not payment evidence. Profiles without an explicit mapped store column are not supported yet, including live layouts that have only a per-tab store identity.

The manual import button appears only for an assigned store with import permission and a configured profile; the route independently checks scope. The adapter requests sheet metadata and formatted cell values over GET at the fixed Google Sheets host, rejects redirects and oversized responses, and generates a stable single-tab XLSX snapshot for the existing exact-file duplicate and import history logic. This is a bounded data snapshot, not a full fidelity export of formatting/formulas or documents. Formula results are read-only source values. Unchanged snapshots are skipped.

Google API reference: https://developers.google.com/workspace/sheets/api/guides/values

Pending: refresh credentials, scheduled job runner/lease and durable failed-attempt history, live verification, explicit locale conversion, source-row identity across snapshots, attachments and stable supplier mappings. The feature does not schedule itself and never writes a Sheet.

## Manual booking evidence

Apply the additive booking-evidence migration only as part of an approved isolated release. Set `MRMS_MANUAL_BOOKING_EVIDENCE_ENABLED=1` only after inspecting the office's authorisation and manual policy. It is enabled for disposable tests.

The individual invoice page shows a checklist and requires the current reconciled review, verified gross, document/tax/destination/claims attestations, a reason and (for confirmed outcome) external reference. Existing settled gross, where available, must match. The recorded actor and London timestamp, review version and sequential evidence version are retained. A locked invoice, expected versions and unique confirmed reference per store protect against duplicate/racing confirmation. Uncertain results require inspection of the destination; an uncertain event cannot be repeated until a checked absence is recorded, or the existing booking is verified. A confirmed record cannot be superseded or resubmitted via this UI. Corrections/reversal require a separate approved future workflow. External reference is entered by a human, not independently verified by MRMS. No payment, catalogue or external booking/Sheet request is sent.

Pending: automatic booking is deliberately blocked; verify real destination mapping, permissions, idempotency key, external read-back and approval. Manual evidence is not proof of externally verified integration. The new table must be included in the private backup/restore and grants assessment.
