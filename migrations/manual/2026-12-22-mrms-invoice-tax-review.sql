BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.tax_reviews (
 invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
 version integer NOT NULL CHECK(version>0),
 review_version integer NOT NULL CHECK(review_version>=0),
 source_sha text NOT NULL CHECK(source_sha ~ '^[a-f0-9]{64}$'),
 input jsonb NOT NULL CHECK(jsonb_typeof(input)='object'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 state text NOT NULL CHECK(state IN ('agrees','differs','review')),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
 actor bigint NOT NULL REFERENCES mrms_identity.users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(invoice_id,version)
);
ALTER TABLE mrms_invoice.booking_preflights ADD COLUMN IF NOT EXISTS tax_review_version integer;
DO $body$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='mrms_booking_preflight_tax_fk' AND conrelid='mrms_invoice.booking_preflights'::regclass) THEN
  ALTER TABLE mrms_invoice.booking_preflights ADD CONSTRAINT mrms_booking_preflight_tax_fk
   FOREIGN KEY(invoice_id,tax_review_version) REFERENCES mrms_invoice.tax_reviews(invoice_id,version);
 END IF;
END $body$;
COMMIT;
