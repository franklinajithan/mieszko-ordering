BEGIN;
ALTER TABLE mrms_invoice.delivery_scans ADD COLUMN IF NOT EXISTS document_kind text NOT NULL DEFAULT 'invoice'
  CHECK (document_kind IN ('invoice', 'delivery_note', 'credit_note', 'other'))
  CHECK (document_kind = 'invoice' OR (status = 'unscanned' AND extracted IS NULL));
COMMIT;
