-- v16：投资项目团队协同（项目活跃时间、Agent 成员、多人对话、资源池）
ALTER TABLE projects ADD COLUMN IF NOT EXISTS last_active_at timestamptz DEFAULT now();
UPDATE projects SET last_active_at = COALESCE(updated_at, created_at) WHERE last_active_at IS NULL;

CREATE TABLE IF NOT EXISTS project_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent_key text NOT NULL,
  name text NOT NULL,
  role text,
  color text,
  created_at timestamptz DEFAULT now(),
  UNIQUE(project_id, agent_key)
);

CREATE TABLE IF NOT EXISTS project_collab_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sender_type text NOT NULL DEFAULT 'user',
  sender_user_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  sender_name text NOT NULL,
  sender_role text,
  agent_key text,
  content text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_collab_messages_project_time_idx
  ON project_collab_messages (project_id, created_at);

CREATE TABLE IF NOT EXISTS project_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS project_resources_project_layer_idx
  ON project_resources (project_id, layer, created_at);
