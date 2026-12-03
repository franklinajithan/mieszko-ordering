BEGIN;

CREATE SCHEMA IF NOT EXISTS mrms_identity;
REVOKE ALL ON SCHEMA mrms_identity FROM PUBLIC;

CREATE TABLE IF NOT EXISTS mrms_identity.users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9_.-]{2,63}$'),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 160),
  password_hash text NOT NULL CHECK (length(password_hash) BETWEEN 60 AND 512),
  is_active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  password_changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS mrms_identity.roles (
  code text PRIMARY KEY,
  name text NOT NULL UNIQUE
);

INSERT INTO mrms_identity.roles (code, name) VALUES
  ('super_admin', 'Super Admin'),
  ('administrator', 'Administrator'),
  ('office_manager', 'Office Manager'),
  ('finance', 'Finance'),
  ('store_manager', 'Store Manager'),
  ('ordering_staff', 'Ordering Staff'),
  ('delivery_operator', 'Delivery Operator'),
  ('promotion_manager', 'Promotion Manager'),
  ('read_only_viewer', 'Read-only Viewer')
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS mrms_identity.permissions (
  module text NOT NULL CHECK (module ~ '^[a-z][a-z0-9_]{0,63}$'),
  action text NOT NULL CHECK (action IN ('view', 'create', 'edit', 'delete', 'approve', 'export', 'manage', 'execute_automation')),
  PRIMARY KEY (module, action)
);

CREATE TABLE IF NOT EXISTS mrms_identity.role_permissions (
  role_code text NOT NULL REFERENCES mrms_identity.roles (code),
  module text NOT NULL,
  action text NOT NULL,
  PRIMARY KEY (role_code, module, action),
  FOREIGN KEY (module, action) REFERENCES mrms_identity.permissions (module, action)
);
CREATE INDEX IF NOT EXISTS mrms_role_permissions_permission_idx ON mrms_identity.role_permissions (module, action);

CREATE TABLE IF NOT EXISTS mrms_identity.user_roles (
  user_id bigint NOT NULL REFERENCES mrms_identity.users (id),
  role_code text NOT NULL REFERENCES mrms_identity.roles (code),
  PRIMARY KEY (user_id, role_code)
);
CREATE INDEX IF NOT EXISTS mrms_user_roles_role_idx ON mrms_identity.user_roles (role_code, user_id);

CREATE TABLE IF NOT EXISTS mrms_identity.user_stores (
  user_id bigint NOT NULL REFERENCES mrms_identity.users (id),
  store_id integer NOT NULL REFERENCES public.stores (id),
  PRIMARY KEY (user_id, store_id)
);
CREATE INDEX IF NOT EXISTS mrms_user_stores_store_idx ON mrms_identity.user_stores (store_id, user_id);

CREATE TABLE IF NOT EXISTS mrms_identity.user_store_permissions (
  user_id bigint NOT NULL,
  store_id integer NOT NULL,
  module text NOT NULL,
  action text NOT NULL,
  may_access boolean NOT NULL,
  PRIMARY KEY (user_id, store_id, module, action),
  FOREIGN KEY (user_id, store_id) REFERENCES mrms_identity.user_stores (user_id, store_id) ON DELETE CASCADE,
  FOREIGN KEY (module, action) REFERENCES mrms_identity.permissions (module, action)
);
CREATE INDEX IF NOT EXISTS mrms_user_store_permissions_permission_idx ON mrms_identity.user_store_permissions (module, action);

CREATE TABLE IF NOT EXISTS mrms_identity.sessions (
  token_digest text PRIMARY KEY CHECK (token_digest ~ '^[a-f0-9]{64}$'),
  user_id bigint NOT NULL REFERENCES mrms_identity.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  revoked_at timestamptz CHECK (revoked_at >= created_at)
);
CREATE INDEX IF NOT EXISTS mrms_sessions_user_idx ON mrms_identity.sessions (user_id, expires_at);
CREATE INDEX IF NOT EXISTS mrms_sessions_expiry_idx ON mrms_identity.sessions (expires_at);

CREATE TABLE IF NOT EXISTS mrms_identity.login_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint REFERENCES mrms_identity.users (id),
  account_digest text NOT NULL CHECK (account_digest ~ '^[a-f0-9]{64}$'),
  network_digest text NOT NULL CHECK (network_digest ~ '^[a-f0-9]{64}$'),
  outcome text NOT NULL CHECK (outcome IN ('success', 'failure', 'limited')),
  attempted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS mrms_login_by_account_idx ON mrms_identity.login_attempts (account_digest, attempted_at DESC);
CREATE INDEX IF NOT EXISTS mrms_login_by_network_idx ON mrms_identity.login_attempts (network_digest, attempted_at DESC);
CREATE INDEX IF NOT EXISTS mrms_login_by_user_idx ON mrms_identity.login_attempts (user_id, attempted_at DESC);

CREATE TABLE IF NOT EXISTS mrms_identity.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id bigint REFERENCES mrms_identity.users (id),
  subject_user_id bigint REFERENCES mrms_identity.users (id),
  event text NOT NULL CHECK (event ~ '^[a-z][a-z0-9_]{0,63}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS mrms_audit_by_actor_idx ON mrms_identity.audit_log (actor_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS mrms_audit_by_subject_idx ON mrms_identity.audit_log (subject_user_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS mrms_identity.navigation_preferences (
  user_id bigint PRIMARY KEY REFERENCES mrms_identity.users (id),
  compact boolean NOT NULL DEFAULT false,
  favourites text[] NOT NULL DEFAULT '{}',
  recent text[] NOT NULL DEFAULT '{}',
  CHECK (cardinality(favourites) <= 100 AND cardinality(recent) <= 20)
);

COMMIT;
