-- =============================================================================
-- Migration 022: Planner Enhancements
-- Adds:
--   fn_get_supplied_shops(p_date)      — shops supplied on a given date, grouped
--   fn_get_todays_collections(p_date)  — confirmed collections on a date
--   v_collection_summary_by_date       — daily collection summary helper
-- Does NOT modify existing tables or views.
-- =============================================================================

-- ── 1. fn_get_supplied_shops ─────────────────────────────────────────────────
-- Returns one row per customer who received approved (posted) sales on p_date.
-- Includes pending-rate deliveries separately — they carry no confirmed amount.
-- Excludes deleted, cancelled, and pending-approval entries.
-- Excludes sales with status = 'draft' or 'pending_approval'.

CREATE OR REPLACE FUNCTION fn_get_supplied_shops(p_date date)
RETURNS TABLE (
    party_id              uuid,
    party_name            text,
    party_phone           text,
    party_address         text,
    party_status          text,
    sale_count            bigint,     -- number of posted sale lines
    confirmed_qty_kg      numeric,    -- total KG with confirmed rate
    pending_rate_qty_kg   numeric,    -- total KG with pending rate (rate TBD)
    confirmed_sale_amount numeric,    -- total amount for confirmed-rate lines
    has_pending_rate      boolean,    -- true if any rate is pending
    invoice_refs          text[]      -- distinct invoice references
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        p.id                                                    AS party_id,
        p.name                                                  AS party_name,
        p.phone                                                 AS party_phone,
        p.address                                               AS party_address,
        p.status                                                AS party_status,

        COUNT(t.id)                                             AS sale_count,

        COALESCE(SUM(
            CASE WHEN t.rate_status = 'confirmed' THEN COALESCE(t.qty_out_kg, 0) ELSE 0 END
        ), 0)                                                   AS confirmed_qty_kg,

        COALESCE(SUM(
            CASE WHEN t.rate_status = 'pending' THEN COALESCE(t.qty_out_kg, 0) ELSE 0 END
        ), 0)                                                   AS pending_rate_qty_kg,

        COALESCE(SUM(
            CASE WHEN t.rate_status = 'confirmed'
                THEN COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0)
                ELSE 0
            END
        ), 0)                                                   AS confirmed_sale_amount,

        BOOL_OR(t.rate_status = 'pending')                     AS has_pending_rate,

        ARRAY_AGG(DISTINCT t.reference ORDER BY t.reference)   AS invoice_refs

    FROM transactions t
    JOIN parties p ON p.id = t.party_id

    WHERE t.entry_type   = 'sale'
      AND t.entry_date   = p_date
      AND t.is_deleted   = false
      AND (t.status IS NULL OR t.status = 'posted')   -- only approved/posted
      AND p.type         = 'customer'

    GROUP BY p.id, p.name, p.phone, p.address, p.status

    ORDER BY confirmed_sale_amount DESC, confirmed_qty_kg DESC
$$;

GRANT EXECUTE ON FUNCTION fn_get_supplied_shops(date) TO authenticated;

-- ── 2. fn_get_todays_collections ─────────────────────────────────────────────
-- Returns confirmed collections (customer_collection + customer_advance) on p_date.
-- Used by the planner progress tab to show actual vs. target.

CREATE OR REPLACE FUNCTION fn_get_todays_collections(p_date date)
RETURNS TABLE (
    party_id        uuid,
    party_name      text,
    total_collected numeric,
    collection_count bigint,
    last_reference  text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        t.party_id,
        p.name          AS party_name,
        SUM(COALESCE(t.amount_input, 0))  AS total_collected,
        COUNT(t.id)                       AS collection_count,
        MAX(t.reference)                  AS last_reference
    FROM transactions t
    JOIN parties p ON p.id = t.party_id
    WHERE t.entry_type IN ('customer_collection', 'customer_advance')
      AND t.entry_date  = p_date
      AND t.is_deleted  = false
      AND (t.status IS NULL OR t.status = 'posted')
    GROUP BY t.party_id, p.name
    ORDER BY total_collected DESC
$$;

GRANT EXECUTE ON FUNCTION fn_get_todays_collections(date) TO authenticated;

-- ── 3. fn_get_plan_collection_summary ────────────────────────────────────────
-- Returns collection summary totals for a given date — used in progress tab.

CREATE OR REPLACE FUNCTION fn_get_plan_collection_summary(p_date date)
RETURNS TABLE (
    total_collected         numeric,
    collection_count        bigint,
    shops_with_collection   bigint,
    total_sales             numeric,
    sales_count             bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH c AS (
        SELECT
            COALESCE(SUM(COALESCE(t.amount_input, 0)), 0)           AS total_collected,
            COUNT(t.id)                                              AS collection_count,
            COUNT(DISTINCT t.party_id)                              AS shops_with_collection
        FROM transactions t
        WHERE t.entry_type IN ('customer_collection', 'customer_advance')
          AND t.entry_date  = p_date
          AND t.is_deleted  = false
          AND (t.status IS NULL OR t.status = 'posted')
    ),
    s AS (
        SELECT
            COALESCE(SUM(
                COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate, 0)) - COALESCE(t.discount, 0)
            ), 0)       AS total_sales,
            COUNT(t.id) AS sales_count
        FROM transactions t
        WHERE t.entry_type = 'sale'
          AND t.entry_date  = p_date
          AND t.is_deleted  = false
          AND (t.status IS NULL OR t.status = 'posted')
    )
    SELECT c.total_collected, c.collection_count, c.shops_with_collection,
           s.total_sales, s.sales_count
    FROM c CROSS JOIN s
$$;

GRANT EXECUTE ON FUNCTION fn_get_plan_collection_summary(date) TO authenticated;

-- ── 4. plan_visits duplicate guard ───────────────────────────────────────────
-- Prevent multiple active (non-cancelled) visits to the same shop on the same plan.
-- Allow multiple visits only when the previous one is cancelled or rescheduled.
-- Implemented as a unique partial index.

CREATE UNIQUE INDEX IF NOT EXISTS idx_pv_plan_party_active
    ON plan_visits (plan_id, party_id)
    WHERE status NOT IN ('cancelled', 'rescheduled');

-- Note: If the index already exists in a different form, this is safe to run
-- because of IF NOT EXISTS.
