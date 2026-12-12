-- 日程表与线上会议
CREATE TABLE IF NOT EXISTS calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  title text NOT NULL,
  event_type text NOT NULL DEFAULT 'schedule',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  location text,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  meeting_provider text,
  meeting_url text,
  request_type text,
  request_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_calendar_events_user_start
  ON calendar_events (user_id, start_at);
CREATE INDEX IF NOT EXISTS idx_calendar_events_project
  ON calendar_events (project_id, start_at);
