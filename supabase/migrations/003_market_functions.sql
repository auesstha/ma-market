-- =============================================================================
-- 003_market_functions.sql
-- MA Market — All Helper Functions and RPCs
--
-- Consolidates final versions from:
--   002_functions + 010_permission_grants + 013_approval_rpcs +
--   014_grant_admin_rpcs + 016_superadmin_approval_lock +
--   027_market_views + 028_cheques + 029_cheques_simplify
--
-- Run AFTER 001_market_schema.sql and 002_market_support.sql
-- Functions are ordered by dependency (utils first, RPCs last)
-- =============================================================================

-- ── Utility / timezone ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_today_dhaka()
RETURNS date LANGUAGE sql STABLE AS $$
    SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date;
$$;

-- ── Role / permission helpers ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_is_active(uid uuid)
RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles WHERE id = uid AND status = 'active'
    );
$$;

-- Final version from migration 010 (checks status = 'active')
CREATE OR REPLACE FUNCTION fn_is_admin(uid uuid)
RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles
        WHERE id = uid AND role IN ('super_admin','admin') AND status = 'active'
    );
$$;

-- Final version from migration 010 (does NOT require status check for compatibility)
CREATE OR REPLACE FUNCTION fn_is_super_admin(uid uuid)
RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles WHERE id = uid AND role = 'super_admin'
    );
$$;

CREATE OR REPLACE FUNCTION fn_can_backdate(uid uuid)
RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT
        fn_is_admin(uid)
        OR EXISTS (
            SELECT 1 FROM permissions WHERE user_id = uid AND can_backdate = true
        );
$$;

CREATE OR REPLACE FUNCTION fn_has_permission(uid uuid, p_module text, p_action text)
RETURNS bool LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
DECLARE
    v_perm permissions%ROWTYPE;
BEGIN
    IF fn_is_admin(uid) THEN RETURN true; END IF;
    IF NOT fn_is_active(uid) THEN RETURN false; END IF;
    SELECT * INTO v_perm FROM permissions WHERE user_id = uid AND module = p_module;
    IF NOT FOUND THEN RETURN false; END IF;
    RETURN CASE p_action
        WHEN 'view'     THEN v_perm.can_view
        WHEN 'create'   THEN v_perm.can_create
        WHEN 'edit'     THEN v_perm.can_edit
        WHEN 'delete'   THEN v_perm.can_delete
        WHEN 'backdate' THEN v_perm.can_backdate
        WHEN 'export'   THEN v_perm.can_export
        ELSE false
    END;
END;
$$;

-- Granular key-based permission check (from migration 010)
CREATE OR REPLACE FUNCTION fn_has_grant(uid uuid, p_key text)
RETURNS bool LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT
        fn_is_super_admin(uid)
        OR EXISTS (
            SELECT 1 FROM permission_grants WHERE user_id = uid AND permission_key = p_key
        );
$$;

-- ── User management RPCs ──────────────────────────────────────────────────────

-- Final version from migration 016: SUPER ADMIN ONLY
CREATE OR REPLACE FUNCTION approve_user_by_admin(
    p_user_id     uuid,
    p_role        text,
    p_permissions jsonb,
    p_admin_id    uuid
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    r jsonb;
BEGIN
    IF NOT fn_is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন ব্যবহারকারী অনুমোদন করতে পারবেন।';
    END IF;
    IF p_role = 'super_admin' THEN
        RAISE EXCEPTION 'সুপার অ্যাডমিন ভূমিকা বরাদ্দ করা যাবে না।';
    END IF;

    UPDATE profiles SET role = p_role, status = 'active', updated_at = now()
     WHERE id = p_user_id;

    FOR r IN SELECT * FROM jsonb_array_elements(p_permissions) LOOP
        INSERT INTO permissions (user_id, module, can_view, can_create, can_edit,
                                 can_delete, can_backdate, can_export, updated_by)
        VALUES (
            p_user_id, r->>'module',
            COALESCE((r->>'can_view')::bool,     false),
            COALESCE((r->>'can_create')::bool,   false),
            COALESCE((r->>'can_edit')::bool,     false),
            COALESCE((r->>'can_delete')::bool,   false),
            COALESCE((r->>'can_backdate')::bool, false),
            COALESCE((r->>'can_export')::bool,   false),
            p_admin_id
        )
        ON CONFLICT (user_id, module) DO UPDATE SET
            can_view     = EXCLUDED.can_view,
            can_create   = EXCLUDED.can_create,
            can_edit     = EXCLUDED.can_edit,
            can_delete   = EXCLUDED.can_delete,
            can_backdate = EXCLUDED.can_backdate,
            can_export   = EXCLUDED.can_export,
            updated_by   = EXCLUDED.updated_by,
            updated_at   = now();
    END LOOP;

    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'approve_user', 'profiles', p_user_id,
            jsonb_build_object('role', p_role, 'status', 'active'),
            'সুপার অ্যাডমিন কর্তৃক অনুমোদিত');
