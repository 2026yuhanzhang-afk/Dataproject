-- v29：项目协同推进/终止自动生成周会排期
ALTER TABLE weekly_reports ADD COLUMN IF NOT EXISTS auto_kind text;
CREATE UNIQUE INDEX IF NOT EXISTS weekly_reports_auto_kind_idx
  ON weekly_reports (project_id, auto_kind) WHERE auto_kind IS NOT NULL;
