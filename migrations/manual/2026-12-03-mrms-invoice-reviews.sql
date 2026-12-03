BEGIN;

INSERT INTO mrms_identity.permissions (module, action)
VALUES ('invoice', 'approve') ON CONFLICT DO NOTHING;

INSERT INTO mrms_identity.role_permissions (role_code, module, action)
VALUES ('finance', 'invoice', 'approve'), ('office_manager', 'invoice', 'approve')
ON CONFLICT DO NOTHING;

ALTER TABLE mrms_invoice.invoices ADD COLUMN IF NOT EXISTS review_version integer NOT NULL DEFAULT 0
  CHECK (review_version >= 0);

CREATE TABLE IF NOT EXISTS mrms_invoice.reviews (
  invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
  review_version integer NOT NULL CHECK (review_version > 0),
  delivery_import_id bigint REFERENCES mrms_delivery.imports(id),
  reviewer_id bigint NOT NULL REFERENCES mrms_identity.users(id),
  outcome text NOT NULL CHECK (outcome IN ('needs_review', 'reconciled')),
  verified_basis boolean NOT NULL DEFAULT false,
  notes text NOT NULL CHECK (char_length(notes) BETWEEN 1 AND 2000),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (invoice_id, review_version),
  CHECK (outcome <> 'reconciled' OR (delivery_import_id IS NOT NULL AND verified_basis))
);

CREATE INDEX IF NOT EXISTS mrms_invoice_review_evidence_idx ON mrms_invoice.reviews(delivery_import_id);
CREATE INDEX IF NOT EXISTS mrms_invoice_review_reviewer_idx ON mrms_invoice.reviews(reviewer_id);

COMMIT;
