-- 知识库：Agent 自动归档子文件夹、删除理由与权限落地
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS folder text;
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS archive_reason text;
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS deletion_reason text;
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS deleted_by_name text;
