-- v19: team polls (team collaboration voting)
CREATE TABLE IF NOT EXISTS team_polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  mode text NOT NULL DEFAULT 'single',
  status text NOT NULL DEFAULT 'active',
  closes_at timestamptz,
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES team_polls(id) ON DELETE CASCADE,
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS team_poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES team_polls(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES team_poll_options(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, option_id, user_id)
);

CREATE INDEX IF NOT EXISTS team_polls_status_idx ON team_polls (status, created_at DESC);
CREATE INDEX IF NOT EXISTS team_poll_options_poll_idx ON team_poll_options (poll_id, sort_order);
CREATE INDEX IF NOT EXISTS team_poll_votes_poll_idx ON team_poll_votes (poll_id, user_id);
