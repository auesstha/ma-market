-- =============================================================================
-- Migration 016: System Health Monitoring Center
-- MA Market — Error Source Detection, Incident Tracking, Diagnostics
--
-- Tables added:
--   system_events    — raw diagnostic events (super_admin view only)
--   system_incidents — grouped / fingerprinted incidents
--   sys_incident_occurrences — per-event details linked to incident
--   sys_incident_notes       — investigation notes per incident
--
-- All tables: super_admin SELECT; authenticated INSERT (narrow fields only).
-- Financial records are NEVER touched by this migration.
-- =============================================================================

-- ── 1. SYSTEM EVENTS ─────────────────────────────────────────────────────────
-- Raw diagnostic events submitted by the client.
-- Events may be submitted before full auth (pre-auth technical events only).
-- Sensitive fields (tokens, passwords, keys) must be sanitized before insert.

CREATE TABLE IF NOT EXISTS system_events (
    id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Classification
    event_type      text    NOT NULL,   -- 'startup_failure','auth_error','api_error','crash',
                                        --  'offline_snapshot','sync_error','pwa_error',
                                        --  'financial_uncertain','duplicate_prevented','recovery','info'
    source_category text    NOT NULL,   -- 'internet','hosting','supabase','auth','database',
                                        --  'rls','app_code','pwa','indexeddb','offline',
                                        --  'device','unknown'
    severity        text    NOT NULL    CHECK (severity IN ('critical','high','medium','low','info'))
                            DEFAULT 'medium',

    -- Fingerprint for grouping (normalized, not raw)
    fingerprint     text,               -- sha-like stable key: category+code+module

    -- Error details (sanitized)
    error_code      text,               -- HTTP status or PG code or custom
    error_message   text,               -- truncated, sanitized
    stack_signature text,               -- top 2-3 normalized frames only

    -- Context
    app_module      text,               -- 'auth','cashbook','ledger','sync','pwa','startup',…
    route_template  text,               -- '/ledger/customer/:id'
    startup_stage   text,               -- last completed stage if startup failure
    network_status  text,               -- 'online','offline','slow','no_server'
    app_version     text,               -- from import.meta.env.VITE_APP_VERSION
    sw_version      text,               -- service worker version
    db_schema_ver   integer,            -- local IndexedDB schema version

    -- Timing
    occurred_at     timestamptz NOT NULL DEFAULT now(),
    upload_at       timestamptz DEFAULT now(),  -- when it arrived at server
    duration_ms     integer,            -- operation duration

    -- Recovery
    recovery_attempted bool DEFAULT false,
    recovery_outcome   text,            -- 'succeeded','failed','partial','skipped'

    -- Idempotency — prevent duplicate uploads of same offline event
    client_event_id uuid UNIQUE,        -- stable ID generated on client at event time

    -- Device (pseudonymous only — no personal identifiers)
    install_id      text,               -- random persistent ID generated at first install
    browser_family  text,               -- 'Chrome','Firefox','Safari'
    os_family       text,               -- 'Android','iOS','Windows'
    is_pwa          bool,

    -- Operation reference (for financial uncertainty tracking)
    operation_id    text,               -- matches transactions.operation_id
    related_incident_id uuid,           -- forward link (populated by grouping job)

    -- Who
    user_id         uuid REFERENCES profiles(id) ON DELETE SET NULL,

    -- Raw payload (must be sanitized — no tokens, passwords, keys)
    extra_context   jsonb
);

