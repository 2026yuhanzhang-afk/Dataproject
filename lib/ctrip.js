/**
 * 携程商旅 AI 开放平台 MCP 适配层。
 * 只对接携程官方 MCP；没有配置 MCP 地址/凭证时明确返回未接入，不伪造实时库存。
 */
import process from 'node:process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { createMcpClient, loadMcpConfig } from './mcp.js';

const KIND_LABELS = { flight: '机票', train: '火车票', hotel: '酒店' };
const KIND_PATTERNS = {
  flight: [/flight/i, /机票/, /航班/, /air/i],
  train: [/train/i, /火车/, /高铁/, /12306/],
  hotel: [/hotel/i, /酒店/, /住宿/],
};
const SEARCH_WORDS = [/search/i, /query/i, /recommend/i, /list/i, /查询/, /搜索/, /推荐/];
const BOOK_WORDS = [/book/i, /booking/i, /create.*order/i, /order.*create/i, /下单/, /预订/];
const PLAN_WORDS = [/plan/i, /itinerary/i, /行程规划/, /规划/];

function boolEnv(name, fallback = false) {
  const value = process.env[name];
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function textOfTool(tool) {
  return `${tool?.name || ''} ${tool?.description || ''} ${tool?.title || ''}`.trim();
}

function scoreTool(tool, patterns, preferred = []) {
  const text = textOfTool(tool);
  let score = 0;
  for (const re of patterns) if (re.test(text)) score += 3;
  for (const re of preferred) if (re.test(text)) score += 4;
  if (patterns.some((re) => re.test(String(tool?.name || '')))) score += 2;
  return score;
}

function pickTool(tools, patterns, preferred = []) {
  return [...(tools || [])]
    .map((tool) => ({ tool, score: scoreTool(tool, patterns, preferred) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)[0]?.tool || null;
}

export function ctripConfig() {
  const mcp = loadMcpConfig('CTRIP');
  const mode = String(process.env.CTRIP_MODE || (mcp.url ? 'live' : 'unconfigured')).toLowerCase();
  return {
    ...mcp,
    mode: ['live', 'unconfigured'].includes(mode) ? mode : 'unconfigured',
    invoiceTitle: String(process.env.CTRIP_INVOICE_TITLE || ''),
    taxNo: String(process.env.CTRIP_TAX_NO || ''),
    invoiceEmail: String(process.env.CTRIP_INVOICE_EMAIL || ''),
  };
}

export function createCtripClient(config = ctripConfig()) {
  const mcp = createMcpClient(config);
  let toolCache = null;

  async function tools() {
    if (toolCache) return toolCache;
    toolCache = await mcp.listTools();
    return toolCache;
  }

  function configured() {
    return Boolean(config.url);
  }

  function ensureConfigured() {
    if (!configured()) {
      throw Object.assign(new Error('携程商旅 MCP 未配置'), { code: 'CTRIP_UNCONFIGURED' });
    }
  }

  async function health() {
    const info = await mcp.health();
    return { ...info, mode: configured() ? 'live' : 'unconfigured', invoice_title: config.invoiceTitle || '' };
  }

  async function listTools() {
    ensureConfigured();
    return tools();
  }

  async function callTool(name, args = {}) {
    ensureConfigured();
    const result = await mcp.callTool(name, args);
    return { result, normalized: unwrapMcpResult(result) };
  }

  function searchTool(kind) {
    return pickTool(toolCache || [], [...(KIND_PATTERNS[kind] || []), ...SEARCH_WORDS], SEARCH_WORDS);
  }

  async function search(kind, params = {}) {
    ensureConfigured();
    const all = await tools();
    const tool = String(process.env[`CTRIP_TOOL_${String(kind).toUpperCase()}`] || '').trim()
      ? all.find((t) => t.name === process.env[`CTRIP_TOOL_${String(kind).toUpperCase()}`])
      : searchTool(kind);
    if (!tool) throw new Error(`携程 MCP 未提供${KIND_LABELS[kind] || kind}查询工具`);
    const prompt = kind === 'hotel'
      ? `查询${params.city || params.to || ''} ${params.checkin || ''} 至 ${params.checkout || ''} 可预订酒店`
      : `查询${params.from || ''}到${params.to || ''} ${params.date || ''} 的${KIND_LABELS[kind]}`;
    const args = buildToolArgs(tool, { ...params, kind, query: prompt });
    const raw = await callTool(tool.name, args);
    const items = extractOfferList(raw.normalized, kind);
    return {
      ok: true, mode: 'live', kind, tool: tool.name, query: prompt,
      count: items.length, items: items.map((item) => normalizeOffer(item, kind)),
      raw: raw.normalized,
    };
  }

  async function plan(params = {}) {
    ensureConfigured();
    const all = await tools();
    const tool = pickTool(all, PLAN_WORDS, [/itinerary/i, /行程/]);
    const prompt = params.query || [
      params.from ? `从${params.from}出发` : '',
      params.to ? `到${params.to}` : '',
      params.earliest ? `最早${params.earliest}` : '',
      params.latest ? `最晚${params.latest}` : '',
      params.arrive_by ? `${params.arrive_by}前到达` : '',
      params.purpose ? `目的：${params.purpose}` : '',
      params.hotel ? `酒店偏好：${params.hotel}` : '',
      '请比较机场、车站和酒店，给出总门到门时间最短的方案',
    ].filter(Boolean).join('，');
    if (tool) {
      const args = buildToolArgs(tool, { ...params, query: prompt });
      const raw = await callTool(tool.name, args);
      return { ok: true, mode: 'live', tool: tool.name, query: prompt, raw: raw.normalized };
    }
    return { ok: true, mode: 'live', tool: null, query: prompt, note: 'MCP 未提供行程规划工具，已提示 Agent 逐项调用查询工具' };
  }

  async function book(params = {}) {
    ensureConfigured();
    if (!params.confirm) {
      throw new Error('真实预订必须显式传 --confirm 1，避免 Agent 误下单');
    }
    const all = await tools();
    const toolName = String(params.tool || process.env.CTRIP_TOOL_BOOK || '').trim();
    const tool = toolName ? all.find((t) => t.name === toolName) : pickTool(all, BOOK_WORDS, [/create.*order/i, /下单/]);
    if (!tool) throw new Error('携程 MCP 未提供预订/下单工具');
    const offer = params.offer && typeof params.offer === 'object' ? params.offer : { offer_id: params.offer_id || params.offer };
    const prompt = `为${params.traveler || '出行人'}预订${offer.title || offer.offer_id || '所选产品'}，支付方式由用户扫码支付`;
    const args = buildToolArgs(tool, {
      ...params, ...offer, offer, query: prompt,
      traveler: params.traveler || '', passenger: params.passenger || params.traveler || '',
      phone: params.phone || '', invoice_title: params.invoice_title || config.invoiceTitle,
      tax_no: params.tax_no || config.taxNo,
    });
    const raw = await callTool(tool.name, args);
    const output = unwrapMcpResult(raw.result);
    const payment = extractPayment(output);
    const externalOrderId = extractOrderId(output);
    const result = {
      ok: true, mode: 'live', tool: tool.name, external_order_id: externalOrderId,
      payment: payment ? { ...payment, qr_data_url: await paymentQr(payment.url).catch(() => '') } : null,
      raw: output,
    };
    if (payment?.url) {
      const qrPath = path.join(String(process.env.TEMP_DIR || path.join(os.tmpdir(), 'aivestor-temp')), `ctrip-pay-${externalOrderId || Date.now()}.png`);
      fs.mkdirSync(path.dirname(qrPath), { recursive: true });
      await QRCode.toFile(qrPath, payment.url, { width: 360, margin: 2, errorCorrectionLevel: 'M' }).catch(() => {});
      if (fs.existsSync(qrPath)) result.payment.qr_path = qrPath;
    }
    return result;
  }

  async function order(orderId) {
    ensureConfigured();
    const all = await tools();
    const tool = pickTool(all, [/order/i, /订单/], [/detail/i, /query/i, /get/i]);
    if (!tool) throw new Error('携程 MCP 未提供订单查询工具');
    const args = buildToolArgs(tool, { order_id: orderId, orderId, query: `查询订单 ${orderId}` });
    const raw = await callTool(tool.name, args);
    return { ok: true, mode: 'live', tool: tool.name, order_id: orderId, raw: raw.normalized, payment: extractPayment(raw.normalized) };
  }

  return { configured, health, listTools, callTool, search, plan, book, order, extractPayment };
}

export async function paymentQr(url) {
  if (!url) return '';
  return QRCode.toDataURL(String(url), { width: 360, margin: 2, errorCorrectionLevel: 'M' });
}

/* ---------------------------------------------------------------- MCP 结果解析 */

export function unwrapMcpResult(result) {
  if (!result || typeof result !== 'object') return result;
  if (Array.isArray(result.content)) {
    const texts = result.content
      .filter((x) => x && x.type === 'text' && x.text)
      .map((x) => x.text);
    for (const text of texts) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {}
    }
    if (texts.length === 1) return texts[0];
    if (texts.length) return { text: texts.join('\n') };
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
  return result;
}

function extractOfferList(payload, kind) {
  const candidates = [];
  const seen = new Set();
  const visit = (value, depth = 0) => {
    if (depth > 7 || value == null || seen.has(value)) return;
    if (Array.isArray(value)) {
      const objects = value.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
      if (objects.length) candidates.push({ list: objects, depth });
      value.slice(0, 20).forEach((x) => visit(x, depth + 1));
      return;
    }
    if (typeof value === 'object') {
      seen.add(value);
      const preferredKeys = kind === 'hotel'
        ? ['hotels', 'hotelList', 'items', 'list', 'data', 'result']
        : ['flights', 'flightList', 'trains', 'trainList', 'items', 'list', 'data', 'result', 'recommendations'];
      for (const key of preferredKeys) if (Array.isArray(value[key])) visit(value[key], depth + 1);
      for (const [key, item] of Object.entries(value)) {
        if (preferredKeys.includes(key)) continue;
        if (item && typeof item === 'object') visit(item, depth + 1);
      }
    }
  };
  visit(payload);
  const scored = candidates
    .map((x) => ({ ...x, score: x.list.reduce((n, item) => n + offerScore(item, kind), 0) }))
    .sort((a, b) => b.score - a.score || a.depth - b.depth);
  return (scored[0]?.list || []).filter((item) => offerScore(item, kind) > 0);
}

function offerScore(item, kind) {
  if (!item || typeof item !== 'object') return 0;
  const text = JSON.stringify(item).slice(0, 3000);
  let score = 0;
  if (/price|amount|fare|价格|票价|房价/i.test(text)) score += 2;
  if (/title|name|flight|train|hotel|航班|车次|酒店/i.test(text)) score += 1;
  if (kind === 'flight' && /flight|航班|airport|机场/i.test(text)) score += 2;
  if (kind === 'train' && /train|车次|station|车站|高铁/i.test(text)) score += 2;
  if (kind === 'hotel' && /hotel|酒店|room|房型/i.test(text)) score += 2;
  return score;
}

function firstValue(obj, keys) {
  for (const key of keys) {
    const value = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return '';
}

function normalizeOffer(item, kind) {
  const raw = item && typeof item === 'object' ? item : { value: item };
  const title = String(firstValue(raw, ['title', 'name', 'flightNo', 'flight_no', 'trainNo', 'train_no', 'hotelName', 'hotel_name']) || '');
  const price = Number(firstValue(raw, ['price', 'totalPrice', 'total_price', 'amount', 'adultPrice', 'adult_price', 'lowestPrice', 'lowest_price', 'nightlyPrice', 'nightly_price']) || 0);
  const departAt = firstValue(raw, ['depart_at', 'departAt', 'departTime', 'depart_time', 'takeoffTime', 'startTime', 'checkin', 'checkin_date']);
  const arriveAt = firstValue(raw, ['arrive_at', 'arriveAt', 'arriveTime', 'arrive_time', 'landingTime', 'endTime', 'checkout', 'checkout_date']);
  const from = firstValue(raw, ['from', 'fromCity', 'from_city', 'depCity', 'dep_city', 'departure', 'origin', 'fromAirport', 'from_airport', 'fromStation', 'from_station']);
  const to = firstValue(raw, ['to', 'toCity', 'to_city', 'arrCity', 'arr_city', 'arrival', 'destination', 'toAirport', 'to_airport', 'toStation', 'to_station']);
  return {
    ...raw,
    vendor: 'ctrip',
    category: kind,
    offer_id: String(firstValue(raw, ['offer_id', 'offerId', 'id', 'productId', 'product_id', 'skuId', 'sku_id', 'flightId', 'flight_id', 'hotelId', 'hotel_id']) || ''),
    title: title || `${KIND_LABELS[kind] || kind}${price ? ` ¥${price}` : ''}`,
    from, to,
    depart_at: departAt, arrive_at: arriveAt,
    price: Number.isFinite(price) ? price : 0,
    raw,
  };
}

function buildToolArgs(tool, values) {
  const schema = tool?.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : {};
  const props = schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const keys = Object.keys(props);
  if (!keys.length) return { query: values.query || values.intent || '' };
  const out = {};
  const pick = (...names) => {
    for (const name of names) if (values[name] !== undefined && values[name] !== '') return values[name];
    return undefined;
  };
  for (const key of keys) {
    const lower = key.toLowerCase();
    let value;
    if (/^(query|keyword|keywords|text|prompt|intent|request|message)$/.test(lower)) value = pick('query', 'intent', 'keyword');
    else if (/(from|origin|depart|start|出发)/.test(lower)) value = pick('from', 'origin', 'from_city', 'fromCity');
    else if (/(to|dest|arriv|end|到达|目的)/.test(lower)) value = pick('to', 'destination', 'to_city', 'toCity');
    else if (/(checkin|check_in|入住)/.test(lower)) value = pick('checkin', 'checkin_date');
    else if (/(checkout|check_out|离店)/.test(lower)) value = pick('checkout', 'checkout_date');
    else if (/(date|day|日期)/.test(lower)) value = pick('date', 'depart_date', 'departDate');
    else if (/(city|城市)/.test(lower)) value = pick('city', 'to', 'from');
    else if (/(traveler|passenger|guest|name|姓名|出行人)/.test(lower)) value = pick('traveler', 'passenger', 'traveler_name', 'name');
    else if (/(phone|mobile|手机)/.test(lower)) value = pick('phone', 'mobile');
    else if (/(offer|product|sku|id|编号)/.test(lower)) value = pick('offer_id', 'offerId', 'product_id', 'id', 'order_id');
    else if (/(invoice|title|抬头)/.test(lower)) value = pick('invoice_title', 'title');
    else if (/(tax|税号)/.test(lower)) value = pick('tax_no', 'taxNo');
    else if (/(price|amount|金额)/.test(lower)) value = values.offer?.price ?? pick('price', 'amount');
    else if (/(confirm|确认)/.test(lower)) value = Boolean(values.confirm);
    else if (/(kind|type|类型)/.test(lower)) value = pick('kind');
    if (value !== undefined && value !== null && value !== '') out[key] = value;
  }
  for (const required of Array.isArray(schema.required) ? schema.required : []) {
    if (out[required] === undefined) out[required] = values.query || values.intent || '';
  }
  if (!Object.keys(out).length) out.query = values.query || values.intent || '';
  return out;
}

export function extractPayment(payload) {
  let found = null;
  const seen = new Set();
  const visit = (value, depth = 0) => {
    if (found || depth > 8 || value == null || seen.has(value)) return;
    if (typeof value === 'string') {
      if (/^https?:\/\//i.test(value) && /(pay|cashier|checkout|alipay|wechat|wxpay|二维码|payment)/i.test(value)) {
        found = { url: value, source: 'url' };
      }
      return;
    }
    if (typeof value !== 'object') return;
    seen.add(value);
    if (Array.isArray(value)) { value.forEach((x) => visit(x, depth + 1)); return; }
    for (const [key, item] of Object.entries(value)) {
      const lower = key.toLowerCase();
      if (typeof item === 'string' && /(pay.*url|payment.*url|h5.*url|redirect.*url|cashier.*url|checkout.*url|支付链接|支付地址)/i.test(lower) && /^https?:\/\//i.test(item)) {
        found = { url: item, source: key };
        return;
      }
      visit(item, depth + 1);
      if (found) return;
    }
  };
  visit(payload);
  return found;
}

export function extractOrderId(payload) {
  const seen = new Set();
  let found = '';
  const visit = (value, depth = 0) => {
    if (found || depth > 8 || value == null || seen.has(value)) return;
    if (typeof value !== 'object') return;
    seen.add(value);
    if (Array.isArray(value)) { value.forEach((x) => visit(x, depth + 1)); return; }
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' || typeof item === 'number') {
        if (/^(order_id|orderId|order_no|orderNo|ticketOrderId|ticket_order_id)$/i.test(key)) { found = String(item); return; }
      }
      visit(item, depth + 1);
      if (found) return;
    }
  };
  visit(payload);
  return found;
}

export function assertCtripLive() {
  if (!boolEnv('CTRIP_ALLOW_SANDBOX', false) && !ctripConfig().url) {
    throw Object.assign(new Error('携程商旅 MCP 未配置，请先在 CLI 连接中填写 CTRIP_MCP_URL 与凭证'), { code: 'CTRIP_UNCONFIGURED' });
  }
}
