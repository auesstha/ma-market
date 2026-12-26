-- =============================================================================
-- Migration 011: sales_returns, sales_return_items,
--                purchase_returns, purchase_return_items
-- =============================================================================

-- ── sales_returns ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales_returns (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    return_no         text        UNIQUE NOT NULL,
    return_date       date        NOT NULL,
    customer_id       uuid        REFERENCES parties(id),
    original_txn_id   uuid        REFERENCES transactions(id),
    original_txn_no   text,
    return_reason     text        NOT NULL,
    remarks           text,
    total_qty_kg      numeric     NOT NULL DEFAULT 0,
    total_value       numeric     NOT NULL DEFAULT 0,
    settlement_method text        NOT NULL DEFAULT 'reduce_receivable',
    cashbook_txn_id   uuid        REFERENCES transactions(id),
    status            text        NOT NULL DEFAULT 'completed'
                                  CHECK (status IN ('requested','transit','received','inspected',
                                                    'approved','financially_adjusted','completed',
                                                    'rejected','cancelled')),
    created_by        uuid        REFERENCES profiles(id) NOT NULL,
    created_at        timestamptz DEFAULT now(),
    updated_at        timestamptz DEFAULT now()
);

-- ── sales_return_items ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales_return_items (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    return_id         uuid        NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
    product_id        uuid        REFERENCES products(id),
    return_qty_kg     numeric     NOT NULL DEFAULT 0,
    hontor_count      integer     DEFAULT 0,
    hontor_weight_kg  numeric     DEFAULT 50,
    loose_kg          numeric     DEFAULT 0,
    original_rate     numeric,
    return_value      numeric     DEFAULT 0,
    good_qty_kg       numeric     DEFAULT 0,
    rework_qty_kg     numeric     DEFAULT 0,
    damaged_qty_kg    numeric     DEFAULT 0,
    scrap_qty_kg      numeric     DEFAULT 0,
    inspection_qty_kg numeric     DEFAULT 0,
    created_at        timestamptz DEFAULT now()
);

-- ── purchase_returns ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchase_returns (
    id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    return_no         text        UNIQUE NOT NULL,
    return_date       date        NOT NULL,
    supplier_id       uuid        REFERENCES parties(id),
    original_txn_id   uuid        REFERENCES transactions(id),
    original_txn_no   text,
    return_reason     text        NOT NULL,
    remarks           text,
    total_qty_kg      numeric     NOT NULL DEFAULT 0,
    total_value       numeric     NOT NULL DEFAULT 0,
    settlement_method text        NOT NULL DEFAULT 'reduce_payable',
    cashbook_txn_id   uuid        REFERENCES transactions(id),
    status            text        NOT NULL DEFAULT 'completed'
                                  CHECK (status IN ('requested','transit','received','inspected',
                                                    'approved','financially_adjusted','completed',
                                                    'rejected','cancelled')),
    created_by        uuid        REFERENCES profiles(id) NOT NULL,
    created_at        timestamptz DEFAULT now(),
    updated_at        timestamptz DEFAULT now()
);

-- ── purchase_return_items ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS purchase_return_items (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    return_id     uuid        NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
    product_id    uuid        REFERENCES products(id),
    material_id   uuid        REFERENCES materials(id),
    return_qty_kg numeric     NOT NULL DEFAULT 0,
    original_rate numeric,
    return_value  numeric     DEFAULT 0,
    created_at    timestamptz DEFAULT now()
);

-- ── updated_at triggers ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION trg_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

DROP TRIGGER IF EXISTS set_updated_at ON sales_returns;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON sales_returns
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON purchase_returns;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON purchase_returns
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE sales_returns         ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_return_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_returns      ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_return_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "sr_select"  ON sales_returns         FOR SELECT TO authenticated USING (true);
CREATE POLICY "sr_insert"  ON sales_returns         FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "sr_update"  ON sales_returns         FOR UPDATE TO authenticated USING (true);
CREATE POLICY "sri_select" ON sales_return_items    FOR SELECT TO authenticated USING (true);
CREATE POLICY "sri_insert" ON sales_return_items    FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "pr_select"  ON purchase_returns      FOR SELECT TO authenticated USING (true);
CREATE POLICY "pr_insert"  ON purchase_returns      FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "pr_update"  ON purchase_returns      FOR UPDATE TO authenticated USING (true);
CREATE POLICY "pri_select" ON purchase_return_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "pri_insert" ON purchase_return_items FOR INSERT TO authenticated WITH CHECK (true);

-- ── Grants ────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE ON sales_returns         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON sales_return_items    TO authenticated;
GRANT SELECT, INSERT, UPDATE ON purchase_returns      TO authenticated;
GRANT SELECT, INSERT, UPDATE ON purchase_return_items TO authenticated;
