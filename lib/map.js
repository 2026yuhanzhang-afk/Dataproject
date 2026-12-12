/**
 * 高德地图 Web 服务 CLI 适配层。
 * 只负责地址解析、路径耗时、路网矩阵与出发时间倒推，不编造航班/酒店价格。
 */
import process from 'node:process';

const AMAP_BASE = String(process.env.AMAP_BASE_URL || 'https://restapi.amap.com').replace(/\/+$/, '');
const CITY_COORDS = {
  上海: [121.4737, 31.2304], 北京: [116.4074, 39.9042], 深圳: [114.0579, 22.5431],
  广州: [113.2644, 23.1291], 杭州: [120.1551, 30.2741], 南京: [118.7969, 32.0603],
  成都: [104.0665, 30.5723], 武汉: [114.3054, 30.5931], 西安: [108.9398, 34.3416],
  重庆: [106.5516, 29.563], 苏州: [120.5853, 31.2989], 厦门: [118.0894, 24.4798],
};
const MODE_ENDPOINTS = {
  transit: '/v5/direction/transit/integrated',
  driving: '/v5/direction/driving',
  walking: '/v5/direction/walking',
  riding: '/v5/direction/riding',
  bicycling: '/v5/direction/bicycling',
};
const MODE_LABELS = { transit: '公交/地铁', driving: '驾车', walking: '步行', riding: '骑行', bicycling: '骑行', taxi: '打车' };

function key() { return String(process.env.AMAP_KEY || process.env.AMAP_WEB_KEY || '').trim(); }
function mode() { return String(process.env.MAP_MODE || (key() ? 'live' : 'unconfigured')).toLowerCase(); }
function live() { return mode() === 'live' && Boolean(key()); }
function approx() { return mode() === 'approx'; }

export function mapConfig() {
  return {
    provider: 'amap',
    mode: live() ? 'live' : (approx() ? 'approx' : 'unconfigured'),
    configured: live(),
    base_url: AMAP_BASE,
  };
}

function assertConfigured() {
  if (!live() && !approx()) throw Object.assign(new Error('高德地图未配置 AMAP_KEY'), { code: 'MAP_UNCONFIGURED' });
}

async function getJson(pathname, params = {}) {
  const query = new URLSearchParams({ key: key(), ...params });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3000, Number(process.env.MAP_TIMEOUT_MS || 12000)));
  let res;
  try {
    res = await fetch(`${AMAP_BASE}${pathname}?${query}`, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`高德 HTTP ${res.status}`);
  if (String(data.status || '1') !== '1') throw new Error(`高德接口失败：${data.info || data.infocode || '未知错误'}`);
  return data;
}

