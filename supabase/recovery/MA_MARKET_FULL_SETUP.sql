-- =============================================================================
-- 001_market_schema.sql
-- MA Market — Complete Table Definitions, Constraints, Indexes, Triggers
--
-- Consolidates: 001_tables + 008_rate_audit_log + 009_txn_status +
--   010_permission_grants + 011_txn_approvals + 012_permission_templates +
--   018_expense_classification + 020_user_lifecycle
--
-- All table definitions reflect their FINAL state after all amendments.
-- Run BEFORE any other migration file.
-- =============================================================================

-- ── Extensions ────────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =============================================================================
-- PROFILES
-- Final status CHECK includes all lifecycle states from migration 020
-- =============================================================================
CREATE TABLE IF NOT EXISTS profiles (
    id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email       text UNIQUE NOT NULL,
    full_name   text,
    role        text NOT NULL DEFAULT 'staff'
                    CHECK (role IN ('super_admin','admin','staff')),
    status      text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','active','inactive','suspended','archived','deleted')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role   ON profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(status);
CREATE INDEX IF NOT EXISTS idx_profiles_email  ON profiles(email);

-- =============================================================================
-- PERMISSIONS  (module-level boolean permissions)
-- =============================================================================
CREATE TABLE IF NOT EXISTS permissions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module       text NOT NULL
                     CHECK (module IN (
                         'cashbook','production','stock','suppliers','customers',
                         'workers_payroll','outside_labour','trips','bhatti',
                         'loans','assets','reports','master_data'
                     )),
    can_view     bool NOT NULL DEFAULT false,
    can_create   bool NOT NULL DEFAULT false,
    can_edit     bool NOT NULL DEFAULT false,
    can_delete   bool NOT NULL DEFAULT false,
    can_backdate bool NOT NULL DEFAULT false,
    can_export   bool NOT NULL DEFAULT false,
    updated_by   uuid REFERENCES profiles(id),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, module)
);

CREATE INDEX IF NOT EXISTS idx_permissions_user_id ON permissions(user_id);

-- =============================================================================
-- PERMISSION GRANTS  (granular named-key permissions from migration 010)
-- =============================================================================
CREATE TABLE IF NOT EXISTS permission_grants (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    permission_key text NOT NULL CHECK (char_length(permission_key) <= 100),
    granted_by     uuid REFERENCES profiles(id),
    granted_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, permission_key)
);

CREATE INDEX IF NOT EXISTS idx_permission_grants_user_id ON permission_grants(user_id);

