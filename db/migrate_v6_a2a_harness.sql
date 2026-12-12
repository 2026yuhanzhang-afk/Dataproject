-- API 页面：A2A Agent 接入与主流 Harness 连接配置
CREATE TABLE IF NOT EXISTS ai_a2a_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  agent_id text,
  agent_url text,
  agent_card_url text,
  protocol_version text DEFAULT '0.3',
  transport text DEFAULT 'jsonrpc',
  auth_type text DEFAULT 'none',
  auth_header text DEFAULT 'Authorization',
  api_key_mask text,
  capabilities text,
  input_modes text DEFAULT 'text/plain',
  output_modes text DEFAULT 'text/plain',
  status text DEFAULT 'active',
  last_seen_at timestamptz,
  last_test_status text,
  last_test_message text,
  note text,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_harness_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  harness text DEFAULT 'Claude Code',
  transport text DEFAULT 'A2A',
  endpoint text,
  model text,
  auth_type text DEFAULT 'none',
  api_key_mask text,
  status text DEFAULT 'active',
  last_tested_at timestamptz,
  last_test_status text,
  last_test_message text,
  note text,
  created_at timestamptz DEFAULT now()
);
