-- =============================================================================
-- Migration 014: CRM Tables — Customer Notes and Commitments
-- MA Market Intelligent Market Planner enhancement
--
-- New tables:
--   • customer_notes      — meeting notes, feedback, complaints, voice drafts
--   • customer_commitments — two-way commitment tracking
-- =============================================================================

-- ── 1. CUSTOMER NOTES ─────────────────────────────────────────────────────────
-- Chronological customer relationship history.
-- Never replaces original financial records.
CREATE TABLE IF NOT EXISTS customer_notes (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id         uuid NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    note_type        text NOT NULL DEFAULT 'general'
                         CHECK (note_type IN (
                             'meeting',          -- visit conversation notes
                             'feedback',         -- product/service feedback
                             'complaint',        -- customer complaint
                             'complaint_resolved',
                             'request',          -- product or service request
                             'preference',       -- business preference noted
                             'general',          -- general relationship note
                             'voice_draft'       -- voice-captured draft (requires confirmation)
                         )),
    content          text NOT NULL,
    is_private       bool NOT NULL DEFAULT false,  -- only visible to creator
    -- Link to source records
    related_visit_id uuid REFERENCES plan_visits(id) ON DELETE SET NULL,
    -- Meta
    created_by       uuid NOT NULL REFERENCES profiles(id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cn_party_id   ON customer_notes(party_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cn_visit_id   ON customer_notes(related_visit_id) WHERE related_visit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cn_type       ON customer_notes(note_type);

DROP TRIGGER IF EXISTS trg_cn_updated_at ON customer_notes;
CREATE TRIGGER trg_cn_updated_at BEFORE UPDATE ON customer_notes
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 2. CUSTOMER COMMITMENTS ───────────────────────────────────────────────────
-- Two-way commitment tracking: customer-to-us and us-to-customer.
-- These are CRM records only — no financial effect.
CREATE TABLE IF NOT EXISTS customer_commitments (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    party_id         uuid NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    direction        text NOT NULL
                         CHECK (direction IN (
                             'customer_to_us',  -- customer promised something
                             'us_to_customer'   -- we promised something
                         )),
    description      text NOT NULL,
    due_date         date,
    status           text NOT NULL DEFAULT 'pending'
                         CHECK (status IN (
                             'pending', 'completed', 'partial',
                             'overdue', 'cancelled', 'rescheduled'
                         )),
    -- Link to source records
    related_visit_id uuid REFERENCES plan_visits(id) ON DELETE SET NULL,
    related_note_id  uuid REFERENCES customer_notes(id) ON DELETE SET NULL,
    -- Completion
    completion_note  text,
    completed_at     timestamptz,
    rescheduled_to   date,
    -- Meta
    created_by       uuid NOT NULL REFERENCES profiles(id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cc_party_id  ON customer_commitments(party_id, due_date);
CREATE INDEX IF NOT EXISTS idx_cc_status    ON customer_commitments(status) WHERE status IN ('pending','partial');
CREATE INDEX IF NOT EXISTS idx_cc_due_date  ON customer_commitments(due_date) WHERE status IN ('pending','partial');

DROP TRIGGER IF EXISTS trg_cc_updated_at ON customer_commitments;
CREATE TRIGGER trg_cc_updated_at BEFORE UPDATE ON customer_commitments
    FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();

-- ── 3. RLS ────────────────────────────────────────────────────────────────────
ALTER TABLE customer_notes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_commitments ENABLE ROW LEVEL SECURITY;

-- customer_notes: private notes only visible to creator; non-private visible to all active users
CREATE POLICY "cn_select" ON customer_notes FOR SELECT TO authenticated
    USING (
        fn_is_active(auth.uid()) AND (
            is_private = false
            OR created_by = auth.uid()
            OR fn_is_admin(auth.uid())
        )
    );
CREATE POLICY "cn_insert" ON customer_notes FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "cn_update" ON customer_notes FOR UPDATE TO authenticated
    USING (created_by = auth.uid() OR fn_is_admin(auth.uid()));
CREATE POLICY "cn_delete" ON customer_notes FOR DELETE TO authenticated
    USING (created_by = auth.uid() OR fn_is_super_admin(auth.uid()));

-- customer_commitments: visible to all active users; created/updated by own or admin
CREATE POLICY "cc_select" ON customer_commitments FOR SELECT TO authenticated
    USING (fn_is_active(auth.uid()));
CREATE POLICY "cc_insert" ON customer_commitments FOR INSERT TO authenticated
    WITH CHECK (fn_is_active(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "cc_update" ON customer_commitments FOR UPDATE TO authenticated
    USING (created_by = auth.uid() OR fn_is_admin(auth.uid()));
CREATE POLICY "cc_delete" ON customer_commitments FOR DELETE TO authenticated
    USING (created_by = auth.uid() OR fn_is_super_admin(auth.uid()));

-- ── 4. Grants ─────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE        ON customer_notes       TO authenticated;
GRANT SELECT, INSERT, UPDATE        ON customer_commitments TO authenticated;
GRANT DELETE                        ON customer_notes       TO authenticated;
GRANT DELETE                        ON customer_commitments TO authenticated;
