-- 我的周报：行序与周会自动提交
ALTER TABLE weekly_reports
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_weekly_reports_user_week_order
  ON weekly_reports(user_id, week_start DESC, sort_order, created_at);
