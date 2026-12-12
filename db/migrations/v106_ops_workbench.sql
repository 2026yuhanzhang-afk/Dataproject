-- v106 承接简道云“综合运营工作台”数据：合同/项目补字段，年度损益、人天、业绩、年度汇总
-- 口径来源：工作台 meta.caveats —— 金额单位元；成本缺失记为空（未核算）不按 0 计毛利；
-- 财务按合同编号、人天按项目编号统计，两者通过“关联项目编号”打通。

ALTER TABLE contracts ADD COLUMN IF NOT EXISTS contract_owner text DEFAULT '' NOT NULL;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS contract_type text DEFAULT '' NOT NULL;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS has_po boolean;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS paid_imported numeric(18,2) DEFAULT 0 NOT NULL;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS receivable_amount numeric(18,2) DEFAULT 0 NOT NULL;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS pending_amount numeric(18,2) DEFAULT 0 NOT NULL;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS ledger_years integer[] DEFAULT '{}'::integer[] NOT NULL;
COMMENT ON COLUMN contracts.ledger_years IS '出现在哪些年度的项目台账中；合同类指标按当年台账统计（与工作台口径一致）';
COMMENT ON COLUMN contracts.paid_imported IS '导入时的累计已回款（无逐笔日期）；之后的回款走 receipts，已回款 = paid_imported + SUM(receipts)';
COMMENT ON COLUMN contracts.receivable_amount IS '可回款：已达回款条件未回（导入快照）';
COMMENT ON COLUMN contracts.pending_amount IS '待回款：未到回款条件（导入快照）';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_code text;
CREATE UNIQUE INDEX IF NOT EXISTS projects_project_code_uq ON projects(project_code) WHERE project_code IS NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS region text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS region_owner text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS pm_name text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS members text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS plan_man_days numeric(10,3);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_man_days numeric(10,3);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_end_date date;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS overdue_status text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS overdue_reason text DEFAULT '' NOT NULL;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS cost_rate numeric(8,4);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS note text DEFAULT '' NOT NULL;
COMMENT ON COLUMN projects.pm_name IS 'PM 姓名（账号未建立前保留文本，建账号后关联 pm_user_id）';
COMMENT ON COLUMN projects.overdue_status IS '健康 / 有超期风险 / 已超期 / 已结束';

-- 项目年度损益（财务确认收入口径）
CREATE TABLE IF NOT EXISTS project_financials (
  year integer NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revenue numeric(18,2) DEFAULT 0 NOT NULL,
  cost numeric(18,2),
  expense numeric(18,2) DEFAULT 0 NOT NULL,
  man_days numeric(10,3) DEFAULT 0 NOT NULL,
  priced boolean DEFAULT false NOT NULL,
  source text DEFAULT '' NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (year, project_id)
);
COMMENT ON COLUMN project_financials.cost IS 'NULL = 未核算，不参与毛利率';

-- 人员年度人天去向
CREATE TABLE IF NOT EXISTS person_man_days (
  year integer NOT NULL,
  person_name text NOT NULL,
  total numeric(10,3) DEFAULT 0 NOT NULL,
  plan numeric(10,3),
  fill_rate numeric(8,2),
  categories jsonb DEFAULT '{}'::jsonb NOT NULL,
  departed boolean DEFAULT false NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (year, person_name)
);

-- 人员年度业绩与考核（敏感：仅管理层、超级管理员可见）
CREATE TABLE IF NOT EXISTS person_performance (
  year integer NOT NULL,
  person_name text NOT NULL,
  seq integer,
  salary_weight numeric(8,2),
  target_t1 numeric(18,2),
  target_t2 numeric(18,2),
  actual numeric(18,2),
  achieve_t1 numeric(8,2),
  achieve_t2 numeric(8,2),
  score numeric(8,2),
  detail jsonb DEFAULT '{}'::jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (year, person_name)
);
COMMENT ON TABLE person_performance IS '人员业绩目标/达成/得分；金额单位万元（与工作台一致）；仅 management / super_admin 可读';

