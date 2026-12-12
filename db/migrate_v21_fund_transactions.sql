-- v21: 基金交易记录、交易变更审批、项目总股本
ALTER TABLE projects ADD COLUMN IF NOT EXISTS total_shares numeric(18,4);

CREATE TABLE IF NOT EXISTS fund_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE RESTRICT,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  trade_type text NOT NULL,
  amount numeric(18,2) NOT NULL,          -- 出资为负，现金流入为正
  transaction_price numeric(18,4),        -- 元/股
  shares numeric(18,4),                   -- 万股
  trade_date date NOT NULL,
  note text,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fund_transactions_fund ON fund_transactions(fund_id, trade_date);
CREATE INDEX IF NOT EXISTS idx_fund_transactions_project ON fund_transactions(project_id, trade_date);

CREATE TABLE IF NOT EXISTS fund_transaction_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid REFERENCES fund_transactions(id) ON DELETE SET NULL,
  action text NOT NULL,                   -- edit / delete
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending', -- pending / approved / rejected
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  applied_at timestamptz,
  remark text,
  approval_remark text
);
CREATE INDEX IF NOT EXISTS idx_fund_tx_requests_tx ON fund_transaction_requests(transaction_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fund_tx_requests_pending
  ON fund_transaction_requests(transaction_id) WHERE status = 'pending';

-- 基金交易变更审批流不再由迁移脚本内置。
-- 审批节点必须由管理员在后台「审批流设置」中配置；未配置时提交会被拒绝并提示。
