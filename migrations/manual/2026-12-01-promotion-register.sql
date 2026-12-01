BEGIN;

CREATE TABLE IF NOT EXISTS promotion_register (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Europe/London')::date),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  item_code text NOT NULL CHECK (item_code = upper(item_code)),
  barcode text NOT NULL,
  product_id integer NOT NULL,
  batch_id text NOT NULL,
  payload jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  UNIQUE (created_date, item_code)
);

CREATE TABLE IF NOT EXISTS promotion_register_revisions (
  register_id bigint NOT NULL REFERENCES promotion_register(id),
  revision integer NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  batch_id text NOT NULL,
  barcode text NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY (register_id, revision)
);

CREATE TABLE IF NOT EXISTS promotion_batch_finalisations (
  batch_id text PRIMARY KEY,
  fingerprint text NOT NULL,
  finalised_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS promotion_register_item_date_idx ON promotion_register(item_code, created_date DESC);
CREATE INDEX IF NOT EXISTS promotion_register_barcode_idx ON promotion_register(barcode);
CREATE INDEX IF NOT EXISTS promotion_register_brand_idx ON promotion_register(lower(payload->>'brand'));
CREATE INDEX IF NOT EXISTS promotion_register_batch_idx ON promotion_register(batch_id);
CREATE INDEX IF NOT EXISTS promotion_register_start_idx ON promotion_register((payload->>'start'));
CREATE INDEX IF NOT EXISTS promotion_register_end_idx ON promotion_register((payload->>'end'));

CREATE OR REPLACE FUNCTION archive_promotion_register_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO promotion_register_revisions(register_id, revision, batch_id, barcode, payload)
  VALUES (OLD.id, OLD.revision, OLD.batch_id, OLD.barcode, OLD.payload);
  NEW.revision := OLD.revision + 1;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS promotion_register_update ON promotion_register;
CREATE TRIGGER promotion_register_update BEFORE UPDATE ON promotion_register
FOR EACH ROW EXECUTE FUNCTION archive_promotion_register_revision();

COMMIT;
