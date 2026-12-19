BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.receipt_confirmations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL,
  line_row integer NOT NULL,
  confirmed_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  basis text NOT NULL CHECK (basis IN ('each','case','kg')),
  actual_qty numeric(26,6) NOT NULL CHECK (actual_qty >= 0),
  original_line_net numeric(22,2) NOT NULL CHECK (original_line_net >= 0),
  outcome text NOT NULL CHECK (outcome IN ('agrees','uncharged_weight','free_quantity','within_tolerance','shortage_review')),
  same_invoice_value boolean NOT NULL,
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  FOREIGN KEY (invoice_id,line_row) REFERENCES mrms_invoice.lines(invoice_id,source_row)
);
CREATE INDEX IF NOT EXISTS mrms_receipt_confirmation_invoice_idx ON mrms_invoice.receipt_confirmations(invoice_id,id DESC);
CREATE TABLE IF NOT EXISTS mrms_invoice.claim_drafts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  issue_id bigint NOT NULL REFERENCES mrms_invoice.receiving_issues(id),
  version integer NOT NULL CHECK (version >= 1),
  confirmation_id bigint NOT NULL REFERENCES mrms_invoice.receipt_confirmations(id),
  prepared_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  supplier_product_code text NOT NULL CHECK (length(supplier_product_code) BETWEEN 1 AND 100),
  barcode text CHECK (barcode ~ '^[0-9]{8,14}$'),
  basis text NOT NULL CHECK (basis IN ('each','case')),
  vat_rate numeric(5,2) NOT NULL CHECK (vat_rate BETWEEN 0 AND 100),
  net_value numeric(42,2) NOT NULL CHECK (net_value >= 0),
  vat_value numeric(42,2) NOT NULL CHECK (vat_value >= 0),
  UNIQUE(issue_id,version)
);
COMMIT;
