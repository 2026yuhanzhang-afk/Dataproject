-- 企业 OA 自有版数据库结构（PostgreSQL 16）
-- 说明：所有业务表统一使用 uuid 主键；oa_users 为唯一身份来源。

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- 身份与账号
CREATE TABLE IF NOT EXISTS oa_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL,                -- super_admin / hr_admin / partner / investment_manager / operation_manager / risk_manager / analyst / intern
  department text,
  phone text,
  email text,
  status text NOT NULL DEFAULT 'active',
  last_login_at timestamptz,
  last_login_ip text,
  last_login_city text,
  hire_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS oa_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  ip text,
  user_agent text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_oa_sessions_token ON oa_sessions(token);
CREATE INDEX IF NOT EXISTS idx_oa_sessions_user ON oa_sessions(user_id);

-- ---------------------------------------------------------------- 打卡
CREATE TABLE IF NOT EXISTS attendance_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  punch_type text NOT NULL,          -- check_in / check_out
  center_lng numeric(10,6) NOT NULL,
  center_lat numeric(10,6) NOT NULL,
  radius_meters integer NOT NULL DEFAULT 500,
  work_deadline_time time,           -- 上班截止时间，默认 09:00
  work_start_before_hours integer DEFAULT 3,
  off_work_start_time time,          -- 下班开始时间，默认 17:30
  off_work_end_time time DEFAULT '23:59', -- 最晚下班打卡时间
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance_exempt_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS user_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_group_members (
  group_id uuid NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_group_members_user ON user_group_members(user_id);

CREATE TABLE IF NOT EXISTS attendance_exempt_groups (
  group_id uuid PRIMARY KEY REFERENCES user_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION remove_user_from_groups_on_disable()
RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'active' AND OLD.status = 'active' THEN
    DELETE FROM user_group_members WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_remove_user_from_groups_on_disable ON oa_users;
CREATE TRIGGER trg_remove_user_from_groups_on_disable
AFTER UPDATE OF status ON oa_users
FOR EACH ROW
EXECUTE FUNCTION remove_user_from_groups_on_disable();

CREATE TABLE IF NOT EXISTS attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  rule_id uuid REFERENCES attendance_rules(id) ON DELETE SET NULL,
  punch_type text NOT NULL,
  punch_time timestamptz NOT NULL DEFAULT now(),
  punch_date date NOT NULL,
  status text NOT NULL DEFAULT 'normal',  -- normal / late / early_leave / missing
  late_minutes integer NOT NULL DEFAULT 0,
  early_leave_minutes integer NOT NULL DEFAULT 0,
  location_lng numeric(10,6),
  location_lat numeric(10,6),
  distance_meters integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, punch_date, punch_type)
);
CREATE INDEX IF NOT EXISTS idx_attendance_records_user_date ON attendance_records(user_id, punch_date);

CREATE TABLE IF NOT EXISTS attendance_monthly_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  month text NOT NULL,               -- YYYY-MM
  required_days integer NOT NULL DEFAULT 0,
  actual_days integer NOT NULL DEFAULT 0,
  normal_count integer NOT NULL DEFAULT 0,
  late_count integer NOT NULL DEFAULT 0,
  late_minutes integer NOT NULL DEFAULT 0,
  early_leave_count integer NOT NULL DEFAULT 0,
  early_leave_minutes integer NOT NULL DEFAULT 0,
  missing_count integer NOT NULL DEFAULT 0,
  leave_days numeric(6,1) NOT NULL DEFAULT 0,
  business_trip_days numeric(6,1) NOT NULL DEFAULT 0,
  outside_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month)
);

