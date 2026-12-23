BEGIN;
CREATE TABLE IF NOT EXISTS mrms_delivery.nebula_lifecycle (
  job_id text NOT NULL CHECK(job_id ~ '^[a-f0-9]{32}$'),
  manifest_index integer NOT NULL CHECK(manifest_index BETWEEN 0 AND 100000),
  import_id bigint NOT NULL REFERENCES mrms_delivery.imports(id),
  lifecycle text NOT NULL CHECK(lifecycle IN ('Open','Suspended','Closed','Cancelled','Deleted','Unknown')),
  observed_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(job_id, manifest_index)
);
CREATE INDEX IF NOT EXISTS mrms_nebula_lifecycle_latest_idx
  ON mrms_delivery.nebula_lifecycle(import_id, observed_at DESC, recorded_at DESC);
REVOKE ALL ON mrms_delivery.nebula_lifecycle FROM PUBLIC;
COMMIT;
