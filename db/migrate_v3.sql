-- v3：单据字段扩展（仅新增，不改动账号相关表）
ALTER TABLE outside_records ADD COLUMN IF NOT EXISTS mode text DEFAULT 'outside';
ALTER TABLE outside_records ADD COLUMN IF NOT EXISTS period_start text DEFAULT 'am';
ALTER TABLE outside_records ADD COLUMN IF NOT EXISTS period_end text DEFAULT 'pm';

ALTER TABLE business_trips ADD COLUMN IF NOT EXISTS destinations jsonb DEFAULT '[]'::jsonb;
ALTER TABLE business_trips ADD COLUMN IF NOT EXISTS period_start text DEFAULT 'am';
ALTER TABLE business_trips ADD COLUMN IF NOT EXISTS period_end text DEFAULT 'pm';

ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS business_trip_ids jsonb DEFAULT '[]'::jsonb;
ALTER TABLE expense_claims ADD COLUMN IF NOT EXISTS claim_type text;

ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS period_start text DEFAULT 'am';
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS period_end text DEFAULT 'pm';

CREATE TABLE IF NOT EXISTS makeup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES oa_users(id) ON DELETE CASCADE,
  punch_date date NOT NULL,
  punch_type text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approval_remark text,
  approved_at timestamptz,
  attachments jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now()
);
