BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.order_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
  delivery_import_id bigint NOT NULL REFERENCES mrms_delivery.imports(id),
  recorded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  order_ref text NOT NULL CHECK (length(order_ref) BETWEEN 1 AND 100),
  expected_date date NOT NULL,
  source_ref text NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 200),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS mrms_order_evidence_invoice_idx ON mrms_invoice.order_evidence(invoice_id, id DESC);
COMMIT;
