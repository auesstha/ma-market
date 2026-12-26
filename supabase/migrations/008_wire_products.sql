-- =============================================================================
-- 008_wire_products.sql
-- MA Market — Wire Product Master, Sale Groups, Shop Rates, Quick Sale Support
--
-- New objects:
--   • products: ADD category, display_order, is_favourite, default_rate
--   • transactions: ADD sale_group_id, is_group_master
--   • shop_product_rates — per-shop last confirmed rate per product
--   • v_pending_rate_lines — pending-rate sale lines with product/shop detail
--   • fn_save_sale_group — atomic multi-line sale RPC
--   • fn_finalize_sale_line_rate — confirm rate on a pending line
--   • Seed: 30 market wire products
-- =============================================================================

-- =============================================================================
-- STEP 1 — Extend products table
-- =============================================================================

-- Wire category: hot_dip | electro | ms_wire | special
-- NULL = factory product (not shown in market quick-sale UI)
ALTER TABLE products
    ADD COLUMN IF NOT EXISTS category     text,
    ADD COLUMN IF NOT EXISTS display_order int     NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS is_favourite  bool    NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS default_rate  numeric NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category) WHERE category IS NOT NULL;

-- =============================================================================
-- STEP 2 — Extend transactions table for sale groups
-- =============================================================================

-- sale_group_id: groups all lines of one multi-product invoice
-- is_group_master: true on the first/display line of the group
ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS sale_group_id    uuid,
    ADD COLUMN IF NOT EXISTS is_group_master  bool NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_txn_sale_group ON transactions(sale_group_id)
    WHERE sale_group_id IS NOT NULL;

-- =============================================================================
-- STEP 3 — Shop-specific product rates
-- Tracks last confirmed selling rate per shop + product combination.
-- Updated automatically by fn_save_sale_group and fn_finalize_sale_line_rate.
-- =============================================================================

CREATE TABLE IF NOT EXISTS shop_product_rates (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id      uuid NOT NULL REFERENCES parties(id),
    product_id    uuid NOT NULL REFERENCES products(id),
    rate          numeric NOT NULL,
    source_txn_id uuid REFERENCES transactions(id),
    finalized_by  uuid REFERENCES profiles(id),
    finalized_at  timestamptz NOT NULL DEFAULT now(),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (party_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_shop_rates_party   ON shop_product_rates(party_id);
CREATE INDEX IF NOT EXISTS idx_shop_rates_product ON shop_product_rates(product_id);

-- RLS
ALTER TABLE shop_product_rates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "shop_rates_select" ON shop_product_rates
    FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

CREATE POLICY "shop_rates_insert" ON shop_product_rates
    FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'customers', 'create'));

CREATE POLICY "shop_rates_update" ON shop_product_rates
    FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()))
    WITH CHECK (fn_is_active(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON shop_product_rates TO authenticated;

-- =============================================================================
-- STEP 4 — Update existing GI Wire products to HOT DIP category
-- Renames "GI Wire 8" → "8 GI WIRE" etc. for market display.
-- Only affects the standard integer sizes (8-16), not the .5 sizes.
-- =============================================================================

UPDATE products SET
    category      = 'hot_dip',
    name          = size || ' GI WIRE',
    display_order = CAST(size AS numeric)
WHERE code IN ('GI-08','GI-09','GI-10','GI-11','GI-12','GI-13','GI-14','GI-15','GI-16')
  AND category IS NULL;

-- Keep the .5 sizes as factory products (category stays NULL)

-- =============================================================================
-- STEP 5 — Update existing Black Wire products to MS WIRE category
-- Renames "Black Wire 10" → "10 MS WIRE" etc.
-- =============================================================================

UPDATE products SET
    category      = 'ms_wire',
    name          = size || ' MS WIRE',
    display_order = CAST(size AS numeric)
WHERE code IN ('BW-08','BW-09','BW-10','BW-11','BW-12','BW-13','BW-14','BW-15','BW-16')
  AND category IS NULL;

-- =============================================================================
-- STEP 6 — Insert missing MS WIRE sizes 8 and 9
-- (BW-08 and BW-09 do not exist in original seed)
-- =============================================================================

INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate,
                      coating_kg_per_1000, status, category, display_order)
VALUES
    ('BW-08', '8 MS WIRE',  'black_wire', '8',  'KG', 0, 0, 0, 'active', 'ms_wire', 8),
    ('BW-09', '9 MS WIRE',  'black_wire', '9',  'KG', 0, 0, 0, 'active', 'ms_wire', 9)
ON CONFLICT (code) DO UPDATE SET
    category      = EXCLUDED.category,
    name          = EXCLUDED.name,
    display_order = EXCLUDED.display_order;

-- =============================================================================
-- STEP 7 — Insert ELECTRO WIRE products (EL-08 through EL-16)
-- New product category: electro galvanized wire
-- Using type = 'gi_wire' as closest existing type until type enum is extended
-- =============================================================================

INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate,
                      coating_kg_per_1000, status, category, display_order)
