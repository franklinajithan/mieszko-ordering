BEGIN;

SELECT pg_advisory_xact_lock(hashtextextended('mieszko-promotion-storage', 0));

CREATE TABLE IF NOT EXISTS promotion_poster_batches (id text PRIMARY KEY, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS promotion_poster_records (id text PRIMARY KEY, barcode text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS promotion_image_library (barcode text PRIMARY KEY, filename text NOT NULL,image text NOT NULL,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS promotion_poster_catalog (barcode text PRIMARY KEY, payload jsonb NOT NULL);

ALTER TABLE promotion_poster_batches
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE promotion_poster_records
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE promotion_image_library
  ADD COLUMN IF NOT EXISTS filename text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- Capture existing saved batches once so legacy reprints can keep their prior workflow.
DO $$
BEGIN
  IF to_regclass('promotion_legacy_reprint_batches') IS NULL THEN
    CREATE TABLE promotion_legacy_reprint_batches (
      batch_id text PRIMARY KEY,
      saved_revision timestamptz NOT NULL
    );
    INSERT INTO promotion_legacy_reprint_batches (batch_id, saved_revision)
      SELECT id, updated_at FROM promotion_poster_batches;
  END IF;
END
$$;

COMMIT;
