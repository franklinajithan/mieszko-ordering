BEGIN;

INSERT INTO mrms_identity.permissions (module, action)
VALUES ('delivery_quality', 'view'), ('delivery_quality', 'edit'), ('delivery_quality', 'approve')
ON CONFLICT DO NOTHING;

INSERT INTO mrms_identity.role_permissions (role_code, module, action)
VALUES ('finance', 'delivery_quality', 'view'),
       ('store_manager', 'delivery_quality', 'view'),
       ('store_manager', 'delivery_quality', 'edit'),
       ('office_manager', 'delivery_quality', 'view'),
       ('office_manager', 'delivery_quality', 'edit'),
       ('office_manager', 'delivery_quality', 'approve')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS mrms_delivery.quality_issues (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id bigint NOT NULL,
  source_row integer NOT NULL,
  rule text NOT NULL CHECK (rule IN ('missing_supplier_code', 'negative_price', 'supplier_code_conflict', 'case_size_variation')),
  severity text NOT NULL CHECK (severity IN ('medium', 'high')),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence) = 'object'),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'investigating', 'confirmed', 'false_positive', 'resolved', 'dismissed')),
  assignee_id bigint REFERENCES mrms_identity.users(id),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  detected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (import_id, source_row) REFERENCES mrms_delivery.observations(import_id, source_row),
  UNIQUE (import_id, source_row, rule)
);

CREATE INDEX IF NOT EXISTS mrms_delivery_quality_status_idx ON mrms_delivery.quality_issues (status, id DESC);
CREATE INDEX IF NOT EXISTS mrms_delivery_quality_assignee_idx ON mrms_delivery.quality_issues (assignee_id);

CREATE TABLE IF NOT EXISTS mrms_delivery.quality_reviews (
  issue_id bigint NOT NULL REFERENCES mrms_delivery.quality_issues(id),
  revision integer NOT NULL CHECK (revision > 0),
  reviewer_id bigint NOT NULL REFERENCES mrms_identity.users(id),
  previous_status text NOT NULL,
  new_status text NOT NULL,
  notes text NOT NULL CHECK (char_length(notes) BETWEEN 1 AND 2000),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (issue_id, revision)
);

CREATE INDEX IF NOT EXISTS mrms_delivery_quality_reviewer_idx ON mrms_delivery.quality_reviews (reviewer_id);

CREATE OR REPLACE FUNCTION mrms_delivery.detect_delivery_issues(workbook_id bigint)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog
AS $body$
  WITH lines AS MATERIALIZED (
    SELECT o.source_row, o.supplier_ref, o.normalised_values AS vals,
      NULLIF(o.normalised_values->>'supplierProductCode', '') AS supplier_code,
      NULLIF(o.normalised_values->>'itemCode', '') AS item_code,
      CASE WHEN o.normalised_values->>'caseSize' ~ '^[0-9]+([.][0-9]+)?$'
        THEN (o.normalised_values->>'caseSize')::numeric END AS case_size,
      (i.mapping->'columns') ? 'supplierProductCode' AS code_mapped
    FROM mrms_delivery.observations o
    JOIN mrms_delivery.imports i ON i.id = o.import_id
    WHERE o.import_id = workbook_id
  ), codes AS (
    SELECT supplier_ref, supplier_code, min(item_code) AS first_code, max(item_code) AS last_code
    FROM lines WHERE supplier_code IS NOT NULL AND item_code IS NOT NULL
    GROUP BY supplier_ref, supplier_code HAVING min(item_code) <> max(item_code)
  ), cases AS (
    SELECT supplier_ref, supplier_code, item_code, min(case_size) AS min_size, max(case_size) AS max_size
    FROM lines WHERE supplier_code IS NOT NULL AND case_size > 0
    GROUP BY supplier_ref, supplier_code, item_code HAVING min(case_size) <> max(case_size)
  )
  INSERT INTO mrms_delivery.quality_issues (import_id, source_row, rule, severity, evidence)
  SELECT workbook_id, l.source_row, flag.rule, flag.severity, flag.evidence
  FROM lines l
  LEFT JOIN codes c ON c.supplier_ref = l.supplier_ref AND c.supplier_code = l.supplier_code
  LEFT JOIN cases z ON z.supplier_ref = l.supplier_ref AND z.supplier_code = l.supplier_code
    AND z.item_code IS NOT DISTINCT FROM l.item_code
  CROSS JOIN LATERAL (
    SELECT jsonb_object_agg(price.field, price.reported) AS negatives
    FROM (VALUES ('caseCost', l.vals->>'caseCost'), ('unitCost', l.vals->>'unitCost'),
      ('retailPrice', l.vals->>'retailPrice')) AS price(field, reported)
    WHERE CASE WHEN price.reported ~ '^-[0-9]+([.][0-9]+)?$' THEN price.reported::numeric < 0 ELSE false END
  ) p
  CROSS JOIN LATERAL (VALUES
    ('missing_supplier_code', 'medium', jsonb_build_object('expected', 'Supplier product code'),
      l.code_mapped AND l.supplier_code IS NULL),
    ('negative_price', 'high', jsonb_build_object('reported', p.negatives), p.negatives IS NOT NULL),
    ('supplier_code_conflict', 'high', jsonb_build_object('supplierCode', l.supplier_code,
      'itemCode', l.item_code, 'observedItemCodes', jsonb_build_array(c.first_code, c.last_code)),
      c.supplier_code IS NOT NULL AND l.item_code IS NOT NULL),
    ('case_size_variation', 'medium', jsonb_build_object('supplierCode', l.supplier_code,
      'caseSize', l.case_size::text, 'smallest', z.min_size::text, 'largest', z.max_size::text),
      z.supplier_code IS NOT NULL AND l.case_size > 0)
  ) flag(rule, severity, evidence, detected)
  WHERE flag.detected
  ON CONFLICT (import_id, source_row, rule) DO NOTHING;
$body$;

REVOKE ALL ON FUNCTION mrms_delivery.detect_delivery_issues(bigint) FROM PUBLIC;

-- Review the archived workbooks once. Replaying the migration keeps existing decisions.
SELECT mrms_delivery.detect_delivery_issues(id) FROM mrms_delivery.imports;

COMMIT;
