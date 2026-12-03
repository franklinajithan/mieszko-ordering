BEGIN;

ALTER TABLE mrms_identity.users
  ADD COLUMN IF NOT EXISTS all_stores boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS login_unlocked_at timestamptz;

ALTER TABLE mrms_identity.audit_log
  ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'success',
  ADD COLUMN IF NOT EXISTS client_digest text,
  ADD COLUMN IF NOT EXISTS resource text;

CREATE INDEX IF NOT EXISTS mrms_audit_event_idx ON mrms_identity.audit_log (event, id DESC);
CREATE INDEX IF NOT EXISTS mrms_sessions_live_idx ON mrms_identity.sessions (user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS mrms_identity.password_reset_requests (
  user_id bigint PRIMARY KEY REFERENCES mrms_identity.users (id),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  resolved_at timestamptz,
  client_digest text NOT NULL CHECK (client_digest ~ '^[a-f0-9]{64}$')
);
CREATE INDEX IF NOT EXISTS mrms_reset_open_idx ON mrms_identity.password_reset_requests (requested_at) WHERE resolved_at IS NULL;

UPDATE mrms_identity.roles
SET name = CASE code
  WHEN 'office_manager' THEN 'Head Office Manager'
  WHEN 'finance' THEN 'Accounts and Finance'
  WHEN 'delivery_operator' THEN 'Delivery Staff'
  WHEN 'read_only_viewer' THEN 'Read Only'
END
WHERE (code, name) IN (
  ('office_manager', 'Office Manager'), ('finance', 'Finance'),
  ('delivery_operator', 'Delivery Operator'), ('read_only_viewer', 'Read-only Viewer')
) AND NOT EXISTS (
  SELECT 1 FROM mrms_identity.roles renamed
  WHERE renamed.name = CASE roles.code
    WHEN 'office_manager' THEN 'Head Office Manager'
    WHEN 'finance' THEN 'Accounts and Finance'
    WHEN 'delivery_operator' THEN 'Delivery Staff'
    WHEN 'read_only_viewer' THEN 'Read Only'
  END
);

WITH new_roles AS (
  INSERT INTO mrms_identity.roles (code, name) VALUES
    ('assistant_store_manager', 'Assistant Store Manager'), ('auditor', 'Auditor')
  ON CONFLICT DO NOTHING
  RETURNING code
)
INSERT INTO mrms_identity.role_permissions (role_code, module, action)
SELECT new_roles.code, permission.module, permission.action
FROM new_roles CROSS JOIN mrms_identity.permissions permission
WHERE permission.action = 'view'
  AND permission.module IN ('delivery', 'delivery_quality', 'purchase', 'invoice')
ON CONFLICT DO NOTHING;

ALTER TABLE mrms_identity.permissions DROP CONSTRAINT IF EXISTS permissions_action_check;
ALTER TABLE mrms_identity.permissions ADD CONSTRAINT permissions_action_check CHECK (
  action IN ('view', 'create', 'edit', 'delete', 'approve', 'export', 'manage', 'execute_automation',
    'import', 'manage_users', 'manage_permissions', 'manage_schedules', 'retry_failed_jobs')
);

INSERT INTO mrms_identity.permissions (module, action) VALUES
  ('active_promotions', 'export'),
  ('active_promotions', 'view'),
  ('adm_ordering', 'view'),
  ('administration', 'execute_automation'),
  ('administration', 'export'),
  ('administration', 'manage_permissions'),
  ('administration', 'manage_schedules'),
  ('administration', 'manage_users'),
  ('administration', 'retry_failed_jobs'),
  ('administration', 'view'),
  ('book_stock', 'import'),
  ('book_stock', 'view'),
  ('brands', 'create'),
  ('brands', 'export'),
  ('brands', 'view'),
  ('catalogue', 'create'),
  ('catalogue', 'edit'),
  ('catalogue', 'export'),
  ('catalogue', 'import'),
  ('catalogue', 'view'),
  ('daily_sales', 'import'),
  ('daily_sales', 'view'),
  ('daily_wastage', 'view'),
  ('dashboard', 'view'),
  ('data_quality', 'approve'),
  ('data_quality', 'create'),
  ('data_quality', 'export'),
  ('data_quality', 'view'),
  ('delivery', 'view'),
  ('departments', 'create'),
  ('departments', 'delete'),
  ('departments', 'edit'),
  ('departments', 'view'),
  ('downloads', 'view'),
  ('extraction_history', 'export'),
  ('extraction_history', 'view'),
  ('invoice', 'view'),
  ('item_sales_enquiry', 'export'),
  ('item_sales_enquiry', 'view'),
  ('office_operations', 'view'),
  ('ordering', 'create'),
  ('ordering', 'edit'),
  ('ordering', 'export'),
  ('ordering', 'import'),
  ('ordering', 'view'),
  ('product_images', 'create'),
  ('product_images', 'export'),
  ('product_images', 'view'),
  ('promo_sales', 'import'),
  ('promo_sales', 'view'),
  ('promotion_calendar', 'view'),
  ('promotion_posters', 'create'),
  ('promotion_posters', 'view'),
  ('promotion_register', 'approve'),
  ('promotion_register', 'export'),
  ('promotion_register', 'view'),
  ('promotion_verification', 'export'),
  ('promotion_verification', 'view'),
  ('promotions', 'view'),
  ('report_downloader', 'view'),
  ('rtc_sales', 'import'),
  ('rtc_sales', 'view'),
  ('sales', 'view'),
  ('scheduling', 'view'),
  ('stores', 'create'),
  ('stores', 'edit'),
  ('stores', 'view'),
  ('supplier_prices', 'import'),
  ('supplier_prices', 'view'),
  ('suppliers', 'create'),
  ('suppliers', 'edit'),
  ('suppliers', 'import'),
  ('suppliers', 'view'),
  ('till_receive', 'view'),
  ('wastage', 'import'),
  ('wastage', 'view'),
  ('weekly_wastage', 'export'),
  ('weekly_wastage', 'view')
ON CONFLICT DO NOTHING;

-- Keep this function signature stable for existing delivery and invoice queries.
CREATE OR REPLACE FUNCTION mrms_identity.store_session_allows(
  session_digest text, requested_module text, requested_action text, requested_store integer
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $body$
  SELECT EXISTS (
    SELECT 1
    FROM mrms_identity.sessions AS session
    JOIN mrms_identity.users AS account ON account.id = session.user_id
    JOIN public.stores AS store ON store.id = requested_store AND store.is_active
    JOIN mrms_identity.permissions AS permission
      ON permission.module = requested_module AND permission.action = requested_action
    LEFT JOIN mrms_identity.user_store_permissions AS exception
      ON exception.user_id = account.id AND exception.store_id = store.id
      AND exception.module = permission.module AND exception.action = permission.action
    WHERE session.token_digest = session_digest
      AND session.revoked_at IS NULL
      AND session.expires_at > statement_timestamp()
      AND account.is_active
      AND NOT account.must_change_password
      AND (
        EXISTS (
          SELECT 1 FROM mrms_identity.user_roles AS assignment
          WHERE assignment.user_id = account.id AND assignment.role_code = 'super_admin'
        )
        OR (
          (account.all_stores OR EXISTS (
            SELECT 1 FROM mrms_identity.user_stores AS scope
            WHERE scope.user_id = account.id AND scope.store_id = store.id
          ))
          AND COALESCE(exception.may_access, EXISTS (
            SELECT 1 FROM mrms_identity.user_roles AS assignment
            JOIN mrms_identity.role_permissions AS grant_entry
              ON grant_entry.role_code = assignment.role_code
              AND grant_entry.module = permission.module AND grant_entry.action = permission.action
            WHERE assignment.user_id = account.id
          ))
        )
      )
  );
$body$;

REVOKE ALL ON FUNCTION mrms_identity.store_session_allows(text, text, text, integer) FROM PUBLIC;

COMMIT;
