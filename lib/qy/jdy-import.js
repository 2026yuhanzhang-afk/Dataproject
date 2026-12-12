// 简道云历史数据一次性导入（雏形期不做实时同步）。
// - 按简道云记录 ID（jdy_id）upsert，可重复执行；
// - 列名映射可配置（scripts/jdy-mapping.json），拿到真实导出后只改映射不改代码；
// - 导入属于管理员数据迁移，不走确认卡片，但整批在一个事务里，并写操作日志；
// - 遇到引用不上的行（如合同编号不存在）记入 problems，不中断整批。
import XLSX from 'xlsx';
import { writeOperationLog } from '../audit-log.js';

export const DEFAULT_MAPPING = {
  projects: { jdy_id: '数据ID', name: '项目名称', company: '客户名称', stage: '项目阶段', industry: '所属行业', pm: '项目经理', progress: '进度', planned_start: '计划开始', planned_end: '计划结束' },
  contracts: { jdy_id: '数据ID', contract_no: '合同编号', title: '合同名称', company: '客户名称', project: '项目名称', amount: '合同金额', signed_date: '签订日期', status: '合同状态' },
  invoices: { jdy_id: '数据ID', contract_no: '合同编号', installment: '期次', amount: '开票金额', invoice_date: '开票日期', invoice_no: '发票号' },
  receipts: { jdy_id: '数据ID', contract_no: '合同编号', installment: '期次', amount: '回款金额', received_date: '到账日期', payer: '付款方' },
  costs: { jdy_id: '数据ID', project: '项目名称', category: '成本类别', amount: '金额', entry_date: '日期', note: '说明' },
};

const STAGE_MAP = { 售前: '合同前', 商机: '合同前', 合同前: '合同前', 诊断: '进行中', 现状调研: '进行中', 蓝图: '进行中', 规划: '进行中', 实施: '进行中', 验收: '进行中', 运营: '进行中', 运维: '进行中', 进行中: '进行中', 结项: '已完成', 已结项: '已完成', 已完成: '已完成', 关闭: '已终结', 终止: '已终结', 已终结: '已终结' };

