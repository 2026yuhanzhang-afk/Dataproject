// 冒烟测试：真实启动 server.js，验证基线登录 + /api/qy/* 主链路（对话 → 卡片 → 确认 → 看板）
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { freshDatabase, dbUrl, root, seedBasics } from './helpers.mjs';

const PORT = 3999;
const base = `http://127.0.0.1:${PORT}`;
let sql; let server; let ids; let adminToken; let financeToken;

async function api(method, url, token, body) {
  const res = await fetch(base + url, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function login(username, password) {
  const r = await api('POST', '/api/auth/login', null, { username, password });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.token;
}

before(async () => {
  sql = await freshDatabase('qy_http_test');
  ids = await seedBasics(sql);
  const hash = await bcrypt.hash('fin-pass-1', 10);
  await sql`INSERT INTO oa_users (username, password_hash, full_name, role) VALUES ('fin', ${hash}, '财务', 'finance')`;
  server = spawn(process.execPath, [path.join(root, 'server.js')], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: dbUrl('qy_http_test'), PORT: String(PORT), BIND: '127.0.0.1', QY_SNAPSHOTS: '0', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 50; i += 1) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch { /* 启动中 */ }
    await new Promise((r) => setTimeout(r, 200));
    if (i === 49) throw new Error('server 未能启动：\n' + log);
  }
  adminToken = await login('admin', '123456');
  financeToken = await login('fin', 'fin-pass-1');
});

after(async () => {
  server?.kill('SIGTERM');
  await sql?.end();
});

test('健康检查与基线登录正常', async () => {
  const r = await api('GET', '/api/health');
  assert.equal(r.json.ok, true);
  assert.ok(adminToken);
});

test('未登录访问 /api/qy 返回 401', async () => {
  const r = await api('GET', '/api/qy/dashboard');
  assert.equal(r.status, 401);
});

test('对话登记回款 → L2 卡片 → 财务确认 → 看板更新', async () => {
  const chat = await api('POST', '/api/qy/chat', adminToken, { text: '华东能源第一笔回款 30 万今天到账了' });
  assert.equal(chat.status, 200, JSON.stringify(chat.json));
  assert.equal(chat.json.data.kind, 'proposal');
  const p = chat.json.data.proposal;
  assert.equal(p.status, 'pending');
  assert.equal(p.payload.amount, 300000);

  const todo = await api('GET', '/api/qy/proposals?scope=todo', financeToken);
  assert.ok(todo.json.data.find((x) => x.id === p.id));

  const ok = await api('POST', `/api/qy/proposals/${p.id}/confirm`, financeToken, {});
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.data.status, 'executed');

  await sql`UPDATE contracts SET ledger_years = ARRAY[EXTRACT(year FROM CURRENT_DATE)::int]`;
  const dash = await api('GET', '/api/qy/dashboard', financeToken);
  const paid = dash.json.data.find((c) => c.code === 'paid_total');
  assert.equal(paid.value, 300000);
  const det = await api('GET', '/api/qy/metrics/paid_total/detail', financeToken);
  assert.equal(det.json.data.rows.length, 1);

  const comp = await api('GET', '/api/qy/compliance', adminToken);
  assert.equal(comp.json.data.passed, true);
});

