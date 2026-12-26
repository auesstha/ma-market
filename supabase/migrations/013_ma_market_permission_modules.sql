-- =============================================================================
-- Migration 013: Sync permissions.module CHECK constraint with MA Market modules
-- =============================================================================
-- Replaces the factory/ERP legacy module list with the actual MA Market modules
-- that match active routes and the updated permissionKeys.ts registry.
--
-- Old modules removed: production, stock, suppliers, workers_payroll,
--   outside_labour, trips, bhatti, loans, assets
-- New modules added: sales, collections, cheques, returns, orders, planner, tasks
-- Retained: cashbook, customers, reports, master_data
-- =============================================================================

-- Step 1: Remove stale factory module rows FIRST (must precede constraint change)
DELETE FROM permissions
WHERE module IN (
    'production', 'stock', 'suppliers',
    'workers_payroll', 'outside_labour', 'trips',
    'bhatti', 'loans', 'assets'
);

-- Step 2: Drop the existing module check constraint
ALTER TABLE permissions
    DROP CONSTRAINT IF EXISTS permissions_module_check;

-- Step 3: Add new constraint with MA Market module list
ALTER TABLE permissions
    ADD CONSTRAINT permissions_module_check
    CHECK (module IN (
        'cashbook',
        'customers',
        'sales',
        'collections',
        'cheques',
        'returns',
        'orders',
        'planner',
        'tasks',
        'reports',
        'master_data'
    ));
