-- v2: 审批流改造（顺序节点、资料上传要求、逐级审批记录）
ALTER TABLE approval_flows ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE approval_flows ADD COLUMN IF NOT EXISTS condition_desc text;

ALTER TABLE approval_flow_steps ADD COLUMN IF NOT EXISTS step_name text;
ALTER TABLE approval_flow_steps ADD COLUMN IF NOT EXISTS requires_attachment boolean NOT NULL DEFAULT false;
ALTER TABLE approval_flow_steps ADD COLUMN IF NOT EXISTS requires_remark boolean NOT NULL DEFAULT false;

ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS approver_role text;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS approver_user_id uuid;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS step_name text;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS requires_attachment boolean NOT NULL DEFAULT false;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS requires_remark boolean NOT NULL DEFAULT false;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending';
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS approver_name text;

-- 业务单据的附件（报销明细/用印材料/请假证明）
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE outside_records ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE business_trips ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE seal_requests ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_approval_records_biz ON approval_records(business_type, business_id, step_order);
CREATE INDEX IF NOT EXISTS idx_approval_records_pending ON approval_records(status);
