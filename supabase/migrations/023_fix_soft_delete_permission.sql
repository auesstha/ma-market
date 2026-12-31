-- =============================================================================
-- Migration 023: Fix soft_delete_transaction — allow admin + super_admin
--
-- Problem: soft_delete_transaction used fn_is_super_admin, so only super_admin
-- could delete transactions. Admin role users received "শুধুমাত্র সুপার অ্যাডমিন
-- এন্ট্রি মুছতে পারবেন।" error even from the admin panel.
--
-- Fix: replace fn_is_super_admin guard with fn_is_admin, which already includes
-- both 'admin' and 'super_admin' roles (see fn_is_admin in 003_market_functions).
-- =============================================================================

CREATE OR REPLACE FUNCTION soft_delete_transaction(p_txn_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn_no     text;
  v_is_deleted bool;
  v_role       text;
BEGIN
  -- Allow admin + super_admin (fn_is_admin covers both)
  IF NOT fn_is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'শুধুমাত্র অ্যাডমিন এন্ট্রি মুছতে পারবেন।';
  END IF;

  SELECT txn_no, is_deleted INTO v_txn_no, v_is_deleted
    FROM transactions WHERE id = p_txn_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'এন্ট্রি পাওয়া যায়নি: %', p_txn_id;
  END IF;

  -- Idempotent: already deleted → no-op
  IF v_is_deleted THEN RETURN; END IF;

  -- Get caller's role for audit note
  SELECT role INTO v_role FROM profiles WHERE id = auth.uid();

  UPDATE transactions
     SET is_deleted = true,
         deleted_by = auth.uid(),
         deleted_at = now(),
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_txn_id;

  INSERT INTO audit_log (performed_by, action, target_table, target_id, new_value, note)
  VALUES (
    auth.uid(),
    'soft_delete_txn',
    'transactions',
    p_txn_id,
    jsonb_build_object('is_deleted', true, 'txn_no', v_txn_no),
    v_txn_no || ' ' || COALESCE(v_role, 'admin') || ' কর্তৃক মুছে ফেলা হয়েছে'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION soft_delete_transaction(uuid) TO authenticated;
