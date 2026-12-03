DO $$
DECLARE
  creator bigint;
  invoice bigint;
BEGIN
  ASSERT (SELECT count(*) FROM mrms_identity.role_permissions WHERE module = 'invoice' AND action IN ('view', 'create', 'export')) = 7;
  INSERT INTO mrms_identity.users (username, display_name, password_hash)
    VALUES ('invoice.fixture', 'Invoice fixture', repeat('x', 80)) RETURNING id INTO creator;
  INSERT INTO mrms_invoice.invoices (store_id, imported_by, supplier_ref, invoice_ref, invoice_date, file_name, file_sha256, original_file)
    VALUES (1, creator, '004', 'INV-001', '2026-12-01', 'invoice.xlsx', repeat('1', 64), decode('504b', 'hex')) RETURNING id INTO invoice;
  INSERT INTO mrms_invoice.lines (invoice_id, source_row, item_code, invoiced_units, net_unit_cost)
    VALUES (invoice, 2, '00012', 2.5, 1.25);
  BEGIN
    INSERT INTO mrms_invoice.invoices (store_id, imported_by, supplier_ref, invoice_ref, invoice_date, file_name, file_sha256, original_file)
      VALUES (1, creator, '004', 'INV-001', '2026-12-01', 'reissued.xlsx', repeat('2', 64), decode('504b', 'hex'));
    RAISE EXCEPTION 'duplicate invoice was inserted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ASSERT (SELECT item_code FROM mrms_invoice.lines WHERE invoice_id = invoice) = '00012';
END $$;
