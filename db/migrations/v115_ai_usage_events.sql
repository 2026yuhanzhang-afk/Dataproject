-- v115：AI 用量明细。每次 Agent / 个人助理 / 对话登记调用 Harness 或基模都记一行，
-- Token 统计页面全部从这里汇总（基线的 ai_token_usage 从未写入，按账号的分布原先是按随机种子摊派出来的，已废弃）。
CREATE TABLE IF NOT EXISTS ai_usage_events (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  day date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Shanghai')::date),  -- 按北京时间归日
  user_id uuid,
  user_name text NOT NULL DEFAULT '',
  agent text NOT NULL DEFAULT '',
  engine text NOT NULL DEFAULT '',            -- harness / model
  model text NOT NULL DEFAULT '',
  place_type text NOT NULL DEFAULT '',        -- project / assistant / guide / sysadmin / other
  place_key text NOT NULL DEFAULT '',
  place_label text NOT NULL DEFAULT '',
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  reasoning_tokens integer NOT NULL DEFAULT 0,
  usage_source text NOT NULL DEFAULT 'none',  -- provider：接口/Harness 会话日志如实上报；none：没拿到用量（只计次数）
  duration_ms integer,
  ok boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'live',        -- live：实时记录；backfill：从 Harness 历史会话补导
  source_ref text                             -- 补导时的会话文件，防重复
);
CREATE INDEX IF NOT EXISTS ai_usage_events_day ON ai_usage_events (day);
CREATE INDEX IF NOT EXISTS ai_usage_events_user ON ai_usage_events (user_id, day);
CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_events_ref ON ai_usage_events (source_ref) WHERE source_ref IS NOT NULL;
COMMENT ON TABLE ai_usage_events IS 'AI 调用用量明细（Token 统计页数据源）';
