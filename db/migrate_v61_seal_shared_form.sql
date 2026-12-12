-- 用印申请共享数据表：所有绑定到用印业务的审批流共用 seal_requests
-- 公共字段保持强类型；流程差异字段存入 form_data，并保存提交时的表单结构快照

BEGIN;

ALTER TABLE seal_requests
  ADD COLUMN IF NOT EXISTS flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS form_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 历史单据回填审批流
UPDATE seal_requests s
SET flow_id = r.flow_id
FROM (
  SELECT DISTINCT ON (business_id) business_id, flow_id
  FROM approval_records
  WHERE business_type = 'seal' AND flow_id IS NOT NULL
  ORDER BY business_id, step_order
) r
WHERE s.id = r.business_id AND s.flow_id IS NULL;

-- 历史单据回填流程表单结构，便于详情按当时配置展示
UPDATE seal_requests s
SET form_fields = COALESCE(f.form_fields, '[]'::jsonb)
FROM approval_flows f
WHERE s.flow_id = f.id AND (s.form_fields IS NULL OR s.form_fields = '[]'::jsonb);

CREATE INDEX IF NOT EXISTS idx_seal_requests_flow ON seal_requests(flow_id);
CREATE INDEX IF NOT EXISTS idx_seal_requests_user ON seal_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_seal_requests_status ON seal_requests(status);
CREATE INDEX IF NOT EXISTS idx_seal_requests_created ON seal_requests(created_at DESC);

COMMIT;
