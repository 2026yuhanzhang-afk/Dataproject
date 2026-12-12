-- v20: weekly meeting sync, calendar reminders
ALTER TABLE weekly_meetings ADD COLUMN IF NOT EXISTS is_manual boolean NOT NULL DEFAULT false;
ALTER TABLE weekly_meetings ADD COLUMN IF NOT EXISTS reminder_minutes integer NOT NULL DEFAULT 15;
ALTER TABLE calendar_events ADD COLUMN IF NOT EXISTS reminder_minutes integer NOT NULL DEFAULT 15;

CREATE TABLE IF NOT EXISTS calendar_reminder_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  remind_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_key, remind_at)
);

CREATE INDEX IF NOT EXISTS calendar_reminder_logs_user_idx
  ON calendar_reminder_logs (user_id, remind_at);
