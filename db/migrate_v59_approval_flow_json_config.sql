-- v59: 审批流结构配置 JSON 化
-- 同一业务类型可存在多条结构不同的审批流，每条审批流自带：
--   link_config  关联条件（记录 / 项目 / 基金 / 主体）
--   form_fields  发起表单控件（原字段已是 JSONB，保持不变）
--   step_config  审批节点顺序与节点规则
-- 关联条件和审批节点不再依赖固定的横向字段与子表结构。

BEGIN;

CREATE TABLE IF NOT EXISTS approval_flows_backup_v59 AS TABLE approval_flows;
CREATE TABLE IF NOT EXISTS approval_flow_steps_backup_v59 AS TABLE approval_flow_steps;

ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS link_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS step_config jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE approval_flows SET link_config = jsonb_build_object(
  'link_flow_enabled', COALESCE(link_flow_enabled, false),
  'link_flow_type', link_flow_type,
  'link_flow_unique', COALESCE(link_flow_unique, false),
  'link_record_filters', COALESCE(link_record_filters, '[]'::jsonb),
  'link_project_enabled', COALESCE(link_project_enabled, false),
  'link_project_pipeline', link_project_pipeline,
  'link_project_stages', COALESCE(link_project_stages, '[]'::jsonb),
  'link_fund_enabled', COALESCE(link_fund_enabled, false),
  'link_fund_id', link_fund_id::text,
  'link_fund_stages', COALESCE(link_fund_stages, '[]'::jsonb),
  'link_entity_enabled', COALESCE(link_entity_enabled, false),
  'link_entity_type', link_entity_type,
  'link_entity_filters', COALESCE(link_entity_filters, '[]'::jsonb)
)
WHERE link_config = '{}'::jsonb;

UPDATE approval_flows f SET step_config = COALESCE((
  SELECT jsonb_agg(jsonb_build_object(
    'step_order', s.step_order,
    'step_name', s.step_name,
    'approver_role', s.approver_role,
    'approver_user_id', s.approver_user_id::text,
    'requires_attachment', COALESCE(s.requires_attachment, false),
    'attachment_label', s.attachment_label,
    'requires_remark', COALESCE(s.requires_remark, false),
    'allow_agent_approve', COALESCE(s.allow_agent_approve, false),
    'allow_transfer', COALESCE(s.allow_transfer, false),
    'timeout_days', s.timeout_days
  ) ORDER BY s.step_order)
  FROM approval_flow_steps s WHERE s.flow_id = f.id
), '[]'::jsonb)
WHERE f.step_config = '[]'::jsonb;

COMMIT;
