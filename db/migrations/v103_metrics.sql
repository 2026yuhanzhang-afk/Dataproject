-- v103 看板：指标只在一处定义（metric_defs），每日快照（metric_snapshots）
-- value_sql 返回单行 value 列；detail_sql 返回明细行（下钻）。两者都在只读事务中执行。

CREATE TABLE IF NOT EXISTS metric_defs (
  code text PRIMARY KEY,
  title text NOT NULL,
  unit text DEFAULT '' NOT NULL,
  value_sql text NOT NULL,
  detail_sql text NOT NULL,
  definition text NOT NULL,
  owner text DEFAULT '' NOT NULL,
  visible_roles jsonb DEFAULT '[]'::jsonb NOT NULL,
  sort integer DEFAULT 0 NOT NULL,
  enabled boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON COLUMN metric_defs.visible_roles IS '空数组=所有登录用户可见；财务/成本类指标填角色白名单';

CREATE TABLE IF NOT EXISTS metric_snapshots (
  metric_code text NOT NULL REFERENCES metric_defs(code) ON DELETE CASCADE,
  snap_date date NOT NULL,
  value numeric(20,4),
  extra jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY (metric_code, snap_date)
);

INSERT INTO metric_defs (code, title, unit, value_sql, detail_sql, definition, owner, visible_roles, sort) VALUES
('receipts_ytd', '本年回款', '元',
 $q$SELECT COALESCE(SUM(amount),0) AS value FROM receipts WHERE received_date >= date_trunc('year', CURRENT_DATE)$q$,
 $q$SELECT r.received_date AS "到账日期", c.contract_no AS "合同编号", c.title AS "合同名称",
          co.full_name AS "客户", r.installment AS "期次", r.amount AS "金额"
     FROM receipts r JOIN contracts c ON c.id = r.contract_id LEFT JOIN companies co ON co.id = c.company_id
    WHERE r.received_date >= date_trunc('year', CURRENT_DATE)
    ORDER BY r.received_date DESC$q$,
 '本自然年 1 月 1 日至今，回款台账（receipts）到账金额合计。以到账日期为准，不含未到账的开票。',
 '财务', '["finance","management","super_admin"]', 10),
('receivable_open', '应收未回', '元',
 $q$SELECT COALESCE(SUM(c.amount - COALESCE(r.paid,0)),0) AS value
      FROM contracts c LEFT JOIN (SELECT contract_id, SUM(amount) paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
     WHERE c.status <> '已作废'$q$,
 $q$SELECT c.contract_no AS "合同编号", c.title AS "合同名称", co.full_name AS "客户",
          c.amount AS "合同金额", COALESCE(r.paid,0) AS "已回款", c.amount - COALESCE(r.paid,0) AS "未回款"
     FROM contracts c LEFT JOIN companies co ON co.id = c.company_id
     LEFT JOIN (SELECT contract_id, SUM(amount) paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
    WHERE c.status <> '已作废' AND c.amount - COALESCE(r.paid,0) > 0
    ORDER BY 6 DESC$q$,
 '未作废合同的合同金额减去累计回款。按合同口径，不按开票口径。',
 '财务', '["finance","management","super_admin"]', 20),
('projects_active', '在交项目', '个',
 $q$SELECT count(*) AS value FROM projects WHERE biz_line = 'dg' AND stage IN ('诊断','蓝图','实施','验收','运营')$q$,
 $q$SELECT p.name AS "项目", co.full_name AS "客户", p.stage AS "阶段", p.progress AS "进度%",
          p.planned_end AS "计划结束", u.full_name AS "PM"
     FROM projects p LEFT JOIN companies co ON co.id = p.company_id LEFT JOIN oa_users u ON u.id = p.pm_user_id
    WHERE p.biz_line = 'dg' AND p.stage IN ('诊断','蓝图','实施','验收','运营')
    ORDER BY p.planned_end NULLS LAST$q$,
 '数据治理业务线中处于诊断、蓝图、实施、验收、运营五个阶段的项目数。',
 'PM', '[]', 30),
('project_margin', '项目毛利率', '%',
 $q$SELECT CASE WHEN SUM(rev) > 0 THEN ROUND((SUM(rev) - SUM(cost)) / SUM(rev) * 100, 2) ELSE 0 END AS value
      FROM (SELECT p.id, COALESCE((SELECT SUM(amount) FROM contracts c WHERE c.project_id = p.id AND c.status <> '已作废'),0) rev,
                   COALESCE((SELECT SUM(amount) FROM cost_entries e WHERE e.project_id = p.id),0) cost
              FROM projects p WHERE p.biz_line = 'dg') t$q$,
 $q$SELECT p.name AS "项目", t.rev AS "合同收入", t.cost AS "已发生成本", t.rev - t.cost AS "毛利",
          CASE WHEN t.rev > 0 THEN ROUND((t.rev - t.cost) / t.rev * 100, 2) END AS "毛利率%"
     FROM projects p CROSS JOIN LATERAL (
       SELECT COALESCE((SELECT SUM(amount) FROM contracts c WHERE c.project_id = p.id AND c.status <> '已作废'),0) rev,
              COALESCE((SELECT SUM(amount) FROM cost_entries e WHERE e.project_id = p.id),0) cost) t
    WHERE p.biz_line = 'dg' ORDER BY 5 NULLS LAST$q$,
 '数据治理项目合同收入（未作废合同金额）减已发生成本（cost_entries），除以合同收入。雏形期成本来自导入，Q1 接入工时归集后口径更新。',
 '财务', '["finance","management","super_admin"]', 40)
ON CONFLICT (code) DO NOTHING;
