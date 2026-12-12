#!/usr/bin/env node
/* 协同引擎设置检查：读配置 / 切引擎 / 跑一轮真实问答
   用法:
     node scripts/test-collab-engine.mjs <admin密码> show
     node scripts/test-collab-engine.mjs <admin密码> set auto
     node scripts/test-collab-engine.mjs <admin密码> set harness [harnessId]
     node scripts/test-collab-engine.mjs <admin密码> set model [modelId]
     node scripts/test-collab-engine.mjs <admin密码> ask [fund|ops|project]
*/
const BASE = (process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
const [password, action = 'show', arg1, arg2] = process.argv.slice(2);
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
  try { json = JSON.parse(text); } catch { /* noop */ }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const login = await api('/auth/login', { method: 'POST', body: { username: 'admin', password } });
const token = login.token;
console.log('登录：', login.user.full_name, login.user.role);

const brief = (d) => {
  const p = d.pref || {};
  const e = d.effective || {};
  console.log(`模式=${p.mode}  harness_id=${p.harness_id || '-'}  model_id=${p.model_id || '-'}`);
  console.log(`实际生效=${e.kind} / ${e.label || '-'}  ${e.error ? '错误: ' + e.error : ''}`);
  console.log(`候选：Harness ${d.harnesses.map((h) => `${h.name}(${h.status}${h.has_key ? '/有Key' : '/无Key'})`).join(', ') || '无'}`);
  console.log(`      基模 ${d.models.map((m) => `${m.name}(${m.status}${m.has_key ? '/有Key' : '/无Key'})`).join(', ') || '无'}`);
  return d;
};

if (action === 'show') {
  const d = (await api('/collab-engine', { token })).data;
  brief(d);
  if (d.effective.note) console.log('说明：', d.effective.note);
} else if (action === 'set') {
  const mode = arg1;
  if (!['auto', 'harness', 'model'].includes(mode)) { console.error('mode 只能是 auto / harness / model'); process.exit(1); }
  const body = { mode };
  const cur = (await api('/collab-engine', { token })).data;
  if (mode === 'model') {
    const modelId = arg2 || (cur.models.find((m) => m.status === 'active' && m.has_key) || {}).id;
    if (!modelId) { console.error('没有可用基模（需状态应用且有 Key）'); process.exit(1); }
    body.model_id = modelId;
  }
  if (mode === 'harness' && arg2) body.harness_id = arg2;
  const d = (await api('/collab-engine', { method: 'PUT', token, body })).data;
  console.log('已保存 →');
  brief(d);
} else if (action === 'ask') {
  const space = arg1 || 'fund';
  const question = process.env.QUESTION || '@财务尽调 Agent 一句话说明这只基金的认缴规模，并说明你是查了哪个命令或接口，还是只能根据上下文推断。';
  let url = '';
  let mentionId = 'finance';
  let mentionName = '财务尽调 Agent';
  if (space === 'fund') {
    const list = (await api('/fund-collab/funds', { token })).data || [];
    const target = list.find((f) => f.name.includes(process.env.FUND_NAME || '科创二期')) || list[0];
    console.log('基金协同：', target.name);
    url = `/fund-collab/funds/${target.id}/messages`;
  } else if (space === 'ops') {
    const list = (await api('/ops-collab/projects', { token })).data || [];
    const target = list[0];
    console.log('运营协同：', target.name);
    url = `/ops-collab/projects/${target.id}/messages`;
    mentionId = 'ops';
    mentionName = '运营协同 Agent';
  } else {
    const list = (await api('/collab/projects', { token })).data || [];
    const target = list.find((p) => String(p.name).includes(process.env.PROJECT_NAME || '灵枢')) || list[0];
    console.log('项目协同：', target.name);
    url = `/collab/projects/${target.id}/messages`;
  }
  console.log('\n--- ask ---\n' + question);
  const started = Date.now();
  const res = await api(url, { method: 'POST', token, body: { content: question, mentions: [{ type: 'agent', id: mentionId, name: mentionName }] } });
  const msgs = (res.data && res.data.messages) || [];
  const reply = msgs.filter((m) => m.sender_type === 'agent').pop();
  console.log(`\n--- reply (${((Date.now() - started) / 1000).toFixed(1)}s) ---`);
  console.log(reply ? reply.content : '（没有 Agent 回复）');
} else {
  console.error('未知动作：', action);
  process.exit(1);
}
