-- =============================================================================
-- 009_super_admin_setup.sql
-- Sets au.esstha@gmail.com as super_admin with active status.
-- Safe to run multiple times (idempotent).
-- Runs after auth user registers — no-op if not yet registered.
-- =============================================================================

DO $$
DECLARE
    v_user_id    uuid;
    v_profile_id uuid;
BEGIN
    -- Look up auth user by email
    SELECT id INTO v_user_id
    FROM auth.users
    WHERE email = 'au.esstha@gmail.com'
    LIMIT 1;

    IF v_user_id IS NULL THEN
        RAISE NOTICE 'User au.esstha@gmail.com not found in auth.users — skipping. Run after registration.';
        RETURN;
    END IF;

    -- Check if profile row already exists
    SELECT id INTO v_profile_id FROM profiles WHERE id = v_user_id;

    IF v_profile_id IS NOT NULL THEN
        -- Profile exists: set super_admin + active
        -- The trigger only blocks changing FROM super_admin, not TO super_admin
        UPDATE profiles
        SET role   = 'super_admin',
            status = 'active'
        WHERE id = v_user_id;

        RAISE NOTICE 'Updated profile for au.esstha@gmail.com → super_admin / active';
    ELSE
        -- Profile does not exist yet (trigger handle_new_user may not have fired)
        INSERT INTO profiles (id, email, role, status)
        VALUES (v_user_id, 'au.esstha@gmail.com', 'super_admin', 'active');

        RAISE NOTICE 'Inserted profile for au.esstha@gmail.com → super_admin / active';
    END IF;
END;
$$;