-- ---------------------------------------------------------------- 请假
CREATE TABLE IF NOT EXISTS leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  unit text NOT NULL DEFAULT 'day',      -- day / half_day
  default_days numeric(6,1) NOT NULL DEFAULT 0,
  requires_attachment boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  leave_type_id uuid NOT NULL REFERENCES leave_types(id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  days numeric(6,1) NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'pending',  -- pending / approved / rejected
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approval_remark text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 外出 / 出差
CREATE TABLE IF NOT EXISTS outside_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approval_remark text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS business_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  destination text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approval_remark text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 报销
CREATE TABLE IF NOT EXISTS company_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expense_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  company_entity_id uuid REFERENCES company_entities(id),
  category text NOT NULL,             -- travel / entertainment / purchase
  business_trip_id uuid REFERENCES business_trips(id) ON DELETE SET NULL,
  total_amount numeric(12,2) NOT NULL DEFAULT 0,
  remark text,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS expense_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL REFERENCES expense_claims(id) ON DELETE CASCADE,
  item_type text NOT NULL,            -- transport / taxi / meal / entertainment / hotel / other
  amount numeric(12,2) NOT NULL,
  item_date date,
  description text,
  attachment_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type text NOT NULL,           -- expense_item / leave_request / seal_request
  owner_id uuid,
  file_name text NOT NULL,
  file_url text NOT NULL,
  file_size integer,
  uploaded_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 用印
CREATE TABLE IF NOT EXISTS seal_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text,                      -- company / legal / finance / contract
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS seal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  seal_type_id uuid REFERENCES seal_types(id),
  copies integer NOT NULL DEFAULT 1,
  material_text text NOT NULL,
  remark text,
  pipeline_id uuid,
  status text NOT NULL DEFAULT 'pending',
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 审批流
CREATE TABLE IF NOT EXISTS approval_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_type text NOT NULL,        -- leave / outside / business_trip / seal / expense
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approval_flow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id uuid NOT NULL REFERENCES approval_flows(id) ON DELETE CASCADE,
  step_order integer NOT NULL,
  approver_role text,
  approver_user_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approval_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_type text NOT NULL,
  business_id uuid NOT NULL,
  step_order integer NOT NULL DEFAULT 1,
  approver_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  decision text,                      -- approve / reject
  remark text,
  arrived_at timestamptz,             -- 节点到达审批人的时间
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 投资管线与周会
CREATE TABLE IF NOT EXISTS investment_pipelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text,
  stage text,                         -- deal / post_invest / fundraising / general
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS funds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  short_name text,
  fund_type text NOT NULL DEFAULT '创业投资基金',
  legal_form text NOT NULL DEFAULT '有限合伙',
  currency text NOT NULL DEFAULT 'CNY',
  manager_name text,
  manager_reg_no text,
  gp_name text,
  establishment_date date,
  filing_date date,
  filing_code text,
  lifecycle_stage text NOT NULL DEFAULT '募集期',
  registered_address text,
  office_address text,
  committed_size numeric(18, 2),
  paid_in_size numeric(18, 2),
  investment_period_years numeric(4, 1),
  exit_period_years numeric(4, 1),
  management_fee text,
  carried_interest text,
  investment_stage text,
  focus_tracks text,
  investment_region text,
  strategy text,
  portfolio_count integer NOT NULL DEFAULT 0,
  invested_amount numeric(18, 2) NOT NULL DEFAULT 0,
  dpi numeric(8, 4),
  tvpi numeric(8, 4),
  irr numeric(8, 4),
  custodian_name text,
  fundraising_supervisor text,
  fund_lead text,
  contact_person text,
  contact_phone text,
  investors jsonb NOT NULL DEFAULT '[]'::jsonb,
  committee jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS weekly_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start date NOT NULL,
  start_time timestamptz NOT NULL,
  end_time timestamptz NOT NULL,
  location text,
  note text,
  status text NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (week_start)
);

CREATE TABLE IF NOT EXISTS weekly_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  meeting_id uuid REFERENCES weekly_meetings(id) ON DELETE SET NULL,
  week_start date NOT NULL,
  category text NOT NULL DEFAULT 'general',  -- pre_invest / post_invest / fundraising / general
  pipeline_id uuid REFERENCES investment_pipelines(id) ON DELETE SET NULL,
  project_id uuid REFERENCES projects(id) ON DELETE SET NULL,
  fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
  title text NOT NULL,
  content text NOT NULL,
  last_week_work text,
  next_week_plan text,
  discussed_at timestamptz,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  auto_kind text,                     -- intake / initiation / decision / post / terminated
  sort_order integer NOT NULL DEFAULT 0,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS weekly_reports_auto_kind_idx
  ON weekly_reports (project_id, auto_kind) WHERE auto_kind IS NOT NULL;

-- ---------------------------------------------------------------- 提醒
CREATE TABLE IF NOT EXISTS reminder_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  kind text NOT NULL,                 -- check_in_remind / check_out_remind
  scheduled_for timestamptz NOT NULL,
  channel text NOT NULL DEFAULT 'in_app',  -- in_app / wecom / wechat
  sent_at timestamptz,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 节假日与调班
