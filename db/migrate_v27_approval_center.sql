-- 审批中心改版：节点到达时间 + 报销/用印审批意见字段
ALTER TABLE approval_records ADD COLUMN IF NOT EXISTS arrived_at timestamptz;

-- 第一级节点在提交时到达；后续节点在上一节点决策后到达。
WITH ranked AS (
  SELECT id,
         step_order,
         created_at,
         LAG(decided_at) OVER (PARTITION BY business_type, business_id ORDER BY step_order) AS prev_decided_at
  FROM approval_records
)
UPDATE approval_records a
SET arrived_at = CASE
  WHEN r.step_order = 1 THEN COALESCE(a.arrived_at, r.created_at)
  WHEN r.prev_decided_at IS NOT NULL THEN COALESCE(a.arrived_at, r.prev_decided_at)
  ELSE a.arrived_at
END
FROM ranked r
WHERE a.id = r.id AND a.arrived_at IS NULL;

ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS approval_remark text;
ALTER TABLE seal_requests ADD COLUMN IF NOT EXISTS approval_remark text;
