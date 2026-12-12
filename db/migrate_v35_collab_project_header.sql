-- 项目协同标题：公司资料、轮次与融资信息、阶段时间节点
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS main_business text;

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS round text,
  ADD COLUMN IF NOT EXISTS pre_money_valuation numeric(18, 2),
  ADD COLUMN IF NOT EXISTS financing_amount numeric(18, 2),
  ADD COLUMN IF NOT EXISTS stage_timeline jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_projects_round ON projects(round);

-- 为已有公司补一个主营业务描述，后续可在公司档案中改写
WITH company_business AS (
  SELECT c.id,
    concat_ws('、', NULLIF(t3.name, ''), NULLIF(t2.name, ''), NULLIF(t1.name, '')) AS track_text
  FROM companies c
  LEFT JOIN industry_tracks t1 ON t1.id = c.track_l1
  LEFT JOIN industry_tracks t2 ON t2.id = c.track_l2
  LEFT JOIN industry_tracks t3 ON t3.id = c.track_l3
)
UPDATE companies c
SET main_business = COALESCE(
  NULLIF(c.main_business, ''),
  NULLIF(company_business.track_text, '') || '相关技术研发、产品化与产业化'
)
FROM company_business
WHERE company_business.id = c.id;

-- 已存在项目的储备时间回填到阶段时间线（只在缺失时写入）
UPDATE projects
SET stage_timeline = jsonb_build_object(
  'reserve_at',
  COALESCE(entry_at::timestamptz, created_at)
)
WHERE stage_timeline IS NULL OR stage_timeline = '{}'::jsonb;
