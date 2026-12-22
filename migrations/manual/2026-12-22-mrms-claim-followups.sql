BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.claim_followup_events (
  issue_id bigint NOT NULL,
  claim_version integer NOT NULL,
  revision integer NOT NULL CHECK(revision>0),
  status text NOT NULL CHECK(status IN ('awaiting_response','follow_up_sent','acknowledged','credit_promised','disputed','rejected','replacement_promised','replacement_reported')),
  next_due date,
  note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
  recorded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(issue_id,claim_version,revision),
  FOREIGN KEY(issue_id,claim_version) REFERENCES mrms_invoice.claim_dispatch_evidence(issue_id,version)
);
CREATE INDEX IF NOT EXISTS mrms_claim_followup_due_idx ON mrms_invoice.claim_followup_events(next_due) WHERE next_due IS NOT NULL;
COMMIT;
