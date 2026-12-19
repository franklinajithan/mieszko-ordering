BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.receiving_issues (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL,
  line_row integer NOT NULL,
  reported_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text NOT NULL CHECK (reason IN ('missing','damaged','short_dated')),
  affected_qty numeric(26,6) NOT NULL CHECK (affected_qty > 0),
  notes text NOT NULL CHECK(length(notes) BETWEEN 1 AND 1000),
  printed_date date,
  lot text CHECK (length(lot) <= 100),
  request_sha text NOT NULL CHECK (request_sha ~ '^[a-f0-9]{64}$'),
  FOREIGN KEY (invoice_id,line_row) REFERENCES mrms_invoice.lines(invoice_id,source_row),
  UNIQUE (invoice_id,line_row,request_sha)
);
CREATE TABLE IF NOT EXISTS mrms_invoice.receiving_issue_photos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  issue_id bigint NOT NULL REFERENCES mrms_invoice.receiving_issues(id),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 180),
  original_file bytea NOT NULL CHECK(octet_length(original_file) BETWEEN 1 AND 2097152)
);
CREATE INDEX IF NOT EXISTS mrms_receiving_issue_photos_issue_idx ON mrms_invoice.receiving_issue_photos(issue_id);
COMMIT;