END;
$$;

-- Final version from migration 016: excludes super_admin from list
CREATE OR REPLACE FUNCTION get_profiles_for_admin()
RETURNS SETOF profiles LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT * FROM profiles WHERE role <> 'super_admin' ORDER BY created_at;
$$;

CREATE OR REPLACE FUNCTION get_permissions_for_admin(p_user_ids uuid[])
RETURNS SETOF permissions LANGUAGE sql SECURITY DEFINER AS $$
    SELECT * FROM permissions WHERE user_id = ANY(p_user_ids);
$$;

-- ── Granular grant management RPCs ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION get_grants_for_user(p_user_id uuid)
RETURNS TABLE (permission_key text) LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    IF NOT fn_is_admin(auth.uid()) THEN
        RAISE EXCEPTION 'Only admins can view grants for other users';
    END IF;
    RETURN QUERY
        SELECT pg.permission_key FROM permission_grants pg
         WHERE pg.user_id = p_user_id ORDER BY pg.permission_key;
END;
$$;

-- Final version from migration 016: SUPER ADMIN ONLY
CREATE OR REPLACE FUNCTION set_user_grants(p_user_id uuid, p_keys text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE k text;
BEGIN
    IF NOT fn_is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন অনুমতি পরিবর্তন করতে পারবেন।';
    END IF;
    IF EXISTS (SELECT 1 FROM profiles WHERE id = p_user_id AND role = 'super_admin') THEN
        RAISE EXCEPTION 'সুপার অ্যাডমিনের অনুমতি পরিবর্তন করা যাবে না।';
    END IF;
    DELETE FROM permission_grants WHERE user_id = p_user_id;
    FOREACH k IN ARRAY p_keys LOOP
        INSERT INTO permission_grants (user_id, permission_key, granted_by)
        VALUES (p_user_id, k, auth.uid())
        ON CONFLICT (user_id, permission_key) DO NOTHING;
    END LOOP;
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'update_permission_grants', 'profiles', p_user_id,
            jsonb_build_object('grant_count', array_length(p_keys, 1)),
            'গ্র্যানুলার অনুমতি আপডেট করা হয়েছে');
END;
$$;

-- ── Transaction approval RPCs ─────────────────────────────────────────────────
-- Final versions from migration 016: ALL restricted to SUPER ADMIN ONLY

CREATE OR REPLACE FUNCTION submit_for_approval(p_txn_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_created_by uuid;
    v_status     text;
BEGIN
    SELECT created_by, status INTO v_created_by, v_status
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found: %', p_txn_id; END IF;
    IF v_created_by <> auth.uid() THEN
        RAISE EXCEPTION 'Only the creator can submit a transaction for approval';
    END IF;
    IF v_status <> 'draft' THEN
        RAISE EXCEPTION 'Transaction must be in draft status (current: %)', v_status;
    END IF;
    UPDATE transactions SET status = 'pending_approval', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals (transaction_id, submitted_by) VALUES (p_txn_id, auth.uid());
END;
$$;

CREATE OR REPLACE FUNCTION approve_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন লেনদেন অনুমোদন করতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে অনুমোদন করা যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions SET status = 'posted', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'approve', p_note);
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'approve_transaction', 'transactions', p_txn_id,
            jsonb_build_object('status','posted','previous_status',v_status),
            COALESCE(p_note,'সুপার অ্যাডমিন কর্তৃক অনুমোদিত'));
END;
$$;

