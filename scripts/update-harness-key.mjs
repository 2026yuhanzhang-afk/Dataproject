/* 更新 DeepSeek Harness 接入的 API Key / 模型 / 备注（走系统自身 API，保证加密一致）
   用法：node scripts/update-harness-key.mjs <adminPassword> [apiKey] */
const BASE = process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3001';
const PASSWORD = process.argv[2] || '';
const API_KEY = process.argv[3] || process.env.NEW_DEEPSEEK_KEY || '';
const MODEL = process.env.NEW_DSH_MODEL || 'deepseek-flash';
const TRACKING = process.env.NEW_DSH_TRACKING || '876f4b1a-801c-4e87-9fbf-13f8fda34fb2';
const KEY_NAME = process.env.NEW_DSH_KEY_NAME || 'aivestor';

if (!PASSWORD) throw new Error('缺少 admin 密码参数');
if (!API_KEY) throw new Error('缺少 API Key 参数');

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const login = await api('/api/auth/login', {
  method: 'POST',
  body: { username: 'admin', password: PASSWORD },
});
const token = login.token || (login.data && login.data.token);
if (!token) throw new Error('登录未返回 token: ' + JSON.stringify(login).slice(0, 200));

const list = await api('/api/ai/harnesses', { token });
const rows = (list.data || list.rows || []).filter((r) => /Harness/i.test(String(r.name || '')));
if (!rows.length) throw new Error('未找到 Harness 接入');
const row = rows[0];

const note = [
  `DeepSeek 官方开放平台 · key 名称：${KEY_NAME}`,
  `Tracking ID：${TRACKING}`,
  'Node 24 + dsh 0.2.2-rc.5 安装于服务器 /opt/node24，DSH_HOME=/opt/dsh-home',
  '模型 id 必须是 deepseek-flash / deepseek-v4-pro',
].join('；');

const updated = await api(`/api/ai/harnesses/${row.id}`, {
  method: 'PATCH',
  token,
  body: {
    api_key: API_KEY,
    auth_type: 'api-key',
    model: MODEL,
    note,
  },
});

const data = updated.data || {};
console.log(JSON.stringify({
  id: row.id,
  name: data.name,
  model: data.model,
  api_key_mask: data.api_key_mask,
  auth_type: data.auth_type,
  status: data.status,
  has_enc: !!data.api_key_enc,
}, null, 2));
