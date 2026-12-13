// 简道云“综合运营工作台”导出（HTML，内嵌 window.__BI_STATES__）导入。
// - 按年处理，项目按项目编号、合同按合同编号 upsert，可重复执行；
// - 合同、项目属性取最新年度的快照；年度损益、人天、业绩按年保存；
// - 整批一个事务；真实数据只进数据库，不进仓库。
import fs from 'node:fs';
import { writeOperationLog } from '../audit-log.js';

const PLACEHOLDER_COMPANY = '（未登记客户）';
// 简道云状态 → 项目阶段（合同前/进行中/已完成/已终结）。
// 没有有效合同的进行中项目在导入末尾改为合同前；收款完全的由 qy_sync_project_stage 转为已终结。
const STAGE = { 进行中: '进行中', 已结束: '已完成' };
const UNNAMED = '未命名项目';

export function parseWorkbench(html) {
  const marker = 'window.__BI_STATES__=';
  const i = html.indexOf(marker);
  if (i < 0) throw new Error('不是综合运营工作台导出文件：找不到 __BI_STATES__');
  const start = i + marker.length;
  // 从起始 { 开始做括号配对，跳过字符串内容
  let depth = 0; let inStr = false; let esc = false; let end = -1;
  for (let k = start; k < html.length; k += 1) {
    const ch = html[k];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') { depth -= 1; if (depth === 0) { end = k + 1; break; } }
  }
  if (end < 0) throw new Error('工作台数据不完整');
  return JSON.parse(html.slice(start, end));
}

export function readWorkbenchFile(file) {
  return parseWorkbench(fs.readFileSync(file, 'utf8'));
}

const num3 = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 1000);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const date = (v) => (v && /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : null);
const splitMembers = (s) => String(s || '').split(/[、;；,，\s]+/).filter(Boolean).join('、');