CREATE OR REPLACE FUNCTION reject_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন লেনদেন প্রত্যাখ্যান করতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে প্রত্যাখ্যান করা যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions SET status = 'cancelled', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'reject', p_note);
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'reject_transaction', 'transactions', p_txn_id,
            jsonb_build_object('status','cancelled','previous_status',v_status),
            COALESCE(p_note,'সুপার অ্যাডমিন কর্তৃক প্রত্যাখ্যাত'));
END;
$$;

CREATE OR REPLACE FUNCTION return_for_correction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_super_admin(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন সংশোধনের জন্য ফেরত পাঠাতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে ফেরত পাঠানো যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions SET status = 'draft', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'reject',
            COALESCE(p_note,'সংশোধনের জন্য ফেরত পাঠানো হয়েছে'));
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'return_transaction_for_correction', 'transactions', p_txn_id,
            jsonb_build_object('status','draft','previous_status',v_status),
            COALESCE(p_note,'সংশোধনের জন্য ফেরত'));
END;
$$;

-- ── Smart notifications ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_generate_smart_notifications()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
    v_super_admin_id    uuid;
    v_cash              numeric;
    v_pending_approvals int;
    v_pending_rates     int;
BEGIN
    SELECT id INTO v_super_admin_id FROM profiles WHERE role = 'super_admin' LIMIT 1;
    IF v_super_admin_id IS NULL THEN RETURN; END IF;

    SELECT COALESCE(SUM(cash_in) - SUM(cash_out), 0) INTO v_cash
      FROM v_cashbook WHERE is_deleted = false;

    SELECT COUNT(*) INTO v_pending_approvals FROM transactions
     WHERE status IN ('pending_approval','draft') AND is_deleted = false;

    SELECT COUNT(*) INTO v_pending_rates FROM transactions
     WHERE rate_status = 'pending' AND is_deleted = false
       AND (status IS NULL OR status = 'posted');

    IF v_cash < 0 THEN
        INSERT INTO notifications (user_id, title, body, type)
        SELECT v_super_admin_id, 'নগদ ঘাটতি সতর্কতা',
               'হাতে নগদ ঋণাত্মক: ' || v_cash::text || ' টাকা', 'warning'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications WHERE user_id = v_super_admin_id AND type = 'warning'
              AND title = 'নগদ ঘাটতি সতর্কতা' AND created_at > now() - interval '1 hour'
        );
    END IF;

    IF v_pending_approvals > 0 THEN
        INSERT INTO notifications (user_id, title, body, type)
        SELECT v_super_admin_id, 'অনুমোদনের অপেক্ষায়',
               v_pending_approvals::text || 'টি লেনদেন অনুমোদনের অপেক্ষায়', 'approval'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications WHERE user_id = v_super_admin_id AND type = 'approval'
              AND created_at > now() - interval '30 minutes'
        );
    END IF;

    IF v_pending_rates > 0 THEN
        INSERT INTO notifications (user_id, title, body, type)
        SELECT v_super_admin_id, 'রেট নির্ধারণ করুন',
               v_pending_rates::text || 'টি লেনদেনে রেট দেওয়া হয়নি', 'info'
        WHERE NOT EXISTS (
            SELECT 1 FROM notifications WHERE user_id = v_super_admin_id AND type = 'info'
              AND title = 'রেট নির্ধারণ করুন' AND created_at > now() - interval '2 hours'
        );
    END IF;
END;
$$;

-- ── Market daily summary RPC (from migration 027) ─────────────────────────────

DROP FUNCTION IF EXISTS fn_market_daily(date);

