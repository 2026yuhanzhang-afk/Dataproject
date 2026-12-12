-- 全站外观标准（Logo / 筛选器 / 搜索框 / 表格排版）
CREATE TABLE IF NOT EXISTS appearance_settings (
  id smallint PRIMARY KEY DEFAULT 1,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);

INSERT INTO appearance_settings (id, config)
VALUES (1, '{}'::jsonb)
ON CONFLICT (id) DO NOTHING;
