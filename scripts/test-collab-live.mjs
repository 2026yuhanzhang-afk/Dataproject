#!/usr/bin/env node
/* 协同 Agent 真实调用检查：基金协同 / 运营协同
   用法:
     node scripts/test-collab-live.mjs <admin密码> fund
     node scripts/test-collab-live.mjs <admin密码> ops
   可选环境变量：FUND_NAME / OPS_NAME 指定记录名，QUESTION 覆盖问题
*/
const BASE = (process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const [password, mode = 'fund'] = process.argv.slice(2);
if (!password) { console.error('缺少 admin 密码'); process.exit(1); }

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(BASE + '/api' + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const login = await api('/auth/login', { method: 'POST', body: { username: 'admin', password } });
const token = login.token;
const me = login.user;
console.log('登录：', me.full_name, me.role);

if (mode === 'fund') {
  const list = (await api('/fund-collab/funds', { token })).data || [];
  console.log(`基金协同：${list.length} 个基金`);
  const target = list.find((f) => process.env.FUND_NAME && f.name.includes(process.env.FUND_NAME)) || list[0];
  console.log('目标基金：', target.name, `(${target.message_count} 条历史消息)`);
  const detail = (await api(`/fund-collab/funds/${target.id}`, { token })).data;
  const agents = (detail.agents || detail.detail?.agents || []).map((a) => a.agent_key);
  console.log('已挂 Agent：', agents.join(', ') || '（空）');
  const agentKey = process.env.AGENT_KEY || 'finance';
  const agentName = process.env.AGENT_NAME || '财务尽调 Agent';
  const question = process.env.QUESTION
    || `@${agentName} 用真实数据回答：这只基金的认缴规模、已实缴、已投项目数和当前 DPI / TVPI 分别是多少？数据从哪个接口取的？`;
  console.log('\n--- ask ---\n' + question);
  const started = Date.now();
  const res = await api(`/fund-collab/funds/${target.id}/messages`, {
    method: 'POST',
    token,
    body: { content: question, mentions: [{ type: 'agent', id: agentKey, name: agentName }] },
  });
  const msgs = res.data.messages || [];
  const reply = msgs.filter((m) => m.sender_type === 'agent').pop();
  console.log(`\n--- reply (${((Date.now() - started) / 1000).toFixed(1)}s) ---`);
  console.log(reply ? reply.content : '（没有 Agent 回复）');
} else {
  const list = (await api('/ops-collab/projects', { token })).data || [];
  console.log(`运营协同：${list.length} 个空间`);
  const target = list.find((p) => process.env.OPS_NAME && p.name.includes(process.env.OPS_NAME)) || list[0];
  console.log('目标空间：', target.name, `(${target.message_count} 条历史消息)`);
  const agentKey = process.env.AGENT_KEY || 'ops';
  const agentName = process.env.AGENT_NAME || '运营协同 Agent';
  const question = process.env.QUESTION
    || `@${agentName} 用真实数据回答：这个协同空间里现在有几名成员、分别是谁？本周还有哪些待办没关闭？数据从哪个接口取的？`;
  console.log('\n--- ask ---\n' + question);
  const started = Date.now();
  const res = await api(`/ops-collab/projects/${target.id}/messages`, {
    method: 'POST',
    token,
    body: { content: question, mentions: [{ type: 'agent', id: agentKey, name: agentName }] },
  });
  const msgs = res.data.messages || [];
  const reply = msgs.filter((m) => m.sender_type === 'agent').pop();
  console.log(`\n--- reply (${((Date.now() - started) / 1000).toFixed(1)}s) ---`);
  console.log(reply ? reply.content : '（没有 Agent 回复）');
}
