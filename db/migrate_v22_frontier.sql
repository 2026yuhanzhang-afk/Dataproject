BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS frontier_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  type text NOT NULL DEFAULT 'website',
  url text,
  account_name text,
  priority integer NOT NULL DEFAULT 50,
  enabled boolean NOT NULL DEFAULT true,
  note text,
  last_status text,
  last_error text,
  last_scan_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
DROP INDEX IF EXISTS frontier_sources_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS frontier_sources_name_type_key ON frontier_sources (name, type);
CREATE INDEX IF NOT EXISTS frontier_sources_enabled_idx ON frontier_sources (enabled, priority DESC);

CREATE TABLE IF NOT EXISTS frontier_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  field text NOT NULL,
  keyword text NOT NULL,
  weight integer NOT NULL DEFAULT 5,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS frontier_keywords_field_keyword_key ON frontier_keywords (field, keyword);
CREATE INDEX IF NOT EXISTS frontier_keywords_field_idx ON frontier_keywords (field, weight DESC);

CREATE TABLE IF NOT EXISTS frontier_scan_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL DEFAULT 'manual',
  status text NOT NULL DEFAULT 'running',
  source_count integer NOT NULL DEFAULT 0,
  fetched_count integer NOT NULL DEFAULT 0,
  new_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS frontier_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  url text NOT NULL,
  summary text,
  source_name text,
  source_id uuid REFERENCES frontier_sources(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'breakthrough',
  field text,
  keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  rank_score integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  scan_run_id uuid REFERENCES frontier_scan_runs(id) ON DELETE SET NULL,
  dedupe_key text NOT NULL UNIQUE,
  title_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE frontier_items ADD COLUMN IF NOT EXISTS title_key text;
CREATE UNIQUE INDEX IF NOT EXISTS frontier_items_title_key_key ON frontier_items (title_key) WHERE title_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS frontier_items_category_idx ON frontier_items (category, published_at DESC);
CREATE INDEX IF NOT EXISTS frontier_items_fetched_idx ON frontier_items (fetched_at DESC);
CREATE INDEX IF NOT EXISTS frontier_items_field_idx ON frontier_items (field);

CREATE TABLE IF NOT EXISTS frontier_config (
  id integer PRIMARY KEY DEFAULT 1,
  schedule_time text NOT NULL DEFAULT '05:00',
  agent_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO frontier_config (id, schedule_time, agent_enabled)
VALUES (1, '05:00', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO frontier_sources (name, type, url, account_name, priority, note) VALUES
  ('36氪', 'rss', 'https://36kr.com/feed', NULL, 90, '创投与科技商业资讯'),
  ('量子位', 'rss', 'https://www.qbitai.com/feed', NULL, 88, 'AI 与前沿科技'),
  ('机器之心', 'rss', 'https://www.jiqizhixin.com/rss', NULL, 85, '人工智能技术动态'),
  ('投资界', 'website', 'https://www.pedaily.cn/', NULL, 82, '一级市场融资与退出'),
  ('动脉网', 'website', 'https://www.vbdata.cn/', NULL, 78, '医疗健康产业动态'),
  ('科创板日报', 'website', 'https://www.chinastarmarket.cn/', NULL, 75, '科创板与 IPO 动态'),
  ('创业邦', 'website', 'https://www.cyzone.cn/', NULL, 74, '创业公司与早期融资'),
  ('铅笔道', 'website', 'https://www.pencilnews.cn/', NULL, 72, '新经济创业项目'),
  ('钛媒体', 'website', 'https://www.tmtpost.com/', NULL, 70, '科技商业与产业动态'),
  ('36氪', 'wechat', NULL, '36氪', 70, '微信公众号，需授权抓取或填入可访问链接'),
  ('投资界', 'wechat', NULL, '投资界', 66, '微信公众号，需授权抓取或填入可访问链接'),
  ('机器之心', 'wechat', NULL, '机器之心', 64, '微信公众号，需授权抓取或填入可访问链接'),
  ('量子位', 'wechat', NULL, '量子位', 62, '微信公众号，需授权抓取或填入可访问链接')
ON CONFLICT (name, type) DO NOTHING;

INSERT INTO frontier_keywords (field, keyword, weight) VALUES
  ('人工智能', '人工智能', 7),
  ('人工智能', '大模型', 8),
  ('人工智能', '具身智能', 8),
  ('人工智能', '多模态', 7),
  ('人工智能', 'AI Agent', 7),
  ('人工智能', '算力', 6),
  ('人工智能', '机器人', 5),
  ('量子科技', '量子计算', 9),
  ('量子科技', '量子通信', 8),
  ('量子科技', '量子传感', 8),
  ('量子科技', '超导量子', 8),
  ('光电半导体', '半导体', 7),
  ('光电半导体', '芯片', 7),
  ('光电半导体', '光模块', 7),
  ('光电半导体', '硅光', 8),
  ('光电半导体', '存算一体', 8),
  ('光电半导体', '先进封装', 7),
  ('新能源', '固态电池', 8),
  ('新能源', '储能', 8),
  ('新能源', '氢能', 8),
  ('新能源', '钙钛矿', 8),
  ('新能源', '光伏', 7),
  ('生物医药', '创新药', 8),
  ('生物医药', '细胞治疗', 8),
  ('生物医药', '基因治疗', 8),
  ('生物医药', '手术机器人', 8),
  ('生物医药', '医疗器械', 6),
  ('新材料', '高温合金', 8),
  ('新材料', '半导体材料', 8),
  ('新材料', '固态电解质', 8),
  ('新材料', '碳纤维', 8),
  ('航空航天', '商业航天', 8),
  ('航空航天', '可回收火箭', 9),
  ('航空航天', '卫星互联网', 8),
  ('航空航天', '低轨卫星', 8),
  ('脑机接口', '脑机接口', 10),
  ('脑机接口', '柔性电极', 8),
  ('脑机接口', '神经调控', 8),
  ('脑机接口', '脑电', 7),
  ('资本市场', '融资', 6),
  ('资本市场', 'IPO', 8),
  ('资本市场', '上市', 8),
  ('资本市场', '并购', 6),
  ('资本市场', '天使轮', 8),
  ('资本市场', 'Pre-A', 8),
  ('资本市场', 'A轮', 8),
  ('资本市场', 'B轮', 8),
  ('资本市场', 'C轮', 8),
  ('资本市场', '估值', 6),
  ('创业项目', '创业', 6),
  ('创业项目', '新公司', 7),
  ('创业项目', '首发', 6),
  ('创业项目', '孵化', 7),
  ('政策与行业', '政策', 6),
  ('政策与行业', '监管', 6),
  ('政策与行业', '规划', 6)
ON CONFLICT (field, keyword) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = '前沿追踪Agent') THEN
    INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, note)
    VALUES (
      '前沿追踪Agent',
      '一级市场前沿扫描',
      'DeepSeek V4.1 Flash（主力）',
      'RSS / 网页抓取 / 关键词分类 / 每日简报',
      'web.fetch, web.search, frontier.scan, frontier.classify',
      true,
      'active',
      '专属前沿追踪 Agent；每日 05:00 自动扫描关注门户与关键词，只入库标题和原文链接，重要线索进入前沿跟踪页'
    );
  END IF;
END $$;

COMMIT;
