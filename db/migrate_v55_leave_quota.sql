-- 假期额度规则、每月执行记录与逐条校验日志
CREATE TABLE IF NOT EXISTS leave_quota_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  leave_type_id uuid NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
  disable_date date,
  reset_month smallint,
  grant_month smallint NOT NULL DEFAULT 1,
  grant_day smallint NOT NULL DEFAULT 1,
  annual_days numeric(7,1) NOT NULL DEFAULT 0,
  last_reset_date date,
  last_grant_date date,
  pending_reset_days numeric(7,1) NOT NULL DEFAULT 0,
  current_year_days numeric(7,1) NOT NULL DEFAULT 0,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_quota_rules_user_type_key UNIQUE (user_id, leave_type_id),
  CONSTRAINT leave_quota_rules_reset_month_check CHECK (reset_month IS NULL OR reset_month IN (12, 1, 2, 3)),
  CONSTRAINT leave_quota_rules_grant_month_check CHECK (grant_month BETWEEN 1 AND 12),
  CONSTRAINT leave_quota_rules_grant_day_check CHECK (grant_day BETWEEN 1 AND 31),
  CONSTRAINT leave_quota_rules_annual_days_check CHECK (annual_days >= 0)
);

CREATE INDEX IF NOT EXISTS idx_leave_quota_rules_user ON leave_quota_rules (user_id);
CREATE INDEX IF NOT EXISTS idx_leave_quota_rules_type ON leave_quota_rules (leave_type_id);

CREATE TABLE IF NOT EXISTS leave_quota_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_at timestamptz NOT NULL DEFAULT now(),
  trigger_type text NOT NULL DEFAULT 'manual',
  target_date date NOT NULL,
  checked_count integer NOT NULL DEFAULT 0,
  grant_count integer NOT NULL DEFAULT 0,
  reset_count integer NOT NULL DEFAULT 0,
  error_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'success',
  message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leave_quota_runs_run_at ON leave_quota_runs (run_at DESC);

CREATE TABLE IF NOT EXISTS leave_quota_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES leave_quota_runs(id) ON DELETE CASCADE,
  rule_id uuid REFERENCES leave_quota_rules(id) ON DELETE SET NULL,
  user_id uuid,
  leave_type_id uuid,
  action text NOT NULL,
  action_date date,
  amount numeric(7,1),
  pending_before numeric(7,1),
  pending_after numeric(7,1),
  year_before numeric(7,1),
  year_after numeric(7,1),
  status text NOT NULL DEFAULT 'success',
  message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_leave_quota_logs_run ON leave_quota_logs (run_id, created_at);
CREATE INDEX IF NOT EXISTS idx_leave_quota_logs_rule ON leave_quota_logs (rule_id, created_at DESC);