-- =============================================================================
-- PERMISSION TEMPLATES  (from migration 012)
-- =============================================================================
CREATE TABLE IF NOT EXISTS permission_templates (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text UNIQUE NOT NULL,
    label_bn   text NOT NULL,
    keys       text[] NOT NULL,
    note       text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- AUDIT LOG  (immutable — no UPDATE/DELETE grants)
-- =============================================================================
CREATE TABLE IF NOT EXISTS audit_log (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    performed_by  uuid REFERENCES profiles(id),
    action        text NOT NULL,
    target_table  text,
    target_id     uuid,
    old_value     jsonb,
    new_value     jsonb,
    note          text,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_performed_by ON audit_log(performed_by);
CREATE INDEX IF NOT EXISTS idx_audit_log_target_table ON audit_log(target_table);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at   ON audit_log(created_at DESC);

-- =============================================================================
-- PARTIES  (shops/customers + legacy factory party types)
-- MA Market uses: customer, internal
-- Legacy kept for FK compatibility: supplier, worker, outside_labour,
--   bhatti_owner, driver, lender, investor, borrower
-- =============================================================================
CREATE TABLE IF NOT EXISTS parties (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text NOT NULL,
    phone        text,
    address      text,
    type         text NOT NULL
                     CHECK (type IN (
                         'supplier','customer','worker','outside_labour',
                         'bhatti_owner','driver','lender','investor',
                         'borrower','internal'
                     )),
    opening_due  numeric NOT NULL DEFAULT 0,
    credit_limit numeric NOT NULL DEFAULT 0,
    status       text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','inactive')),
    created_by   uuid REFERENCES profiles(id),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_name_ci ON parties(lower(name));
CREATE INDEX IF NOT EXISTS idx_parties_type   ON parties(type);
CREATE INDEX IF NOT EXISTS idx_parties_status ON parties(status);

-- =============================================================================
-- PRODUCTS  (GI Wire, Black Wire, etc.)
-- =============================================================================
CREATE TABLE IF NOT EXISTS products (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code                 text UNIQUE NOT NULL,
    name                 text NOT NULL,
    type                 text NOT NULL
                             CHECK (type IN (
                                 'black_wire','black_wire_pora','gi_wire',
                                 'jhar_wire','scrap'
                             )),
    size                 text,
    unit                 text NOT NULL DEFAULT 'KG',
    opening_qty          numeric NOT NULL DEFAULT 0,
    opening_rate         numeric NOT NULL DEFAULT 0,
    coating_kg_per_1000  numeric NOT NULL DEFAULT 0,
    status               text NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active','inactive')),
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_type   ON products(type);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

-- =============================================================================
-- MATERIALS  (factory raw materials — kept for FK compatibility in transactions)
-- Not actively used in MA Market
-- =============================================================================
CREATE TABLE IF NOT EXISTS materials (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name         text UNIQUE NOT NULL,
    unit         text NOT NULL DEFAULT 'KG',
    category     text NOT NULL CHECK (category IN ('raw','packaging')),
    opening_qty  numeric NOT NULL DEFAULT 0,
    opening_rate numeric NOT NULL DEFAULT 0,
    status       text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','inactive')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- EXPENSE ITEMS  (with classification columns from migration 018)
-- Used for MA Market expense entry types
-- =============================================================================
CREATE TABLE IF NOT EXISTS expense_items (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                text UNIQUE NOT NULL,
    pl_group            text NOT NULL
                            CHECK (pl_group IN (
                                'repairs_spares','utilities_rent','food','local_transport',
                                'truck','wages_expense','office_other','finance'
                            )),
    subcategory         text,
    classification      text CHECK (classification IN ('A','B','C','D','E','F')),
    cost_center_default text,
    is_direct_cost      bool NOT NULL DEFAULT false,
    status              text NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','inactive')),
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_items_pl_group ON expense_items(pl_group);
CREATE INDEX IF NOT EXISTS idx_expense_items_status   ON expense_items(status);

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS payment_accounts (
    id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name   text UNIQUE NOT NULL,
    type   text NOT NULL CHECK (type IN ('cash','bank')),
    status text NOT NULL DEFAULT 'active'
               CHECK (status IN ('active','inactive'))
);

-- =============================================================================
-- COST CENTERS
-- =============================================================================
CREATE TABLE IF NOT EXISTS cost_centers (
    id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name   text UNIQUE NOT NULL,
    status text NOT NULL DEFAULT 'active'
               CHECK (status IN ('active','inactive'))
);

-- =============================================================================
-- TRANSACTIONS  (Central cashbook/ledger table)
-- entry_type CHECK includes final set from migration 022 (adds purchase_return,
-- investor types, material_purchase)
-- status column added in migration 009
-- =============================================================================
CREATE TABLE IF NOT EXISTS transactions (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    txn_no              text UNIQUE NOT NULL,
    entry_date          date NOT NULL,
    entry_type          text NOT NULL
                            CHECK (entry_type IN (
                                -- Market receipts
                                'sale','customer_collection','customer_advance',
                                'other_receipt','other_income','opening_balance',
                                'loan_received','investor_capital_receipt','purchase_return',
                                -- Market payments
                                'purchase','purchase_payment','supplier_advance',
                                'wage_payment','worker_advance','worker_bonus',
                                'worker_donation','outside_labour_advance',
                                'outside_labour_payment','expense',
                                'maintenance_expense','other_expense',
                                'loan_installment','other_payment','job_work_payment',
                                'sales_return','material_purchase',
                                'investor_capital_refund','investor_return_payment',
                                -- Non-cash
                                'purchase_discount','sales_discount',
                                'worker_advance_adjustment','material_issue',
                                'job_work_issue','job_work_return'
                            )),
    -- Approval workflow (from migration 009)
    status              text NOT NULL DEFAULT 'posted'
                            CHECK (status IN ('draft','pending_approval','approved','posted','cancelled')),
    party_id            uuid REFERENCES parties(id),
    product_id          uuid REFERENCES products(id),
    material_id         uuid REFERENCES materials(id),
    expense_item_id     uuid REFERENCES expense_items(id),
    qty_in_kg           numeric NOT NULL DEFAULT 0,
    qty_out_kg          numeric NOT NULL DEFAULT 0,
    rate                numeric,
    amount_input        numeric,
    discount            numeric NOT NULL DEFAULT 0,
    payment_account_id  uuid REFERENCES payment_accounts(id),
    reference           text,
    description         text,
    photo_url           text,
    cost_center_id      uuid REFERENCES cost_centers(id),
    bundle_count        integer NOT NULL DEFAULT 0,
    rate_status         text NOT NULL DEFAULT 'confirmed'
                            CHECK (rate_status IN ('confirmed','pending')),
    parent_txn_id       uuid REFERENCES transactions(id) ON DELETE SET NULL,
    is_deleted          bool NOT NULL DEFAULT false,
    deleted_by          uuid REFERENCES profiles(id),
    deleted_at          timestamptz,
    created_by          uuid NOT NULL REFERENCES profiles(id),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_by          uuid REFERENCES profiles(id),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_txn_entry_date   ON transactions(entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_txn_entry_type   ON transactions(entry_type);
CREATE INDEX IF NOT EXISTS idx_txn_party_id     ON transactions(party_id);
CREATE INDEX IF NOT EXISTS idx_txn_product_id   ON transactions(product_id);
CREATE INDEX IF NOT EXISTS idx_txn_material_id  ON transactions(material_id);
CREATE INDEX IF NOT EXISTS idx_txn_rate_status  ON transactions(rate_status);
CREATE INDEX IF NOT EXISTS idx_txn_is_deleted   ON transactions(is_deleted);
CREATE INDEX IF NOT EXISTS idx_txn_payment_acct ON transactions(payment_account_id);
CREATE INDEX IF NOT EXISTS idx_txn_created_by   ON transactions(created_by);
CREATE INDEX IF NOT EXISTS idx_txn_no           ON transactions(txn_no);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);

-- =============================================================================
-- TRANSACTION APPROVALS  (workflow table from migration 011)
-- =============================================================================
CREATE TABLE IF NOT EXISTS transaction_approvals (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    submitted_by   uuid NOT NULL REFERENCES profiles(id),
    reviewed_by    uuid REFERENCES profiles(id),
    submitted_at   timestamptz NOT NULL DEFAULT now(),
    reviewed_at    timestamptz,
    action         text CHECK (action IN ('approve','reject')),
    note           text
);

CREATE INDEX IF NOT EXISTS idx_txn_approvals_transaction_id ON transaction_approvals(transaction_id);
CREATE INDEX IF NOT EXISTS idx_txn_approvals_submitted_by   ON transaction_approvals(submitted_by);

-- =============================================================================
-- RATE AUDIT LOG  (immutable rate finalization history from migration 008)
-- =============================================================================
CREATE TABLE IF NOT EXISTS rate_audit_log (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    txn_id          uuid NOT NULL REFERENCES transactions(id),
    party_id        uuid REFERENCES parties(id),
    action          text NOT NULL CHECK (action IN ('finalized','corrected')),
    prev_rate       numeric,
    new_rate        numeric NOT NULL,
    prev_amount     numeric,
    new_amount      numeric NOT NULL,
    qty_kg          numeric,
    diff_amount     numeric GENERATED ALWAYS AS (new_amount - COALESCE(prev_amount, 0)) STORED,
    reason          text,
    performed_by    uuid NOT NULL REFERENCES profiles(id),
    performed_at    timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rate_audit_log_txn   ON rate_audit_log(txn_id);
CREATE INDEX IF NOT EXISTS idx_rate_audit_log_party ON rate_audit_log(party_id);

-- =============================================================================
-- BOOKS CLOSED
-- =============================================================================
CREATE TABLE IF NOT EXISTS books_closed (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    closed_up_to  date NOT NULL,
    set_by        uuid REFERENCES profiles(id),
    set_at        timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- LEGACY FACTORY TABLES
-- Kept for FK compatibility with transactions.material_id etc.
-- Not actively used in MA Market. Do not seed.
-- =============================================================================
CREATE TABLE IF NOT EXISTS production_log (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date        date NOT NULL,
    product_id        uuid NOT NULL REFERENCES products(id),
    source_product_id uuid REFERENCES products(id),
    output_kg         numeric NOT NULL,
    lead_kg           numeric NOT NULL DEFAULT 0,
    note              text,
    created_by        uuid NOT NULL REFERENCES profiles(id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_by        uuid REFERENCES profiles(id),
    updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bhatti_log (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    send_date        date NOT NULL,
    bhatti_owner_id  uuid NOT NULL REFERENCES parties(id),
    product_id       uuid NOT NULL REFERENCES products(id),
    sent_kg          numeric NOT NULL,
    return_date      date,
    returned_kg      numeric NOT NULL DEFAULT 0,
    rate_per_kg      numeric,
    note             text,
    status           text NOT NULL DEFAULT 'open'
                         CHECK (status IN ('open','partial','closed')),
    created_by       uuid NOT NULL REFERENCES profiles(id),
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workers (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id     uuid NOT NULL REFERENCES parties(id),
    designation  text,
    pay_type     text NOT NULL CHECK (pay_type IN ('weekly','monthly')),
    team         text,
    status       text NOT NULL DEFAULT 'active'
                     CHECK (status IN ('active','inactive')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS salary_history (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id            uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    effective_from       date NOT NULL,
    salary               numeric NOT NULL,
    work_days_per_week   integer NOT NULL DEFAULT 6,
    paid_days_per_week   integer NOT NULL DEFAULT 6,
    created_by           uuid REFERENCES profiles(id),
    created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance_weekly (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    week_start         date NOT NULL,
    week_end           date NOT NULL,
    worker_id          uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    days_worked        numeric NOT NULL DEFAULT 0,
    friday_extra_days  numeric NOT NULL DEFAULT 0,
    bonus              numeric NOT NULL DEFAULT 0,
    created_by         uuid REFERENCES profiles(id),
    created_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, week_start)
);

CREATE TABLE IF NOT EXISTS attendance_monthly (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    month        date NOT NULL,
    worker_id    uuid NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
    absent_days  numeric NOT NULL DEFAULT 0,
    bonus        numeric NOT NULL DEFAULT 0,
    created_by   uuid REFERENCES profiles(id),
    created_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, month)
);

CREATE TABLE IF NOT EXISTS outside_labour_bills (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date        date NOT NULL,
    party_id          uuid NOT NULL REFERENCES parties(id),
    work_description  text,
    days              numeric NOT NULL DEFAULT 0,
    rate              numeric NOT NULL DEFAULT 0,
    lump_sum          numeric NOT NULL DEFAULT 0,
    cost_center_id    uuid REFERENCES cost_centers(id),
    created_by        uuid NOT NULL REFERENCES profiles(id),
    created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trips (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_date     date NOT NULL,
    driver_id      uuid NOT NULL REFERENCES parties(id),
    vehicle        text,
    from_location  text,
    to_location    text,
    goods          text,
    weight_kg      numeric NOT NULL DEFAULT 0,
    trip_count     integer NOT NULL DEFAULT 1,
    fare_per_trip  numeric NOT NULL DEFAULT 0,
    cost_center_id uuid REFERENCES cost_centers(id),
    created_by     uuid NOT NULL REFERENCES profiles(id),
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loans (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_id  text UNIQUE NOT NULL,
    loan_type     text NOT NULL
                      CHECK (loan_type IN ('received','given','samity','investor','security_deposit')),
    party_id      uuid REFERENCES parties(id),
    principal     numeric NOT NULL,
    interest_rate numeric NOT NULL DEFAULT 0,
    start_date    date,
    notes         text,
    status        text NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','closed')),
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assets (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_id   text UNIQUE NOT NULL,
    name           text NOT NULL,
    category       text,
    qty            integer NOT NULL DEFAULT 1,
    location       text,
    status         text NOT NULL DEFAULT 'in_use'
                       CHECK (status IN ('in_use','stored','for_sale','sold','scrapped')),
    purchase_date  date,
    purchase_cost  numeric NOT NULL DEFAULT 0,
    sale_amount    numeric NOT NULL DEFAULT 0,
    notes          text,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS physical_stock_counts (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    count_date   date NOT NULL,
    item_type    text NOT NULL CHECK (item_type IN ('product','material')),
    product_id   uuid REFERENCES products(id),
    material_id  uuid REFERENCES materials(id),
    counted_qty  numeric NOT NULL,
    system_qty   numeric NOT NULL,
    difference   numeric GENERATED ALWAYS AS (counted_qty - system_qty) STORED,
    notes        text,
    created_by   uuid REFERENCES profiles(id),
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- TRIGGERS
-- =============================================================================

-- ── updated_at auto-update ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION trg_set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at    ON profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS trg_permissions_updated_at ON permissions;
CREATE TRIGGER trg_permissions_updated_at
    BEFORE UPDATE ON permissions
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON transactions;
CREATE TRIGGER trg_transactions_updated_at
    BEFORE UPDATE ON transactions
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

DROP TRIGGER IF EXISTS trg_production_log_updated_at ON production_log;
CREATE TRIGGER trg_production_log_updated_at
    BEFORE UPDATE ON production_log
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── txn_no auto-generation (TXN-YYYYMMDD-NNNN) ──────────────────────────────
CREATE OR REPLACE FUNCTION trg_gen_txn_no()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_date_str  text;
    v_seq       int;
    v_txn_no    text;
BEGIN
    v_date_str := to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYYMMDD');
    SELECT COUNT(*) + 1 INTO v_seq FROM transactions
     WHERE txn_no LIKE 'TXN-' || v_date_str || '-%';
    v_txn_no := 'TXN-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');
    WHILE EXISTS (SELECT 1 FROM transactions WHERE txn_no = v_txn_no) LOOP
        v_seq    := v_seq + 1;
        v_txn_no := 'TXN-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');
    END LOOP;
    NEW.txn_no := v_txn_no;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_transactions_txn_no ON transactions;
CREATE TRIGGER trg_transactions_txn_no
    BEFORE INSERT ON transactions
    FOR EACH ROW
    WHEN (NEW.txn_no IS NULL OR NEW.txn_no = '')
    EXECUTE FUNCTION trg_gen_txn_no();

-- ── super_admin guard ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION trg_super_admin_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_existing_sa_id uuid;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.role = 'super_admin' THEN
            IF NEW.email <> 'au.esstha@gmail.com' THEN
                RAISE EXCEPTION 'super_admin role is reserved for au.esstha@gmail.com';
            END IF;
            SELECT id INTO v_existing_sa_id FROM profiles WHERE role = 'super_admin' LIMIT 1;
            IF v_existing_sa_id IS NOT NULL THEN
                RAISE EXCEPTION 'A super_admin already exists. Only one super_admin is allowed.';
            END IF;
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.role = 'super_admin' THEN
            IF NEW.role <> OLD.role THEN
                RAISE EXCEPTION 'Cannot change the role of super_admin.';
            END IF;
            IF NEW.status <> OLD.status THEN
                RAISE EXCEPTION 'Cannot change the status of super_admin.';
            END IF;
        END IF;
        IF NEW.role = 'super_admin' AND OLD.role <> 'super_admin' THEN
            RAISE EXCEPTION 'Cannot promote a user to super_admin.';
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.role = 'super_admin' THEN
            RAISE EXCEPTION 'Cannot delete the super_admin profile.';
        END IF;
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_super_admin_guard ON profiles;
CREATE TRIGGER trg_profiles_super_admin_guard
    BEFORE INSERT OR UPDATE OR DELETE ON profiles
    FOR EACH ROW EXECUTE FUNCTION trg_super_admin_guard();

-- ── auto-create profile on auth.users INSERT ─────────────────────────────────
CREATE OR REPLACE FUNCTION trg_handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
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

DROP TRIGGER IF EXISTS trg_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION trg_handle_new_user();
-- =============================================================================
-- 002_market_support.sql
-- MA Market — Feature Support Tables
--
-- Consolidates: 007_tasks + 021_evidence + 024_market_orders +
--   025_backup_log + 028_cheques (tables) + 029_cheques_simplify (cheque_recoveries)
--
-- Run AFTER 001_market_schema.sql
-- =============================================================================

-- =============================================================================
-- APP SETTINGS  (brand, config)
-- =============================================================================
CREATE TABLE IF NOT EXISTS app_settings (
    key        text PRIMARY KEY,
    value      text,
    updated_by uuid REFERENCES profiles(id),
    updated_at timestamptz DEFAULT now()
);

-- =============================================================================
-- TASKS  (smart task management)
-- =============================================================================
CREATE TABLE IF NOT EXISTS tasks (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title              text NOT NULL,
    description        text,
    task_type          text NOT NULL DEFAULT 'general_instruction'
                           CHECK (task_type IN (
                               'general_instruction','payment_collection','outstanding_followup',
                               'market_visit','customer_visit','new_customer_visit','sales_followup',
                               'order_collection','delivery_followup','supplier_followup',
                               'gi_production','bhatti_production','customer_complaint',
                               'quality_complaint','office_work','reminder','custom',
                               'general','shop_visit','follow_up'
                           )),
    priority           text NOT NULL DEFAULT 'normal'
                           CHECK (priority IN ('low','normal','high','urgent')),
    status             text NOT NULL DEFAULT 'assigned'
                           CHECK (status IN (
                               'assigned','acknowledged','in_progress','submitted','completed',
                               'follow_up_required','overdue','unable_to_complete','reopened',
                               'cancelled','pending','done'
                           )),
    due_date           date NOT NULL,
    due_time           time,
    deadline           date,
    assigned_to        uuid NOT NULL REFERENCES profiles(id),
    assigned_by        uuid REFERENCES profiles(id),
    created_by         uuid NOT NULL REFERENCES profiles(id),
    party_id           uuid REFERENCES parties(id),
    recurrence         text NOT NULL DEFAULT 'none'
                           CHECK (recurrence IN ('none','daily','weekly','monthly')),
    recurrence_end     date,
    notes              text,
    market_area        text,
    contact_person     text,
    contact_number     text,
    address            text,
    expected_result    text,
    collection_target  numeric DEFAULT 0,
    requires_evidence  boolean DEFAULT false,
    checklist          jsonb DEFAULT '[]'::jsonb,
    party_snapshot     jsonb,
    acknowledged_at    timestamptz,
    submitted_at       timestamptz,
    completed_at       timestamptz,
    cancelled_at       timestamptz,
    created_at         timestamptz DEFAULT now(),
    updated_at         timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON tasks(assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date     ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_status       ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_party_id     ON tasks(party_id);

CREATE OR REPLACE TRIGGER trg_tasks_updated_at
    BEFORE UPDATE ON tasks
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =============================================================================
-- TASK RESULTS
-- =============================================================================
CREATE TABLE IF NOT EXISTS task_results (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id              uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    submitted_by         uuid NOT NULL REFERENCES profiles(id),
    visit_result         text CHECK (visit_result IN (
                             'visited','customer_unavailable','shop_closed',
                             'payment_collected','partial_payment','payment_promised',
                             'payment_refused','order_received','customer_interested',
                             'customer_not_interested','complaint_received',
                             'follow_up_required','unable_to_complete'
                         ) OR visit_result IS NULL),
    amount_collected     numeric DEFAULT 0,
    payment_method       text CHECK (payment_method IN (
                             'cash','bank_transfer','cheque','mobile_banking'
                         ) OR payment_method IS NULL),
    payment_reference    text,
    next_payment_date    date,
    customer_note        text,
    visit_notes          text,
    next_followup_date   date,
    order_kg             numeric DEFAULT 0,
    order_pieces         integer DEFAULT 0,
    lead_shop_name       text,
    lead_owner_name      text,
    lead_phone           text,
    lead_market_area     text,
    lead_address         text,
    lead_product_interest text,
    lead_demand_kg       numeric,
    lead_credit_request  boolean DEFAULT false,
    lead_interest_level  text CHECK (lead_interest_level IN ('high','medium','low') OR lead_interest_level IS NULL),
    competitor_info      text,
    photo_url            text,
    created_at           timestamptz DEFAULT now(),
    reviewed_by          uuid REFERENCES profiles(id),
    reviewed_at          timestamptz,
    review_note          text,
    is_approved          boolean
);

CREATE INDEX IF NOT EXISTS idx_task_results_task ON task_results(task_id);

-- =============================================================================
-- TASK STATUS HISTORY
-- =============================================================================
CREATE TABLE IF NOT EXISTS task_status_history (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    old_status  text,
    new_status  text NOT NULL,
    changed_by  uuid NOT NULL REFERENCES profiles(id),
    note        text,
    created_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_status_hist_task ON task_status_history(task_id);

-- =============================================================================
-- CUSTOMER LEADS
-- =============================================================================
CREATE TABLE IF NOT EXISTS customer_leads (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id            uuid REFERENCES tasks(id),
    task_result_id     uuid REFERENCES task_results(id),
    shop_name          text NOT NULL,
    owner_name         text,
    phone              text,
    market_area        text,
    address            text,
    product_interest   text,
    demand_kg          numeric,
    credit_request     boolean DEFAULT false,
    interest_level     text CHECK (interest_level IN ('high','medium','low') OR interest_level IS NULL),
    competitor_info    text,
    visit_notes        text,
    status             text NOT NULL DEFAULT 'lead'
                           CHECK (status IN ('lead','approved','rejected','converted')),
    converted_party_id uuid REFERENCES parties(id),
    rejection_reason   text,
    created_by         uuid NOT NULL REFERENCES profiles(id),
    approved_by        uuid REFERENCES profiles(id),
    created_at         timestamptz DEFAULT now(),
    updated_at         timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customer_leads_status ON customer_leads(status);

CREATE OR REPLACE TRIGGER trg_customer_leads_updated_at
    BEFORE UPDATE ON customer_leads
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- =============================================================================
-- NOTIFICATIONS
-- =============================================================================
CREATE TABLE IF NOT EXISTS notifications (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    task_id    uuid REFERENCES tasks(id) ON DELETE CASCADE,
    type       text NOT NULL DEFAULT 'info',
    title      text NOT NULL,
    body       text,
    url        text,
    link       text,
    is_read    boolean NOT NULL DEFAULT false,
    created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);

-- =============================================================================
-- TRANSACTION EVIDENCE  (Google Drive / photo links)
-- =============================================================================
CREATE TABLE IF NOT EXISTS transaction_evidence (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_module     text NOT NULL
                          CHECK (parent_module IN (
                              'cashbook','production','attendance','outside_labour',
                              'trip','bhatti','payroll','loan','asset'
                          )),
    parent_record_id  uuid NOT NULL,
    document_title    text,
    document_category text NOT NULL DEFAULT 'document'
                          CHECK (document_category IN (
                              'document','invoice','receipt','photo','weighing_slip',
                              'bank_slip','cheque','contract','delivery_challan',
                              'maintenance','folder','other',
                              'scale_copy','sales_bill','goods_photo',
                              'transport_receipt','payment_receipt'
                          )),
    document_url      text NOT NULL,
    normalized_url    text NOT NULL,
    drive_file_id     text,
    is_image          bool NOT NULL DEFAULT false,
    file_size_bytes   bigint,
    mime_type         text,
    thumbnail_url     text,
    added_by          uuid NOT NULL REFERENCES profiles(id),
    added_at          timestamptz NOT NULL DEFAULT now(),
    is_deleted        bool NOT NULL DEFAULT false,
    deleted_by        uuid REFERENCES profiles(id),
    deleted_at        timestamptz,
    change_reason     text
);

CREATE INDEX IF NOT EXISTS idx_evidence_parent ON transaction_evidence(parent_record_id, parent_module);
CREATE INDEX IF NOT EXISTS idx_evidence_added_by ON transaction_evidence(added_by);
CREATE INDEX IF NOT EXISTS idx_evidence_drive_file ON transaction_evidence(drive_file_id)
    WHERE drive_file_id IS NOT NULL;

-- =============================================================================
-- MARKET ORDERS  (order management with line items)
-- =============================================================================
CREATE TABLE IF NOT EXISTS market_orders (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no      text UNIQUE NOT NULL,
    order_date    date NOT NULL,
    party_id      uuid REFERENCES parties(id) ON DELETE SET NULL,
    delivery_date date,
    notes         text,
    status        text NOT NULL DEFAULT 'confirmed'
                      CHECK (status IN ('confirmed','stock_shortage','delivered','cancelled')),
    is_deleted    bool NOT NULL DEFAULT false,
    deleted_by    uuid REFERENCES profiles(id),
    deleted_at    timestamptz,
    created_by    uuid NOT NULL REFERENCES profiles(id),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_by    uuid REFERENCES profiles(id),
    updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_market_orders_party_id   ON market_orders(party_id);
CREATE INDEX IF NOT EXISTS idx_market_orders_order_date ON market_orders(order_date DESC);
CREATE INDEX IF NOT EXISTS idx_market_orders_status     ON market_orders(status);

CREATE OR REPLACE TRIGGER trg_market_orders_updated_at
    BEFORE UPDATE ON market_orders
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

CREATE TABLE IF NOT EXISTS market_order_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id   uuid NOT NULL REFERENCES market_orders(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products(id),
    qty_kg     numeric NOT NULL DEFAULT 0,
    rate       numeric,
    notes      text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_market_order_items_order ON market_order_items(order_id);

-- ── order_no auto-generation ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION trg_gen_order_no()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_date_str text;
    v_seq      int;
    v_no       text;
BEGIN
    v_date_str := to_char(now() AT TIME ZONE 'Asia/Dhaka', 'YYYYMMDD');
    SELECT COUNT(*) + 1 INTO v_seq FROM market_orders
     WHERE order_no LIKE 'ORD-' || v_date_str || '-%';
    v_no := 'ORD-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');
    WHILE EXISTS (SELECT 1 FROM market_orders WHERE order_no = v_no) LOOP
        v_seq := v_seq + 1;
        v_no  := 'ORD-' || v_date_str || '-' || lpad(v_seq::text, 4, '0');
    END LOOP;
    NEW.order_no := v_no;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_market_orders_order_no ON market_orders;
CREATE TRIGGER trg_market_orders_order_no
    BEFORE INSERT ON market_orders
    FOR EACH ROW
    WHEN (NEW.order_no IS NULL OR NEW.order_no = '')
    EXECUTE FUNCTION trg_gen_order_no();

-- =============================================================================
-- BACKUP LOG  (from migration 025)
-- =============================================================================
CREATE TABLE IF NOT EXISTS backup_log (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at             timestamptz NOT NULL DEFAULT now(),
    completed_at           timestamptz,
    status                 text NOT NULL DEFAULT 'running'
                               CHECK (status IN ('running','complete','incomplete','failed','verified')),
    trigger_type           text NOT NULL
                               CHECK (trigger_type IN ('scheduled','manual','pre_deploy','pre_migrate','pre_restore')),
    triggered_by           uuid REFERENCES profiles(id) ON DELETE SET NULL,
    archive_filename       text,
    archive_size_bytes     bigint,
    destinations           jsonb NOT NULL DEFAULT '[]'::jsonb,
    coverage_manifest      jsonb,
    record_counts          jsonb,
    storage_objects_count  integer DEFAULT 0,
    storage_size_bytes     bigint DEFAULT 0,
    schema_version         text,
    app_version            text,
    git_commit             text,
    checksum_sha256        text,
    error_message          text,
    notes                  text
);

CREATE INDEX IF NOT EXISTS idx_backup_log_started_at    ON backup_log(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_log_status        ON backup_log(status);
CREATE INDEX IF NOT EXISTS idx_backup_log_trigger_type  ON backup_log(trigger_type);

-- =============================================================================
-- CHEQUES  (cheque register)
-- =============================================================================
CREATE TABLE IF NOT EXISTS cheques (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id           uuid NOT NULL REFERENCES parties(id),
    cheque_no          text NOT NULL,
    bank_name          text NOT NULL,
    branch_name        text,
    amount             numeric NOT NULL CHECK (amount > 0),
    received_date      date NOT NULL,
    cheque_date        date NOT NULL,
    deposit_date       date,
    cleared_date       date,
    follow_up_date     date,
    invoice_refs       text,
    notes              text,
    -- Status flow: received → cleared (direct cash) | bounced
    --              bounced → cleared (after recovery) | replaced | cancelled
    --              cleared → reversed (super_admin only)
    status             text NOT NULL DEFAULT 'received'
                           CHECK (status IN (
                               'received','deposited','cleared',
                               'bounced','replaced','cancelled','reversed'
                           )),
    collection_txn_id  uuid REFERENCES transactions(id),
    replaced_by        uuid REFERENCES cheques(id),
    is_deleted         bool NOT NULL DEFAULT false,
    created_by         uuid NOT NULL REFERENCES profiles(id),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_by         uuid REFERENCES profiles(id),
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cheques_party_id    ON cheques(party_id);
CREATE INDEX IF NOT EXISTS idx_cheques_cheque_date ON cheques(cheque_date DESC);
CREATE INDEX IF NOT EXISTS idx_cheques_status      ON cheques(status);

-- =============================================================================
-- CHEQUE HISTORY  (immutable audit trail per cheque)
-- =============================================================================
CREATE TABLE IF NOT EXISTS cheque_history (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id   uuid NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
    from_status text,
    to_status   text NOT NULL,
    note        text,
    changed_by  uuid REFERENCES profiles(id),
    changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cheque_history_cheque_id ON cheque_history(cheque_id);

-- =============================================================================
-- CHEQUE RECOVERIES  (partial/full cash recovery on bounced cheques)
-- From migration 029
-- =============================================================================
CREATE TABLE IF NOT EXISTS cheque_recoveries (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cheque_id       uuid NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
    recovery_date   date NOT NULL,
    amount          numeric NOT NULL CHECK (amount > 0),
    payment_method  text NOT NULL DEFAULT 'cash'
                        CHECK (payment_method IN ('cash','bank_transfer','cheque_replacement','other')),
    txn_id          uuid REFERENCES transactions(id),
    note            text,
    created_by      uuid REFERENCES profiles(id),
    created_at      timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cheque_recoveries_cheque ON cheque_recoveries(cheque_id);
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
RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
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
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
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
-- =============================================================================
-- 004_market_views.sql
-- MA Market — All Active Views
--
-- Consolidates final versions from:
--   004_views.sql, 017_status_filter, 019_fix_ledger_id_column,
--   023_fix_vcashbook_entry_types, 026_ma_market_cleanup,
--   027_market_views, 028_cheques, 029_cheques_simplify
--
-- Run AFTER 003_market_functions.sql
-- =============================================================================

-- =============================================================================
-- v_cashbook  (final — from 023_fix_vcashbook_entry_types.sql)
-- Includes ALL entry types in cash_in / cash_out.
-- cash_in/cash_out are zeroed for non-posted rows so cashbook list still shows them.
-- =============================================================================
DROP VIEW IF EXISTS v_cashbook CASCADE;

CREATE OR REPLACE VIEW v_cashbook AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    t.party_id,
    pa.name             AS party_name,
    pa.type             AS party_type,
    t.product_id,
    pr.name             AS product_name,
    pr.code             AS product_code,
    t.material_id,
    ma.name             AS material_name,
    t.expense_item_id,
    ei.name             AS expense_item_name,
    ei.pl_group,
    t.qty_in_kg,
    t.qty_out_kg,
    t.rate,
    t.rate_status,
    t.amount_input,
    t.discount,
    -- status (NULL for rows pre-016, treat as 'posted')
    COALESCE(t.status, 'posted')  AS status,
    -- Gross amount
    COALESCE(
        t.amount_input,
        CASE
            WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
            WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
            ELSE 0
        END
    )                   AS gross_amount,
    -- Net amount (after discount)
    COALESCE(
        t.amount_input,
        CASE
            WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
            WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
            ELSE 0
        END
    ) - COALESCE(t.discount, 0) AS net_amount,
    -- Cash in: ONLY for posted transactions
    CASE
        WHEN (t.status IS NULL OR t.status = 'posted')
         AND t.entry_type IN (
            'sale','customer_collection','customer_advance',
            'other_receipt','other_income','opening_balance',
            'loan_received','investor_capital_receipt',
            'purchase_return'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(t.amount_input,
                CASE
                    WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                    WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                    ELSE 0
                END
            ) - COALESCE(t.discount, 0)
        ELSE 0
    END                 AS cash_in,
    -- Cash out: ONLY for posted transactions
    CASE
        WHEN (t.status IS NULL OR t.status = 'posted')
         AND t.entry_type IN (
            'purchase','purchase_payment','supplier_advance',
            'wage_payment','worker_advance','worker_bonus','worker_donation',
            'outside_labour_advance','outside_labour_payment',
            'expense','maintenance_expense','other_expense',
            'loan_installment','other_payment','job_work_payment',
            'sales_return','material_purchase',
            'investor_capital_refund','investor_return_payment'
        ) AND t.payment_account_id IS NOT NULL
        THEN
            COALESCE(t.amount_input,
                CASE
                    WHEN t.qty_in_kg  > 0 THEN t.qty_in_kg  * COALESCE(t.rate, 0)
                    WHEN t.qty_out_kg > 0 THEN t.qty_out_kg * COALESCE(t.rate, 0)
                    ELSE 0
                END
            ) - COALESCE(t.discount, 0)
        ELSE 0
    END                 AS cash_out,
    t.payment_account_id,
    acc.name            AS account_name,
    acc.type            AS account_type,
    t.cost_center_id,
    cc.name             AS cost_center_name,
    t.reference,
    t.description,
    t.photo_url,
    t.bundle_count,
    t.is_deleted,
    t.deleted_by,
    t.deleted_at,
    t.created_by,
    t.created_at,
    t.updated_by,
    t.updated_at,
    cb.full_name        AS created_by_name
FROM transactions t
LEFT JOIN parties          pa  ON pa.id  = t.party_id
LEFT JOIN products         pr  ON pr.id  = t.product_id
LEFT JOIN materials        ma  ON ma.id  = t.material_id
LEFT JOIN expense_items    ei  ON ei.id  = t.expense_item_id
LEFT JOIN payment_accounts acc ON acc.id = t.payment_account_id
LEFT JOIN cost_centers     cc  ON cc.id  = t.cost_center_id
LEFT JOIN profiles         cb  ON cb.id  = t.created_by;

-- =============================================================================
-- v_cash_position  (depends on v_cashbook)
-- =============================================================================
CREATE OR REPLACE VIEW v_cash_position AS
SELECT
    acc.id,
    acc.name,
    acc.type,
    acc.status,
    COALESCE(SUM(cb.cash_in), 0) - COALESCE(SUM(cb.cash_out), 0) AS balance
FROM payment_accounts acc
LEFT JOIN v_cashbook cb ON cb.payment_account_id = acc.id
    AND cb.is_deleted = false
GROUP BY acc.id, acc.name, acc.type, acc.status;

-- =============================================================================
-- v_pending_rates
-- =============================================================================
CREATE OR REPLACE VIEW v_pending_rates AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    t.party_id,
    pa.name             AS party_name,
    pa.type             AS party_type,
    t.product_id,
    pr.name             AS product_name,
    t.qty_out_kg,
    t.rate,
    t.amount_input,
    t.created_by,
    t.created_at,
    cb.full_name        AS created_by_name,
    (fn_today_dhaka() - t.entry_date) AS days_pending
FROM transactions t
LEFT JOIN parties  pa ON pa.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
LEFT JOIN profiles cb ON cb.id = t.created_by
WHERE t.rate_status = 'pending'
  AND t.is_deleted  = false
  AND (t.status IS NULL OR t.status = 'posted');

-- =============================================================================
-- v_pending_approvals  (from 017_status_filter)
-- =============================================================================
CREATE OR REPLACE VIEW v_pending_approvals AS
SELECT
    t.id,
    t.txn_no,
    t.entry_date,
    t.entry_type,
    t.party_id,
    pa.name             AS party_name,
    t.product_id,
    pr.name             AS product_name,
    t.qty_in_kg,
    t.qty_out_kg,
    t.rate,
    t.amount_input,
    t.discount,
    t.status,
    t.description,
    t.created_by,
    cb.full_name        AS created_by_name,
    t.created_at,
    -- Approval record if exists
    ta.approved_by,
    ap.full_name        AS approved_by_name,
    ta.approved_at,
    ta.approval_note,
    ta.approval_status
FROM transactions t
LEFT JOIN parties  pa ON pa.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
LEFT JOIN profiles cb ON cb.id = t.created_by
LEFT JOIN transaction_approvals ta ON ta.transaction_id = t.id
LEFT JOIN profiles ap ON ap.id = ta.approved_by
WHERE (t.status IN ('pending_approval','draft'))
  AND t.is_deleted = false;

-- =============================================================================
-- v_supplier_ledger  (final — from 019_fix_ledger_id_column.sql)
-- Exposes both `id` (frontend) and `txn_id` (backward compat)
-- =============================================================================
CREATE OR REPLACE VIEW v_supplier_ledger AS
WITH
purchases AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_in_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side,
        t.rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'purchase'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
payments AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('purchase_payment','supplier_advance')
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_in_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side,
        'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'purchase_discount'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
all_rows AS (
    SELECT * FROM purchases
    UNION ALL SELECT * FROM payments
    UNION ALL SELECT * FROM discounts
)
SELECT
    p.id               AS party_id,
    p.name             AS party_name,
    p.phone,
    p.opening_due,
    r.id               AS id,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_in_kg,
    r.rate,
    r.rate_status,
    r.description,
    r.amount,
    r.side,
    CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END AS debit,
    CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END AS credit,
    r.created_at,
    p.opening_due
    + SUM(CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r ON r.party_id = p.id
WHERE p.type = 'supplier';

-- =============================================================================
-- v_customer_ledger  (final — from 019_fix_ledger_id_column.sql)
-- Exposes both `id` (frontend) and `txn_id` (backward compat)
-- =============================================================================
CREATE OR REPLACE VIEW v_customer_ledger AS
WITH
sales AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type, t.product_id, pr.name AS product_name,
        t.qty_out_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0) AS amount,
        'debit' AS side, t.rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sale'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
collections AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type IN ('customer_collection','customer_advance')
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
discounts AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        NULL::uuid AS product_id, NULL::text AS product_name,
        0::numeric AS qty_kg, NULL::numeric AS rate,
        COALESCE(t.amount_input, 0) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    WHERE t.entry_type = 'sales_discount'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
returns AS (
    SELECT party_id,
        t.id, t.txn_no, t.entry_date, t.entry_type,
        t.product_id, pr.name AS product_name,
        t.qty_in_kg AS qty_kg, t.rate,
        COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate, 0)) AS amount,
        'credit' AS side, 'confirmed'::text AS rate_status, t.description, t.created_at
    FROM transactions t
    LEFT JOIN products pr ON pr.id = t.product_id
    WHERE t.entry_type = 'sales_return'
      AND t.is_deleted = false
      AND (t.status IS NULL OR t.status = 'posted')
),
all_rows AS (
    SELECT * FROM sales
    UNION ALL SELECT * FROM collections
    UNION ALL SELECT * FROM discounts
    UNION ALL SELECT * FROM returns
)
SELECT
    p.id               AS party_id,
    p.name             AS party_name,
    p.phone,
    p.opening_due,
    p.credit_limit,
    r.id               AS id,
    r.id               AS txn_id,
    r.txn_no,
    r.entry_date,
    r.entry_type,
    r.product_id,
    r.product_name,
    r.qty_kg,
    r.rate,
    r.rate_status,
    r.description,
    r.amount,
    r.side,
    CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END AS debit,
    CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END AS credit,
    r.created_at,
    p.opening_due
    + SUM(CASE WHEN r.side = 'debit'  THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    - SUM(CASE WHEN r.side = 'credit' THEN r.amount ELSE 0 END)
        OVER (PARTITION BY p.id ORDER BY r.entry_date, r.created_at ROWS UNBOUNDED PRECEDING)
    AS running_balance
FROM parties p
JOIN all_rows r ON r.party_id = p.id
WHERE p.type = 'customer';

-- =============================================================================
-- v_customer_summary  (final — from 026_ma_market_cleanup.sql)
-- =============================================================================
CREATE OR REPLACE VIEW v_customer_summary AS
SELECT
    p.id        AS party_id,
    p.name      AS party_name,
    p.phone,
    p.address,
    p.status,
    p.credit_limit,
    COALESCE(sal.total,  0)                                     AS total_sales,
    COALESCE(rec.total,  0) + COALESCE(disc.total, 0)
        + COALESCE(ret.total, 0)                                AS total_credits,
    p.opening_due + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0) - COALESCE(disc.total, 0)
        - COALESCE(ret.total, 0)                                AS balance,
    COALESCE(sal.sale_count, 0)                                 AS sale_count,
    sal.last_txn_date,
    COALESCE(pend.pending_qty,   0)                             AS pending_qty,
    COALESCE(pend.pending_count, 0)                             AS pending_count
FROM parties p
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total,
        COUNT(*)                                                AS sale_count,
        MAX(entry_date)                                         AS last_txn_date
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
LEFT JOIN (
    SELECT party_id,
        SUM(COALESCE(qty_out_kg, 0)) AS pending_qty,
        COUNT(*)                     AS pending_count
    FROM transactions
    WHERE entry_type   = 'sale'
      AND rate_status  = 'pending'
      AND is_deleted   = false
    GROUP BY party_id
) pend ON pend.party_id = p.id
WHERE p.type = 'customer';

-- =============================================================================
-- v_shop_outstanding  (from 027_market_views.sql)
-- Shop-wise outstanding list with last sale/collection dates
-- =============================================================================
CREATE OR REPLACE VIEW v_shop_outstanding AS
SELECT
  p.id                                                                   AS party_id,
  p.name                                                                 AS party_name,
  p.phone,
  p.address,
  p.status,
  p.credit_limit,
  COALESCE(sal.total,  0)                                                AS total_sales,
  COALESCE(rec.total,  0) + COALESCE(disc.total, 0) + COALESCE(ret.total, 0)
                                                                         AS total_credits,
  p.opening_due
    + COALESCE(sal.total,  0)
    - COALESCE(rec.total,  0)
    - COALESCE(disc.total, 0)
    - COALESCE(ret.total,  0)                                            AS balance,
  COALESCE(sal.sale_count, 0)                                            AS sale_count,
  sal.last_sale_date,
  rec.last_collection_date,
  CASE
    WHEN rec.last_collection_date IS NULL THEN NULL
    ELSE (fn_today_dhaka() - rec.last_collection_date)::int
  END                                                                    AS days_since_collection,
  CASE
    WHEN sal.last_sale_date IS NULL THEN NULL
    ELSE (fn_today_dhaka() - sal.last_sale_date)::int
  END                                                                    AS days_since_sale,
  COALESCE(pend.pending_count, 0)                                        AS pending_rate_count,
  COALESCE(pend.pending_qty,   0)                                        AS pending_rate_kg
FROM parties p
LEFT JOIN (
  SELECT party_id,
    SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) - COALESCE(discount,0)) AS total,
    COUNT(*)                                                                            AS sale_count,
    MAX(entry_date)                                                                     AS last_sale_date
  FROM transactions
  WHERE entry_type = 'sale' AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
) sal ON sal.party_id = p.id
LEFT JOIN (
  SELECT party_id,
    SUM(COALESCE(amount_input, 0))  AS total,
    MAX(entry_date)                 AS last_collection_date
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
  SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate,0))) AS total
  FROM transactions
  WHERE entry_type = 'sales_return' AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
) ret ON ret.party_id = p.id
LEFT JOIN (
  SELECT party_id,
    COUNT(*)                     AS pending_count,
    SUM(COALESCE(qty_out_kg, 0)) AS pending_qty
  FROM transactions
  WHERE entry_type = 'sale' AND rate_status = 'pending' AND is_deleted = false
  GROUP BY party_id
) pend ON pend.party_id = p.id
WHERE p.type = 'customer';

-- =============================================================================
-- v_dashboard  (final — from 026_ma_market_cleanup.sql, market-ledger version)
-- No factory table dependencies (production_batches, etc.)
-- =============================================================================
CREATE OR REPLACE VIEW v_dashboard AS
WITH
cash_pos AS (
    SELECT
        COALESCE(SUM(CASE WHEN type = 'cash' THEN balance ELSE 0 END), 0) AS cash_in_hand,
        COALESCE(SUM(CASE WHEN type = 'bank' THEN balance ELSE 0 END), 0) AS bank_balance
    FROM v_cash_position
    WHERE status = 'active'
),
today_sales AS (
    SELECT
        COALESCE(SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
today_collections AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('customer_collection', 'customer_advance')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
today_expenses AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('expense', 'maintenance_expense', 'other_expense')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
receivables AS (
    SELECT COALESCE(SUM(GREATEST(
        p.opening_due
        + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total,  0),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false
          AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
advances AS (
    SELECT COALESCE(SUM(GREATEST(
        -(p.opening_due
        + COALESCE(sal.total,  0)
        - COALESCE(rec.total,  0)
        - COALESCE(disc.total, 0)
        - COALESCE(ret.total,  0)),
        0
    )), 0) AS total
    FROM parties p
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)) AS total
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false
          AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance')
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return'
          AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
shop_count AS (
    SELECT COUNT(*) AS cnt FROM parties WHERE type = 'customer' AND status = 'active'
),
pending_rates AS (
    SELECT COUNT(*) AS cnt FROM transactions
    WHERE rate_status = 'pending' AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
pending_approvals AS (
    SELECT COUNT(*) AS cnt FROM transactions
    WHERE (status = 'pending_approval' OR status = 'draft') AND is_deleted = false
),
profit_mtd AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN entry_type = 'sale'
                THEN COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
                ELSE 0 END
        ), 0)
        - COALESCE(SUM(
            CASE WHEN entry_type IN ('expense','maintenance_expense','other_expense')
                THEN COALESCE(amount_input, 0) ELSE 0 END
        ), 0) AS net_profit
    FROM transactions
    WHERE entry_date >= date_trunc('month', fn_today_dhaka())::date
      AND entry_date <= fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
tod AS (SELECT fn_today_dhaka() AS d)
SELECT
    tod.d                                          AS today_date,
    cp.cash_in_hand,
    cp.bank_balance,
    cp.cash_in_hand + cp.bank_balance              AS total_cash,
    ts.amount                                      AS today_sales_amount,
    ts.amount                                      AS today_sales,
    0::numeric                                     AS today_sales_kg,
    tc.amount                                      AS today_collections,
    te.amount                                      AS today_expenses,
    0::numeric                                     AS today_production_kg,
    r.total                                        AS receivables_total,
    0::numeric                                     AS payables_total,
    adv.total                                      AS customer_advances_total,
    sc.cnt                                         AS total_shops,
    pr.cnt                                         AS pending_rate_count,
    pa.cnt                                         AS pending_approval_count,
    0::numeric                                     AS wire_stock_value,
    0::numeric                                     AS total_wire_kg,
    0::numeric                                     AS raw_stock_value,
    0::numeric                                     AS zinc_stock_value,
    0::numeric                                     AS kg_at_bhatti,
    pm.net_profit                                  AS pl_net_profit_mtd,
    pm.net_profit                                  AS monthly_profit,
    r.total + cp.cash_in_hand + cp.bank_balance    AS net_position,
    0                                              AS integrity_issue_count
FROM tod
CROSS JOIN cash_pos   cp
CROSS JOIN today_sales ts
CROSS JOIN today_collections tc
CROSS JOIN today_expenses te
CROSS JOIN receivables r
CROSS JOIN advances    adv
CROSS JOIN shop_count  sc
CROSS JOIN pending_rates   pr
CROSS JOIN pending_approvals pa
CROSS JOIN profit_mtd  pm;

-- =============================================================================
-- v_cheques  (final — from 029_cheques_simplify.sql)
-- Includes recovery totals and outstanding_amount for bounced cheques
-- is_overdue / is_upcoming keyed off 'received'/'deposited' only
-- =============================================================================
CREATE OR REPLACE VIEW v_cheques AS
SELECT
  c.*,
  p.name            AS party_name,
  p.phone           AS party_phone,
  COALESCE(r.recovered_total, 0)              AS recovered_total,
  c.amount - COALESCE(r.recovered_total, 0)   AS outstanding_amount,
  CASE
    WHEN c.status IN ('received','deposited')
     AND c.cheque_date < fn_today_dhaka()
    THEN true ELSE false
  END AS is_overdue,
  CASE
    WHEN c.status IN ('received','deposited')
     AND c.cheque_date >= fn_today_dhaka()
     AND c.cheque_date <= fn_today_dhaka() + 7
    THEN true ELSE false
  END AS is_upcoming,
  (fn_today_dhaka() - c.cheque_date) AS days_from_cheque_date
FROM cheques c
JOIN parties p ON p.id = c.party_id
LEFT JOIN (
  SELECT cheque_id, SUM(amount) AS recovered_total
  FROM cheque_recoveries
  GROUP BY cheque_id
) r ON r.cheque_id = c.id
WHERE c.is_deleted IS NOT TRUE;

-- =============================================================================
-- GRANTS
-- =============================================================================
GRANT SELECT ON v_cashbook            TO authenticated;
GRANT SELECT ON v_cash_position       TO authenticated;
GRANT SELECT ON v_pending_rates       TO authenticated;
GRANT SELECT ON v_pending_approvals   TO authenticated;
GRANT SELECT ON v_supplier_ledger     TO authenticated;
GRANT SELECT ON v_customer_ledger     TO authenticated;
GRANT SELECT ON v_customer_summary    TO authenticated;
GRANT SELECT ON v_shop_outstanding    TO authenticated;
GRANT SELECT ON v_dashboard           TO authenticated;
GRANT SELECT ON v_cheques             TO authenticated;
-- =============================================================================
-- 005_market_security.sql
-- MA Market — RLS Policies and Table Grants
--
-- Consolidates final versions from:
--   003_rls.sql, 006_grants.sql, 010_permission_grants.sql,
--   011_txn_approvals.sql, 015_rls_txn_insert_update.sql,
--   016_superadmin_approval_lock.sql, 021_evidence.sql,
--   023_fix_vcashbook_entry_types.sql, 024_market_orders.sql,
--   028_cheques.sql, 029_cheques_simplify.sql
--
-- Run AFTER 004_market_views.sql
-- =============================================================================

-- =============================================================================
-- ENABLE RLS on all tables
-- =============================================================================
ALTER TABLE profiles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_grants      ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_templates   ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log              ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_audit_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_approvals  ENABLE ROW LEVEL SECURITY;
ALTER TABLE parties                ENABLE ROW LEVEL SECURITY;
ALTER TABLE products               ENABLE ROW LEVEL SECURITY;
ALTER TABLE materials              ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_items          ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_accounts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE cost_centers           ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE bhatti_log             ENABLE ROW LEVEL SECURITY;
ALTER TABLE workers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_history         ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_weekly      ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_monthly     ENABLE ROW LEVEL SECURITY;
ALTER TABLE outside_labour_bills   ENABLE ROW LEVEL SECURITY;
ALTER TABLE trips                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE loans                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE books_closed           ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_stock_counts  ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_results           ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_status_history    ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_leads         ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications          ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_evidence   ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_orders          ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_order_items     ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_log             ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheques                ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheque_history         ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheque_recoveries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_settings           ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- PROFILES
-- =============================================================================
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON profiles;
DROP POLICY IF EXISTS "profiles_update_own"          ON profiles;
DROP POLICY IF EXISTS "profiles_insert_sa_only"      ON profiles;
DROP POLICY IF EXISTS "profiles_delete_admin"        ON profiles;

CREATE POLICY "profiles_select_own_or_admin"
    ON profiles FOR SELECT TO authenticated
    USING (auth.uid() = id OR fn_is_admin(auth.uid()));

CREATE POLICY "profiles_update_own"
    ON profiles FOR UPDATE TO authenticated
    USING (auth.uid() = id OR fn_is_admin(auth.uid()))
    WITH CHECK (auth.uid() = id OR fn_is_admin(auth.uid()));

CREATE POLICY "profiles_insert_sa_only"
    ON profiles FOR INSERT TO authenticated
    WITH CHECK (fn_is_super_admin(auth.uid()));

CREATE POLICY "profiles_delete_admin"
    ON profiles FOR DELETE TO authenticated
    USING (fn_is_super_admin(auth.uid()));

-- =============================================================================
-- PERMISSIONS
-- =============================================================================
DROP POLICY IF EXISTS "permissions_select_own_or_admin" ON permissions;
DROP POLICY IF EXISTS "permissions_insert_admin"        ON permissions;
DROP POLICY IF EXISTS "permissions_update_admin"        ON permissions;
DROP POLICY IF EXISTS "permissions_delete_admin"        ON permissions;

CREATE POLICY "permissions_select_own_or_admin"
    ON permissions FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR fn_is_admin(auth.uid()));

CREATE POLICY "permissions_insert_admin"
    ON permissions FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "permissions_update_admin"
    ON permissions FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "permissions_delete_admin"
    ON permissions FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PERMISSION GRANTS (granular per-record grants)
-- =============================================================================
DROP POLICY IF EXISTS "permission_grants_select" ON permission_grants;
DROP POLICY IF EXISTS "permission_grants_insert" ON permission_grants;
DROP POLICY IF EXISTS "permission_grants_delete" ON permission_grants;

CREATE POLICY "permission_grants_select"
    ON permission_grants FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR fn_is_super_admin(auth.uid()));

CREATE POLICY "permission_grants_insert"
    ON permission_grants FOR INSERT TO authenticated
    WITH CHECK (fn_is_super_admin(auth.uid()));

CREATE POLICY "permission_grants_delete"
    ON permission_grants FOR DELETE TO authenticated
    USING (fn_is_super_admin(auth.uid()));

-- =============================================================================
-- PERMISSION TEMPLATES
-- =============================================================================
DROP POLICY IF EXISTS "permission_templates_select" ON permission_templates;
DROP POLICY IF EXISTS "permission_templates_manage" ON permission_templates;

CREATE POLICY "permission_templates_select"
    ON permission_templates FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "permission_templates_manage"
    ON permission_templates FOR ALL TO authenticated
    USING (fn_is_super_admin(auth.uid()))
    WITH CHECK (fn_is_super_admin(auth.uid()));

-- =============================================================================
-- AUDIT LOG  (immutable — no UPDATE or DELETE)
-- =============================================================================
DROP POLICY IF EXISTS "audit_log_select_admin"         ON audit_log;
DROP POLICY IF EXISTS "audit_log_insert_authenticated" ON audit_log;

CREATE POLICY "audit_log_select_admin"
    ON audit_log FOR SELECT TO authenticated
    USING (fn_is_admin(auth.uid()));

CREATE POLICY "audit_log_insert_authenticated"
    ON audit_log FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND performed_by = auth.uid());

-- =============================================================================
-- RATE AUDIT LOG
-- =============================================================================
DROP POLICY IF EXISTS "rate_audit_log_select" ON rate_audit_log;
DROP POLICY IF EXISTS "rate_audit_log_insert" ON rate_audit_log;

CREATE POLICY "rate_audit_log_select"
    ON rate_audit_log FOR SELECT TO authenticated
    USING (fn_is_admin(auth.uid()));

CREATE POLICY "rate_audit_log_insert"
    ON rate_audit_log FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));

-- =============================================================================
-- TRANSACTION APPROVALS
-- =============================================================================
DROP POLICY IF EXISTS "txn_approvals_select" ON transaction_approvals;
DROP POLICY IF EXISTS "txn_approvals_insert" ON transaction_approvals;
DROP POLICY IF EXISTS "txn_approvals_update" ON transaction_approvals;

CREATE POLICY "txn_approvals_select"
    ON transaction_approvals FOR SELECT TO authenticated
    USING (
        transaction_id IN (SELECT id FROM transactions WHERE created_by = auth.uid())
        OR fn_is_admin(auth.uid())
    );

CREATE POLICY "txn_approvals_insert"
    ON transaction_approvals FOR INSERT TO authenticated
    WITH CHECK (fn_is_super_admin(auth.uid()));

CREATE POLICY "txn_approvals_update"
    ON transaction_approvals FOR UPDATE TO authenticated
    USING (fn_is_super_admin(auth.uid()))
    WITH CHECK (fn_is_super_admin(auth.uid()));

-- =============================================================================
-- PARTIES
-- =============================================================================
DROP POLICY IF EXISTS "parties_select_active" ON parties;
DROP POLICY IF EXISTS "parties_insert_admin"  ON parties;
DROP POLICY IF EXISTS "parties_update_admin"  ON parties;
DROP POLICY IF EXISTS "parties_delete_admin"  ON parties;

CREATE POLICY "parties_select_active"
    ON parties FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "parties_insert_admin"
    ON parties FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "parties_update_admin"
    ON parties FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "parties_delete_admin"
    ON parties FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PRODUCTS
-- =============================================================================
DROP POLICY IF EXISTS "products_select_active" ON products;
DROP POLICY IF EXISTS "products_insert_admin"  ON products;
DROP POLICY IF EXISTS "products_update_admin"  ON products;
DROP POLICY IF EXISTS "products_delete_admin"  ON products;

CREATE POLICY "products_select_active"
    ON products FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "products_insert_admin"
    ON products FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "products_update_admin"
    ON products FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "products_delete_admin"
    ON products FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- MATERIALS
-- =============================================================================
DROP POLICY IF EXISTS "materials_select_active" ON materials;
DROP POLICY IF EXISTS "materials_insert_admin"  ON materials;
DROP POLICY IF EXISTS "materials_update_admin"  ON materials;
DROP POLICY IF EXISTS "materials_delete_admin"  ON materials;

CREATE POLICY "materials_select_active"
    ON materials FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "materials_insert_admin"
    ON materials FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "materials_update_admin"
    ON materials FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "materials_delete_admin"
    ON materials FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================
DROP POLICY IF EXISTS "expense_items_select_active" ON expense_items;
DROP POLICY IF EXISTS "expense_items_insert_admin"  ON expense_items;
DROP POLICY IF EXISTS "expense_items_update_admin"  ON expense_items;
DROP POLICY IF EXISTS "expense_items_delete_admin"  ON expense_items;

CREATE POLICY "expense_items_select_active"
    ON expense_items FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "expense_items_insert_admin"
    ON expense_items FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "expense_items_update_admin"
    ON expense_items FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "expense_items_delete_admin"
    ON expense_items FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
DROP POLICY IF EXISTS "payment_accounts_select_active" ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_insert_admin"  ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_update_admin"  ON payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_delete_admin"  ON payment_accounts;

CREATE POLICY "payment_accounts_select_active"
    ON payment_accounts FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "payment_accounts_insert_admin"
    ON payment_accounts FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "payment_accounts_update_admin"
    ON payment_accounts FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "payment_accounts_delete_admin"
    ON payment_accounts FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- COST CENTERS
-- =============================================================================
DROP POLICY IF EXISTS "cost_centers_select_active" ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_insert_admin"  ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_update_admin"  ON cost_centers;
DROP POLICY IF EXISTS "cost_centers_delete_admin"  ON cost_centers;

CREATE POLICY "cost_centers_select_active"
    ON cost_centers FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "cost_centers_insert_admin"
    ON cost_centers FOR INSERT TO authenticated
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "cost_centers_update_admin"
    ON cost_centers FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "cost_centers_delete_admin"
    ON cost_centers FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- TRANSACTIONS  (final — from 023_fix_vcashbook_entry_types.sql)
-- =============================================================================
DROP POLICY IF EXISTS "transactions_select_active"      ON transactions;
DROP POLICY IF EXISTS "transactions_insert_active"      ON transactions;
DROP POLICY IF EXISTS "transactions_update_admin"       ON transactions;
DROP POLICY IF EXISTS "transactions_update_staff"       ON transactions;
DROP POLICY IF EXISTS "transactions_update_superadmin"  ON transactions;
DROP POLICY IF EXISTS "transactions_delete_admin"       ON transactions;

-- SELECT: active users see non-deleted rows; admins see all including deleted
CREATE POLICY "transactions_select_active"
    ON transactions FOR SELECT TO authenticated
    USING (
        fn_is_active(auth.uid())
        AND (is_deleted = false OR fn_is_admin(auth.uid()))
    );

-- INSERT: active users with cashbook create permission; backdate requires explicit grant
CREATE POLICY "transactions_insert_active"
    ON transactions FOR INSERT TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'cashbook', 'create')
        AND (
            fn_can_backdate(auth.uid())
            OR entry_date = fn_today_dhaka()
        )
    );

-- UPDATE: admin + super_admin unrestricted (soft-delete, rate edits, etc.)
CREATE POLICY "transactions_update_superadmin"
    ON transactions FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

-- Staff with can_edit: may update own unposted rows only
CREATE POLICY "transactions_update_staff"
    ON transactions FOR UPDATE TO authenticated
    USING (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'cashbook', 'edit')
        AND created_by = auth.uid()
        AND COALESCE(status, 'posted') NOT IN ('posted', 'cancelled')
    )
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'cashbook', 'edit')
        AND is_deleted = false
        AND COALESCE(status, 'posted') NOT IN ('posted', 'cancelled')
    );

CREATE POLICY "transactions_delete_admin"
    ON transactions FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- PRODUCTION LOG  (legacy factory table — keep RLS for FK safety)
-- =============================================================================
DROP POLICY IF EXISTS "production_log_select_active" ON production_log;
DROP POLICY IF EXISTS "production_log_insert_active" ON production_log;
DROP POLICY IF EXISTS "production_log_update_admin"  ON production_log;
DROP POLICY IF EXISTS "production_log_delete_admin"  ON production_log;

CREATE POLICY "production_log_select_active"
    ON production_log FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "production_log_insert_active"
    ON production_log FOR INSERT TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'production', 'create')
        AND (fn_can_backdate(auth.uid()) OR entry_date = fn_today_dhaka())
    );

CREATE POLICY "production_log_update_admin"
    ON production_log FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "production_log_delete_admin"
    ON production_log FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- BHATTI LOG  (legacy factory table)
-- =============================================================================
DROP POLICY IF EXISTS "bhatti_log_select_active" ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_insert_active" ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_update_admin"  ON bhatti_log;
DROP POLICY IF EXISTS "bhatti_log_delete_admin"  ON bhatti_log;

CREATE POLICY "bhatti_log_select_active"
    ON bhatti_log FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "bhatti_log_insert_active"
    ON bhatti_log FOR INSERT TO authenticated
    WITH CHECK (
        fn_is_active(auth.uid())
        AND fn_has_permission(auth.uid(), 'bhatti', 'create')
        AND (fn_can_backdate(auth.uid()) OR send_date = fn_today_dhaka())
    );

CREATE POLICY "bhatti_log_update_admin"
    ON bhatti_log FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid()))
    WITH CHECK (fn_is_admin(auth.uid()));

CREATE POLICY "bhatti_log_delete_admin"
    ON bhatti_log FOR DELETE TO authenticated
    USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- WORKERS / SALARY HISTORY  (legacy factory tables)
-- =============================================================================
DROP POLICY IF EXISTS "workers_select_active" ON workers;
DROP POLICY IF EXISTS "workers_insert_admin"  ON workers;
DROP POLICY IF EXISTS "workers_update_admin"  ON workers;
DROP POLICY IF EXISTS "workers_delete_admin"  ON workers;

CREATE POLICY "workers_select_active"
    ON workers FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "workers_insert_admin"
    ON workers FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "workers_update_admin"
    ON workers FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "workers_delete_admin"
    ON workers FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "salary_history_select_active" ON salary_history;
DROP POLICY IF EXISTS "salary_history_insert_admin"  ON salary_history;
DROP POLICY IF EXISTS "salary_history_update_admin"  ON salary_history;
DROP POLICY IF EXISTS "salary_history_delete_admin"  ON salary_history;

CREATE POLICY "salary_history_select_active"
    ON salary_history FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "salary_history_insert_admin"
    ON salary_history FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "salary_history_update_admin"
    ON salary_history FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "salary_history_delete_admin"
    ON salary_history FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- ATTENDANCE WEEKLY / MONTHLY  (legacy factory tables)
-- =============================================================================
DROP POLICY IF EXISTS "att_weekly_select_active" ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_insert_active" ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_update_admin"  ON attendance_weekly;
DROP POLICY IF EXISTS "att_weekly_delete_admin"  ON attendance_weekly;

CREATE POLICY "att_weekly_select_active"
    ON attendance_weekly FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "att_weekly_insert_active"
    ON attendance_weekly FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'workers_payroll', 'create'));
CREATE POLICY "att_weekly_update_admin"
    ON attendance_weekly FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "att_weekly_delete_admin"
    ON attendance_weekly FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "att_monthly_select_active" ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_insert_active" ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_update_admin"  ON attendance_monthly;
DROP POLICY IF EXISTS "att_monthly_delete_admin"  ON attendance_monthly;

CREATE POLICY "att_monthly_select_active"
    ON attendance_monthly FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "att_monthly_insert_active"
    ON attendance_monthly FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'workers_payroll', 'create'));
CREATE POLICY "att_monthly_update_admin"
    ON attendance_monthly FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "att_monthly_delete_admin"
    ON attendance_monthly FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- OUTSIDE LABOUR BILLS / TRIPS / LOANS / ASSETS / BOOKS CLOSED / PHYSICAL STOCK
-- =============================================================================
DROP POLICY IF EXISTS "olb_select_active" ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_insert_active" ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_update_admin"  ON outside_labour_bills;
DROP POLICY IF EXISTS "olb_delete_admin"  ON outside_labour_bills;

CREATE POLICY "olb_select_active"
    ON outside_labour_bills FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "olb_insert_active"
    ON outside_labour_bills FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'outside_labour', 'create')
        AND (fn_can_backdate(auth.uid()) OR entry_date = fn_today_dhaka()));
CREATE POLICY "olb_update_admin"
    ON outside_labour_bills FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "olb_delete_admin"
    ON outside_labour_bills FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "trips_select_active" ON trips;
DROP POLICY IF EXISTS "trips_insert_active" ON trips;
DROP POLICY IF EXISTS "trips_update_admin"  ON trips;
DROP POLICY IF EXISTS "trips_delete_admin"  ON trips;

CREATE POLICY "trips_select_active"
    ON trips FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "trips_insert_active"
    ON trips FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'trips', 'create')
        AND (fn_can_backdate(auth.uid()) OR entry_date = fn_today_dhaka()));
