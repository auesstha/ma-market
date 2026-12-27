-- =============================================================================
-- Migration 015: Idempotency, Duplicate Protection, and Accounting Doctor
-- MA Market enhancements
--
-- Changes:
--   1. Add operation_id column to transactions for server-side idempotency
--   2. Add duplicate_check_log table for similarity-based duplicate warnings
--   3. Add return_reason column to transactions for return reason analysis
--   4. Add health_check_log table for Accounting Doctor findings
-- =============================================================================

-- ── 1. OPERATION ID — Server-side idempotency ─────────────────────────────────
-- Prevents duplicate financial postings when network drops after submission.
-- Clients include a stable operation_id in every mutation.
-- A unique constraint ensures only one committed transaction per intended operation.

ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS operation_id text;

-- Partial unique index: only enforce uniqueness on non-deleted transactions.
-- Soft-deleted rows are excluded so a cancelled transaction doesn't block retry.
CREATE UNIQUE INDEX IF NOT EXISTS uq_txn_operation_id
    ON transactions (operation_id)
    WHERE operation_id IS NOT NULL AND is_deleted = false;

COMMENT ON COLUMN transactions.operation_id IS
    'Client-generated stable UUID for idempotency. Prevents duplicate postings when network drops after server commit.';

-- ── 2. RETURN REASONS — Structured return reason tracking ─────────────────────
-- Adds structured return reason to existing sales_return transactions.
-- Distinct from financial reversal amounts which remain in existing columns.

ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS return_reason text
        CHECK (return_reason IN (
            'incorrect_size',
            'incorrect_category',
            'quality_issue',
            'weight_discrepancy',
            'damaged',
            'packaging_problem',
            'excess_delivery',
            'incorrect_delivery',
            'order_change',
            'rate_disagreement',
            'unknown',
            'other'
        ));

ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS return_reason_note text;

COMMENT ON COLUMN transactions.return_reason IS
    'Structured return reason code for return_reason analysis. Only populated on sales_return entry type.';

-- ── 3. HEALTH CHECK LOG — Accounting Doctor findings persistence ─────────────
-- Records Accounting Doctor check results so findings can be reviewed later.
-- READ-ONLY findings: this table never modifies financial records.

CREATE TABLE IF NOT EXISTS health_check_log (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    check_id        text NOT NULL,          -- e.g. 'dup_txn_no', 'confirmed_zero_rate'
    category        text NOT NULL,
    severity        text NOT NULL CHECK (severity IN ('critical','warning','info','healthy')),
    title           text NOT NULL,
    description     text NOT NULL,
    finding_count   integer NOT NULL DEFAULT 0,
    finding_amount  numeric,
    finding_detail  jsonb,
    resolved        bool NOT NULL DEFAULT false,
    resolved_note   text,
    resolved_by     uuid REFERENCES profiles(id),
    resolved_at     timestamptz,
    run_at          timestamptz NOT NULL DEFAULT now(),
    run_by          uuid NOT NULL REFERENCES profiles(id)
);

CREATE INDEX IF NOT EXISTS idx_hcl_run_at   ON health_check_log(run_at DESC);
CREATE INDEX IF NOT EXISTS idx_hcl_severity ON health_check_log(severity) WHERE resolved = false;

COMMENT ON TABLE health_check_log IS
    'Accounting Doctor findings log. Never modified by Doctor itself — only Admin can mark as resolved.';

-- ── 4. RLS for health_check_log ───────────────────────────────────────────────
ALTER TABLE health_check_log ENABLE ROW LEVEL SECURITY;

-- Idempotent policy creation (PostgreSQL has no CREATE POLICY IF NOT EXISTS)
DO $$ BEGIN
    CREATE POLICY "admin_can_view_health_check_log" ON health_check_log
        FOR SELECT USING (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE profiles.id = auth.uid()
                AND profiles.role IN ('admin', 'super_admin')
                AND profiles.status = 'active'
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "admin_can_insert_health_check_log" ON health_check_log
        FOR INSERT WITH CHECK (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE profiles.id = auth.uid()
                AND profiles.role IN ('admin', 'super_admin')
                AND profiles.status = 'active'
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "super_admin_can_update_health_check_log" ON health_check_log
        FOR UPDATE USING (
            EXISTS (
                SELECT 1 FROM profiles
                WHERE profiles.id = auth.uid()
                AND profiles.role = 'super_admin'
                AND profiles.status = 'active'
            )
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 5. GRANT ──────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT ON health_check_log TO authenticated;
GRANT UPDATE (resolved, resolved_note, resolved_by, resolved_at) ON health_check_log TO authenticated;