-- 年度汇总：年度目标、费用分类、公司级 KPI 快照、口径说明
CREATE TABLE IF NOT EXISTS biz_year_summary (
  year integer PRIMARY KEY,
  targets jsonb DEFAULT '{}'::jsonb NOT NULL,
  expense_categories jsonb DEFAULT '{}'::jsonb NOT NULL,
  kpis jsonb DEFAULT '{}'::jsonb NOT NULL,
  caveats jsonb DEFAULT '[]'::jsonb NOT NULL,
  source text DEFAULT '' NOT NULL,
  generated_at timestamp with time zone,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- 看板指标改为财务口径（原 receipts_ytd / receivable_open / project_margin 依赖逐笔回款日期与合同额，停用）
UPDATE metric_defs SET enabled = false WHERE code IN ('receipts_ytd', 'receivable_open', 'project_margin');

INSERT INTO metric_defs (code, title, unit, value_sql, detail_sql, definition, owner, visible_roles, sort) VALUES
('revenue_year', '本年确认收入', '元',
 $q$SELECT COALESCE(SUM(revenue),0) AS value FROM project_financials WHERE year = EXTRACT(year FROM CURRENT_DATE)::int$q$,
 $q$SELECT p.project_code AS "项目编号", p.name AS "项目", p.pm_name AS "负责人", f.revenue AS "确认收入", f.cost AS "成本", f.man_days AS "人天"
     FROM project_financials f JOIN projects p ON p.id = f.project_id
    WHERE f.year = EXTRACT(year FROM CURRENT_DATE)::int AND f.revenue <> 0 ORDER BY f.revenue DESC$q$,
 '本自然年各项目财务确认收入合计（来源：合同档案 / 交付成本测算清单）。',
 '财务', '["finance","management","super_admin"]', 10),
('gross_rate_year', '本年毛利率（已核算）', '%',
 $q$SELECT CASE WHEN SUM(revenue) > 0 THEN ROUND((SUM(revenue) - SUM(cost)) / SUM(revenue) * 100, 2) ELSE 0 END AS value
      FROM project_financials WHERE year = EXTRACT(year FROM CURRENT_DATE)::int AND priced AND cost IS NOT NULL$q$,
 $q$SELECT p.project_code AS "项目编号", p.name AS "项目", p.pm_name AS "负责人", f.revenue AS "确认收入", f.cost AS "成本",
          f.revenue - f.cost AS "毛利", CASE WHEN f.revenue > 0 THEN ROUND((f.revenue - f.cost) / f.revenue * 100, 2) END AS "毛利率%"
     FROM project_financials f JOIN projects p ON p.id = f.project_id
    WHERE f.year = EXTRACT(year FROM CURRENT_DATE)::int AND f.priced AND f.cost IS NOT NULL ORDER BY 6 DESC$q$,
 '仅在已核算成本的项目子集内计算：(确认收入 − 成本) / 确认收入。成本缺失视为未核算，不按 0 计。',
 '财务', '["finance","management","super_admin"]', 20),
('contract_amount', '合同额', '元',
 $q$SELECT COALESCE(SUM(amount),0) AS value FROM contracts WHERE status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(ledger_years)$q$,
 $q$SELECT c.contract_no AS "合同编号", co.full_name AS "客户", c.contract_owner AS "合同负责人", c.amount AS "合同额",
          c.paid_imported + COALESCE(r.paid,0) AS "已回款", c.receivable_amount AS "可回款", c.pending_amount AS "待回款"
     FROM contracts c LEFT JOIN companies co ON co.id = c.company_id
     LEFT JOIN (SELECT contract_id, SUM(amount) paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
    WHERE c.status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(c.ledger_years) ORDER BY c.amount DESC$q$,
 '当年项目台账内未作废合同的合同金额合计。',
 '财务', '["finance","management","super_admin"]', 30),
('paid_total', '已回款', '元',
 $q$SELECT COALESCE(SUM(c.paid_imported + COALESCE(r.paid,0)),0) AS value FROM contracts c
      LEFT JOIN (SELECT contract_id, SUM(amount) paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
     WHERE c.status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(c.ledger_years)$q$,
 $q$SELECT c.contract_no AS "合同编号", co.full_name AS "客户", c.amount AS "合同额", c.paid_imported AS "导入时已回款",
          COALESCE(r.paid,0) AS "系统登记回款", c.paid_imported + COALESCE(r.paid,0) AS "已回款合计"
     FROM contracts c LEFT JOIN companies co ON co.id = c.company_id
     LEFT JOIN (SELECT contract_id, SUM(amount) paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
    WHERE c.status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(c.ledger_years) AND c.paid_imported + COALESCE(r.paid,0) > 0 ORDER BY 6 DESC$q$,
 '当年台账内合同：导入时累计已回款 + 系统内确认卡片登记的回款。',
 '财务', '["finance","management","super_admin"]', 40),
('receivable_now', '可回款', '元',
 $q$SELECT COALESCE(SUM(receivable_amount),0) AS value FROM contracts WHERE status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(ledger_years)$q$,
 $q$SELECT c.contract_no AS "合同编号", co.full_name AS "客户", c.contract_owner AS "合同负责人", c.amount AS "合同额", c.receivable_amount AS "可回款"
     FROM contracts c LEFT JOIN companies co ON co.id = c.company_id
    WHERE c.status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(c.ledger_years) AND c.receivable_amount > 0 ORDER BY 5 DESC$q$,
 '已达到回款条件但尚未回款的金额（导入快照，催款重点）。',
 '财务', '["finance","management","super_admin"]', 50),
('pending_amount', '待回款', '元',
 $q$SELECT COALESCE(SUM(pending_amount),0) AS value FROM contracts WHERE status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(ledger_years)$q$,
 $q$SELECT c.contract_no AS "合同编号", co.full_name AS "客户", c.amount AS "合同额", c.pending_amount AS "待回款"
     FROM contracts c LEFT JOIN companies co ON co.id = c.company_id
    WHERE c.status <> '已作废' AND EXTRACT(year FROM CURRENT_DATE)::int = ANY(c.ledger_years) AND c.pending_amount > 0 ORDER BY 4 DESC$q$,
 '尚未达到回款条件的合同余额（含未到期）。',
 '财务', '["finance","management","super_admin"]', 60),
('man_days_year', '本年交付人天', '人天',
 $q$SELECT COALESCE(SUM(man_days),0) AS value FROM project_financials WHERE year = EXTRACT(year FROM CURRENT_DATE)::int$q$,
 $q$SELECT p.project_code AS "项目编号", p.name AS "项目", p.pm_name AS "负责人", p.stage AS "阶段", f.man_days AS "人天"
     FROM project_financials f JOIN projects p ON p.id = f.project_id
    WHERE f.year = EXTRACT(year FROM CURRENT_DATE)::int AND f.man_days > 0 ORDER BY f.man_days DESC$q$,
 '本年各项目实际消耗人天合计（来源：周任务执行-全员）。',
 'PM', '[]', 70),
('overdue_projects', '超期 / 风险项目', '个',
 $q$SELECT count(*) AS value FROM projects WHERE overdue_status IN ('已超期','有超期风险') AND stage <> '已结项'$q$,
 $q$SELECT p.project_code AS "项目编号", p.name AS "项目", p.pm_name AS "PM", p.overdue_status AS "预警", p.overdue_reason AS "原因",
          p.plan_man_days AS "计划人天", p.actual_man_days AS "实际人天", p.planned_end AS "计划结束"
     FROM projects p WHERE p.overdue_status IN ('已超期','有超期风险') AND p.stage <> '已结项' ORDER BY p.planned_end NULLS LAST$q$,
 '进行中项目里，超期预警为“已超期”或“有超期风险”（剩余人天大于剩余产能）的数量。',
 'PM', '[]', 80)
ON CONFLICT (code) DO NOTHING;

UPDATE metric_defs SET sort = 90 WHERE code = 'projects_active';
