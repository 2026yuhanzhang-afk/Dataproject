-- AI 管理：基模接口 / MCP / 技能 / 智能体 / 工具箱 / Token 统计
CREATE TABLE IF NOT EXISTS ai_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  vendor text,
  model_id text,
  base_url text,
  api_key_mask text,
  temperature numeric DEFAULT 0.3,
  max_tokens int DEFAULT 4096,
  status text DEFAULT 'active',
  note text,
  sort int DEFAULT 1,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_mcp_servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  transport text DEFAULT 'sse',
  endpoint text,
  tools_count int DEFAULT 0,
  status text DEFAULT 'active',
  note text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text,
  source text,
  version text,
  status text DEFAULT 'active',
  note text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  role text,
  model text,
  skills text,
  tools text,
  memory boolean DEFAULT true,
  status text DEFAULT 'active',
  note text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  kind text DEFAULT 'internal',
  module text,
  method text DEFAULT 'POST',
  path text,
  auth text DEFAULT '操作人 Bearer Token',
  status text DEFAULT 'active',
  description text,
  scenario text,
  params jsonb DEFAULT '[]'::jsonb,
  returns jsonb DEFAULT '[]'::jsonb,
  source text,
  agent_refs text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_token_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day date NOT NULL,
  agent text,
  model text,
  calls int DEFAULT 0,
  input_tokens int DEFAULT 0,
  output_tokens int DEFAULT 0
);
