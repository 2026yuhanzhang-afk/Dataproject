-- 审批流配置：取消业务类型，改为按用户组配置；补充助理、转交、超时等节点属性
ALTER TABLE approval_flows ALTER COLUMN business_type DROP NOT NULL;

ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS user_group_id uuid REFERENCES user_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS allow_agent_start boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_approval_flows_user_group ON approval_flows(user_group_id);

ALTER TABLE approval_flow_steps
  ADD COLUMN IF NOT EXISTS attachment_label text,
  ADD COLUMN IF NOT EXISTS allow_agent_approve boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_transfer boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS timeout_days integer;

-- 旧流程中已要求上传资料的节点补齐附件名称，避免编辑旧流程时因新校验无法保存
UPDATE approval_flow_steps AS s
SET attachment_label = CASE
  WHEN s.approver_role = 'applicant' THEN '证明材料'
  WHEN f.business_type IN ('travel_expense', 'general_expense', 'expense') THEN '报销凭证'
  ELSE '附件'
END
FROM approval_flows AS f
WHERE f.id = s.flow_id
  AND s.requires_attachment = true
  AND (s.attachment_label IS NULL OR s.attachment_label = '');

