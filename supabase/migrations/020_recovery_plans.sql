-- 020_recovery_plans.sql
-- Tracks old-dues recovery: snapshots each customer's balance on a cutoff date,
-- then measures how much has been collected since.

CREATE TABLE IF NOT EXISTS recovery_plans (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id     uuid        NOT NULL REFERENCES parties(id),
  cutoff_date  date        NOT NULL,
  old_balance  numeric     NOT NULL,          -- balance snapshot on cutoff_date
  status       text        NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active','completed')),
  notes        text,
  created_by   uuid        REFERENCES profiles(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE(party_id)                            -- one plan per customer at a time
);

ALTER TABLE recovery_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "active users read recovery_plans"
  ON recovery_plans FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
  ));

CREATE POLICY "active users manage recovery_plans"
  ON recovery_plans FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND status = 'active'
  ));
