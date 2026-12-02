BEGIN;
CREATE TABLE IF NOT EXISTS promotion_extraction_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  retry_of bigint REFERENCES promotion_extraction_runs(id),
  worker_limit smallint NOT NULL DEFAULT 4,
  trigger_type text NOT NULL CHECK (trigger_type IN ('manual','scheduled')),
  state text NOT NULL DEFAULT 'running' CHECK (state IN ('running','complete','partial')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  heartbeat_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE promotion_extraction_runs DROP CONSTRAINT IF EXISTS promotion_extraction_runs_worker_limit_check;
ALTER TABLE promotion_extraction_runs ADD CONSTRAINT promotion_extraction_runs_worker_limit_check
  CHECK (worker_limit BETWEEN 1 AND 7);
CREATE UNIQUE INDEX IF NOT EXISTS promotion_extraction_one_running
  ON promotion_extraction_runs ((true)) WHERE state='running';
CREATE TABLE IF NOT EXISTS promotion_extraction_stores (
  run_id bigint NOT NULL REFERENCES promotion_extraction_runs(id),
  position smallint NOT NULL,
  shop text NOT NULL,
  state text NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','running','complete','partial')),
  planned integer NOT NULL DEFAULT 0,
  checked integer NOT NULL DEFAULT 0,
  observed integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0,
  unverified integer NOT NULL DEFAULT 0,
  deals integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  heartbeat_at timestamptz,
  PRIMARY KEY(run_id,shop)
);
CREATE TABLE IF NOT EXISTS promotion_extraction_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id bigint NOT NULL,
  shop text NOT NULL,
  item_code text NOT NULL,
  barcode text NOT NULL,
  product_name text NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','observed','unverified','failed')),
  attempts integer NOT NULL DEFAULT 0,
  checked_at timestamptz,
  error text,
  deal_count integer NOT NULL DEFAULT 0,
  FOREIGN KEY(run_id,shop) REFERENCES promotion_extraction_stores(run_id,shop),
  UNIQUE(run_id,shop,item_code,barcode)
);
CREATE INDEX IF NOT EXISTS promotion_extraction_pending ON promotion_extraction_checks(run_id,shop,id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS promotion_extraction_latest ON promotion_extraction_checks(shop,item_code,barcode,checked_at DESC) WHERE checked_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS promotion_extraction_last_check ON promotion_extraction_checks(run_id,shop,checked_at DESC,id DESC) WHERE checked_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS promotion_extraction_observations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  check_id bigint NOT NULL REFERENCES promotion_extraction_checks(id),
  observed_at timestamptz NOT NULL DEFAULT now(),
  deal_key text NOT NULL,
  name text NOT NULL,
  offer text NOT NULL,
  activation text NOT NULL,
  activation_kind text NOT NULL CHECK(activation_kind IN ('on','off','dated','unknown')),
  starts_at timestamptz,
  ends_at timestamptz,
  UNIQUE(check_id,deal_key)
);
CREATE INDEX IF NOT EXISTS promotion_extraction_observed_at ON promotion_extraction_observations(observed_at);
COMMIT;