CREATE POLICY "trips_update_admin"
    ON trips FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "trips_delete_admin"
    ON trips FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "loans_select_active" ON loans;
DROP POLICY IF EXISTS "loans_insert_admin"  ON loans;
DROP POLICY IF EXISTS "loans_update_admin"  ON loans;
DROP POLICY IF EXISTS "loans_delete_admin"  ON loans;

CREATE POLICY "loans_select_active"
    ON loans FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "loans_insert_admin"
    ON loans FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "loans_update_admin"
    ON loans FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "loans_delete_admin"
    ON loans FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "assets_select_active" ON assets;
DROP POLICY IF EXISTS "assets_insert_admin"  ON assets;
DROP POLICY IF EXISTS "assets_update_admin"  ON assets;
DROP POLICY IF EXISTS "assets_delete_admin"  ON assets;

CREATE POLICY "assets_select_active"
    ON assets FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "assets_insert_admin"
    ON assets FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "assets_update_admin"
    ON assets FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "assets_delete_admin"
    ON assets FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "books_closed_select_active" ON books_closed;
DROP POLICY IF EXISTS "books_closed_insert_admin"  ON books_closed;
DROP POLICY IF EXISTS "books_closed_update_admin"  ON books_closed;
DROP POLICY IF EXISTS "books_closed_delete_admin"  ON books_closed;