CREATE OR REPLACE FUNCTION fn_market_daily(p_date date DEFAULT NULL)
RETURNS TABLE (
    report_date                  date,
    opening_receivables          numeric,
    opening_advances             numeric,
    gross_sales                  numeric,
    invoice_discounts            numeric,
    net_sales                    numeric,
    today_returns                numeric,
    collections_new_invoices     numeric,
    collections_previous         numeric,
    unallocated_advances_recv    numeric,
    collections_total            numeric,
    new_invoice_outstanding      numeric,
    net_receivable_movement      numeric,
    closing_receivables          numeric,
    closing_advances             numeric,
    today_expenses               numeric,
    total_active_shops           bigint,
    today_new_invoices           bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    tgt date;
BEGIN
    tgt := COALESCE(p_date, fn_today_dhaka());

    RETURN QUERY
    WITH
    -- Posted guard macro
    _posted AS (SELECT true),

    -- ── Opening balance (before tgt) ────────────────────────────────────────
    bal_open AS (
        SELECT
            p.id AS party_id,
            p.opening_due
            + COALESCE(SUM(CASE WHEN t.entry_type = 'sale'
                THEN COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate,0)) - COALESCE(t.discount,0)
                ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type IN ('customer_collection','customer_advance')
                THEN COALESCE(t.amount_input, 0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type = 'sales_discount'
                THEN COALESCE(t.amount_input, 0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type = 'sales_return'
                THEN COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate,0)) ELSE 0 END), 0)
            AS balance
        FROM parties p
        LEFT JOIN transactions t
               ON t.party_id = p.id
              AND t.entry_date < tgt
              AND t.is_deleted = false
              AND (t.status IS NULL OR t.status = 'posted')
        WHERE p.type = 'customer' AND p.status = 'active'
        GROUP BY p.id, p.opening_due
    ),

    -- ── Today's sales ────────────────────────────────────────────────────────
    t_sales AS (
        SELECT
            party_id,
            txn_no,
            COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) - COALESCE(discount,0) AS amount
        FROM transactions
        WHERE entry_type = 'sale'
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
    ),

    -- ── Today's discounts ────────────────────────────────────────────────────
    t_disc AS (
        SELECT party_id, COALESCE(SUM(COALESCE(amount_input,0)),0) AS amount
        FROM transactions
        WHERE entry_type = 'sales_discount'
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY party_id
    ),

    -- ── Today's returns ──────────────────────────────────────────────────────
    t_ret AS (
        SELECT COALESCE(SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))),0) AS amount
        FROM transactions
        WHERE entry_type = 'sales_return'
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
    ),

    -- ── Today's sale invoice references ─────────────────────────────────────
    today_refs AS (
        SELECT DISTINCT reference FROM transactions
        WHERE entry_type = 'sale' AND entry_date = tgt
          AND is_deleted = false AND (status IS NULL OR status = 'posted')
          AND reference IS NOT NULL
    ),

    -- ── Collections matching today's sale invoices ───────────────────────────
    t_coll_new AS (
        SELECT COALESCE(SUM(COALESCE(amount_input,0)),0) AS amount
        FROM transactions
        WHERE entry_type IN ('customer_collection','customer_advance')
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
          AND reference IN (SELECT reference FROM today_refs)
    ),

    -- ── Collections not matching today's invoices ────────────────────────────
    t_coll_prev AS (
        SELECT COALESCE(SUM(COALESCE(amount_input,0)),0) AS amount
        FROM transactions
        WHERE entry_type IN ('customer_collection','customer_advance')
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
          AND (reference IS NULL OR reference NOT IN (SELECT reference FROM today_refs))
    ),

    -- ── Today's expense total ────────────────────────────────────────────────
    t_exp AS (
        SELECT COALESCE(SUM(COALESCE(amount_input,0)),0) AS amount
        FROM transactions
        WHERE entry_type IN ('expense','maintenance_expense','other_expense')
          AND entry_date = tgt
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
    ),

    -- ── Closing balances ─────────────────────────────────────────────────────
    bal_close AS (
        SELECT
            p.id AS party_id,
            p.opening_due
            + COALESCE(SUM(CASE WHEN t.entry_type = 'sale'
                THEN COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate,0)) - COALESCE(t.discount,0)
                ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type IN ('customer_collection','customer_advance')
                THEN COALESCE(t.amount_input,0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type = 'sales_discount'
                THEN COALESCE(t.amount_input,0) ELSE 0 END), 0)
            - COALESCE(SUM(CASE WHEN t.entry_type = 'sales_return'
                THEN COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate,0)) ELSE 0 END), 0)
            AS balance
        FROM parties p
        LEFT JOIN transactions t
               ON t.party_id = p.id
              AND t.entry_date <= tgt
              AND t.is_deleted = false
              AND (t.status IS NULL OR t.status = 'posted')
        WHERE p.type = 'customer' AND p.status = 'active'
        GROUP BY p.id, p.opening_due
    ),

    agg AS (
        SELECT
            COALESCE(SUM(GREATEST(o.balance,0)),0) AS open_recv,
            COALESCE(SUM(GREATEST(-o.balance,0)),0) AS open_adv,
            COALESCE(SUM(GREATEST(c.balance,0)),0) AS close_recv,
            COALESCE(SUM(GREATEST(-c.balance,0)),0) AS close_adv
        FROM bal_open o
        JOIN bal_close c USING (party_id)
    )

    SELECT
        tgt,
        a.open_recv,
        a.open_adv,
        COALESCE((SELECT SUM(amount) FROM t_sales),0),
        COALESCE((SELECT SUM(td.amount) FROM t_disc td),0),
        COALESCE((SELECT SUM(amount) FROM t_sales),0)
            - COALESCE((SELECT SUM(td.amount) FROM t_disc td),0),
        COALESCE((SELECT amount FROM t_ret),0),
        COALESCE((SELECT amount FROM t_coll_new),0),
        COALESCE((SELECT amount FROM t_coll_prev),0),
        0::numeric,  -- unallocated_advances_recv (placeholder)
        COALESCE((SELECT amount FROM t_coll_new),0)
            + COALESCE((SELECT amount FROM t_coll_prev),0),
        -- new_invoice_outstanding = new net_sales - collections on new invoices
        COALESCE((SELECT SUM(amount) FROM t_sales),0)
            - COALESCE((SELECT SUM(td.amount) FROM t_disc td),0)
            - COALESCE((SELECT amount FROM t_coll_new),0),
        -- net_receivable_movement = net_sales - all_collections - discounts - returns
        COALESCE((SELECT SUM(amount) FROM t_sales),0)
            - COALESCE((SELECT SUM(td.amount) FROM t_disc td),0)
            - COALESCE((SELECT amount FROM t_ret),0)
            - COALESCE((SELECT amount FROM t_coll_new),0)
            - COALESCE((SELECT amount FROM t_coll_prev),0),
        a.close_recv,
        a.close_adv,
        COALESCE((SELECT amount FROM t_exp),0),
        (SELECT COUNT(DISTINCT party_id) FROM t_sales),
        (SELECT COUNT(DISTINCT txn_no) FROM t_sales)
    FROM agg a;
