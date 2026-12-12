import crypto from 'node:crypto';

const SECRET_KEY = crypto.createHash('sha256')
  .update(process.env.OA_TOOL_SECRET || 'lingyi-oa-toolbox-v1')
  .digest();

const AUTH_LABELS = {
  none: '无需鉴权',
  bearer: 'Bearer Token',
  header: '请求头密钥',
  query: 'Query 参数密钥',
  basic: 'Basic 用户名 / 密码',
  qcc: '企查查签名（AppKey + SecretKey）',
};

export function authLabel(type) {
  return AUTH_LABELS[type] || AUTH_LABELS.none;
}

export function encryptToolSecret(value) {
  const plain = String(value == null ? '' : value);
  if (!plain) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SECRET_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptToolSecret(value) {
  if (!value) return '';
  const text = String(value);
  if (!text.startsWith('v1:')) return text;
  const [, ivB64, tagB64, dataB64] = text.split(':');
  try {
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', SECRET_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function secretHint(value) {
  const plain = String(value == null ? '' : value);
  if (!plain) return '';
  return plain.length <= 4 ? plain : plain.slice(-4);
}

export function sanitizeTool(row) {
  if (!row) return row;
  const next = { ...row };
  delete next.api_key_enc;
  delete next.api_secret_enc;
  next.has_key = Boolean(row.api_key_enc);
  next.has_secret = Boolean(row.api_secret_enc);
  next.api_key_hint = row.api_key_hint || '';
  next.auth_label = authLabel(row.auth_type);
  next.params = Array.isArray(row.params) ? row.params : [];
  next.request_headers = row.request_headers || {};
  next.query_template = row.query_template || {};
  next.body_template = row.body_template || {};
  next.test_params = row.test_params || {};
  return next;
}

function renderTemplate(value, params) {
  if (Array.isArray(value)) return value.map((item) => renderTemplate(item, params));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = renderTemplate(item, params);
    return out;
  }
  if (typeof value !== 'string') return value;
  const exact = value.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
  if (exact) {
    const key = exact[1];
    if (!(key in params)) throw new Error(`缺少参数：${key}`);
    return params[key];
  }
  return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    if (!(key in params)) throw new Error(`缺少参数：${key}`);
    const val = params[key];
    return val == null ? '' : String(val);
  });
}

function renderUrlTemplate(value, params) {
  return String(value || '').replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    if (!(key in params)) throw new Error(`缺少参数：${key}`);
    return encodeURIComponent(params[key] == null ? '' : String(params[key]));
  });
}

function collectPlaceholders(value, out = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g)) out.add(match[1]);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectPlaceholders(item, out));
    return out;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((item) => collectPlaceholders(item, out));
  }
  return out;
}

function toHeaderValue(value) {
  if (value == null) return '';
  return String(value);
}

function applyQuery(url, query) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) return;
  for (const [key, value] of Object.entries(query)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value)) {
      url.searchParams.delete(key);
      value.forEach((item) => url.searchParams.append(key, String(item)));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
}

function maskPreviewUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    for (const key of ['key', 'token', 'access_token', 'apikey', 'api_key', 'secret', 'secretKey']) {
      if (url.searchParams.has(key)) url.searchParams.set(key, '***');
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

function pathValue(data, path) {
  if (!path) return data;
  const parts = String(path).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = data;
  for (const part of parts) {
    if (cur == null) return null;
    cur = cur[part];
  }
  return cur == null ? null : cur;
}

export function buildExternalRequest(tool, params = {}) {
  const endpoint = renderUrlTemplate(tool.endpoint_url, params);
  if (!/^https?:\/\//i.test(endpoint)) throw new Error('API 地址需以 http:// 或 https:// 开头');
  const url = new URL(endpoint);
  const method = String(tool.method || 'GET').toUpperCase();
  const headers = { Accept: 'application/json', 'User-Agent': 'Lingyi-OA-Toolbox/1.0' };
  const customHeaders = tool.request_headers && typeof tool.request_headers === 'object' ? tool.request_headers : {};
  for (const [key, value] of Object.entries(customHeaders)) {
    headers[key] = renderTemplate(toHeaderValue(value), params);
  }

  const query = renderTemplate(tool.query_template || {}, params);
  applyQuery(url, query);

  const authType = tool.auth_type || 'none';
  const apiKey = String(tool.api_key || '');
  const apiSecret = String(tool.api_secret || '');
  const keyName = String(tool.auth_key_name || 'Authorization');
  const prefix = tool.auth_prefix == null ? '' : String(tool.auth_prefix);

  if (authType !== 'none') {
    if (!apiKey) throw new Error('未配置 API Key / AppKey');
  }
  if (authType === 'bearer') {
    headers[keyName || 'Authorization'] = (prefix || 'Bearer ') + apiKey;
  } else if (authType === 'header') {
    headers[keyName || 'Authorization'] = prefix + apiKey;
  } else if (authType === 'query') {
    url.searchParams.set(keyName || 'key', apiKey);
  } else if (authType === 'basic') {
    headers.Authorization = 'Basic ' + Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  } else if (authType === 'qcc') {
    if (!apiSecret) throw new Error('企查查签名需要 SecretKey');
    const timespan = String(Math.floor(Date.now() / 1000));
    const token = crypto.createHash('md5').update(apiKey + timespan + apiSecret).digest('hex').toUpperCase();
    headers.Token = token;
    headers.Timespan = timespan;
    url.searchParams.set('key', apiKey);
  }

  let body;
  if (!['GET', 'HEAD'].includes(method)) {
    const template = tool.body_template;
    const hasBody = template != null && template !== ''
      && !(typeof template === 'object' && !Array.isArray(template) && Object.keys(template).length === 0);
    if (hasBody) {
      const rendered = renderTemplate(template, params);
      if (typeof rendered === 'string') {
        body = rendered;
      } else if ((tool.content_type || 'application/json') === 'application/x-www-form-urlencoded') {
        const form = new URLSearchParams();
        Object.entries(rendered).forEach(([k, v]) => {
          if (v != null) form.set(k, String(v));
        });
        body = form.toString();
      } else {
        body = JSON.stringify(rendered);
      }
      const contentType = tool.content_type || 'application/json';
      if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = contentType;
    }
  }

  return {
    url: url.toString(),
    method,
    headers,
    body,
    timeoutMs: Math.min(30000, Math.max(1000, Number(tool.timeout_ms || 8000))),
    preview: { method, url: maskPreviewUrl(url.toString()) },
  };
}

export async function executeExternalTool(tool, params = {}) {
  const request = buildExternalRequest(tool, params);
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
      redirect: 'follow',
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    const picked = pathValue(data, tool.response_path);
    return {
      ok: response.ok,
      status: response.status,
      ms: Date.now() - started,
      request: request.preview,
      data: picked != null ? picked : data,
      raw: text.slice(0, 4000),
      error: response.ok ? '' : `HTTP ${response.status}`,
    };
  } catch (err) {
    const message = err && err.name === 'AbortError' ? `请求超时（${request.timeoutMs}ms）` : (err.message || '请求失败');
    return { ok: false, status: 0, ms: Date.now() - started, request: request.preview, data: null, raw: '', error: message };
  } finally {
    clearTimeout(timer);
  }
}

export function toolRuntime(row, overrides = {}) {
  return {
    ...row,
    ...overrides,
    api_key: overrides.api_key !== undefined ? overrides.api_key : decryptToolSecret(row.api_key_enc),
    api_secret: overrides.api_secret !== undefined ? overrides.api_secret : decryptToolSecret(row.api_secret_enc),
  };
}

export function validateToolDraft(config) {
  if (!String(config.name || '').trim()) throw new Error('请填写工具名称');
  if (!String(config.code || '').trim()) throw new Error('请填写工具编码');
  if (!String(config.endpoint_url || '').trim()) throw new Error('请填写 API 地址');
  if (!/^https?:\/\//i.test(String(config.endpoint_url))) throw new Error('API 地址需以 http:// 或 https:// 开头');
  const method = String(config.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].includes(method)) throw new Error('请求方式不支持');
  for (const [label, value, allowArray] of [
    ['Query 参数模板', config.query_template, false],
    ['Body 模板', config.body_template, true],
    ['请求头', config.request_headers, false],
    ['调试参数', config.test_params, false],
  ]) {
    if (value != null && typeof value === 'object' && (allowArray || !Array.isArray(value))) continue;
    if (typeof value === 'string') {
      if (!value.trim()) continue;
      try { JSON.parse(value); } catch { throw new Error(`${label}不是合法 JSON`); }
      continue;
    }
    if (value == null || value === '') continue;
    throw new Error(`${label}需为 JSON 对象`);
  }
}

export function missingParams(tool, params = {}) {
  const set = new Set();
  collectPlaceholders(tool.endpoint_url, set);
  collectPlaceholders(tool.query_template, set);
  collectPlaceholders(tool.body_template, set);
  collectPlaceholders(tool.request_headers, set);
  return [...set].filter((key) => !(key in params));
}
