/* 端到端验证「投研助手」：挂到项目 → @它对话 → 打印真实回复
   用法：node scripts/test-agent-e2e.mjs <adminPassword> [projectIdOrName] */
const BASE = process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001';
const PASSWORD = process.argv[2] || '';
const TARGET = process.argv[3] || '智源深算';
const AGENT_ID = process.env.AGENT_ID || 'e06f3cf4-71e9-416f-9cdc-83525260ef7a';
const AGENT_KEY = process.env.AGENT_KEY || `ai:${AGENT_ID}`;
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

const list = await api('/api/collab/projects', { token });
const projects = list.data || list.rows || list.projects || [];
const arr = Array.isArray(projects) ? projects : (projects.items || []);
const project = arr.find((p) => String(p.name || '').includes(TARGET)) || arr[0];
if (!project) throw new Error('没有可用项目');
console.log('project:', project.name, project.id);

const key = AGENT_KEY;
try {
  await api(`/api/collab/projects/${project.id}/agents`, {
    method: 'POST', token, body: { agent_key: key },
  });
  console.log('agent mounted:', key);
} catch (e) {
  console.log('mount skip:', e.message.slice(0, 200));
}

const question = process.env.QUESTION
  || `@${process.env.AGENT_NAME || '投研助手'} 用两句话说明你能为这个项目做什么，并说明你会优先看哪些台账数据。`;
console.log('\n--- ask ---\n' + question);
const started = Date.now();
const sent = await api(`/api/collab/projects/${project.id}/messages`, {
  method: 'POST',
  token,
  body: { content: question, mentions: [{ type: 'agent', id: key, name: process.env.AGENT_NAME || '投研助手' }] },
});
const msgs = (sent.data && sent.data.messages) || [];
const reply = msgs.filter((m) => m.sender_type === 'agent').pop();
console.log(`\n--- reply (${Date.now() - started}ms) ---`);
if (!reply) console.log('(无 agent 回复)', JSON.stringify(sent).slice(0, 400));
else console.log(String(reply.content || '').slice(0, 3000));
