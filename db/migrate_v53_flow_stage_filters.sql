-- 审批流关联项目/基金的阶段筛选
ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS link_project_stages jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS link_fund_stages jsonb NOT NULL DEFAULT '[]'::jsonb;
