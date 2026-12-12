BEGIN;

-- 项目关联基金：新建项目必须匹配一只已创建基金
ALTER TABLE projects ADD COLUMN IF NOT EXISTS fund_id uuid REFERENCES funds(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS exited_at date;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS exit_reason text;
CREATE INDEX IF NOT EXISTS idx_projects_fund ON projects(fund_id);

-- 基金生命周期统一为五段口径
UPDATE funds SET lifecycle_stage = '募集期' WHERE lifecycle_stage = '募集中';
UPDATE funds SET lifecycle_stage = '退出期' WHERE lifecycle_stage = '延期';
ALTER TABLE funds ALTER COLUMN lifecycle_stage SET DEFAULT '募集期';

-- 基金协同：成员、Agent、对话、资源池
CREATE TABLE IF NOT EXISTS fund_collab_members (
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT '投资经理',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fund_id, user_id)
);

CREATE TABLE IF NOT EXISTS fund_collab_agents (
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  agent_key text NOT NULL,
  name text NOT NULL,
  role text,
  color text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fund_id, agent_key)
);

CREATE TABLE IF NOT EXISTS fund_collab_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  sender_type text NOT NULL DEFAULT 'user',
  sender_user_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  sender_name text,
  sender_role text,
  agent_key text,
  content text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fund_collab_messages_fund ON fund_collab_messages(fund_id, created_at);

CREATE TABLE IF NOT EXISTS fund_collab_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fund_id uuid NOT NULL REFERENCES funds(id) ON DELETE CASCADE,
  layer text NOT NULL DEFAULT 'upload',
  title text NOT NULL,
  file_name text,
  file_url text,
  file_size bigint,
  kb_path text,
  status text NOT NULL DEFAULT 'pending',
  uploaded_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  uploaded_by_name text,
  approved_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approved_by_name text,
  agent_key text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fund_collab_resources_fund ON fund_collab_resources(fund_id, layer);

-- 基金团队默认成员：合伙人、投资经理、风控经理、运营经理
INSERT INTO fund_collab_members (fund_id, user_id, role)
SELECT f.id, u.id,
  CASE u.role
    WHEN 'partner' THEN '合伙人'
    WHEN 'investment_manager' THEN '投资经理'
    WHEN 'risk_manager' THEN '风控经理'
    WHEN 'operation_manager' THEN '运营经理'
    ELSE '投资经理'
  END
FROM funds f
JOIN oa_users u ON u.role IN ('partner', 'investment_manager', 'risk_manager', 'operation_manager') AND u.status = 'active'
ON CONFLICT (fund_id, user_id) DO NOTHING;

-- 基金 Agent：与项目协同同构的四类 Agent
INSERT INTO fund_collab_agents (fund_id, agent_key, name, role, color)
SELECT f.id, a.agent_key, a.name, a.role, a.color
FROM funds f
CROSS JOIN (VALUES
  ('kb', '知识库管理 Agent', '文档检索与归档', '#2f7cf6'),
  ('research', '投研分析 Agent', '行业与公司研究', '#7c5cff'),
  ('finance', '财务尽调 Agent', '财务与模型分析', '#16a085'),
  ('legal', '法务合规 Agent', '协议与合规', '#e08c2b')
) AS a(agent_key, name, role, color)
ON CONFLICT (fund_id, agent_key) DO NOTHING;

COMMIT;
