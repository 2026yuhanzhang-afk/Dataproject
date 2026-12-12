-- v107 品牌改名 + 项目阶段改为 合同前 / 进行中 / 已完成 / 已终结
-- 1) 系统名称：乔天数据治理平台（外观设置里若仍是旧名则替换；用户自定义过的不动）
-- 2) 项目阶段四分法，收款完全（合同已回款 ≥ 合同额）的项目自动转为「已终结」
-- 3) 阶段推进表单、在交/超期指标同步新口径

-- 1) 品牌 ------------------------------------------------------------------
UPDATE appearance_settings
   SET config = jsonb_set(config, '{system_name}', to_jsonb('乔天数据治理平台'::text)), updated_at = now()
 WHERE COALESCE(config->>'system_name', '') IN ('', '投资智能体平台');

-- 2) 阶段 ------------------------------------------------------------------
ALTER TABLE projects ALTER COLUMN stage SET DEFAULT '合同前';

-- 旧值映射（数据治理旧七段 + 投资版旧阶段）
UPDATE projects SET stage = CASE
    WHEN stage IN ('商机', '储备', '尽调', '协议') OR stage IS NULL THEN '合同前'
    WHEN stage IN ('诊断', '蓝图', '实施', '验收', '运营', '投后') THEN '进行中'
    WHEN stage IN ('已结项', '退出', '已退出') THEN '已完成'
    WHEN stage IN ('放弃', '已放弃') THEN '已终结'
    ELSE stage END
 WHERE stage IS NULL OR stage NOT IN ('合同前', '进行中', '已完成', '已终结');

-- 没有任何有效合同、也未完成/终结的项目，属于合同前
UPDATE projects p SET stage = '合同前'
 WHERE p.stage = '进行中'
   AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.project_id = p.id AND c.status <> '已作废');

COMMENT ON COLUMN projects.stage IS '项目阶段：合同前 / 进行中 / 已完成 / 已终结。收款完全的项目由 qy_sync_project_stage 自动转为已终结。';

-- 项目收款汇总：合同额与已回款（已回款 = 导入累计 + 逐笔回款）
CREATE OR REPLACE VIEW qy_project_collection AS
SELECT c.project_id,
       SUM(c.amount) AS contract_amount,
       SUM(c.paid_imported + COALESCE(r.paid, 0)) AS paid_amount
  FROM contracts c
  LEFT JOIN (SELECT contract_id, SUM(amount) AS paid FROM receipts GROUP BY contract_id) r ON r.contract_id = c.id
 WHERE c.status <> '已作废' AND c.project_id IS NOT NULL
 GROUP BY c.project_id;

