BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.allocation_revisions (
 invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
 version integer NOT NULL CHECK(version>0),
 status text NOT NULL CHECK(status IN ('draft','approved')),
 review_version integer NOT NULL CHECK(review_version>=0),
 actor bigint NOT NULL REFERENCES mrms_identity.users(id),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(invoice_id,version)
);
CREATE TABLE IF NOT EXISTS mrms_invoice.allocation_lines (
 invoice_id bigint NOT NULL,
 version integer NOT NULL,
 invoice_row integer NOT NULL,
 import_id bigint NOT NULL,
 receipt_row integer NOT NULL,
 quantity numeric(26,6) NOT NULL CHECK(quantity>0),
 PRIMARY KEY(invoice_id,version,invoice_row,import_id,receipt_row),
 FOREIGN KEY(invoice_id,version) REFERENCES mrms_invoice.allocation_revisions(invoice_id,version),
 FOREIGN KEY(invoice_id,invoice_row) REFERENCES mrms_invoice.lines(invoice_id,source_row),
 FOREIGN KEY(import_id,receipt_row) REFERENCES mrms_delivery.observations(import_id,source_row)
);
CREATE INDEX IF NOT EXISTS mrms_allocation_receipt_idx ON mrms_invoice.allocation_lines(import_id,receipt_row);
CREATE INDEX IF NOT EXISTS mrms_allocation_approved_idx ON mrms_invoice.allocation_revisions(invoice_id,version DESC) WHERE status='approved';
COMMIT;
