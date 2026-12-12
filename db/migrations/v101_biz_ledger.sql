-- v101 经营域台账：合同、开票、回款、成本；项目表补充数据治理语义字段
-- 金额统一 numeric(18,2)，单位元。jdy_id 为简道云记录 ID，导入脚本按它去重（可重复执行）。

ALTER TABLE projects ADD COLUMN IF NOT EXISTS biz_line text DEFAULT 'dg' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS pm_user_id uuid REFERENCES oa_users(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS industry text;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS planned_start date;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS planned_end date;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS progress integer DEFAULT 0 NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS jdy_id text;
CREATE UNIQUE INDEX IF NOT EXISTS projects_jdy_id_uq ON projects(jdy_id) WHERE jdy_id IS NOT NULL;
COMMENT ON COLUMN projects.biz_line IS '业务线：dg=数据治理交付；invest=基线投资项目';
COMMENT ON COLUMN projects.progress IS '交付进度百分比 0-100';

CREATE TABLE IF NOT EXISTS contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_no text NOT NULL UNIQUE,
  title text NOT NULL,
  company_id uuid REFERENCES companies(id) ON DELETE RESTRICT,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  signed_date date,
  status text DEFAULT '执行中' NOT NULL,
  payment_plan jsonb DEFAULT '[]'::jsonb NOT NULL,
  owner_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  note text DEFAULT '' NOT NULL,
  jdy_id text,
  proposal_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contracts_jdy_id_uq ON contracts(jdy_id) WHERE jdy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_company_idx ON contracts(company_id);
CREATE INDEX IF NOT EXISTS contracts_project_idx ON contracts(project_id);
COMMENT ON COLUMN contracts.payment_plan IS '付款期次计划：[{"installment":1,"ratio":0.3,"amount":300000,"due":"2027-01-31","condition":"签约"}]';

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  installment integer,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  invoice_date date NOT NULL,
  invoice_no text,
  note text DEFAULT '' NOT NULL,
  jdy_id text,
  proposal_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_jdy_id_uq ON invoices(jdy_id) WHERE jdy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS invoices_contract_idx ON invoices(contract_id);

CREATE TABLE IF NOT EXISTS receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  installment integer,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  received_date date NOT NULL,
  payer text DEFAULT '' NOT NULL,
  note text DEFAULT '' NOT NULL,
  jdy_id text,
  proposal_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS receipts_jdy_id_uq ON receipts(jdy_id) WHERE jdy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS receipts_contract_idx ON receipts(contract_id);
CREATE INDEX IF NOT EXISTS receipts_date_idx ON receipts(received_date);

-- 成本：雏形只为“项目毛利”卡提供数据来源（导入或手工登记），Q1 再细化到人工工时归集
CREATE TABLE IF NOT EXISTS cost_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  category text DEFAULT '人工' NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  entry_date date NOT NULL,
  note text DEFAULT '' NOT NULL,
  jdy_id text,
  proposal_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS cost_entries_jdy_id_uq ON cost_entries(jdy_id) WHERE jdy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS cost_entries_project_idx ON cost_entries(project_id);
