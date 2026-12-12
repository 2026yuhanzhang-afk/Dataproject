-- 可被审批流关联的记录表：记录已关联的审批流 id（逗号分隔）
ALTER TABLE attendance_records ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE makeup_requests ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE outside_records ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE business_trips ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE seal_requests ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
ALTER TABLE fund_transaction_requests ADD COLUMN IF NOT EXISTS linked_approval_flow_ids text NOT NULL DEFAULT '';