VALUES
    ('EL-08', '8 ELECTRO WIRE',  'gi_wire', '8',  'KG', 0, 0, 0, 'active', 'electro', 8),
    ('EL-09', '9 ELECTRO WIRE',  'gi_wire', '9',  'KG', 0, 0, 0, 'active', 'electro', 9),
    ('EL-10', '10 ELECTRO WIRE', 'gi_wire', '10', 'KG', 0, 0, 0, 'active', 'electro', 10),
    ('EL-11', '11 ELECTRO WIRE', 'gi_wire', '11', 'KG', 0, 0, 0, 'active', 'electro', 11),
    ('EL-12', '12 ELECTRO WIRE', 'gi_wire', '12', 'KG', 0, 0, 0, 'active', 'electro', 12),
    ('EL-13', '13 ELECTRO WIRE', 'gi_wire', '13', 'KG', 0, 0, 0, 'active', 'electro', 13),
    ('EL-14', '14 ELECTRO WIRE', 'gi_wire', '14', 'KG', 0, 0, 0, 'active', 'electro', 14),
    ('EL-15', '15 ELECTRO WIRE', 'gi_wire', '15', 'KG', 0, 0, 0, 'active', 'electro', 15),
    ('EL-16', '16 ELECTRO WIRE', 'gi_wire', '16', 'KG', 0, 0, 0, 'active', 'electro', 16)
ON CONFLICT (code) DO UPDATE SET
    category      = EXCLUDED.category,
    name          = EXCLUDED.name,
    display_order = EXCLUDED.display_order;

-- =============================================================================
-- STEP 8 — Insert SPECIAL WIRE products (22, 24, 25)
-- Category kept as 'special' — owner to confirm exact material/coating later.
-- Using type = 'gi_wire' as placeholder (configurable, not assumed GI/ELECTRO/MS).
-- =============================================================================

INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate,
                      coating_kg_per_1000, status, category, display_order)
VALUES
    ('SP-22', '22 WIRE', 'gi_wire', '22', 'KG', 0, 0, 0, 'active', 'special', 22),
    ('SP-24', '24 WIRE', 'gi_wire', '24', 'KG', 0, 0, 0, 'active', 'special', 24),
    ('SP-25', '25 WIRE', 'gi_wire', '25', 'KG', 0, 0, 0, 'active', 'special', 25)
ON CONFLICT (code) DO UPDATE SET
    category      = EXCLUDED.category,
    name          = EXCLUDED.name,
    display_order = EXCLUDED.display_order;

-- =============================================================================
-- STEP 9 — v_pending_rate_lines
-- Pending-rate sale lines with full product/shop context.
-- Used by PendingRatesList and rate finalization flow.
-- =============================================================================

CREATE OR REPLACE VIEW v_pending_rate_lines AS
SELECT
    t.id,
    t.txn_no,
    t.sale_group_id,
    t.entry_date,
    t.party_id,
    pa.name                                             AS party_name,
    pa.phone                                            AS party_phone,
    t.product_id,
    pr.name                                             AS product_name,
    pr.code                                             AS product_code,
    pr.category                                         AS product_category,
    pr.size                                             AS wire_size,
    t.qty_out_kg,
    t.rate                                              AS estimated_rate,
    t.description,
    t.reference                                         AS invoice_ref,
    t.created_at,
    t.created_by,
    (CURRENT_DATE - t.entry_date)                       AS days_pending,
    -- How many other pending lines share the same invoice?
    (SELECT COUNT(*) FROM transactions t2
     WHERE t2.sale_group_id = t.sale_group_id
       AND t2.rate_status = 'pending'
       AND t2.is_deleted = false
       AND t2.id != t.id)                               AS sibling_pending_count,
    -- Default rate from product master
    pr.default_rate                                     AS product_default_rate,
    -- Last confirmed rate for same shop + same product
    spr.rate                                            AS last_shop_rate
