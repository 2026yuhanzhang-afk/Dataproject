/**
 * 通用 MCP Streamable HTTP 客户端。
 * 用于携程商旅 AI 开放平台等企业 MCP 服务；不绑定具体工具名，由调用方按工具描述选择。
 */
import process from 'node:process';

function asJson(value, fallback = {}) {
  try {
    const parsed = JSON.parse(String(value || ''));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function loadMcpConfig(prefix = 'CTRIP') {
  const key = String(prefix || 'CTRIP').toUpperCase();
  return {
    url: String(process.env[`${key}_MCP_URL`] || '').trim(),
    token: String(process.env[`${key}_MCP_TOKEN`] || '').trim(),
    headers: asJson(process.env[`${key}_MCP_HEADERS`], {}),
    timeoutMs: Math.max(3000, Math.min(120000, Number(process.env[`${key}_MCP_TIMEOUT_MS`] || 20000))),
    protocolVersion: String(process.env[`${key}_MCP_PROTOCOL_VERSION`] || '2024-11-05'),
  };
}

function parseSse(text) {
  const messages = [];
  for (const block of String(text || '').split(/\n\n+/)) {
    const data = block.split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    if (!data || data === '[DONE]') continue;
    try { messages.push(JSON.parse(data)); } catch {}
  }
  return messages;
}

async function readRpcResponse(res) {
  const contentType = String(res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  if (!text.trim()) return null;
  if (contentType.includes('text/event-stream')) {
    const messages = parseSse(text);
    return messages.length ? messages[messages.length - 1] : null;
  }
  try { return JSON.parse(text); } catch { return null; }
}

export function createMcpClient(config = loadMcpConfig()) {
  let sessionId = '';
  let initialized = false;
  let nextId = 1;

  const configured = Boolean(config.url);
  const endpoint = config.url;

  function headers() {
    const h = {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': config.protocolVersion,
      ...(config.headers || {}),
    };
    if (config.token) h.authorization = `Bearer ${config.token}`;
    if (sessionId) h['mcp-session-id'] = sessionId;
    return h;
  }

  async function send(method, params = {}, { notification = false } = {}) {
    if (!configured) throw new Error('MCP 服务地址未配置');
    const id = notification ? undefined : nextId++;
    const body = { jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notification ? {} : { id }) };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const sid = res.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    if (notification) {
      if (!res.ok && res.status !== 202) throw new Error(`MCP ${method} HTTP ${res.status}`);
      return null;
    }
    const payload = await readRpcResponse(res);
    if (!res.ok) {
      const msg = payload?.error?.message || payload?.message || `HTTP ${res.status}`;
      throw new Error(`MCP ${method} 失败：${msg}`);
    }
    if (!payload) throw new Error(`MCP ${method} 返回为空`);
    if (payload.error) throw new Error(payload.error.message || `MCP ${method} 错误`);
    return payload.result;
  }

  async function initialize() {
    if (initialized) return { ok: true };
    const result = await send('initialize', {
      protocolVersion: config.protocolVersion,
      capabilities: {},
      clientInfo: { name: 'ly-aivestor-ctrip-cli', version: '1.0.0' },
    });
    await send('notifications/initialized', {}, { notification: true }).catch(() => {});
    initialized = true;
    return result;
  }

  async function listTools() {
    await initialize();
    const all = [];
    let cursor;
    for (let page = 0; page < 20; page += 1) {
      const result = await send('tools/list', cursor ? { cursor } : {});
      const tools = Array.isArray(result?.tools) ? result.tools : [];
      all.push(...tools);
      cursor = result?.nextCursor || '';
      if (!cursor || !tools.length) break;
    }
    return all;
  }

  async function callTool(name, args = {}) {
    await initialize();
    const result = await send('tools/call', { name, arguments: args || {} });
    return result;
  }

  async function health() {
    if (!configured) {
      return { ok: false, configured: false, mode: 'unconfigured', message: '未配置携程商旅 MCP 地址' };
    }
    try {
      const server = await initialize();
      const tools = await listTools();
      return {
        ok: true, configured: true, mode: 'live',
        server: server?.serverInfo || null,
        tool_count: tools.length,
        tools: tools.map((t) => ({ name: t.name, description: t.description || '' })),
        message: `MCP 连接正常，共 ${tools.length} 个工具`,
      };
    } catch (error) {
      return { ok: false, configured: true, mode: 'live', error: String(error?.message || error) };
    }
  }

  return { configured, endpoint, initialize, listTools, callTool, health };
}
