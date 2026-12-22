BEGIN;
-- Attribution of already-recorded invoice credits, not a second settlement.
CREATE UNIQUE INDEX IF NOT EXISTS mrms_receiving_issue_invoice_unique ON mrms_invoice.receiving_issues(id,invoice_id);
CREATE TABLE IF NOT EXISTS mrms_invoice.claim_credit_allocations (
  evidence_id bigint NOT NULL,
  invoice_id bigint NOT NULL,
  issue_id bigint NOT NULL,
  claim_version integer NOT NULL,
  gross_amount numeric(20,2) NOT NULL CHECK(gross_amount>0),
  recorded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
  PRIMARY KEY(evidence_id,invoice_id,issue_id),
  FOREIGN KEY(evidence_id,invoice_id) REFERENCES mrms_invoice.settlement_allocations(evidence_id,invoice_id),
  FOREIGN KEY(issue_id,invoice_id) REFERENCES mrms_invoice.receiving_issues(id,invoice_id),
  FOREIGN KEY(issue_id,claim_version) REFERENCES mrms_invoice.claim_dispatch_evidence(issue_id,version)
);
CREATE INDEX IF NOT EXISTS mrms_claim_credit_issue_idx ON mrms_invoice.claim_credit_allocations(issue_id);
CREATE INDEX IF NOT EXISTS mrms_claim_credit_invoice_idx ON mrms_invoice.claim_credit_allocations(invoice_id);
COMMIT;
