-- =============================================================================
-- Migration 018: Mandatory Wire-Size Bundle Policy
-- =============================================================================
-- Enforces the authoritative bundle-weight-by-size rule at the DB level for
-- all NEW INSERT operations on transactions (entry_type='sale').
--
-- Policy:
--   Sizes 8–16  → 50 KG per bundle
--   Sizes 18, 22, 24, 25 → 25 KG per bundle
--
-- Historical records (created before this migration's effective_date, or
-- explicitly marked with a note) are exempt — the trigger checks using the
-- effective_date constant below.
--
-- Design principles:
--   • NEVER touches existing rows — no UPDATE or DELETE on historical data
--   • No financial values changed — only qty_out_kg / bundle_count validated
--   • Idempotent — safe to re-run
-- =============================================================================

-- ── 1. Helper: resolve mandatory bundle KG from product size ──────────────────

CREATE OR REPLACE FUNCTION fn_mandatory_bundle_kg(p_size text)
RETURNS integer
LANGUAGE sql IMMUTABLE STRICT SET search_path = public AS $$
    SELECT CASE
        WHEN p_size ~ '^[^0-9]*([0-9]+)' THEN
            CASE CAST(substring(p_size FROM '([0-9]+)') AS integer)
                WHEN  8 THEN 50
                WHEN  9 THEN 50
                WHEN 10 THEN 50
                WHEN 11 THEN 50
                WHEN 12 THEN 50
                WHEN 13 THEN 50
                WHEN 14 THEN 50
                WHEN 15 THEN 50
                WHEN 16 THEN 50
                WHEN 18 THEN 25
                WHEN 22 THEN 25
                WHEN 24 THEN 25
                WHEN 25 THEN 25
                ELSE NULL   -- size not in policy; no restriction
            END
        ELSE NULL
    END
$$;

COMMENT ON FUNCTION fn_mandatory_bundle_kg(text) IS
  'Returns mandatory bundle KG for a wire size string (8-16→50, 18/22/24/25→25). NULL = no restriction.';

-- ── 2. Policy effective date ──────────────────────────────────────────────────
-- Records created ON OR AFTER this date are subject to strict validation.
-- Records created BEFORE it are historical and exempt from the bundle check.
-- Set to the date this migration is first deployed to production.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_tables
        WHERE schemaname = 'public' AND tablename = 'app_config'
    ) THEN
        CREATE TABLE app_config (
            key   text PRIMARY KEY,
            value text NOT NULL,
            note  text,
            set_at timestamptz DEFAULT now()
        );
    END IF;
END $$;

INSERT INTO app_config (key, value, note)
VALUES (
    'bundle_policy_effective_date',
    fn_today_dhaka()::text,
    'Mandatory size-based bundle weight policy took effect on this date. Sales created before this date are exempt from bundle-weight validation.'
)
ON CONFLICT (key) DO NOTHING;   -- idempotent; do not overwrite on re-run

-- ── 3. Validation trigger function ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION fn_validate_bundle_policy()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_size          text;
    v_mandatory_kg  integer;
    v_effective_dt  date;
BEGIN
    -- Only validate new sale INSERTs
    IF TG_OP <> 'INSERT' OR NEW.entry_type <> 'sale' THEN
        RETURN NEW;
    END IF;

    -- Skip if no product
    IF NEW.product_id IS NULL THEN
        RETURN NEW;
    END IF;

    -- Skip if qty is zero (dry-run / draft)
    IF COALESCE(NEW.qty_out_kg, 0) = 0 THEN
        RETURN NEW;
    END IF;

    -- Get effective date; skip validation if config missing (safe fallback)
    SELECT value::date INTO v_effective_dt
    FROM app_config WHERE key = 'bundle_policy_effective_date';

    IF v_effective_dt IS NULL THEN
        RETURN NEW;
    END IF;

    -- Historical record: entry_date before effective date → exempt
    IF NEW.entry_date < v_effective_dt THEN
        RETURN NEW;
    END IF;

    -- Resolve product size
    SELECT size INTO v_size FROM products WHERE id = NEW.product_id;

    -- Resolve mandatory bundle KG
    v_mandatory_kg := fn_mandatory_bundle_kg(v_size);

    -- No policy rule for this size → accept as-is
    IF v_mandatory_kg IS NULL THEN
        RETURN NEW;
    END IF;

    -- Validate bundle_count × mandatory_kg = qty_out_kg
    -- Allow a tiny float rounding tolerance (< 0.01 KG)
    IF NEW.bundle_count IS NOT NULL AND NEW.bundle_count > 0 THEN
        IF ABS(NEW.bundle_count * v_mandatory_kg - NEW.qty_out_kg) > 0.01 THEN
            RAISE EXCEPTION
                'Bundle policy violation: size % requires % KG bundles. '
                '% bundles × % KG = % KG, but qty_out_kg = % KG.',
                v_size, v_mandatory_kg,
                NEW.bundle_count, v_mandatory_kg,
                NEW.bundle_count * v_mandatory_kg,
                NEW.qty_out_kg
            USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    -- Auto-correct bundle_count from qty_out_kg if not supplied or zero
    IF NEW.bundle_count IS NULL OR NEW.bundle_count = 0 THEN
        IF MOD(NEW.qty_out_kg::numeric, v_mandatory_kg::numeric) <> 0 THEN
            RAISE EXCEPTION
                'Bundle policy violation: size % requires % KG bundles. '
                '%.3f KG is not a whole multiple of % KG.',
                v_size, v_mandatory_kg,
                NEW.qty_out_kg, v_mandatory_kg
            USING ERRCODE = 'check_violation';
        END IF;
        NEW.bundle_count := ROUND(NEW.qty_out_kg / v_mandatory_kg);
    END IF;

    RETURN NEW;
END;
$$;

-- ── 4. Attach trigger ─────────────────────────────────────────────────────────

DROP TRIGGER IF EXISTS trg_validate_bundle_policy ON transactions;

CREATE TRIGGER trg_validate_bundle_policy
    BEFORE INSERT ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION fn_validate_bundle_policy();

-- ── 5. Grant ──────────────────────────────────────────────────────────────────

GRANT SELECT ON app_config TO authenticated;
GRANT EXECUTE ON FUNCTION fn_mandatory_bundle_kg(text) TO authenticated;
