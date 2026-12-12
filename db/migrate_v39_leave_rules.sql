-- 假期规则：只有年假、育儿假有预设额度；证明材料类假期事后补交
ALTER TABLE leave_types
  ADD COLUMN IF NOT EXISTS requires_proof boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS manual_quota boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ALTER COLUMN default_days DROP NOT NULL;

UPDATE leave_types SET default_days = NULL, requires_proof = true WHERE code IN ('sick', 'marriage', 'maternity', 'bereft');
UPDATE leave_types SET default_days = NULL, requires_proof = true WHERE code = 'bereavement';
UPDATE leave_types SET default_days = NULL, requires_proof = false WHERE code = 'personal';
UPDATE leave_types SET default_days = 10, requires_proof = false WHERE code = 'annual';

UPDATE leave_types SET name = '产假', default_days = NULL, requires_proof = true WHERE code = 'maternity';

INSERT INTO leave_types (name, code, unit, default_days, requires_proof, manual_quota, sort_order)
SELECT '陪产假', 'paternity', 'day', NULL, true, false, 7
WHERE NOT EXISTS (SELECT 1 FROM leave_types WHERE code = 'paternity');

INSERT INTO leave_types (name, code, unit, default_days, requires_proof, manual_quota, sort_order)
SELECT '育儿假', 'childcare', 'day', 10, false, true, 4
WHERE NOT EXISTS (SELECT 1 FROM leave_types WHERE code = 'childcare');

UPDATE leave_types SET sort_order = CASE code
  WHEN 'annual' THEN 1 WHEN 'personal' THEN 2 WHEN 'sick' THEN 3 WHEN 'childcare' THEN 4
  WHEN 'marriage' THEN 5 WHEN 'maternity' THEN 6 WHEN 'paternity' THEN 7 WHEN 'bereavement' THEN 8
  ELSE sort_order END;

CREATE TABLE IF NOT EXISTS leave_allocations (
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  leave_type_id uuid NOT NULL REFERENCES leave_types(id) ON DELETE CASCADE,
  year integer NOT NULL,
  days numeric(6,1) NOT NULL DEFAULT 0,
  updated_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, leave_type_id, year)
);

-- 证明材料类请假的审批流不再由迁移脚本内置。
-- 审批节点必须由管理员在后台「审批流设置」中配置；未配置时请假提交会被拒绝并提示。