-- 阶段同步：p_project 为空时全量
--  · 有合同且已回款 ≥ 合同额（容差 0.01 元）→ 已终结，并在 stage_timeline 记下原阶段
--  · 自动终结后又不再收款完全（如撤销回款）→ 恢复原阶段
--  · 合同前的项目有了有效合同 → 进行中
CREATE OR REPLACE FUNCTION qy_sync_project_stage(p_project uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE n integer := 0; k integer;
BEGIN
  UPDATE projects p
     SET stage = '已终结',
         stage_timeline = COALESCE(p.stage_timeline, '{}'::jsonb)
           || jsonb_build_object('已终结', to_char(now() AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD'),
                                 'auto_closed_from', p.stage),
         updated_at = now()
    FROM qy_project_collection q
   WHERE q.project_id = p.id AND (p_project IS NULL OR p.id = p_project)
     AND p.stage <> '已终结' AND q.contract_amount > 0 AND q.paid_amount >= q.contract_amount - 0.01;
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  UPDATE projects p
     SET stage = p.stage_timeline->>'auto_closed_from',
         stage_timeline = p.stage_timeline - 'auto_closed_from' - '已终结',
         updated_at = now()
   WHERE (p_project IS NULL OR p.id = p_project)
     AND p.stage = '已终结' AND p.stage_timeline ? 'auto_closed_from'
     AND NOT EXISTS (SELECT 1 FROM qy_project_collection q
                      WHERE q.project_id = p.id AND q.contract_amount > 0 AND q.paid_amount >= q.contract_amount - 0.01);
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;

  UPDATE projects p SET stage = '进行中', updated_at = now()
   WHERE (p_project IS NULL OR p.id = p_project) AND p.stage = '合同前'
     AND EXISTS (SELECT 1 FROM contracts c WHERE c.project_id = p.id AND c.status <> '已作废');
  GET DIAGNOSTICS k = ROW_COUNT; n := n + k;
  RETURN n;
END $$;

-- 回款、合同变化时自动同步对应项目
CREATE OR REPLACE FUNCTION qy_trg_receipt_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid uuid;
BEGIN
  SELECT project_id INTO pid FROM contracts WHERE id = COALESCE(NEW.contract_id, OLD.contract_id);
  IF pid IS NOT NULL THEN PERFORM qy_sync_project_stage(pid); END IF;
  IF TG_OP = 'UPDATE' AND OLD.contract_id IS DISTINCT FROM NEW.contract_id THEN
    SELECT project_id INTO pid FROM contracts WHERE id = OLD.contract_id;
    IF pid IS NOT NULL THEN PERFORM qy_sync_project_stage(pid); END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION qy_trg_contract_stage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.project_id IS NOT NULL THEN PERFORM qy_sync_project_stage(NEW.project_id); END IF;
  IF TG_OP <> 'INSERT' AND OLD.project_id IS NOT NULL
     AND (TG_OP = 'DELETE' OR OLD.project_id IS DISTINCT FROM NEW.project_id) THEN
    PERFORM qy_sync_project_stage(OLD.project_id);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS qy_receipt_stage ON receipts;
CREATE TRIGGER qy_receipt_stage AFTER INSERT OR UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION qy_trg_receipt_stage();
DROP TRIGGER IF EXISTS qy_contract_stage ON contracts;
CREATE TRIGGER qy_contract_stage AFTER INSERT OR UPDATE OF amount, paid_imported, project_id, status OR DELETE ON contracts
  FOR EACH ROW EXECUTE FUNCTION qy_trg_contract_stage();

SELECT qy_sync_project_stage(NULL);

-- 3) 表单与指标 ------------------------------------------------------------
UPDATE form_schemas SET fields = (
  SELECT jsonb_agg(CASE WHEN f->>'key' = 'stage'
                        THEN f || '{"options":["合同前","进行中","已完成","已终结"]}'::jsonb ELSE f END ORDER BY ord)
    FROM jsonb_array_elements(fields) WITH ORDINALITY AS e(f, ord)),
  intent_hints = '["进入","推进到","转为","阶段","完成了","结项","终止"]'::jsonb
, version = version + 1, updated_at = now()
 WHERE code = 'project.advance';

UPDATE metric_defs SET
  value_sql = $q$SELECT count(*) AS value FROM projects WHERE biz_line = 'dg' AND stage = '进行中'$q$,
  detail_sql = $q$SELECT p.name AS "项目", co.full_name AS "客户", p.pm_name AS "负责人", p.progress AS "进度%",
          p.planned_end AS "计划结束"
     FROM projects p LEFT JOIN companies co ON co.id = p.company_id
    WHERE p.biz_line = 'dg' AND p.stage = '进行中'
    ORDER BY p.planned_end NULLS LAST$q$,
  definition = '数据治理业务线中阶段为「进行中」的项目数（已签合同、尚未完成）。'
 WHERE code = 'projects_active';

UPDATE metric_defs SET
  value_sql = $q$SELECT count(*) AS value FROM projects WHERE overdue_status IN ('已超期','有超期风险') AND stage IN ('合同前','进行中')$q$,
  detail_sql = $q$SELECT p.name AS "项目", p.pm_name AS "负责人", p.stage AS "阶段", p.overdue_status AS "预警", p.overdue_reason AS "原因",
          p.plan_man_days AS "计划人天", p.actual_man_days AS "实际人天", p.planned_end AS "计划结束"
     FROM projects p WHERE p.overdue_status IN ('已超期','有超期风险') AND p.stage IN ('合同前','进行中') ORDER BY p.planned_end NULLS LAST$q$,
  definition = '合同前或进行中的项目里，超期预警为“已超期”或“有超期风险”（剩余人天大于剩余产能）的数量。'
 WHERE code = 'overdue_projects';

-- 人天明细不再以编号打头
UPDATE metric_defs SET
  detail_sql = $q$SELECT p.name AS "项目", p.pm_name AS "负责人", p.stage AS "阶段", f.man_days AS "人天"
     FROM project_financials f JOIN projects p ON p.id = f.project_id
    WHERE f.year = EXTRACT(year FROM CURRENT_DATE)::int AND f.man_days > 0 ORDER BY f.man_days DESC$q$
 WHERE code = 'man_days_year';

-- 阶段分布指标
INSERT INTO metric_defs (code, title, unit, value_sql, detail_sql, definition, owner, visible_roles, sort)
VALUES ('projects_closed', '已终结项目', '个',
 $q$SELECT count(*) AS value FROM projects WHERE biz_line = 'dg' AND stage = '已终结'$q$,
 $q$SELECT p.name AS "项目", co.full_name AS "客户", p.pm_name AS "负责人", q.contract_amount AS "合同额", q.paid_amount AS "已回款"
     FROM projects p LEFT JOIN companies co ON co.id = p.company_id
     LEFT JOIN qy_project_collection q ON q.project_id = p.id
    WHERE p.biz_line = 'dg' AND p.stage = '已终结' ORDER BY q.contract_amount DESC NULLS LAST$q$,
 '阶段为「已终结」的项目数：收款完全（已回款 ≥ 合同额）自动转入，或人工终止。',
 '财务', '[]', 95)
ON CONFLICT (code) DO NOTHING;
