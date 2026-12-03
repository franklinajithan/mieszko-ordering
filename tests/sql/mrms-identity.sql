DO $$
DECLARE
  test_user bigint;
BEGIN
  ASSERT (SELECT count(*) FROM mrms_identity.roles) = 9, 'default roles missing';
  ASSERT (SELECT count(*) FROM mrms_identity.users) = 0, 'unexpected default account';

  INSERT INTO mrms_identity.users (username, display_name, password_hash)
  VALUES ('fixture.user', 'Fixture user', repeat('x', 60))
  RETURNING id INTO test_user;

  INSERT INTO mrms_identity.permissions VALUES ('orders', 'view');
  INSERT INTO mrms_identity.user_roles VALUES (test_user, 'ordering_staff');
  INSERT INTO mrms_identity.user_stores VALUES (test_user, 1);
  INSERT INTO mrms_identity.user_store_permissions VALUES (test_user, 1, 'orders', 'view', true);
  BEGIN
    INSERT INTO mrms_identity.user_store_permissions VALUES (test_user, 2, 'orders', 'view', true);
    RAISE EXCEPTION 'permission was granted for an unassigned store';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;

  INSERT INTO mrms_identity.sessions (token_digest, user_id, expires_at)
  VALUES (repeat('a', 64), test_user, current_timestamp + interval '1 hour');
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'temporary password permitted';

  UPDATE mrms_identity.users SET must_change_password = false WHERE id = test_user;
  ASSERT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'assigned permission denied';
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 2), 'unassigned store permitted';
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'edit', 1), 'unregistered permission permitted';
  INSERT INTO mrms_identity.role_permissions VALUES ('ordering_staff', 'orders', 'view');
  UPDATE mrms_identity.user_store_permissions SET may_access = false WHERE user_id = test_user AND store_id = 1;
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'explicit denial ignored';
  DELETE FROM mrms_identity.user_store_permissions WHERE user_id = test_user AND store_id = 1;
  ASSERT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'role permission denied';
  UPDATE public.stores SET is_active = false WHERE id = 1;
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'inactive store permitted';
  UPDATE public.stores SET is_active = true WHERE id = 1;
  UPDATE mrms_identity.users SET is_active = false WHERE id = test_user;
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'inactive account permitted';
  UPDATE mrms_identity.users SET is_active = true WHERE id = test_user;
  INSERT INTO mrms_identity.sessions (token_digest, user_id, created_at, expires_at)
  VALUES (repeat('b', 64), test_user, current_timestamp - interval '2 hours', current_timestamp - interval '1 hour');
  ASSERT NOT mrms_identity.store_session_allows(repeat('b', 64), 'orders', 'view', 1), 'expired session accepted';
  BEGIN
    INSERT INTO mrms_identity.sessions (token_digest, user_id, expires_at)
    VALUES (repeat('a', 64), test_user, current_timestamp + interval '1 hour');
    RAISE EXCEPTION 'session digest was accepted twice';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  UPDATE mrms_identity.sessions SET revoked_at = clock_timestamp() WHERE token_digest = repeat('a', 64);
  ASSERT NOT mrms_identity.store_session_allows(repeat('a', 64), 'orders', 'view', 1), 'revoked session accepted';
  INSERT INTO mrms_identity.user_store_permissions VALUES (test_user, 1, 'orders', 'view', true);
  DELETE FROM mrms_identity.user_stores WHERE user_id = test_user AND store_id = 1;
  ASSERT NOT EXISTS (
    SELECT 1 FROM mrms_identity.user_store_permissions WHERE user_id = test_user AND store_id = 1
  ), 'custom grants survived store removal';
  ASSERT (SELECT count(*) FROM public.stores) = 2, 'existing store rows were changed';
END $$;