END;
$$;

-- ── Cheque RPCs ───────────────────────────────────────────────────────────────

-- fn_cash_cheque: direct cash from received OR deposited (no mandatory deposit step)
CREATE OR REPLACE FUNCTION fn_cash_cheque(
    p_cheque_id          uuid,
    p_cashed_date        date,
    p_cashed_amount      numeric,
    p_payment_account_id uuid,
    p_bank_ref           text    DEFAULT NULL,
    p_notes              text    DEFAULT NULL,
    p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cheque cheques%ROWTYPE;
    v_txn_no text;
    v_seq    bigint;
    v_txn_id uuid;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'cheque_not_found'; END IF;
    IF v_cheque.status NOT IN ('received','deposited') THEN
        RAISE EXCEPTION 'cheque_already_processed: status=%', v_cheque.status;
    END IF;
    IF v_cheque.collection_txn_id IS NOT NULL THEN
        RAISE EXCEPTION 'collection_already_exists';
    END IF;

    SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no,'-',3) AS bigint)),0) + 1
      INTO v_seq FROM transactions
     WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_cashed_date,'YYYYMMDD') || '-%';
    v_txn_no := 'TXN-' || TO_CHAR(p_cashed_date,'YYYYMMDD') || '-' || LPAD(v_seq::text,4,'0');

    INSERT INTO transactions (
        txn_no, entry_date, entry_type, party_id, amount_input,
        payment_account_id, reference, description, created_by, created_at
    ) VALUES (
        v_txn_no, p_cashed_date, 'customer_collection', v_cheque.party_id,
        p_cashed_amount, p_payment_account_id,
        'CHQ-' || v_cheque.cheque_no,
        COALESCE(p_notes, 'চেক ক্যাশ — ' || v_cheque.cheque_no || ' (' || v_cheque.bank_name || ')'),
        p_performed_by, NOW()
    ) RETURNING id INTO v_txn_id;

    UPDATE cheques SET
        status = 'cleared', cleared_date = p_cashed_date,
        collection_txn_id = v_txn_id,
        updated_by = p_performed_by, updated_at = NOW()
    WHERE id = p_cheque_id;

    INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
    VALUES (p_cheque_id, v_cheque.status, 'cleared',
        COALESCE(p_notes, 'চেক ক্যাশ · ' || v_txn_no)
            || COALESCE(' · ব্যাংক রেফ: ' || p_bank_ref, ''),
        p_performed_by);

    RETURN v_txn_id;
