-- =============================================================================
-- Migration 010: Fix "Database error saving new user"
--
-- Root cause: profiles_insert_sa_only RLS policy blocks the trigger
-- trg_handle_new_user from inserting a new profile row on user signup.
-- Even though the trigger is SECURITY DEFINER, Supabase runs auth triggers
-- under the authenticated/anon role context, so RLS still fires.
--
-- Fix: replace the trigger function to bypass RLS explicitly, and add a
-- permissive INSERT policy for the service_role (used by auth internals).
-- =============================================================================

-- 1. Allow service_role to insert profiles (used by auth trigger + admin APIs)
DROP POLICY IF EXISTS "profiles_insert_service_role" ON profiles;
CREATE POLICY "profiles_insert_service_role"
    ON profiles FOR INSERT TO service_role
    WITH CHECK (true);

-- 2. Recreate the trigger function with explicit RLS bypass
--    SET LOCAL row_security = off ensures RLS is skipped for this function's
--    INSERT regardless of the calling role.
CREATE OR REPLACE FUNCTION trg_handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
    -- Bypass RLS for this privileged trigger
    SET LOCAL row_security = off;

    INSERT INTO profiles (id, email, full_name, role, status)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
        CASE WHEN NEW.email = 'au.esstha@gmail.com' THEN 'super_admin' ELSE 'staff' END,
        CASE WHEN NEW.email = 'au.esstha@gmail.com' THEN 'active'      ELSE 'pending' END
    )
    ON CONFLICT (id) DO NOTHING;

    RETURN NEW;
END;
$$;

-- Re-attach the trigger (idempotent)
DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION trg_handle_new_user();
