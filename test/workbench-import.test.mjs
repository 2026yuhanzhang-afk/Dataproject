// 综合运营工作台导出导入（全部为虚构测试数据）
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDatabase } from './helpers.mjs';
import { parseWorkbench, importWorkbench } from '../lib/qy/workbench-import.js';

let sql;
before(async () => { sql = await freshDatabase('qy_wb_test'); });
after(async () => { await sql?.end(); });

const ledger = (y, extra = {}) => ({
  contractNo: 'HT-1', contractLabel: 'HT-1', contractCount: 1, customer: '测试客户甲', contractOwner: '销售甲', contractType: '销售',
  projectCode: 'P-1', projectName: '甲公司主数据项目', pm: 'PM甲', members: '张三、李四', region: '东区', regionOwner: '区总甲',
  start: `${y}-01-01`, end: `${y}-12-31`, planManDays: 100, actualManDays: 40.125, actualEndDate: null, status: '进行中', costRate: 0.2,
  note: '', hasPO: '是', contractAmount: 500000, paid: 200000, receivable: 100000, pending: 200000, overdue: '有超期风险', overdueReason: '剩余人天不足', ...extra,
});
const states = {
  2025: { meta: { caveats: ['口径 A'] }, kpis: { revenue: 1 }, annualTargets: { revenuePass: 600 }, expenseCategories: { 差旅费: 10 },
    ledger: [ledger(2025, { contractNo: 'HT-0', projectCode: 'P-0', projectName: '旧项目', status: '已结束', overdue: '已结束' })],
    projects: [{ projectCode: 'P-0', name: '旧项目', owner: 'PM甲', status: '已结束', revenue: 100000, cost: 60000, priced: true, expense: 1000, manDays: 0 }],
    manDays: [{ k: 'P-0', v: 30, name: '旧项目' }], manDaysSplit: [{ name: '张三', total: 200, plan: 220, fillRate: 90.9, 正式项目: 180, 请假休假: 20 }],
    performance: [{ seq: 1, name: '张三', salaryWeight: 80, targetT1: 100, targetT2: 80, actual: 50, achieveT1: 50, achieveT2: 62.5, score: 40 }], departed: [] },
  2026: { meta: { caveats: ['口径 B'] }, kpis: {}, annualTargets: {}, expenseCategories: {},
    ledger: [ledger(2026), ledger(2026, { contractNo: '', projectCode: 'P-2', projectName: '无合同项目' })],
    projects: [{ projectCode: 'P-1', name: '甲公司主数据项目', status: '进行中', revenue: 300000, cost: null, priced: false, expense: 0, manDays: 0 }],
    manDays: [{ k: 'P-1', v: 40.125, name: '甲公司主数据项目' }, { k: 'P-9', v: 5, name: '内部项目', pm: 'PM乙', status: '进行中' }],
    manDaysSplit: [{ name: '张三', total: 120.5, plan: 130, fillRate: 92.7, 正式项目: 120.5 }], performance: [], departed: ['张三'] },
};

test('从 HTML 中解析内嵌数据（字符串里的花括号不干扰）', () => {
  const html = `<script>window.__BI_READONLY__=true;window.__BI_STATES__=${JSON.stringify({ 2026: { note: '含 } 和 { 的文本' } })};window.x=1</script>`;
  assert.equal(parseWorkbench(html)[2026].note, '含 } 和 { 的文本');
  assert.throws(() => parseWorkbench('<html></html>'), /找不到/);
});

test('导入合同、项目、年度损益、人天、业绩；重复导入幂等', async () => {
  const r1 = await importWorkbench(sql, states);
  assert.equal(r1.contracts, 2);
  assert.equal(r1.problems.length, 1, '无合同编号的项目进报告');
  await importWorkbench(sql, states);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM contracts`;
  assert.equal(n, 2);
  const [c] = await sql`SELECT amount, paid_imported, receivable_amount, pending_amount, ledger_years, has_po FROM contracts WHERE contract_no = 'HT-1'`;
  assert.deepEqual(c.ledger_years, [2026]);
  assert.equal(Number(c.paid_imported), 200000);
  assert.equal(c.has_po, true);
  const [p] = await sql`SELECT stage, region, pm_name, actual_man_days, overdue_status, progress FROM projects WHERE project_code = 'P-1'`;
  assert.equal(p.stage, '进行中');
  assert.equal(Number(p.actual_man_days), 40.125);
  assert.equal(p.progress, 40);
  const [old] = await sql`SELECT stage FROM projects WHERE project_code = 'P-0'`;
  assert.equal(old.stage, '已完成');
  const fin = await sql`SELECT f.year, p.project_code, f.revenue, f.cost, f.priced, f.man_days FROM project_financials f JOIN projects p ON p.id = f.project_id ORDER BY 1, 2`;
  assert.equal(fin.find((x) => x.project_code === 'P-1').cost, null, '未核算成本保持为空');
  assert.ok(fin.find((x) => x.project_code === 'P-9' && x.year === 2026), '只在人天里出现的项目也建档');
  const [md] = await sql`SELECT departed, categories FROM person_man_days WHERE year = 2026 AND person_name = '张三'`;
  assert.equal(md.departed, true);
  assert.equal(Number(md.categories['正式项目']), 120.5);
  const [perf] = await sql`SELECT score FROM person_performance WHERE year = 2025`;
  assert.equal(Number(perf.score), 40);
  const [ys] = await sql`SELECT targets FROM biz_year_summary WHERE year = 2025`;
  assert.equal(ys.targets.revenuePass, 600);
});
