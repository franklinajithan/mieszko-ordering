DO $$
DECLARE
  fixture_user bigint;
  import_key bigint;
BEGIN
  ASSERT (SELECT count(*) FROM mrms_identity.role_permissions WHERE module = 'delivery') = 7;
  ASSERT (SELECT count(*) FROM mrms_identity.role_permissions WHERE module = 'purchase') = 3;
  ASSERT to_regclass('mrms_delivery.mrms_purchase_barcode_history_idx') IS NOT NULL;
  INSERT INTO mrms_identity.users (username, display_name, password_hash)
    VALUES ('delivery.fixture', 'Delivery fixture', repeat('x', 80))
    RETURNING id INTO fixture_user;
  INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
    VALUES (1, fixture_user, 'fixture.xlsx', repeat('1', 64), decode('504b', 'hex'), '{}', 1)
    RETURNING id INTO import_key;
  INSERT INTO mrms_delivery.observations (import_id, source_row, delivery_ref, business_date, supplier_ref,
    delivered_quantity, normalised_values, raw_values)
    VALUES (import_key, 2, '0001', '2026-11-30', '0002', 2.5000, '{"barcode":"0000002"}', '{}');
  BEGIN
    INSERT INTO mrms_delivery.imports (store_id, imported_by, original_name, sha256, original_file, mapping, row_count)
      VALUES (1, fixture_user, 'same-bytes.xlsx', repeat('1', 64), decode('504b', 'hex'), '{}', 1);
    RAISE EXCEPTION 'duplicate workbook was inserted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT delivery_ref FROM mrms_delivery.observations WHERE import_id = import_key) = '0001';
END $$;
