-- v80: 智能体配置改为引用目录 ID
-- 基模单选、技能/工具/CLI 多选；旧文本列保留作为历史快照，不再作为编辑来源。

ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS model_id uuid REFERENCES ai_models(id) ON DELETE SET NULL;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS skill_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS tool_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS cli_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_ai_agents_model_id ON ai_agents(model_id);
CREATE INDEX IF NOT EXISTS idx_ai_agents_harness_id ON ai_agents(harness_id);

-- 基模：按名称精确回填
UPDATE ai_agents a
SET model_id = m.id
FROM ai_models m
WHERE a.model_id IS NULL
  AND btrim(COALESCE(a.model, '')) = btrim(m.name);

-- 技能：按旧文本中的“/”分隔项精确回填
WITH parts AS (
  SELECT a.id AS agent_id, btrim(part) AS name
  FROM ai_agents a
  CROSS JOIN LATERAL regexp_split_to_table(COALESCE(a.skills, ''), '\s*/\s*') AS part
  WHERE btrim(COALESCE(a.skills, '')) NOT IN ('', '—')
), matched AS (
  SELECT p.agent_id, s.id
  FROM parts p
  JOIN ai_skills s ON btrim(s.name) = p.name
)
UPDATE ai_agents a
SET skill_ids = COALESCE((
  SELECT jsonb_agg(DISTINCT m.id)
  FROM matched m
  WHERE m.agent_id = a.id
), '[]'::jsonb)
WHERE a.skill_ids = '[]'::jsonb;

-- 兼容个人助理种子数据中的错别字“前端资讯摘要”
UPDATE ai_agents a
SET skill_ids = a.skill_ids || jsonb_build_array(s.id)
FROM ai_skills s
WHERE a.name = '个人助理'
  AND s.name = '前沿资讯摘要'
  AND NOT (a.skill_ids ? s.id::text);

-- 工具：按旧文本中的逗号分隔项精确回填
WITH parts AS (
  SELECT a.id AS agent_id, btrim(part) AS code
  FROM ai_agents a
  CROSS JOIN LATERAL regexp_split_to_table(COALESCE(a.tools, ''), '\s*,\s*') AS part
  WHERE btrim(COALESCE(a.tools, '')) NOT IN ('', '—')
), matched AS (
  SELECT p.agent_id, t.id
  FROM parts p
  JOIN ai_tools t ON btrim(t.code) = p.code
)
UPDATE ai_agents a
SET tool_ids = COALESCE((
  SELECT jsonb_agg(DISTINCT m.id)
  FROM matched m
  WHERE m.agent_id = a.id
), '[]'::jsonb)
WHERE a.tool_ids = '[]'::jsonb;

-- CLI：从旧工具编码中识别平台 CLI
WITH cli_map AS (
  SELECT 'cli.aivestor' AS code, id FROM ai_cli_connections WHERE name = '投行系统 CLI'
  UNION ALL SELECT 'cli.tencent_meeting', id FROM ai_cli_connections WHERE name = '腾讯会议 CLI'
  UNION ALL SELECT 'cli.tianyancha', id FROM ai_cli_connections WHERE name = '天眼查 CLI'
  UNION ALL SELECT 'cli.qcc', id FROM ai_cli_connections WHERE name = '企查查 CLI'
), parts AS (
  SELECT a.id AS agent_id, btrim(part) AS code
  FROM ai_agents a
  CROSS JOIN LATERAL regexp_split_to_table(COALESCE(a.tools, ''), '\s*,\s*') AS part
), matched AS (
  SELECT p.agent_id, c.id
  FROM parts p
  JOIN cli_map c ON c.code = p.code
)
UPDATE ai_agents a
SET cli_ids = COALESCE((
  SELECT jsonb_agg(DISTINCT m.id)
  FROM matched m
  WHERE m.agent_id = a.id
), '[]'::jsonb)
WHERE a.cli_ids = '[]'::jsonb;

-- 绑定 Harness 的智能体，基模跟随 Harness，清空独立基模引用
UPDATE ai_agents
SET model_id = NULL
WHERE harness_id IS NOT NULL;
