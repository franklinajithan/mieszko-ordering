BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.payment_book_row_reviews (
  import_id bigint NOT NULL REFERENCES mrms_invoice.payment_book_imports(id),
  source_row integer NOT NULL CHECK (source_row BETWEEN 2 AND 600),
  version integer NOT NULL CHECK (version > 0),
  office_invoice_refs text[] NOT NULL CHECK (cardinality(office_invoice_refs) <= 4),
  draft_booking_gbp numeric(20,2) CHECK (draft_booking_gbp >= 0),
  draft_claim_gbp numeric(20,2) CHECK (draft_claim_gbp >= 0),
  note text NOT NULL CHECK (length(note) BETWEEN 1 AND 1000),
  reviewed_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(import_id,source_row,version)
);
COMMIT;
