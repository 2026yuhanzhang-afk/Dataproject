-- 投资人（LP）主数据与基金-投资人资金流水
-- 出资 / 分配均以 investor_id + fund_id 为核心，一笔流水对应一只基金与一位投资人

CREATE TABLE IF NOT EXISTS investors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  investor_type text NOT NULL DEFAULT '其他机构',
  contact_name text,
  phone text,
  email text,
  region text,
  tax_no text,
  aum numeric(18, 2),
  status text NOT NULL DEFAULT 'active',
  notes text,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS investors_name_uniq ON investors (lower(name));
CREATE INDEX IF NOT EXISTS investors_type_idx ON investors (investor_type, status);
CREATE INDEX IF NOT EXISTS investors_created_idx ON investors (created_at DESC);

CREATE TABLE IF NOT EXISTS investor_cashflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_id uuid NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  flow_type text NOT NULL,
  amount numeric(18, 2) NOT NULL,
  trade_date date NOT NULL,
  note text,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT investor_cashflows_type_chk CHECK (flow_type IN ('contribution', 'distribution')),
  CONSTRAINT investor_cashflows_amount_chk CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS investor_cashflows_investor_idx ON investor_cashflows (investor_id, trade_date DESC);
CREATE INDEX IF NOT EXISTS investor_cashflows_fund_idx ON investor_cashflows (fund_id, trade_date DESC);
CREATE INDEX IF NOT EXISTS investor_cashflows_type_idx ON investor_cashflows (flow_type, trade_date DESC);