END;
$$;

-- fn_clear_cheque: backward-compatible alias for fn_cash_cheque
CREATE OR REPLACE FUNCTION fn_clear_cheque(
    p_cheque_id          uuid,
    p_cleared_date       date,
    p_cleared_amount     numeric,
    p_payment_account_id uuid,
    p_bank_ref           text  DEFAULT NULL,
    p_notes              text  DEFAULT NULL,
    p_performed_by       uuid  DEFAULT NULL
)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    SELECT fn_cash_cheque(p_cheque_id, p_cleared_date, p_cleared_amount,
                          p_payment_account_id, p_bank_ref, p_notes, p_performed_by);
$$;

-- fn_bounce_cheque: record a returned/bounced cheque
CREATE OR REPLACE FUNCTION fn_bounce_cheque(
    p_cheque_id    uuid,
    p_return_date  date,
    p_reason       text DEFAULT NULL,
    p_performed_by uuid DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_cheque cheques%ROWTYPE;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'cheque_not_found'; END IF;
    IF v_cheque.status NOT IN ('received','deposited') THEN
        RAISE EXCEPTION 'cheque_not_cashable: status=%', v_cheque.status;
    END IF;
    UPDATE cheques SET status = 'bounced', updated_by = p_performed_by, updated_at = NOW()
     WHERE id = p_cheque_id;
    INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
    VALUES (p_cheque_id, v_cheque.status, 'bounced',
            COALESCE(p_reason, 'বাউন্স হয়েছে') || ' · ' || p_return_date::text,
            p_performed_by);
END;
$$;

-- fn_recover_cheque_cash: partial/full cash recovery on bounced cheque
CREATE OR REPLACE FUNCTION fn_recover_cheque_cash(
    p_cheque_id          uuid,
    p_recovery_date      date,
    p_amount             numeric,
    p_payment_account_id uuid,
    p_payment_method     text    DEFAULT 'cash',
    p_note               text    DEFAULT NULL,
    p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cheque     cheques%ROWTYPE;
    v_txn_no     text;
    v_seq        bigint;
    v_txn_id     uuid;
    v_rec_id     uuid;
    v_recovered  numeric;
BEGIN
    SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'cheque_not_found'; END IF;
    IF v_cheque.status != 'bounced' THEN
        RAISE EXCEPTION 'cheque_not_bounced: status=%', v_cheque.status;
    END IF;

    SELECT COALESCE(SUM(amount),0) INTO v_recovered
      FROM cheque_recoveries WHERE cheque_id = p_cheque_id;

    IF v_recovered + p_amount > v_cheque.amount THEN
        RAISE EXCEPTION 'recovery_exceeds_cheque_amount';
    END IF;

    SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no,'-',3) AS bigint)),0) + 1
      INTO v_seq FROM transactions
     WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_recovery_date,'YYYYMMDD') || '-%';
    v_txn_no := 'TXN-' || TO_CHAR(p_recovery_date,'YYYYMMDD') || '-' || LPAD(v_seq::text,4,'0');

    INSERT INTO transactions (
        txn_no, entry_date, entry_type, party_id, amount_input,
        payment_account_id, reference, description, created_by, created_at
    ) VALUES (
        v_txn_no, p_recovery_date, 'customer_collection', v_cheque.party_id,
        p_amount, p_payment_account_id,
        'CHQ-REC-' || v_cheque.cheque_no,
        COALESCE(p_note, 'বাউন্স চেক রিকভারি — ' || v_cheque.cheque_no),
        p_performed_by, NOW()
    ) RETURNING id INTO v_txn_id;

    INSERT INTO cheque_recoveries
        (cheque_id, recovery_date, amount, payment_method, txn_id, note, created_by)
    VALUES (p_cheque_id, p_recovery_date, p_amount, p_payment_method,
            v_txn_id, p_note, p_performed_by)
    RETURNING id INTO v_rec_id;

    INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
    VALUES (p_cheque_id, 'bounced', 'bounced',
            'রিকভারি: ' || p_amount::text || ' টাকা · ' || v_txn_no, p_performed_by);

    -- Auto-mark cleared if fully recovered
    IF v_recovered + p_amount >= v_cheque.amount THEN
        UPDATE cheques SET status = 'cleared', cleared_date = p_recovery_date,
            collection_txn_id = v_txn_id, updated_by = p_performed_by, updated_at = NOW()
        WHERE id = p_cheque_id;
        INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
        VALUES (p_cheque_id, 'bounced', 'cleared', 'সম্পূর্ণ রিকভারি · ' || v_txn_no, p_performed_by);
    END IF;

    RETURN v_rec_id;
