BEGIN;

CREATE TABLE IF NOT EXISTS promotion_image_assets (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