CREATE POLICY "books_closed_select_active"
    ON books_closed FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "books_closed_insert_admin"
    ON books_closed FOR INSERT TO authenticated WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "books_closed_update_admin"
    ON books_closed FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "books_closed_delete_admin"
    ON books_closed FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "psc_select_active" ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_insert_active" ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_update_admin"  ON physical_stock_counts;
DROP POLICY IF EXISTS "psc_delete_admin"  ON physical_stock_counts;

CREATE POLICY "psc_select_active"
    ON physical_stock_counts FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "psc_insert_active"
    ON physical_stock_counts FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'stock', 'create'));
CREATE POLICY "psc_update_admin"
    ON physical_stock_counts FOR UPDATE TO authenticated
    USING (fn_is_admin(auth.uid())) WITH CHECK (fn_is_admin(auth.uid()));
CREATE POLICY "psc_delete_admin"
    ON physical_stock_counts FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- TASKS
-- =============================================================================
DROP POLICY IF EXISTS "tasks_select_active"  ON tasks;
DROP POLICY IF EXISTS "tasks_insert_active"  ON tasks;
DROP POLICY IF EXISTS "tasks_update_active"  ON tasks;
DROP POLICY IF EXISTS "tasks_delete_admin"   ON tasks;

CREATE POLICY "tasks_select_active"
    ON tasks FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "tasks_insert_active"
    ON tasks FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_is_admin(auth.uid()));

