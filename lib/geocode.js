/* 地址解析（地理编码）：把管理员输入的地址/地点名称解析成经纬度。
 * 依次尝试：高德 Web 服务（配置 AMAP_KEY 时）→ 百度地图检索 → Photon(OSM)。
 * 返回统一为 GCJ-02 坐标，与前端高德路网瓦片对齐。
 */
import gcoord from 'gcoord';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CN_BBOX = { minLng: 73, maxLng: 136, minLat: 3, maxLat: 54 };
const cache = new Map();
const CACHE_TTL = 10 * 60 * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inChina = (lng, lat) => Number.isFinite(lng) && Number.isFinite(lat)
  && lng >= CN_BBOX.minLng && lng <= CN_BBOX.maxLng && lat >= CN_BBOX.minLat && lat <= CN_BBOX.maxLat;

async function getJson(url, extraHeaders = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': UA, ...extraHeaders } });
    if (!r.ok) return null;
    const text = await r.text();
    try { return JSON.parse(text); } catch { return null; }
  } catch { return null; } finally { clearTimeout(timer); }
}

/* ---------- 高德（需 AMAP_KEY，官方接口，最准） ---------- */
async function amapSearch(q) {
  const key = process.env.AMAP_KEY || process.env.AMAP_WEB_KEY;
  if (!key) return [];
  const url = `https://restapi.amap.com/v3/place/text?key=${encodeURIComponent(key)}&keywords=${encodeURIComponent(q)}&offset=6&page=1&extensions=base`;
  const j = await getJson(url);
  const list = Array.isArray(j?.pois) ? j.pois : [];
  return list.map((p) => {
    const [lng, lat] = String(p.location || '').split(',').map(Number);
    return {
      name: p.name || q,
      address: [Array.isArray(p.pname) ? '' : p.pname, Array.isArray(p.cityname) ? '' : p.cityname, Array.isArray(p.adname) ? '' : p.adname, p.address].filter(Boolean).join(''),
      lat, lng, source: 'amap',
    };
  }).filter((x) => inChina(x.lng, x.lat));
}

/* ---------- 百度（免 key：先取建议词再做详情） ---------- */
async function baiduSuggest(q) {
  const j = await getJson(`https://map.baidu.com/su?wd=${encodeURIComponent(q)}&cid=0&type=0&pc_ver=2`, { referer: 'https://map.baidu.com/' });
  const rows = Array.isArray(j?.s) ? j.s : [];
  return rows.map((line) => {
    const parts = String(line).split('$');
    // 格式：城市$区县$$名称$城市码$uid$
    return { city: parts[0] || '', area: parts[1] || '', name: parts[3] || '', cid: parts[4] || '0', uid: parts[5] || '' };
  }).filter((x) => x.uid).slice(0, 3);
}

function pickBaiduMc(geo) {
  // geo 形如 "1|12621409.04,2628265.61;12621409.04,2628265.61|..."，取第一组墨卡托坐标
  const m = String(geo || '').match(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

async function baiduSearch(q) {
  const sugs = await baiduSuggest(q);
  const out = [];
  for (const s of sugs) {
    const j = await getJson(`https://map.baidu.com/?qt=inf&uid=${encodeURIComponent(s.uid)}&c=${encodeURIComponent(s.cid || '0')}`, { referer: 'https://map.baidu.com/' });
    const c = j?.content;
    if (!c) { await sleep(260); continue; }
    const mc = pickBaiduMc(c.geo);
    if (mc) {
      const [lng, lat] = gcoord.transform(mc, gcoord.BD09MC, gcoord.GCJ02);
      if (inChina(lng, lat)) {
        out.push({
          name: c.name || s.name,
          address: c.addr || [s.city, s.area].filter(Boolean).join(''),
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          source: 'baidu',
        });
      }
    }
    await sleep(260);
  }
  return out;
}

/* ---------- Photon / OSM（兜底，覆盖一般） ---------- */
async function photonSearch(q) {
  const j = await getJson(`https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}`);
  const feats = Array.isArray(j?.features) ? j.features : [];
  return feats.map((f) => {
    const p = f.properties || {};
    const [lng, lat] = (f.geometry?.coordinates || []).map(Number);
    const [glng, glat] = gcoord.transform([lng, lat], gcoord.WGS84, gcoord.GCJ02);
    return {
      name: p.name || q,
      address: [p.country, p.state, p.city, p.district, p.street, p.housenumber].filter(Boolean).join(' '),
      lat: Number(glat.toFixed(6)),
      lng: Number(glng.toFixed(6)),
      source: 'osm',
    };
  }).filter((x) => inChina(x.lng, x.lat));
}

function dedupe(list) {
  const seen = new Set();
  const out = [];
  for (const c of list) {
    const key = `${c.name}|${Math.round(c.lat * 10000)}|${Math.round(c.lng * 10000)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export async function geocodeAddress(rawQuery) {
  const query = String(rawQuery || '').trim().slice(0, 120);
  if (query.length < 2) return [];
  const hit = cache.get(query);
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.list;

  let list = [];
  for (const fn of [amapSearch, baiduSearch, photonSearch]) {
    try {
      list = await fn(query);
    } catch { list = []; }
    list = dedupe(list || []).slice(0, 6);
    if (list.length) break;
  }
  cache.set(query, { at: Date.now(), list });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return list;
}
