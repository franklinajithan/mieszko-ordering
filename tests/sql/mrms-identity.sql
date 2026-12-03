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
  BEGIN
    INSERT INTO mrms_identity.sessions (token_digest, user_id, expires_at)
    VALUES (repeat('a', 64), test_user, current_timestamp + interval '1 hour');
    RAISE EXCEPTION 'session digest was accepted twice';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  DELETE FROM mrms_identity.user_stores WHERE user_id = test_user AND store_id = 1;
  ASSERT NOT EXISTS (
    SELECT 1 FROM mrms_identity.user_store_permissions WHERE user_id = test_user AND store_id = 1
  ), 'custom grants survived store removal';
  ASSERT (SELECT count(*) FROM public.stores) = 2, 'existing store rows were changed';
END $$;
