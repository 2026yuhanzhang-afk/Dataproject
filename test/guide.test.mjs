// 对话登记 · 问答式引导：场景识别、逐项追问、预填表单、提交后走确认卡片
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDatabase, makeUser, seedBasics } from './helpers.mjs';
import { guideTurn, guideSubmit, detectScene, planFromText, parseJsonReply, listSessions, getSession, sidePanel } from '../lib/qy/guide.js';
import { confirmProposal } from '../lib/qy/proposals.js';

let sql; let ids; let pm; let finance;
const now = new Date('2026-12-13T10:00:00+08:00');
const turn = (user, body) => guideTurn(sql, user, body, { now, useModel: false });

before(async () => {
  sql = await freshDatabase('qy_guide_test');
  ids = await seedBasics(sql);
  pm = await makeUser(sql, 'gpm', 'pm', '王PM');
  finance = await makeUser(sql, 'gfin', 'finance', '李财务');
});
after(async () => { await sql?.end(); });

test('场景识别：截图里那句话识别为合同登记，新建项目、回款、阶段变更各归其类', () => {
  assert.equal(detectScene('帮我新添加一个项目的合同'), 'contract.register');
  assert.equal(detectScene('新建一个项目'), 'project.register');
  assert.equal(detectScene('华东能源回款 30 万'), 'receipt.register');
  assert.equal(detectScene('华东能源项目进入已完成'), 'project.advance');
  assert.equal(detectScene('你好'), null);
});

test('听不懂时给出场景选项', async () => {
  const r = await turn(pm, { text: '你好' });
  assert.equal(r.status, 'choose');
  assert.deepEqual(r.chips.map((c) => c.label), ['回款登记', '项目登记', '项目进度变更', '合同登记']);
});

test('项目登记：逐项追问，必填不能跳过，问完给出预填表单，提交后确认即建项目和合同', async () => {
  let r = await turn(pm, { scene: 'project.register', text: '项目登记' });
  assert.equal(r.ask, 'name');
  r = await turn(pm, { session_id: r.session_id, text: '项目名称是西南制造主数据治理' });
  assert.equal(r.ask, 'company_name');
  r = await turn(pm, { session_id: r.session_id, text: '西南制造' });
  assert.equal(r.ask, 'pm_name');
  r = await turn(pm, { session_id: r.session_id, text: '跳过' });
  assert.match(r.reply, /必填/);
  r = await turn(pm, { session_id: r.session_id, text: '王PM' });
  assert.equal(r.ask, 'stage');
  r = await turn(pm, { session_id: r.session_id, text: '已经签了' });
  assert.equal(r.ask, 'contract_no');
  r = await turn(pm, { session_id: r.session_id, text: 'QY-2026-T09' });
  r = await turn(pm, { session_id: r.session_id, text: '80' });
  assert.equal(r.ask, 'signed_date');
  r = await turn(pm, { session_id: r.session_id, text: '今天' });
  r = await turn(pm, { session_id: r.session_id, text: '1月5日到6月30日' });
  assert.equal(r.ask, 'plan_man_days');
  r = await turn(pm, { session_id: r.session_id, text: '跳过' });
  assert.equal(r.status, 'ready');
  assert.equal(r.form.code, 'project.register');
  assert.deepEqual(
    { name: r.payload.name, company: r.payload.company_name, stage: r.payload.stage, amount: r.payload.contract_amount, signed: r.payload.signed_date, start: r.payload.planned_start, end: r.payload.planned_end },
    { name: '西南制造主数据治理', company: '西南制造股份有限公司', stage: '进行中', amount: 800000, signed: '2026-12-13', start: '2027-01-05', end: '2027-06-30' },
  );
  const p = await guideSubmit(sql, pm, r.session_id, { ...r.payload, region: '华东' });
  assert.equal(p.status, 'pending');
  await assert.rejects(guideSubmit(sql, pm, r.session_id, r.payload), /已经提交/);
  const done = await confirmProposal(sql, p.id, pm);
  assert.equal(done.status, 'executed');
  const [proj] = await sql`SELECT p.*, co.full_name FROM projects p JOIN companies co ON co.id = p.company_id WHERE p.name = '西南制造主数据治理'`;
  assert.equal(proj.full_name, '西南制造股份有限公司');
  assert.equal(proj.region, '华东');
  const [c] = await sql`SELECT * FROM contracts WHERE contract_no = 'QY-2026-T09'`;
  assert.equal(Number(c.amount), 800000);
  assert.equal(c.project_id, proj.id);
  const [st] = await sql`SELECT stage FROM projects WHERE id = ${proj.id}`;
  assert.equal(st.stage, '进行中');
});

test('回款登记：第一句话抽出金额和日期，只追问合同', async () => {
  let r = await turn(finance, { text: '华东能源回款30万，今天到账，第二期' });
  assert.equal(r.status, 'ready');
  assert.equal(r.payload.contract_id, ids.contractId);
  assert.equal(r.payload.amount, 300000);
  assert.equal(r.payload.received_date, '2026-12-13');
  assert.equal(r.payload.installment, 2);
  const p = await guideSubmit(sql, finance, r.session_id, r.payload);
  assert.ok(['pending', 'executed'].includes(p.status));
});

