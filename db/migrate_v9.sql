-- 公共知识库（数据库存储，不依赖任何本地文件夹）
CREATE TABLE IF NOT EXISTS kb_categories (
  id text PRIMARY KEY,
  name text NOT NULL,
  parent_id text,
  sort int DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kb_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path text UNIQUE NOT NULL,
  title text NOT NULL,
  category text NOT NULL,
  tags jsonb DEFAULT '[]'::jsonb,
  source text DEFAULT '内部',
  note text,
  content text DEFAULT '',
  content_text text DEFAULT '',
  doc_type text NOT NULL DEFAULT 'md',
  status text DEFAULT 'active',
  version int DEFAULT 1,
  superseded_by text,
  owner_id uuid,
  owner_name text,
  archived_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS kb_entries_category_idx ON kb_entries (category);
CREATE INDEX IF NOT EXISTS kb_entries_status_idx ON kb_entries (status);

CREATE TABLE IF NOT EXISTS kb_entry_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid REFERENCES kb_entries(id) ON DELETE CASCADE,
  name text NOT NULL,
  mime text,
  size bigint,
  storage_path text NOT NULL,
  uploaded_by uuid,
  uploaded_by_name text,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS kb_entry_files_entry_idx ON kb_entry_files (entry_id);
