-- 周会讨论勾选状态
ALTER TABLE weekly_reports
  ADD COLUMN IF NOT EXISTS discussed_at timestamptz;
