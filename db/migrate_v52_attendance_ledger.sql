-- v52：考勤记录台账、补卡关联考勤记录、审批流关联记录筛选条件
ALTER TABLE makeup_requests
  ADD COLUMN IF NOT EXISTS attendance_record_id uuid REFERENCES attendance_records(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attendance_rule_id uuid REFERENCES attendance_rules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'self';

CREATE INDEX IF NOT EXISTS idx_makeup_requests_attendance ON makeup_requests(attendance_record_id);
CREATE INDEX IF NOT EXISTS idx_makeup_requests_user_date ON makeup_requests(user_id, punch_date, punch_type);

ALTER TABLE approval_flows
  ADD COLUMN IF NOT EXISTS link_record_filters jsonb NOT NULL DEFAULT '[]'::jsonb;
