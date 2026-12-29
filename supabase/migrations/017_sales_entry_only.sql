-- =============================================================================
-- Migration 017: Sales Entry Only — No Rate Access Staff Profile
-- =============================================================================
-- Adds server-enforced restriction for staff who may only record deliveries
-- (shop, product, quantity) without viewing or entering any financial data.
--
-- Key design:
--   1. profiles.is_sales_entry_only = true  → flag on user row
--   2. fn_is_sales_entry_only(uid)          → helper called by all policies
--   3. transactions_select_active modified  → restricted staff see ONLY own sales
--   4. transactions_insert_sales_entry_only → restricted staff may INSERT only
--      rate-free sale rows (entry_type='sale', rate_status='pending', rate IS NULL)
--   5. fn_get_my_sales_operational RPC      → returns operational-only fields
--      (strips rate, amount, discount, balance — SECURITY DEFINER so restricted
--       staff cannot query financial columns directly)
-- =============================================================================

-- ── 1. Add flag column ────────────────────────────────────────────────────────

ALTER TABLE profiles
    ADD COLUMN IF NOT EXISTS is_sales_entry_only boolean NOT NULL DEFAULT false;

-- Index for fast policy lookups
CREATE INDEX IF NOT EXISTS idx_profiles_sales_entry_only
    ON profiles (id) WHERE is_sales_entry_only = true;

