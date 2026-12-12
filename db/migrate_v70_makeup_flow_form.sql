-- 补卡申请按审批流「表单控件」动态填报：保存所用流程与表单快照/填写值
ALTER TABLE makeup_requests
  ADD COLUMN IF NOT EXISTS flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_makeup_requests_flow ON makeup_requests(flow_id);
