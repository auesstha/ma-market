-- 021_sales_approval.sql
-- Sales entries submitted by staff go to 'pending_approval'.
-- Admin and Super Admin can approve/reject.
-- Admin-submitted or Super-Admin-submitted sales post directly (no queue).
-- Also fixes fn_get_my_sales_operational to derive approval_status from
-- transactions.status instead of rate_status.

-- ─────────────────────────────────────────────────────────
-- 1. Helper: is the caller an admin or super_admin?
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_is_admin_or_super(uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = uid AND role IN ('super_admin','admin') AND status = 'active'
  )
$$;

GRANT EXECUTE ON FUNCTION fn_is_admin_or_super(uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────
-- 2. approve_transaction — allow admin + super_admin
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION approve_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_admin_or_super(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন লেনদেন অনুমোদন করতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে অনুমোদন করা যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions
       SET status = 'posted', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals
           (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'approve', p_note);
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'approve_transaction', 'transactions', p_txn_id,
            jsonb_build_object('status','posted','previous_status',v_status),
            COALESCE(p_note,'অ্যাডমিন কর্তৃক অনুমোদিত'));
END;
$$;

GRANT EXECUTE ON FUNCTION approve_transaction(uuid, text) TO authenticated;

-- ─────────────────────────────────────────────────────────
-- 3. reject_transaction — allow admin + super_admin
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION reject_transaction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_admin_or_super(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন লেনদেন প্রত্যাখ্যান করতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে প্রত্যাখ্যান করা যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions
       SET status = 'cancelled', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals
           (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'reject', p_note);
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'reject_transaction', 'transactions', p_txn_id,
            jsonb_build_object('status','cancelled','previous_status',v_status),
            COALESCE(p_note,'অ্যাডমিন কর্তৃক প্রত্যাখ্যাত'));
END;
$$;

GRANT EXECUTE ON FUNCTION reject_transaction(uuid, text) TO authenticated;

-- ─────────────────────────────────────────────────────────
-- 4. return_for_correction — allow admin + super_admin
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION return_for_correction(p_txn_id uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
DECLARE
    v_status     text;
    v_created_by uuid;
BEGIN
    IF NOT fn_is_admin_or_super(auth.uid()) THEN
        RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন সংশোধনের জন্য ফেরত পাঠাতে পারবেন।';
    END IF;
    SELECT status, created_by INTO v_status, v_created_by
      FROM transactions WHERE id = p_txn_id AND is_deleted = false;
    IF NOT FOUND THEN RAISE EXCEPTION 'লেনদেন পাওয়া যায়নি: %', p_txn_id; END IF;
    IF v_status NOT IN ('draft','pending_approval') THEN
        RAISE EXCEPTION 'এই স্ট্যাটাস থেকে ফেরত পাঠানো যাচ্ছে না: %', v_status;
    END IF;
    UPDATE transactions
       SET status = 'draft', updated_by = auth.uid(), updated_at = now()
     WHERE id = p_txn_id;
    INSERT INTO transaction_approvals
           (transaction_id, submitted_by, reviewed_by, reviewed_at, action, note)
    VALUES (p_txn_id, v_created_by, auth.uid(), now(), 'return', p_note);
    INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
    VALUES (auth.uid(), 'return_for_correction', 'transactions', p_txn_id,
            jsonb_build_object('status','draft','previous_status',v_status),
            COALESCE(p_note,'সংশোধনের জন্য ফেরত পাঠানো হয়েছে'));
END;
$$;

GRANT EXECUTE ON FUNCTION return_for_correction(uuid, text) TO authenticated;

-- ─────────────────────────────────────────────────────────
-- 5. fn_save_sale_group — staff sales → pending_approval
--    admin/super_admin sales → posted directly
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_save_sale_group(
    p_party_id           uuid,
    p_sale_date          date,
    p_lines              jsonb,
    p_payment_account_id uuid    DEFAULT NULL,
    p_received_amount    numeric DEFAULT 0,
    p_description        text    DEFAULT NULL,
    p_idempotency_key    text    DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_seq           bigint;
    v_invoice_ref   text;
    v_group_id      uuid    := gen_random_uuid();
    v_line          jsonb;
    v_product_id    uuid;
    v_qty_kg        numeric;
    v_rate          numeric;
    v_discount      numeric;
    v_amount        numeric;
    v_rate_status   text;
    v_txn_no        text;
    v_txn_seq       bigint;
    v_txn_id        uuid;
    v_line_num      int     := 0;
    v_valid_lines   int     := 0;
    v_sale_status   text;
BEGIN
    -- Determine status: staff → pending_approval, admin/super_admin → posted
    IF fn_is_admin_or_super(auth.uid()) THEN
        v_sale_status := 'posted';
    ELSE
        v_sale_status := 'pending_approval';
    END IF;

    -- Idempotency guard
    IF p_idempotency_key IS NOT NULL THEN
        SELECT reference INTO v_invoice_ref
        FROM transactions
        WHERE description LIKE '%' || p_idempotency_key
          AND entry_type = 'sale'
          AND is_deleted = false
        LIMIT 1;
        IF FOUND AND v_invoice_ref IS NOT NULL THEN
            RETURN v_invoice_ref;
        END IF;
    END IF;

    -- Validate party
    IF NOT EXISTS (
        SELECT 1 FROM parties WHERE id = p_party_id AND type = 'customer' AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'invalid_party';
    END IF;

    -- Validate at least one line with qty > 0
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
        IF COALESCE((v_line->>'qty_kg')::numeric, 0) > 0 THEN
            v_valid_lines := v_valid_lines + 1;
        END IF;
    END LOOP;
    IF v_valid_lines = 0 THEN
        RAISE EXCEPTION 'no_valid_lines';
    END IF;

    -- Generate invoice reference: SALE-YYYYMMDD-NNNN
    SELECT COALESCE(MAX(CAST(SPLIT_PART(reference, '-', 3) AS bigint)), 0) + 1
      INTO v_seq
      FROM transactions
     WHERE reference LIKE 'SALE-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-%';

    v_invoice_ref := 'SALE-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

    -- Insert each valid sale line
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
        v_qty_kg   := COALESCE((v_line->>'qty_kg')::numeric, 0);
        IF v_qty_kg <= 0 THEN CONTINUE; END IF;

        v_line_num   := v_line_num + 1;
        v_product_id := (v_line->>'product_id')::uuid;
        v_rate       := (v_line->>'rate')::numeric;
        v_discount   := COALESCE((v_line->>'discount')::numeric, 0);

        IF NOT EXISTS (SELECT 1 FROM products WHERE id = v_product_id AND status = 'active') THEN
            RAISE EXCEPTION 'invalid_product';
        END IF;

        IF v_rate IS NOT NULL AND v_rate > 0 THEN
            v_rate_status := 'confirmed';
            v_amount      := v_qty_kg * v_rate - v_discount;
        ELSE
            v_rate_status := 'pending';
            v_amount      := NULL;
            v_rate        := NULL;
            v_discount    := 0;
        END IF;

        SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no, '-', 3) AS bigint)), 0) + 1
          INTO v_txn_seq
          FROM transactions
         WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-%';

        v_txn_no := 'TXN-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-' || LPAD(v_txn_seq::text, 4, '0');

        INSERT INTO transactions (
            txn_no, entry_date, entry_type, status,
            party_id, product_id,
            qty_out_kg, rate, amount_input, discount,
            rate_status, reference, description,
            sale_group_id, is_group_master,
            is_deleted, created_by, created_at, updated_at
        ) VALUES (
            v_txn_no, p_sale_date, 'sale', v_sale_status,
            p_party_id, v_product_id,
            v_qty_kg, v_rate, v_amount, v_discount,
            v_rate_status,
            v_invoice_ref,
            COALESCE(p_description, 'বিক্রয়') || CASE WHEN p_idempotency_key IS NOT NULL THEN ' ' || p_idempotency_key ELSE '' END,
            v_group_id, (v_line_num = 1),
            false, auth.uid(), NOW(), NOW()
        )
        RETURNING id INTO v_txn_id;

        -- Update shop-specific rate on confirmed lines (posted only)
        IF v_rate_status = 'confirmed' AND v_sale_status = 'posted' THEN
            INSERT INTO shop_product_rates (party_id, product_id, rate, source_txn_id, finalized_by, finalized_at)
            VALUES (p_party_id, v_product_id, v_rate, v_txn_id, auth.uid(), NOW())
            ON CONFLICT (party_id, product_id)
            DO UPDATE SET
                rate          = EXCLUDED.rate,
                source_txn_id = EXCLUDED.source_txn_id,
                finalized_by  = EXCLUDED.finalized_by,
                finalized_at  = EXCLUDED.finalized_at;
        END IF;
    END LOOP;

    -- Insert collection if requested (always posted — cash in hand is immediate)
    IF p_received_amount > 0 AND p_payment_account_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM payment_accounts WHERE id = p_payment_account_id AND status = 'active') THEN
            RAISE EXCEPTION 'invalid_payment_account';
        END IF;

        SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no, '-', 3) AS bigint)), 0) + 1
          INTO v_txn_seq
          FROM transactions
         WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-%';

        v_txn_no := 'TXN-' || TO_CHAR(p_sale_date, 'YYYYMMDD') || '-' || LPAD(v_txn_seq::text, 4, '0');

        INSERT INTO transactions (
            txn_no, entry_date, entry_type, status,
            party_id, amount_input, payment_account_id,
            rate_status, reference, description,
            sale_group_id, is_group_master,
            is_deleted, created_by, created_at, updated_at
        ) VALUES (
            v_txn_no, p_sale_date, 'customer_collection', 'posted',
            p_party_id, p_received_amount, p_payment_account_id,
            'confirmed', v_invoice_ref, 'বিক্রয়ের সাথে আদায়',
            v_group_id, false,
            false, auth.uid(), NOW(), NOW()
        );
    END IF;

    RETURN v_invoice_ref;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_save_sale_group(uuid, date, jsonb, uuid, numeric, text, text) TO authenticated;

