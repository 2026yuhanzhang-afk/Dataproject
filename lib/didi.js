/**
 * 滴滴企业开放平台客户端。
 *
 * 真实模式（live）调用滴滴企业版用车 API：
 *   授权认证 → 价格预估 → 获取请求 id → 发单 → 订单详情 → 按行程开票 → 电子票据查询
 * 未配置凭证时自动进入 sandbox 模式，仅生成本地可核对的模拟行程与模拟票据，不会向滴滴发单。
 *
 * 环境变量：
 *   DIDI_CLIENT_ID / DIDI_CLIENT_SECRET / DIDI_SIGN_KEY / DIDI_PHONE / DIDI_COMPANY_ID
 *   DIDI_MODE=live|sandbox（默认按凭证是否齐全自动判断）
 *   DIDI_BASE_URL（默认 https://api.es.xiaojukeji.com）
 *   DIDI_INVOICE_TITLE / DIDI_TAX_NO（发票抬头与税号）
 */
import crypto from 'node:crypto';

const DEFAULT_BASE = 'https://api.es.xiaojukeji.com';
const tokenCache = new Map();

const PRODUCTS = [
  { name: '快车', product_category: 5000, require_level: 600, rule: 301, base: 26, factor: 1 },
  { name: '舒适专车', product_category: 5005, require_level: 100, rule: 201, base: 62, factor: 1.7 },
  { name: '出租车', product_category: 5004, require_level: 1100, rule: 101, base: 30, factor: 1.1 },
];

const CITY_CENTERS = {
  上海: { lat: 31.2304, lng: 121.4737, city_id: 1 },
  北京: { lat: 39.9042, lng: 116.4074, city_id: 1 },
  深圳: { lat: 22.5431, lng: 114.0579, city_id: 20 },
  广州: { lat: 23.1291, lng: 113.2644, city_id: 4 },
  杭州: { lat: 30.2741, lng: 120.1551, city_id: 8 },
  南京: { lat: 32.0603, lng: 118.7969, city_id: 6 },
  成都: { lat: 30.5728, lng: 104.0668, city_id: 17 },
  武汉: { lat: 30.5928, lng: 114.3055, city_id: 14 },
  西安: { lat: 34.3416, lng: 108.9398, city_id: 10 },
  苏州: { lat: 31.2989, lng: 120.5853, city_id: 11 },
};

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function md5(text) {
  return crypto.createHash('md5').update(String(text), 'utf8').digest('hex');
}

function ts() {
  return Math.floor(Date.now() / 1000);
}

function localDateTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function didiSign(params, signKey) {
  const all = { ...params, sign_key: signKey };
  const str = Object.keys(all)
    .filter((k) => all[k] !== undefined && all[k] !== null && String(all[k]) !== '')
    .sort()
    .map((k) => `${k}=${String(all[k]).trim()}`)
    .join('&');
  return md5(str);
}

