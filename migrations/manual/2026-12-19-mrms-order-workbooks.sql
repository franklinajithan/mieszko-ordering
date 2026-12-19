BEGIN;
ALTER TABLE mrms_invoice.order_evidence
  ADD COLUMN IF NOT EXISTS source_file_name text,
  ADD COLUMN IF NOT EXISTS source_file_sha256 text,
  ADD COLUMN IF NOT EXISTS source_file bytea;
CREATE UNIQUE INDEX IF NOT EXISTS mrms_order_evidence_file_per_receipt_idx
  ON mrms_invoice.order_evidence (invoice_id, delivery_import_id, source_file_sha256)
  WHERE source_file_sha256 IS NOT NULL;
COMMIT;
