DO $$
DECLARE
  workbook bigint;
BEGIN
  ASSERT (SELECT count(*) FROM mrms_identity.role_permissions WHERE module = 'delivery_quality') = 6;
  SELECT id INTO STRICT workbook FROM mrms_delivery.imports WHERE original_name = 'fixture.xlsx';
  UPDATE mrms_delivery.imports SET mapping = '{"columns":{"supplierProductCode":"Code"}}' WHERE id = workbook;
  UPDATE mrms_delivery.observations SET normalised_values = '{"unitCost":"-0.00"}' WHERE import_id = workbook;
  PERFORM mrms_delivery.detect_delivery_issues(workbook);
  ASSERT (SELECT count(*) FROM mrms_delivery.quality_issues WHERE import_id = workbook) = 1;
  ASSERT EXISTS (
    SELECT 1 FROM mrms_delivery.quality_issues WHERE import_id = workbook AND rule = 'missing_supplier_code' AND status = 'new'
  );
  UPDATE mrms_delivery.quality_issues SET status = 'investigating', revision = 1 WHERE import_id = workbook;
  PERFORM mrms_delivery.detect_delivery_issues(workbook);
  ASSERT (SELECT count(*) FROM mrms_delivery.quality_issues WHERE import_id = workbook) = 1;
  ASSERT (SELECT revision FROM mrms_delivery.quality_issues WHERE import_id = workbook) = 1;
END $$;
