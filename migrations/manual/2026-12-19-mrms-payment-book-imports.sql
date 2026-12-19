BEGIN;
CREATE TABLE IF NOT EXISTS mrms_invoice.payment_book_imports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id integer NOT NULL REFERENCES public.stores(id),
  imported_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 180),
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[a-f0-9]{64}$'),
  original_file bytea NOT NULL CHECK (octet_length(original_file) BETWEEN 1 AND 4194304),
  mapping jsonb NOT NULL CHECK (jsonb_typeof(mapping) = 'object'),
  rows jsonb NOT NULL CHECK (jsonb_typeof(rows) = 'array' AND jsonb_array_length(rows) BETWEEN 1 AND 500),
  UNIQUE(store_id, file_sha256)
);
CREATE INDEX IF NOT EXISTS mrms_payment_book_store_import_idx ON mrms_invoice.payment_book_imports(store_id, id DESC);
COMMIT;
