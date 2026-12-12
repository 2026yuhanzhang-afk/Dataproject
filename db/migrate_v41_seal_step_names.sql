-- 用印流程节点名称更明确
UPDATE approval_flow_steps
SET step_name = CASE step_order
  WHEN 1 THEN '行政人事初审'
  WHEN 2 THEN '合伙人审批'
  ELSE step_name END
WHERE flow_id IN (SELECT id FROM approval_flows WHERE business_type = 'seal' AND status = 'active');
