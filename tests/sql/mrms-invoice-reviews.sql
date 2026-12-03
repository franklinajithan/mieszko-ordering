DO $$
DECLARE
  fixture mrms_invoice.invoices%ROWTYPE;
BEGIN
  ASSERT (SELECT count(*) FROM mrms_identity.role_permissions WHERE module = 'invoice' AND action = 'approve') = 2;
  SELECT * INTO STRICT fixture FROM mrms_invoice.invoices WHERE invoice_ref = 'INV-001';
  ASSERT fixture.review_version = 0;
  BEGIN
    INSERT INTO mrms_invoice.reviews (invoice_id, review_version, reviewer_id, outcome, notes)
      VALUES (fixture.id, 1, fixture.imported_by, 'reconciled', 'Missing evidence');
    RAISE EXCEPTION 'reconciliation without evidence was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO mrms_invoice.reviews (invoice_id, review_version, reviewer_id, outcome, notes)
    VALUES (fixture.id, 1, fixture.imported_by, 'needs_review', 'More evidence is required');
  ASSERT (SELECT count(*) FROM mrms_invoice.reviews WHERE invoice_id = fixture.id) = 1;
END $$;
