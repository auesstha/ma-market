-- =============================================================================
-- 027_market_views.sql
-- MA Market — Daily dashboard RPC and enhanced shop outstanding view
-- =============================================================================

-- ── 1. fn_market_daily ────────────────────────────────────────────────────────
-- Returns one-row daily market summary for any date.
-- Call: SELECT * FROM fn_market_daily();              -- today (Asia/Dhaka)
--       SELECT * FROM fn_market_daily('2026-12-26');  -- specific date
-- RPC:  supabase.rpc('fn_market_daily', { p_date: '2026-12-26' })
--       supabase.rpc('fn_market_daily', {})            -- today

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
  shops_supplied               bigint,
  shops_paying                 bigint,
  invoices_today               bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
WITH

  -- Target date
  tgt AS (
    SELECT COALESCE(p_date, fn_today_dhaka()) AS d
  ),

  -- ── Per-shop balance BEFORE target date (opening) ─────────────────────────
  bal_open AS (
    SELECT
      p.id,
      p.opening_due
      + COALESCE((
          SELECT SUM(COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate,0)) - COALESCE(t.discount,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sale'
            AND t.entry_date < tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type IN ('customer_collection','customer_advance')
            AND t.entry_date < tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sales_discount'
            AND t.entry_date < tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate,0)))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sales_return'
            AND t.entry_date < tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      AS balance
    FROM parties p, tgt
    WHERE p.type = 'customer' AND p.status = 'active'
  ),

  -- Opening totals
  open_totals AS (
    SELECT
      COALESCE(SUM(GREATEST(balance, 0)),  0) AS recv,
      COALESCE(SUM(GREATEST(-balance, 0)), 0) AS adv
    FROM bal_open
  ),

  -- ── Per-shop balance AT END of target date (closing) ──────────────────────
  bal_close AS (
    SELECT
      p.id,
      p.opening_due
      + COALESCE((
          SELECT SUM(COALESCE(t.amount_input, t.qty_out_kg * COALESCE(t.rate,0)) - COALESCE(t.discount,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sale'
            AND t.entry_date <= tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type IN ('customer_collection','customer_advance')
            AND t.entry_date <= tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input,0))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sales_discount'
            AND t.entry_date <= tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      - COALESCE((
          SELECT SUM(COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate,0)))
          FROM transactions t
          WHERE t.party_id = p.id AND t.entry_type = 'sales_return'
            AND t.entry_date <= tgt.d
            AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
        ), 0)
      AS balance
    FROM parties p, tgt
    WHERE p.type = 'customer' AND p.status = 'active'
  ),

  -- Closing totals
  close_totals AS (
    SELECT
      COALESCE(SUM(GREATEST(balance, 0)),  0) AS recv,
      COALESCE(SUM(GREATEST(-balance, 0)), 0) AS adv
    FROM bal_close
  ),

  -- ── Today's sale invoice references (for allocation rule) ─────────────────
  -- A customer_collection is "against today's invoice" if its reference
  -- matches a sale invoice created on the same day for the same party.
  today_refs AS (
    SELECT DISTINCT t.reference
    FROM transactions t, tgt
    WHERE t.entry_type = 'sale'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
      AND t.reference IS NOT NULL
  ),

  -- ── Today's gross sales (qty × rate, before line-level discount) ──────────
  t_gross AS (
    SELECT COALESCE(SUM(
      CASE WHEN t.rate_status = 'confirmed'
           THEN t.qty_out_kg * COALESCE(t.rate, 0)
           ELSE COALESCE(t.amount_input, 0)   -- pending-rate rows use amount_input if set
      END
    ), 0) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'sale'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
  ),

  -- ── Today's invoice discounts ─────────────────────────────────────────────
  -- Includes line-level discount field on sale rows AND standalone sales_discount entries
  t_disc AS (
    SELECT COALESCE(SUM(v), 0) AS v FROM (
      SELECT COALESCE(SUM(COALESCE(t.discount, 0)), 0) AS v
      FROM transactions t, tgt
      WHERE t.entry_type = 'sale'
        AND t.entry_date = tgt.d
        AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
      UNION ALL
      SELECT COALESCE(SUM(COALESCE(t.amount_input, 0)), 0) AS v
      FROM transactions t, tgt
      WHERE t.entry_type = 'sales_discount'
        AND t.entry_date = tgt.d
        AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
    ) sub
  ),

  -- ── Today's return credits ────────────────────────────────────────────────
  t_ret AS (
    SELECT COALESCE(SUM(COALESCE(t.amount_input, t.qty_in_kg * COALESCE(t.rate,0))), 0) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'sales_return'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
  ),

  -- ── Collections against today's invoices ─────────────────────────────────
  -- (customer_collection where reference matches a today sale invoice)
  t_coll_new AS (
    SELECT COALESCE(SUM(COALESCE(t.amount_input, 0)), 0) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'customer_collection'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
      AND t.reference IN (SELECT reference FROM today_refs)
  ),

  -- ── Collections against previous outstanding ──────────────────────────────
  t_coll_prev AS (
    SELECT COALESCE(SUM(COALESCE(t.amount_input, 0)), 0) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'customer_collection'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
      AND (t.reference IS NULL OR t.reference NOT IN (SELECT reference FROM today_refs))
  ),

  -- ── Unallocated advances received today ──────────────────────────────────
  t_adv AS (
    SELECT COALESCE(SUM(COALESCE(t.amount_input, 0)), 0) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'customer_advance'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
  ),

  -- ── Shop counts ───────────────────────────────────────────────────────────
  t_supplied AS (
    SELECT COUNT(DISTINCT t.party_id) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'sale'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
  ),
  t_paying AS (
    SELECT COUNT(DISTINCT t.party_id) AS v
    FROM transactions t, tgt
    WHERE t.entry_type IN ('customer_collection','customer_advance')
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
  ),
  t_inv_cnt AS (
    SELECT COUNT(DISTINCT t.reference) AS v
    FROM transactions t, tgt
    WHERE t.entry_type = 'sale'
      AND t.entry_date = tgt.d
      AND t.is_deleted = false AND (t.status IS NULL OR t.status = 'posted')
      AND t.reference IS NOT NULL
  )

