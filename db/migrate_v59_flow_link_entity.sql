-- 审批流「关联设置」增加关联到主体：基金管理人（投资人表中的 GP）或报销主体
ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS link_entity_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS link_entity_type text;
