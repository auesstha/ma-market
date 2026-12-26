-- =============================================================================
-- Migration 012: Smart Daily Market Visit Planner
-- Adds: market_visit_plans, plan_visits, payment_promises, weekly_schedule_items
-- Reuses: tasks, task_results, cheques, market_orders, parties, transactions
-- =============================================================================

-- ── 1. MARKET VISIT PLANS (daily plan header) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS market_visit_plans (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_date            date NOT NULL,
    operator_id          uuid NOT NULL REFERENCES profiles(id),
    selected_markets     text[]    DEFAULT '{}',   -- market area names
    collection_target    numeric   DEFAULT 0,       -- total target for the day
    target_cash          numeric   DEFAULT 0,
    target_cheque        numeric   DEFAULT 0,
    actual_cash          numeric   DEFAULT 0,       -- sum of actual cash txns (read from transactions)
    actual_cheque_cashing numeric  DEFAULT 0,       -- sum of cheque-cleared txns
    new_sales_total      numeric   DEFAULT 0,
    notes                text,
    status               text NOT NULL DEFAULT 'active'
                             CHECK (status IN ('draft','active','completed','cancelled')),
    created_by           uuid NOT NULL REFERENCES profiles(id),
    created_at           timestamptz DEFAULT now(),
    updated_at           timestamptz DEFAULT now(),
    UNIQUE (plan_date, operator_id)
);

CREATE INDEX IF NOT EXISTS idx_mvp_date     ON market_visit_plans(plan_date DESC);
CREATE INDEX IF NOT EXISTS idx_mvp_operator ON market_visit_plans(operator_id);

