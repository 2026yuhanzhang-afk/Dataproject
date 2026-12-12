-- 数据备份配置 / 操作日志
CREATE TABLE IF NOT EXISTS system_backup_settings (
  id integer PRIMARY KEY DEFAULT 1,
  cycle_days integer NOT NULL DEFAULT 7,
  max_packages integer NOT NULL DEFAULT 3,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO system_backup_settings (id, cycle_days, max_packages)
VALUES (1, 7, 3)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS operation_logs (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_type text NOT NULL DEFAULT 'user',
  actor_id text,
  actor_name text,
  username text,
  action text NOT NULL,
  resource text,
  detail text,
  ip text,
  status_code integer,
  duration_ms integer
);
CREATE INDEX IF NOT EXISTS idx_operation_logs_created_at ON operation_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_logs_actor ON operation_logs (actor_name, created_at DESC);