CREATE TABLE IF NOT EXISTS calendar_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  the_date date NOT NULL UNIQUE,
  day_type text NOT NULL,             -- holiday / workday / makeup_workday
  name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- 科学家画像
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

/* 运营协同 */
CREATE TABLE IF NOT EXISTS ops_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid REFERENCES oa_users(id),
  created_by_name text,
  archived_at timestamptz,
  archived_by uuid REFERENCES oa_users(id),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops_members (
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  role text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS ops_agents (
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  agent_key text NOT NULL,
  name text NOT NULL,
  role text,
  color text,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, agent_key)
);

CREATE TABLE IF NOT EXISTS ops_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  sender_type text NOT NULL,
  sender_user_id uuid REFERENCES oa_users(id),
  sender_name text,
  sender_role text,
  agent_key text,
  content text NOT NULL,
  mentions jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES ops_projects(id) ON DELETE CASCADE,
  layer text NOT NULL DEFAULT 'project',
  title text NOT NULL,
  file_name text,
  file_url text,
  file_size bigint DEFAULT 0,
  kb_path text,
  status text NOT NULL DEFAULT 'approved',
  uploaded_by uuid REFERENCES oa_users(id),
  uploaded_by_name text,
  approved_by uuid REFERENCES oa_users(id),
  approved_by_name text,
  agent_key text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_members_user_idx ON ops_members (user_id);
CREATE INDEX IF NOT EXISTS ops_messages_project_idx ON ops_messages (project_id, created_at);
CREATE INDEX IF NOT EXISTS ops_resources_project_idx ON ops_resources (project_id, created_at);
CREATE INDEX IF NOT EXISTS ops_projects_status_idx ON ops_projects (status, last_active_at DESC);


-- ---------------------------------------------------------------- 项目投票
CREATE TABLE IF NOT EXISTS project_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  fund_id uuid REFERENCES funds(id) ON DELETE SET NULL,
  vote_type text NOT NULL,
  title text,
  status text NOT NULL DEFAULT 'pending',
  result_remark text,
  investment_amount numeric(18,2),
  shares_acquired numeric(18,4),
  pre_money_valuation numeric(18,2),
  exit_price numeric(18,4),
  shares_sold numeric(18,4),
  exit_valuation numeric(18,2),
  created_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_vote_members (
  vote_id uuid NOT NULL REFERENCES project_votes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  role text,
  sort_order integer NOT NULL DEFAULT 0,
  decision text CHECK (decision IN ('agree', 'oppose', 'abstain')),
  voted_at timestamptz,
  PRIMARY KEY (vote_id, user_id)
);
CREATE INDEX IF NOT EXISTS project_vote_members_user_idx
  ON project_vote_members (user_id, decision);

-- ---------------------------------------------------------------- 投资投票业务记录表
-- 供审批流「关联到记录」使用；票型保存投票人头像快照
CREATE TABLE IF NOT EXISTS investment_initiation_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  round text,
  valuation numeric(20, 2),
  investment_amount numeric(20, 2),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过' ELSE '未通过' END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS investment_decision_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  round text,
  valuation numeric(20, 2),
  investment_amount numeric(20, 2),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过' ELSE '未通过' END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS investment_exit_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_name text NOT NULL,
  valuation numeric(20, 2),
  shares_to_sell numeric(20, 4),
  vote_date date NOT NULL DEFAULT CURRENT_DATE,
  agree_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(agree_voters) = 'array'),
  oppose_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(oppose_voters) = 'array'),
  abstain_voters jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(abstain_voters) = 'array'),
  vote_result text GENERATED ALWAYS AS (
    CASE WHEN jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters) THEN '通过' ELSE '未通过' END
  ) STORED,
  linked_approval_flow_ids text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_investment_initiation_votes_date
  ON investment_initiation_votes(vote_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_investment_decision_votes_date
  ON investment_decision_votes(vote_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_investment_exit_votes_date
  ON investment_exit_votes(vote_date DESC, created_at DESC);

-- ---------------------------------------------------------------- 消息中心
-- 一对一聊天消息；每条消息只有一个接收人，多选分享时按接收人拆成多条。
-- kind=system 时 sender_id 为空，用于「系统通知」会话。
CREATE TABLE IF NOT EXISTS oa_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  recipient_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'system')),
  body text NOT NULL,
  link_type text,
  link_id text,
  link_title text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_oa_chat_messages_recipient
  ON oa_chat_messages (recipient_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_oa_chat_messages_sender
  ON oa_chat_messages (sender_id, created_at DESC);
