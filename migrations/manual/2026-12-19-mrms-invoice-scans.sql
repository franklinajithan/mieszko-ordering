BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.delivery_scans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id integer NOT NULL REFERENCES public.stores(id),
  import_id bigint NOT NULL,
  source_row integer NOT NULL,
  uploaded_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 180),
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  original_file bytea NOT NULL CHECK (octet_length(original_file) BETWEEN 1 AND 4194304),
  status text NOT NULL DEFAULT 'unscanned' CHECK (status IN ('unscanned','scanning','review','failed')),
  extracted jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (import_id, source_row) REFERENCES mrms_delivery.observations(import_id, source_row),
  UNIQUE (store_id, file_sha256),
  CHECK ((status = 'review' AND jsonb_typeof(extracted) = 'object' AND extracted IS NOT NULL)
    OR (status <> 'review' AND extracted IS NULL))
);
CREATE INDEX IF NOT EXISTS mrms_invoice_delivery_scans_import_idx
  ON mrms_invoice.delivery_scans(import_id, source_row, id DESC);
COMMIT;
