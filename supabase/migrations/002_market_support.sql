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
