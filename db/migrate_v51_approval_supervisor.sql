-- 账号直属上级 + 审批流流程绑定/发起选项/关联设置
ALTER TABLE oa_users
  ADD COLUMN IF NOT EXISTS supervisor_id uuid REFERENCES oa_users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_oa_users_supervisor ON oa_users(supervisor_id);

ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS start_requires_attachment boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS start_attachment_label text,
  ADD COLUMN IF NOT EXISTS link_flow_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS link_flow_type text,
  ADD COLUMN IF NOT EXISTS link_flow_unique boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS link_project_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS link_project_pipeline text,
  ADD COLUMN IF NOT EXISTS link_fund_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS link_fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS leave_type_codes text[],
  ADD COLUMN IF NOT EXISTS business_subtype text;

ALTER TABLE approval_records
  ADD COLUMN IF NOT EXISTS flow_id uuid,
  ADD COLUMN IF NOT EXISTS flow_name text,
  ADD COLUMN IF NOT EXISTS attachment_submitted integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_approval_records_flow ON approval_records(flow_id);

ALTER TABLE seal_requests
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL;