FROM transactions t
JOIN parties  pa  ON pa.id  = t.party_id
JOIN products pr  ON pr.id  = t.product_id
LEFT JOIN shop_product_rates spr ON spr.party_id = t.party_id AND spr.product_id = t.product_id
WHERE t.entry_type   = 'sale'
  AND t.rate_status  = 'pending'
  AND t.is_deleted   = false;

GRANT SELECT ON v_pending_rate_lines TO authenticated;

-- =============================================================================
-- STEP 10 — fn_save_sale_group
-- Atomic multi-line sale creation RPC.
-- Creates one invoice with multiple product lines. Optionally records collection.
-- Lines parameter JSONB: [{product_id, qty_kg, rate, discount}]
-- rate = null means rate-pending delivery.
-- Returns the invoice reference string.
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_save_sale_group(
    p_party_id           uuid,
    p_sale_date          date,
    p_lines              jsonb,                 -- [{product_id, qty_kg, rate, discount}]
    p_payment_account_id uuid    DEFAULT NULL,  -- for simultaneous collection
    p_received_amount    numeric DEFAULT 0,
    p_description        text    DEFAULT NULL,
    p_idempotency_key    text    DEFAULT NULL   -- prevents duplicate on retry
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_seq         bigint;
    v_invoice_ref text;
    v_group_id    uuid    := gen_random_uuid();
    v_line        jsonb;
    v_product_id  uuid;
    v_qty_kg      numeric;
    v_rate        numeric;
    v_discount    numeric;
    v_amount      numeric;
    v_rate_status text;
    v_txn_no      text;
    v_txn_seq     bigint;
    v_txn_id      uuid;
    v_line_num    int     := 0;
    v_valid_lines int     := 0;
BEGIN
    -- Idempotency guard: if this key was already saved, return existing invoice ref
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

    -- Insert each valid line
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
        v_qty_kg   := COALESCE((v_line->>'qty_kg')::numeric, 0);
        IF v_qty_kg <= 0 THEN CONTINUE; END IF;

        v_line_num   := v_line_num + 1;
        v_product_id := (v_line->>'product_id')::uuid;
        v_rate       := (v_line->>'rate')::numeric;   -- NULL = pending
        v_discount   := COALESCE((v_line->>'discount')::numeric, 0);

        -- Validate product
        IF NOT EXISTS (SELECT 1 FROM products WHERE id = v_product_id AND status = 'active') THEN
            RAISE EXCEPTION 'invalid_product';
        END IF;

        -- Rate logic: null or 0 rate → pending
        IF v_rate IS NOT NULL AND v_rate > 0 THEN
            v_rate_status := 'confirmed';
            v_amount      := v_qty_kg * v_rate - v_discount;
        ELSE
            v_rate_status := 'pending';
            v_amount      := NULL;
            v_rate        := NULL;
            v_discount    := 0;
        END IF;

        -- Generate unique txn_no (sequential within this call, visible to self within txn)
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
            v_txn_no, p_sale_date, 'sale', 'posted',
            p_party_id, v_product_id,
            v_qty_kg, v_rate, v_amount, v_discount,
            v_rate_status,
            v_invoice_ref,
            COALESCE(p_description, 'বিক্রয়') || CASE WHEN p_idempotency_key IS NOT NULL THEN ' ' || p_idempotency_key ELSE '' END,
            v_group_id, (v_line_num = 1),
            false, auth.uid(), NOW(), NOW()
        )
        RETURNING id INTO v_txn_id;

        -- Update shop-specific rate on confirmed lines
        IF v_rate_status = 'confirmed' THEN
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

    -- Insert collection if requested
    IF p_received_amount > 0 AND p_payment_account_id IS NOT NULL THEN
        -- Validate payment account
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

