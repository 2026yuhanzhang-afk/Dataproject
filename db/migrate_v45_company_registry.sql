-- 公司工商登记信息（企查查 CLI 补全）
ALTER TABLE companies ADD COLUMN IF NOT EXISTS credit_code text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_representative text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS company_type text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registration_status text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registered_address text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS business_scope text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS paid_in_capital numeric(18,2);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS registration_authority text;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS approved_at date;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS qcc_synced_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_companies_credit_code ON companies (credit_code);
