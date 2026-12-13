-- v108 首页“综合运营工作台”实时口径
-- 工作台的数字全部在请求时从业务表计算：
--   · 合同回款：导入时的已回款 / 可回款 / 待回款 + 之后系统登记的逐笔回款（回款先冲减可回款，再冲减待回款）
--   · 人员业绩：按“人员 × 项目”的分配比例 × 项目当年确认收入实时计算，收入变化后业绩随之变化
--   · 费用：项目费用（project_financials.expense）+ 公司内部费用（internal_expenses）

-- 1) 合同实时余额 ----------------------------------------------------------------
CREATE OR REPLACE VIEW qy_contract_balance AS
SELECT c.id AS contract_id, c.project_id, c.amount, c.ledger_years, c.status,
       COALESCE(r.paid, 0) AS receipts,
       c.paid_imported + COALESCE(r.paid, 0) AS paid,
       GREATEST(c.receivable_amount - COALESCE(r.paid, 0), 0) AS receivable,
       GREATEST(c.pending_amount - GREATEST(COALESCE(r.paid, 0) - c.receivable_amount, 0), 0) AS pending
  FROM contracts c
  LEFT JOIN (SELECT contract_id, SUM(amount) AS paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
 WHERE c.status <> '已作废';
COMMENT ON VIEW qy_contract_balance IS '合同实时余额：已回款 = 导入累计 + 逐笔回款；逐笔回款先冲减可回款再冲减待回款';

-- 2) 人员 × 项目业绩分配比例 -------------------------------------------------------
CREATE TABLE IF NOT EXISTS person_project_shares (
  year integer NOT NULL,
  person_name text NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  m_ratio numeric(12,8) DEFAULT 0 NOT NULL,
  c_ratio numeric(12,8) DEFAULT 0 NOT NULL,
  source text DEFAULT '' NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (year, person_name, project_id)
);
COMMENT ON TABLE person_project_shares IS '人员在项目当年收入中的分配比例（M=管理业绩，C=顾问业绩）；业绩 = Σ 比例 × 项目当年确认收入。敏感，仅管理层可见';

-- 由已导入的业绩明细回填比例（projTotal 即导入时项目当年收入）
INSERT INTO person_project_shares (year, person_name, project_id, m_ratio, c_ratio, source)
SELECT pp.year, pp.person_name, p.id,
       SUM(COALESCE((x->>'m')::numeric, 0) / NULLIF((x->>'projTotal')::numeric, 0)),
       SUM(COALESCE((x->>'c')::numeric, 0) / NULLIF((x->>'projTotal')::numeric, 0)),
       '综合运营工作台'
  FROM person_performance pp
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(pp.detail->'allocDetail', '[]'::jsonb)) x
  JOIN projects p ON p.project_code = x->>'code'
 WHERE COALESCE((x->>'projTotal')::numeric, 0) <> 0
 GROUP BY pp.year, pp.person_name, p.id
ON CONFLICT (year, person_name, project_id) DO UPDATE SET m_ratio = EXCLUDED.m_ratio, c_ratio = EXCLUDED.c_ratio, updated_at = now();

-- 3) 公司内部费用（不归属项目） ---------------------------------------------------
CREATE TABLE IF NOT EXISTS internal_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year integer NOT NULL,
  month integer CHECK (month BETWEEN 1 AND 12),
  category text DEFAULT '' NOT NULL,
  amount numeric(18,2) NOT NULL,
  source text DEFAULT '' NOT NULL,
  note text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS internal_expenses_year_idx ON internal_expenses(year);
COMMENT ON TABLE internal_expenses IS '不归属项目的公司内部费用；工作台费用 = 项目费用 + 内部费用';

INSERT INTO internal_expenses (year, category, amount, source, note)
SELECT s.year, '内部费用（导入合计）', (s.kpis->>'expenseInternal')::numeric, '综合运营工作台', '导入时的当年内部费用合计'
  FROM biz_year_summary s
 WHERE COALESCE((s.kpis->>'expenseInternal')::numeric, 0) <> 0
   AND NOT EXISTS (SELECT 1 FROM internal_expenses e WHERE e.year = s.year AND e.source = '综合运营工作台');
