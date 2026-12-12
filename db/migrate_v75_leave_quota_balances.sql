-- 假期额度：上期结转 / 本期额度、清算程序、每日自动执行
ALTER TABLE leave_quota_rules ADD COLUMN IF NOT EXISTS carry_days numeric(7,1) NOT NULL DEFAULT 0;
ALTER TABLE leave_quota_rules ADD COLUMN IF NOT EXISTS current_days numeric(7,1) NOT NULL DEFAULT 0;

-- 旧数据迁移：旧“当前待清零额度”视为可用余额，进入本期额度；上期结转从 0 开始
UPDATE leave_quota_rules
SET carry_days = 0,
    current_days = pending_reset_days,
    updated_at = now()
WHERE carry_days = 0 AND current_days = 0 AND pending_reset_days > 0;

CREATE TABLE IF NOT EXISTS leave_quota_reset_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  leave_type_id uuid NOT NULL UNIQUE REFERENCES leave_types(id) ON DELETE CASCADE,
  reset_month smallint NOT NULL DEFAULT 3,
  reset_day smallint NOT NULL DEFAULT 31,
  enabled boolean NOT NULL DEFAULT true,
  last_reset_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_quota_reset_rules_month_check CHECK (reset_month BETWEEN 1 AND 12),
  CONSTRAINT leave_quota_reset_rules_day_check CHECK (reset_day BETWEEN 1 AND 31)
);

INSERT INTO leave_quota_reset_rules (leave_type_id, reset_month, reset_day, enabled)
SELECT id, 3, 31, true FROM leave_types WHERE code IN ('annual', 'childcare')
ON CONFLICT (leave_type_id) DO NOTHING;

-- 发放程序改为每日校验，漏发自动补发
UPDATE scheduled_tasks
SET frequency = 'day', month = NULL, day = NULL, day_type = 'day', hour = 1, minute = 0,
    description = '每日校验假期额度发放与清零日期，按配置自动发放、结转、清零，漏发自动补发。',
    updated_at = now()
WHERE builtin_key = 'leave_quota_monthly';