DROP TRIGGER IF EXISTS trg_mvp_updated_at ON market_visit_plans;
CREATE TRIGGER trg_mvp_updated_at BEFORE UPDATE ON market_visit_plans
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 2. PLAN VISITS (individual shop visits within a plan) ─────────────────────
CREATE TABLE IF NOT EXISTS plan_visits (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_id              uuid NOT NULL REFERENCES market_visit_plans(id) ON DELETE CASCADE,
    party_id             uuid NOT NULL REFERENCES parties(id),
    sequence_no          integer DEFAULT 0,
    purposes             text[]  DEFAULT '{}',
    -- cash_collection, cheque_collection, cheque_cashing, returned_cheque,
    -- product_delivery, new_sale, rate_finalization, order_collection,
    -- product_return, balance_confirmation, meeting, follow_up, general
    priority             text    NOT NULL DEFAULT 'normal'
                                 CHECK (priority IN ('urgent','high','normal','low')),
    expected_collection  numeric DEFAULT 0,
    appointment_time     time,
    notes                text,
    -- References to related records
    related_cheque_ids   uuid[]  DEFAULT '{}',
    related_promise_ids  uuid[]  DEFAULT '{}',
    related_order_ids    uuid[]  DEFAULT '{}',
    -- Visit status
    status               text    NOT NULL DEFAULT 'pending'
                                 CHECK (status IN ('pending','in_progress','completed','skipped','rescheduled','cancelled')),
    rescheduled_to_date  date,
    reschedule_reason    text,
    -- Recorded outcome (visit record only — does NOT create transactions)
    visit_outcome        text    CHECK (visit_outcome IN (
                                    'payment_received','partial_payment','cheque_received',
                                    'cheque_cashed','cheque_cashing_failed','returned_cheque_recovery',
                                    'products_delivered','order_received','rates_finalized',
                                    'payment_promised','shop_closed','unavailable',
                                    'payment_refused','balance_disputed','meeting_done',
                                    'no_activity','follow_up_required'
                                 ) OR visit_outcome IS NULL),
    visit_notes          text,
    -- Recommendation metadata (why was this shop suggested)
    recommendation_reasons jsonb DEFAULT '[]'::jsonb,
    is_recommended       boolean DEFAULT false,
    -- Actual date completed (may differ from plan_date if rescheduled)
    completed_at         timestamptz,
    next_followup_date   date,
    created_by           uuid NOT NULL REFERENCES profiles(id),
    created_at           timestamptz DEFAULT now(),
    updated_at           timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pv_plan_id    ON plan_visits(plan_id);
CREATE INDEX IF NOT EXISTS idx_pv_party_id   ON plan_visits(party_id);
CREATE INDEX IF NOT EXISTS idx_pv_status     ON plan_visits(status);
CREATE INDEX IF NOT EXISTS idx_pv_followup   ON plan_visits(next_followup_date) WHERE next_followup_date IS NOT NULL;

DROP TRIGGER IF EXISTS trg_pv_updated_at ON plan_visits;
CREATE TRIGGER trg_pv_updated_at BEFORE UPDATE ON plan_visits
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 3. PAYMENT PROMISES ───────────────────────────────────────────────────────
-- Records a shop owner's promise to pay on a future date.
-- Has NO financial effect. Outstanding is not changed.
CREATE TABLE IF NOT EXISTS payment_promises (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id         uuid NOT NULL REFERENCES parties(id),
    promised_date    date NOT NULL,
    promised_amount  numeric NOT NULL CHECK (promised_amount > 0),
    payment_method   text CHECK (payment_method IN ('cash','cheque','bank_transfer','mobile_banking','other')),
    -- Links (optional)
    related_txn_id   uuid REFERENCES transactions(id),
    related_cheque_id uuid REFERENCES cheques(id),
    related_visit_id  uuid REFERENCES plan_visits(id),
    previous_promise_id uuid REFERENCES payment_promises(id), -- rescheduling chain
    notes            text,
    -- Fulfillment tracking (computed from actual linked transactions — not auto)
    status           text NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('pending','fulfilled','partial','rescheduled','cancelled')),
    fulfilled_amount numeric DEFAULT 0,  -- admin records manually after confirming txns
    fulfilled_at     timestamptz,
    -- Promise history (rescheduling, cancellation reason)
    cancel_reason    text,
    created_by       uuid NOT NULL REFERENCES profiles(id),
    created_at       timestamptz DEFAULT now(),
    updated_at       timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pp_party_id   ON payment_promises(party_id);
CREATE INDEX IF NOT EXISTS idx_pp_date       ON payment_promises(promised_date);
CREATE INDEX IF NOT EXISTS idx_pp_status     ON payment_promises(status);

DROP TRIGGER IF EXISTS trg_pp_updated_at ON payment_promises;
CREATE TRIGGER trg_pp_updated_at BEFORE UPDATE ON payment_promises
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 4. WEEKLY SCHEDULE ITEMS (recurring market schedule) ─────────────────────
CREATE TABLE IF NOT EXISTS weekly_schedule_items (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    operator_id  uuid NOT NULL REFERENCES profiles(id),
    day_of_week  integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    -- 0=Saturday,1=Sunday,2=Monday,3=Tuesday,4=Wednesday,5=Thursday,6=Friday
    market_area  text,
    party_id     uuid REFERENCES parties(id),  -- specific shop (optional; market_area alone = whole market)
    priority     text DEFAULT 'normal' CHECK (priority IN ('urgent','high','normal','low')),
    notes        text,
    is_active    boolean DEFAULT true,
    created_by   uuid NOT NULL REFERENCES profiles(id),
    created_at   timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wsi_operator_day ON weekly_schedule_items(operator_id, day_of_week);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE market_visit_plans    ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_visits           ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_promises      ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_schedule_items ENABLE ROW LEVEL SECURITY;

-- market_visit_plans: own plan or admin
CREATE POLICY "mvp_select" ON market_visit_plans FOR SELECT TO authenticated
    USING (operator_id = auth.uid() OR fn_is_admin(auth.uid()));
CREATE POLICY "mvp_insert" ON market_visit_plans FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND operator_id = auth.uid());
CREATE POLICY "mvp_update" ON market_visit_plans FOR UPDATE TO authenticated
    USING (operator_id = auth.uid() OR fn_is_admin(auth.uid()));

-- plan_visits: linked to own plan or admin
CREATE POLICY "pv_select" ON plan_visits FOR SELECT TO authenticated USING (true);
CREATE POLICY "pv_insert" ON plan_visits FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));
CREATE POLICY "pv_update" ON plan_visits FOR UPDATE TO authenticated USING (true);
CREATE POLICY "pv_delete" ON plan_visits FOR DELETE TO authenticated
    USING (created_by = auth.uid() OR fn_is_admin(auth.uid()));

-- payment_promises
CREATE POLICY "pp_select" ON payment_promises FOR SELECT TO authenticated USING (true);
CREATE POLICY "pp_insert" ON payment_promises FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));
CREATE POLICY "pp_update" ON payment_promises FOR UPDATE TO authenticated USING (true);

-- weekly_schedule_items: own schedule or admin
CREATE POLICY "wsi_select" ON weekly_schedule_items FOR SELECT TO authenticated
    USING (operator_id = auth.uid() OR fn_is_admin(auth.uid()));
CREATE POLICY "wsi_insert" ON weekly_schedule_items FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));
CREATE POLICY "wsi_update" ON weekly_schedule_items FOR UPDATE TO authenticated
    USING (operator_id = auth.uid() OR fn_is_admin(auth.uid()));
CREATE POLICY "wsi_delete" ON weekly_schedule_items FOR DELETE TO authenticated
    USING (operator_id = auth.uid() OR fn_is_admin(auth.uid()));

-- ── Grants ────────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE        ON market_visit_plans    TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON plan_visits          TO authenticated;
GRANT SELECT, INSERT, UPDATE        ON payment_promises      TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON weekly_schedule_items TO authenticated;