CREATE POLICY "tasks_update_active"
    ON tasks FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()) AND (assigned_to = auth.uid() OR fn_is_admin(auth.uid())))
    WITH CHECK (fn_is_active(auth.uid()) AND (assigned_to = auth.uid() OR fn_is_admin(auth.uid())));

CREATE POLICY "tasks_delete_admin"
    ON tasks FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

-- Task results, status history, customer leads
DROP POLICY IF EXISTS "task_results_read"   ON task_results;
DROP POLICY IF EXISTS "task_results_insert" ON task_results;

CREATE POLICY "task_results_read"
    ON task_results FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "task_results_insert"
    ON task_results FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND submitted_by = auth.uid());

DROP POLICY IF EXISTS "task_status_hist_read"   ON task_status_history;
DROP POLICY IF EXISTS "task_status_hist_insert" ON task_status_history;

CREATE POLICY "task_status_hist_read"
    ON task_status_history FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "task_status_hist_insert"
    ON task_status_history FOR INSERT TO authenticated WITH CHECK (fn_is_active(auth.uid()));

DROP POLICY IF EXISTS "customer_leads_select" ON customer_leads;
DROP POLICY IF EXISTS "customer_leads_insert" ON customer_leads;
DROP POLICY IF EXISTS "customer_leads_update" ON customer_leads;

