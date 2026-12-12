-- 运营协同：每个“项目”是一个多人 + Agent 的对话空间
CREATE TABLE IF NOT EXISTS ops_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES oa_users(id),
  created_by_name text,
  archived_at timestamptz,
  archived_by uuid REFERENCES oa_users(id),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops_members (
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  role text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS ops_agents (
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  agent_key text NOT NULL,
  name text NOT NULL,
  role text,
  color text,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, agent_key)
);

CREATE TABLE IF NOT EXISTS ops_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  sender_type text NOT NULL,
  sender_user_id uuid REFERENCES oa_users(id),
  sender_name text,
  sender_role text,
  agent_key text,
  content text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  layer text NOT NULL DEFAULT 'project',
  title text NOT NULL,
  file_name text,
  file_url text,
  file_size bigint DEFAULT 0,
  kb_path text,
  status text NOT NULL DEFAULT 'approved',
  uploaded_by uuid REFERENCES oa_users(id),
  uploaded_by_name text,
  approved_by uuid REFERENCES oa_users(id),
  approved_by_name text,
  agent_key text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_members_user_idx ON ops_members (user_id);
CREATE INDEX IF NOT EXISTS ops_messages_project_idx ON ops_messages (project_id, created_at);
CREATE INDEX IF NOT EXISTS ops_resources_project_idx ON ops_resources (project_id, created_at);
CREATE INDEX IF NOT EXISTS ops_projects_status_idx ON ops_projects (status, last_active_at DESC);