test('合同登记中说“新项目”转到项目登记并带上已填信息', async () => {
  let r = await turn(pm, { text: '帮我新添加一个项目的合同，金额50万' });
  assert.equal(r.scene.code, 'contract.register');
  assert.equal(r.ask, 'company_id');
  r = await turn(pm, { session_id: r.session_id, text: '华东能源' });
  assert.equal(r.ask, 'project_id');
  assert.ok(r.chips.some((c) => c.label === '新项目'));
  r = await turn(pm, { session_id: r.session_id, text: '新项目' });
  assert.equal(r.scene.code, 'project.register');
  assert.equal(r.ask, 'name');
  const f = Object.fromEntries(r.filled.map((x) => [x.key, x.value]));
  assert.equal(f.company_name, '华东能源集团有限公司');
  assert.equal(f.stage, '进行中');
  assert.match(f.contract_amount, /500,000/);
});

test('进度变更：项目名模糊匹配，可点选候选；会话只属于本人', async () => {
  let r = await turn(pm, { text: '华东能源数据治理一期进入已完成' });
  assert.equal(r.scene.code, 'project.advance');
  assert.equal(r.ask, 'progress');
  assert.ok(r.filled.some((x) => x.key === 'project_id' && x.value.includes('华东能源数据治理一期')));
  assert.ok(r.filled.some((x) => x.key === 'stage' && x.value === '已完成'));
  await assert.rejects(guideSubmit(sql, finance, r.session_id, {}), /会话不存在/);
  const r2 = await turn(finance, { session_id: r.session_id, text: '50%' });
  assert.equal(r2.status, 'choose');
});

test('一句话说全：项目名、客户、未签合同、相对计划日期都能直接抽出', async () => {
  const r = await turn(pm, { text: '帮我登记一个新项目，叫冒烟二号数据资产盘点，客户是西南制造，负责人李四，还没签合同，计划明年1月开始做3个月' });
  const f = Object.fromEntries(r.filled.map((x) => [x.key, x.value]));
  assert.equal(f.name, '冒烟二号数据资产盘点');
  assert.equal(f.company_name, '西南制造股份有限公司');
  assert.equal(f.pm_name, '李四');
  assert.equal(f.stage, '合同前');
  assert.equal(f.planned_start, '2027-01-01');
  assert.equal(f.planned_end, '2027-03-31');
  assert.equal(r.ask, 'plan_man_days');
});

test('计划日期与基模回复解析', () => {
  assert.deepEqual(planFromText('下个月开始，周期半年', now), { start: '2027-01-01', end: '2027-06-30' });
  assert.deepEqual(planFromText('3月5日到6月30日', now), { start: '2027-03-05', end: '2027-06-30' });
  assert.deepEqual(parseJsonReply('好的：```json\n{"name":"甲"}\n```'), { name: '甲' });
  assert.equal(parseJsonReply('没有'), null);
});

test('口语说法：收了一笔款 / 新客户签单带队进场', async () => {
  assert.equal(detectScene('今天收了一笔款，中台互联的，100000'), 'receipt.register');
  assert.equal(detectScene('我们跟一家新客户签了个80万的单子，做主数据治理，王五带队，下周进场'), 'project.register');
  const r = await turn(finance, { text: '今天收了一笔款，华东能原的，100000' });
  assert.equal(r.scene.code, 'receipt.register');
  const f = Object.fromEntries(r.filled.map((x) => [x.key, x.value]));
  assert.match(f.amount, /100,000/);
  assert.equal(f.received_date, '2026-12-13');
  const p = await turn(pm, { text: '我们跟一家新客户签了个80万的单子，做主数据治理，王五带队，下周进场' });
  const g = Object.fromEntries(p.filled.map((x) => [x.key, x.value]));
  assert.equal(g.name, '主数据治理');
  assert.equal(g.pm_name, '王五');
  assert.equal(g.stage, '进行中');
  assert.equal(g.planned_start, '2026-12-14');
  assert.equal(p.ask, 'company_name');
});

test('历史对话与右侧查询栏：只看本人会话，金额只给财务/管理层', async () => {
  const mine = await listSessions(sql, pm);
  assert.ok(mine.length >= 1);
  assert.ok(!(await listSessions(sql, finance)).some((x) => mine.find((m) => m.id === x.id)));
  const s = await getSession(sql, pm, mine[0].id);
  assert.ok(s.messages.length >= 2);
  await assert.rejects(getSession(sql, finance, mine[0].id), /不存在/);
  const rf = await sidePanel(sql, finance, 'receipts', '华东');
  assert.ok(rf[0].amounts && rf[0].copy === 'QY-2026-001');
  const rp = await sidePanel(sql, pm, 'receipts', '华东');
  assert.equal(rp[0].amounts, null);
  assert.ok((await sidePanel(sql, pm, 'projects', '华东')).some((x) => x.copy === '华东能源数据治理一期'));
  assert.ok((await sidePanel(sql, pm, 'people', '')).some((x) => x.title === '王PM'));
});
