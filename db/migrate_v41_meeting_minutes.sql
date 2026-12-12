-- 腾讯会议纪要归档：会议结束后由云端自动拉取，页面只读缓存。
CREATE TABLE IF NOT EXISTS meeting_minutes (
  event_id uuid PRIMARY KEY REFERENCES calendar_events(id) ON DELETE CASCADE,
  meeting_code text,
  meeting_id text,
  status text NOT NULL DEFAULT 'pending',
  record_count integer NOT NULL DEFAULT 0,
  minutes_text text,
  transcript_text text,
  access_url text,
  error text,
  raw jsonb,
  fetched_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_meeting_minutes_status ON meeting_minutes (status, fetched_at DESC);