SELECT
  (SELECT d FROM tgt)                                                    AS report_date,
  (SELECT recv FROM open_totals)                                         AS opening_receivables,
  (SELECT adv  FROM open_totals)                                         AS opening_advances,
  (SELECT v FROM t_gross)                                                AS gross_sales,
  (SELECT v FROM t_disc)                                                 AS invoice_discounts,
  (SELECT v FROM t_gross) - (SELECT v FROM t_disc)                       AS net_sales,
  (SELECT v FROM t_ret)                                                  AS today_returns,
  (SELECT v FROM t_coll_new)                                             AS collections_new_invoices,
  (SELECT v FROM t_coll_prev)                                            AS collections_previous,
  (SELECT v FROM t_adv)                                                  AS unallocated_advances_recv,
  (SELECT v FROM t_coll_new) + (SELECT v FROM t_coll_prev) + (SELECT v FROM t_adv)
                                                                         AS collections_total,
  -- New invoice outstanding = net sales − collections allocated to today's invoices
  GREATEST(
    (SELECT v FROM t_gross) - (SELECT v FROM t_disc) - (SELECT v FROM t_coll_new),
    0
  )                                                                      AS new_invoice_outstanding,
  -- Net receivable movement = net_sales − all_collections − returns
  (SELECT v FROM t_gross) - (SELECT v FROM t_disc)
    - (SELECT v FROM t_coll_new) - (SELECT v FROM t_coll_prev) - (SELECT v FROM t_adv)
    - (SELECT v FROM t_ret)                                              AS net_receivable_movement,
  -- Closing = per-shop balance computation (not derived from opening + movement)
  -- This correctly handles shops crossing positive↔negative threshold
  (SELECT recv FROM close_totals)                                        AS closing_receivables,
  (SELECT adv  FROM close_totals)                                        AS closing_advances,
  (SELECT v FROM t_supplied)                                             AS shops_supplied,
  (SELECT v FROM t_paying)                                               AS shops_paying,
  (SELECT v FROM t_inv_cnt)                                              AS invoices_today
;
$$;

GRANT EXECUTE ON FUNCTION fn_market_daily(date) TO authenticated;

-- ── 2. v_shop_outstanding ─────────────────────────────────────────────────────
-- Shop-wise outstanding list with last sale/collection dates and days overdue.
-- Extends v_customer_summary (026) with collection tracking fields.

DROP VIEW IF EXISTS v_shop_outstanding CASCADE;

CREATE OR REPLACE VIEW v_shop_outstanding AS
SELECT
  p.id                                                                   AS party_id,
  p.name                                                                 AS party_name,
  p.phone,
  p.address,
  p.status,
  p.credit_limit,
  -- Total sales (net of line discount)
  COALESCE(sal.total,  0)                                                AS total_sales,
  -- Total credits (collections + discounts + returns)
  COALESCE(rec.total,  0) + COALESCE(disc.total, 0) + COALESCE(ret.total, 0)
                                                                         AS total_credits,
  -- Running balance: positive = shop owes us, negative = shop has advance
  p.opening_due
    + COALESCE(sal.total,  0)
    - COALESCE(rec.total,  0)
    - COALESCE(disc.total, 0)
    - COALESCE(ret.total,  0)                                            AS balance,
  COALESCE(sal.sale_count, 0)                                            AS sale_count,
  sal.last_sale_date,
  rec.last_collection_date,
  -- Days since last collection (NULL if never collected)
  CASE
    WHEN rec.last_collection_date IS NULL THEN NULL
    ELSE (fn_today_dhaka() - rec.last_collection_date)::int
  END                                                                    AS days_since_collection,
  -- Days since last sale
  CASE
    WHEN sal.last_sale_date IS NULL THEN NULL
    ELSE (fn_today_dhaka() - sal.last_sale_date)::int
  END                                                                    AS days_since_sale,
  -- Pending rate entries
  COALESCE(pend.pending_count, 0)                                        AS pending_rate_count,
  COALESCE(pend.pending_qty,   0)                                        AS pending_rate_kg
FROM parties p
LEFT JOIN (
  SELECT
    party_id,
    SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate,0)) - COALESCE(discount,0)) AS total,
    COUNT(*)                                                                            AS sale_count,
    MAX(entry_date)                                                                     AS last_sale_date
  FROM transactions
  WHERE entry_type = 'sale' AND is_deleted = false
    AND (status IS NULL OR status = 'posted')
  GROUP BY party_id
) sal ON sal.party_id = p.id
LEFT JOIN (
  SELECT
    party_id,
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
  SELECT
    party_id,
    COUNT(*)                     AS pending_count,
    SUM(COALESCE(qty_out_kg, 0)) AS pending_qty
  FROM transactions
  WHERE entry_type  = 'sale' AND rate_status = 'pending' AND is_deleted = false
  GROUP BY party_id
) pend ON pend.party_id = p.id
WHERE p.type = 'customer';

GRANT SELECT ON v_shop_outstanding TO authenticated;
