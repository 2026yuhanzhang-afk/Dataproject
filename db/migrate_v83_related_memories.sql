-- v83：个人助理 / 项目协同 / 基金协同 / 运营协同的“相关记忆”
-- 记忆按业务实体和资源池隔离；项目创建者（或管理员）拥有修改、删除权限。
CREATE TABLE IF NOT EXISTS related_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('assistant_topic', 'project', 'fund', 'ops')),
  owner_id uuid NOT NULL,
  pool text NOT NULL DEFAULT 'cloud' CHECK (pool IN ('cloud', 'kb', 'project', 'fund', 'upload', 'archive', 'artifact')),
  content text NOT NULL,
  created_by uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS related_memories_owner_idx
  ON related_memories(scope, owner_id, pool, created_at DESC);
CREATE INDEX IF NOT EXISTS related_memories_creator_idx
  ON related_memories(created_by);