CREATE INDEX IF NOT EXISTS idx_se_occurred_at    ON system_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_se_fingerprint    ON system_events(fingerprint) WHERE fingerprint IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_se_severity       ON system_events(severity, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_se_event_type     ON system_events(event_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_se_operation_id   ON system_events(operation_id) WHERE operation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_se_user_id        ON system_events(user_id) WHERE user_id IS NOT NULL;

COMMENT ON TABLE system_events IS
    'Raw diagnostic events. Super Admin read. Authenticated insert (sanitized). Financial records never modified.';

-- ── 2. SYSTEM INCIDENTS ────────────────────────────────────────────────────────
-- Grouped / fingerprinted incidents derived from system_events.
-- Created by the client grouping logic or manually by Super Admin.

CREATE TABLE IF NOT EXISTS system_incidents (
    id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Identity
    fingerprint     text    NOT NULL UNIQUE,
    title           text    NOT NULL,
    title_bn        text,               -- Bengali title

    -- Classification
    event_type      text    NOT NULL,
    source_category text    NOT NULL,
    severity        text    NOT NULL    CHECK (severity IN ('critical','high','medium','low','info')),
    confirmed_cause text,               -- 'confirmed','probable','possible','unknown'

    -- Explanation
    description_bn  text,               -- Bengali explanation
    evidence        jsonb,              -- supporting diagnostic facts
    recommended_steps jsonb,            -- ordered list of investigation steps

    -- Occurrence stats
    first_occurred_at  timestamptz NOT NULL,
    last_occurred_at   timestamptz NOT NULL,
    occurrence_count   integer NOT NULL DEFAULT 1,
    affected_devices   text[],
    affected_versions  text[],

    -- Workflow status
    status          text    NOT NULL    CHECK (status IN (
                                            'new','acknowledged','investigating',
                                            'cause_identified','fix_in_progress',
                                            'monitoring','resolved','reopened',
                                            'expected','cannot_reproduce'
                                        )) DEFAULT 'new',
    resolved_at     timestamptz,
    resolved_by     uuid REFERENCES profiles(id),
    resolution_note text,

    -- Regression tracking
    previous_resolution_at timestamptz,
    is_regression   bool DEFAULT false,

    -- Timestamps
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_si_severity       ON system_incidents(severity, last_occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_si_status         ON system_incidents(status) WHERE status NOT IN ('resolved','expected');
CREATE INDEX IF NOT EXISTS idx_si_last_occurred  ON system_incidents(last_occurred_at DESC);

COMMENT ON TABLE system_incidents IS
    'Grouped incidents derived from system_events. Super Admin only.';

-- ── 3. INCIDENT NOTES ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sys_incident_notes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id uuid NOT NULL REFERENCES system_incidents(id) ON DELETE CASCADE,
    note        text NOT NULL,
    note_type   text NOT NULL DEFAULT 'investigation'
                    CHECK (note_type IN ('investigation','root_cause','fix','verification','other')),
    created_by  uuid NOT NULL REFERENCES profiles(id),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sin_incident_id ON sys_incident_notes(incident_id, created_at DESC);

-- ── 4. HEALTH CHECK RESULTS ────────────────────────────────────────────────────
-- Individual timed diagnostic check results (run by Super Admin).
CREATE TABLE IF NOT EXISTS sys_health_checks (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id          uuid NOT NULL,          -- groups checks from one "run full diagnostics" action
    layer           text NOT NULL,          -- 'device','network','hosting','supabase','application'
    check_name      text NOT NULL,          -- 'supabase_api','auth_service','database_rpc',…
    check_name_bn   text,
    status          text NOT NULL           CHECK (status IN ('pass','fail','warn','timeout','skipped','unknown')),
    duration_ms     integer,
    http_status     integer,
    error_code      text,
    error_message   text,
    extra           jsonb,
    checked_at      timestamptz NOT NULL DEFAULT now(),
    checked_by      uuid NOT NULL REFERENCES profiles(id)
);

CREATE INDEX IF NOT EXISTS idx_shc_run_id     ON sys_health_checks(run_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_shc_checked_at ON sys_health_checks(checked_at DESC);

-- ── 5. RLS ────────────────────────────────────────────────────────────────────

ALTER TABLE system_events         ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_incidents      ENABLE ROW LEVEL SECURITY;
ALTER TABLE sys_incident_notes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE sys_health_checks     ENABLE ROW LEVEL SECURITY;

-- system_events: super_admin view; authenticated insert (client event upload)
-- Using DO blocks for idempotency (no CREATE POLICY IF NOT EXISTS in PostgreSQL)
DO $$ BEGIN
    CREATE POLICY "super_admin_view_system_events" ON system_events
        FOR SELECT USING (
            EXISTS (SELECT 1 FROM profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.role = 'super_admin'
                    AND profiles.status = 'active')
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "authenticated_insert_system_events" ON system_events
        FOR INSERT WITH CHECK (
            EXISTS (SELECT 1 FROM profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.status = 'active')
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "super_admin_manage_system_incidents" ON system_incidents
        FOR ALL USING (
            EXISTS (SELECT 1 FROM profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.role = 'super_admin'
                    AND profiles.status = 'active')
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "super_admin_manage_incident_notes" ON sys_incident_notes
        FOR ALL USING (
            EXISTS (SELECT 1 FROM profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.role = 'super_admin'
                    AND profiles.status = 'active')
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE POLICY "super_admin_manage_health_checks" ON sys_health_checks
        FOR ALL USING (
            EXISTS (SELECT 1 FROM profiles
                    WHERE profiles.id = auth.uid()
                    AND profiles.role = 'super_admin'
                    AND profiles.status = 'active')
        );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 6. GRANTS ─────────────────────────────────────────────────────────────────
GRANT SELECT, INSERT ON system_events      TO authenticated;
GRANT SELECT, INSERT, UPDATE ON system_incidents TO authenticated;
GRANT SELECT, INSERT ON sys_incident_notes TO authenticated;
GRANT SELECT, INSERT ON sys_health_checks  TO authenticated;

-- ── 7. SAFE DIAGNOSTIC RPC ────────────────────────────────────────────────────
-- Read-only. Returns basic DB reachability + schema info. No business data exposed.
CREATE OR REPLACE FUNCTION fn_diagnostic_ping()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    _result jsonb;
BEGIN
    -- Only super_admin may call
    IF NOT EXISTS (
        SELECT 1 FROM profiles
        WHERE profiles.id = auth.uid()
        AND profiles.role = 'super_admin'
        AND profiles.status = 'active'
    ) THEN
        RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
    END IF;

    SELECT jsonb_build_object(
        'db_ok',          true,
        'server_time',    now(),
        'schema_version', 16,
        'table_counts',   jsonb_build_object(
            'system_events',    (SELECT COUNT(*) FROM system_events),
            'system_incidents', (SELECT COUNT(*) FROM system_incidents WHERE status NOT IN ('resolved','expected')),
            'health_checks',    (SELECT COUNT(*) FROM sys_health_checks WHERE checked_at > now() - interval '24 hours')
        )
    ) INTO _result;

    RETURN _result;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_diagnostic_ping() TO authenticated;

-- ── 8. EVENT RETENTION FUNCTION ───────────────────────────────────────────────
-- Call periodically to prune old routine events (keeps incidents intact).
-- Never deletes from financial tables.
CREATE OR REPLACE FUNCTION fn_purge_old_diagnostic_events(days_to_keep integer DEFAULT 30)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE deleted_count integer;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM profiles
        WHERE profiles.id = auth.uid()
        AND profiles.role = 'super_admin'
        AND profiles.status = 'active'
    ) THEN
        RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
    END IF;

    DELETE FROM system_events
    WHERE occurred_at < now() - (days_to_keep || ' days')::interval
      AND severity IN ('info','low');

    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_purge_old_diagnostic_events(integer) TO authenticated;
