-- 投行 AI 办公平台 · 清洁数据库结构（当前 public schema，无业务数据）
-- 由 PostgreSQL 16.6 pg_dump --schema-only 生成

CREATE EXTENSION IF NOT EXISTS pgcrypto;
--
-- PostgreSQL database dump
--

-- Dumped from database version 16.6
-- Dumped by pg_dump version 16.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: remove_user_from_groups_on_disable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_user_from_groups_on_disable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'active' AND OLD.status = 'active' THEN
    DELETE FROM user_group_members WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: ai_a2a_agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_a2a_agents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    agent_id text,
    agent_url text,
    agent_card_url text,
    protocol_version text DEFAULT '0.3'::text,
    transport text DEFAULT 'jsonrpc'::text,
    auth_type text DEFAULT 'none'::text,
    auth_header text DEFAULT 'Authorization'::text,
    api_key_mask text,
    capabilities text,
    input_modes text DEFAULT 'text/plain'::text,
    output_modes text DEFAULT 'text/plain'::text,
    status text DEFAULT 'active'::text,
    last_seen_at timestamp with time zone,
    last_test_status text,
    last_test_message text,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_agents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    role text,
    model text,
    skills text,
    tools text,
    memory boolean DEFAULT true,
    status text DEFAULT 'active'::text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    is_system boolean DEFAULT false NOT NULL,
    avatar text DEFAULT ''::text NOT NULL,
    harness_id uuid,
    model_id uuid,
    skill_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    tool_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    cli_ids jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: ai_cli_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_cli_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scope text DEFAULT 'external'::text NOT NULL,
    name text NOT NULL,
    runtime text DEFAULT ''::text,
    command text DEFAULT ''::text,
    workdir text DEFAULT ''::text,
    endpoint text DEFAULT ''::text,
    config jsonb DEFAULT '{}'::jsonb,
    capabilities text DEFAULT ''::text,
    status text DEFAULT 'active'::text,
    last_tested_at timestamp with time zone,
    last_test_status text,
    last_test_message text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_harness_connections; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_harness_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    harness text DEFAULT 'Claude Code'::text,
    transport text DEFAULT 'A2A'::text,
    endpoint text,
    model text,
    auth_type text DEFAULT 'none'::text,
    api_key_mask text,
    status text DEFAULT 'active'::text,
    last_tested_at timestamp with time zone,
    last_test_status text,
    last_test_message text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    command text,
    runtime text,
    workdir text,
    profile text,
    home text,
    port integer,
    pid integer,
    started_at timestamp with time zone,
    last_error text,
    last_output text,
    skill_path text,
    session_user_id uuid,
    api_key_enc text
);


--
-- Name: ai_mcp_servers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_mcp_servers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    transport text DEFAULT 'sse'::text,
    endpoint text,
    tools_count integer DEFAULT 0,
    status text DEFAULT 'active'::text,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: ai_models; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_models (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    vendor text,
    model_id text,
    base_url text,
    api_key_mask text,
    temperature numeric DEFAULT 0.3,
    max_tokens integer DEFAULT 4096,
    status text DEFAULT 'active'::text,
    note text,
    sort integer DEFAULT 1,
    created_at timestamp with time zone DEFAULT now(),
    api_key_enc text
);


--
-- Name: ai_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_skills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    category text,
    source text,
    version text,
    status text DEFAULT 'active'::text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    entry_file text DEFAULT 'SKILL.md'::text NOT NULL,
    content_md text,
    skill_files jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: COLUMN ai_skills.entry_file; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ai_skills.entry_file IS '入口文件，默认 SKILL.md';


--
-- Name: COLUMN ai_skills.content_md; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ai_skills.content_md IS 'SKILL.md 完整 Markdown（可含 YAML frontmatter）';


--
-- Name: COLUMN ai_skills.skill_files; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ai_skills.skill_files IS '附件文件：[{path,kind,language,content}]';


--
-- Name: ai_token_usage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_token_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    day date NOT NULL,
    agent text,
    model text,
    calls integer DEFAULT 0,
    input_tokens integer DEFAULT 0,
    output_tokens integer DEFAULT 0
);


--
-- Name: ai_tools; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ai_tools (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    kind text DEFAULT 'internal'::text,
    module text,
    method text DEFAULT 'POST'::text,
    path text,
    auth text DEFAULT '操作人 Bearer Token'::text,
    status text DEFAULT 'active'::text,
    description text,
    scenario text,
    params jsonb DEFAULT '[]'::jsonb,
    returns jsonb DEFAULT '[]'::jsonb,
    source text,
    agent_refs text,
    updated_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now(),
    provider text,
    endpoint_url text,
    auth_type text DEFAULT 'none'::text,
    auth_key_name text,
    auth_prefix text,
    api_key_enc text,
    api_secret_enc text,
    api_key_hint text,
    request_headers jsonb DEFAULT '{}'::jsonb,
    query_template jsonb DEFAULT '{}'::jsonb,
    body_template jsonb DEFAULT '{}'::jsonb,
    test_params jsonb DEFAULT '{}'::jsonb,
    content_type text DEFAULT 'application/json'::text,
    response_path text,
    timeout_ms integer DEFAULT 8000,
    rate_limit integer DEFAULT 60,
    docs_url text,
    builtin boolean DEFAULT false,
    last_tested_at timestamp with time zone,
    last_test_status text,
    last_test_message text,
    last_test_ms integer,
    call_count integer DEFAULT 0,
    last_called_at timestamp with time zone
);


--
-- Name: appearance_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appearance_settings (
    id smallint DEFAULT 1 NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);


--
-- Name: approval_flows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_flows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_type text,
    name text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    description text,
    condition_desc text,
    user_group_id uuid,
    allow_agent_start boolean DEFAULT false NOT NULL,
    start_requires_attachment boolean DEFAULT false NOT NULL,
    start_attachment_label text,
    leave_type_codes text[],
    business_subtype text,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    link_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    step_config jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT approval_flows_form_fields_array CHECK ((jsonb_typeof(form_fields) = 'array'::text)),
    CONSTRAINT approval_flows_link_config_object CHECK ((jsonb_typeof(link_config) = 'object'::text)),
    CONSTRAINT approval_flows_step_config_array CHECK ((jsonb_typeof(step_config) = 'array'::text))
);


--
-- Name: COLUMN approval_flows.form_fields; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.approval_flows.form_fields IS '表单信息唯一事实源（JSONB 数组）';


--
-- Name: COLUMN approval_flows.link_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.approval_flows.link_config IS '关联信息唯一事实源（JSONB 对象）';


--
-- Name: COLUMN approval_flows.step_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.approval_flows.step_config IS '审批节点唯一事实源（JSONB 数组）';


--
-- Name: approval_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_type text NOT NULL,
    business_id uuid NOT NULL,
    step_order integer DEFAULT 1 NOT NULL,
    approver_id uuid,
    decision text,
    remark text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    approver_role text,
    requires_attachment boolean DEFAULT false NOT NULL,
    requires_remark boolean DEFAULT false NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    decided_at timestamp with time zone,
    approver_name text,
    approver_user_id uuid,
    step_name text,
    arrived_at timestamp with time zone,
    flow_id uuid,
    flow_name text,
    attachment_submitted integer DEFAULT 0 NOT NULL
);


--
-- Name: assistant_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    topic_id uuid NOT NULL,
    name text NOT NULL,
    stored_name text NOT NULL,
    mime text,
    size bigint DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: assistant_memory; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_memory (
    user_id uuid NOT NULL,
    persona text DEFAULT ''::text NOT NULL,
    rules text DEFAULT ''::text NOT NULL,
    memory text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: assistant_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    topic_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    content text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    context jsonb,
    CONSTRAINT assistant_messages_role_check CHECK ((role = ANY (ARRAY['user'::text, 'assistant'::text])))
);


--
-- Name: assistant_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_skills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    icon text DEFAULT '✧'::text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: assistant_topics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assistant_topics (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text DEFAULT '新话题'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source text DEFAULT 'assistant'::text NOT NULL,
    kb_path text,
    kb_title text
);


--
-- Name: attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_type text NOT NULL,
    owner_id uuid,
    file_name text NOT NULL,
    file_url text NOT NULL,
    file_size integer,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance_exempt_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_exempt_groups (
    group_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance_exempt_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_exempt_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance_monthly_summaries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_monthly_summaries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    month text NOT NULL,
    required_days integer DEFAULT 0 NOT NULL,
    actual_days integer DEFAULT 0 NOT NULL,
    normal_count integer DEFAULT 0 NOT NULL,
    late_count integer DEFAULT 0 NOT NULL,
    late_minutes integer DEFAULT 0 NOT NULL,
    early_leave_count integer DEFAULT 0 NOT NULL,
    early_leave_minutes integer DEFAULT 0 NOT NULL,
    missing_count integer DEFAULT 0 NOT NULL,
    leave_days numeric(6,1) DEFAULT 0 NOT NULL,
    business_trip_days numeric(6,1) DEFAULT 0 NOT NULL,
    outside_count integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    rule_id uuid,
    punch_type text NOT NULL,
    punch_time timestamp with time zone DEFAULT now() NOT NULL,
    punch_date date NOT NULL,
    status text DEFAULT 'normal'::text NOT NULL,
    late_minutes integer DEFAULT 0 NOT NULL,
    early_leave_minutes integer DEFAULT 0 NOT NULL,
    location_lng numeric(10,6),
    location_lat numeric(10,6),
    distance_meters integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL
);


--
-- Name: attendance_rule_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_rule_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rule_id uuid NOT NULL,
    user_id uuid NOT NULL,
    punch_type text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_rule_members_punch_type_check CHECK ((punch_type = ANY (ARRAY['check_in'::text, 'check_out'::text])))
);


--
-- Name: attendance_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    punch_type text NOT NULL,
    center_lng numeric(10,6) NOT NULL,
    center_lat numeric(10,6) NOT NULL,
    radius_meters integer DEFAULT 500 NOT NULL,
    work_deadline_time time without time zone,
    work_start_before_hours integer DEFAULT 3,
    off_work_start_time time without time zone,
    off_work_end_time time without time zone DEFAULT '23:59:00'::time without time zone,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    applicable_roles jsonb DEFAULT '[]'::jsonb NOT NULL,
    applicable_regions jsonb DEFAULT '[]'::jsonb NOT NULL,
    center_name text,
    center_address text,
    punch_start_time time without time zone,
    punch_end_time time without time zone,
    late_start_time time without time zone,
    late_end_time time without time zone,
    early_start_time time without time zone,
    early_end_time time without time zone
);


--
-- Name: business_trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.business_trips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    start_date date,
    end_date date,
    destination text,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approval_remark text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    destinations jsonb DEFAULT '[]'::jsonb,
    period_start text DEFAULT 'am'::text,
    period_end text DEFAULT 'pm'::text,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    project_id uuid,
    fund_id uuid
);


--
-- Name: calendar_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    event_type text DEFAULT 'schedule'::text NOT NULL,
    start_at timestamp with time zone NOT NULL,
    end_at timestamp with time zone NOT NULL,
    all_day boolean DEFAULT false NOT NULL,
    location text,
    project_id uuid,
    meeting_provider text,
    meeting_url text,
    request_type text,
    request_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    reminder_minutes integer DEFAULT 15 NOT NULL,
    meeting_code text,
    meeting_id text,
    meeting_password text
);


--
-- Name: calendar_overrides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_overrides (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    the_date date NOT NULL,
    day_type text NOT NULL,
    name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: calendar_reminder_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calendar_reminder_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    event_key text NOT NULL,
    remind_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: companies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.companies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name text NOT NULL,
    short_name text,
    track_l1 uuid,
    track_l2 uuid,
    track_l3 uuid,
    founded_at date,
    registered_capital numeric(18,2),
    location text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    logo_url text,
    main_business text,
    credit_code text,
    legal_representative text,
    company_type text,
    registration_status text,
    registered_address text,
    business_scope text,
    paid_in_capital numeric(18,2),
    registration_authority text,
    approved_at date,
    qcc_synced_at timestamp with time zone
);


--
-- Name: company_entities; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.company_entities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    code text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tax_no text,
    invoice_address text,
    invoice_phone text,
    bank_name text,
    bank_account text,
    invoice_email text,
    invoice_type text DEFAULT '增值税专用发票'::text,
    invoice_note text
);


