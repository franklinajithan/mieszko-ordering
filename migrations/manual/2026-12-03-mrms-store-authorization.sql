BEGIN;

CREATE OR REPLACE FUNCTION mrms_identity.store_session_allows(
  session_digest text,
  requested_module text,
  requested_action text,
  requested_store integer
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
          EXISTS (
            SELECT 1 FROM mrms_identity.user_stores AS scope
            WHERE scope.user_id = account.id AND scope.store_id = store.id
          )
          AND COALESCE(exception.may_access, EXISTS (
            SELECT 1 FROM mrms_identity.user_roles AS assignment
            JOIN mrms_identity.role_permissions AS grant_entry
              ON grant_entry.role_code = assignment.role_code
              AND grant_entry.module = permission.module
              AND grant_entry.action = permission.action
            WHERE assignment.user_id = account.id
          ))
        )
      )
  );
$body$;

REVOKE ALL ON FUNCTION mrms_identity.store_session_allows(text, text, text, integer) FROM PUBLIC;

COMMIT;
