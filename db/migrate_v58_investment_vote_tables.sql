-- 三张投资投票业务记录表：用于审批流「关联到记录」
-- 赞成/反对/弃权票均保存投票人头像快照，结构：[{user_id, full_name, avatar}]
-- 投票结果由赞成票与反对票数量自动计算：赞成票多于反对票为「通过」，否则为「未通过」

CREATE TABLE IF NOT EXISTS investment_initiation_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  round text,
  valuation numeric(20, 2),
  investment_amount numeric(20, 2),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE
      WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过'
      ELSE '未通过'
    END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS investment_decision_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  round text,
  valuation numeric(20, 2),
  investment_amount numeric(20, 2),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE
      WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过'
      ELSE '未通过'
    END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS investment_exit_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  valuation numeric(20, 2),
  shares_to_sell numeric(20, 4),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE
      WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过'
      ELSE '未通过'
    END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investment_initiation_votes_date
  ON investment_initiation_votes(vote_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_investment_decision_votes_date
  ON investment_decision_votes(vote_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_investment_exit_votes_date
  ON investment_exit_votes(vote_date DESC, created_at DESC);