export async function importWorkbench(sql, states, { dryRun = false, actor = 'workbench-import' } = {}) {
  const years = Object.keys(states).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!years.length) throw new Error('导出文件中没有年度数据');
  const report = { years, companies: 0, projects: 0, contracts: 0, financials: 0, manDays: 0, performance: 0, problems: [] };

  // 合同/项目快照：后面的年份覆盖前面的
  const ledgerByProject = new Map();
  const ledgerByContract = new Map();
  const contractYears = new Map();
  const projectRows = new Map();
  for (const y of years) {
    const s = states[String(y)];
    for (const r of s.ledger || []) {
      if (r.projectCode) ledgerByProject.set(r.projectCode, r);
      if (r.contractNo) {
        ledgerByContract.set(r.contractNo, r);
        contractYears.set(r.contractNo, [...new Set([...(contractYears.get(r.contractNo) || []), y])]);
      }
    }
    for (const p of s.projects || []) if (p.projectCode) projectRows.set(p.projectCode, p);
    for (const m of s.manDays || []) {
      if (m.k && !projectRows.has(m.k) && !ledgerByProject.has(m.k)) projectRows.set(m.k, { projectCode: m.k, name: m.name, owner: m.pm, status: m.status });
    }
  }

  const run = async (tx) => {
    const companyCache = new Map();
    const companyId = async (name) => {
      const key = String(name || '').trim() || PLACEHOLDER_COMPANY;
      if (companyCache.has(key)) return companyCache.get(key);
      let [c] = await tx`SELECT id FROM companies WHERE full_name = ${key} LIMIT 1`;
      if (!c) { [c] = await tx`INSERT INTO companies (full_name) VALUES (${key}) RETURNING id`; report.companies += 1; }
      companyCache.set(key, c.id);
      return c.id;
    };

    // 1. 项目
    const projectId = new Map();
    const codes = new Set([...projectRows.keys(), ...ledgerByProject.keys()]);
    const unnamedSeq = new Map();
    for (const code of codes) {
      const p = projectRows.get(code) || {};
      const l = ledgerByProject.get(code) || {};
      // 源数据里没有项目名称时（名称就是编号），不拿编号当名称，用“未命名项目（负责人）”占位，
      // 已在系统里补过名称的不覆盖
      const srcName = [l.projectName, p.name].map((v) => String(v || '').trim()).find((v) => v && v !== code) || '';
      let name = srcName;
      if (!name) {
        const owner = l.pm || p.owner || '未填负责人';
        const k = (unnamedSeq.get(owner) || 0) + 1;
        unnamedSeq.set(owner, k);
        name = `${UNNAMED}（${owner}${k > 1 ? ' ' + k : ''}）`;
        report.unnamed = (report.unnamed || 0) + 1;
      }
      const status = l.status || p.status || '';
      const cid = await companyId(l.customer);
      const [row] = await tx`INSERT INTO projects
          (company_id, name, stage, biz_line, project_code, pm_name, members, region, region_owner,
           planned_start, planned_end, plan_man_days, actual_man_days, actual_end_date, overdue_status, overdue_reason,
           cost_rate, note, progress, jdy_id)
        VALUES (${cid}, ${name}, ${STAGE[status] || '进行中'}, 'dg', ${code}, ${l.pm || p.owner || ''}, ${splitMembers(l.members || p.members)},
                ${l.region || p.region || ''}, ${l.regionOwner || p.regionOwner || ''}, ${date(l.start || p.start)}, ${date(l.end || p.end)},
                ${num3(l.planManDays)}, ${num3(l.actualManDays)}, ${date(l.actualEndDate)}, ${l.overdue || ''}, ${l.overdueReason || ''},
                ${num(l.costRate)}, ${l.note || ''},
                ${l.planManDays ? Math.min(100, Math.round((Number(l.actualManDays || 0) / Number(l.planManDays)) * 100)) : (status === '已结束' ? 100 : 0)},
                ${'wb:' + code})
        ON CONFLICT (project_code) WHERE project_code IS NOT NULL DO UPDATE SET
          company_id = CASE WHEN EXCLUDED.company_id IS NOT NULL THEN EXCLUDED.company_id ELSE projects.company_id END,
          name = CASE WHEN ${!srcName} AND projects.name NOT LIKE ${UNNAMED + '%'} AND projects.name <> ${code}
                      THEN projects.name ELSE EXCLUDED.name END,
          stage = CASE WHEN projects.stage = '已终结' AND NOT COALESCE(projects.stage_timeline ? 'auto_closed_from', false)
                       THEN projects.stage ELSE EXCLUDED.stage END,
          biz_line = 'dg', pm_name = EXCLUDED.pm_name, members = EXCLUDED.members,
          region = EXCLUDED.region, region_owner = EXCLUDED.region_owner, planned_start = EXCLUDED.planned_start,
          planned_end = EXCLUDED.planned_end, plan_man_days = EXCLUDED.plan_man_days, actual_man_days = EXCLUDED.actual_man_days,
          actual_end_date = EXCLUDED.actual_end_date, overdue_status = EXCLUDED.overdue_status, overdue_reason = EXCLUDED.overdue_reason,
          cost_rate = EXCLUDED.cost_rate, note = EXCLUDED.note, progress = EXCLUDED.progress, updated_at = now()
        RETURNING id`;
      projectId.set(code, row.id);
      report.projects += 1;
    }

    // 2. 合同（最新快照）
    for (const [no, l] of ledgerByContract) {
      const cid = await companyId(l.customer);
      await tx`INSERT INTO contracts
          (contract_no, title, company_id, project_id, amount, status, contract_owner, contract_type, has_po,
           paid_imported, receivable_amount, pending_amount, note, ledger_years, jdy_id)
        VALUES (${no}, ${l.projectName || no}, ${cid}, ${projectId.get(l.projectCode) || null}, ${num(l.contractAmount) || 0},
                ${l.status === '已结束' ? '已完成' : '执行中'}, ${l.contractOwner || ''}, ${l.contractType || ''},
                ${l.hasPO === '是' ? true : l.hasPO === '否' ? false : null},
                ${num(l.paid) || 0}, ${num(l.receivable) || 0}, ${num(l.pending) || 0},
                ${l.contractCount > 1 ? `合并 ${l.contractCount} 份合同：${l.contractLabel}` : ''}, ${contractYears.get(no)}::integer[], ${'wb:' + no})
        ON CONFLICT (contract_no) DO UPDATE SET
          title = EXCLUDED.title, company_id = EXCLUDED.company_id, project_id = EXCLUDED.project_id, amount = EXCLUDED.amount,
          status = EXCLUDED.status, contract_owner = EXCLUDED.contract_owner, contract_type = EXCLUDED.contract_type,
          has_po = EXCLUDED.has_po, paid_imported = EXCLUDED.paid_imported, receivable_amount = EXCLUDED.receivable_amount,
          pending_amount = EXCLUDED.pending_amount, note = EXCLUDED.note, ledger_years = EXCLUDED.ledger_years, updated_at = now()`;
      report.contracts += 1;
    }
    for (const [code, l] of ledgerByProject) {
      if (!l.contractNo) report.problems.push({ sheet: 'ledger', message: `项目 ${code} 没有合同编号，只导入项目` });
    }

    // 3. 按年：损益、人天、业绩、年度汇总
    for (const y of years) {
      const s = states[String(y)];
      const manDayOf = new Map((s.manDays || []).map((m) => [m.k, Number(m.v) || 0]));
      const seen = new Set();
      for (const p of s.projects || []) {
        const pid = projectId.get(p.projectCode);
        if (!pid) continue;
        seen.add(p.projectCode);
        const priced = Boolean(p.priced) && p.cost != null;
        await tx`INSERT INTO project_financials (year, project_id, revenue, cost, expense, man_days, priced, source)
          VALUES (${y}, ${pid}, ${num(p.revenue) || 0}, ${priced ? num(p.cost) : null}, ${num(p.expense) || 0},
                  ${num3(manDayOf.get(p.projectCode) ?? p.manDays) ?? 0}, ${priced}, '综合运营工作台')
          ON CONFLICT (year, project_id) DO UPDATE SET revenue = EXCLUDED.revenue, cost = EXCLUDED.cost, expense = EXCLUDED.expense,
            man_days = EXCLUDED.man_days, priced = EXCLUDED.priced, source = EXCLUDED.source, updated_at = now()`;
        report.financials += 1;
      }
      for (const [code, v] of manDayOf) {
        if (seen.has(code) || !projectId.get(code)) continue;
        await tx`INSERT INTO project_financials (year, project_id, man_days, source) VALUES (${y}, ${projectId.get(code)}, ${num3(v)}, '综合运营工作台')
          ON CONFLICT (year, project_id) DO UPDATE SET man_days = EXCLUDED.man_days, updated_at = now()`;
        report.financials += 1;
      }
      const departed = new Set(s.departed || []);
      for (const m of s.manDaysSplit || []) {
        const { name, total, plan, fillRate, ...cats } = m;
        await tx`INSERT INTO person_man_days (year, person_name, total, plan, fill_rate, categories, departed)
          VALUES (${y}, ${name}, ${num3(total) || 0}, ${num3(plan)}, ${num(fillRate)}, ${tx.json(cats)}, ${departed.has(name)})
          ON CONFLICT (year, person_name) DO UPDATE SET total = EXCLUDED.total, plan = EXCLUDED.plan, fill_rate = EXCLUDED.fill_rate,
            categories = EXCLUDED.categories, departed = EXCLUDED.departed, updated_at = now()`;
        report.manDays += 1;
      }
      for (const p of s.performance || []) {
        await tx`INSERT INTO person_performance (year, person_name, seq, salary_weight, target_t1, target_t2, actual, achieve_t1, achieve_t2, score, detail)
          VALUES (${y}, ${p.name}, ${p.seq ?? null}, ${num(p.salaryWeight)}, ${num(p.targetT1)}, ${num(p.targetT2)}, ${num(p.actual)},
                  ${num(p.achieveT1)}, ${num(p.achieveT2)}, ${num(p.score)}, ${tx.json(p)})
          ON CONFLICT (year, person_name) DO UPDATE SET seq = EXCLUDED.seq, salary_weight = EXCLUDED.salary_weight,
            target_t1 = EXCLUDED.target_t1, target_t2 = EXCLUDED.target_t2, actual = EXCLUDED.actual, achieve_t1 = EXCLUDED.achieve_t1,
            achieve_t2 = EXCLUDED.achieve_t2, score = EXCLUDED.score, detail = EXCLUDED.detail, updated_at = now()`;
        report.performance += 1;
      }
      // 业绩分配比例（工作台实时业绩 = 比例 × 项目当年收入）
      await tx`DELETE FROM person_project_shares WHERE year = ${y} AND source = '综合运营工作台'`;
      const shares = new Map();
      for (const p of s.performance || []) {
        for (const a of p.allocDetail || []) {
          const total = Number(a.projTotal) || 0;
          if (!total || !a.code) continue;
          const k = `${p.name}\u0000${a.code}`;
          const cur = shares.get(k) || { person: p.name, code: a.code, m: 0, c: 0 };
          cur.m += (Number(a.m) || 0) / total;
          cur.c += (Number(a.c) || 0) / total;
          shares.set(k, cur);
        }
      }
      for (const sh of shares.values()) {
        let pid = projectId.get(sh.code);
        if (!pid) [{ id: pid } = {}] = await tx`SELECT id FROM projects WHERE project_code = ${sh.code}`;
        if (!pid) continue;
        await tx`INSERT INTO person_project_shares (year, person_name, project_id, m_ratio, c_ratio, source)
          VALUES (${y}, ${sh.person}, ${pid}, ${sh.m}, ${sh.c}, '综合运营工作台')
          ON CONFLICT (year, person_name, project_id) DO UPDATE SET m_ratio = EXCLUDED.m_ratio, c_ratio = EXCLUDED.c_ratio,
            source = EXCLUDED.source, updated_at = now()`;
        report.shares = (report.shares || 0) + 1;
      }
      // 内部费用（导入合计；系统内新登记的内部费用不受影响）
      await tx`DELETE FROM internal_expenses WHERE year = ${y} AND source = '综合运营工作台'`;
      if (Number(s.kpis?.expenseInternal)) {
        await tx`INSERT INTO internal_expenses (year, category, amount, source, note)
          VALUES (${y}, '内部费用（导入合计）', ${num(s.kpis.expenseInternal)}, '综合运营工作台', '导入时的当年内部费用合计')`;
      }
      await tx`INSERT INTO biz_year_summary (year, targets, expense_categories, kpis, caveats, source, generated_at)
        VALUES (${y}, ${tx.json(s.annualTargets || {})}, ${tx.json(s.expenseCategories || {})}, ${tx.json(s.kpis || {})},
                ${tx.json(s.meta?.caveats || [])}, ${JSON.stringify(s.meta?.sources || {})}, ${s.meta?.generatedAt || null})
        ON CONFLICT (year) DO UPDATE SET targets = EXCLUDED.targets, expense_categories = EXCLUDED.expense_categories,
          kpis = EXCLUDED.kpis, caveats = EXCLUDED.caveats, source = EXCLUDED.source, generated_at = EXCLUDED.generated_at, updated_at = now()`;
    }
    // 阶段收尾：本次导入的项目里，没有有效合同的进行中项目 → 合同前；再按收款情况同步已终结
    const importedIds = [...projectId.values()];
    if (importedIds.length) {
      await tx`UPDATE projects p SET stage = '合同前' WHERE p.id IN ${tx(importedIds)} AND p.stage = '进行中'
        AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.project_id = p.id AND c.status <> '已作废')`;
    }
    await tx`SELECT qy_sync_project_stage(NULL)`;
    const stages = await tx`SELECT stage, count(*)::int AS n FROM projects WHERE biz_line = 'dg' GROUP BY stage`;
    report.stages = Object.fromEntries(stages.map((r) => [r.stage, r.n]));
    if (dryRun) throw Object.assign(new Error('dry-run'), { dryRun: true });
  };

  try {
    await sql.begin(run);
  } catch (e) {
    if (!e.dryRun) throw e;
    report.dryRun = true;
  }
  if (!report.dryRun) {
    await writeOperationLog(sql, { actor_type: 'system', actor_name: actor, action: '工作台导入', resource: 'workbench',
      detail: JSON.stringify({ ...report, problems: report.problems.length }), status_code: 200 });
  }
  return report;
}
