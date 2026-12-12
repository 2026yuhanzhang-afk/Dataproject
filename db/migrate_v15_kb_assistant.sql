-- 知识库预览窗内与个人助理对话：话题绑定知识库文档
ALTER TABLE assistant_topics ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'assistant';
ALTER TABLE assistant_topics ADD COLUMN IF NOT EXISTS kb_path text;
ALTER TABLE assistant_topics ADD COLUMN IF NOT EXISTS kb_title text;
CREATE UNIQUE INDEX IF NOT EXISTS assistant_topics_kb_uniq
  ON assistant_topics (user_id, kb_path) WHERE kb_path IS NOT NULL;

ALTER TABLE assistant_messages ADD COLUMN IF NOT EXISTS context jsonb;
