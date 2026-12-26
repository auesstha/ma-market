-- =============================================================================
-- 007_market_features.sql
-- MA Market — Advanced Features: Indexes, Balance Confirmations, Daily Closings
--
-- New objects:
--   • Performance indexes for frequent query patterns
--   • balance_confirmations — shop balance snapshots confirmed by customer
--   • daily_closings — per-day reviewed/locked records
--   • v_shop_cheques — cheque summary per shop
--   • Updated v_shop_outstanding incorporating cheque data
-- =============================================================================

-- =============================================================================
-- PERFORMANCE INDEXES
-- (All are IF NOT EXISTS — safe to run multiple times)
-- =============================================================================

-- transactions: core market queries
CREATE INDEX IF NOT EXISTS idx_txn_party_date
    ON transactions(party_id, entry_date DESC)
    WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_txn_date_type
    ON transactions(entry_date DESC, entry_type)
    WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_txn_type_party
    ON transactions(entry_type, party_id)
    WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_txn_rate_pending
    ON transactions(rate_status, entry_date DESC)
    WHERE rate_status = 'pending' AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_txn_status_pending
    ON transactions(status)
    WHERE status IN ('pending_approval', 'draft') AND is_deleted = false;

-- cheques: common filter patterns
CREATE INDEX IF NOT EXISTS idx_cheques_party_status
    ON cheques(party_id, status)
    WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_cheques_cheque_date_status
    ON cheques(cheque_date, status)
    WHERE is_deleted = false;

-- parties: search by name + type
CREATE INDEX IF NOT EXISTS idx_parties_type_status
    ON parties(type, status);

-- market_orders: active orders per party
CREATE INDEX IF NOT EXISTS idx_market_orders_party_status
    ON market_orders(party_id, status)
    WHERE is_deleted = false;

-- =============================================================================
-- BALANCE CONFIRMATIONS
-- Shop balance snapshot confirmed/disputed by the customer.
-- Does not change financial balances — purely a confirmation record.
-- =============================================================================
CREATE TABLE IF NOT EXISTS balance_confirmations (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id             uuid NOT NULL REFERENCES parties(id),
    confirmation_date    date NOT NULL,
    -- System-computed balance at time of confirmation (must match canonical ledger)
    system_balance       numeric NOT NULL,
    -- Cheque amounts kept separately — not counted in outstanding
    pending_cheque_total numeric NOT NULL DEFAULT 0,
    bounced_cheque_total numeric NOT NULL DEFAULT 0,
    -- Customer response
    status               text NOT NULL DEFAULT 'confirmed'
                             CHECK (status IN ('confirmed','disputed','pending_response')),
    customer_comment     text,
    dispute_note         text,
    -- Who confirmed it
    confirmed_by         uuid NOT NULL REFERENCES profiles(id),
    confirmed_at         timestamptz NOT NULL DEFAULT now(),
    -- Evidence
    signature_url        text,
    document_url         text,
    -- Audit
    created_by           uuid REFERENCES profiles(id),
    created_at           timestamptz DEFAULT now(),
    updated_at           timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bal_conf_party_date
    ON balance_confirmations(party_id, confirmation_date DESC);

CREATE OR REPLACE TRIGGER trg_bal_conf_updated_at
    BEFORE UPDATE ON balance_confirmations
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- RLS
ALTER TABLE balance_confirmations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "bal_conf_select" ON balance_confirmations
    FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

CREATE POLICY "bal_conf_insert" ON balance_confirmations
    FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'customers', 'create'));

CREATE POLICY "bal_conf_update" ON balance_confirmations
    FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON balance_confirmations TO authenticated;