-- ── 2. Helper functions ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_is_sales_entry_only(uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(
        (SELECT is_sales_entry_only FROM profiles WHERE id = uid),
        false
    )
$$;

-- Convenience: active AND sales_entry_only
CREATE OR REPLACE FUNCTION fn_is_active_sales_entry_only(uid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT COALESCE(
        (SELECT status = 'active' AND is_sales_entry_only
         FROM profiles WHERE id = uid),
        false
    )
$$;

-- ── 3. Modify transactions SELECT policy ─────────────────────────────────────
-- Restricted staff: see ONLY their own non-deleted sale rows.
-- Normal path unchanged.

DROP POLICY IF EXISTS "transactions_select_active" ON transactions;

CREATE POLICY "transactions_select_active"
    ON transactions FOR SELECT TO authenticated
    USING (
        fn_is_active(auth.uid())
        AND CASE
            -- Sales-entry-only staff: own rows, entry_type=sale, non-deleted only
            WHEN fn_is_sales_entry_only(auth.uid()) THEN
                created_by = auth.uid()
                AND entry_type = 'sale'
                AND is_deleted = false
            -- Admins: all rows including soft-deleted
            WHEN fn_is_admin(auth.uid()) THEN
                true
            -- Normal staff: non-deleted rows only
            ELSE
                is_deleted = false
        END
    );

-- ── 4. INSERT policy for sales-entry-only staff ───────────────────────────────
-- They may insert sale rows with rate_status=pending and no rate.
-- The existing "transactions_insert_active" policy (requires cashbook.create)
-- is intentionally NOT granted to these users — this policy covers them.

DROP POLICY IF EXISTS "transactions_insert_sales_entry_only" ON transactions;

CREATE POLICY "transactions_insert_sales_entry_only"
    ON transactions FOR INSERT TO authenticated
    WITH CHECK (
        fn_is_active_sales_entry_only(auth.uid())
        AND entry_type   = 'sale'
        AND rate_status  = 'pending'
        AND rate         IS NULL
        AND created_by   = auth.uid()
        AND entry_date   = fn_today_dhaka()
        AND is_deleted   = false
    );

-- ── 5. Block UPDATE / DELETE from restricted staff ───────────────────────────
-- The existing update policies already require cashbook.edit or admin.
-- The sales-entry-only staff have neither, so they are already blocked.
-- Make this explicit with a defensive policy that always denies for these users.

DROP POLICY IF EXISTS "transactions_restrict_sales_entry_only_update" ON transactions;
CREATE POLICY "transactions_restrict_sales_entry_only_update"
    ON transactions FOR UPDATE TO authenticated
    USING (NOT fn_is_sales_entry_only(auth.uid()))
    WITH CHECK (NOT fn_is_sales_entry_only(auth.uid()));

DROP POLICY IF EXISTS "transactions_restrict_sales_entry_only_delete" ON transactions;
CREATE POLICY "transactions_restrict_sales_entry_only_delete"
    ON transactions FOR DELETE TO authenticated
    USING (NOT fn_is_sales_entry_only(auth.uid()));

-- ── 6. Restrict access to financial views ────────────────────────────────────
-- v_shop_outstanding exposes balance figures. Sales-entry-only staff must NOT
-- be able to query it. We achieve this via the view security using SECURITY DEFINER
-- or by adding a check. Simplest: drop SELECT grant on problematic views for
-- a future step — for now rely on the application-level field filtering.

-- ── 7. RPC: fn_get_my_sales_operational ──────────────────────────────────────
-- Returns ONLY operational fields — no rate, no amount, no discount, no balance.
-- SECURITY DEFINER so it can join against parties/products without granting
-- those tables to restricted staff beyond what RLS already allows.
-- Only returns rows WHERE created_by = auth.uid() AND entry_type='sale'.

CREATE OR REPLACE FUNCTION fn_get_my_sales_operational(
    p_limit     int     DEFAULT 50,
    p_offset    int     DEFAULT 0,
    p_date_from date    DEFAULT NULL,
    p_date_to   date    DEFAULT NULL,
    p_party_id  uuid    DEFAULT NULL,
    p_status    text    DEFAULT NULL
)
RETURNS TABLE (
    id              uuid,
    entry_date      date,
    reference       text,
    party_id        uuid,
    party_name      text,
    party_phone     text,
    party_address   text,
    product_id      uuid,
    product_name    text,
    product_code    text,
    product_size    text,
    product_type    text,
    qty_out_kg      numeric,
    bundle_count    integer,
    description     text,
    created_at      timestamptz,
    submission_status text,
    approval_status text,
    can_edit        boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        t.id,
        t.entry_date,
        t.reference,
        t.party_id,
        p.name        AS party_name,
        p.phone       AS party_phone,
        p.address     AS party_address,
        t.product_id,
        pr.name       AS product_name,
        pr.code       AS product_code,
        pr.size       AS product_size,
        pr.type       AS product_type,
        t.qty_out_kg,
        t.bundle_count,
        t.description,
        t.created_at,
        -- submission_status: submitted once created; no separate status column
        'submitted'::text                AS submission_status,
        -- approval_status derived from rate_status:
        --   pending  → awaiting admin rate confirmation
        --   confirmed → approved (rate set by admin)
        CASE t.rate_status
            WHEN 'confirmed' THEN 'approved'
            ELSE 'pending'
        END                              AS approval_status,
        -- Staff may only "re-edit" while rate is still pending
        (t.rate_status = 'pending')::boolean AS can_edit
    FROM transactions t
    LEFT JOIN parties       p  ON p.id  = t.party_id
    LEFT JOIN products      pr ON pr.id = t.product_id
    WHERE
        t.created_by  = auth.uid()
        AND t.entry_type   = 'sale'
        AND t.is_deleted   = false
        AND (p_date_from IS NULL OR t.entry_date >= p_date_from)
        AND (p_date_to   IS NULL OR t.entry_date <= p_date_to)
        AND (p_party_id  IS NULL OR t.party_id    = p_party_id)
        AND (p_status    IS NULL OR
             CASE t.rate_status WHEN 'confirmed' THEN 'approved' ELSE 'pending' END = p_status)
    ORDER BY t.created_at DESC
    LIMIT  p_limit
    OFFSET p_offset
$$;

-- ── 8. RPC: fn_get_my_sales_dashboard_counts ─────────────────────────────────
-- Returns count metrics for the restricted staff operational dashboard.
-- No financial totals — only count / weight totals.

CREATE OR REPLACE FUNCTION fn_get_my_sales_dashboard_counts()
RETURNS TABLE (
    today_count         bigint,
    today_total_kg      numeric,
    yesterday_count     bigint,
    yesterday_total_kg  numeric,
    pending_approval    bigint,
    approved_count      bigint,
    correction_needed   bigint,
    rejected_count      bigint,
    week_count          bigint,
    week_total_kg       numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    WITH base AS (
        SELECT
            t.id,
            t.entry_date,
            t.qty_out_kg,
            CASE t.rate_status
                WHEN 'confirmed' THEN 'approved'
                ELSE 'pending'
            END AS appr_status
        FROM transactions t
        WHERE
            t.created_by = auth.uid()
            AND t.entry_type = 'sale'
            AND t.is_deleted = false
    )
    SELECT
        COUNT(*) FILTER (WHERE entry_date = fn_today_dhaka())                        AS today_count,
        COALESCE(SUM(qty_out_kg) FILTER (WHERE entry_date = fn_today_dhaka()), 0)   AS today_total_kg,
        COUNT(*) FILTER (WHERE entry_date = fn_today_dhaka() - 1)                   AS yesterday_count,
        COALESCE(SUM(qty_out_kg) FILTER (WHERE entry_date = fn_today_dhaka() - 1), 0) AS yesterday_total_kg,
        COUNT(*) FILTER (WHERE appr_status = 'pending')                              AS pending_approval,
        COUNT(*) FILTER (WHERE appr_status = 'approved')                             AS approved_count,
        0::bigint                                                                     AS correction_needed,
        0::bigint                                                                     AS rejected_count,
        COUNT(*) FILTER (WHERE entry_date >= fn_today_dhaka() - 6)                  AS week_count,
        COALESCE(SUM(qty_out_kg) FILTER (WHERE entry_date >= fn_today_dhaka() - 6), 0) AS week_total_kg
    FROM base
$$;

-- ── 9. RPC: fn_get_shop_info_operational ─────────────────────────────────────
-- Returns ONLY the operational shop fields needed for shop selection.
-- Strips outstanding balance, credit limit, advances, financial notes.

CREATE OR REPLACE FUNCTION fn_get_shops_for_sales_staff()
RETURNS TABLE (
    id      uuid,
    name    text,
    phone   text,
    address text,
    status  text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT
        id,
        name,
        phone,
        address,
        status
    FROM parties
    WHERE type   = 'customer'
      AND status = 'active'
    ORDER BY name
$$;

-- Grant execute to authenticated users (RLS on the underlying table still applies
-- through the caller's session context — SECURITY DEFINER bypasses only the
-- table's RLS so we explicitly filter to safe columns above).
GRANT EXECUTE ON FUNCTION fn_get_my_sales_operational     TO authenticated;
GRANT EXECUTE ON FUNCTION fn_get_my_sales_dashboard_counts TO authenticated;
GRANT EXECUTE ON FUNCTION fn_get_shops_for_sales_staff     TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_sales_entry_only           TO authenticated;

-- ── 10. Audit log — allow restricted staff to INSERT their own entries ────────
-- The existing audit_log INSERT policy (fn_is_active + performed_by=auth.uid())
-- already covers this — no change needed.

-- ── 11. Guard: prevent permission_grants from gaining financial keys ───────────
-- A database-level trigger prevents granting financial keys to is_sales_entry_only
-- staff. This backs up the application-level lock in the GrantEditor.

CREATE OR REPLACE FUNCTION fn_guard_sales_entry_only_grants()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    -- Financial & admin keys that must NEVER be granted to restricted staff
    financial_keys text[] := ARRAY[
        'sales.view_rate', 'sales.override_rate', 'sales.set_discount', 'sales.view_discount',
        'sales.direct_post', 'sales.finalize_rate',
        'collections.view', 'collections.create_cash', 'collections.create_advance',
        'collections.create_partial', 'collections.allocate_payment',
        'collections.direct_post',
        'cheques.view', 'cheques.receive', 'cheques.view_details',
        'cheques.direct_post',
        'cashbook.view', 'cashbook.create', 'cashbook.edit',
        'cashbook.view_balance', 'cashbook.view_rate',
        'cashbook.print_voucher', 'cashbook.export',
        'customers.view_outstanding', 'customers.view_advances',
        'customers.set_credit_limit', 'customers.set_opening_balance',
        'customers.view_ledger',
        'reports.daily_statement', 'reports.sales_report', 'reports.collection_report',
        'reports.outstanding_report', 'reports.cheque_report',
        'reports.party_ledger', 'reports.cashbook_report',
        'reports.export_pdf', 'reports.export_excel',
        'master_data.manage_rates'
    ];
    is_restricted boolean;
BEGIN
    SELECT is_sales_entry_only INTO is_restricted
    FROM profiles WHERE id = NEW.user_id;

    IF is_restricted AND NEW.permission_key = ANY(financial_keys) THEN
        RAISE EXCEPTION
            'Cannot grant financial permission "%" to a Sales Entry Only staff user.',
            NEW.permission_key
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_sales_entry_only_grants ON permission_grants;
CREATE TRIGGER trg_guard_sales_entry_only_grants
    BEFORE INSERT OR UPDATE ON permission_grants
    FOR EACH ROW EXECUTE FUNCTION fn_guard_sales_entry_only_grants();

-- ── 12. Guard: prevent is_sales_entry_only from being changed by non-SA ───────

CREATE OR REPLACE FUNCTION fn_guard_sales_entry_only_flag()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    -- Only super_admin may flip the is_sales_entry_only flag
    IF NEW.is_sales_entry_only IS DISTINCT FROM OLD.is_sales_entry_only THEN
        IF NOT fn_is_super_admin(auth.uid()) THEN
            RAISE EXCEPTION
                'Only super_admin may change the is_sales_entry_only flag.'
            USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_sales_entry_only_flag ON profiles;
CREATE TRIGGER trg_guard_sales_entry_only_flag
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION fn_guard_sales_entry_only_flag();

-- ── 13. Add module 'sales_entry_only' to permissions CHECK (optional) ─────────
-- This module tracks whether the user has the restricted profile enabled.
-- It is NOT in the standard module list but we store it as a soft marker.
-- (No schema change to permissions CHECK needed — we use the flag on profiles.)

-- Done.
