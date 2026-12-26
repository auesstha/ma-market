-- =============================================================================
-- 039_ma_market_cleanup.sql
-- MA Market — Remove factory-specific views and recreate v_dashboard
-- without production_batches dependency.
--
-- Drops factory-only views that are no longer needed.
-- Recreates v_dashboard with clean market-ledger logic only.
-- =============================================================================

-- ── 1. Drop factory-specific views (safe — no longer used by frontend) ───────
DROP VIEW IF EXISTS v_production_daily      CASCADE;
DROP VIEW IF EXISTS v_production_monthly    CASCADE;
DROP VIEW IF EXISTS v_production_derived    CASCADE;
DROP VIEW IF EXISTS v_weekly_payroll        CASCADE;
DROP VIEW IF EXISTS v_monthly_payroll       CASCADE;
DROP VIEW IF EXISTS v_outside_labour_weekly CASCADE;
DROP VIEW IF EXISTS v_outside_labour_ledger CASCADE;
DROP VIEW IF EXISTS v_trip_weekly           CASCADE;
DROP VIEW IF EXISTS v_driver_ledger         CASCADE;
DROP VIEW IF EXISTS v_bhatti_statement      CASCADE;
DROP VIEW IF EXISTS v_bhatti_open           CASCADE;
DROP VIEW IF EXISTS v_supplier_ledger       CASCADE;
DROP VIEW IF EXISTS v_supplier_summary      CASCADE;
DROP VIEW IF EXISTS v_worker_ledger         CASCADE;
DROP VIEW IF EXISTS v_loan_ledger           CASCADE;
DROP VIEW IF EXISTS v_investor_ledger       CASCADE;
DROP VIEW IF EXISTS v_investor_capital      CASCADE;
DROP VIEW IF EXISTS v_investor_returns      CASCADE;
DROP VIEW IF EXISTS v_pl_summary            CASCADE;
DROP VIEW IF EXISTS v_pl_monthly            CASCADE;
DROP VIEW IF EXISTS v_dashboard             CASCADE;

-- ── 2. Recreate v_dashboard — market-ledger version (no production_batches) ──
CREATE OR REPLACE VIEW v_dashboard AS
WITH
-- Cash position per account type (posted only)
cash_pos AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN acc.type = 'cash'
            THEN COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS cash_in_hand,
        COALESCE(SUM(
            CASE WHEN acc.type = 'bank'
            THEN COALESCE(net_in.amount, 0) - COALESCE(net_out.amount, 0)
            ELSE 0 END
        ), 0) AS bank_balance
    FROM payment_accounts acc
    LEFT JOIN (
        SELECT payment_account_id,
            SUM(COALESCE(amount_input,
                CASE WHEN qty_in_kg > 0  THEN qty_in_kg  * COALESCE(rate, 0)
                     WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                     ELSE 0 END) - COALESCE(discount, 0)) AS amount
        FROM transactions
        WHERE entry_type IN ('sale','customer_collection','customer_advance','other_receipt',
                             'other_income','opening_balance','loan_received')
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY payment_account_id
    ) net_in ON net_in.payment_account_id = acc.id
    LEFT JOIN (
        SELECT payment_account_id,
            SUM(COALESCE(amount_input,
                CASE WHEN qty_in_kg > 0  THEN qty_in_kg  * COALESCE(rate, 0)
                     WHEN qty_out_kg > 0 THEN qty_out_kg * COALESCE(rate, 0)
                     ELSE 0 END) - COALESCE(discount, 0)) AS amount
        FROM transactions
        WHERE entry_type IN ('expense','maintenance_expense','other_expense',
                             'other_payment','other_receipt','sales_return')
          AND payment_account_id IS NOT NULL
          AND is_deleted = false
          AND (status IS NULL OR status = 'posted')
        GROUP BY payment_account_id
    ) net_out ON net_out.payment_account_id = acc.id
    WHERE acc.status = 'active'
),
-- Today's sales (posted only)
today_sales AS (
    SELECT
        COALESCE(SUM(COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type = 'sale'
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today's collections
today_collections AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('customer_collection', 'customer_advance')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today's expenses
today_expenses AS (
    SELECT COALESCE(SUM(COALESCE(amount_input, 0)), 0) AS amount
    FROM transactions
    WHERE entry_type IN ('expense', 'maintenance_expense', 'other_expense')
      AND entry_date = fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Total receivables: shops owe us (positive balances)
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
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Total shop advances (shops paid in advance, negative outstanding)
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
        FROM transactions WHERE entry_type = 'sale' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) sal ON sal.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type IN ('customer_collection','customer_advance') AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) rec ON rec.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, 0)) AS total
        FROM transactions WHERE entry_type = 'sales_discount' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) disc ON disc.party_id = p.id
    LEFT JOIN (
        SELECT party_id, SUM(COALESCE(amount_input, qty_in_kg * COALESCE(rate, 0))) AS total
        FROM transactions WHERE entry_type = 'sales_return' AND is_deleted = false AND (status IS NULL OR status = 'posted') GROUP BY party_id
    ) ret ON ret.party_id = p.id
    WHERE p.type = 'customer' AND p.status = 'active'
),
-- Total shops count
shop_count AS (
    SELECT COUNT(*) AS cnt FROM parties WHERE type = 'customer' AND status = 'active'
),
-- Pending rates
pending_rates AS (
    SELECT COUNT(*) AS cnt
    FROM transactions
    WHERE rate_status = 'pending'
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Pending approvals count
pending_approvals AS (
    SELECT COUNT(*) AS cnt
    FROM transactions
    WHERE (status = 'pending_approval' OR status = 'draft')
      AND is_deleted = false
),
-- Net profit MTD (sales - expenses, posted only)
profit_mtd AS (
    SELECT
        COALESCE(SUM(
            CASE WHEN entry_type = 'sale'
                THEN COALESCE(amount_input, qty_out_kg * COALESCE(rate, 0)) - COALESCE(discount, 0)
                ELSE 0 END
        ), 0)
        - COALESCE(SUM(
            CASE WHEN entry_type IN ('expense','maintenance_expense','other_expense')
                THEN COALESCE(amount_input, 0)
                ELSE 0 END
        ), 0)                                       AS net_profit
    FROM transactions
    WHERE entry_date >= date_trunc('month', fn_today_dhaka())::date
      AND entry_date <= fn_today_dhaka()
      AND is_deleted = false
      AND (status IS NULL OR status = 'posted')
),
-- Today date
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

GRANT SELECT ON v_dashboard TO authenticated;

-- ── 3. Recreate v_customer_summary (used by Dashboard and CustomerList) ───────
-- This view may exist in 004_views.sql; recreate here with clean definition.
DROP VIEW IF EXISTS v_customer_summary CASCADE;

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

GRANT SELECT ON v_customer_summary TO authenticated;
