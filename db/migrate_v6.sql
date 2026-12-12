-- 知识库：文献元数据与归档申请
CREATE TABLE IF NOT EXISTS kb_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path text UNIQUE NOT NULL,
  title text NOT NULL,
  category text,
  doc_type text,
  source text,
  tags jsonb DEFAULT '[]'::jsonb,
  archived_at timestamptz DEFAULT now(),
  archived_by uuid,
  archived_by_name text,
  status text DEFAULT 'active',
  superseded_by text,
  version int DEFAULT 1,
  checksum text,
  size bigint,
  note text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kb_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  file_name text,
  file_url text,
  category text,
  tags jsonb DEFAULT '[]'::jsonb,
  note text,
  submitter uuid,
  submitter_name text,
  agent_advice jsonb,
  status text DEFAULT 'pending',
  target_path text,
  decided_at timestamptz,
  decided_by text,
  created_at timestamptz DEFAULT now()
);
