-- 基金投委名单
ALTER TABLE funds
  ADD COLUMN IF NOT EXISTS committee jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 项目投票：关联基金、投决/退出要素
ALTER TABLE project_votes
  ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS investment_amount numeric(18,2),
  ADD COLUMN IF NOT EXISTS shares_acquired numeric(18,4),
  ADD COLUMN IF NOT EXISTS pre_money_valuation numeric(18,2),
  ADD COLUMN IF NOT EXISTS exit_price numeric(18,4),
  ADD COLUMN IF NOT EXISTS shares_sold numeric(18,4),
  ADD COLUMN IF NOT EXISTS exit_valuation numeric(18,2);

UPDATE project_votes v
SET fund_id = p.fund_id
FROM projects p
WHERE p.id = v.project_id AND v.fund_id IS NULL AND p.fund_id IS NOT NULL;

-- 投票时的投委快照与逐人票型
CREATE TABLE IF NOT EXISTS project_vote_members (
  vote_id uuid NOT NULL REFERENCES project_votes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text,
  sort_order integer NOT NULL DEFAULT 0,
  decision text CHECK (decision IN ('agree', 'oppose', 'abstain')),
  voted_at timestamptz,
  PRIMARY KEY (vote_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_vote_members_user_idx
  ON project_vote_members (user_id, decision);
