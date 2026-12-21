BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.booking_evidence (
  invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
  version integer NOT NULL CHECK(version>0),
  store_id integer NOT NULL REFERENCES public.stores(id),
  review_version integer NOT NULL,
  outcome text NOT NULL CHECK(outcome IN ('unknown','confirmed','not_found')),
  external_ref text CHECK(external_ref IS NULL OR length(external_ref) BETWEEN 1 AND 150),
  gross_amount numeric(20,2) NOT NULL CHECK(gross_amount>=0),
  note text NOT NULL CHECK(length(note) BETWEEN 1 AND 1000),
  actor bigint NOT NULL REFERENCES mrms_identity.users(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(invoice_id,version),
  FOREIGN KEY(invoice_id,review_version) REFERENCES mrms_invoice.reviews(invoice_id,review_version),
  CHECK(outcome<>'confirmed' OR external_ref IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS mrms_booking_confirmed_invoice ON mrms_invoice.booking_evidence(invoice_id) WHERE outcome='confirmed';
CREATE UNIQUE INDEX IF NOT EXISTS mrms_booking_confirmed_reference ON mrms_invoice.booking_evidence(store_id,lower(external_ref)) WHERE outcome='confirmed';
COMMIT;
