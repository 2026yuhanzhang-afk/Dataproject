// 数据库集成测试：确认卡片三段式、L1 撤销、合规兜底、迁移校验、看板、知识卡
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { freshDatabase, makeUser, seedBasics, root } from './helpers.mjs';
import { createProposal, confirmProposal, rejectProposal, undoProposal, listProposals, complianceReport } from '../lib/qy/proposals.js';
import { parseIntent } from '../lib/qy/intent.js';
import { dashboard, metricDetail, snapshotMetrics } from '../lib/qy/metrics.js';
import { createCard, reviewCard, searchKnowledge, composeAnswer } from '../lib/qy/knowledge.js';
import { migrationStatus, migrateUp } from '../lib/qy/migrator.js';

let sql; let ids; let pm; let finance; let finance2; let consultant; let expert; let admin;

before(async () => {
  sql = await freshDatabase('qy_test');
  ids = await seedBasics(sql);
  pm = await makeUser(sql, 'pm1', 'pm', '王PM');
  finance = await makeUser(sql, 'fin1', 'finance', '李财务');
  finance2 = await makeUser(sql, 'fin2', 'finance', '赵财务');
  consultant = await makeUser(sql, 'c1', 'consultant', '张顾问');
  expert = await makeUser(sql, 'e1', 'expert', '陈专家');
  [admin] = await sql`SELECT id, username, full_name, role FROM oa_users WHERE username = 'admin'`;
});
after(async () => { await sql?.end(); });

test('基线 122 张表 + 新增 21 张 = 143（v112 project_folders，v113 只加列，v114 kb_folders，v115 ai_usage_events）（含 schema_migrations）', async () => {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
  assert.equal(n, 143);
});

test('迁移幂等，篡改已执行迁移被识别', async () => {
  const dir = path.join(root, 'db', 'migrations');
  assert.deepEqual(await migrateUp(sql, dir), []);
  await sql`UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 101`;
  const st = await migrationStatus(sql, dir);
  assert.equal(st.find((s) => s.version === 101).state, 'checksum_mismatch');
  await assert.rejects(migrateUp(sql, dir), /迁移校验失败/);
  const { listMigrations } = await import('../lib/qy/migrator.js');
  const real = listMigrations(dir).find((m) => m.version === 101).checksum;
  await sql`UPDATE schema_migrations SET checksum = ${real} WHERE version = 101`;
});

