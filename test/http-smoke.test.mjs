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

  const dash = await api('GET', '/api/qy/dashboard', financeToken);
  const ytd = dash.json.data.find((c) => c.code === 'receipts_ytd');
  assert.equal(ytd.value, 300000);
  const det = await api('GET', '/api/qy/metrics/receipts_ytd/detail', financeToken);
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

test('前端页面可访问且引入了新系统脚本', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /qy-page\.js\?v=\d+/);
  const js = await fetch(base + '/qy-page.js');
  assert.equal(js.status, 200);
});
