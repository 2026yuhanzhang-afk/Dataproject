-- 自定义审批流表单控件配置
ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;