test('L2 回款：提案待确认，财务确认后写入台账并留痕', async () => {
  const p = await createProposal(sql, {
    formCode: 'receipt.register', user: pm, agent: '经营助理', sourceText: '第一笔回款 30 万今天到账',
    payload: { contract_id: ids.contractId, amount: 300000, received_date: '2026-12-12', installment: 1 },
  });
  assert.equal(p.status, 'pending');
  assert.equal(p.risk_level, 'L2');
  const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM receipts`;
  assert.equal(before, 0, '确认前不得写业务表');

  const todo = await listProposals(sql, finance, { scope: 'todo' });
  assert.ok(todo.find((x) => x.id === p.id), '财务待办里能看到');
  const todoC = await listProposals(sql, consultant, { scope: 'todo' });
  assert.ok(!todoC.find((x) => x.id === p.id), '顾问无权确认，看不到');

  await assert.rejects(confirmProposal(sql, p.id, consultant), /无权确认/);
  const done = await confirmProposal(sql, p.id, finance, { amount: '300000.00', note: '财务核对' });
  assert.equal(done.status, 'executed');
  assert.equal(done.confirmed_by, finance.id);
  const [r] = await sql`SELECT amount, proposal_id FROM receipts`;
  assert.equal(Number(r.amount), 300000);
  assert.equal(r.proposal_id, p.id);
  const events = done.events.map((e) => e.event);
  assert.deepEqual(events, ['proposed', 'edited', 'confirmed_executed']);
  await assert.rejects(confirmProposal(sql, p.id, finance), /不能确认/);
});

test('L2 不能被提案人自己手工确认；超额回款被执行器拒绝且提案保持待确认', async () => {
  const p = await createProposal(sql, {
    formCode: 'receipt.register', user: finance,
    payload: { contract_id: ids.contractId, amount: 800000, received_date: '2026-12-12' },
  });
  await assert.rejects(confirmProposal(sql, p.id, finance), /自己手工发起/);
  await assert.rejects(confirmProposal(sql, p.id, finance2), /超过合同金额/);
  const [row] = await sql`SELECT status FROM action_proposals WHERE id = ${p.id}`;
  assert.equal(row.status, 'pending');
  const rej = await rejectProposal(sql, p.id, finance2, '金额不对');
  assert.equal(rej.status, 'rejected');
});

test('L1 阶段推进：自动执行，24 小时内可撤销并恢复原状态', async () => {
  const p = await createProposal(sql, {
    formCode: 'project.advance', user: pm, payload: { project_id: ids.projectId, stage: '已完成', progress: 35 },
  });
  assert.equal(p.status, 'executed');
  assert.ok(p.undo_deadline);
  let [proj] = await sql`SELECT stage, progress, stage_timeline FROM projects WHERE id = ${ids.projectId}`;
  assert.equal(proj.stage, '已完成');
  assert.equal(proj.progress, 35);
  assert.ok(proj.stage_timeline['已完成']);

  await assert.rejects(undoProposal(sql, p.id, consultant), /发起人或有权角色/);
  const u = await undoProposal(sql, p.id, pm);
  assert.equal(u.status, 'undone');
  [proj] = await sql`SELECT stage, progress FROM projects WHERE id = ${ids.projectId}`;
  assert.equal(proj.stage, '进行中');
  assert.equal(proj.progress, 0);
});

test('L1 超过撤销期限不可撤销；L2 不支持撤销', async () => {
  const p = await createProposal(sql, { formCode: 'project.advance', user: pm, payload: { project_id: ids.projectId, stage: '已完成' } });
  await sql`UPDATE action_proposals SET undo_deadline = now() - interval '1 minute' WHERE id = ${p.id}`;
  await assert.rejects(undoProposal(sql, p.id, pm), /撤销期限/);
  const [l2] = await sql`SELECT id FROM action_proposals WHERE risk_level = 'L2' AND status = 'executed' LIMIT 1`;
  await assert.rejects(undoProposal(sql, l2.id, admin), /只有 L1/);
});

test('L2 合同登记：校验失败不落库；确认后创建合同', async () => {
  await assert.rejects(createProposal(sql, { formCode: 'contract.register', user: pm, payload: { title: '缺字段' } }), /必填/);
  const p = await createProposal(sql, {
    formCode: 'contract.register', user: pm, agent: '经营助理',
    payload: { contract_no: 'QY-2026-002', title: '西南制造主数据合同', company_id: ids.company2Id, amount: 500000, signed_date: '2026-12-10',
      payment_plan: [{ installment: 1, ratio: 0.5 }, { installment: 2, ratio: 0.5 }] },
  });
  const done = await confirmProposal(sql, p.id, finance);
  assert.equal(done.status, 'executed');
  const [c] = await sql`SELECT amount, payment_plan FROM contracts WHERE contract_no = 'QY-2026-002'`;
  assert.equal(Number(c.amount), 500000);
  assert.equal(c.payment_plan.length, 2);
  const dup = await createProposal(sql, { formCode: 'contract.register', user: pm, agent: '经营助理',
    payload: { contract_no: 'QY-2026-002', title: 'x', company_id: ids.company2Id, amount: 1, signed_date: '2026-12-10' } });
  await assert.rejects(confirmProposal(sql, dup.id, finance), /合同编号已存在/);
});

test('合规自检：L2+ 未确认执行 = 0；数据库约束阻止绕过', async () => {
  const rep = await complianceReport(sql);
  assert.equal(rep.l2_unconfirmed_executions, 0);
  assert.equal(rep.passed, true);
  const [p] = await sql`SELECT id FROM action_proposals WHERE risk_level = 'L2' AND status IN ('pending','rejected') LIMIT 1`;
  await assert.rejects(sql`UPDATE action_proposals SET status = 'executed' WHERE id = ${p.id}`, /l2_confirmed_chk/);
});

test('对话意图：一句话抽出客户、合同、金额、日期、期次', async () => {
  const now = new Date(2026, 11, 12);
  const r = await parseIntent(sql, '华东能源第二笔回款 20 万今天到账了', { now });
  assert.equal(r.form_code, 'receipt.register');
  assert.equal(r.payload.contract_id, ids.contractId);
  assert.equal(r.payload.amount, 200000);
  assert.equal(r.payload.received_date, '2026-12-12');
  assert.equal(r.payload.installment, 2);
  const s = await parseIntent(sql, '华东能源数据治理一期已经验收通过，进度 90%', { now });
  assert.equal(s.form_code, 'project.advance');
  assert.equal(s.payload.project_id, ids.projectId);
  assert.equal(s.payload.stage, '已完成');
  assert.equal(s.payload.progress, 90);
  const c = await parseIntent(sql, '和西南制造签约了，合同编号 QY-2026-009，合同额 80 万，12月10日签的', { now });
  assert.equal(c.form_code, 'contract.register');
  assert.equal(c.payload.company_id, ids.company2Id);
  assert.equal(c.payload.contract_no, 'QY-2026-009');
  assert.equal(c.payload.amount, 800000);
  assert.equal(c.payload.signed_date, '2026-12-10');
});

test('看板：按角色可见、数字可下钻、口径一致、快照幂等', async () => {
  const y = new Date().getFullYear();
  await sql`UPDATE contracts SET ledger_years = ARRAY[${y}]::int[], paid_imported = 100000, receivable_amount = 50000, pending_amount = 20000 WHERE id = ${ids.contractId}`;
  await sql`INSERT INTO project_financials (year, project_id, revenue, cost, man_days, priced) VALUES (${y}, ${ids.projectId}, 800000, 320000, 120.5, true)`;
  const finCards = await dashboard(sql, finance);
  const codes = finCards.map((c) => c.code);
  assert.deepEqual(codes, ['revenue_year', 'gross_rate_year', 'contract_amount', 'paid_total', 'receivable_now', 'pending_amount', 'man_days_year', 'overdue_projects', 'projects_active', 'projects_closed']);
  const consCards = await dashboard(sql, consultant);
  assert.deepEqual(consCards.map((c) => c.code), ['man_days_year', 'overdue_projects', 'projects_active', 'projects_closed'], '财务类指标对顾问不可见');
  await assert.rejects(metricDetail(sql, consultant, 'revenue_year'), /无权/);

  const v = (code) => finCards.find((c) => c.code === code).value;
  assert.equal(v('revenue_year'), 800000);
  assert.equal(v('gross_rate_year'), 60);
  assert.equal(v('contract_amount'), 1000000, '只统计当年台账内合同');
  assert.equal(v('paid_total'), 100000 + 300000, '导入时已回款 + 系统登记回款');
  const det = await metricDetail(sql, finance, 'paid_total');
  assert.equal(det.rows.reduce((s, r) => s + Number(r['已回款合计']), 0), v('paid_total'), '明细合计 = 卡片数字');

  const n = (await sql`SELECT count(*)::int AS n FROM metric_defs WHERE enabled`)[0].n;
  assert.equal(await snapshotMetrics(sql), n);
  assert.equal(await snapshotMetrics(sql), n);
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM metric_snapshots`;
  assert.equal(c, n);
});

