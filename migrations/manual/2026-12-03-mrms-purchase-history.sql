BEGIN;

INSERT INTO mrms_identity.permissions (module, action)
VALUES ('purchase', 'view') ON CONFLICT DO NOTHING;

INSERT INTO mrms_identity.role_permissions (role_code, module, action)
VALUES ('finance', 'purchase', 'view'),
       ('office_manager', 'purchase', 'view'),
       ('store_manager', 'purchase', 'view')
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS mrms_purchase_item_history_idx
  ON mrms_delivery.observations ((normalised_values->>'itemCode'), business_date DESC, import_id DESC, source_row DESC)
  WHERE (normalised_values->>'itemCode') IS NOT NULL;
CREATE INDEX IF NOT EXISTS mrms_purchase_barcode_history_idx
  ON mrms_delivery.observations ((normalised_values->>'barcode'), business_date DESC, import_id DESC, source_row DESC)
  WHERE (normalised_values->>'barcode') IS NOT NULL;
CREATE INDEX IF NOT EXISTS mrms_purchase_supplier_code_history_idx
  ON mrms_delivery.observations ((normalised_values->>'supplierProductCode'), business_date DESC, import_id DESC, source_row DESC)
  WHERE (normalised_values->>'supplierProductCode') IS NOT NULL;

COMMIT;
