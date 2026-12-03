BEGIN;

CREATE SCHEMA IF NOT EXISTS mrms_invoice;
REVOKE ALL ON SCHEMA mrms_invoice FROM PUBLIC;

INSERT INTO mrms_identity.permissions (module, action)
VALUES ('invoice', 'view'), ('invoice', 'create'), ('invoice', 'export')
ON CONFLICT DO NOTHING;

INSERT INTO mrms_identity.role_permissions (role_code, module, action)
VALUES ('finance', 'invoice', 'view'), ('finance', 'invoice', 'create'), ('finance', 'invoice', 'export'),
       ('office_manager', 'invoice', 'view'), ('office_manager', 'invoice', 'create'),
       ('office_manager', 'invoice', 'export'), ('store_manager', 'invoice', 'view')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS mrms_invoice.invoices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id integer NOT NULL REFERENCES public.stores(id),
  imported_by bigint NOT NULL REFERENCES mrms_identity.users(id),
  supplier_ref text NOT NULL CHECK (length(supplier_ref) BETWEEN 1 AND 100),
  invoice_ref text NOT NULL CHECK (length(invoice_ref) BETWEEN 1 AND 100),
  invoice_date date NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 180),
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[a-f0-9]{64}$'),
  original_file bytea NOT NULL CHECK (octet_length(original_file) BETWEEN 1 AND 4194304),
  UNIQUE (store_id, supplier_ref, invoice_ref),
  UNIQUE (store_id, file_sha256)
);

CREATE INDEX IF NOT EXISTS mrms_invoice_store_history_idx ON mrms_invoice.invoices (store_id, id DESC);
CREATE INDEX IF NOT EXISTS mrms_invoice_importer_idx ON mrms_invoice.invoices(imported_by);

CREATE TABLE IF NOT EXISTS mrms_invoice.lines (
  invoice_id bigint NOT NULL REFERENCES mrms_invoice.invoices(id),
  source_row integer NOT NULL CHECK (source_row BETWEEN 2 AND 501),
  item_code text NOT NULL CHECK (length(item_code) BETWEEN 1 AND 100),
  invoiced_units numeric(26,6) NOT NULL CHECK (invoiced_units > 0),
  net_unit_cost numeric(26,6) NOT NULL CHECK (net_unit_cost >= 0),
  PRIMARY KEY (invoice_id, source_row),
  UNIQUE (invoice_id, item_code)
);

CREATE INDEX IF NOT EXISTS mrms_delivery_invoice_evidence_idx
  ON mrms_delivery.observations (supplier_ref, (normalised_values->>'invoiceNumber'), import_id)
  WHERE (normalised_values->>'invoiceNumber') IS NOT NULL;

COMMIT;
