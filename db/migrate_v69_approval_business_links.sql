-- 四类业务申请表补齐用印式“关联项目/基金”字段
ALTER TABLE outside_records
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL;

ALTER TABLE business_trips
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL;

ALTER TABLE expense_claims
  ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL;