-- =============================================================================
-- STEP 11 — fn_finalize_sale_line_rate
-- Confirms the rate on a single pending-rate sale line.
-- Updates amount_input, logs to rate_audit_log, upserts shop_product_rates.
-- Idempotency: calling twice with same rate is a no-op after first call.
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_finalize_sale_line_rate(
    p_txn_id  uuid,
    p_rate    numeric,
    p_reason  text DEFAULT NULL
)
RETURNS numeric   -- returns newly recognized amount
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_txn        transactions%ROWTYPE;
    v_new_amount numeric;
BEGIN
    SELECT * INTO v_txn FROM transactions WHERE id = p_txn_id FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'transaction_not_found';
    END IF;
    IF v_txn.entry_type != 'sale' THEN
        RAISE EXCEPTION 'not_a_sale';
    END IF;
    IF v_txn.is_deleted THEN
        RAISE EXCEPTION 'transaction_deleted';
    END IF;
    IF v_txn.rate_status = 'confirmed' THEN
        -- Idempotent: already confirmed, return existing amount
        RETURN COALESCE(v_txn.amount_input, v_txn.qty_out_kg * v_txn.rate);
    END IF;
    IF p_rate <= 0 THEN
        RAISE EXCEPTION 'invalid_rate: must be positive';
    END IF;

    v_new_amount := v_txn.qty_out_kg * p_rate - COALESCE(v_txn.discount, 0);

    -- Immutable rate audit record
    INSERT INTO rate_audit_log (
        txn_id, party_id, action,
        prev_rate, new_rate,
        prev_amount, new_amount,
        qty_kg, reason, performed_by
    ) VALUES (
        p_txn_id, v_txn.party_id, 'finalized',
        v_txn.rate, p_rate,
        v_txn.amount_input, v_new_amount,
        v_txn.qty_out_kg, p_reason, auth.uid()
    );

    -- Update the transaction
    UPDATE transactions SET
        rate         = p_rate,
        amount_input = v_new_amount,
        rate_status  = 'confirmed',
        updated_by   = auth.uid(),
        updated_at   = NOW()
    WHERE id = p_txn_id;

    -- Upsert shop-specific rate
    INSERT INTO shop_product_rates (party_id, product_id, rate, source_txn_id, finalized_by, finalized_at)
    VALUES (v_txn.party_id, v_txn.product_id, p_rate, p_txn_id, auth.uid(), NOW())
    ON CONFLICT (party_id, product_id)
    DO UPDATE SET
        rate          = EXCLUDED.rate,
        source_txn_id = EXCLUDED.source_txn_id,
        finalized_by  = EXCLUDED.finalized_by,
        finalized_at  = EXCLUDED.finalized_at;

    RETURN v_new_amount;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_finalize_sale_line_rate(uuid, numeric, text) TO authenticated;

-- =============================================================================
-- STEP 12 — fn_get_suggested_rate
-- Returns the best available selling rate for a shop + product combination.
-- Priority: shop_product_rates → product default_rate → 0
-- Also returns the source for display on the UI.
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_get_suggested_rate(
    p_party_id   uuid,
    p_product_id uuid
)
RETURNS TABLE (suggested_rate numeric, rate_source text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_shop_rate    numeric;
    v_default_rate numeric;
BEGIN
    -- 1. Last confirmed shop-specific rate
    SELECT rate INTO v_shop_rate
    FROM shop_product_rates
    WHERE party_id = p_party_id AND product_id = p_product_id;

    IF FOUND AND v_shop_rate > 0 THEN
        RETURN QUERY SELECT v_shop_rate, 'shop_last'::text;
        RETURN;
    END IF;

    -- 2. Product default rate
    SELECT pr.default_rate INTO v_default_rate
    FROM products pr WHERE pr.id = p_product_id;

    IF FOUND AND v_default_rate > 0 THEN
        RETURN QUERY SELECT v_default_rate, 'product_default'::text;
        RETURN;
    END IF;

    -- 3. No rate available
    RETURN QUERY SELECT 0::numeric, 'none'::text;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_get_suggested_rate(uuid, uuid) TO authenticated;

-- =============================================================================
-- STEP 13 — Performance indexes for new columns
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_txn_sale_group_rate
    ON transactions(sale_group_id, rate_status)
    WHERE sale_group_id IS NOT NULL AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_txn_pending_party
    ON transactions(party_id, entry_date DESC)
    WHERE rate_status = 'pending' AND is_deleted = false;
