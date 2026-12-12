-- 工具箱 v34：外部工具配置化（接口、鉴权、模板、调试与调用状态）
ALTER TABLE ai_tools
  ADD COLUMN IF NOT EXISTS provider text,
  ADD COLUMN IF NOT EXISTS endpoint_url text,
  ADD COLUMN IF NOT EXISTS auth_type text DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS auth_key_name text,
  ADD COLUMN IF NOT EXISTS auth_prefix text,
  ADD COLUMN IF NOT EXISTS api_key_enc text,
  ADD COLUMN IF NOT EXISTS api_secret_enc text,
  ADD COLUMN IF NOT EXISTS api_key_hint text,
  ADD COLUMN IF NOT EXISTS request_headers jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS query_template jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS body_template jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS test_params jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS content_type text DEFAULT 'application/json',
  ADD COLUMN IF NOT EXISTS response_path text,
  ADD COLUMN IF NOT EXISTS timeout_ms integer DEFAULT 8000,
  ADD COLUMN IF NOT EXISTS rate_limit integer DEFAULT 60,
  ADD COLUMN IF NOT EXISTS docs_url text,
  ADD COLUMN IF NOT EXISTS builtin boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_tested_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_test_status text,
  ADD COLUMN IF NOT EXISTS last_test_message text,
  ADD COLUMN IF NOT EXISTS last_test_ms integer,
  ADD COLUMN IF NOT EXISTS call_count integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_called_at timestamptz;

-- 原始平台内置外部接口（工商/检索/地址）标记为内置，仅可查看；
-- 通过工具箱新建的外部工具 builtin=false，可编辑、测试与删除。
UPDATE ai_tools
SET builtin = true, provider = COALESCE(provider, '平台内置')
WHERE kind = 'external' AND endpoint_url IS NULL;

CREATE INDEX IF NOT EXISTS idx_ai_tools_kind_status ON ai_tools (kind, status);
