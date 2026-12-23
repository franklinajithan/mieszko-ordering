BEGIN;

CREATE SCHEMA IF NOT EXISTS mrms_delivery;
REVOKE ALL ON SCHEMA mrms_delivery FROM PUBLIC;

INSERT INTO mrms_identity.permissions (module, action)
VALUES ('delivery', 'view'), ('delivery', 'create'), ('delivery', 'export')
ON CONFLICT DO NOTHING;

INSERT INTO mrms_identity.role_permissions (role_code, module, action)
VALUES ('delivery_operator', 'delivery', 'view'),
       ('delivery_operator', 'delivery', 'create'),
       ('store_manager', 'delivery', 'view'),
       ('store_manager', 'delivery', 'export'),
       ('office_manager', 'delivery', 'view'),
       ('office_manager', 'delivery', 'create'),
       ('office_manager', 'delivery', 'export')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS mrms_delivery.imports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id integer NOT NULL REFERENCES public.stores(id),
  imported_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  original_name text NOT NULL CHECK (length(original_name) BETWEEN 1 AND 180),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  original_file bytea NOT NULL CHECK (octet_length(original_file) BETWEEN 1 AND 4194304),
  mapping jsonb NOT NULL CHECK (jsonb_typeof(mapping) = 'object'),
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 10000),
  UNIQUE (store_id, sha256)
);

CREATE INDEX IF NOT EXISTS mrms_delivery_import_history_idx ON mrms_delivery.imports (store_id, id DESC);
CREATE INDEX IF NOT EXISTS mrms_delivery_import_user_idx ON mrms_delivery.imports (imported_by);

CREATE TABLE IF NOT EXISTS mrms_delivery.observations (
  import_id bigint NOT NULL REFERENCES mrms_delivery.imports(id),
  source_row integer NOT NULL CHECK (source_row > 0),
  delivery_ref text NOT NULL CHECK (length(delivery_ref) BETWEEN 1 AND 512),
  business_date date NOT NULL,
  supplier_ref text NOT NULL CHECK (length(supplier_ref) BETWEEN 1 AND 512),
  delivered_quantity numeric NOT NULL,
  normalised_values jsonb NOT NULL CHECK (jsonb_typeof(normalised_values) = 'object'),
  raw_values jsonb NOT NULL CHECK (jsonb_typeof(raw_values) = 'object'),
  PRIMARY KEY (import_id, source_row)
);

CREATE INDEX IF NOT EXISTS mrms_delivery_observed_ref_idx
  ON mrms_delivery.observations (delivery_ref, business_date, import_id);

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
