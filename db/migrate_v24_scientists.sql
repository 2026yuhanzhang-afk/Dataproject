-- 科学家画像：关注赛道、周度画像、快照与运行记录
CREATE TABLE IF NOT EXISTS scientist_config (
  id integer PRIMARY KEY DEFAULT 1,
  enabled boolean NOT NULL DEFAULT true,
  schedule_weekday integer NOT NULL DEFAULT 1,
  schedule_time text NOT NULL DEFAULT '06:30',
  profiles_per_track integer NOT NULL DEFAULT 5,
  last_run_at timestamptz,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO scientist_config (id, enabled, schedule_weekday, schedule_time, profiles_per_track, note)
VALUES (1, true, 1, '06:30', 5, '每周一追踪关注赛道的高被引学者并更新画像评分')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS scientist_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL UNIQUE REFERENCES industry_tracks(id) ON DELETE CASCADE,
  query text NOT NULL,
  topic_id text,
  enabled boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scientist_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  track_id uuid NOT NULL REFERENCES industry_tracks(id) ON DELETE CASCADE,
  openalex_id text,
  name text NOT NULL,
  institution text,
  institution_type text NOT NULL DEFAULT 'unknown',
  country_code text,
  research_focus text,
  interests jsonb NOT NULL DEFAULT '[]'::jsonb,
  cited_by_count integer NOT NULL DEFAULT 0,
  works_count integer NOT NULL DEFAULT 0,
  h_index integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  rationale text,
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_url text,
  institution_locked boolean NOT NULL DEFAULT false,
  is_seed boolean NOT NULL DEFAULT false,
  week_start date,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS scientist_profiles_track_openalex_key
  ON scientist_profiles (track_id, openalex_id) WHERE openalex_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS scientist_profiles_track_name_key
  ON scientist_profiles (track_id, lower(name));
CREATE INDEX IF NOT EXISTS scientist_profiles_track_score_idx
  ON scientist_profiles (track_id, score DESC);

CREATE TABLE IF NOT EXISTS scientist_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES scientist_profiles(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  cited_by_count integer NOT NULL DEFAULT 0,
  works_count integer NOT NULL DEFAULT 0,
  h_index integer NOT NULL DEFAULT 0,
  score integer NOT NULL DEFAULT 0,
  interests jsonb NOT NULL DEFAULT '[]'::jsonb,
  institution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, week_start)
);

CREATE TABLE IF NOT EXISTS scientist_scan_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL DEFAULT 'manual',
  week_start date NOT NULL,
  status text NOT NULL DEFAULT 'running',
  track_count integer NOT NULL DEFAULT 0,
  profile_count integer NOT NULL DEFAULT 0,
  new_count integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

INSERT INTO scientist_tracks (track_id, query, topic_id, enabled, sort)
SELECT t.id, v.query, v.topic_id, true, v.sort
FROM (VALUES
  ('人工智能', 'artificial intelligence applications', 'T13904', 1),
  ('量子科技', 'quantum computing', 'T10682', 2),
  ('新材料', 'materials science', 'T10192', 3),
  ('光电半导体', 'semiconductor devices', 'T10099', 4),
  ('新能源', 'renewable energy systems', 'T12271', 5),
  ('脑机接口', 'brain computer interface', 'T10429', 6),
  ('生物医药', 'biomedical research', 'T11636', 7),
  ('航空航天', 'aerospace engineering', 'T13855', 8)
) AS v(name, query, topic_id, sort)
JOIN industry_tracks t ON t.level = 1 AND t.name = v.name
ON CONFLICT (track_id) DO UPDATE
SET query = EXCLUDED.query, topic_id = EXCLUDED.topic_id;

INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, note)
SELECT
  '科学家画像Agent',
  '高被引学者追踪 · 技术转化评估',
  'DeepSeek V4 Pro（推理）',
  '赛道匹配, OpenAlex 学者检索, 研究兴趣归纳, 机构识别, 转化潜力评分, 周度对比',
  'scientist.scan, scientist.profile, scientist.score',
  true,
  'active',
  '专属科学家画像 Agent：每周一 06:30 按关注赛道更新高被引学者，锁定研究兴趣与机构，输出 0-100% 技术转化/创业潜力评分与变化简报'
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '科学家画像Agent');
