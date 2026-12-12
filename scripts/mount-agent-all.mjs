/* 把「投研助手」挂到所有项目协同里，方便演示时随时 @ 它
   用法：node scripts/mount-agent-all.mjs <adminPassword> */
const BASE = process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001';
const PASSWORD = process.argv[2] || '';
const AGENT_ID = process.env.AGENT_ID || 'e06f3cf4-71e9-416f-9cdc-83525260ef7a';
if (!PASSWORD) throw new Error('缺少 admin 密码参数');

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  return { ok: res.ok, status: res.status, json, text };
}

const login = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
const token = login.json.token || (login.json.data && login.json.data.token);
const list = await api('/api/collab/projects', { token });
const projects = list.json.data || list.json.rows || [];
const arr = Array.isArray(projects) ? projects : (projects.items || []);

let mounted = 0;
let skipped = 0;
for (const p of arr) {
  const r = await api(`/api/collab/projects/${p.id}/agents`, {
    method: 'POST', token, body: { agent_key: `ai:${AGENT_ID}` },
  });
  if (r.ok) { mounted += 1; console.log('mounted:', p.name); }
  else { skipped += 1; }
}
console.log(`\n共 ${arr.length} 个项目：新挂 ${mounted}，已在项目中 ${skipped}`);
