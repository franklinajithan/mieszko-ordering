BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.claim_dispatch_evidence (
  issue_id bigint NOT NULL,
  version integer NOT NULL,
  recorded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  sent_date date NOT NULL,
  source_reference text NOT NULL CHECK(length(source_reference) BETWEEN 1 AND 160),
  PRIMARY KEY(issue_id,version),
  FOREIGN KEY(issue_id,version) REFERENCES mrms_invoice.claim_drafts(issue_id,version)
);
COMMIT;
