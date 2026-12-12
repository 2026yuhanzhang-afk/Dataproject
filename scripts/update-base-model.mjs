/* 把平台「基模接口」里的 DeepSeek 换成真实密钥，让未绑 Harness 的智能体也能直接可用
   用法：NEW_DEEPSEEK_KEY=sk-... node scripts/update-base-model.mjs <adminPassword> */
const BASE = process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001';
const PASSWORD = process.argv[2] || '';
const API_KEY = process.env.NEW_DEEPSEEK_KEY || '';
if (!PASSWORD) throw new Error('缺少 admin 密码参数');
if (!API_KEY) throw new Error('缺少 NEW_DEEPSEEK_KEY 环境变量');

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 400)}`);
  return json;
}

const login = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
const token = login.token || (login.data && login.data.token);

const list = await api('/api/ai/models', { token });
const models = list.data || list.rows || [];
const deepseek = models.find((m) => String(m.vendor || '').includes('DeepSeek')) || models[0];
if (!deepseek) throw new Error('没有基模接口记录');

const updated = await api(`/api/ai/models/${deepseek.id}`, {
  method: 'PATCH',
  token,
  body: {
    api_key: API_KEY,
    name: 'DeepSeek-V4.1-Flash',
    model_id: 'deepseek-flash',
    base_url: 'https://api.deepseek.com/v1',
    temperature: 0.3,
    max_tokens: 8192,
    status: 'active',
    note: 'DeepSeek 官方开放平台，与 Harness 共用同一账号密钥',
  },
});
console.log('deepseek model:', JSON.stringify({
  id: updated.data.id, name: updated.data.name, model_id: updated.data.model_id,
  base_url: updated.data.base_url, mask: updated.data.api_key_mask, status: updated.data.status,
}, null, 2));

// 其余演示基模没有真实密钥，置为 standby 避免误用报错
for (const m of models) {
  if (m.id === deepseek.id) continue;
  if (String(m.note || '').includes('演示用')) {
    await api(`/api/ai/models/${m.id}`, { method: 'PATCH', token, body: { status: 'standby' } });
    console.log('standby:', m.name);
  }
}

// 用平台自己的接口真实测一次（未绑 Harness 的智能体走这条链路）
const t = await api(`/api/ai/models/${deepseek.id}/test`, { method: 'POST', token, body: {} });
console.log('model test:', JSON.stringify(t.data || t).slice(0, 300));
