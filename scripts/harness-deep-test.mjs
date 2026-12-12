/* 触发 /api/ai/harness/test（含真实模型调用 + OA CLI 体检）
   用法：node scripts/harness-deep-test.mjs <adminPassword> */
const BASE = process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001';
const PASSWORD = process.argv[2] || '';
if (!PASSWORD) throw new Error('缺少 admin 密码参数');

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 600)}`);
  return json;
}

const login = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
const token = login.token || (login.data && login.data.token);

console.log('== deep test (真实调用模型) ==');
const t = await api('/api/ai/harness/test', { method: 'POST', token, body: {} });
const d = t.data || {};
console.log('test_ok     :', d.test_ok);
console.log('version     :', d.version);
console.log('model_test  :', JSON.stringify(d.model_test));
console.log('cli_status  :', d.cli_status, d.cli_signal || '');
console.log('cli_ok      :', d.cli && d.cli.ok);
console.log('cli_stdout  :', String(d.cli_stdout || '').slice(0, 300));
console.log('cli_error   :', String(d.cli_error || '').slice(0, 600));

console.log('\n== runtime 7 项 ==');
const rt = await api('/api/ai/harness/runtime', { token });
const r = rt.data || {};
console.log('running:', r.running, '| port:', r.port || '-', '| pid:', r.pid || '-');
for (const c of r.checks || []) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.key || c.name}  ${c.message || ''}`);
