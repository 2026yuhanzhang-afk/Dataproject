-- 假期额度重构：下年发放计划、统一发放/清零日期、请假扣减来源
ALTER TABLE leave_quota_rules ADD COLUMN IF NOT EXISTS next_year integer;
ALTER TABLE leave_quota_rules ADD COLUMN IF NOT EXISTS next_year_days numeric(7,1);

ALTER TABLE leave_quota_reset_rules ADD COLUMN IF NOT EXISTS grant_month smallint;
ALTER TABLE leave_quota_reset_rules ADD COLUMN IF NOT EXISTS grant_day smallint;
ALTER TABLE leave_quota_reset_rules ADD COLUMN IF NOT EXISTS grant_enabled boolean NOT NULL DEFAULT true;

UPDATE leave_quota_reset_rules SET grant_month = 1 WHERE grant_month IS NULL;
UPDATE leave_quota_reset_rules SET grant_day = 1 WHERE grant_day IS NULL;

INSERT INTO leave_quota_reset_rules (leave_type_id, grant_month, grant_day, grant_enabled, reset_month, reset_day, enabled)
SELECT id, 1, 1, true, 3, 31, true FROM leave_types WHERE code IN ('annual', 'childcare')
ON CONFLICT (leave_type_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS leave_quota_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leave_id uuid NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  rule_id uuid NOT NULL REFERENCES leave_quota_rules(id) ON DELETE CASCADE,
  value_field text NOT NULL,
  amount numeric(7,1) NOT NULL,
  status text NOT NULL DEFAULT 'deducted',
  created_at timestamptz NOT NULL DEFAULT now(),
  refunded_at timestamptz,
  refund_reason text
);

CREATE INDEX IF NOT EXISTS idx_leave_quota_deductions_leave
  ON leave_quota_deductions(leave_id, status);
