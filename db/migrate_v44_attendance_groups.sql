-- 考勤打卡组：显式成员、地图打卡中心与半径
ALTER TABLE attendance_rules
  ADD COLUMN IF NOT EXISTS center_name text,
  ADD COLUMN IF NOT EXISTS center_address text;

CREATE TABLE IF NOT EXISTS attendance_rule_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES attendance_rules(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  punch_type text NOT NULL CHECK (punch_type IN ('check_in', 'check_out')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, user_id),
  UNIQUE (user_id, punch_type)
);

CREATE INDEX IF NOT EXISTS idx_attendance_rule_members_rule ON attendance_rule_members (rule_id);
CREATE INDEX IF NOT EXISTS idx_attendance_rule_members_user ON attendance_rule_members (user_id, punch_type);