--
-- Name: expense_claims; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_claims (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    company_entity_id uuid,
    category text NOT NULL,
    business_trip_id uuid,
    total_amount numeric(12,2) DEFAULT 0 NOT NULL,
    remark text,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    business_trip_ids jsonb DEFAULT '[]'::jsonb,
    claim_type text,
    approval_remark text,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    project_id uuid,
    fund_id uuid
);


--
-- Name: expense_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    claim_id uuid NOT NULL,
    item_type text NOT NULL,
    amount numeric(12,2) NOT NULL,
    item_date date,
    description text,
    attachment_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: frontier_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frontier_config (
    id integer DEFAULT 1 NOT NULL,
    schedule_time text DEFAULT '05:00'::text NOT NULL,
    agent_enabled boolean DEFAULT true NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: frontier_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frontier_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    url text NOT NULL,
    summary text,
    source_name text,
    source_id uuid,
    category text DEFAULT 'breakthrough'::text NOT NULL,
    field text,
    keywords jsonb DEFAULT '[]'::jsonb NOT NULL,
    rank_score integer DEFAULT 0 NOT NULL,
    published_at timestamp with time zone,
    fetched_at timestamp with time zone DEFAULT now() NOT NULL,
    scan_run_id uuid,
    dedupe_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    title_key text
);


--
-- Name: frontier_keywords; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frontier_keywords (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    field text NOT NULL,
    keyword text NOT NULL,
    weight integer DEFAULT 5 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: frontier_scan_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frontier_scan_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    trigger_type text DEFAULT 'manual'::text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    source_count integer DEFAULT 0 NOT NULL,
    fetched_count integer DEFAULT 0 NOT NULL,
    new_count integer DEFAULT 0 NOT NULL,
    skipped_count integer DEFAULT 0 NOT NULL,
    error text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);


--
-- Name: frontier_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.frontier_sources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    type text DEFAULT 'website'::text NOT NULL,
    url text,
    account_name text,
    priority integer DEFAULT 50 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    note text,
    last_status text,
    last_error text,
    last_scan_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fund_collab_agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_collab_agents (
    fund_id uuid NOT NULL,
    agent_key text NOT NULL,
    name text NOT NULL,
    role text,
    color text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    avatar text DEFAULT ''::text NOT NULL
);


--
-- Name: fund_collab_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_collab_members (
    fund_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text DEFAULT '投资经理'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fund_collab_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_collab_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fund_id uuid NOT NULL,
    sender_type text DEFAULT 'user'::text NOT NULL,
    sender_user_id uuid,
    sender_name text,
    sender_role text,
    agent_key text,
    content text NOT NULL,
    mentions jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fund_collab_resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_collab_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fund_id uuid NOT NULL,
    layer text DEFAULT 'upload'::text NOT NULL,
    title text NOT NULL,
    file_name text,
    file_url text,
    file_size bigint,
    kb_path text,
    status text DEFAULT 'pending'::text NOT NULL,
    uploaded_by uuid,
    uploaded_by_name text,
    approved_by uuid,
    approved_by_name text,
    agent_key text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: fund_investor_positions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_investor_positions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fund_id uuid NOT NULL,
    investor_id uuid NOT NULL,
    role text DEFAULT 'LP'::text NOT NULL,
    committed_amount numeric(18,2) DEFAULT 0 NOT NULL,
    share numeric(9,4) DEFAULT 0 NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fund_investor_positions_amount_chk CHECK ((committed_amount >= (0)::numeric)),
    CONSTRAINT fund_investor_positions_role_chk CHECK ((role = ANY (ARRAY['GP'::text, 'LP'::text]))),
    CONSTRAINT fund_investor_positions_share_chk CHECK (((share >= (0)::numeric) AND (share <= (100)::numeric)))
);


--
-- Name: fund_transaction_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_transaction_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    transaction_id uuid,
    action text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    approver_id uuid,
    approved_at timestamp with time zone,
    applied_at timestamp with time zone,
    remark text,
    approval_remark text,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL
);


--
-- Name: fund_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fund_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    fund_id uuid NOT NULL,
    project_id uuid NOT NULL,
    trade_type text NOT NULL,
    amount numeric(18,2) NOT NULL,
    transaction_price numeric(18,4),
    shares numeric(18,4),
    trade_date date NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: funds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.funds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    short_name text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    fund_type text DEFAULT '创业投资基金'::text NOT NULL,
    legal_form text DEFAULT '有限合伙'::text NOT NULL,
    currency text DEFAULT 'CNY'::text NOT NULL,
    manager_name text,
    manager_reg_no text,
    gp_name text,
    establishment_date date,
    filing_date date,
    filing_code text,
    lifecycle_stage text DEFAULT '募集期'::text NOT NULL,
    registered_address text,
    office_address text,
    committed_size numeric(18,2),
    paid_in_size numeric(18,2),
    investment_period_years numeric(4,1),
    exit_period_years numeric(4,1),
    management_fee text,
    carried_interest text,
    investment_stage text,
    focus_tracks text,
    investment_region text,
    strategy text,
    portfolio_count integer DEFAULT 0 NOT NULL,
    invested_amount numeric(18,2) DEFAULT 0 NOT NULL,
    dpi numeric(8,4),
    tvpi numeric(8,4),
    irr numeric(8,4),
    custodian_name text,
    fundraising_supervisor text,
    fund_lead text,
    contact_person text,
    contact_phone text,
    investors jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    committee jsonb DEFAULT '[]'::jsonb NOT NULL,
    management_fee_rate numeric,
    management_fee_mode text DEFAULT 'annual'::text,
    carried_interest_rate numeric,
    hurdle_rate numeric,
    logo_url text
);


--
-- Name: general_approval_deductions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.general_approval_deductions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    request_id uuid NOT NULL,
    form_field_id text NOT NULL,
    field_label text,
    record_type text NOT NULL,
    record_id uuid NOT NULL,
    record_label text,
    value_field text NOT NULL,
    amount numeric(20,6) NOT NULL,
    status text DEFAULT 'deducted'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    refunded_at timestamp with time zone,
    refund_reason text
);


--
-- Name: general_approval_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.general_approval_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    flow_id uuid,
    title text NOT NULL,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approval_remark text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: industry_tracks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.industry_tracks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    level integer NOT NULL,
    parent_id uuid,
    name text NOT NULL,
    sort integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: investment_decision_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investment_decision_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_name text NOT NULL,
    round text,
    valuation numeric(20,2),
    investment_amount numeric(20,2),
    vote_date date DEFAULT CURRENT_DATE NOT NULL,
    agree_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    oppose_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    abstain_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    vote_result text GENERATED ALWAYS AS (
CASE
    WHEN (jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters)) THEN '通过'::text
    ELSE '未通过'::text
END) STORED,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investment_decision_votes_abstain_voters_check CHECK ((jsonb_typeof(abstain_voters) = 'array'::text)),
    CONSTRAINT investment_decision_votes_agree_voters_check CHECK ((jsonb_typeof(agree_voters) = 'array'::text)),
    CONSTRAINT investment_decision_votes_oppose_voters_check CHECK ((jsonb_typeof(oppose_voters) = 'array'::text))
);


--
-- Name: investment_exit_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investment_exit_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_name text NOT NULL,
    valuation numeric(20,2),
    shares_to_sell numeric(20,4),
    vote_date date DEFAULT CURRENT_DATE NOT NULL,
    agree_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    oppose_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    abstain_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    vote_result text GENERATED ALWAYS AS (
CASE
    WHEN (jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters)) THEN '通过'::text
    ELSE '未通过'::text
END) STORED,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investment_exit_votes_abstain_voters_check CHECK ((jsonb_typeof(abstain_voters) = 'array'::text)),
    CONSTRAINT investment_exit_votes_agree_voters_check CHECK ((jsonb_typeof(agree_voters) = 'array'::text)),
    CONSTRAINT investment_exit_votes_oppose_voters_check CHECK ((jsonb_typeof(oppose_voters) = 'array'::text))
);


--
-- Name: investment_initiation_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investment_initiation_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_name text NOT NULL,
    round text,
    valuation numeric(20,2),
    investment_amount numeric(20,2),
    vote_date date DEFAULT CURRENT_DATE NOT NULL,
    agree_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    oppose_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    abstain_voters jsonb DEFAULT '[]'::jsonb NOT NULL,
    vote_result text GENERATED ALWAYS AS (
CASE
    WHEN (jsonb_array_length(agree_voters) > jsonb_array_length(oppose_voters)) THEN '通过'::text
    ELSE '未通过'::text
END) STORED,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT investment_initiation_votes_abstain_voters_check CHECK ((jsonb_typeof(abstain_voters) = 'array'::text)),
    CONSTRAINT investment_initiation_votes_agree_voters_check CHECK ((jsonb_typeof(agree_voters) = 'array'::text)),
    CONSTRAINT investment_initiation_votes_oppose_voters_check CHECK ((jsonb_typeof(oppose_voters) = 'array'::text))
);


--
-- Name: investment_pipelines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investment_pipelines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    code text,
    stage text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: investor_cashflows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investor_cashflows (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    investor_id uuid NOT NULL,
    fund_id uuid NOT NULL,
    flow_type text NOT NULL,
    amount numeric(18,2) NOT NULL,
    trade_date date NOT NULL,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    distribution_type text,
    CONSTRAINT investor_cashflows_amount_chk CHECK ((amount > (0)::numeric)),
    CONSTRAINT investor_cashflows_type_chk CHECK ((flow_type = ANY (ARRAY['contribution'::text, 'distribution'::text])))
);


--
-- Name: investors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.investors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    investor_type text DEFAULT '其他机构'::text NOT NULL,
    contact_name text,
    phone text,
    email text,
    region text,
    tax_no text,
    aum numeric(18,2),
    status text DEFAULT 'active'::text NOT NULL,
    notes text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid,
    avatar_url text
);


--
-- Name: kb_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_categories (
    id text NOT NULL,
    name text NOT NULL,
    parent_id text,
    sort integer DEFAULT 0
);


--
-- Name: kb_documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    path text NOT NULL,
    title text NOT NULL,
    category text,
    doc_type text,
    source text,
    tags jsonb DEFAULT '[]'::jsonb,
    archived_at timestamp with time zone DEFAULT now(),
    archived_by uuid,
    archived_by_name text,
    status text DEFAULT 'active'::text,
    superseded_by text,
    version integer DEFAULT 1,
    checksum text,
    size bigint,
    note text,
    updated_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: kb_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    path text NOT NULL,
    title text NOT NULL,
    category text NOT NULL,
    tags jsonb DEFAULT '[]'::jsonb,
    source text DEFAULT '内部'::text,
    note text,
    content text DEFAULT ''::text,
    content_text text DEFAULT ''::text,
    status text DEFAULT 'active'::text,
    version integer DEFAULT 1,
    superseded_by text,
    owner_id uuid,
    owner_name text,
    archived_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    doc_type text DEFAULT 'md'::text NOT NULL,
    preview_images jsonb DEFAULT '[]'::jsonb NOT NULL,
    folder text,
    archive_reason text,
    deletion_reason text,
    deleted_at timestamp with time zone,
    deleted_by_name text
);


--
-- Name: kb_entry_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_entry_files (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entry_id uuid,
    name text NOT NULL,
    mime text,
    size bigint,
    storage_path text NOT NULL,
    uploaded_by uuid,
    uploaded_by_name text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: kb_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kb_submissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    file_name text,
    file_url text,
    category text,
    tags jsonb DEFAULT '[]'::jsonb,
    note text,
    submitter uuid,
    submitter_name text,
    agent_advice jsonb,
    status text DEFAULT 'pending'::text,
    target_path text,
    decided_at timestamp with time zone,
    decided_by text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: leave_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_allocations (
    user_id uuid NOT NULL,
    leave_type_id uuid NOT NULL,
    year integer NOT NULL,
    days numeric(6,1) DEFAULT 0 NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: leave_quota_deductions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_quota_deductions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    leave_id uuid NOT NULL,
    rule_id uuid NOT NULL,
    value_field text NOT NULL,
    amount numeric(7,1) NOT NULL,
    status text DEFAULT 'deducted'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    refunded_at timestamp with time zone,
    refund_reason text
);


--
-- Name: leave_quota_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_quota_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    rule_id uuid,
    user_id uuid,
    leave_type_id uuid,
    action text NOT NULL,
    action_date date,
    amount numeric(7,1),
    pending_before numeric(7,1),
    pending_after numeric(7,1),
    year_before numeric(7,1),
    year_after numeric(7,1),
    status text DEFAULT 'success'::text NOT NULL,
    message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: leave_quota_reset_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_quota_reset_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    leave_type_id uuid NOT NULL,
    reset_month smallint DEFAULT 3 NOT NULL,
    reset_day smallint DEFAULT 31 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    last_reset_date date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    grant_month smallint,
    grant_day smallint,
    grant_enabled boolean DEFAULT true NOT NULL,
    CONSTRAINT leave_quota_reset_rules_day_check CHECK (((reset_day >= 1) AND (reset_day <= 31))),
    CONSTRAINT leave_quota_reset_rules_month_check CHECK (((reset_month >= 1) AND (reset_month <= 12)))
);


