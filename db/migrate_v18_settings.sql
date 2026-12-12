-- 考勤 / 报销设置增强
ALTER TABLE attendance_rules
  ADD COLUMN IF NOT EXISTS applicable_roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS applicable_regions jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE company_entities
  ADD COLUMN IF NOT EXISTS tax_no text,
  ADD COLUMN IF NOT EXISTS invoice_address text,
  ADD COLUMN IF NOT EXISTS invoice_phone text,
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS invoice_email text,
  ADD COLUMN IF NOT EXISTS invoice_type text DEFAULT '增值税专用发票',
  ADD COLUMN IF NOT EXISTS invoice_note text;

CREATE INDEX IF NOT EXISTS idx_company_entities_status ON company_entities (status);
