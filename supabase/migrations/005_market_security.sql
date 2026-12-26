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
