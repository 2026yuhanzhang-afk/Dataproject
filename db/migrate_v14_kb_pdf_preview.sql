-- 公共知识库：PDF 页码预览图
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS preview_images jsonb NOT NULL DEFAULT '[]'::jsonb;