-- =============================================================================
-- DAILY CLOSINGS
-- Per-business-date reviewed/locked record. Lightweight — no full accounting close.
-- =============================================================================
CREATE TABLE IF NOT EXISTS daily_closings (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    closing_date            date NOT NULL UNIQUE,
    -- Summary snapshot at time of closing
    total_sales             numeric NOT NULL DEFAULT 0,
    total_collections       numeric NOT NULL DEFAULT 0,
    total_discounts         numeric NOT NULL DEFAULT 0,
    total_returns           numeric NOT NULL DEFAULT 0,
    cheques_received        numeric NOT NULL DEFAULT 0,
    cheques_cashed          numeric NOT NULL DEFAULT 0,
    net_balance_movement    numeric NOT NULL DEFAULT 0,
    closing_receivables     numeric NOT NULL DEFAULT 0,
    -- Status
    status                  text NOT NULL DEFAULT 'reviewed'
                                CHECK (status IN ('reviewed','locked','unlocked')),
    reviewed_by             uuid NOT NULL REFERENCES profiles(id),
    reviewed_at             timestamptz NOT NULL DEFAULT now(),
    locked_by               uuid REFERENCES profiles(id),
    locked_at               timestamptz,
    lock_note               text,
    -- Unlock history (array of JSONB events: {unlocked_by, unlocked_at, reason})
    unlock_history          jsonb DEFAULT '[]'::jsonb,
    unresolved_issues       integer DEFAULT 0,
    notes                   text,
    created_at              timestamptz DEFAULT now(),
    updated_at              timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_daily_closings_date ON daily_closings(closing_date DESC);

CREATE OR REPLACE TRIGGER trg_daily_closings_updated_at
    BEFORE UPDATE ON daily_closings
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- RLS
ALTER TABLE daily_closings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "daily_closings_select" ON daily_closings
    FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));

CREATE POLICY "daily_closings_insert" ON daily_closings
    FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "daily_closings_update" ON daily_closings
    FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

GRANT SELECT, INSERT, UPDATE ON daily_closings TO authenticated;

-- =============================================================================
-- v_shop_cheques — cheque summary per shop
-- Used by CustomerList and CustomerDetail to show pending/bounced cheque totals
-- =============================================================================
CREATE OR REPLACE VIEW v_shop_cheques AS
SELECT
    c.party_id,
    COUNT(*) FILTER (WHERE c.status IN ('received','deposited'))      AS active_cheque_count,
    COALESCE(SUM(c.amount) FILTER (WHERE c.status IN ('received','deposited')), 0)
                                                                       AS pending_cheque_total,
    COUNT(*) FILTER (WHERE c.status = 'bounced')                      AS bounced_cheque_count,
    COALESCE(SUM(
        c.amount - COALESCE(r.recovered_total, 0)
    ) FILTER (WHERE c.status = 'bounced'), 0)                          AS bounced_outstanding,
    -- Overdue: cheque_date passed but still active
    COUNT(*) FILTER (WHERE c.status IN ('received','deposited')
        AND c.cheque_date < fn_today_dhaka())                          AS overdue_cheque_count,
    -- Upcoming: within 7 days
    COUNT(*) FILTER (WHERE c.status IN ('received','deposited')
        AND c.cheque_date BETWEEN fn_today_dhaka() AND fn_today_dhaka() + 7)
                                                                       AS upcoming_cheque_count
FROM cheques c
LEFT JOIN (
    SELECT cheque_id, SUM(amount) AS recovered_total
    FROM cheque_recoveries
    GROUP BY cheque_id
) r ON r.cheque_id = c.id
WHERE c.is_deleted IS NOT TRUE
GROUP BY c.party_id;

GRANT SELECT ON v_shop_cheques TO authenticated;

-- =============================================================================
-- v_shop_outstanding_full — combines v_shop_outstanding + cheque summary
-- Full per-shop picture for the outstanding management page
-- =============================================================================
CREATE OR REPLACE VIEW v_shop_outstanding_full AS
SELECT
    so.*,
    COALESCE(sc.active_cheque_count,    0) AS active_cheque_count,
    COALESCE(sc.pending_cheque_total,   0) AS pending_cheque_total,
    COALESCE(sc.bounced_cheque_count,   0) AS bounced_cheque_count,
    COALESCE(sc.bounced_outstanding,    0) AS bounced_outstanding,
    COALESCE(sc.overdue_cheque_count,   0) AS overdue_cheque_count,
    COALESCE(sc.upcoming_cheque_count,  0) AS upcoming_cheque_count,
    -- Latest balance confirmation
    bc.confirmation_date                   AS last_confirmed_date,
    bc.status                              AS last_confirmation_status,
    bc.system_balance                      AS last_confirmed_balance
