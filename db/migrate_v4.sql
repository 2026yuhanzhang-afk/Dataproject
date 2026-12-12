-- v4：项目管线与公司库（仅新增表）
CREATE TABLE IF NOT EXISTS industry_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level int NOT NULL,
  parent_id uuid REFERENCES industry_tracks(id) ON DELETE CASCADE,
  name text NOT NULL,
  sort int DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  short_name text,
  track_l1 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  track_l2 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  track_l3 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  founded_at date,
  registered_capital numeric(18,2),
  location text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  track_l1 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  track_l2 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  track_l3 uuid REFERENCES industry_tracks(id) ON DELETE SET NULL,
  pipeline text NOT NULL DEFAULT 'pre',
  stage text DEFAULT '储备',
  first_invest_date date,
  invested_amount numeric(18,2),
  avg_cost numeric(18,4),
  latest_price numeric(18,4),
  moic numeric(10,4),
  irr numeric(10,4),
  entry_at date,
  entry_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  dropped_at date,
  drop_reason text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  role text NOT NULL,
  UNIQUE(project_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS project_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category text NOT NULL,
  file_name text NOT NULL,
  file_url text NOT NULL,
  file_size bigint,
  uploaded_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  vote_type text NOT NULL,
  title text,
  status text NOT NULL DEFAULT 'pending',
  result_remark text,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_pipeline ON projects(pipeline);
CREATE INDEX IF NOT EXISTS idx_project_members_pid ON project_members(project_id);

INSERT INTO industry_tracks (level, parent_id, name, sort) VALUES
  (1, NULL, '人工智能', 1),
  (1, NULL, '量子科技', 2),
  (1, NULL, '新材料', 3),
  (1, NULL, '生物医药', 4),
  (1, NULL, '半导体', 5)
ON CONFLICT DO NOTHING;