export function readSheet(file) {
  const wb = XLSX.readFile(file, { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { defval: null, raw: true });
}

function toDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) {
    const z = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${z(v.getMonth() + 1)}-${z(v.getDate())}`;
  }
  if (typeof v === 'number') { // Excel 序列日期
    const d = new Date(Math.round((v - 25569) * 86400000));
    return d.toISOString().slice(0, 10);
  }
  const m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(String(v));
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function toNum(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/[,，¥\s元]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function pick(row, map) {
  const out = {};
  for (const [k, col] of Object.entries(map)) out[k] = row[col] == null ? null : (typeof row[col] === 'string' ? row[col].trim() : row[col]);
  return out;
}

async function companyId(tx, name, cache) {
  if (!name) return null;
  if (cache.has(name)) return cache.get(name);
  let [c] = await tx`SELECT id FROM companies WHERE full_name = ${name} OR short_name = ${name} LIMIT 1`;
  if (!c) [c] = await tx`INSERT INTO companies (full_name) VALUES (${name}) RETURNING id`;
  cache.set(name, c.id);
  return c.id;
}

// sheets: { projects: rows[], contracts: rows[], ... }（任意子集）；按 项目 → 合同 → 开票/回款/成本 的顺序导入
export async function importJdy(sql, sheets, { mapping = DEFAULT_MAPPING, dryRun = false, actor = null } = {}) {
  const report = { projects: 0, contracts: 0, invoices: 0, receipts: 0, costs: 0, problems: [] };
  const problem = (sheet, i, msg) => report.problems.push({ sheet, row: i + 2, message: msg });
  const run = async (tx) => {
    const companies = new Map();
    for (const [i, raw] of (sheets.projects || []).entries()) {
      const r = pick(raw, mapping.projects);
      if (!r.jdy_id || !r.name || !r.company) { problem('projects', i, '缺少数据ID/项目名称/客户名称'); continue; }
      const cid = await companyId(tx, r.company, companies);
      const [pm] = r.pm ? await tx`SELECT id FROM oa_users WHERE full_name = ${r.pm} LIMIT 1` : [null];
      if (r.pm && !pm) problem('projects', i, `项目经理「${r.pm}」未匹配到账号，已留空`);
      const stage = STAGE_MAP[r.stage] || (r.stage ? '进行中' : '合同前');
      if (r.stage && !STAGE_MAP[r.stage]) problem('projects', i, `阶段「${r.stage}」无映射，按“进行中”导入`);
      await tx`INSERT INTO projects (company_id, name, stage, biz_line, industry, pm_user_id, progress, planned_start, planned_end, jdy_id)
        VALUES (${cid}, ${r.name}, ${stage}, 'dg', ${r.industry}, ${pm?.id || null}, ${Math.max(0, Math.min(100, Math.round(toNum(r.progress) || 0)))},
                ${toDate(r.planned_start)}, ${toDate(r.planned_end)}, ${String(r.jdy_id)})
        ON CONFLICT (jdy_id) WHERE jdy_id IS NOT NULL DO UPDATE SET
          company_id = EXCLUDED.company_id, name = EXCLUDED.name, stage = EXCLUDED.stage, industry = EXCLUDED.industry,
          pm_user_id = EXCLUDED.pm_user_id, progress = EXCLUDED.progress, planned_start = EXCLUDED.planned_start,
          planned_end = EXCLUDED.planned_end, updated_at = now()`;
      report.projects += 1;
    }
    for (const [i, raw] of (sheets.contracts || []).entries()) {
      const r = pick(raw, mapping.contracts);
      const amount = toNum(r.amount);
      if (!r.jdy_id || !r.contract_no || amount == null) { problem('contracts', i, '缺少数据ID/合同编号/合同金额'); continue; }
      const cid = await companyId(tx, r.company, companies);
      const [p] = r.project ? await tx`SELECT id FROM projects WHERE name = ${r.project} ORDER BY created_at DESC LIMIT 1` : [null];
      if (r.project && !p) problem('contracts', i, `项目「${r.project}」不存在，合同未关联项目`);
      await tx`INSERT INTO contracts (contract_no, title, company_id, project_id, amount, signed_date, status, jdy_id)
        VALUES (${String(r.contract_no)}, ${r.title || String(r.contract_no)}, ${cid}, ${p?.id || null}, ${amount}, ${toDate(r.signed_date)},
                ${r.status || '执行中'}, ${String(r.jdy_id)})
        ON CONFLICT (jdy_id) WHERE jdy_id IS NOT NULL DO UPDATE SET
          contract_no = EXCLUDED.contract_no, title = EXCLUDED.title, company_id = EXCLUDED.company_id, project_id = EXCLUDED.project_id,
          amount = EXCLUDED.amount, signed_date = EXCLUDED.signed_date, status = EXCLUDED.status, updated_at = now()`;
      report.contracts += 1;
    }
    const contractOf = async (no) => (no ? (await tx`SELECT id FROM contracts WHERE contract_no = ${String(no)}`)[0] : null);
    for (const [i, raw] of (sheets.invoices || []).entries()) {
      const r = pick(raw, mapping.invoices);
      const c = await contractOf(r.contract_no);
      const amount = toNum(r.amount); const d = toDate(r.invoice_date);
      if (!r.jdy_id || !c || !amount || !d) { problem('invoices', i, c ? '缺少数据ID/金额/开票日期' : `合同「${r.contract_no}」不存在`); continue; }
      await tx`INSERT INTO invoices (contract_id, installment, amount, invoice_date, invoice_no, jdy_id)
        VALUES (${c.id}, ${toNum(r.installment)}, ${amount}, ${d}, ${r.invoice_no ? String(r.invoice_no) : null}, ${String(r.jdy_id)})
        ON CONFLICT (jdy_id) WHERE jdy_id IS NOT NULL DO UPDATE SET contract_id = EXCLUDED.contract_id, installment = EXCLUDED.installment,
          amount = EXCLUDED.amount, invoice_date = EXCLUDED.invoice_date, invoice_no = EXCLUDED.invoice_no`;
      report.invoices += 1;
    }
    for (const [i, raw] of (sheets.receipts || []).entries()) {
      const r = pick(raw, mapping.receipts);
      const c = await contractOf(r.contract_no);
      const amount = toNum(r.amount); const d = toDate(r.received_date);
      if (!r.jdy_id || !c || !amount || !d) { problem('receipts', i, c ? '缺少数据ID/金额/到账日期' : `合同「${r.contract_no}」不存在`); continue; }
      await tx`INSERT INTO receipts (contract_id, installment, amount, received_date, payer, jdy_id)
        VALUES (${c.id}, ${toNum(r.installment)}, ${amount}, ${d}, ${r.payer || ''}, ${String(r.jdy_id)})
        ON CONFLICT (jdy_id) WHERE jdy_id IS NOT NULL DO UPDATE SET contract_id = EXCLUDED.contract_id, installment = EXCLUDED.installment,
          amount = EXCLUDED.amount, received_date = EXCLUDED.received_date, payer = EXCLUDED.payer`;
      report.receipts += 1;
    }
    for (const [i, raw] of (sheets.costs || []).entries()) {
      const r = pick(raw, mapping.costs);
      const [p] = r.project ? await tx`SELECT id FROM projects WHERE name = ${r.project} ORDER BY created_at DESC LIMIT 1` : [null];
      const amount = toNum(r.amount); const d = toDate(r.entry_date);
      if (!r.jdy_id || !p || amount == null || !d) { problem('costs', i, p ? '缺少数据ID/金额/日期' : `项目「${r.project}」不存在`); continue; }
      await tx`INSERT INTO cost_entries (project_id, category, amount, entry_date, note, jdy_id)
        VALUES (${p.id}, ${r.category || '人工'}, ${amount}, ${d}, ${r.note || ''}, ${String(r.jdy_id)})
        ON CONFLICT (jdy_id) WHERE jdy_id IS NOT NULL DO UPDATE SET project_id = EXCLUDED.project_id, category = EXCLUDED.category,
          amount = EXCLUDED.amount, entry_date = EXCLUDED.entry_date, note = EXCLUDED.note`;
      report.costs += 1;
    }
    if (dryRun) throw Object.assign(new Error('dry-run'), { dryRun: true });
  };
  try {
    await sql.begin(run);
  } catch (e) {
    if (!e.dryRun) throw e;
    report.dryRun = true;
  }
  if (!report.dryRun) {
    await writeOperationLog(sql, {
      actor_type: 'system', actor_name: actor || 'import-jdy', action: '简道云导入', resource: 'jdy',
      detail: JSON.stringify({ ...report, problems: report.problems.length }), status_code: 200,
    });
  }
  return report;
}
