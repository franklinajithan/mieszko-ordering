BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.booking_preflights (
 invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
 version integer NOT NULL CHECK(version>0),
 review_version integer NOT NULL,
 allocation_version integer,
 source_sha text NOT NULL CHECK(source_sha ~ '^[a-f0-9]{64}$'),
 invoice_line_net numeric(20,2) NOT NULL,
 net_amount numeric(20,2) NOT NULL CHECK(net_amount>=0),
 vat_amount numeric(20,2) NOT NULL CHECK(vat_amount>=0),
 gross_amount numeric(20,2) NOT NULL CHECK(gross_amount=net_amount+vat_amount),
 header_adjustment numeric(20,2) NOT NULL CHECK(net_amount=invoice_line_net+header_adjustment),
 pending_claims integer NOT NULL CHECK(pending_claims>=0),
 claim_policy text NOT NULL CHECK(claim_policy IN ('none','approved_pending')),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
 actor bigint NOT NULL REFERENCES mrms_identity.users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(invoice_id,version),
 FOREIGN KEY(invoice_id,review_version) REFERENCES mrms_invoice.reviews(invoice_id,review_version),
 FOREIGN KEY(invoice_id,allocation_version) REFERENCES mrms_invoice.allocation_revisions(invoice_id,version),
 CHECK(pending_claims=0 OR claim_policy='approved_pending')
);
ALTER TABLE mrms_invoice.booking_evidence ADD COLUMN IF NOT EXISTS preflight_version integer;
DO $body$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='mrms_booking_evidence_preflight_fk' AND conrelid='mrms_invoice.booking_evidence'::regclass) THEN
  ALTER TABLE mrms_invoice.booking_evidence ADD CONSTRAINT mrms_booking_evidence_preflight_fk
   FOREIGN KEY(invoice_id,preflight_version) REFERENCES mrms_invoice.booking_preflights(invoice_id,version);
 END IF;
END $body$;
COMMIT;
