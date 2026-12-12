-- v79 DSH 本机 Harness 接入
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS command text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS runtime text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS workdir text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS profile text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS home text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS port integer;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS pid integer;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS last_output text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS skill_path text;
ALTER TABLE ai_harness_connections ADD COLUMN IF NOT EXISTS session_user_id uuid;

ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS harness_id uuid;

INSERT INTO ai_harness_connections
  (name, harness, transport, endpoint, model, auth_type, status, note,
   command, runtime, workdir, profile, home, port, skill_path)
SELECT
  'DeepSeek Harness', 'DeepSeek Harness', 'Local CLI', 'http://127.0.0.1:3080',
  'deepseek-account / deepseek-flash', 'none', 'active',
  '本机 DSH Web 与 headless 运行时；工作区固定为投行项目，加载 aivestor-oa 技能调用 OA CLI。',
  'D:\program\node24\node.exe',
  'D:\program\dsh-runtime\node_modules\@deepseek-ai\dsh\lib\bin.js',
  'D:\program\ly-aivestor\dev', 'aivestor', '%USERPROFILE%\.dsh', 3080,
  'D:\program\ly-aivestor\dev\.dsh\skills\aivestor-oa\SKILL.md'
WHERE NOT EXISTS (
  SELECT 1 FROM ai_harness_connections WHERE name = 'DeepSeek Harness'
);

UPDATE ai_agents
SET harness_id = (SELECT id FROM ai_harness_connections WHERE name = 'DeepSeek Harness' ORDER BY created_at LIMIT 1)
WHERE name = 'DeepSeek Harness Agent'
  AND EXISTS (SELECT 1 FROM ai_harness_connections WHERE name = 'DeepSeek Harness');
