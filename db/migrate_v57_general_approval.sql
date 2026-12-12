-- 通用审批与表单余额扣减台账
CREATE TABLE IF NOT EXISTS general_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  flow_id uuid REFERENCES approval_flows(id) ON DELETE SET NULL,
  title text NOT NULL,
  form_data jsonb NOT NULL DEFAULT '[]'::jsonb,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approval_remark text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_general_approval_requests_user
  ON general_approval_requests(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_general_approval_requests_status
  ON general_approval_requests(status);

CREATE TABLE IF NOT EXISTS general_approval_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES general_approval_requests(id) ON DELETE CASCADE,
  form_field_id text NOT NULL,
  field_label text,
  record_type text NOT NULL,
  record_id uuid NOT NULL,
  record_label text,
  value_field text NOT NULL,
  amount numeric(20, 6) NOT NULL,
  status text NOT NULL DEFAULT 'deducted',
  created_at timestamptz NOT NULL DEFAULT now(),
  refunded_at timestamptz,
  refund_reason text
);

CREATE INDEX IF NOT EXISTS idx_general_approval_deductions_request
  ON general_approval_deductions(request_id, status);