export function loadDidiConfig(env = process.env) {
  const cfg = {
    baseUrl: String(env.DIDI_BASE_URL || DEFAULT_BASE).replace(/\/+$/, ''),
    clientId: String(env.DIDI_CLIENT_ID || '').trim(),
    clientSecret: String(env.DIDI_CLIENT_SECRET || '').trim(),
    signKey: String(env.DIDI_SIGN_KEY || '').trim(),
    phone: String(env.DIDI_PHONE || '').trim(),
    companyId: String(env.DIDI_COMPANY_ID || '').trim(),
    invoiceTitle: String(env.DIDI_INVOICE_TITLE || '').trim(),
    taxNo: String(env.DIDI_TAX_NO || '').trim(),
  };
  const credentials = Boolean(cfg.clientId && cfg.clientSecret && cfg.signKey && cfg.phone);
  const requested = String(env.DIDI_MODE || '').trim().toLowerCase();
  cfg.mode = requested === 'live' || requested === 'sandbox' ? requested : (credentials ? 'live' : 'sandbox');
  cfg.canDispatch = cfg.mode === 'live' && credentials;
  cfg.canInvoice = cfg.canDispatch && Boolean(cfg.companyId);
  cfg.missing = [
    ['DIDI_CLIENT_ID', cfg.clientId], ['DIDI_CLIENT_SECRET', cfg.clientSecret],
    ['DIDI_SIGN_KEY', cfg.signKey], ['DIDI_PHONE', cfg.phone],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (!cfg.companyId) cfg.missing.push('DIDI_COMPANY_ID');
  return cfg;
}

function centerOf(name) {
  const text = String(name || '');
  const city = Object.keys(CITY_CENTERS).find((c) => text.includes(c)) || '上海';
  return { city, ...CITY_CENTERS[city] };
}

function sandboxPoint(name) {
  const base = centerOf(name);
  const seed = parseInt(hash(name).slice(0, 6), 16);
  return {
    city: base.city,
    city_id: base.city_id,
    lat: Number((base.lat + ((seed % 200) - 100) / 5000).toFixed(6)),
    lng: Number((base.lng + (((seed >> 7) % 200) - 100) / 5000).toFixed(6)),
  };
}

function normalizePoint(input = {}) {
  const lat = Number(input.lat ?? input.flat);
  const lng = Number(input.lng ?? input.flng);
  const name = String(input.name || input.address || '').trim();
  const fallback = sandboxPoint(name);
  return {
    ...input,
    name,
    lat: Number.isFinite(lat) ? lat : fallback.lat,
    lng: Number.isFinite(lng) ? lng : fallback.lng,
    city: input.city || fallback.city,
    city_id: input.city_id || fallback.city_id,
  };
}

function sandboxEstimate({ from, to, departureTime = '', products = '' }) {
  const start = normalizePoint(from);
  const end = normalizePoint(to);
  const seed = parseInt(hash(`${start.name}|${end.name}|${departureTime}`).slice(0, 6), 16);
  const km = Math.max(2.4, Math.min(38, Math.abs(start.lat - end.lat) * 111 + Math.abs(start.lng - end.lng) * 95));
  const wanted = String(products || '').split(',').map((x) => x.trim()).filter(Boolean).map(Number);
  const list = PRODUCTS.filter((p) => !wanted.length || wanted.includes(p.product_category));
  const offers = (list.length ? list : PRODUCTS).map((p, i) => {
    const price = Math.round((p.base + km * (2.2 + p.factor) + (seed % 13)) * 100) / 100;
    return {
      offer_id: `DIDI-SB-${hash(`${start.name}${end.name}${p.product_category}`)}`,
      vendor: 'didi',
      category: 'taxi',
      title: `${p.name} · ${start.name || '出发地'} → ${end.name || '目的地'}`,
      name: p.name,
      product_category: p.product_category,
      require_level: String(p.require_level),
      rule: p.rule,
      price,
      price_cents: Math.round(price * 100),
      distance_m: Math.round(km * 1000),
      distance_km: Number(km.toFixed(1)),
      minute: Math.max(6, Math.round(km * 2.4 + (seed % 7))),
      is_fixed_price: 0,
      dynamic_md5: md5(`didi-sandbox-${start.name}-${end.name}-${p.name}`),
      mode: 'sandbox',
      from: start.name,
      to: end.name,
      from_lat: start.lat, from_lng: start.lng,
      to_lat: end.lat, to_lng: end.lng,
      city_id: start.city_id, to_city_id: end.city_id,
      index: i,
    };
  });
  return { mode: 'sandbox', dynamic_md5: offers[0]?.dynamic_md5 || '', offers, distance_km: Number(km.toFixed(1)) };
}

export class DidiClient {
  constructor(config = loadDidiConfig()) {
    this.cfg = config;
    this.mode = config.canDispatch ? 'live' : 'sandbox';
  }

  get configured() { return this.cfg.canDispatch; }

  async ensureToken(force = false) {
    if (this.mode !== 'live') throw new Error('滴滴未配置凭证，当前为 sandbox 模式');
    const key = `${this.cfg.baseUrl}|${this.cfg.clientId}|${this.cfg.phone}`;
    const cached = tokenCache.get(key);
    if (!force && cached && cached.expiresAt > Date.now() + 60000) return cached.token;
    const timestamp = ts();
    const payload = {
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'client_credentials',
      phone: this.cfg.phone,
      timestamp,
    };
    payload.sign = didiSign(payload, this.cfg.signKey);
    const res = await this.rawFetch('/v2/Auth/authorize', { method: 'POST', json: payload });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.errno != null && Number(data.errno) !== 0) || !data.access_token) {
      throw this.errorOf(data, `授权失败 HTTP ${res.status}`);
    }
    tokenCache.set(key, { token: data.access_token, expiresAt: Date.now() + Math.max(60, Number(data.expires_in || 1800) - 60) * 1000 });
    return data.access_token;
  }

  async rawFetch(path, { method = 'GET', query, json } = {}) {
    const url = new URL(this.cfg.baseUrl + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && String(v) !== '') url.searchParams.set(k, String(v));
      }
    }
    const res = await fetch(url, {
      method,
      headers: {
        accept: 'application/json',
        ...(json ? { 'content-type': 'application/json' } : {}),
      },
      body: json ? JSON.stringify(json) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    return res;
  }

  errorOf(data, fallback) {
    const e = new Error(data?.errmsg || data?.error || fallback || '滴滴接口调用失败');
    e.code = data?.errno ?? data?.error_code;
    e.request_id = data?.request_id || '';
    e.raw = data;
    return e;
  }

  async request(path, { method = 'GET', params = {}, company = false } = {}) {
    const token = await this.ensureToken();
    const payload = {
      client_id: this.cfg.clientId,
      access_token: token,
      timestamp: ts(),
      ...params,
    };
    if (company) payload.company_id = this.cfg.companyId;
    payload.sign = didiSign(payload, this.cfg.signKey);
    const res = await this.rawFetch(path, method === 'GET' ? { query: payload } : { method: 'POST', json: payload });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.errno != null && Number(data.errno) !== 0)) throw this.errorOf(data, `HTTP ${res.status} ${path}`);
    return data;
  }

  async cityIdOf(point) {
    if (point.city_id) return Number(point.city_id);
    const data = await this.request('/v1/common/Cities/getCityIdByPoi', { params: { lat: point.lat, lng: point.lng } });
    return Number(data?.data?.cityid || 0);
  }

  async estimate({ from, to, departureTime = '', type = 0, passengerPhone = '', products = '', cityId, toCityId }) {
    const start = normalizePoint(from);
    const end = normalizePoint(to);
    if (!start.name || !end.name) throw new Error('请提供出发地与目的地');
    if (this.mode !== 'live') return sandboxEstimate({ from: start, to: end, departureTime, products });
    const city = Number(cityId || await this.cityIdOf(start));
    const toCity = Number(toCityId || await this.cityIdOf(end));
    if (!city || !toCity) throw new Error('无法解析滴滴城市 ID，请用 --city-id / --to-city-id 指定');
    const data = await this.request('/v2/common/estimatePrice', {
      params: {
        flat: start.lat, flng: start.lng, city,
        start_name: start.name.slice(0, 100), start_address: String(start.address || '').slice(0, 200),
        tlat: end.lat, tlng: end.lng, to_city: toCity,
        end_name: end.name.slice(0, 100), end_address: String(end.address || '').slice(0, 200),
        type, departure_time: departureTime || undefined,
        passenger_phone: passengerPhone,
        exposure_product_category: products || '5000,5005,5004',
      },
    });
    const dynamicMd5 = data.data?.dynamic_md5 || '';
    const offers = (data.data?.estimate_data || []).map((x, i) => ({
      offer_id: `DIDI-${dynamicMd5.slice(0, 8)}-${x.product_category}-${i}`,
      vendor: 'didi', category: 'taxi',
      title: `${x.name} · ${start.name} → ${end.name}`,
      name: x.name,
      product_category: x.product_category,
      require_level: String(x.require_level),
      rule: x.rule,
      price: Number((Number(x.price || 0) / 100).toFixed(2)),
      price_cents: Number(x.price || 0),
      distance_m: x.distance,
      distance_km: Number((Number(x.distance || 0) / 1000).toFixed(1)),
      minute: x.minute,
      is_fixed_price: x.is_fixed_price,
      dynamic_md5: dynamicMd5,
      mode: 'live',
      from: start.name, to: end.name,
      from_lat: start.lat, from_lng: start.lng,
      to_lat: end.lat, to_lng: end.lng,
      city_id: city, to_city_id: toCity,
      index: i,
    }));
    return { mode: 'live', dynamic_md5: dynamicMd5, offers };
  }

  async createRide({ offer, passengerPhone, departureTime = '', type = 0, extraInfo = '' }) {
    if (this.mode !== 'live') {
      const orderId = `SB${Date.now()}${crypto.randomInt(1000, 9999)}`;
      return {
        mode: 'sandbox', didi_order_id: orderId, status: 300, status_text: '已派单',
        driver: { name: '王师傅', phone: '13800000000', car: '白色 比亚迪秦', plate: '沪A·D12345' },
        estimate_price: offer.price, order_time: localDateTime(), offer,
      };
    }
    const idData = await this.request('/v1/order/Create/orderId');
    const orderId = idData?.data?.order_id;
    if (!orderId) throw new Error('滴滴未返回 order_id');
    const payload = {
      order_id: orderId,
      rule: Number(offer.rule),
      type: Number(type),
      passenger_phone: passengerPhone || undefined,
      city: Number(offer.city_id),
      flat: offer.from_lat, flng: offer.from_lng,
      start_name: String(offer.from || '').slice(0, 50),
      tlat: offer.to_lat, tlng: offer.to_lng,
      end_name: String(offer.to || '').slice(0, 50),
      clat: offer.from_lat, clng: offer.from_lng,
      departure_time: departureTime || undefined,
      require_level: String(offer.require_level),
      app_time: localDateTime(),
      dynamic_md5: offer.dynamic_md5,
      extra_info: extraInfo || undefined,
    };
    const data = await this.request('/v1/order/Create/request', { method: 'POST', params: payload });
    return { mode: 'live', ...data.data, didi_order_id: data.data?.order?.id || orderId, status: data.data?.order?.status };
  }

  async getOrderDetail(orderId) {
    if (this.mode !== 'live') throw new Error('sandbox 模式不查询滴滴订单详情');
    try {
      return await this.request('/v1/order/Detail/getOrderDetail', { params: { order_id: orderId } });
    } catch (e) {
      return this.request('/v1/order/Detail/getOrderDetail', { method: 'POST', params: { order_id: orderId } });
    }
  }

  async applyInvoice({ orderId, amount, email, title, taxNo, settleType = 1 }) {
    if (!this.cfg.canInvoice) throw new Error('缺少 DIDI_COMPANY_ID，无法申请发票');
    const invoiceNo = `${Date.now()}${crypto.randomInt(100000, 999999)}`;
    const data = await this.request('/river/Invoice/apply', {
      method: 'POST', company: true,
      params: {
        receiver_email: email,
        invoice_type: 3,
        invoice_content: '*运输服务*客运服务费',
        invoice_no: invoiceNo,
        invoice_title: title || this.cfg.invoiceTitle || '个人',
        tax_registration_number: taxNo || this.cfg.taxNo || undefined,
        settle_type: Number(settleType || 1),
        data: JSON.stringify({ total_price: Number(amount).toFixed(2), orders: [{ order_id: String(orderId), price: Number(amount).toFixed(2) }] }),
      },
    });
    return { invoice_id: data?.data?.invoice_id || '', invoice_no: invoiceNo, raw: data };
  }

  async queryInvoice(invoiceId) {
    if (!this.cfg.canInvoice) throw new Error('缺少 DIDI_COMPANY_ID，无法查询发票');
    const data = await this.request('/open-apis/v1/invoice/detail', {
      method: 'POST', company: true,
      params: { param_json: JSON.stringify({ batch_id: String(invoiceId) }) },
    });
    const list = data?.data?.invoice_info_list || [];
    const hit = list[0] || {};
    return {
      invoice_number: hit.invoice_number || '',
      apply_status_name: hit.apply_status_name || '',
      pdf_file_url: hit.pdf_file_url || '',
      ofd_file_url: hit.ofd_file_url || '',
      receiver_email: hit.receiver_email || '',
      raw: data,
    };
  }

  async download(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`发票文件下载失败 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20 * 1024 * 1024) throw new Error('发票文件超过 20MB');
    return buf;
  }

  sandboxInvoice({ orderNo, amount, email, title }) {
    return {
      invoice_id: `SBINV${Date.now()}${crypto.randomInt(100, 999)}`,
      invoice_no: `SB${Date.now()}`,
      invoice_number: `SB${String(Date.now()).slice(-12)}`,
      apply_status_name: '模拟已开具',
      pdf_file_url: '',
      receiver_email: email,
      amount: Number(amount || 0),
      title: title || '模拟抬头',
      sandbox: true,
      order_no: orderNo,
    };
  }

  async health() {
    if (this.mode !== 'live') {
      return {
        ok: true, mode: 'sandbox', configured: false,
        message: '未配置滴滴企业开放平台凭证，当前为 sandbox；不会真实叫车',
        missing: this.cfg.missing,
      };
    }
    await this.ensureToken();
    return { ok: true, mode: 'live', configured: true, message: '滴滴企业开放平台授权正常', company_id: this.cfg.companyId || null };
  }
}

export function createDidiClient(config) {
  return new DidiClient(config);
}

export { localDateTime, PRODUCTS };
