-- v10：个人助理（话题 / 消息 / 个性化长期记忆 / 技能 / 对话文档夹）

ALTER TABLE oa_users ADD COLUMN IF NOT EXISTS assistant_quota_bytes BIGINT NOT NULL DEFAULT 1073741824;

CREATE TABLE IF NOT EXISTS assistant_topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '新话题',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_topics_user_idx ON assistant_topics(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES assistant_topics(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_messages_topic_idx ON assistant_messages(topic_id, created_at);

CREATE TABLE IF NOT EXISTS assistant_memory (
  user_id uuid PRIMARY KEY REFERENCES oa_users(id) ON DELETE CASCADE,
  persona text NOT NULL DEFAULT '',
  rules text NOT NULL DEFAULT '',
  memory text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assistant_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  name text NOT NULL,
  icon text NOT NULL DEFAULT '✧',
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS assistant_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  topic_id uuid REFERENCES assistant_topics(id) ON DELETE SET NULL,
  name text NOT NULL,
  stored_name text NOT NULL,
  mime text,
  size bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_files_user_idx ON assistant_files(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS assistant_files_topic_idx ON assistant_files(topic_id, created_at DESC);
