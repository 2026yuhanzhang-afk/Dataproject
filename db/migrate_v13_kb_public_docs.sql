-- 公共知识库：支持非 Markdown 文档，并统一“公共知识库”命名
ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS doc_type text NOT NULL DEFAULT 'md';

UPDATE kb_entries
SET content = replace(content, '# 内置知识库', '# 公共知识库'),
    content_text = replace(content_text, '# 内置知识库', '# 公共知识库'),
    updated_at = now()
WHERE content LIKE '%内置知识库%' OR content_text LIKE '%内置知识库%';

UPDATE kb_entries
SET title = '公共知识库使用说明',
    path = 'main/06-模板与工具/公共知识库使用说明.md'
WHERE title = '知识库使用说明' AND category = '06';
