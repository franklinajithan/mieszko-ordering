BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.settlement_evidence (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id integer NOT NULL REFERENCES public.stores(id),
  supplier_ref text NOT NULL CHECK (length(supplier_ref) BETWEEN 1 AND 100),
  evidence_type text NOT NULL CHECK (evidence_type IN ('bank_payment','credit_note')),
  source_ref text NOT NULL CHECK (length(source_ref) BETWEEN 1 AND 150),
  gross_amount numeric(20,2) NOT NULL CHECK(gross_amount > 0),
  recorded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (store_id,supplier_ref,evidence_type,source_ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS mrms_settlement_unique_bank_reference ON mrms_invoice.settlement_evidence(lower(source_ref)) WHERE evidence_type='bank_payment';
CREATE UNIQUE INDEX IF NOT EXISTS mrms_settlement_unique_credit_reference ON mrms_invoice.settlement_evidence(lower(supplier_ref),lower(source_ref)) WHERE evidence_type='credit_note';
CREATE TABLE IF NOT EXISTS mrms_invoice.settlement_invoice_totals (
  invoice_id bigint PRIMARY KEY REFERENCES mrms_invoice.invoices(id),
  gross_amount numeric(20,2) NOT NULL CHECK(gross_amount > 0),
  verified_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS mrms_invoice.settlement_allocations (
  evidence_id bigint NOT NULL REFERENCES mrms_invoice.settlement_evidence(id),
  invoice_id bigint NOT NULL REFERENCES mrms_invoice.settlement_invoice_totals(invoice_id),
  gross_amount numeric(20,2) NOT NULL CHECK(gross_amount > 0),
  allocated_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  allocated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (evidence_id,invoice_id)
);
CREATE INDEX IF NOT EXISTS mrms_settlement_invoice_idx ON mrms_invoice.settlement_allocations(invoice_id);
COMMIT;
