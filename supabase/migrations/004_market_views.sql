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
    ta.reviewed_by      AS approved_by,
    ap.full_name        AS approved_by_name,
    ta.reviewed_at      AS approved_at,
    ta.note             AS approval_note,
    ta.action           AS approval_status
FROM transactions t
LEFT JOIN parties  pa ON pa.id = t.party_id
LEFT JOIN products pr ON pr.id = t.product_id
LEFT JOIN profiles cb ON cb.id = t.created_by
LEFT JOIN transaction_approvals ta ON ta.transaction_id = t.id
LEFT JOIN profiles ap ON ap.id = ta.reviewed_by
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