-- ─────────────────────────────────────────────────────────
-- 6. fn_get_my_sales_operational — approval_status from
--    transactions.status (not rate_status)
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_get_my_sales_operational(
    p_limit     int     DEFAULT 50,
    p_offset    int     DEFAULT 0,
    p_date_from date    DEFAULT NULL,
    p_date_to   date    DEFAULT NULL,
    p_party_id  uuid    DEFAULT NULL,
    p_status    text    DEFAULT NULL
)
RETURNS TABLE (
    id                uuid,
    entry_date        date,
    reference         text,
    party_id          uuid,
    party_name        text,
    party_phone       text,
    party_address     text,
    product_id        uuid,
    product_name      text,
    product_code      text,
    product_size      text,
    product_type      text,
    qty_out_kg        numeric,
    bundle_count      integer,
    description       text,
    created_at        timestamptz,
    submission_status text,
    approval_status   text,
    can_edit          boolean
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
        'submitted'::text AS submission_status,
        CASE
            WHEN COALESCE(t.status, 'posted') = 'posted'    THEN 'approved'
            WHEN COALESCE(t.status, 'posted') = 'cancelled' THEN 'rejected'
            ELSE 'pending'
        END AS approval_status,
        (COALESCE(t.status, 'posted') = 'pending_approval')::boolean AS can_edit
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
             CASE
                 WHEN COALESCE(t.status, 'posted') = 'posted'    THEN 'approved'
                 WHEN COALESCE(t.status, 'posted') = 'cancelled' THEN 'rejected'
                 ELSE 'pending'
             END = p_status)
    ORDER BY t.created_at DESC
    LIMIT  p_limit
    OFFSET p_offset
$$;

GRANT EXECUTE ON FUNCTION fn_get_my_sales_operational TO authenticated;