CREATE POLICY "customer_leads_select"
    ON customer_leads FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "customer_leads_insert"
    ON customer_leads FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "customer_leads_update"
    ON customer_leads FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()) AND (created_by = auth.uid() OR fn_is_admin(auth.uid())))
    WITH CHECK (fn_is_active(auth.uid()) AND (created_by = auth.uid() OR fn_is_admin(auth.uid())));

-- =============================================================================
-- NOTIFICATIONS
-- =============================================================================
DROP POLICY IF EXISTS "notifications_select_own" ON notifications;
DROP POLICY IF EXISTS "notifications_update_own" ON notifications;
DROP POLICY IF EXISTS "notifications_insert"     ON notifications;

CREATE POLICY "notifications_select_own"
    ON notifications FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR fn_is_admin(auth.uid()));

CREATE POLICY "notifications_update_own"
    ON notifications FOR UPDATE TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

CREATE POLICY "notifications_insert"
    ON notifications FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));

-- =============================================================================
-- TRANSACTION EVIDENCE
-- =============================================================================
DROP POLICY IF EXISTS "evidence_select" ON transaction_evidence;
DROP POLICY IF EXISTS "evidence_insert" ON transaction_evidence;
DROP POLICY IF EXISTS "evidence_update" ON transaction_evidence;

