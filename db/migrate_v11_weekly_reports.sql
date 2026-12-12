-- 周报条目升级：关联项目 / 基金、上周工作、下周计划、@ 提及
-- 兼容原有 title/content 字段

CREATE TABLE IF NOT EXISTS funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  short_name text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO funds (name, short_name)
SELECT v.name, v.short_name
FROM (VALUES
  ('投行启航一期基金', '启航一期'),
  ('投行硬科技二期基金', '硬科技二期')
) AS v(name, short_name)
WHERE NOT EXISTS (SELECT 1 FROM funds);

ALTER TABLE weekly_reports
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_week_work text,
  ADD COLUMN IF NOT EXISTS next_week_plan text,
  ADD COLUMN IF NOT EXISTS mentions jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_weekly_reports_user_week ON weekly_reports(user_id, week_start DESC);