test('看板指标 SQL 在只读事务中执行，写语句被拒绝', async () => {
  await sql`INSERT INTO metric_defs (code, title, value_sql, detail_sql, definition) VALUES
    ('evil', '恶意', 'WITH d AS (DELETE FROM receipts RETURNING 1) SELECT count(*) AS value FROM d', 'SELECT 1', 'x')`;
  const cards = await dashboard(sql, admin);
  const evil = cards.find((c) => c.code === 'evil');
  assert.match(evil.error, /read-only/);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM receipts`;
  assert.equal(n, 1);
  await sql`DELETE FROM metric_defs WHERE code = 'evil'`;
});

test('知识卡：无出处不能采纳；采纳后才进入问答且答案带出处', async () => {
  const c = await createCard(sql, consultant, {
    title: '能源行业主题域划分', question: '能源行业主题域怎么划分', industry: '能源', submit: true,
    practice: '按“生产-输配-营销-财务-人资-物资-安全”七大主题域划分，生产域再按发电类型细分。',
  });
  assert.equal(c.status, 'review');
  let r = await searchKnowledge(sql, '之前能源行业的主题域是怎么划分的');
  assert.equal(r.answerable, false, '未采纳不参与检索');
  assert.match(composeAnswer(r).text, /未找到依据/);

  await assert.rejects(reviewCard(sql, consultant, c.id, { decision: 'adopt' }), /只有专家/);
  await assert.rejects(reviewCard(sql, expert, c.id, { decision: 'adopt' }), /至少需要一条出处/);
  await sql`UPDATE knowledge_cards SET sources = ${sql.json([{ type: 'kb_document', title: '某能源集团数据治理蓝图.docx', page: '12' }])} WHERE id = ${c.id}`;
  const adopted = await reviewCard(sql, expert, c.id, { decision: 'adopt', note: '口径正确' });
  assert.equal(adopted.status, 'adopted');

  r = await searchKnowledge(sql, '之前能源行业的主题域是怎么划分的');
  assert.equal(r.answerable, true);
  const ans = composeAnswer(r);
  assert.match(ans.text, new RegExp(`K-${adopted.seq}`));
  assert.equal(ans.citations[0].sources[0].page, '12');
});

test('项目阶段：登记合同进入进行中，收款完全自动已终结，撤销回款恢复', async () => {
  const [co] = await sql`SELECT id FROM companies LIMIT 1`;
  const [p] = await sql`INSERT INTO projects (company_id, name, biz_line) VALUES (${co.id}, '阶段测试项目', 'dg') RETURNING id, stage`;
  assert.equal(p.stage, '合同前');
  const [c] = await sql`INSERT INTO contracts (contract_no, title, company_id, project_id, amount, signed_date, paid_imported)
    VALUES ('QY-STAGE-1', '阶段测试合同', ${co.id}, ${p.id}, 100000, '2026-11-01', 40000) RETURNING id`;
  let [r] = await sql`SELECT stage FROM projects WHERE id = ${p.id}`;
  assert.equal(r.stage, '进行中');
  await sql`UPDATE projects SET stage = '已完成' WHERE id = ${p.id}`;
  const [rc] = await sql`INSERT INTO receipts (contract_id, amount, received_date) VALUES (${c.id}, 60000, '2026-12-01') RETURNING id`;
  [r] = await sql`SELECT stage, stage_timeline FROM projects WHERE id = ${p.id}`;
  assert.equal(r.stage, '已终结');
  assert.equal(r.stage_timeline.auto_closed_from, '已完成');
  await sql`DELETE FROM receipts WHERE id = ${rc.id}`;
  [r] = await sql`SELECT stage FROM projects WHERE id = ${p.id}`;
  assert.equal(r.stage, '已完成');
  const [f] = await sql`SELECT fields FROM form_schemas WHERE code = 'project.advance'`;
  assert.deepEqual(f.fields.find((x) => x.key === 'stage').options, ['合同前', '进行中', '已完成', '已终结']);
});