--
-- Name: leave_quota_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_quota_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    leave_type_id uuid NOT NULL,
    disable_date date,
    reset_month smallint,
    grant_month smallint DEFAULT 1 NOT NULL,
    grant_day smallint DEFAULT 1 NOT NULL,
    annual_days numeric(7,1) DEFAULT 0 NOT NULL,
    last_reset_date date,
    last_grant_date date,
    pending_reset_days numeric(7,1) DEFAULT 0 NOT NULL,
    current_year_days numeric(7,1) DEFAULT 0 NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    carry_days numeric(7,1) DEFAULT 0 NOT NULL,
    current_days numeric(7,1) DEFAULT 0 NOT NULL,
    next_year integer,
    next_year_days numeric(7,1),
    CONSTRAINT leave_quota_rules_annual_days_check CHECK ((annual_days >= (0)::numeric)),
    CONSTRAINT leave_quota_rules_grant_day_check CHECK (((grant_day >= 1) AND (grant_day <= 31))),
    CONSTRAINT leave_quota_rules_grant_month_check CHECK (((grant_month >= 1) AND (grant_month <= 12))),
    CONSTRAINT leave_quota_rules_reset_month_check CHECK (((reset_month IS NULL) OR (reset_month = ANY (ARRAY[12, 1, 2, 3]))))
);


--
-- Name: leave_quota_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_quota_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_at timestamp with time zone DEFAULT now() NOT NULL,
    trigger_type text DEFAULT 'manual'::text NOT NULL,
    target_date date NOT NULL,
    checked_count integer DEFAULT 0 NOT NULL,
    grant_count integer DEFAULT 0 NOT NULL,
    reset_count integer DEFAULT 0 NOT NULL,
    error_count integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'success'::text NOT NULL,
    message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: leave_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    leave_type_id uuid NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL,
    days numeric(6,1) NOT NULL,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approval_remark text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    period_start text DEFAULT 'am'::text,
    period_end text DEFAULT 'pm'::text,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: leave_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.leave_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    code text NOT NULL,
    unit text DEFAULT 'day'::text NOT NULL,
    default_days numeric(6,1) DEFAULT 0,
    requires_attachment boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    requires_proof boolean DEFAULT false NOT NULL,
    manual_quota boolean DEFAULT false NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL
);


--
-- Name: mail_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    protocol text DEFAULT 'imap'::text,
    in_host text,
    in_port integer DEFAULT 993,
    in_ssl boolean DEFAULT true,
    in_user text,
    in_pass text,
    out_host text,
    out_port integer DEFAULT 465,
    out_ssl boolean DEFAULT true,
    out_user text,
    out_pass text,
    from_name text,
    auto_sync boolean DEFAULT true,
    sync_interval_min integer DEFAULT 15,
    is_demo boolean DEFAULT false,
    status text DEFAULT 'active'::text,
    last_sync_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: mail_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    message_id uuid NOT NULL,
    account_id uuid,
    filename text NOT NULL,
    mime text,
    size bigint,
    path text,
    kind text DEFAULT 'other'::text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: mail_invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    message_id uuid,
    attachment_id uuid,
    trip_id uuid,
    filename text,
    invoice_no text,
    amount numeric(12,2),
    category text,
    merchant text,
    city text,
    invoice_date date,
    source text,
    status text DEFAULT 'pending'::text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    travel_order_id uuid
);


--
-- Name: mail_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    user_id uuid NOT NULL,
    folder text DEFAULT 'INBOX'::text,
    ext_uid text,
    message_id text,
    thread_key text,
    direction text DEFAULT 'in'::text,
    subject text,
    from_name text,
    from_addr text,
    to_addrs text,
    cc_addrs text,
    sent_at timestamp with time zone,
    snippet text,
    body_text text,
    body_html text,
    has_attach boolean DEFAULT false,
    unread boolean DEFAULT true,
    flagged boolean DEFAULT false,
    labels jsonb DEFAULT '[]'::jsonb,
    project_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: mail_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type text NOT NULL,
    title text NOT NULL,
    detail jsonb DEFAULT '{}'::jsonb,
    status text DEFAULT 'open'::text,
    related_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: mail_trips; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mail_trips (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text,
    start_date date,
    end_date date,
    cities jsonb DEFAULT '[]'::jsonb,
    purpose text,
    project_id uuid,
    business_trip_id uuid,
    status text DEFAULT 'collecting'::text,
    claim_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: makeup_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.makeup_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    punch_date date NOT NULL,
    punch_type text NOT NULL,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approval_remark text,
    approved_at timestamp with time zone,
    attachments jsonb DEFAULT '[]'::jsonb,
    created_at timestamp with time zone DEFAULT now(),
    attendance_record_id uuid,
    attendance_rule_id uuid,
    created_by uuid,
    source text DEFAULT 'self'::text NOT NULL,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: meeting_minutes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meeting_minutes (
    event_id uuid NOT NULL,
    meeting_code text,
    meeting_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    record_count integer DEFAULT 0 NOT NULL,
    minutes_text text,
    transcript_text text,
    access_url text,
    error text,
    raw jsonb,
    fetched_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: oa_chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oa_chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sender_id uuid,
    recipient_id uuid NOT NULL,
    kind text DEFAULT 'chat'::text NOT NULL,
    body text NOT NULL,
    link_type text,
    link_id text,
    link_title text,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT oa_chat_messages_kind_check CHECK ((kind = ANY (ARRAY['chat'::text, 'system'::text])))
);


--
-- Name: oa_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oa_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token text NOT NULL,
    ip text,
    user_agent text,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: oa_users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oa_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username text NOT NULL,
    password_hash text NOT NULL,
    full_name text NOT NULL,
    role text NOT NULL,
    department text,
    phone text,
    email text,
    status text DEFAULT 'active'::text NOT NULL,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    assistant_quota_bytes bigint DEFAULT 1073741824 NOT NULL,
    hire_date date,
    last_login_ip text,
    last_login_city text,
    supervisor_id uuid
);


--
-- Name: operation_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operation_logs (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_type text DEFAULT 'user'::text NOT NULL,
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


--
-- Name: operation_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.operation_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: operation_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.operation_logs_id_seq OWNED BY public.operation_logs.id;


--
-- Name: ops_agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_agents (
    project_id uuid NOT NULL,
    agent_key text NOT NULL,
    name text NOT NULL,
    role text,
    color text,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    avatar text DEFAULT ''::text NOT NULL
);


--
-- Name: ops_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_members (
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ops_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    sender_type text NOT NULL,
    sender_user_id uuid,
    sender_name text,
    sender_role text,
    agent_key text,
    content text NOT NULL,
    mentions jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ops_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    description text,
    status text DEFAULT 'active'::text NOT NULL,
    created_by uuid,
    created_by_name text,
    archived_at timestamp with time zone,
    archived_by uuid,
    last_active_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ops_resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ops_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    layer text DEFAULT 'project'::text NOT NULL,
    title text NOT NULL,
    file_name text,
    file_url text,
    file_size bigint DEFAULT 0,
    kb_path text,
    status text DEFAULT 'approved'::text NOT NULL,
    uploaded_by uuid,
    uploaded_by_name text,
    approved_by uuid,
    approved_by_name text,
    agent_key text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: outside_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.outside_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    start_time timestamp with time zone,
    end_time timestamp with time zone,
    reason text,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approval_remark text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    mode text DEFAULT 'outside'::text,
    period_start text DEFAULT 'am'::text,
    period_end text DEFAULT 'pm'::text,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    project_id uuid,
    fund_id uuid
);


--
-- Name: permission_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.permission_settings (
    id smallint DEFAULT 1 NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);


--
-- Name: project_agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_agents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    agent_key text NOT NULL,
    name text NOT NULL,
    role text,
    color text,
    created_at timestamp with time zone DEFAULT now(),
    avatar text DEFAULT ''::text NOT NULL
);


--
-- Name: project_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    category text NOT NULL,
    file_name text NOT NULL,
    file_url text NOT NULL,
    file_size bigint,
    uploaded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: project_collab_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_collab_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    sender_type text DEFAULT 'user'::text NOT NULL,
    sender_user_id uuid,
    sender_name text NOT NULL,
    sender_role text,
    agent_key text,
    content text NOT NULL,
    mentions jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: project_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL
);


--
-- Name: project_resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    layer text DEFAULT 'upload'::text NOT NULL,
    title text NOT NULL,
    file_name text,
    file_url text,
    file_size bigint,
    kb_path text,
    status text DEFAULT 'pending'::text NOT NULL,
    uploaded_by uuid,
    uploaded_by_name text,
    approved_by uuid,
    approved_by_name text,
    agent_key text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: project_vote_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_vote_members (
    vote_id uuid NOT NULL,
    user_id uuid NOT NULL,
    full_name text NOT NULL,
    role text,
    sort_order integer DEFAULT 0 NOT NULL,
    decision text,
    voted_at timestamp with time zone,
    CONSTRAINT project_vote_members_decision_check CHECK ((decision = ANY (ARRAY['agree'::text, 'oppose'::text, 'abstain'::text])))
);


--
-- Name: project_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    project_id uuid NOT NULL,
    vote_type text NOT NULL,
    title text,
    status text DEFAULT 'pending'::text NOT NULL,
    result_remark text,
    created_by uuid,
    decided_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    fund_id uuid,
    investment_amount numeric(18,2),
    shares_acquired numeric(18,4),
    pre_money_valuation numeric(18,2),
    exit_price numeric(18,4),
    shares_sold numeric(18,4),
    exit_valuation numeric(18,2),
    closed_at timestamp with time zone,
    closed_by uuid
);


--
-- Name: projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id uuid NOT NULL,
    name text NOT NULL,
    track_l1 uuid,
    track_l2 uuid,
    track_l3 uuid,
    pipeline text DEFAULT 'pre'::text NOT NULL,
    stage text DEFAULT '储备'::text,
    first_invest_date date,
    invested_amount numeric(18,2),
    avg_cost numeric(18,4),
    latest_price numeric(18,4),
    moic numeric(10,4),
    irr numeric(10,4),
    entry_at date,
    entry_by uuid,
    dropped_at date,
    drop_reason text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    last_active_at timestamp with time zone DEFAULT now(),
    total_shares numeric(18,4),
    fund_id uuid,
    exited_at date,
    exit_reason text,
    round text,
    pre_money_valuation numeric(18,2),
    financing_amount numeric(18,2),
    stage_timeline jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: reminder_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reminder_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    scheduled_for timestamp with time zone NOT NULL,
    channel text DEFAULT 'in_app'::text NOT NULL,
    sent_at timestamp with time zone,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scheduled_task_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scheduled_task_runs (
    id uuid NOT NULL,
    task_id uuid NOT NULL,
    trigger_type text DEFAULT 'schedule'::text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    duration_ms integer,
    output text,
    error text
);


--
-- Name: scheduled_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scheduled_tasks (
    id uuid NOT NULL,
    builtin_key text,
    name text NOT NULL,
    description text,
    enabled boolean DEFAULT true NOT NULL,
    mode text DEFAULT 'program'::text NOT NULL,
    frequency text DEFAULT 'day'::text NOT NULL,
    month integer,
    day integer,
    day_type text DEFAULT 'day'::text NOT NULL,
    weekday integer,
    hour integer DEFAULT 0 NOT NULL,
    minute integer DEFAULT 0 NOT NULL,
    agent_id uuid,
    mcp_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    skill_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    program_code text,
    next_run_at timestamp with time zone,
    last_run_at timestamp with time zone,
    last_status text,
    last_output text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    script_language text DEFAULT 'node'::text NOT NULL,
    scope text DEFAULT 'system'::text NOT NULL,
    owner_id uuid,
    trigger_condition text,
    trigger_event text
);