function parsePoint(value) {
  if (!value) return null;
  if (typeof value === 'object' && Number(value.lng) && Number(value.lat)) return [Number(value.lng), Number(value.lat)];
  const text = String(value);
  const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export async function geocode(address, city = '') {
  assertConfigured();
  const text = String(address || '').trim();
  if (!text) throw new Error('请提供地址');
  if (approx()) return approxGeocode(text, city);
  const data = await getJson('/v3/geocode/geo', { address: text, ...(city ? { city } : {}) });
  const geo = (data.geocodes || [])[0];
  if (!geo) throw new Error(`地址无法解析：${text}`);
  const point = parsePoint(geo.location);
  return {
    address: text, formatted_address: geo.formatted_address || text,
    lng: point?.[0], lat: point?.[1], city: geo.city || city,
    citycode: geo.citycode || '', adcode: geo.adcode || '', level: geo.level || '',
  };
}

function approxGeocode(text, city) {
  const baseCity = Object.keys(CITY_COORDS).find((name) => text.includes(name)) || String(city || '').replace(/市$/, '');
  const center = CITY_COORDS[baseCity] || CITY_COORDS['上海'];
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const lng = center[0] + ((h % 2000) - 1000) / 100000;
  const lat = center[1] + (((Math.floor(h / 2000) % 2000) - 1000) / 100000);
  return { address: text, formatted_address: text, lng, lat, city: baseCity, citycode: '', adcode: '', level: '估算' };
}

async function routeLive(from, to, travelMode, departAt) {
  const path = MODE_ENDPOINTS[travelMode] || MODE_ENDPOINTS.transit;
  const params = {
    origin: `${from.lng},${from.lat}`,
    destination: `${to.lng},${to.lat}`,
    show_fields: 'cost',
  };
  if (travelMode === 'transit') {
    params.city1 = from.adcode || from.citycode || from.city;
    params.city2 = to.adcode || to.citycode || to.city;
    const dt = localParts(departAt);
    params.date = dt.date;
    params.time = dt.time;
    params.strategy = '0';
  } else if (travelMode === 'driving') {
    params.strategy = '32';
  }
  const data = await getJson(path, params);
  const route = data.route || {};
  const path0 = (route.paths || [])[0] || {};
  const transit0 = (route.transits || [])[0] || {};
  const chosen = travelMode === 'transit' ? transit0 : path0;
  const durationSec = Number(chosen?.cost?.duration || chosen?.duration || 0);
  const distanceM = Number(chosen?.distance || 0);
  const legs = travelMode === 'transit' ? transitLegs(chosen) : pathLegs(path0);
  return {
    mode: travelMode, mode_label: MODE_LABELS[travelMode] || travelMode,
    distance_m: distanceM, duration_min: Math.max(1, Math.round(durationSec / 60)),
    transfers: Math.max(0, Number(chosen?.transfers || 0)),
    walking_m: Number(chosen?.walking_distance || 0),
    summary: transitSummary(chosen, travelMode), legs,
    provider: 'amap', raw_status: data.status,
  };
}

function routeApprox(from, to, travelMode) {
  const distance = haversine(from.lng, from.lat, to.lng, to.lat) * 1.28;
  const speed = travelMode === 'walking' ? 4.5 : travelMode === 'bicycling' || travelMode === 'riding' ? 12 : travelMode === 'driving' ? 28 : 18;
  const wait = travelMode === 'transit' ? 10 : 3;
  return {
    mode: travelMode, mode_label: MODE_LABELS[travelMode] || travelMode,
    distance_m: Math.round(distance), duration_min: Math.max(3, Math.round((distance / 1000 / speed) * 60 + wait)),
    transfers: travelMode === 'transit' ? 1 : 0, walking_m: travelMode === 'transit' ? 600 : 0,
    summary: `${MODE_LABELS[travelMode] || travelMode}估算`, legs: [],
    provider: 'approx', estimated: true,
  };
}

function haversine(lng1, lat1, lng2, lat2) {
  const R = 6371000, rad = (v) => (v * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function transitLegs(transit) {
  return (transit?.segments || []).flatMap((seg) => {
    const out = [];
    if (seg.walking?.distance) out.push({ type: 'walk', distance_m: Number(seg.walking.distance), duration_min: Math.round(Number(seg.walking.duration || 0) / 60), text: '步行' });
    if (seg.bus?.buslines?.[0]) {
      const line = seg.bus.buslines[0];
      out.push({ type: 'bus', line: line.name || '', from: line.departure_stop?.name || '', to: line.arrival_stop?.name || '', duration_min: Math.round(Number(line.duration || 0) / 60), distance_m: Number(line.distance || 0) });
    }
    if (seg.railway) out.push({ type: 'rail', line: seg.railway.name || '铁路', duration_min: Math.round(Number(seg.railway.time || 0) / 60), distance_m: Number(seg.railway.distance || 0) });
    if (seg.taxi?.distance) out.push({ type: 'taxi', distance_m: Number(seg.taxi.distance), duration_min: Math.round(Number(seg.taxi.duration || 0) / 60), text: '打车' });
    return out;
  });
}

function pathLegs(path) {
  return (path?.steps || []).map((step) => ({
    type: 'road', instruction: step.instruction || '', road: step.road || '', distance_m: Number(step.step_distance || 0),
    duration_min: Math.round(Number(step.cost?.duration || step.duration || 0) / 60),
  }));
}

function transitSummary(transit, travelMode) {
  if (travelMode !== 'transit') return MODE_LABELS[travelMode] || travelMode;
  const lines = (transit?.segments || []).flatMap((seg) => {
    const names = [];
    if (seg.bus?.buslines?.[0]?.name) names.push(seg.bus.buslines[0].name);
    if (seg.railway?.name) names.push(seg.railway.name);
    return names;
  });
  const walk = Number(transit?.walking_distance || 0);
  return [lines.join(' → '), walk ? `步行${Math.round(walk)}米` : ''].filter(Boolean).join(' · ') || '公交/地铁';
}

export async function route({ from, to, mode: travelMode = 'transit', departAt = new Date() }) {
  assertConfigured();
  const a = typeof from === 'string' ? await geocode(from) : from;
  const b = typeof to === 'string' ? await geocode(to) : to;
  const m = String(travelMode || 'transit').toLowerCase();
  const normalized = ['transit', 'driving', 'walking', 'riding', 'bicycling'].includes(m) ? m : 'transit';
  return live() ? routeLive(a, b, normalized, departAt) : routeApprox(a, b, normalized);
}

export async function planDeparture({ from, to, arriveBy, bufferMin = 30, mode: travelMode = 'transit' }) {
  const arrive = parseLocalDateTime(arriveBy);
  if (!arrive) throw new Error('arrive-by 格式应为 YYYY-MM-DD HH:mm');
  const buffer = Math.max(0, Number(bufferMin) || 0);
  const firstProbe = new Date(arrive.getTime() - (buffer + 60) * 60000);
  const first = await route({ from, to, mode: travelMode, departAt: firstProbe });
  let recommended = new Date(arrive.getTime() - (buffer + first.duration_min) * 60000);
  const second = await route({ from, to, mode: travelMode, departAt: recommended });
  if (Math.abs(second.duration_min - first.duration_min) >= 8) {
    recommended = new Date(arrive.getTime() - (buffer + second.duration_min) * 60000);
  }
  return {
    arrive_by: formatLocal(arrive), recommended_depart_at: formatLocal(recommended),
    buffer_min: buffer, route: second,
    total_min: buffer + second.duration_min,
  };
}

export async function poiAround({ center, keywords = '酒店', radius = 3000, limit = 10, city = '' }) {
  assertConfigured();
  const c = typeof center === 'string' ? await geocode(center, city) : center;
  if (!live()) {
    return { provider: 'approx', center: c, items: [] };
  }
  const data = await getJson('/v3/place/around', {
    location: `${c.lng},${c.lat}`, keywords, radius: String(Math.max(500, Number(radius) || 3000)),
    offset: String(Math.max(1, Math.min(25, Number(limit) || 10))), page: '1', extensions: 'base',
  });
  const items = (data.pois || []).map((p) => {
    const point = parsePoint(p.location);
    return {
      name: p.name || '', address: p.address || '', type: p.type || '',
      lng: point?.[0], lat: point?.[1], distance_m: Number(p.distance || 0),
    };
  });
  return { provider: 'amap', center: c, items };
}

export async function hubCandidates({ near, kind = 'airport', radius = 50000, limit = 8 }) {
  const keywords = kind === 'train' ? '火车站|高铁站' : '机场';
  const result = await poiAround({ center: near, keywords, radius, limit: Math.max(limit * 2, 12) });
  const items = result.items.filter((x) => {
    const text = `${x.name}${x.type}`;
    return kind === 'train' ? /(火车站|高铁|车站|铁路)/.test(text) : /(机场|航站楼)/.test(text);
  }).slice(0, limit);
  return { ...result, items };
}

export async function hotelCandidates({ near, radius = 3000, limit = 8 }) {
  const result = await poiAround({ near, keywords: '酒店', radius, limit });
  return { ...result, items: result.items.slice(0, limit) };
}

export async function matrix({ from, to, mode: travelMode = 'transit', departAt = new Date() }) {
  const origins = Array.isArray(from) ? from : [from];
  const targets = Array.isArray(to) ? to : [to];
  const rows = [];
  for (const a of origins) {
    for (const b of targets) {
      try {
        const r = await route({ from: a, to: b, mode: travelMode, departAt });
        rows.push({ from: typeof a === 'string' ? a : a.address || '', to: typeof b === 'string' ? b : b.address || '', ...r });
      } catch (error) {
        rows.push({ from: typeof a === 'string' ? a : a.address || '', to: typeof b === 'string' ? b : b.address || '', error: String(error.message || error) });
      }
    }
  }
  return rows;
}

export async function health() {
  const cfg = mapConfig();
  if (!live() && !approx()) return { ok: false, ...cfg, message: '未配置 AMAP_KEY' };
  if (approx()) return { ok: true, ...cfg, message: '地图为估算模式，仅用于接通测试' };
  try {
    const geo = await geocode('上海市人民广场');
    return { ok: true, ...cfg, sample: geo, message: '高德 Web 服务连接正常' };
  } catch (error) {
    return { ok: false, ...cfg, error: String(error.message || error) };
  }
}

function localParts(value) {
  const d = value instanceof Date ? value : parseLocalDateTime(value) || new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const parts = Object.fromEntries(fmt.formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function parseLocalDateTime(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const text = String(value || '').trim();
  if (!text) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text) ? text.replace(' ', 'T') + ':00+08:00' : text;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocal(value) {
  const p = localParts(value);
  return `${p.date} ${p.time}`;
}
