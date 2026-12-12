-- v100 把基线运行时自建的表与遗漏字段收编进迁移体系
-- 背景：基线 schema-clean.sql 有 116 张表（含 oa_users 等），另有 6 张表由代码在运行时
--       CREATE TABLE IF NOT EXISTS 自建（sys_issues / sys_issue_messages / sys_memory /
--       sys_iterations / sys_proposals / collab_engine_settings），operation_logs.runtime
--       字段只在 migrate_operation_logs_runtime.sql 里。全部写成幂等语句，老库重复执行无副作用。
-- 执行后基线表数 = 122。

ALTER TABLE operation_logs ADD COLUMN IF NOT EXISTS runtime text;

CREATE TABLE IF NOT EXISTS sys_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  detail text DEFAULT '' NOT NULL,
  page text DEFAULT '' NOT NULL,
  severity text DEFAULT 'normal' NOT NULL,
  status text DEFAULT 'open' NOT NULL,
  reporter_id uuid,
  reporter_name text DEFAULT '' NOT NULL,
  context jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS sys_issue_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES sys_issues(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text DEFAULT '' NOT NULL,
  engine text DEFAULT '' NOT NULL,
  runtime_ms integer DEFAULT 0 NOT NULL,
  author_id uuid,
  author_name text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS sys_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text DEFAULT 'fact' NOT NULL,
  scope text DEFAULT 'global' NOT NULL,
  content text NOT NULL,
  evidence_issue uuid,
  evidence_ref text DEFAULT '' NOT NULL,
  confidence integer DEFAULT 60 NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  created_by text DEFAULT 'agent' NOT NULL,
  approved_by text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS sys_iterations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger text DEFAULT 'chat' NOT NULL,
  status text DEFAULT 'ok' NOT NULL,
  summary text DEFAULT '' NOT NULL,
  issue_id uuid,
  engine text DEFAULT '' NOT NULL,
  runtime_ms integer DEFAULT 0 NOT NULL,
  files_changed integer DEFAULT 0 NOT NULL,
  commit_sha text DEFAULT '' NOT NULL,
  test_result jsonb DEFAULT '{}'::jsonb NOT NULL,
  detail text DEFAULT '' NOT NULL,
  started_at timestamp with time zone DEFAULT now() NOT NULL,
  finished_at timestamp with time zone
);
CREATE TABLE IF NOT EXISTS sys_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid REFERENCES sys_issues(id) ON DELETE SET NULL,
  title text NOT NULL,
  rationale text DEFAULT '' NOT NULL,
  risk text DEFAULT 'medium' NOT NULL,
  branch text DEFAULT '' NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  base_commit text DEFAULT '' NOT NULL,
  files jsonb DEFAULT '[]'::jsonb NOT NULL,
  diff text DEFAULT '' NOT NULL,
  agent_note text DEFAULT '' NOT NULL,
  test_note text DEFAULT '' NOT NULL,
  created_by text DEFAULT '' NOT NULL,
  approved_by text DEFAULT '' NOT NULL,
  approved_at timestamp with time zone,
  applied_at timestamp with time zone,
  commit_sha text DEFAULT '' NOT NULL,
  error text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE IF NOT EXISTS collab_engine_settings (
  id smallint PRIMARY KEY DEFAULT 1,
  mode text NOT NULL DEFAULT 'auto',
  harness_id uuid,
  model_id uuid,
  updated_at timestamp with time zone DEFAULT now(),
  updated_by text
);
CREATE INDEX IF NOT EXISTS sys_issues_created_idx ON sys_issues(created_at DESC);
CREATE INDEX IF NOT EXISTS sys_issue_messages_issue_idx ON sys_issue_messages(issue_id, created_at);
CREATE INDEX IF NOT EXISTS sys_memory_status_idx ON sys_memory(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS sys_iterations_started_idx ON sys_iterations(started_at DESC);
CREATE INDEX IF NOT EXISTS sys_proposals_status_idx ON sys_proposals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS sys_proposals_issue_idx ON sys_proposals(issue_id);