--
-- Name: scientist_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scientist_config (
    id integer DEFAULT 1 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    schedule_weekday integer DEFAULT 1 NOT NULL,
    schedule_time text DEFAULT '06:30'::text NOT NULL,
    profiles_per_track integer DEFAULT 5 NOT NULL,
    last_run_at timestamp with time zone,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scientist_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scientist_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    track_id uuid NOT NULL,
    openalex_id text,
    name text NOT NULL,
    institution text,
    institution_type text DEFAULT 'unknown'::text NOT NULL,
    country_code text,
    research_focus text,
    interests jsonb DEFAULT '[]'::jsonb NOT NULL,
    cited_by_count integer DEFAULT 0 NOT NULL,
    works_count integer DEFAULT 0 NOT NULL,
    h_index integer DEFAULT 0 NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    score_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    rationale text,
    signals jsonb DEFAULT '[]'::jsonb NOT NULL,
    source_url text,
    institution_locked boolean DEFAULT false NOT NULL,
    is_seed boolean DEFAULT false NOT NULL,
    week_start date,
    last_synced_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scientist_scan_runs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scientist_scan_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    trigger_type text DEFAULT 'manual'::text NOT NULL,
    week_start date NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    track_count integer DEFAULT 0 NOT NULL,
    profile_count integer DEFAULT 0 NOT NULL,
    new_count integer DEFAULT 0 NOT NULL,
    error text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);


