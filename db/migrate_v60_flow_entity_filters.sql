-- 审批流「关联到主体」增加主体筛选条件（基金管理人取自投资人表）
ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS link_entity_filters jsonb NOT NULL DEFAULT '[]'::jsonb;
