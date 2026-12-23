BEGIN;
-- Existing versions keep their original issue quantity. New reviewed-scan
-- revisions record an immutable per-version quantity; zero closes an unsent
-- candidate without deleting or rewriting its previous evidence.
ALTER TABLE mrms_invoice.claim_drafts
  ADD COLUMN IF NOT EXISTS adjusted_quantity numeric(26,6) CHECK(adjusted_quantity >= 0);
COMMIT;