--
-- Name: scientist_snapshots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scientist_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    profile_id uuid NOT NULL,
    week_start date NOT NULL,
    cited_by_count integer DEFAULT 0 NOT NULL,
    works_count integer DEFAULT 0 NOT NULL,
    h_index integer DEFAULT 0 NOT NULL,
    score integer DEFAULT 0 NOT NULL,
    interests jsonb DEFAULT '[]'::jsonb NOT NULL,
    institution text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: scientist_tracks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.scientist_tracks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    track_id uuid NOT NULL,
    query text NOT NULL,
    topic_id text,
    enabled boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: seal_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seal_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    seal_type_id uuid,
    copies integer DEFAULT 1 NOT NULL,
    material_text text NOT NULL,
    remark text,
    pipeline_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    approver_id uuid,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    attachments jsonb DEFAULT '[]'::jsonb NOT NULL,
    approval_remark text,
    project_id uuid,
    fund_id uuid,
    linked_approval_flow_ids text DEFAULT ''::text NOT NULL,
    flow_id uuid,
    form_data jsonb DEFAULT '{}'::jsonb NOT NULL,
    form_fields jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: seal_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seal_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    category text,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: system_backup_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_backup_settings (
    id integer DEFAULT 1 NOT NULL,
    cycle_days integer DEFAULT 7 NOT NULL,
    max_packages integer DEFAULT 3 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: task_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_events (
    id uuid NOT NULL,
    event_type text NOT NULL,
    source text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    matched_tasks integer DEFAULT 0 NOT NULL,
    processed_tasks integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_poll_options; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_poll_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    poll_id uuid NOT NULL,
    label text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_poll_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_poll_votes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    poll_id uuid NOT NULL,
    option_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: team_polls; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.team_polls (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    description text,
    mode text DEFAULT 'single'::text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    closes_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: travel_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.travel_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_no text NOT NULL,
    user_id uuid NOT NULL,
    vendor text NOT NULL,
    category text NOT NULL,
    status text DEFAULT 'booked'::text NOT NULL,
    title text NOT NULL,
    traveler_name text,
    route_from text,
    route_to text,
    depart_at timestamp with time zone,
    arrive_at timestamp with time zone,
    checkin_date date,
    checkout_date date,
    detail jsonb DEFAULT '{}'::jsonb NOT NULL,
    amount numeric(12,2) DEFAULT 0 NOT NULL,
    currency text DEFAULT 'CNY'::text NOT NULL,
    invoice_status text DEFAULT 'none'::text NOT NULL,
    invoice_id uuid,
    invoice_no text,
    invoice_issued_at timestamp with time zone,
    business_trip_id uuid,
    source text DEFAULT 'cli'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    external_order_id text,
    external_status text,
    auto_invoice boolean DEFAULT false NOT NULL,
    invoice_email text,
    invoice_file_name text,
    invoice_file_url text,
    invoice_message text,
    invoice_email_sent_at timestamp with time zone,
    last_sync_at timestamp with time zone,
    payment_status text DEFAULT 'none'::text,
    payment_url text,
    payment_token text,
    payment_expires_at timestamp with time zone,
    paid_at timestamp with time zone,
    CONSTRAINT travel_orders_category_check CHECK ((category = ANY (ARRAY['flight'::text, 'train'::text, 'hotel'::text, 'taxi'::text])))
);


--
-- Name: travel_settlement_configs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.travel_settlement_configs (
    vendor text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    settlement_mode text DEFAULT 'unconfigured'::text NOT NULL,
    account_name text DEFAULT ''::text NOT NULL,
    account_no text DEFAULT ''::text NOT NULL,
    billing_cycle text DEFAULT ''::text NOT NULL,
    invoice_title text DEFAULT ''::text NOT NULL,
    tax_no text DEFAULT ''::text NOT NULL,
    invoice_email text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'unconfigured'::text NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    updated_by text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_group_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_group_members (
    group_id uuid NOT NULL,
    user_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_groups; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_groups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: weekly_meetings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.weekly_meetings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    week_start date NOT NULL,
    start_time timestamp with time zone NOT NULL,
    end_time timestamp with time zone NOT NULL,
    location text,
    note text,
    status text DEFAULT 'scheduled'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    is_manual boolean DEFAULT false NOT NULL,
    reminder_minutes integer DEFAULT 15 NOT NULL
);


--
-- Name: weekly_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.weekly_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    meeting_id uuid,
    week_start date NOT NULL,
    category text DEFAULT 'general'::text NOT NULL,
    pipeline_id uuid,
    title text NOT NULL,
    content text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    project_id uuid,
    fund_id uuid,
    last_week_work text,
    next_week_plan text,
    mentions jsonb DEFAULT '[]'::jsonb NOT NULL,
    discussed_at timestamp with time zone,
    auto_kind text,
    sort_order integer DEFAULT 0 NOT NULL,
    submitted_at timestamp with time zone
);


--
-- Name: operation_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_logs ALTER COLUMN id SET DEFAULT nextval('public.operation_logs_id_seq'::regclass);


--
-- Name: ai_a2a_agents ai_a2a_agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_a2a_agents
    ADD CONSTRAINT ai_a2a_agents_pkey PRIMARY KEY (id);


--
-- Name: ai_agents ai_agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_agents
    ADD CONSTRAINT ai_agents_pkey PRIMARY KEY (id);


--
-- Name: ai_cli_connections ai_cli_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_cli_connections
    ADD CONSTRAINT ai_cli_connections_pkey PRIMARY KEY (id);


--
-- Name: ai_harness_connections ai_harness_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_harness_connections
    ADD CONSTRAINT ai_harness_connections_pkey PRIMARY KEY (id);


--
-- Name: ai_mcp_servers ai_mcp_servers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_mcp_servers
    ADD CONSTRAINT ai_mcp_servers_pkey PRIMARY KEY (id);


--
-- Name: ai_models ai_models_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_models
    ADD CONSTRAINT ai_models_pkey PRIMARY KEY (id);


--
-- Name: ai_skills ai_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_skills
    ADD CONSTRAINT ai_skills_pkey PRIMARY KEY (id);


--
-- Name: ai_token_usage ai_token_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_token_usage
    ADD CONSTRAINT ai_token_usage_pkey PRIMARY KEY (id);


--
-- Name: ai_tools ai_tools_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tools
    ADD CONSTRAINT ai_tools_code_key UNIQUE (code);


--
-- Name: ai_tools ai_tools_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_tools
    ADD CONSTRAINT ai_tools_pkey PRIMARY KEY (id);


--
-- Name: appearance_settings appearance_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appearance_settings
    ADD CONSTRAINT appearance_settings_pkey PRIMARY KEY (id);


--
-- Name: approval_flows approval_flows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_flows
    ADD CONSTRAINT approval_flows_pkey PRIMARY KEY (id);


--
-- Name: approval_records approval_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_records
    ADD CONSTRAINT approval_records_pkey PRIMARY KEY (id);


--
-- Name: assistant_files assistant_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_files
    ADD CONSTRAINT assistant_files_pkey PRIMARY KEY (id);


--
-- Name: assistant_memory assistant_memory_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_memory
    ADD CONSTRAINT assistant_memory_pkey PRIMARY KEY (user_id);


--
-- Name: assistant_messages assistant_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_messages
    ADD CONSTRAINT assistant_messages_pkey PRIMARY KEY (id);


--
-- Name: assistant_skills assistant_skills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_skills
    ADD CONSTRAINT assistant_skills_pkey PRIMARY KEY (id);


--
-- Name: assistant_skills assistant_skills_user_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_skills
    ADD CONSTRAINT assistant_skills_user_id_name_key UNIQUE (user_id, name);


--
-- Name: assistant_topics assistant_topics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_topics
    ADD CONSTRAINT assistant_topics_pkey PRIMARY KEY (id);


--
-- Name: attachments attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_pkey PRIMARY KEY (id);


--
-- Name: attendance_exempt_groups attendance_exempt_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_exempt_groups
    ADD CONSTRAINT attendance_exempt_groups_pkey PRIMARY KEY (group_id);


--
-- Name: attendance_exempt_users attendance_exempt_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_exempt_users
    ADD CONSTRAINT attendance_exempt_users_pkey PRIMARY KEY (id);


--
-- Name: attendance_exempt_users attendance_exempt_users_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_exempt_users
    ADD CONSTRAINT attendance_exempt_users_user_id_key UNIQUE (user_id);


--
-- Name: attendance_monthly_summaries attendance_monthly_summaries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_monthly_summaries
    ADD CONSTRAINT attendance_monthly_summaries_pkey PRIMARY KEY (id);


--
-- Name: attendance_monthly_summaries attendance_monthly_summaries_user_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_monthly_summaries
    ADD CONSTRAINT attendance_monthly_summaries_user_id_month_key UNIQUE (user_id, month);


--
-- Name: attendance_records attendance_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_pkey PRIMARY KEY (id);


--
-- Name: attendance_records attendance_records_user_id_punch_date_punch_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_user_id_punch_date_punch_type_key UNIQUE (user_id, punch_date, punch_type);


--
-- Name: attendance_rule_members attendance_rule_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rule_members
    ADD CONSTRAINT attendance_rule_members_pkey PRIMARY KEY (id);


--
-- Name: attendance_rule_members attendance_rule_members_rule_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rule_members
    ADD CONSTRAINT attendance_rule_members_rule_id_user_id_key UNIQUE (rule_id, user_id);


--
-- Name: attendance_rule_members attendance_rule_members_user_id_punch_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rule_members
    ADD CONSTRAINT attendance_rule_members_user_id_punch_type_key UNIQUE (user_id, punch_type);


--
-- Name: attendance_rules attendance_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rules
    ADD CONSTRAINT attendance_rules_pkey PRIMARY KEY (id);


--
-- Name: business_trips business_trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_pkey PRIMARY KEY (id);


--
-- Name: calendar_events calendar_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_pkey PRIMARY KEY (id);


--
-- Name: calendar_overrides calendar_overrides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_overrides
    ADD CONSTRAINT calendar_overrides_pkey PRIMARY KEY (id);


--
-- Name: calendar_overrides calendar_overrides_the_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_overrides
    ADD CONSTRAINT calendar_overrides_the_date_key UNIQUE (the_date);


--
-- Name: calendar_reminder_logs calendar_reminder_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_reminder_logs
    ADD CONSTRAINT calendar_reminder_logs_pkey PRIMARY KEY (id);


--
-- Name: calendar_reminder_logs calendar_reminder_logs_user_id_event_key_remind_at_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_reminder_logs
    ADD CONSTRAINT calendar_reminder_logs_user_id_event_key_remind_at_key UNIQUE (user_id, event_key, remind_at);


--
-- Name: companies companies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);


--
-- Name: company_entities company_entities_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.company_entities
    ADD CONSTRAINT company_entities_pkey PRIMARY KEY (id);


--
-- Name: expense_claims expense_claims_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_pkey PRIMARY KEY (id);


--
-- Name: expense_items expense_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_items
    ADD CONSTRAINT expense_items_pkey PRIMARY KEY (id);


--
-- Name: frontier_config frontier_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_config
    ADD CONSTRAINT frontier_config_pkey PRIMARY KEY (id);


--
-- Name: frontier_items frontier_items_dedupe_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_items
    ADD CONSTRAINT frontier_items_dedupe_key_key UNIQUE (dedupe_key);


--
-- Name: frontier_items frontier_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_items
    ADD CONSTRAINT frontier_items_pkey PRIMARY KEY (id);


--
-- Name: frontier_keywords frontier_keywords_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_keywords
    ADD CONSTRAINT frontier_keywords_pkey PRIMARY KEY (id);


--
-- Name: frontier_scan_runs frontier_scan_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_scan_runs
    ADD CONSTRAINT frontier_scan_runs_pkey PRIMARY KEY (id);


--
-- Name: frontier_sources frontier_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_sources
    ADD CONSTRAINT frontier_sources_pkey PRIMARY KEY (id);


--
-- Name: fund_collab_agents fund_collab_agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_agents
    ADD CONSTRAINT fund_collab_agents_pkey PRIMARY KEY (fund_id, agent_key);


--
-- Name: fund_collab_members fund_collab_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_members
    ADD CONSTRAINT fund_collab_members_pkey PRIMARY KEY (fund_id, user_id);


--
-- Name: fund_collab_messages fund_collab_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_messages
    ADD CONSTRAINT fund_collab_messages_pkey PRIMARY KEY (id);


--
-- Name: fund_collab_resources fund_collab_resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_resources
    ADD CONSTRAINT fund_collab_resources_pkey PRIMARY KEY (id);


--
-- Name: fund_investor_positions fund_investor_positions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_investor_positions
    ADD CONSTRAINT fund_investor_positions_pkey PRIMARY KEY (id);


--
-- Name: fund_transaction_requests fund_transaction_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transaction_requests
    ADD CONSTRAINT fund_transaction_requests_pkey PRIMARY KEY (id);


--
-- Name: fund_transactions fund_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transactions
    ADD CONSTRAINT fund_transactions_pkey PRIMARY KEY (id);


--
-- Name: funds funds_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.funds
    ADD CONSTRAINT funds_name_key UNIQUE (name);


--
-- Name: funds funds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.funds
    ADD CONSTRAINT funds_pkey PRIMARY KEY (id);


--
-- Name: general_approval_deductions general_approval_deductions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_deductions
    ADD CONSTRAINT general_approval_deductions_pkey PRIMARY KEY (id);


--
-- Name: general_approval_requests general_approval_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_requests
    ADD CONSTRAINT general_approval_requests_pkey PRIMARY KEY (id);


--
-- Name: industry_tracks industry_tracks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.industry_tracks
    ADD CONSTRAINT industry_tracks_pkey PRIMARY KEY (id);


--
-- Name: investment_decision_votes investment_decision_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investment_decision_votes
    ADD CONSTRAINT investment_decision_votes_pkey PRIMARY KEY (id);


--
-- Name: investment_exit_votes investment_exit_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investment_exit_votes
    ADD CONSTRAINT investment_exit_votes_pkey PRIMARY KEY (id);


--
-- Name: investment_initiation_votes investment_initiation_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investment_initiation_votes
    ADD CONSTRAINT investment_initiation_votes_pkey PRIMARY KEY (id);


--
-- Name: investment_pipelines investment_pipelines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investment_pipelines
    ADD CONSTRAINT investment_pipelines_pkey PRIMARY KEY (id);


--
-- Name: investor_cashflows investor_cashflows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_cashflows
    ADD CONSTRAINT investor_cashflows_pkey PRIMARY KEY (id);


--
-- Name: investors investors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investors
    ADD CONSTRAINT investors_pkey PRIMARY KEY (id);


--
-- Name: kb_categories kb_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_categories
    ADD CONSTRAINT kb_categories_pkey PRIMARY KEY (id);


--
-- Name: kb_documents kb_documents_path_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_documents
    ADD CONSTRAINT kb_documents_path_key UNIQUE (path);


--
-- Name: kb_documents kb_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_documents
    ADD CONSTRAINT kb_documents_pkey PRIMARY KEY (id);


--
-- Name: kb_entries kb_entries_path_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_entries
    ADD CONSTRAINT kb_entries_path_key UNIQUE (path);


--
-- Name: kb_entries kb_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_entries
    ADD CONSTRAINT kb_entries_pkey PRIMARY KEY (id);


--
-- Name: kb_entry_files kb_entry_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_entry_files
    ADD CONSTRAINT kb_entry_files_pkey PRIMARY KEY (id);


--
-- Name: kb_submissions kb_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_submissions
    ADD CONSTRAINT kb_submissions_pkey PRIMARY KEY (id);


--
-- Name: leave_allocations leave_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_allocations
    ADD CONSTRAINT leave_allocations_pkey PRIMARY KEY (user_id, leave_type_id, year);


--
-- Name: leave_quota_deductions leave_quota_deductions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_deductions
    ADD CONSTRAINT leave_quota_deductions_pkey PRIMARY KEY (id);


--
-- Name: leave_quota_logs leave_quota_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_logs
    ADD CONSTRAINT leave_quota_logs_pkey PRIMARY KEY (id);


--
-- Name: leave_quota_reset_rules leave_quota_reset_rules_leave_type_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_reset_rules
    ADD CONSTRAINT leave_quota_reset_rules_leave_type_id_key UNIQUE (leave_type_id);


--
-- Name: leave_quota_reset_rules leave_quota_reset_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_reset_rules
    ADD CONSTRAINT leave_quota_reset_rules_pkey PRIMARY KEY (id);


--
-- Name: leave_quota_rules leave_quota_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_rules
    ADD CONSTRAINT leave_quota_rules_pkey PRIMARY KEY (id);


--
-- Name: leave_quota_rules leave_quota_rules_user_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_rules
    ADD CONSTRAINT leave_quota_rules_user_type_key UNIQUE (user_id, leave_type_id);


--
-- Name: leave_quota_runs leave_quota_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_runs
    ADD CONSTRAINT leave_quota_runs_pkey PRIMARY KEY (id);


--
-- Name: leave_requests leave_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_pkey PRIMARY KEY (id);


--
-- Name: leave_types leave_types_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_types
    ADD CONSTRAINT leave_types_code_key UNIQUE (code);


--
-- Name: leave_types leave_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_types
    ADD CONSTRAINT leave_types_pkey PRIMARY KEY (id);


--
-- Name: mail_accounts mail_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_accounts
    ADD CONSTRAINT mail_accounts_pkey PRIMARY KEY (id);


--
-- Name: mail_attachments mail_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_attachments
    ADD CONSTRAINT mail_attachments_pkey PRIMARY KEY (id);


--
-- Name: mail_invoices mail_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_invoices
    ADD CONSTRAINT mail_invoices_pkey PRIMARY KEY (id);


--
-- Name: mail_messages mail_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_messages
    ADD CONSTRAINT mail_messages_pkey PRIMARY KEY (id);


--
-- Name: mail_tasks mail_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_tasks
    ADD CONSTRAINT mail_tasks_pkey PRIMARY KEY (id);


--
-- Name: mail_trips mail_trips_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_trips
    ADD CONSTRAINT mail_trips_pkey PRIMARY KEY (id);


--
-- Name: makeup_requests makeup_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_pkey PRIMARY KEY (id);


--
-- Name: meeting_minutes meeting_minutes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_minutes
    ADD CONSTRAINT meeting_minutes_pkey PRIMARY KEY (event_id);


--
-- Name: oa_chat_messages oa_chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_chat_messages
    ADD CONSTRAINT oa_chat_messages_pkey PRIMARY KEY (id);


--
-- Name: oa_sessions oa_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_sessions
    ADD CONSTRAINT oa_sessions_pkey PRIMARY KEY (id);


--
-- Name: oa_sessions oa_sessions_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_sessions
    ADD CONSTRAINT oa_sessions_token_key UNIQUE (token);


--
-- Name: oa_users oa_users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_users
    ADD CONSTRAINT oa_users_pkey PRIMARY KEY (id);


--
-- Name: oa_users oa_users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_users
    ADD CONSTRAINT oa_users_username_key UNIQUE (username);


--
-- Name: operation_logs operation_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operation_logs
    ADD CONSTRAINT operation_logs_pkey PRIMARY KEY (id);


--
-- Name: ops_agents ops_agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_agents
    ADD CONSTRAINT ops_agents_pkey PRIMARY KEY (project_id, agent_key);


--
-- Name: ops_members ops_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_members
    ADD CONSTRAINT ops_members_pkey PRIMARY KEY (project_id, user_id);


--
-- Name: ops_messages ops_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_messages
    ADD CONSTRAINT ops_messages_pkey PRIMARY KEY (id);


--
-- Name: ops_projects ops_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_projects
    ADD CONSTRAINT ops_projects_pkey PRIMARY KEY (id);


--
-- Name: ops_resources ops_resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_resources
    ADD CONSTRAINT ops_resources_pkey PRIMARY KEY (id);


--
-- Name: outside_records outside_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_pkey PRIMARY KEY (id);


--
-- Name: permission_settings permission_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.permission_settings
    ADD CONSTRAINT permission_settings_pkey PRIMARY KEY (id);


--
-- Name: project_agents project_agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_agents
    ADD CONSTRAINT project_agents_pkey PRIMARY KEY (id);


--
-- Name: project_agents project_agents_project_id_agent_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_agents
    ADD CONSTRAINT project_agents_project_id_agent_key_key UNIQUE (project_id, agent_key);


--
-- Name: project_attachments project_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_attachments
    ADD CONSTRAINT project_attachments_pkey PRIMARY KEY (id);


--
-- Name: project_collab_messages project_collab_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_collab_messages
    ADD CONSTRAINT project_collab_messages_pkey PRIMARY KEY (id);


--
-- Name: project_members project_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_pkey PRIMARY KEY (id);


--
-- Name: project_members project_members_project_id_user_id_role_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_user_id_role_key UNIQUE (project_id, user_id, role);


--
-- Name: project_resources project_resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_resources
    ADD CONSTRAINT project_resources_pkey PRIMARY KEY (id);


--
-- Name: project_vote_members project_vote_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_vote_members
    ADD CONSTRAINT project_vote_members_pkey PRIMARY KEY (vote_id, user_id);


--
-- Name: project_votes project_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_votes
    ADD CONSTRAINT project_votes_pkey PRIMARY KEY (id);


--
-- Name: projects projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_pkey PRIMARY KEY (id);


--
-- Name: reminder_logs reminder_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminder_logs
    ADD CONSTRAINT reminder_logs_pkey PRIMARY KEY (id);


--
-- Name: scheduled_task_runs scheduled_task_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scheduled_task_runs
    ADD CONSTRAINT scheduled_task_runs_pkey PRIMARY KEY (id);


--
-- Name: scheduled_tasks scheduled_tasks_builtin_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scheduled_tasks
    ADD CONSTRAINT scheduled_tasks_builtin_key_key UNIQUE (builtin_key);


--
-- Name: scheduled_tasks scheduled_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scheduled_tasks
    ADD CONSTRAINT scheduled_tasks_pkey PRIMARY KEY (id);


--
-- Name: scientist_config scientist_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_config
    ADD CONSTRAINT scientist_config_pkey PRIMARY KEY (id);


--
-- Name: scientist_profiles scientist_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_profiles
    ADD CONSTRAINT scientist_profiles_pkey PRIMARY KEY (id);


--
-- Name: scientist_scan_runs scientist_scan_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_scan_runs
    ADD CONSTRAINT scientist_scan_runs_pkey PRIMARY KEY (id);


--
-- Name: scientist_snapshots scientist_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_snapshots
    ADD CONSTRAINT scientist_snapshots_pkey PRIMARY KEY (id);


--
-- Name: scientist_snapshots scientist_snapshots_profile_id_week_start_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_snapshots
    ADD CONSTRAINT scientist_snapshots_profile_id_week_start_key UNIQUE (profile_id, week_start);


--
-- Name: scientist_tracks scientist_tracks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_tracks
    ADD CONSTRAINT scientist_tracks_pkey PRIMARY KEY (id);


--
-- Name: scientist_tracks scientist_tracks_track_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_tracks
    ADD CONSTRAINT scientist_tracks_track_id_key UNIQUE (track_id);


--
-- Name: seal_requests seal_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_pkey PRIMARY KEY (id);


--
-- Name: seal_types seal_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_types
    ADD CONSTRAINT seal_types_pkey PRIMARY KEY (id);


--
-- Name: system_backup_settings system_backup_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.system_backup_settings
    ADD CONSTRAINT system_backup_settings_pkey PRIMARY KEY (id);


--
-- Name: task_events task_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_events
    ADD CONSTRAINT task_events_pkey PRIMARY KEY (id);


--
-- Name: team_poll_options team_poll_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_options
    ADD CONSTRAINT team_poll_options_pkey PRIMARY KEY (id);


--
-- Name: team_poll_votes team_poll_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_votes
    ADD CONSTRAINT team_poll_votes_pkey PRIMARY KEY (id);


--
-- Name: team_poll_votes team_poll_votes_poll_id_option_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_votes
    ADD CONSTRAINT team_poll_votes_poll_id_option_id_user_id_key UNIQUE (poll_id, option_id, user_id);


--
-- Name: team_polls team_polls_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_polls
    ADD CONSTRAINT team_polls_pkey PRIMARY KEY (id);


--
-- Name: travel_orders travel_orders_order_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_orders
    ADD CONSTRAINT travel_orders_order_no_key UNIQUE (order_no);


--
-- Name: travel_orders travel_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_orders
    ADD CONSTRAINT travel_orders_pkey PRIMARY KEY (id);


--
-- Name: travel_settlement_configs travel_settlement_configs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_settlement_configs
    ADD CONSTRAINT travel_settlement_configs_pkey PRIMARY KEY (vendor);


--
-- Name: user_group_members user_group_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_group_members
    ADD CONSTRAINT user_group_members_pkey PRIMARY KEY (group_id, user_id);


--
-- Name: user_groups user_groups_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_groups
    ADD CONSTRAINT user_groups_name_key UNIQUE (name);


--
-- Name: user_groups user_groups_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_groups
    ADD CONSTRAINT user_groups_pkey PRIMARY KEY (id);


--
-- Name: weekly_meetings weekly_meetings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_meetings
    ADD CONSTRAINT weekly_meetings_pkey PRIMARY KEY (id);


--
-- Name: weekly_meetings weekly_meetings_week_start_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_meetings
    ADD CONSTRAINT weekly_meetings_week_start_key UNIQUE (week_start);


--
-- Name: weekly_reports weekly_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_pkey PRIMARY KEY (id);


--
-- Name: assistant_files_topic_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_files_topic_idx ON public.assistant_files USING btree (topic_id, created_at DESC);


--
-- Name: assistant_files_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_files_user_idx ON public.assistant_files USING btree (user_id, created_at DESC);


--
-- Name: assistant_messages_topic_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_messages_topic_idx ON public.assistant_messages USING btree (topic_id, created_at);


--
-- Name: assistant_topics_kb_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX assistant_topics_kb_uniq ON public.assistant_topics USING btree (user_id, kb_path) WHERE (kb_path IS NOT NULL);


--
-- Name: assistant_topics_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX assistant_topics_user_idx ON public.assistant_topics USING btree (user_id, updated_at DESC);


--
-- Name: calendar_reminder_logs_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX calendar_reminder_logs_user_idx ON public.calendar_reminder_logs USING btree (user_id, remind_at);


--
-- Name: frontier_items_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frontier_items_category_idx ON public.frontier_items USING btree (category, published_at DESC);


--
-- Name: frontier_items_fetched_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frontier_items_fetched_idx ON public.frontier_items USING btree (fetched_at DESC);


--
-- Name: frontier_items_field_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frontier_items_field_idx ON public.frontier_items USING btree (field);


--
-- Name: frontier_items_title_key_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX frontier_items_title_key_key ON public.frontier_items USING btree (title_key) WHERE (title_key IS NOT NULL);


--
-- Name: frontier_keywords_field_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frontier_keywords_field_idx ON public.frontier_keywords USING btree (field, weight DESC);


--
-- Name: frontier_keywords_field_keyword_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX frontier_keywords_field_keyword_key ON public.frontier_keywords USING btree (field, keyword);


--
-- Name: frontier_sources_enabled_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX frontier_sources_enabled_idx ON public.frontier_sources USING btree (enabled, priority DESC);


--
-- Name: frontier_sources_name_type_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX frontier_sources_name_type_key ON public.frontier_sources USING btree (name, type);


--
-- Name: fund_investor_positions_fund_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fund_investor_positions_fund_idx ON public.fund_investor_positions USING btree (fund_id, role, share DESC);


--
-- Name: fund_investor_positions_fund_investor_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fund_investor_positions_fund_investor_uniq ON public.fund_investor_positions USING btree (fund_id, investor_id);


--
-- Name: fund_investor_positions_investor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX fund_investor_positions_investor_idx ON public.fund_investor_positions USING btree (investor_id);


--
-- Name: idx_ai_agents_harness_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_agents_harness_id ON public.ai_agents USING btree (harness_id);


--
-- Name: idx_ai_agents_model_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_agents_model_id ON public.ai_agents USING btree (model_id);


--
-- Name: idx_ai_cli_scope_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_ai_cli_scope_name ON public.ai_cli_connections USING btree (scope, name);


--
-- Name: idx_ai_cli_scope_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_cli_scope_status ON public.ai_cli_connections USING btree (scope, status);


--
-- Name: idx_ai_tools_kind_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ai_tools_kind_status ON public.ai_tools USING btree (kind, status);


--
-- Name: idx_approval_flows_user_group; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_approval_flows_user_group ON public.approval_flows USING btree (user_group_id);


--
-- Name: idx_approval_records_biz; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_approval_records_biz ON public.approval_records USING btree (business_type, business_id, step_order);


--
-- Name: idx_approval_records_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_approval_records_flow ON public.approval_records USING btree (flow_id);


--
-- Name: idx_approval_records_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_approval_records_pending ON public.approval_records USING btree (status);


--
-- Name: idx_attendance_records_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_records_user_date ON public.attendance_records USING btree (user_id, punch_date);


--
-- Name: idx_attendance_rule_members_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_rule_members_rule ON public.attendance_rule_members USING btree (rule_id);


--
-- Name: idx_attendance_rule_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_rule_members_user ON public.attendance_rule_members USING btree (user_id, punch_type);


--
-- Name: idx_business_trips_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_business_trips_flow ON public.business_trips USING btree (flow_id);


--
-- Name: idx_calendar_events_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_project ON public.calendar_events USING btree (project_id, start_at);


--
-- Name: idx_calendar_events_user_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_calendar_events_user_start ON public.calendar_events USING btree (user_id, start_at);


--
-- Name: idx_companies_credit_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_companies_credit_code ON public.companies USING btree (credit_code);


--
-- Name: idx_company_entities_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_company_entities_status ON public.company_entities USING btree (status);


--
-- Name: idx_expense_claims_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expense_claims_flow ON public.expense_claims USING btree (flow_id);


--
-- Name: idx_fund_collab_messages_fund; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fund_collab_messages_fund ON public.fund_collab_messages USING btree (fund_id, created_at);


--
-- Name: idx_fund_collab_resources_fund; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fund_collab_resources_fund ON public.fund_collab_resources USING btree (fund_id, layer);


--
-- Name: idx_fund_transactions_fund; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fund_transactions_fund ON public.fund_transactions USING btree (fund_id, trade_date);


--
-- Name: idx_fund_transactions_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fund_transactions_project ON public.fund_transactions USING btree (project_id, trade_date);


--
-- Name: idx_fund_tx_requests_tx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fund_tx_requests_tx ON public.fund_transaction_requests USING btree (transaction_id, created_at DESC);


--
-- Name: idx_funds_lifecycle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_funds_lifecycle ON public.funds USING btree (lifecycle_stage);


--
-- Name: idx_general_approval_deductions_request; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_general_approval_deductions_request ON public.general_approval_deductions USING btree (request_id, status);


--
-- Name: idx_general_approval_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_general_approval_requests_status ON public.general_approval_requests USING btree (status);


--
-- Name: idx_general_approval_requests_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_general_approval_requests_user ON public.general_approval_requests USING btree (user_id, created_at DESC);


--
-- Name: idx_investment_decision_votes_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investment_decision_votes_date ON public.investment_decision_votes USING btree (vote_date DESC, created_at DESC);


--
-- Name: idx_investment_exit_votes_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investment_exit_votes_date ON public.investment_exit_votes USING btree (vote_date DESC, created_at DESC);


--
-- Name: idx_investment_initiation_votes_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_investment_initiation_votes_date ON public.investment_initiation_votes USING btree (vote_date DESC, created_at DESC);


--
-- Name: idx_leave_quota_deductions_leave; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_deductions_leave ON public.leave_quota_deductions USING btree (leave_id, status);


--
-- Name: idx_leave_quota_logs_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_logs_rule ON public.leave_quota_logs USING btree (rule_id, created_at DESC);


--
-- Name: idx_leave_quota_logs_run; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_logs_run ON public.leave_quota_logs USING btree (run_id, created_at);


--
-- Name: idx_leave_quota_rules_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_rules_type ON public.leave_quota_rules USING btree (leave_type_id);


--
-- Name: idx_leave_quota_rules_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_rules_user ON public.leave_quota_rules USING btree (user_id);


--
-- Name: idx_leave_quota_runs_run_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_quota_runs_run_at ON public.leave_quota_runs USING btree (run_at DESC);


--
-- Name: idx_leave_requests_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_leave_requests_flow ON public.leave_requests USING btree (flow_id);


--
-- Name: idx_mail_invoices_travel_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mail_invoices_travel_order ON public.mail_invoices USING btree (travel_order_id);


--
-- Name: idx_makeup_requests_attendance; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_makeup_requests_attendance ON public.makeup_requests USING btree (attendance_record_id);


--
-- Name: idx_makeup_requests_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_makeup_requests_flow ON public.makeup_requests USING btree (flow_id);


--
-- Name: idx_makeup_requests_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_makeup_requests_user_date ON public.makeup_requests USING btree (user_id, punch_date, punch_type);


--
-- Name: idx_meeting_minutes_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meeting_minutes_status ON public.meeting_minutes USING btree (status, fetched_at DESC);


--
-- Name: idx_oa_chat_messages_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oa_chat_messages_recipient ON public.oa_chat_messages USING btree (recipient_id, kind, created_at DESC);


--
-- Name: idx_oa_chat_messages_sender; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oa_chat_messages_sender ON public.oa_chat_messages USING btree (sender_id, created_at DESC);


--
-- Name: idx_oa_sessions_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oa_sessions_token ON public.oa_sessions USING btree (token);


--
-- Name: idx_oa_sessions_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oa_sessions_user ON public.oa_sessions USING btree (user_id);


--
-- Name: idx_oa_users_supervisor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oa_users_supervisor ON public.oa_users USING btree (supervisor_id);


--
-- Name: idx_operation_logs_actor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_logs_actor ON public.operation_logs USING btree (actor_name, created_at DESC);


--
-- Name: idx_operation_logs_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_logs_created_at ON public.operation_logs USING btree (created_at DESC);


--
-- Name: idx_outside_records_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_outside_records_flow ON public.outside_records USING btree (flow_id);


--
-- Name: idx_project_members_pid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_members_pid ON public.project_members USING btree (project_id);


--
-- Name: idx_projects_fund; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_fund ON public.projects USING btree (fund_id);


--
-- Name: idx_projects_pipeline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_pipeline ON public.projects USING btree (pipeline);


--
-- Name: idx_projects_round; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_projects_round ON public.projects USING btree (round);


--
-- Name: idx_scheduled_task_runs_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scheduled_task_runs_task ON public.scheduled_task_runs USING btree (task_id, started_at DESC);


--
-- Name: idx_scheduled_tasks_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scheduled_tasks_due ON public.scheduled_tasks USING btree (enabled, next_run_at);


--
-- Name: idx_scheduled_tasks_scope_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_scheduled_tasks_scope_owner ON public.scheduled_tasks USING btree (scope, owner_id, created_at);


--
-- Name: idx_seal_requests_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_seal_requests_created ON public.seal_requests USING btree (created_at DESC);


--
-- Name: idx_seal_requests_flow; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_seal_requests_flow ON public.seal_requests USING btree (flow_id);


--
-- Name: idx_seal_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_seal_requests_status ON public.seal_requests USING btree (status);


--
-- Name: idx_seal_requests_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_seal_requests_user ON public.seal_requests USING btree (user_id);


--
-- Name: idx_task_events_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_events_created ON public.task_events USING btree (created_at DESC);


--
-- Name: idx_task_events_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_events_type ON public.task_events USING btree (event_type, created_at DESC);


--
-- Name: idx_travel_orders_auto_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_travel_orders_auto_invoice ON public.travel_orders USING btree (auto_invoice, status);


--
-- Name: idx_travel_orders_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_travel_orders_category ON public.travel_orders USING btree (category, created_at DESC);


--
-- Name: idx_travel_orders_external; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_travel_orders_external ON public.travel_orders USING btree (vendor, external_order_id);


--
-- Name: idx_travel_orders_invoice; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_travel_orders_invoice ON public.travel_orders USING btree (invoice_id);


--
-- Name: idx_travel_orders_payment_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_travel_orders_payment_token ON public.travel_orders USING btree (payment_token) WHERE (payment_token IS NOT NULL);


--
-- Name: idx_travel_orders_user_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_travel_orders_user_date ON public.travel_orders USING btree (user_id, created_at DESC);


--
-- Name: idx_user_group_members_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_group_members_user ON public.user_group_members USING btree (user_id);


--
-- Name: idx_weekly_reports_user_week; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_weekly_reports_user_week ON public.weekly_reports USING btree (user_id, week_start DESC);


--
-- Name: idx_weekly_reports_user_week_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_weekly_reports_user_week_order ON public.weekly_reports USING btree (user_id, week_start DESC, sort_order, created_at);


--
-- Name: investor_cashflows_fund_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investor_cashflows_fund_idx ON public.investor_cashflows USING btree (fund_id, trade_date DESC);


--
-- Name: investor_cashflows_investor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investor_cashflows_investor_idx ON public.investor_cashflows USING btree (investor_id, trade_date DESC);


--
-- Name: investor_cashflows_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investor_cashflows_type_idx ON public.investor_cashflows USING btree (flow_type, trade_date DESC);


--
-- Name: investors_created_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investors_created_idx ON public.investors USING btree (created_at DESC);


--
-- Name: investors_employee_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investors_employee_idx ON public.investors USING btree (investor_type, user_id) WHERE (investor_type = '员工跟投'::text);


--
-- Name: investors_name_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX investors_name_uniq ON public.investors USING btree (lower(name));


--
-- Name: investors_type_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX investors_type_idx ON public.investors USING btree (investor_type, status);


--
-- Name: investors_user_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX investors_user_uniq ON public.investors USING btree (user_id) WHERE (user_id IS NOT NULL);


--
-- Name: kb_entries_category_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kb_entries_category_idx ON public.kb_entries USING btree (category);


--
-- Name: kb_entries_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kb_entries_status_idx ON public.kb_entries USING btree (status);


--
-- Name: kb_entry_files_entry_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX kb_entry_files_entry_idx ON public.kb_entry_files USING btree (entry_id);


--
-- Name: mail_inv_trip_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_inv_trip_idx ON public.mail_invoices USING btree (trip_id);


--
-- Name: mail_msg_uid_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_msg_uid_idx ON public.mail_messages USING btree (account_id, folder, ext_uid);


--
-- Name: mail_msg_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX mail_msg_user_idx ON public.mail_messages USING btree (user_id, sent_at DESC);


--
-- Name: mail_task_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX mail_task_uniq ON public.mail_tasks USING btree (type, related_id);


--
-- Name: ops_members_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_members_user_idx ON public.ops_members USING btree (user_id);


--
-- Name: ops_messages_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_messages_project_idx ON public.ops_messages USING btree (project_id, created_at);


--
-- Name: ops_projects_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_projects_status_idx ON public.ops_projects USING btree (status, last_active_at DESC);


--
-- Name: ops_resources_project_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ops_resources_project_idx ON public.ops_resources USING btree (project_id, created_at);


--
-- Name: project_collab_messages_project_time_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_collab_messages_project_time_idx ON public.project_collab_messages USING btree (project_id, created_at);


--
-- Name: project_resources_project_layer_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_resources_project_layer_idx ON public.project_resources USING btree (project_id, layer, created_at);


--
-- Name: project_vote_members_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX project_vote_members_user_idx ON public.project_vote_members USING btree (user_id, decision);


--
-- Name: scientist_profiles_track_name_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX scientist_profiles_track_name_key ON public.scientist_profiles USING btree (track_id, lower(name));


--
-- Name: scientist_profiles_track_openalex_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX scientist_profiles_track_openalex_key ON public.scientist_profiles USING btree (track_id, openalex_id) WHERE (openalex_id IS NOT NULL);


--
-- Name: scientist_profiles_track_score_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX scientist_profiles_track_score_idx ON public.scientist_profiles USING btree (track_id, score DESC);


--
-- Name: team_poll_options_poll_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX team_poll_options_poll_idx ON public.team_poll_options USING btree (poll_id, sort_order);


--
-- Name: team_poll_votes_poll_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX team_poll_votes_poll_idx ON public.team_poll_votes USING btree (poll_id, user_id);


--
-- Name: team_polls_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX team_polls_status_idx ON public.team_polls USING btree (status, created_at DESC);


--
-- Name: uq_fund_tx_requests_pending; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_fund_tx_requests_pending ON public.fund_transaction_requests USING btree (transaction_id) WHERE (status = 'pending'::text);


--
-- Name: weekly_reports_auto_kind_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX weekly_reports_auto_kind_idx ON public.weekly_reports USING btree (project_id, auto_kind) WHERE (auto_kind IS NOT NULL);


--
-- Name: oa_users trg_remove_user_from_groups_on_disable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_remove_user_from_groups_on_disable AFTER UPDATE OF status ON public.oa_users FOR EACH ROW EXECUTE FUNCTION public.remove_user_from_groups_on_disable();


--
-- Name: ai_agents ai_agents_model_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ai_agents
    ADD CONSTRAINT ai_agents_model_id_fkey FOREIGN KEY (model_id) REFERENCES public.ai_models(id) ON DELETE SET NULL;


--
-- Name: approval_flows approval_flows_user_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_flows
    ADD CONSTRAINT approval_flows_user_group_id_fkey FOREIGN KEY (user_group_id) REFERENCES public.user_groups(id) ON DELETE SET NULL;


--
-- Name: approval_records approval_records_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.approval_records
    ADD CONSTRAINT approval_records_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: assistant_files assistant_files_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_files
    ADD CONSTRAINT assistant_files_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.assistant_topics(id) ON DELETE CASCADE;


--
-- Name: assistant_files assistant_files_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_files
    ADD CONSTRAINT assistant_files_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: assistant_memory assistant_memory_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_memory
    ADD CONSTRAINT assistant_memory_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: assistant_messages assistant_messages_topic_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_messages
    ADD CONSTRAINT assistant_messages_topic_id_fkey FOREIGN KEY (topic_id) REFERENCES public.assistant_topics(id) ON DELETE CASCADE;


--
-- Name: assistant_messages assistant_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_messages
    ADD CONSTRAINT assistant_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: assistant_skills assistant_skills_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_skills
    ADD CONSTRAINT assistant_skills_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: assistant_topics assistant_topics_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assistant_topics
    ADD CONSTRAINT assistant_topics_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: attachments attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: attendance_exempt_groups attendance_exempt_groups_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_exempt_groups
    ADD CONSTRAINT attendance_exempt_groups_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.user_groups(id) ON DELETE CASCADE;


--
-- Name: attendance_exempt_users attendance_exempt_users_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_exempt_users
    ADD CONSTRAINT attendance_exempt_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: attendance_monthly_summaries attendance_monthly_summaries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_monthly_summaries
    ADD CONSTRAINT attendance_monthly_summaries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: attendance_records attendance_records_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.attendance_rules(id) ON DELETE SET NULL;


--
-- Name: attendance_records attendance_records_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: attendance_rule_members attendance_rule_members_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rule_members
    ADD CONSTRAINT attendance_rule_members_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.attendance_rules(id) ON DELETE CASCADE;


--
-- Name: attendance_rule_members attendance_rule_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_rule_members
    ADD CONSTRAINT attendance_rule_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: business_trips business_trips_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: business_trips business_trips_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: business_trips business_trips_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: business_trips business_trips_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: business_trips business_trips_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.business_trips
    ADD CONSTRAINT business_trips_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: calendar_events calendar_events_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: calendar_events calendar_events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_events
    ADD CONSTRAINT calendar_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: calendar_reminder_logs calendar_reminder_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calendar_reminder_logs
    ADD CONSTRAINT calendar_reminder_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: companies companies_track_l1_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_track_l1_fkey FOREIGN KEY (track_l1) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: companies companies_track_l2_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_track_l2_fkey FOREIGN KEY (track_l2) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: companies companies_track_l3_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_track_l3_fkey FOREIGN KEY (track_l3) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_business_trip_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_business_trip_id_fkey FOREIGN KEY (business_trip_id) REFERENCES public.business_trips(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_company_entity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_company_entity_id_fkey FOREIGN KEY (company_entity_id) REFERENCES public.company_entities(id);


--
-- Name: expense_claims expense_claims_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: expense_claims expense_claims_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_claims
    ADD CONSTRAINT expense_claims_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: expense_items expense_items_claim_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_items
    ADD CONSTRAINT expense_items_claim_id_fkey FOREIGN KEY (claim_id) REFERENCES public.expense_claims(id) ON DELETE CASCADE;


--
-- Name: frontier_items frontier_items_scan_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_items
    ADD CONSTRAINT frontier_items_scan_run_id_fkey FOREIGN KEY (scan_run_id) REFERENCES public.frontier_scan_runs(id) ON DELETE SET NULL;


--
-- Name: frontier_items frontier_items_source_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.frontier_items
    ADD CONSTRAINT frontier_items_source_id_fkey FOREIGN KEY (source_id) REFERENCES public.frontier_sources(id) ON DELETE SET NULL;


--
-- Name: fund_collab_agents fund_collab_agents_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_agents
    ADD CONSTRAINT fund_collab_agents_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: fund_collab_members fund_collab_members_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_members
    ADD CONSTRAINT fund_collab_members_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: fund_collab_members fund_collab_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_members
    ADD CONSTRAINT fund_collab_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: fund_collab_messages fund_collab_messages_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_messages
    ADD CONSTRAINT fund_collab_messages_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: fund_collab_messages fund_collab_messages_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_messages
    ADD CONSTRAINT fund_collab_messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: fund_collab_resources fund_collab_resources_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_resources
    ADD CONSTRAINT fund_collab_resources_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: fund_collab_resources fund_collab_resources_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_resources
    ADD CONSTRAINT fund_collab_resources_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: fund_collab_resources fund_collab_resources_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_collab_resources
    ADD CONSTRAINT fund_collab_resources_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: fund_investor_positions fund_investor_positions_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_investor_positions
    ADD CONSTRAINT fund_investor_positions_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: fund_investor_positions fund_investor_positions_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_investor_positions
    ADD CONSTRAINT fund_investor_positions_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: fund_transaction_requests fund_transaction_requests_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transaction_requests
    ADD CONSTRAINT fund_transaction_requests_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: fund_transaction_requests fund_transaction_requests_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transaction_requests
    ADD CONSTRAINT fund_transaction_requests_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.fund_transactions(id) ON DELETE SET NULL;


--
-- Name: fund_transaction_requests fund_transaction_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transaction_requests
    ADD CONSTRAINT fund_transaction_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: fund_transactions fund_transactions_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transactions
    ADD CONSTRAINT fund_transactions_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: fund_transactions fund_transactions_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transactions
    ADD CONSTRAINT fund_transactions_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE RESTRICT;


--
-- Name: fund_transactions fund_transactions_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transactions
    ADD CONSTRAINT fund_transactions_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE RESTRICT;


--
-- Name: fund_transactions fund_transactions_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fund_transactions
    ADD CONSTRAINT fund_transactions_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: general_approval_deductions general_approval_deductions_request_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_deductions
    ADD CONSTRAINT general_approval_deductions_request_id_fkey FOREIGN KEY (request_id) REFERENCES public.general_approval_requests(id) ON DELETE CASCADE;


--
-- Name: general_approval_requests general_approval_requests_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_requests
    ADD CONSTRAINT general_approval_requests_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: general_approval_requests general_approval_requests_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_requests
    ADD CONSTRAINT general_approval_requests_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: general_approval_requests general_approval_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.general_approval_requests
    ADD CONSTRAINT general_approval_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: industry_tracks industry_tracks_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.industry_tracks
    ADD CONSTRAINT industry_tracks_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.industry_tracks(id) ON DELETE CASCADE;


--
-- Name: investor_cashflows investor_cashflows_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_cashflows
    ADD CONSTRAINT investor_cashflows_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: investor_cashflows investor_cashflows_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_cashflows
    ADD CONSTRAINT investor_cashflows_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE CASCADE;


--
-- Name: investor_cashflows investor_cashflows_investor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investor_cashflows
    ADD CONSTRAINT investor_cashflows_investor_id_fkey FOREIGN KEY (investor_id) REFERENCES public.investors(id) ON DELETE CASCADE;


--
-- Name: investors investors_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investors
    ADD CONSTRAINT investors_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: investors investors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.investors
    ADD CONSTRAINT investors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: kb_entry_files kb_entry_files_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kb_entry_files
    ADD CONSTRAINT kb_entry_files_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.kb_entries(id) ON DELETE CASCADE;


--
-- Name: leave_allocations leave_allocations_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_allocations
    ADD CONSTRAINT leave_allocations_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id) ON DELETE CASCADE;


--
-- Name: leave_allocations leave_allocations_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_allocations
    ADD CONSTRAINT leave_allocations_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: leave_allocations leave_allocations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_allocations
    ADD CONSTRAINT leave_allocations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: leave_quota_deductions leave_quota_deductions_leave_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_deductions
    ADD CONSTRAINT leave_quota_deductions_leave_id_fkey FOREIGN KEY (leave_id) REFERENCES public.leave_requests(id) ON DELETE CASCADE;


--
-- Name: leave_quota_deductions leave_quota_deductions_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_deductions
    ADD CONSTRAINT leave_quota_deductions_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.leave_quota_rules(id) ON DELETE CASCADE;


--
-- Name: leave_quota_logs leave_quota_logs_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_logs
    ADD CONSTRAINT leave_quota_logs_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.leave_quota_rules(id) ON DELETE SET NULL;


--
-- Name: leave_quota_logs leave_quota_logs_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_logs
    ADD CONSTRAINT leave_quota_logs_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.leave_quota_runs(id) ON DELETE CASCADE;


--
-- Name: leave_quota_reset_rules leave_quota_reset_rules_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_reset_rules
    ADD CONSTRAINT leave_quota_reset_rules_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id) ON DELETE CASCADE;