test('缺字段时返回草稿卡片，不落提案', async () => {
  const r = await api('POST', '/api/qy/chat', adminToken, { text: '收到一笔回款' });
  assert.equal(r.json.data.kind, 'draft');
  assert.ok(r.json.data.missing.includes('amount'));
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM action_proposals`;
  assert.equal(n, 1);
});

test('业绩数据仅管理层可见；人天非管理层只看自己', async () => {
  const y = new Date().getFullYear();
  await sql`INSERT INTO person_performance (year, person_name, score) VALUES (${y}, '甲', 80)`;
  await sql`INSERT INTO person_man_days (year, person_name, total) VALUES (${y}, '甲', 100), (${y}, '财务', 50)`;
  assert.equal((await api('GET', '/api/qy/performance', financeToken)).status, 403);
  const ok = await api('GET', '/api/qy/performance', adminToken);
  assert.equal(ok.json.data.rows.length, 1);
  const md = await api('GET', '/api/qy/man-days', financeToken);
  assert.deepEqual(md.json.data.rows.map((r) => r.person_name), ['财务']);
  assert.equal((await api('GET', '/api/qy/man-days', adminToken)).json.data.rows.length, 2);
});

test('前端页面可访问且引入了新系统脚本', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /qy-page\.js\?v=\d+/);
  const js = await fetch(base + '/qy-page.js');
  assert.equal(js.status, 200);
});

test('首页工作台接口：管理员看到经营数字，财务看不到人员业绩', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /qy-workbench\.js\?v=\d+/);
  const a = await api('GET', '/api/qy/workbench', adminToken);
  assert.equal(a.status, 200);
  assert.ok(a.json.data.kpis && Array.isArray(a.json.data.ledger) && Array.isArray(a.json.data.years));
  const f = await api('GET', '/api/qy/workbench', financeToken);
  assert.ok(f.json.data.kpis);
  assert.equal(f.json.data.performance, undefined);
});

test('项目文档目录：默认 13 个目录，按名称归档旧文件，可建子目录、上传到目录、移动、删空目录', async () => {
  await sql`INSERT INTO project_resources (project_id, layer, title, file_name, file_url, status)
    VALUES (${ids.projectId}, 'upload', '第一次周会纪要', '周会纪要.docx', '/uploads/x.docx', 'pending')`;
  let r = await api('GET', `/api/collab/projects/${ids.projectId}/folders`, adminToken);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const top = r.json.data.filter((f) => !f.parent_id);
  assert.equal(top.length, 13);
  assert.deepEqual([top[0].name, top[12].name], ['01.需求管理', 'AD.会议管理']);
  const meeting = top.find((f) => f.name === 'AD.会议管理');
  const [moved] = await sql`SELECT folder_id FROM project_resources WHERE title = '第一次周会纪要'`;
  assert.equal(moved.folder_id, meeting.id);
  const blueprint = top.find((f) => f.name === '02.蓝图方案');
  r = await api('POST', `/api/collab/projects/${ids.projectId}/folders`, adminToken, { name: '主数据', parent_id: blueprint.id });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const sub = r.json.data;
  assert.equal((await api('POST', `/api/collab/projects/${ids.projectId}/folders`, adminToken, { name: '主数据', parent_id: blueprint.id })).status, 409);
  r = await api('POST', `/api/collab/projects/${ids.projectId}/resources`, adminToken, { file_name: 'mdm.pptx', file_url: '/uploads/mdm.pptx', title: 'MDM 方案', folder_id: sub.id });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.folder_id, sub.id);
  assert.equal((await api('DELETE', `/api/collab/folders/${sub.id}`, adminToken)).status, 400);
  assert.equal((await api('DELETE', `/api/collab/folders/${blueprint.id}`, adminToken)).status, 400);
  r = await api('PATCH', `/api/collab/resources/${r.json.data.id}/folder`, adminToken, { folder_id: blueprint.id });
  assert.equal(r.status, 200);
  assert.equal((await api('DELETE', `/api/collab/folders/${sub.id}`, adminToken)).status, 200);
  const res = await api('GET', `/api/collab/projects/${ids.projectId}/resources`, adminToken);
  assert.equal(res.json.folders.length, 13);
});

test('聊天附件：随消息发送并保存在消息上，可存入项目文档（不自动进项目文档）', async () => {
  const fsm = await import('node:fs');
  const name = `chat-${Date.now()}.txt`;
  fsm.writeFileSync(path.join(root, 'uploads', name), '会议纪要：下周进场');
  const before = await sql`SELECT count(*)::int AS n FROM project_resources WHERE project_id = ${ids.projectId} AND layer = 'upload'`;
  let r = await api('POST', `/api/collab/projects/${ids.projectId}/messages`, adminToken, {
    content: '', attachments: [{ file_name: '周会纪要.txt', file_url: `/uploads/${name}`, file_size: 30 }, { file_name: 'x', file_url: '/etc/passwd' }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const msg = r.json.data.messages[0];
  assert.equal(msg.attachments.length, 1);
  assert.equal(msg.content, '发送了 1 个附件');
  const after = await sql`SELECT count(*)::int AS n FROM project_resources WHERE project_id = ${ids.projectId} AND layer = 'upload'`;
  assert.equal(after[0].n, before[0].n);
  r = await api('POST', `/api/collab/messages/${msg.id}/attachments/save`, adminToken, { file_url: `/uploads/${name}` });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal((await api('POST', `/api/collab/messages/${msg.id}/attachments/save`, adminToken, { file_url: `/uploads/${name}` })).status, 409);
  fsm.unlinkSync(path.join(root, 'uploads', name));
});

test('Token 统计：只汇总逐次调用明细（按 Agent、账号、场景），不再摊派', async () => {
  const [admin] = await sql`SELECT id FROM oa_users WHERE username = 'admin'`;
  const empty = await api('GET', '/api/ai-token-stats?days=30', adminToken);
  assert.equal(empty.status, 200);
  assert.equal(empty.json.summary.calls, 0);
  assert.equal(empty.json.byUser.length, 0, '没有明细时不应出现按账号的数字');
  await sql`INSERT INTO ai_usage_events (user_id, user_name, agent, engine, model, place_type, place_key, place_label, input_tokens, output_tokens, usage_source)
    VALUES (${admin.id}, '管理员', '经营助理', 'harness', 'deepseek-flash', 'project', ${`project:${ids.projectId}`}, '华东能源数据治理一期', 1000, 200, 'provider'),
           (${admin.id}, '管理员', '个人助理', 'model', 'deepseek-chat', 'assistant', 'assistant', '个人助理', 300, 50, 'provider'),
           (NULL, '', '对话登记 · 字段抽取', 'model', 'deepseek-chat', 'guide', 'guide', '对话登记', 0, 0, 'none')`;
  const r = await api('GET', '/api/ai-token-stats?days=30', adminToken);
  assert.equal(r.json.summary.calls, 3);
  assert.equal(r.json.summary.input, 1300);
  assert.equal(r.json.summary.output, 250);
  assert.equal(r.json.byAgent[0].agent, '经营助理');
  assert.equal(r.json.byUser.find((u) => u.user_id === admin.id).tokens, 1550);
  assert.equal(r.json.heatmap.rows[0].type, 'assistant');
  assert.equal(r.json.meta.no_usage, 1);
  assert.equal(r.json.daily.reduce((s, d) => s + d.calls, 0), 3);
  const fin = await api('GET', '/api/ai-token-stats', financeToken);
  assert.equal(fin.status, 403);
});
