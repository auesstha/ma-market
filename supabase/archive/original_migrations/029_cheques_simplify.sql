-- 029_cheques_simplify.sql
-- Simplify cheque workflow:
--   • fn_cash_cheque: works from 'received' OR 'deposited' (no mandatory deposit step)
--   • cheque_recoveries: partial cash recovery for bounced cheques
--   • fn_recover_cheque_cash: record a partial/full cash recovery on a bounced cheque
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. fn_cash_cheque ────────────────────────────────────────────────────────
-- Drop the old fn_clear_cheque and replace with fn_cash_cheque.
-- Keeps backward compat: fn_clear_cheque now calls fn_cash_cheque.
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_cash_cheque(
  p_cheque_id          uuid,
  p_cashed_date        date,
  p_cashed_amount      numeric,
  p_payment_account_id uuid,
  p_bank_ref           text    DEFAULT NULL,
  p_notes              text    DEFAULT NULL,
  p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid          -- returns the new transaction id
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cheque        cheques%ROWTYPE;
  v_txn_no        text;
  v_seq           bigint;
  v_txn_id        uuid;
BEGIN
  -- Load cheque
  SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'cheque_not_found';
  END IF;

  -- Allow cashing from received OR deposited (not already cashed/cleared)
  IF v_cheque.status NOT IN ('received', 'deposited') THEN
    RAISE EXCEPTION 'cheque_already_processed: status=%', v_cheque.status;
  END IF;

  -- Idempotency guard
  IF v_cheque.collection_txn_id IS NOT NULL THEN
    RAISE EXCEPTION 'collection_already_exists';
  END IF;

  -- Generate txn_no: TXN-YYYYMMDD-NNNN
  SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no, '-', 3) AS bigint)), 0) + 1
    INTO v_seq
    FROM transactions
   WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_cashed_date, 'YYYYMMDD') || '-%';

  v_txn_no := 'TXN-' || TO_CHAR(p_cashed_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

  -- Insert customer_collection transaction
  INSERT INTO transactions (
    txn_no, entry_date, entry_type,
    party_id, amount_input, payment_account_id,
    reference, description,
    created_by, created_at
  )
  VALUES (
    v_txn_no,
    p_cashed_date,
    'customer_collection',
    v_cheque.party_id,
    p_cashed_amount,
    p_payment_account_id,
    'CHQ-' || v_cheque.cheque_no,
    COALESCE(p_notes, 'চেক ক্যাশ — ' || v_cheque.cheque_no || ' (' || v_cheque.bank_name || ')'),
    p_performed_by,
    NOW()
  )
  RETURNING id INTO v_txn_id;

  -- Update cheque → cleared (kept as 'cleared' in DB for backward compat; UI shows 'নগদ গ্রহণ')
  UPDATE cheques SET
    status             = 'cleared',
    cleared_date       = p_cashed_date,
    collection_txn_id  = v_txn_id,
    updated_by         = p_performed_by,
    updated_at         = NOW()
  WHERE id = p_cheque_id;

  -- History entry
  INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
  VALUES (
    p_cheque_id,
    v_cheque.status,
    'cleared',
    COALESCE(p_notes, 'চেক ক্যাশ · ' || v_txn_no) || COALESCE(' · ব্যাংক রেফ: ' || p_bank_ref, ''),
    p_performed_by
  );

  RETURN v_txn_id;
END;
$$;

-- Keep fn_clear_cheque as alias for backward compat (ChequeDetail still calls it)
CREATE OR REPLACE FUNCTION fn_clear_cheque(
  p_cheque_id          uuid,
  p_cleared_date       date,
  p_cleared_amount     numeric,
  p_payment_account_id uuid,
  p_bank_ref           text    DEFAULT NULL,
  p_notes              text    DEFAULT NULL,
  p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT fn_cash_cheque(p_cheque_id, p_cleared_date, p_cleared_amount,
                        p_payment_account_id, p_bank_ref, p_notes, p_performed_by);
$$;

-- ── 2. cheque_recoveries — partial cash recovery for bounced cheques ─────────
CREATE TABLE IF NOT EXISTS cheque_recoveries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cheque_id       uuid NOT NULL REFERENCES cheques(id) ON DELETE CASCADE,
  recovery_date   date NOT NULL,
  amount          numeric NOT NULL CHECK (amount > 0),
  payment_method  text NOT NULL DEFAULT 'cash'
                    CHECK (payment_method IN ('cash','bank_transfer','cheque_replacement','other')),
  txn_id          uuid REFERENCES transactions(id),   -- linked collection txn if cash
  note            text,
  created_by      uuid REFERENCES profiles(id),
  created_at      timestamptz DEFAULT NOW()
);

-- ── 3. fn_recover_cheque_cash ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fn_recover_cheque_cash(
  p_cheque_id          uuid,
  p_recovery_date      date,
  p_amount             numeric,
  p_payment_account_id uuid,
  p_payment_method     text    DEFAULT 'cash',
  p_note               text    DEFAULT NULL,
  p_performed_by       uuid    DEFAULT NULL
)
RETURNS uuid          -- returns recovery id
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_cheque     cheques%ROWTYPE;
  v_txn_no     text;
  v_seq        bigint;
  v_txn_id     uuid;
  v_rec_id     uuid;
  v_recovered  numeric;
BEGIN
  SELECT * INTO v_cheque FROM cheques WHERE id = p_cheque_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'cheque_not_found'; END IF;
  IF v_cheque.status != 'bounced' THEN
    RAISE EXCEPTION 'cheque_not_bounced: status=%', v_cheque.status;
  END IF;

  -- Total already recovered
  SELECT COALESCE(SUM(amount), 0) INTO v_recovered
    FROM cheque_recoveries WHERE cheque_id = p_cheque_id;

  IF v_recovered + p_amount > v_cheque.amount THEN
    RAISE EXCEPTION 'recovery_exceeds_cheque_amount';
  END IF;

  -- Create customer_collection transaction for cash/bank
  SELECT COALESCE(MAX(CAST(SPLIT_PART(txn_no, '-', 3) AS bigint)), 0) + 1
    INTO v_seq FROM transactions
   WHERE txn_no LIKE 'TXN-' || TO_CHAR(p_recovery_date, 'YYYYMMDD') || '-%';

  v_txn_no := 'TXN-' || TO_CHAR(p_recovery_date, 'YYYYMMDD') || '-' || LPAD(v_seq::text, 4, '0');

  INSERT INTO transactions (
    txn_no, entry_date, entry_type, party_id,
    amount_input, payment_account_id, reference, description, created_by, created_at
  ) VALUES (
    v_txn_no, p_recovery_date, 'customer_collection', v_cheque.party_id,
    p_amount, p_payment_account_id,
    'CHQ-REC-' || v_cheque.cheque_no,
    COALESCE(p_note, 'বাউন্স চেক রিকভারি — ' || v_cheque.cheque_no),
    p_performed_by, NOW()
  ) RETURNING id INTO v_txn_id;

  -- Record recovery
  INSERT INTO cheque_recoveries (cheque_id, recovery_date, amount, payment_method, txn_id, note, created_by)
  VALUES (p_cheque_id, p_recovery_date, p_amount, p_payment_method, v_txn_id, p_note, p_performed_by)
  RETURNING id INTO v_rec_id;

  -- Update cheque history
  INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
  VALUES (p_cheque_id, 'bounced', 'bounced',
    'রিকভারি: ' || p_amount::text || ' টাকা · ' || v_txn_no, p_performed_by);

  -- If fully recovered → mark as 'cleared'
  IF v_recovered + p_amount >= v_cheque.amount THEN
    UPDATE cheques SET
      status = 'cleared', cleared_date = p_recovery_date,
      collection_txn_id = v_txn_id,
      updated_by = p_performed_by, updated_at = NOW()
    WHERE id = p_cheque_id;

    INSERT INTO cheque_history (cheque_id, from_status, to_status, note, changed_by)
    VALUES (p_cheque_id, 'bounced', 'cleared', 'সম্পূর্ণ রিকভারি · ' || v_txn_no, p_performed_by);
  END IF;

  RETURN v_rec_id;
END;
$$;

-- ── 4. RLS for cheque_recoveries ─────────────────────────────────────────────
ALTER TABLE cheque_recoveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cheque_recoveries_read" ON cheque_recoveries
  FOR SELECT USING (fn_is_active(auth.uid()));

CREATE POLICY "cheque_recoveries_insert" ON cheque_recoveries
  FOR INSERT WITH CHECK (fn_is_active(auth.uid()));

-- ── 5. Update v_cheques view to expose recovery totals ───────────────────────
CREATE OR REPLACE VIEW v_cheques AS
SELECT
  c.*,
  p.name            AS party_name,
  p.phone           AS party_phone,
  COALESCE(r.recovered_total, 0)   AS recovered_total,
  c.amount - COALESCE(r.recovered_total, 0) AS outstanding_amount,
  -- is_overdue: received/deposited cheque past its cheque_date
  CASE
    WHEN c.status IN ('received','deposited')
     AND c.cheque_date < fn_today_dhaka()
    THEN true ELSE false
  END AS is_overdue,
  -- is_upcoming: cheque_date within next 7 days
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
