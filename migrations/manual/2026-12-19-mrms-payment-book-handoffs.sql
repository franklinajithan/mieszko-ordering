BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.payment_book_handoffs (
  import_id bigint NOT NULL,
  source_row integer NOT NULL,
  version integer NOT NULL,
  delivery_import_id bigint NOT NULL REFERENCES mrms_delivery.imports(id),
  delivery_ref text NOT NULL,
  invoice_refs text[] NOT NULL CHECK(cardinality(invoice_refs) BETWEEN 1 AND 4),
  booking_gbp numeric(20,2),
  claim_gbp numeric(20,2),
  prepared_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(import_id,source_row,version),
  FOREIGN KEY(import_id,source_row,version)
    REFERENCES mrms_invoice.payment_book_row_reviews(import_id,source_row,version)
);
COMMIT;
