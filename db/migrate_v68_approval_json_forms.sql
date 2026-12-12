-- 四类审批统一为“审批流驱动 + JSON 灵活保存”
-- 与 seal_requests 保持一致：flow_id 绑定流程，form_fields 保存字段快照，form_data 保存填报值。

ALTER TABLE outside_records
  ADD COLUMN IF NOT EXISTS flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE outside_records
  ALTER COLUMN start_time DROP NOT NULL,
  ALTER COLUMN end_time DROP NOT NULL,
  ALTER COLUMN reason DROP NOT NULL;

ALTER TABLE business_trips
  ADD COLUMN IF NOT EXISTS flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE business_trips
  ALTER COLUMN start_date DROP NOT NULL,
  ALTER COLUMN end_date DROP NOT NULL,
  ALTER COLUMN destination DROP NOT NULL,
  ALTER COLUMN reason DROP NOT NULL;

ALTER TABLE expense_claims
  ADD COLUMN IF NOT EXISTS flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE general_approval_requests
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE general_approval_requests
  ALTER COLUMN form_data SET DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_outside_records_flow ON outside_records(flow_id);
CREATE INDEX IF NOT EXISTS idx_business_trips_flow ON business_trips(flow_id);
CREATE INDEX IF NOT EXISTS idx_expense_claims_flow ON expense_claims(flow_id);