--
-- Name: leave_quota_rules leave_quota_rules_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_rules
    ADD CONSTRAINT leave_quota_rules_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: leave_quota_rules leave_quota_rules_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_rules
    ADD CONSTRAINT leave_quota_rules_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id) ON DELETE CASCADE;


--
-- Name: leave_quota_rules leave_quota_rules_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_quota_rules
    ADD CONSTRAINT leave_quota_rules_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: leave_requests leave_requests_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: leave_requests leave_requests_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: leave_requests leave_requests_leave_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_leave_type_id_fkey FOREIGN KEY (leave_type_id) REFERENCES public.leave_types(id);


--
-- Name: leave_requests leave_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.leave_requests
    ADD CONSTRAINT leave_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: mail_invoices mail_invoices_travel_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mail_invoices
    ADD CONSTRAINT mail_invoices_travel_order_id_fkey FOREIGN KEY (travel_order_id) REFERENCES public.travel_orders(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_attendance_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_attendance_record_id_fkey FOREIGN KEY (attendance_record_id) REFERENCES public.attendance_records(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_attendance_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_attendance_rule_id_fkey FOREIGN KEY (attendance_rule_id) REFERENCES public.attendance_rules(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: makeup_requests makeup_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.makeup_requests
    ADD CONSTRAINT makeup_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: meeting_minutes meeting_minutes_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_minutes
    ADD CONSTRAINT meeting_minutes_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.calendar_events(id) ON DELETE CASCADE;


--
-- Name: oa_chat_messages oa_chat_messages_recipient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_chat_messages
    ADD CONSTRAINT oa_chat_messages_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: oa_chat_messages oa_chat_messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_chat_messages
    ADD CONSTRAINT oa_chat_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: oa_sessions oa_sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_sessions
    ADD CONSTRAINT oa_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: oa_users oa_users_supervisor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oa_users
    ADD CONSTRAINT oa_users_supervisor_id_fkey FOREIGN KEY (supervisor_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: ops_agents ops_agents_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_agents
    ADD CONSTRAINT ops_agents_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.ops_projects(id) ON DELETE CASCADE;


--
-- Name: ops_members ops_members_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_members
    ADD CONSTRAINT ops_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.ops_projects(id) ON DELETE CASCADE;


--
-- Name: ops_members ops_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_members
    ADD CONSTRAINT ops_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: ops_messages ops_messages_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_messages
    ADD CONSTRAINT ops_messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.ops_projects(id) ON DELETE CASCADE;


--
-- Name: ops_messages ops_messages_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_messages
    ADD CONSTRAINT ops_messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.oa_users(id);


--
-- Name: ops_projects ops_projects_archived_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_projects
    ADD CONSTRAINT ops_projects_archived_by_fkey FOREIGN KEY (archived_by) REFERENCES public.oa_users(id);


--
-- Name: ops_projects ops_projects_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_projects
    ADD CONSTRAINT ops_projects_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id);


--
-- Name: ops_resources ops_resources_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_resources
    ADD CONSTRAINT ops_resources_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.oa_users(id);


--
-- Name: ops_resources ops_resources_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_resources
    ADD CONSTRAINT ops_resources_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.ops_projects(id) ON DELETE CASCADE;


--
-- Name: ops_resources ops_resources_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ops_resources
    ADD CONSTRAINT ops_resources_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.oa_users(id);


--
-- Name: outside_records outside_records_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: outside_records outside_records_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: outside_records outside_records_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: outside_records outside_records_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: outside_records outside_records_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.outside_records
    ADD CONSTRAINT outside_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: project_agents project_agents_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_agents
    ADD CONSTRAINT project_agents_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_attachments project_attachments_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_attachments
    ADD CONSTRAINT project_attachments_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_attachments project_attachments_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_attachments
    ADD CONSTRAINT project_attachments_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: project_collab_messages project_collab_messages_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_collab_messages
    ADD CONSTRAINT project_collab_messages_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_collab_messages project_collab_messages_sender_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_collab_messages
    ADD CONSTRAINT project_collab_messages_sender_user_id_fkey FOREIGN KEY (sender_user_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: project_members project_members_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_members project_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_members
    ADD CONSTRAINT project_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: project_resources project_resources_approved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_resources
    ADD CONSTRAINT project_resources_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: project_resources project_resources_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_resources
    ADD CONSTRAINT project_resources_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: project_resources project_resources_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_resources
    ADD CONSTRAINT project_resources_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: project_vote_members project_vote_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_vote_members
    ADD CONSTRAINT project_vote_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: project_vote_members project_vote_members_vote_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_vote_members
    ADD CONSTRAINT project_vote_members_vote_id_fkey FOREIGN KEY (vote_id) REFERENCES public.project_votes(id) ON DELETE CASCADE;


--
-- Name: project_votes project_votes_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_votes
    ADD CONSTRAINT project_votes_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: project_votes project_votes_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_votes
    ADD CONSTRAINT project_votes_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: project_votes project_votes_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_votes
    ADD CONSTRAINT project_votes_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE CASCADE;


--
-- Name: projects projects_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE;


--
-- Name: projects projects_entry_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_entry_by_fkey FOREIGN KEY (entry_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: projects projects_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: projects projects_track_l1_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_track_l1_fkey FOREIGN KEY (track_l1) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: projects projects_track_l2_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_track_l2_fkey FOREIGN KEY (track_l2) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: projects projects_track_l3_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projects
    ADD CONSTRAINT projects_track_l3_fkey FOREIGN KEY (track_l3) REFERENCES public.industry_tracks(id) ON DELETE SET NULL;


--
-- Name: reminder_logs reminder_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reminder_logs
    ADD CONSTRAINT reminder_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: scientist_profiles scientist_profiles_track_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_profiles
    ADD CONSTRAINT scientist_profiles_track_id_fkey FOREIGN KEY (track_id) REFERENCES public.industry_tracks(id) ON DELETE CASCADE;


--
-- Name: scientist_snapshots scientist_snapshots_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_snapshots
    ADD CONSTRAINT scientist_snapshots_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.scientist_profiles(id) ON DELETE CASCADE;


--
-- Name: scientist_tracks scientist_tracks_track_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.scientist_tracks
    ADD CONSTRAINT scientist_tracks_track_id_fkey FOREIGN KEY (track_id) REFERENCES public.industry_tracks(id) ON DELETE CASCADE;


--
-- Name: seal_requests seal_requests_approver_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_approver_id_fkey FOREIGN KEY (approver_id) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: seal_requests seal_requests_flow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_flow_id_fkey FOREIGN KEY (flow_id) REFERENCES public.approval_flows(id) ON DELETE SET NULL;


--
-- Name: seal_requests seal_requests_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: seal_requests seal_requests_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: seal_requests seal_requests_seal_type_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_seal_type_id_fkey FOREIGN KEY (seal_type_id) REFERENCES public.seal_types(id);


--
-- Name: seal_requests seal_requests_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seal_requests
    ADD CONSTRAINT seal_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: team_poll_options team_poll_options_poll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_options
    ADD CONSTRAINT team_poll_options_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.team_polls(id) ON DELETE CASCADE;


--
-- Name: team_poll_votes team_poll_votes_option_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_votes
    ADD CONSTRAINT team_poll_votes_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.team_poll_options(id) ON DELETE CASCADE;


--
-- Name: team_poll_votes team_poll_votes_poll_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_votes
    ADD CONSTRAINT team_poll_votes_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.team_polls(id) ON DELETE CASCADE;


--
-- Name: team_poll_votes team_poll_votes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_poll_votes
    ADD CONSTRAINT team_poll_votes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: team_polls team_polls_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.team_polls
    ADD CONSTRAINT team_polls_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.oa_users(id) ON DELETE SET NULL;


--
-- Name: travel_orders travel_orders_business_trip_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_orders
    ADD CONSTRAINT travel_orders_business_trip_id_fkey FOREIGN KEY (business_trip_id) REFERENCES public.business_trips(id) ON DELETE SET NULL;


--
-- Name: travel_orders travel_orders_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_orders
    ADD CONSTRAINT travel_orders_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.mail_invoices(id) ON DELETE SET NULL;


--
-- Name: travel_orders travel_orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.travel_orders
    ADD CONSTRAINT travel_orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: user_group_members user_group_members_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_group_members
    ADD CONSTRAINT user_group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.user_groups(id) ON DELETE CASCADE;


--
-- Name: user_group_members user_group_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_group_members
    ADD CONSTRAINT user_group_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- Name: weekly_reports weekly_reports_fund_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_fund_id_fkey FOREIGN KEY (fund_id) REFERENCES public.funds(id) ON DELETE SET NULL;


--
-- Name: weekly_reports weekly_reports_meeting_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_meeting_id_fkey FOREIGN KEY (meeting_id) REFERENCES public.weekly_meetings(id) ON DELETE SET NULL;


--
-- Name: weekly_reports weekly_reports_pipeline_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_pipeline_id_fkey FOREIGN KEY (pipeline_id) REFERENCES public.investment_pipelines(id) ON DELETE SET NULL;


--
-- Name: weekly_reports weekly_reports_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projects(id) ON DELETE SET NULL;


--
-- Name: weekly_reports weekly_reports_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.weekly_reports
    ADD CONSTRAINT weekly_reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.oa_users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


-- ---------------------------------------------------------------- 清洁版初始账号
-- 仅保留超级管理员；密码 123456 的 bcrypt 哈希
INSERT INTO public.oa_users (username, password_hash, full_name, role, status)
VALUES ('admin', '$2a$10$nlWGr5NDjeH.sxPDeG2uOOiLmRuHS7W/gYWYxmDTOj7vka.8k1.Ja', '超级管理员', 'super_admin', 'active')
ON CONFLICT (username) DO UPDATE SET
  password_hash = EXCLUDED.password_hash,
  full_name = EXCLUDED.full_name,
  role = 'super_admin',
  status = 'active';
SET search_path TO public;
-- v83 相关记忆
-- v83：个人助理 / 项目协同 / 基金协同 / 运营协同的“相关记忆”
-- 记忆按业务实体和资源池隔离；项目创建者（或管理员）拥有修改、删除权限。
CREATE TABLE IF NOT EXISTS public.related_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('assistant_topic', 'project', 'fund', 'ops')),
  owner_id uuid NOT NULL,
  pool text NOT NULL DEFAULT 'cloud' CHECK (pool IN ('cloud', 'kb', 'project', 'fund', 'upload', 'archive', 'artifact')),
  content text NOT NULL,
  created_by uuid NOT NULL REFERENCES public.oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS related_memories_owner_idx
  ON public.related_memories(scope, owner_id, pool, created_at DESC);
CREATE INDEX IF NOT EXISTS related_memories_creator_idx
  ON public.related_memories(created_by);