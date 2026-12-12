-- 投资人认缴持仓、GP/员工跟投扩展
-- fund_investor_positions 是基金与投资人的唯一持仓/认缴来源，出资和分配流水必须挂在该持仓下

ALTER TABLE investors
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES oa_users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS investors_user_uniq
  ON investors (user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS investors_employee_idx
  ON investors (investor_type, user_id)
  WHERE investor_type = '员工跟投';

CREATE TABLE IF NOT EXISTS fund_investor_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  investor_id uuid NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'LP',
  committed_amount numeric(18, 2) NOT NULL DEFAULT 0,
  share numeric(9, 4) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fund_investor_positions_role_chk CHECK (role IN ('GP', 'LP')),
  CONSTRAINT fund_investor_positions_amount_chk CHECK (committed_amount >= 0),
  CONSTRAINT fund_investor_positions_share_chk CHECK (share >= 0 AND share <= 100)
);

CREATE UNIQUE INDEX IF NOT EXISTS fund_investor_positions_fund_investor_uniq
  ON fund_investor_positions (fund_id, investor_id);
CREATE INDEX IF NOT EXISTS fund_investor_positions_fund_idx
  ON fund_investor_positions (fund_id, role, share DESC);
CREATE INDEX IF NOT EXISTS fund_investor_positions_investor_idx
  ON fund_investor_positions (investor_id);
