-- =============================================================================
-- 028_cheques.sql
-- MA Market — Cheque register, brand settings, clearance RPC
-- =============================================================================

-- ── 1. app_settings (brand + config) ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS app_settings (
  key        text PRIMARY KEY,
  value      text,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz DEFAULT now()
);

INSERT INTO app_settings (key, value) VALUES
  ('brand_primary',   'টানেল ব্রান্ড'),
  ('brand_secondary', 'তলোয়ার মার্কা'),
  ('brand_address',   ''),
  ('brand_phone',     ''),
  ('brand_footer',    'এই বিবৃতি MA Market সিস্টেম থেকে তৈরি।'),
  ('brand_show_sig',  'true')
ON CONFLICT (key) DO NOTHING;

GRANT SELECT ON app_settings TO authenticated;
GRANT UPDATE ON app_settings TO authenticated;  -- RLS restricts to super_admin

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "anyone_can_read_settings" ON app_settings
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "super_admin_can_update_settings" ON app_settings
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'super_admin' AND status = 'active'
  ));

-- ── 2. cheques ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS cheques (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id         uuid NOT NULL REFERENCES parties(id),
  cheque_no        text NOT NULL,
  bank_name        text NOT NULL,
  branch_name      text,
  amount           numeric NOT NULL CHECK (amount > 0),
  received_date    date NOT NULL,       -- date shop handed over the cheque
  cheque_date      date NOT NULL,       -- date written on the cheque
  deposit_date     date,                -- date submitted to bank
  cleared_date     date,                -- actual funds received date
  follow_up_date   date,
  status           text NOT NULL DEFAULT 'received'
                   CHECK (status IN (
                     'received','deposited','cleared','bounced',
                     'replaced','cancelled','reversed'
                   )),
  invoice_refs     text,                -- comma-separated invoice references
  image_url        text,
  notes            text,
  collection_txn_id uuid REFERENCES transactions(id), -- set on clearance
  replaced_by      uuid REFERENCES cheques(id),       -- if replaced by another cheque
  created_by       uuid NOT NULL REFERENCES profiles(id),
  created_at       timestamptz DEFAULT now(),
  updated_by       uuid REFERENCES profiles(id),
  updated_at       timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cheques_party    ON cheques(party_id);
CREATE INDEX IF NOT EXISTS idx_cheques_status   ON cheques(status);
CREATE INDEX IF NOT EXISTS idx_cheques_date     ON cheques(cheque_date);
CREATE INDEX IF NOT EXISTS idx_cheques_received ON cheques(received_date);

GRANT SELECT, INSERT, UPDATE ON cheques TO authenticated;

-- ── 3. cheque_history (audit trail for every status change) ──────────────────

CREATE TABLE IF NOT EXISTS cheque_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cheque_id   uuid NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  from_status text,
  to_status   text NOT NULL,
  note        text,
  changed_by  uuid REFERENCES profiles(id),
  changed_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cheque_history_cheque ON cheque_history(cheque_id);

GRANT SELECT, INSERT ON cheque_history TO authenticated;

-- ── 4. v_cheques — enriched cheque view ───────────────────────────────────────

CREATE OR REPLACE VIEW v_cheques AS
SELECT
  c.id,
  c.party_id,
  p.name                                          AS party_name,
  p.phone                                         AS party_phone,
  c.cheque_no,
  c.bank_name,
  c.branch_name,
  c.amount,
  c.received_date,
  c.cheque_date,
  c.deposit_date,
  c.cleared_date,
  c.follow_up_date,
  c.status,
  c.invoice_refs,
  c.image_url,
  c.notes,
  c.collection_txn_id,
  c.replaced_by,
  c.created_by,
  c.created_at,
  c.updated_at,
  -- Derived: overdue = cheque_date has passed, still not cleared/bounced/cancelled
  CASE WHEN c.status NOT IN ('cleared','bounced','cancelled','reversed')
            AND c.cheque_date < fn_today_dhaka()
       THEN true ELSE false END                   AS is_overdue,
  -- Derived: upcoming = clears within 7 days, not yet deposited/cleared
  CASE WHEN c.status IN ('received','deposited')
            AND c.cheque_date BETWEEN fn_today_dhaka() AND fn_today_dhaka() + 7
       THEN true ELSE false END                   AS is_upcoming,
  -- Days past cheque_date (positive = overdue, negative = future)
  (fn_today_dhaka() - c.cheque_date)              AS days_from_cheque_date
FROM cheques c
JOIN parties p ON p.id = c.party_id;

GRANT SELECT ON v_cheques TO authenticated;

-- ── 5. fn_clear_cheque — atomically create collection + update cheque ────────
-- Called via supabase.rpc('fn_clear_cheque', { ... })
-- Idempotency: raises exception if cheque already has a collection_txn_id

DROP FUNCTION IF EXISTS fn_clear_cheque(uuid, date, numeric, uuid, text, text, uuid);

CREATE OR REPLACE FUNCTION fn_clear_cheque(
  p_cheque_id         uuid,
  p_cleared_date      date,
  p_cleared_amount    numeric,
  p_payment_account_id uuid,
  p_bank_ref          text DEFAULT NULL,
  p_notes             text DEFAULT NULL,
  p_performed_by      uuid DEFAULT NULL
)
RETURNS uuid   -- returns the new transaction id
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_cheque        cheques%ROWTYPE;
  v_prefix        text;
  v_last_txn      text;
  v_seq           int;
  v_txn_no        text;
  v_txn_id        uuid;
  v_desc          text;
BEGIN
  -- Lock and fetch cheque
  SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'চেক পাওয়া যায়নি';
  END IF;

  -- Idempotency guard
  IF v_cheque.collection_txn_id IS NOT NULL THEN
    RAISE EXCEPTION 'এই চেকের জন্য আগেই কালেকশন তৈরি হয়েছে';
  END IF;

  IF v_cheque.status IN ('cancelled','reversed') THEN
    RAISE EXCEPTION 'বাতিল বা রিভার্স করা চেক ক্লিয়ার করা যাবে না';
  END IF;

  -- Generate txn_no: TXN-YYYYMMDD-NNNN
  v_prefix := 'TXN-' || to_char(p_cleared_date, 'YYYYMMDD') || '-';
  SELECT txn_no INTO v_last_txn
  FROM transactions WHERE txn_no LIKE v_prefix || '%'
  ORDER BY txn_no DESC LIMIT 1;

  v_seq := COALESCE(RIGHT(v_last_txn, 4)::int, 0) + 1;
  v_txn_no := v_prefix || lpad(v_seq::text, 4, '0');

  -- Build description
  v_desc := 'চেক ক্লিয়ার: ' || v_cheque.cheque_no || ' (' || v_cheque.bank_name || ')';
  IF p_bank_ref IS NOT NULL THEN
    v_desc := v_desc || ' — রেফ: ' || p_bank_ref;
  END IF;
  IF p_notes IS NOT NULL THEN
    v_desc := v_desc || ' — ' || p_notes;
  END IF;

  -- Insert collection transaction
  INSERT INTO transactions (
    txn_no, entry_date, entry_type, party_id,
    amount_input, payment_account_id,
    reference, description,
    rate_status, is_deleted,
    created_by, created_at
  ) VALUES (
    v_txn_no, p_cleared_date, 'customer_collection', v_cheque.party_id,
    p_cleared_amount, p_payment_account_id,
    v_cheque.cheque_no, v_desc,
    'confirmed', false,
    COALESCE(p_performed_by, v_cheque.created_by), now()
  )
  RETURNING id INTO v_txn_id;

  -- Update cheque
  UPDATE cheques SET
    status            = 'cleared',
    cleared_date      = p_cleared_date,
    collection_txn_id = v_txn_id,
    updated_by        = p_performed_by,
    updated_at        = now()
  WHERE id = p_cheque_id;

  -- Insert history
  INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
  VALUES (p_cheque_id, v_cheque.status, 'cleared',
    '৳' || p_cleared_amount::text || ' ক্লিয়ার — ' || COALESCE(p_notes, ''),
    p_performed_by);

  RETURN v_txn_id;
END;
$$;

GRANT EXECUTE ON FUNCTION fn_clear_cheque(uuid,date,numeric,uuid,text,text,uuid) TO authenticated;

-- ── 6. fn_bounce_cheque ───────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS fn_bounce_cheque(uuid, date, text, uuid);

CREATE OR REPLACE FUNCTION fn_bounce_cheque(
  p_cheque_id    uuid,
  p_return_date  date,
  p_reason       text DEFAULT NULL,
  p_performed_by uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_cheque cheques%ROWTYPE; BEGIN
  SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'চেক পাওয়া যায়নি'; END IF;
  IF v_cheque.status IN ('cleared','cancelled','reversed') THEN
    RAISE EXCEPTION 'এই চেকের স্ট্যাটাস পরিবর্তন করা যাবে না';
  END IF;

  UPDATE cheques SET
    status     = 'bounced',
    updated_by = p_performed_by,
    updated_at = now()
  WHERE id = p_cheque_id;

  INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
  VALUES (p_cheque_id, v_cheque.status, 'bounced',
    COALESCE(p_reason, 'ব্যাংক থেকে ফেরত') || ' — ' || p_return_date::text, p_performed_by);
END;
$$;

GRANT EXECUTE ON FUNCTION fn_bounce_cheque(uuid,date,text,uuid) TO authenticated;

-- ── 7. RLS for cheques and cheque_history ─────────────────────────────────────

ALTER TABLE cheques         ENABLE ROW LEVEL SECURITY;
ALTER TABLE cheque_history  ENABLE ROW LEVEL SECURITY;

-- Active users can read all cheques
CREATE POLICY "active_users_read_cheques" ON cheques
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'));

-- Active users with customers permission can insert cheques
CREATE POLICY "active_users_insert_cheques" ON cheques
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM profiles p
    LEFT JOIN permissions pm ON pm.user_id = p.id AND pm.module = 'customers'
    WHERE p.id = auth.uid() AND p.status = 'active'
      AND (p.role IN ('super_admin','admin') OR pm.can_create = true)
  ));

-- Active users can update cheque status (non-financial fields)
CREATE POLICY "active_users_update_cheques" ON cheques
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'));

-- cheque_history: readable by all active users, insertable by active users
CREATE POLICY "active_users_read_cheque_history" ON cheque_history
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'));

CREATE POLICY "active_users_insert_cheque_history" ON cheque_history
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'));