CREATE POLICY "evidence_select"
    ON transaction_evidence FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "evidence_insert"
    ON transaction_evidence FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND added_by = auth.uid());

CREATE POLICY "evidence_update"
    ON transaction_evidence FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()) AND (added_by = auth.uid() OR fn_is_admin(auth.uid())))
    WITH CHECK (fn_is_active(auth.uid()) AND (added_by = auth.uid() OR fn_is_admin(auth.uid())));

-- =============================================================================
-- MARKET ORDERS
-- =============================================================================
DROP POLICY IF EXISTS "market_orders_select"  ON market_orders;
DROP POLICY IF EXISTS "market_orders_insert"  ON market_orders;
DROP POLICY IF EXISTS "market_orders_update"  ON market_orders;
DROP POLICY IF EXISTS "market_orders_delete"  ON market_orders;

CREATE POLICY "market_orders_select"
    ON market_orders FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "market_orders_insert"
    ON market_orders FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND fn_has_permission(auth.uid(), 'customers', 'create'));
CREATE POLICY "market_orders_update"
    ON market_orders FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()) AND (created_by = auth.uid() OR fn_is_admin(auth.uid())))
    WITH CHECK (fn_is_active(auth.uid()) AND (created_by = auth.uid() OR fn_is_admin(auth.uid())));
CREATE POLICY "market_orders_delete"
    ON market_orders FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

DROP POLICY IF EXISTS "market_order_items_select"  ON market_order_items;
DROP POLICY IF EXISTS "market_order_items_insert"  ON market_order_items;
DROP POLICY IF EXISTS "market_order_items_delete"  ON market_order_items;

CREATE POLICY "market_order_items_select"
    ON market_order_items FOR SELECT TO authenticated USING (fn_is_active(auth.uid()));
CREATE POLICY "market_order_items_insert"
    ON market_order_items FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));
CREATE POLICY "market_order_items_delete"
    ON market_order_items FOR DELETE TO authenticated USING (fn_is_admin(auth.uid()));

-- =============================================================================
-- BACKUP LOG
-- =============================================================================
DROP POLICY IF EXISTS "backup_log_select" ON backup_log;
DROP POLICY IF EXISTS "backup_log_insert" ON backup_log;
DROP POLICY IF EXISTS "backup_log_update" ON backup_log;

CREATE POLICY "backup_log_select"
    ON backup_log FOR SELECT TO authenticated USING (fn_is_admin(auth.uid()));
CREATE POLICY "backup_log_insert"
    ON backup_log FOR INSERT TO authenticated WITH CHECK (fn_is_active(auth.uid()));
CREATE POLICY "backup_log_update"
    ON backup_log FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid())) WITH CHECK (fn_is_active(auth.uid()));

-- =============================================================================
-- CHEQUES  (from 028_cheques.sql)
-- =============================================================================
DROP POLICY IF EXISTS "active_users_read_cheques"   ON cheques;
DROP POLICY IF EXISTS "active_users_insert_cheques" ON cheques;
DROP POLICY IF EXISTS "active_users_update_cheques" ON cheques;

CREATE POLICY "active_users_read_cheques"
    ON cheques FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "active_users_insert_cheques"
    ON cheques FOR INSERT TO authenticated
    WITH CHECK (EXISTS (
        SELECT 1 FROM profiles p
        LEFT JOIN permissions pm ON pm.user_id = p.id AND pm.module = 'customers'
        WHERE p.id = auth.uid() AND p.status = 'active'
          AND (p.role IN ('super_admin','admin') OR pm.can_create = true)
    ));

CREATE POLICY "active_users_update_cheques"
    ON cheques FOR UPDATE TO authenticated
    USING (fn_is_active(auth.uid()));

-- CHEQUE HISTORY
DROP POLICY IF EXISTS "active_users_read_cheque_history"   ON cheque_history;
DROP POLICY IF EXISTS "active_users_insert_cheque_history" ON cheque_history;

CREATE POLICY "active_users_read_cheque_history"
    ON cheque_history FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "active_users_insert_cheque_history"
    ON cheque_history FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));

-- CHEQUE RECOVERIES  (from 029_cheques_simplify.sql)
DROP POLICY IF EXISTS "cheque_recoveries_read"   ON cheque_recoveries;
DROP POLICY IF EXISTS "cheque_recoveries_insert" ON cheque_recoveries;

CREATE POLICY "cheque_recoveries_read"
    ON cheque_recoveries FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));

CREATE POLICY "cheque_recoveries_insert"
    ON cheque_recoveries FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()));

-- =============================================================================
-- APP SETTINGS  (from 028_cheques.sql)
-- =============================================================================
DROP POLICY IF EXISTS "anyone_can_read_settings"        ON app_settings;
DROP POLICY IF EXISTS "super_admin_can_update_settings" ON app_settings;

CREATE POLICY "anyone_can_read_settings"
    ON app_settings FOR SELECT TO authenticated USING (true);

CREATE POLICY "super_admin_can_update_settings"
    ON app_settings FOR UPDATE TO authenticated
    USING (EXISTS (
        SELECT 1 FROM profiles WHERE id = auth.uid()
          AND role = 'super_admin' AND status = 'active'
    ));

