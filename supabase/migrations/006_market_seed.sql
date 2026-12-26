-- =============================================================================
-- 006_market_seed.sql
-- MA Market — Initial Seed Data
--
-- Consolidates final versions from:
--   005_seed.sql, 012_permission_templates.sql, 028_cheques.sql (app_settings)
--
-- All inserts are idempotent: ON CONFLICT ... DO NOTHING
-- Run AFTER 005_market_security.sql
-- =============================================================================

-- =============================================================================
-- PAYMENT ACCOUNTS
-- =============================================================================
INSERT INTO payment_accounts (name, type, status) VALUES
    ('Cash in Hand', 'cash', 'active'),
    ('Bank - Main',  'bank', 'active'),
    ('Bank - Other', 'bank', 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- COST CENTERS
-- =============================================================================
INSERT INTO cost_centers (name, status) VALUES
    ('GI PRODUCTION', 'active'),
    ('BHATTI',        'active'),
    ('ADMIN',         'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PRODUCTS
-- GI Wire (coating_kg_per_1000 = 40 means 40g zinc absorbed per 1000g output)
-- Black Wire and others: coating = 0
-- =============================================================================

-- Black Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BW-08',  'Black Wire 8',    'black_wire', '8',    'KG', 0, 0, 0, 'active'),
    ('BW-09',  'Black Wire 9',    'black_wire', '9',    'KG', 0, 0, 0, 'active'),
    ('BW-10',  'Black Wire 10',   'black_wire', '10',   'KG', 0, 0, 0, 'active'),
    ('BW-11',  'Black Wire 11',   'black_wire', '11',   'KG', 0, 0, 0, 'active'),
    ('BW-115', 'Black Wire 11.5', 'black_wire', '11.5', 'KG', 0, 0, 0, 'active'),
    ('BW-12',  'Black Wire 12',   'black_wire', '12',   'KG', 0, 0, 0, 'active'),
    ('BW-125', 'Black Wire 12.5', 'black_wire', '12.5', 'KG', 0, 0, 0, 'active'),
    ('BW-13',  'Black Wire 13',   'black_wire', '13',   'KG', 0, 0, 0, 'active'),
    ('BW-135', 'Black Wire 13.5', 'black_wire', '13.5', 'KG', 0, 0, 0, 'active'),
    ('BW-14',  'Black Wire 14',   'black_wire', '14',   'KG', 0, 0, 0, 'active'),
    ('BW-145', 'Black Wire 14.5', 'black_wire', '14.5', 'KG', 0, 0, 0, 'active'),
    ('BW-15',  'Black Wire 15',   'black_wire', '15',   'KG', 0, 0, 0, 'active'),
    ('BW-16',  'Black Wire 16',   'black_wire', '16',   'KG', 0, 0, 0, 'active'),
    ('BW-165', 'Black Wire 16.5', 'black_wire', '16.5', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- Black Wire Pora
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('BWP-10', 'Black Wire Pora 10', 'black_wire_pora', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('GI-08',  'GI Wire 8',    'gi_wire', '8',    'KG', 0, 0, 40, 'active'),
    ('GI-09',  'GI Wire 9',    'gi_wire', '9',    'KG', 0, 0, 40, 'active'),
    ('GI-10',  'GI Wire 10',   'gi_wire', '10',   'KG', 0, 0, 40, 'active'),
    ('GI-11',  'GI Wire 11',   'gi_wire', '11',   'KG', 0, 0, 40, 'active'),
    ('GI-115', 'GI Wire 11.5', 'gi_wire', '11.5', 'KG', 0, 0, 40, 'active'),
    ('GI-12',  'GI Wire 12',   'gi_wire', '12',   'KG', 0, 0, 40, 'active'),
    ('GI-125', 'GI Wire 12.5', 'gi_wire', '12.5', 'KG', 0, 0, 40, 'active'),
    ('GI-13',  'GI Wire 13',   'gi_wire', '13',   'KG', 0, 0, 40, 'active'),
    ('GI-135', 'GI Wire 13.5', 'gi_wire', '13.5', 'KG', 0, 0, 40, 'active'),
    ('GI-14',  'GI Wire 14',   'gi_wire', '14',   'KG', 0, 0, 40, 'active'),
    ('GI-145', 'GI Wire 14.5', 'gi_wire', '14.5', 'KG', 0, 0, 40, 'active'),
    ('GI-15',  'GI Wire 15',   'gi_wire', '15',   'KG', 0, 0, 40, 'active'),
    ('GI-16',  'GI Wire 16',   'gi_wire', '16',   'KG', 0, 0, 40, 'active'),
    ('GI-165', 'GI Wire 16.5', 'gi_wire', '16.5', 'KG', 0, 0, 40, 'active')
ON CONFLICT (code) DO NOTHING;

-- Jhar Wire
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('JW-10', 'Jhar Wire 10', 'jhar_wire', '10', 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- GI Scrap
INSERT INTO products (code, name, type, size, unit, opening_qty, opening_rate, coating_kg_per_1000, status) VALUES
    ('SCRAP-01', 'GI Scrap', 'scrap', NULL, 'KG', 0, 0, 0, 'active')
ON CONFLICT (code) DO NOTHING;

-- =============================================================================
-- MATERIALS
-- =============================================================================
INSERT INTO materials (name, unit, category, opening_qty, opening_rate, status) VALUES
    ('Rod',               'KG',   'raw',       0, 0, 'active'),
    ('Zinc',              'KG',   'raw',       0, 0, 'active'),
    ('Lead-Shisha',       'KG',   'raw',       0, 0, 'active'),
    ('Bhushi',            'KG',   'raw',       0, 0, 'active'),
    ('Chemical',          'KG',   'raw',       0, 0, 'active'),
    ('Aluminium',         'KG',   'raw',       0, 0, 'active'),
    ('Ammonium Chloride', 'KG',   'raw',       0, 0, 'active'),
    ('Packaging',         'KG',   'packaging', 0, 0, 'active'),
    ('Sala-Chot',         'Yard', 'raw',       0, 0, 'active'),
    ('Kostip',            'PCS',  'packaging', 0, 0, 'active'),
    ('Plastic Roll',      'ROLL', 'packaging', 0, 0, 'active'),
    ('Packaging Tape',    'PCS',  'packaging', 0, 0, 'active'),
    ('Label-Tag',         'PCS',  'packaging', 0, 0, 'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- EXPENSE ITEMS
-- =============================================================================
INSERT INTO expense_items (name, pl_group, status) VALUES
    ('Bearing',                    'repairs_spares', 'active'),
    ('Machine Spare',              'repairs_spares', 'active'),
    ('Machine Spare Hotdip/Vatti', 'repairs_spares', 'active'),
    ('Bhatti Pot',                 'repairs_spares', 'active'),
    ('Bhatti Repair',              'repairs_spares', 'active'),
    ('Repair & Maintenance',       'repairs_spares', 'active'),
    ('Electricity',                'utilities_rent', 'active'),
    ('Water Bill',                 'utilities_rent', 'active'),
    ('Net Bill',                   'utilities_rent', 'active'),
    ('Factory Rent',               'utilities_rent', 'active'),
    ('Tea & Snacks',               'food',           'active'),
    ('Lunch',                      'food',           'active'),
    ('Local Transport',            'local_transport','active'),
    ('Truck Transport',            'truck',          'active'),
    ('Guard Salary',               'wages_expense',  'active'),
    ('Staff Salary',               'wages_expense',  'active'),
    ('GI Labour',                  'wages_expense',  'active'),
    ('Bhatti Labour',              'wages_expense',  'active'),
    ('Office',                     'office_other',   'active'),
    ('Other',                      'office_other',   'active'),
    ('Loan Interest',              'finance',        'active'),
    ('Investor Monthly Return',    'finance',        'active')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- PARTIES (internal use)
-- =============================================================================
INSERT INTO parties (name, type, opening_due, credit_limit, status) VALUES
    ('FACTORY STORE', 'internal', 0, 0, 'active'),
    ('LOCAL CASH',    'internal', 0, 0, 'active')
ON CONFLICT DO NOTHING;

-- =============================================================================
-- PERMISSION TEMPLATES  (from 012_permission_templates.sql)
-- =============================================================================
INSERT INTO permission_templates (name, label_bn, keys) VALUES

  ('accounts_staff',
   'একাউন্টস স্টাফ',
   ARRAY[
     'cashbook.view','cashbook.create','cashbook.entry_expense',
     'cashbook.entry_other_payment','cashbook.entry_other_receipt',
     'cashbook.view_balance','reports.cashbook_report'
   ]),

  ('sales_staff',
   'বিক্রয় স্টাফ',
   ARRAY[
     'sales.view','sales.create','customers.view','customers.view_ledger',
     'cashbook.entry_sale','cashbook.entry_customer_collection',
     'cashbook.entry_customer_advance'
   ]),

  ('purchase_staff',
   'ক্রয় স্টাফ',
   ARRAY[
     'purchase.view','purchase.create','suppliers.view','suppliers.view_ledger',
     'cashbook.entry_purchase','cashbook.entry_purchase_payment',
     'cashbook.entry_supplier_advance'
   ]),

  ('production_supervisor',
   'উৎপাদন সুপারভাইজার',
   ARRAY[
     'production.view','production.create','production.batch_entry',
     'stock.view','stock.physical_count','bhatti.view','bhatti.create'
   ]),

  ('payroll_manager',
   'পেরোল ম্যানেজার',
   ARRAY[
     'workers_payroll.view','workers_payroll.create','workers_payroll.view_attendance',
     'workers_payroll.edit_attendance','workers_payroll.view_salary',
     'workers_payroll.process_payroll','outside_labour.view','outside_labour.create',
     'trips.view','trips.create'
   ]),

  ('storekeeper',
   'স্টোরকিপার',
   ARRAY[
     'stock.view','stock.view_all_products','stock.physical_count',
     'production.view','purchase.view'
   ]),

  ('attendance_operator',
   'হাজিরা অপারেটর',
   ARRAY[
     'workers_payroll.view','workers_payroll.view_attendance',
     'workers_payroll.edit_attendance'
   ]),

  ('transport_operator',
   'ট্রান্সপোর্ট অপারেটর',
   ARRAY['trips.view','trips.create','trips.view_driver_ledger']),

  ('readonly_auditor',
   'শুধু পড়ার অ্যাক্সেস',
   ARRAY[
     'cashbook.view','sales.view','purchase.view','production.view',
     'stock.view','suppliers.view','customers.view','workers_payroll.view','reports.view'
   ]),

  ('data_entry_basic',
   'বেসিক ডেটা এন্ট্রি',
   ARRAY[
     'cashbook.view','cashbook.create','cashbook.entry_sale',
     'cashbook.entry_purchase','cashbook.entry_expense'
   ])

ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- APP SETTINGS — Brand configuration  (from 028_cheques.sql)
-- =============================================================================
INSERT INTO app_settings (key, value) VALUES
    ('brand_primary',   'টানেল ব্রান্ড'),
    ('brand_secondary', 'তলোয়ার মার্কা'),
    ('brand_address',   ''),
    ('brand_phone',     ''),
    ('brand_footer',    'এই বিবৃতি MA Market সিস্টেম থেকে তৈরি।'),
    ('brand_show_sig',  'true')
ON CONFLICT (key) DO NOTHING;

-- =============================================================================
-- SUPER ADMIN PROFILE
-- Sets au.esstha@gmail.com as super_admin / active.
-- No-op if auth user does not yet exist.
-- =============================================================================

DO $$
DECLARE
    v_user_id    uuid;
    v_profile_id uuid;
BEGIN
    SELECT id INTO v_user_id FROM auth.users WHERE email = 'au.esstha@gmail.com' LIMIT 1;
    IF v_user_id IS NULL THEN RETURN; END IF;

    SELECT id INTO v_profile_id FROM profiles WHERE id = v_user_id;

    IF v_profile_id IS NOT NULL THEN
        UPDATE profiles SET role = 'super_admin', status = 'active' WHERE id = v_user_id;
    ELSE
        INSERT INTO profiles (id, email, role, status)
        VALUES (v_user_id, 'au.esstha@gmail.com', 'super_admin', 'active');
    END IF;
END;
$$;