FROM v_shop_outstanding so
LEFT JOIN v_shop_cheques sc ON sc.party_id = so.party_id
LEFT JOIN LATERAL (
    SELECT confirmation_date, status, system_balance
    FROM balance_confirmations
    WHERE party_id = so.party_id
    ORDER BY confirmation_date DESC
    LIMIT 1
) bc ON true;

GRANT SELECT ON v_shop_outstanding_full TO authenticated;

-- =============================================================================
-- fn_quick_collection — atomic quick collection creation
-- Creates a customer_collection transaction and returns its ID.
-- Used by QuickCollectionModal on the frontend.
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_quick_collection(
    p_party_id           uuid,
    p_amount             numeric,
    p_collection_date    date,
    p_payment_account_id uuid,
    p_reference          text    DEFAULT NULL,
    p_description        text    DEFAULT NULL,
    p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_seq    bigint;
    v_txn_no text;
    v_txn_id uuid;
BEGIN
    -- Validate amount
    IF p_amount <= 0 THEN
        RAISE EXCEPTION 'invalid_amount: must be positive';
    END IF;

    -- Validate party exists and is a customer
    IF NOT EXISTS (
        SELECT 1 FROM parties WHERE id = p_party_id AND type = 'customer' AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'invalid_party';
    END IF;

    -- Validate payment account
    IF NOT EXISTS (
        SELECT 1 FROM payment_accounts WHERE id = p_payment_account_id AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'invalid_payment_account';
    END IF;

    -- Generate txn_no: TXN-YYYYMMDD-NNNN
    SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no, '-', 3) AS bigint)), 0) + 1
      INTO v_seq
      FROM transactions
     WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_collection_date, 'YYYYMMDD') || '-%';

    v_txn_no := 'TXN-' || TO_CHAR(p_collection_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

    INSERT INTO transactions (
        txn_no, entry_date, entry_type,
        party_id, amount_input, payment_account_id,
        reference, description,
        rate_status, is_deleted,
        created_by, created_at
    ) VALUES (
        v_txn_no,
        p_collection_date,
        'customer_collection',
        p_party_id,
        p_amount,
        p_payment_account_id,
        p_reference,
        COALESCE(p_description, 'দ্রুত আদায়'),
        'confirmed',
        false,
        COALESCE(p_performed_by, auth.uid()),
        NOW()
    )
    RETURNING id INTO v_txn_id;

    RETURN v_txn_id;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_quick_collection(uuid, numeric, date, uuid, text, text, uuid) TO authenticated;

-- =============================================================================
-- fn_record_balance_confirmation — confirm or dispute a shop balance
-- =============================================================================
CREATE OR REPLACE FUNCTION fn_record_balance_confirmation(
    p_party_id              uuid,
    p_confirmation_date     date,
    p_status                text    DEFAULT 'confirmed',  -- 'confirmed'|'disputed'|'pending_response'
    p_customer_comment      text    DEFAULT NULL,
    p_dispute_note          text    DEFAULT NULL,
    p_pending_cheque_total  numeric DEFAULT 0,
    p_bounced_cheque_total  numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_balance numeric;
    v_id      uuid;
BEGIN
    -- Compute current canonical balance from canonical ledger view
    SELECT COALESCE(
        p.opening_due
        + COALESCE(sal.total, 0)
        - COALESCE(rec.total, 0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total, 0),
        0
    ) INTO v_balance
    FROM parties p
    LEFT JOIN (
        SELECT party_id,
            SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions
        WHERE entry_type = 'sale' AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions
        WHERE entry_type = 'sales_discount' AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions
        WHERE entry_type = 'sales_return' AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.id = p_party_id;

    INSERT INTO balance_confirmations (
        party_id, confirmation_date,
        system_balance, pending_cheque_total, bounced_cheque_total,
        status, customer_comment, dispute_note,
        confirmed_by, created_by
    ) VALUES (
        p_party_id, p_confirmation_date,
        COALESCE(v_balance, 0), p_pending_cheque_total, p_bounced_cheque_total,
        p_status, p_customer_comment, p_dispute_note,
        auth.uid(), auth.uid()
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_record_balance_confirmation(uuid,date,text,text,text,numeric,numeric) TO authenticated;