-- =============================================================================
-- TABLE GRANTS (SELECT / INSERT / UPDATE for authenticated role)
-- =============================================================================
-- Core tables
GRANT SELECT, INSERT, UPDATE, DELETE ON profiles            TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON permissions         TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON permission_grants   TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON permission_templates TO authenticated;
GRANT SELECT, INSERT               ON audit_log             TO authenticated;
GRANT SELECT, INSERT               ON rate_audit_log        TO authenticated;
GRANT SELECT, INSERT, UPDATE       ON transaction_approvals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON parties             TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON products            TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON materials           TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON expense_items       TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON payment_accounts    TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON cost_centers        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON transactions        TO authenticated;
-- Legacy factory tables
GRANT SELECT, INSERT, UPDATE, DELETE ON production_log      TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON bhatti_log          TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON workers             TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON salary_history      TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON attendance_weekly   TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON attendance_monthly  TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON outside_labour_bills TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON trips               TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON loans               TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON assets              TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON books_closed        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON physical_stock_counts TO authenticated;
-- Feature tables
GRANT SELECT, INSERT, UPDATE, DELETE ON tasks               TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON task_results        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON task_status_history TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON customer_leads      TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON notifications       TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON transaction_evidence TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON market_orders       TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON market_order_items  TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON backup_log          TO authenticated;
GRANT SELECT, INSERT, UPDATE         ON cheques             TO authenticated;
GRANT SELECT, INSERT               ON cheque_history        TO authenticated;
GRANT SELECT, INSERT               ON cheque_recoveries     TO authenticated;
GRANT SELECT, UPDATE               ON app_settings          TO authenticated;
-- =============================================================================
-- 006_market_seed.sql
-- MA Market — Initial Seed Data
--
-- Consolidates final versions from:
--   005_seed.sql, 012_permission_templates.sql, 028_cheques.sql (app_settings)
--
-- All inserts are idempotent: ON CONFLICT ... DO NOTHING
-- Run AFTER 005_market_security.sql
-- =============================================================================

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
INSERT INTO payment_accounts (name, type, status) VALUES
    ('Cash in Hand', 'cash', 'active'),
    ('Bank - Main',  'bank', 'active'),
    ('Bank - Other', 'bank', 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- COST CENTERS
-- =============================================================================
INSERT INTO cost_centers (name, status) VALUES
    ('GI PRODUCTION', 'active'),
    ('BHATTI',        'active'),
    ('ADMIN',         'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PRODUCTS
-- GI Wire (coating_kg_per_1000 = 40 means 40g zinc absorbed per 1000g output)
-- Black Wire and others: coating = 0
-- =============================================================================

-- Black Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BW-08',  'Black Wire 8',    'black_wire', '8',    'KG', 0, 0, 0, 'active'),
    ('BW-09',  'Black Wire 9',    'black_wire', '9',    'KG', 0, 0, 0, 'active'),
    ('BW-10',  'Black Wire 10',   'black_wire', '10',   'KG', 0, 0, 0, 'active'),
    ('BW-11',  'Black Wire 11',   'black_wire', '11',   'KG', 0, 0, 0, 'active'),
    ('BW-115', 'Black Wire 11.5', 'black_wire', '11.5', 'KG', 0, 0, 0, 'active'),
    ('BW-12',  'Black Wire 12',   'black_wire', '12',   'KG', 0, 0, 0, 'active'),
    ('BW-125', 'Black Wire 12.5', 'black_wire', '12.5', 'KG', 0, 0, 0, 'active'),
    ('BW-13',  'Black Wire 13',   'black_wire', '13',   'KG', 0, 0, 0, 'active'),
    ('BW-135', 'Black Wire 13.5', 'black_wire', '13.5', 'KG', 0, 0, 0, 'active'),
    ('BW-14',  'Black Wire 14',   'black_wire', '14',   'KG', 0, 0, 0, 'active'),
    ('BW-145', 'Black Wire 14.5', 'black_wire', '14.5', 'KG', 0, 0, 0, 'active'),
    ('BW-15',  'Black Wire 15',   'black_wire', '15',   'KG', 0, 0, 0, 'active'),
    ('BW-16',  'Black Wire 16',   'black_wire', '16',   'KG', 0, 0, 0, 'active'),
    ('BW-165', 'Black Wire 16.5', 'black_wire', '16.5', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- Black Wire Pora
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BWP-10', 'Black Wire Pora 10', 'black_wire_pora', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('GI-08',  'GI Wire 8',    'gi_wire', '8',    'KG', 0, 0, 40, 'active'),
    ('GI-09',  'GI Wire 9',    'gi_wire', '9',    'KG', 0, 0, 40, 'active'),
    ('GI-10',  'GI Wire 10',   'gi_wire', '10',   'KG', 0, 0, 40, 'active'),
    ('GI-11',  'GI Wire 11',   'gi_wire', '11',   'KG', 0, 0, 40, 'active'),
    ('GI-115', 'GI Wire 11.5', 'gi_wire', '11.5', 'KG', 0, 0, 40, 'active'),
    ('GI-12',  'GI Wire 12',   'gi_wire', '12',   'KG', 0, 0, 40, 'active'),
    ('GI-125', 'GI Wire 12.5', 'gi_wire', '12.5', 'KG', 0, 0, 40, 'active'),
    ('GI-13',  'GI Wire 13',   'gi_wire', '13',   'KG', 0, 0, 40, 'active'),
    ('GI-135', 'GI Wire 13.5', 'gi_wire', '13.5', 'KG', 0, 0, 40, 'active'),
    ('GI-14',  'GI Wire 14',   'gi_wire', '14',   'KG', 0, 0, 40, 'active'),
    ('GI-145', 'GI Wire 14.5', 'gi_wire', '14.5', 'KG', 0, 0, 40, 'active'),
    ('GI-15',  'GI Wire 15',   'gi_wire', '15',   'KG', 0, 0, 40, 'active'),
    ('GI-16',  'GI Wire 16',   'gi_wire', '16',   'KG', 0, 0, 40, 'active'),
    ('GI-165', 'GI Wire 16.5', 'gi_wire', '16.5', 'KG', 0, 0, 40, 'active')
ON CONFLICT (code) DO NOTHING;

-- Jhar Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('JW-10', 'Jhar Wire 10', 'jhar_wire', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Scrap
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('SCRAP-01', 'GI Scrap', 'scrap', NULL, 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- =============================================================================
-- MATERIALS
-- =============================================================================
INSERT INTO materials (name, unit, category, opening_qty, opening_rate, status) VALUES
    ('Rod',               'KG',   'raw',       0, 0, 'active'),
    ('Zinc',              'KG',   'raw',       0, 0, 'active'),
    ('Lead-Shisha',       'KG',   'raw',       0, 0, 'active'),
    ('Bhushi',            'KG',   'raw',       0, 0, 'active'),
    ('Chemical',          'KG',   'raw',       0, 0, 'active'),
    ('Aluminium',         'KG',   'raw',       0, 0, 'active'),
    ('Ammonium Chloride', 'KG',   'raw',       0, 0, 'active'),
    ('Packaging',         'KG',   'packaging', 0, 0, 'active'),
    ('Sala-Chot',         'Yard', 'raw',       0, 0, 'active'),
    ('Kostip',            'PCS',  'packaging', 0, 0, 'active'),
    ('Plastic Roll',      'ROLL', 'packaging', 0, 0, 'active'),
    ('Packaging Tape',    'PCS',  'packaging', 0, 0, 'active'),
    ('Label-Tag',         'PCS',  'packaging', 0, 0, 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Bearing',                    'repairs_spares', 'active'),
    ('Machine Spare',              'repairs_spares', 'active'),
    ('Machine Spare Hotdip/Vatti', 'repairs_spares', 'active'),
    ('Bhatti Pot',                 'repairs_spares', 'active'),
    ('Bhatti Repair',              'repairs_spares', 'active'),
    ('Repair & Maintenance',       'repairs_spares', 'active'),
    ('Electricity',                'utilities_rent', 'active'),
    ('Water Bill',                 'utilities_rent', 'active'),
    ('Net Bill',                   'utilities_rent', 'active'),
    ('Factory Rent',               'utilities_rent', 'active'),
    ('Tea & Snacks',               'food',           'active'),
    ('Lunch',                      'food',           'active'),
    ('Local Transport',            'local_transport','active'),
    ('Truck Transport',            'truck',          'active'),
    ('Guard Salary',               'wages_expense',  'active'),
    ('Staff Salary',               'wages_expense',  'active'),
    ('GI Labour',                  'wages_expense',  'active'),
    ('Bhatti Labour',              'wages_expense',  'active'),
    ('Office',                     'office_other',   'active'),
    ('Other',                      'office_other',   'active'),
    ('Loan Interest',              'finance',        'active'),
    ('Investor Monthly Return',    'finance',        'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PARTIES (internal use)
-- =============================================================================
INSERT INTO parties (name, type, opening_due, credit_limit, status) VALUES
    ('FACTORY STORE', 'internal', 0, 0, 'active'),
    ('LOCAL CASH',    'internal', 0, 0, 'active')
ON CONFLICT DO NOTHING;

-- =============================================================================
-- PERMISSION TEMPLATES  (from 012_permission_templates.sql)
-- =============================================================================
INSERT INTO permission_templates (name, label_bn, keys) VALUES

  ('accounts_staff',
   'একাউন্টস স্টাফ',
   ARRAY[
     'cashbook.view','cashbook.create','cashbook.entry_expense',
     'cashbook.entry_other_payment','cashbook.entry_other_receipt',
     'cashbook.view_balance','reports.cashbook_report'
   ]),

  ('sales_staff',
   'বিক্রয় স্টাফ',
   ARRAY[
     'sales.view','sales.create','customers.view','customers.view_ledger',
     'cashbook.entry_sale','cashbook.entry_customer_collection',
     'cashbook.entry_customer_advance'
   ]),

  ('purchase_staff',
   'ক্রয় স্টাফ',
   ARRAY[
     'purchase.view','purchase.create','suppliers.view','suppliers.view_ledger',
     'cashbook.entry_purchase','cashbook.entry_purchase_payment',
     'cashbook.entry_supplier_advance'
   ]),

  ('production_supervisor',
   'উৎপাদন সুপারভাইজার',
   ARRAY[
     'production.view','production.create','production.batch_entry',
     'stock.view','stock.physical_count','bhatti.view','bhatti.create'
   ]),

  ('payroll_manager',
   'পেরোল ম্যানেজার',
   ARRAY[
     'workers_payroll.view','workers_payroll.create','workers_payroll.view_attendance',
     'workers_payroll.edit_attendance','workers_payroll.view_salary',
     'workers_payroll.process_payroll','outside_labour.view','outside_labour.create',
     'trips.view','trips.create'
   ]),

  ('storekeeper',
   'স্টোরকিপার',
   ARRAY[
     'stock.view','stock.view_all_products','stock.physical_count',
     'production.view','purchase.view'
   ]),

  ('attendance_operator',
   'হাজিরা অপারেটর',
   ARRAY[
     'workers_payroll.view','workers_payroll.view_attendance',
     'workers_payroll.edit_attendance'
   ]),

  ('transport_operator',
   'ট্রান্সপোর্ট অপারেটর',
   ARRAY['trips.view','trips.create','trips.view_driver_ledger']),

  ('readonly_auditor',
   'শুধু পড়ার অ্যাক্সেস',
   ARRAY[
     'cashbook.view','sales.view','purchase.view','production.view',
     'stock.view','suppliers.view','customers.view','workers_payroll.view','reports.view'
   ]),

  ('data_entry_basic',
   'বেসিক ডেটা এন্ট্রি',
   ARRAY[
     'cashbook.view','cashbook.create','cashbook.entry_sale',
     'cashbook.entry_purchase','cashbook.entry_expense'
   ])

ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- APP SETTINGS — Brand configuration  (from 028_cheques.sql)
-- =============================================================================
INSERT INTO app_settings (key, value) VALUES
    ('brand_primary',   'টানেল ব্রান্ড'),
    ('brand_secondary', 'তলোয়ার মার্কা'),
    ('brand_address',   ''),
    ('brand_phone',     ''),
    ('brand_footer',    'এই বিবৃতি MA Market সিস্টেম থেকে তৈরি।'),
    ('brand_show_sig',  'true')
ON CONFLICT (key) DO NOTHING;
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
