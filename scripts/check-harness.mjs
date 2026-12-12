/* 跑 DeepSeek Harness 接入的 7 项自检并打印结果
   用法：node scripts/check-harness.mjs <adminPassword> [--start] */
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
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 500)}`);
  return json;
}

const login = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
const token = login.token || (login.data && login.data.token);

if (process.argv.includes('--start')) {
  try {
    const started = await api('/api/ai/harness/start', { method: 'POST', token, body: {} });
    console.log('[start] ok');
  } catch (e) {
    console.log('[start] failed:', e.message.slice(0, 500));
  }
}

const rt = await api('/api/ai/harness/runtime', { token });
const d = rt.data || {};
console.log('running:', d.running, '| endpoint:', d.endpoint || '-', '| port:', d.port || '-', '| pid:', d.pid || '-');
for (const c of d.checks || []) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.key || c.name}  ${c.message || ''}`);
}
if (d.last_error) console.log('last_error:', String(d.last_error).slice(-600));
