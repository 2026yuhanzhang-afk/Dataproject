-- 系统管理员 Agent（P1：问题台账 / 记忆 / 迭代日志）
-- 运行时会自动建表（lib/sysadmin.js 的 ensureSysadminTables），
-- 这份脚本是给线上留一份可审计的建表记录，手工执行也幂等。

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

CREATE INDEX IF NOT EXISTS sys_issues_created_idx ON sys_issues(created_at DESC);
CREATE INDEX IF NOT EXISTS sys_issue_messages_issue_idx ON sys_issue_messages(issue_id, created_at);
CREATE INDEX IF NOT EXISTS sys_memory_status_idx ON sys_memory(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS sys_iterations_started_idx ON sys_iterations(started_at DESC);