END;
$$;

-- ── Grants on functions ───────────────────────────────────────────────────────
GRANT EXECUTE ON FUNCTION fn_today_dhaka()                                 TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_active(uuid)                               TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_admin(uuid)                                TO authenticated;
GRANT EXECUTE ON FUNCTION fn_is_super_admin(uuid)                          TO authenticated;
GRANT EXECUTE ON FUNCTION fn_can_backdate(uuid)                            TO authenticated;
GRANT EXECUTE ON FUNCTION fn_has_permission(uuid, text, text)              TO authenticated;
GRANT EXECUTE ON FUNCTION fn_has_grant(uuid, text)                         TO authenticated;
GRANT EXECUTE ON FUNCTION approve_user_by_admin(uuid, text, jsonb, uuid)   TO authenticated;
GRANT EXECUTE ON FUNCTION get_profiles_for_admin()                         TO authenticated;
GRANT EXECUTE ON FUNCTION get_permissions_for_admin(uuid[])                TO authenticated;
GRANT EXECUTE ON FUNCTION get_grants_for_user(uuid)                        TO authenticated;
GRANT EXECUTE ON FUNCTION set_user_grants(uuid, text[])                    TO authenticated;
GRANT EXECUTE ON FUNCTION submit_for_approval(uuid)                        TO authenticated;
GRANT EXECUTE ON FUNCTION approve_transaction(uuid, text)                  TO authenticated;
GRANT EXECUTE ON FUNCTION reject_transaction(uuid, text)                   TO authenticated;
GRANT EXECUTE ON FUNCTION return_for_correction(uuid, text)                TO authenticated;
GRANT EXECUTE ON FUNCTION fn_generate_smart_notifications()                TO authenticated;
GRANT EXECUTE ON FUNCTION fn_market_daily(date)                            TO authenticated;
GRANT EXECUTE ON FUNCTION fn_cash_cheque(uuid,date,numeric,uuid,text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_clear_cheque(uuid,date,numeric,uuid,text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION fn_bounce_cheque(uuid,date,text,uuid)            TO authenticated;
GRANT EXECUTE ON FUNCTION fn_recover_cheque_cash(uuid,date,numeric,uuid,text,text,uuid) TO authenticated;

-- ── soft_delete_transaction ───────────────────────────────────────────────────
-- SECURITY DEFINER — bypasses RLS UPDATE restrictions entirely.
-- Only super_admin can call. Idempotent. Writes immutable audit record.
-- =============================================================================
CREATE OR REPLACE FUNCTION soft_delete_transaction(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn_no     text;
  v_is_deleted bool;
BEGIN
  IF NOT fn_is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র সুপার অ্যাডমিন এন্ট্রি মুছতে পারবেন।';
  END IF;

  SELECT txn_no, is_deleted INTO v_txn_no, v_is_deleted
    FROM transactions WHERE id = p_txn_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'এন্ট্রি পাওয়া যায়নি: %', p_txn_id;
  END IF;

  -- Idempotent: already deleted → no-op
  IF v_is_deleted THEN RETURN; END IF;

  UPDATE transactions
     SET is_deleted = true,
         deleted_by = auth.uid(),
         deleted_at = now(),
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (auth.uid(), 'soft_delete_txn', 'transactions', p_txn_id,
    jsonb_build_object('is_deleted', true, 'txn_no', v_txn_no),
    v_txn_no || ' সুপার অ্যাডমিন কর্তৃক মুছে ফেলা হয়েছে');
END;
$$;

GRANT EXECUTE ON FUNCTION soft_delete_transaction(uuid) TO authenticated;
