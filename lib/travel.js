/**
 * 差旅订单核心能力：航班 / 高铁票 / 宾馆的查询、预订、开票与发票匹配。
 * 供 Ctrip / 12306 外部 CLI、投行内部 CLI 与 OA 页面共用。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDidiClient, loadDidiConfig, localDateTime } from './didi.js';
import { sendSystemMail } from './mail.js';
import { createCtripClient, ctripConfig, paymentQr } from './ctrip.js';
import {
  mapConfig, route as mapRoute, planDeparture, hotelCandidates, hubCandidates,
  geocode, parseLocalDateTime, formatLocal,
} from './map.js';

export const TRAVEL_VENDORS = {
  ctrip: { name: '携程商旅', code: 'CT', categories: ['flight', 'hotel'] },
  rail12306: { name: '铁路12306', code: 'TR', categories: ['train'] },
  didi: { name: '滴滴出行', code: 'DD', categories: ['taxi'] },
};

export const TRAVEL_CATEGORY_LABELS = { flight: '机票', train: '高铁票', hotel: '宾馆', taxi: '打车' };
const TRAVEL_STATUS_LABELS = {
  booked: '已预订', ticketed: '已出票', checked_in: '已入住', completed: '已完成', cancelled: '已取消',
  dispatched: '已派单', in_trip: '行程中', paid: '已支付', refunded: '已退款',
};
const INVOICE_STATUS_LABELS = { none: '未开票', requested: '开票中', issued: '已开票', failed: '开票失败' };
const INVOICE_CATEGORY = { flight: '机票', train: '高铁', hotel: '住宿', taxi: '打车' };

/* 支付链接有效期（小时）。<=0 视为不设有效期，保持旧行为。
   真实付款交给供应商收银台（携程/滴滴），我们只负责把链接管起来：
   过期后不再展示二维码，重发时换新 token。 */
const PAY_TTL_HOURS = Number(process.env.TRAVEL_PAY_TTL_HOURS || 72);

const CITY_META = {
  上海: { code: 'SHA', airports: ['虹桥', '浦东'], stations: ['上海虹桥', '上海'], hotels: ['上海静安香格里拉', '上海外滩华尔道夫', '上海浦东丽思卡尔顿'] },
  北京: { code: 'BJS', airports: ['首都', '大兴'], stations: ['北京南', '北京西'], hotels: ['北京国贸大酒店', '北京王府井文华东方', '北京望京凯悦'] },
  深圳: { code: 'SZX', airports: ['宝安'], stations: ['深圳北', '深圳'], hotels: ['深圳湾万丽', '深圳福田香格里拉', '深圳南山希尔顿'] },
  广州: { code: 'CAN', airports: ['白云'], stations: ['广州南', '广州东'], hotels: ['广州四季酒店', '广州文华东方', '广州珠江新城康莱德'] },
  杭州: { code: 'HGH', airports: ['萧山'], stations: ['杭州东', '杭州'], hotels: ['杭州西子湖四季', '杭州柏悦', '杭州城中香格里拉'] },
  南京: { code: 'NKG', airports: ['禄口'], stations: ['南京南', '南京'], hotels: ['南京丽思卡尔顿', '南京金陵饭店', '南京洲际'] },
  成都: { code: 'CTU', airports: ['天府', '双流'], stations: ['成都东', '成都南'], hotels: ['成都太古里博舍', '成都丽思卡尔顿', '成都华尔道夫'] },
  武汉: { code: 'WUH', airports: ['天河'], stations: ['武汉', '汉口'], hotels: ['武汉光谷凯悦', '武汉万达瑞华', '武汉洲际'] },
  西安: { code: 'SIA', airports: ['咸阳'], stations: ['西安北', '西安'], hotels: ['西安W酒店', '西安丽思卡尔顿', '西安索菲特传奇'] },
  重庆: { code: 'CKG', airports: ['江北'], stations: ['重庆北', '重庆西'], hotels: ['重庆来福士洲际', '重庆尼依格罗', '重庆丽晶'] },
  苏州: { code: 'SZV', airports: [], stations: ['苏州北', '苏州'], hotels: ['苏州柏悦', '苏州W酒店', '苏州尼依格罗'] },
  厦门: { code: 'XMN', airports: ['高崎'], stations: ['厦门北', '厦门'], hotels: ['厦门康莱德', '厦门华尔道夫', '厦门万丽'] },
};
const AIRLINES = [
  ['MU', '东方航空'], ['CA', '中国国航'], ['CZ', '南方航空'], ['HU', '海南航空'],
  ['FM', '上海航空'], ['HO', '吉祥航空'], ['ZH', '深圳航空'], ['3U', '四川航空'],
];
const ROOM_TYPES = [
  { name: '高级大床房', factor: 1, breakfast: '含单早', cancel: '入住前 1 天可免费取消' },
  { name: '豪华双床房', factor: 1.12, breakfast: '含双早', cancel: '入住前 1 天可免费取消' },
  { name: '行政大床房', factor: 1.45, breakfast: '含双早', cancel: '不可取消' },
  { name: '特惠大床房', factor: 0.82, breakfast: '不含早', cancel: '入住前 1 天可免费取消' },
  { name: '套房', factor: 1.9, breakfast: '含双早', cancel: '不可取消' },
];
const HOTEL_BRANDS = ['香格里拉', '华尔道夫', '丽思卡尔顿', '文华东方', '四季', '柏悦', 'W酒店', '康莱德', '尼依格罗', '万丽', '希尔顿', '洲际', '凯悦', '索菲特', '金陵饭店', '博舍', '瑞华', '丽晶'];

function hotelBrand(name) {
  return HOTEL_BRANDS.find((brand) => String(name || '').includes(brand)) || '其他';
}

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pad2(n) { return String(n).padStart(2, '0'); }

function cityMeta(name, fallbackCode = 'GEN') {
  return CITY_META[String(name || '').trim()] || { code: fallbackCode, airports: ['机场'], stations: [String(name || '').trim() || '车站'], hotels: [`${String(name || '').trim() || '目的地'}商务酒店`] };
}

function dateAt(date, minutes, baseHour = 8) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return new Date(`${date}T${pad2(h)}:${pad2(m)}:00+08:00`);
}

function addMinutes(date, min) { return new Date(date.getTime() + min * 60000); }

function ymd(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function todayYmd() { return ymd(new Date()); }

function daysBetween(start, end) {
  const a = new Date(`${ymd(start)}T00:00:00+08:00`).getTime();
  const b = new Date(`${ymd(end)}T00:00:00+08:00`).getTime();
  return Math.max(1, Math.round((b - a) / 86400000));
}

function dateDiffDays(a, b) {
  const x = new Date(`${ymd(a)}T00:00:00+08:00`).getTime();
  const y = new Date(`${ymd(b)}T00:00:00+08:00`).getTime();
  return Math.round(Math.abs(x - y) / 86400000);
}

function assertDate(value, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) throw new Error(`${label}格式应为 YYYY-MM-DD`);
  const d = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(d.getTime())) throw new Error(`${label}无效`);
  return d;
}

/* ---------------------------------------------------------------- 查询 */

export function searchFlightOffers({ from, to, date, limit = 6 }) {
  if (!from || !to) throw new Error('请提供出发城市与到达城市');
  assertDate(date, '出发日期');
  const fromMeta = cityMeta(from, 'SHA');
  const toMeta = cityMeta(to, 'BJS');
  const seed = hash(`${from}|${to}|${date}|flight`);
  const base = 480 + (seed % 720);
  const duration = 105 + (hash(`${from}${to}`) % 90);
  return Array.from({ length: Math.max(1, Math.min(12, Number(limit) || 6)) }, (_, i) => {
    const [code, airline] = AIRLINES[(seed + i) % AIRLINES.length];
    const dep = 7 * 60 + ((seed + i * 97) % 780);
    const depart = dateAt(date, dep);
    const arrive = addMinutes(depart, duration + (i % 3) * 10);
    const flightNo = `${code}${1000 + ((seed + i * 137) % 8800)}`;
    const price = Math.round((base + i * 95 + (seed % 17) * 13) / 10) * 10;
    const cabin = i % 4 === 0 ? '公务舱' : '经济舱';
    const baggageKg = cabin === '公务舱' ? 30 : [0, 20, 23][(seed + i) % 3];
    const meal = (seed + i) % 4 !== 1;
    return {
      offer_id: `FL-${date.replace(/-/g, '')}-${flightNo}`,
      vendor: 'ctrip', category: 'flight',
      title: `${airline} ${flightNo}`,
      airline, flight_no: flightNo,
      aircraft: ['空客A330', '波音737-800', '空客A320', '波音787-9'][i % 4],
      from, to,
      from_airport: `${from}${fromMeta.airports[i % fromMeta.airports.length]}机场`,
      to_airport: `${to}${toMeta.airports[i % toMeta.airports.length]}机场`,
      depart_at: depart.toISOString(), arrive_at: arrive.toISOString(),
      duration_min: duration + (i % 3) * 10,
      cabin,
      free_baggage_kg: baggageKg,
      baggage_allowance: baggageKg ? `${baggageKg}kg 免费托运` : '仅随身行李',
      meal,
      meal_label: meal ? '有飞机餐' : '无飞机餐',
      price, seats_left: 3 + ((seed + i * 7) % 8),
      refundable: i % 3 !== 0,
    };
  }).sort((a, b) => new Date(a.depart_at) - new Date(b.depart_at));
}

export function searchTrainOffers({ from, to, date, limit = 6 }) {
  if (!from || !to) throw new Error('请提供出发城市与到达城市');
  assertDate(date, '出发日期');
  const fromMeta = cityMeta(from, 'SHA');
  const toMeta = cityMeta(to, 'BJS');
  const seed = hash(`${from}|${to}|${date}|train`);
  const pair = hash(`${[from, to].sort().join('-')}`);
  const duration = 50 + (pair % 280);
  const base = 120 + (pair % 520);
  return Array.from({ length: Math.max(1, Math.min(12, Number(limit) || 6)) }, (_, i) => {
    const prefix = i % 3 === 2 ? 'D' : 'G';
    const trainNo = `${prefix}${1 + ((seed + i * 211) % 980)}`;
    const dep = 6 * 60 + 45 + ((seed + i * 83) % 760);
    const depart = dateAt(date, dep);
    const dur = duration + (i % 4) * 12;
    const arrive = addMinutes(depart, dur);
    const second = Math.round((base + i * 46 + (seed % 11) * 9) / 5) * 5;
    const quietCar = (seed + i) % 3 === 0;
    const seatOptions = (seed + i) % 2 === 0 ? ['靠窗', '过道'] : [(seed + i) % 4 === 1 ? '靠窗' : '过道'];
    return {
      offer_id: `TR-${date.replace(/-/g, '')}-${trainNo}`,
      vendor: 'rail12306', category: 'train',
      title: `${trainNo} 次`,
      train_no: trainNo,
      from, to,
      from_station: fromMeta.stations[i % fromMeta.stations.length],
      to_station: toMeta.stations[i % toMeta.stations.length],
      depart_at: depart.toISOString(), arrive_at: arrive.toISOString(),
      duration_min: dur,
      seat_class: i % 3 === 0 ? '一等座' : '二等座',
      seat_options: seatOptions,
      quiet_car: quietCar,
      quiet_car_label: quietCar ? '静音车厢' : '普通车厢',
      price: i % 3 === 0 ? Math.round(second * 1.65) : second,
      seats_left: 6 + ((seed + i * 13) % 20),
      refundable: i % 4 !== 0,
    };
  }).sort((a, b) => new Date(a.depart_at) - new Date(b.depart_at));
}

export function searchHotelOffers({ city, checkin, checkout, limit = 6 }) {
  if (!city) throw new Error('请提供入住城市');
  assertDate(checkin, '入住日期');
  assertDate(checkout, '离店日期');
  if (ymd(checkout) <= ymd(checkin)) throw new Error('离店日期必须晚于入住日期');
  const meta = cityMeta(city);
  const nights = daysBetween(checkin, checkout);
  const seed = hash(`${city}|${checkin}|${checkout}|hotel`);
  return Array.from({ length: Math.max(1, Math.min(12, Number(limit) || 6)) }, (_, i) => {
    const hotel = meta.hotels[i % meta.hotels.length] + (i >= meta.hotels.length ? ` ${Math.floor(i / meta.hotels.length) + 1} 店` : '');
    const room = ROOM_TYPES[i % ROOM_TYPES.length];
    const nightly = Math.round(((680 + (seed % 520)) * room.factor + i * 38) / 10) * 10;
    const brand = hotelBrand(hotel);
    const star = i % 6 === 5 ? 4 : 5;
    const hasBreakfast = room.breakfast !== '不含早';
    return {
      offer_id: `HT-${ymd(checkin).replace(/-/g, '')}-${hash(hotel).toString(16).slice(0, 6)}-${i}`,
      vendor: 'ctrip', category: 'hotel',
      title: `${hotel} · ${room.name}`,
      hotel_name: hotel, room_type: room.name,
      city, address: `${city}市核心商务区 ${100 + i * 8} 号`,
      checkin_date: ymd(checkin), checkout_date: ymd(checkout), nights,
      price: nightly * nights, nightly_price: nightly,
      breakfast: room.breakfast, has_breakfast: hasBreakfast, cancel_policy: room.cancel,
      rating: (4.4 + ((seed + i * 3) % 6) / 10).toFixed(1),
      star, star_label: `${star} 星`, brand,
      gym: star === 5 ? true : i % 3 !== 0,
      pool: star === 5 ? i % 4 !== 3 : false,
      laundry: i % 5 !== 4,
      seats_left: 2 + ((seed + i) % 6),
    };
  }).sort((a, b) => a.price - b.price);
}

export function searchTravelOffers(params) {
  const category = String(params.category || params.type || '').toLowerCase();
  if (category === 'flight') return searchFlightOffers(params);
  if (category === 'train') return searchTrainOffers(params);
  if (category === 'hotel') return searchHotelOffers(params);
  throw new Error('请指定查询类型：flight / train / hotel');
}

/* ---------------------------------------------------------------- 个人行程规划 */

function addDaysYmd(value, days) {
  const d = new Date(`${ymd(value)}T12:00:00+08:00`);
  d.setDate(d.getDate() + (Number(days) || 0));
  return ymd(d);
}

async function searchOffersForPlan(kind, params) {
  const client = createCtripClient();
  if (client.configured()) {
    try {
      const result = await client.search(kind, params);
      return { source: 'ctrip-mcp', mode: 'live', offers: result.items || [], raw: result.raw };
    } catch (error) {
      if (String(process.env.TRAVEL_ALLOW_SANDBOX || '1') === '0') throw error;
      return { source: 'sandbox', mode: 'sandbox', offers: [], warning: String(error.message || error) };
    }
  }
  return { source: 'sandbox', mode: 'sandbox', offers: [] };
}

function sandboxOffers(kind, params) {
  if (kind === 'flight') return searchFlightOffers({ from: params.from, to: params.to, date: params.date, limit: params.limit });
  if (kind === 'train') return searchTrainOffers({ from: params.from, to: params.to, date: params.date, limit: params.limit });
  return searchHotelOffers({ city: params.city || params.to, checkin: params.checkin, checkout: params.checkout, limit: params.limit });
}

function offerHub(offer, kind, side = 'to') {
  if (kind === 'hotel') return offer.hotel_name || offer.title || '';
  const keys = side === 'from'
    ? ['from_airport', 'from_station', 'from', 'from_city', 'departure', 'origin']
    : ['to_airport', 'to_station', 'to', 'to_city', 'arrival', 'destination'];
  for (const key of keys) if (offer[key]) return String(offer[key]);
  return '';
}

function offerDepart(offer) {
  const value = offer.depart_at || offer.departAt || offer.depart_time || offer.checkin_date;
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function offerArrive(offer) {
  const value = offer.arrive_at || offer.arriveAt || offer.arrive_time || offer.checkout_date;
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function travelBuffer(kind, params) {
  if (kind === 'flight') return Math.max(0, Number(params.flight_buffer_min || 120));
  if (kind === 'train') return Math.max(0, Number(params.train_buffer_min || 45));
  return 0;
}

async function routeSafe(from, to, mode, departAt) {
  try {
    return await mapRoute({ from, to, mode, departAt });
  } catch (error) {
    return { error: String(error.message || error), duration_min: null, distance_m: null, mode, mode_label: mode };
  }
}

export async function planTravelItinerary(params = {}) {
  const from = String(params.from || '').trim();
  const to = String(params.to || '').trim();
  const date = ymd(params.date);
  if (!from || !to) throw new Error('请提供出发城市与到达城市');
  assertDate(date, '出发日期');
  const modes = String(params.modes || 'flight,train').split(',').map((x) => x.trim()).filter((x) => ['flight', 'train'].includes(x));
  const limit = Math.max(1, Math.min(10, Number(params.limit) || 6));
  const originAddress = String(params.origin || `${from}市中心`).trim();
  const destinationAnchor = String(params.meeting || params.destination_address || `${to}市中心`).trim();
  const arriveBy = parseLocalDateTime(params.arrive_by || params.arriveBy || '');
  const mapStatus = mapConfig();
  const warnings = [];

  let originGeo = null;
  let destGeo = null;
  if (mapStatus.mode !== 'unconfigured') {
    try {
      originGeo = await geocode(originAddress, from);
      destGeo = await geocode(destinationAnchor, to);
    } catch (error) {
      warnings.push(`地图地址解析失败：${String(error.message || error)}`);
    }
  }

  const transportOptions = [];
  const hotelOptions = [];
  const sources = {};

  for (const kind of modes) {
    const query = { from, to, date, limit };
    const found = await searchOffersForPlan(kind, query);
    let offers = found.offers || [];
    if (!offers.length) offers = sandboxOffers(kind, query);
    sources[kind] = offers.length ? found.source : 'sandbox';
    if (found.warning) warnings.push(`${kind} 实时查询失败，已用沙箱方案：${found.warning}`);
    const buffer = travelBuffer(kind, params);

    for (const [offerIndex, offer] of offers.slice(0, limit).entries()) {
      const departAt = offerDepart(offer);
      const arriveAt = offerArrive(offer);
      if (!departAt || !arriveAt) continue;
      const fromHub = offerHub(offer, kind, 'from');
      const toHub = offerHub(offer, kind, 'to');
      let originRoute = null;
      let hubRoute = null;
      if (mapStatus.mode !== 'unconfigured' && fromHub && toHub) {
        originRoute = await routeSafe(originAddress, fromHub, params.origin_mode || 'transit', new Date(departAt.getTime() - (buffer + 20) * 60000));
        hubRoute = await routeSafe(toHub, destinationAnchor, params.transfer_mode || 'transit', arriveAt);
      }
      const originMin = originRoute?.duration_min;
      const hubMin = hubRoute?.duration_min;
      const rideMin = Math.max(1, Math.round((arriveAt - departAt) / 60000));
      const totalMin = Number.isFinite(originMin) && Number.isFinite(hubMin)
        ? originMin + buffer + rideMin + hubMin
        : null;
      const recommended = Number.isFinite(originMin)
        ? new Date(departAt.getTime() - (buffer + originMin) * 60000)
        : null;
      const deadlineOk = !arriveBy
        ? true
        : (arriveAt.getTime() + ((Number.isFinite(hubMin) ? hubMin : 30) + 10) * 60000) <= arriveBy.getTime();
      if (!deadlineOk) continue;
      transportOptions.push({
        category: kind,
        option_index: offerIndex,
        category_label: TRAVEL_CATEGORY_LABELS[kind],
        offer_id: offer.offer_id || '',
        title: offer.title || '',
        from, to, from_hub: fromHub, to_hub: toHub,
        depart_at: formatLocal(departAt), arrive_at: formatLocal(arriveAt),
        recommended_depart_at: recommended ? formatLocal(recommended) : '',
        ride_min: rideMin, station_buffer_min: buffer,
        origin_to_hub: originRoute, hub_to_destination: hubRoute,
        transfer_min: Number.isFinite(originMin) && Number.isFinite(hubMin) ? originMin + hubMin : null,
        total_min: totalMin,
        price: Number(offer.price || 0),
        seats_left: offer.seats_left ?? null,
        refundable: offer.refundable ?? null,
        arrival_deadline_ok: deadlineOk,
        raw: offer,
      });
    }
  }

  transportOptions.sort((a, b) => {
    if (a.total_min == null && b.total_min == null) return new Date(a.arrive_at).getTime() - new Date(b.arrive_at).getTime();
    if (a.total_min == null) return 1;
    if (b.total_min == null) return -1;
    return a.total_min - b.total_min;
  });

  const wantsHotel = params.include_hotels !== false && (params.return_date || params.nights || params.hotel_area || params.hotel !== false);
  if (wantsHotel) {
    const checkin = date;
    const checkout = ymd(params.return_date) || addDaysYmd(date, Math.max(1, Number(params.nights) || 1));
    const hotelQuery = { city: to, checkin, checkout, limit };
    const found = await searchOffersForPlan('hotel', hotelQuery);
    let offers = found.offers || [];
    if (!offers.length) offers = sandboxOffers('hotel', hotelQuery);
    sources.hotel = offers.length ? found.source : 'sandbox';

    if (!mapStatus.configured && mapStatus.mode !== 'approx') {
      hotelOptions.push(...offers.slice(0, limit).map((offer, offerIndex) => ({
        title: offer.title || offer.hotel_name || '', hotel_name: offer.hotel_name || offer.title || '',
        option_index: offerIndex,
        address: offer.address || '', price: Number(offer.price || 0),
        nightly_price: Number(offer.nightly_price || offer.price || 0),
        checkin_date: checkin, checkout_date: checkout,
        hotel_to_meeting: null, hub_to_hotel: null, total_commute_min: null,
        note: '地图未配置，无法计算酒店到会场时间', raw: offer,
      })));
    } else {
      const meetingTime = parseLocalDateTime(params.meeting_time || (arriveBy ? `${ymd(arriveBy)} 09:00` : `${checkin} 09:00`));
      for (const [offerIndex, offer] of offers.slice(0, Math.min(limit, 5)).entries()) {
        const hotelAddress = offer.address || offer.hotel_name || offer.title;
        const toMeeting = hotelAddress
          ? await routeSafe(hotelAddress, destinationAnchor, params.hotel_mode || 'transit', meetingTime)
          : { duration_min: null, error: '酒店地址缺失' };
        const hub = transportOptions[0]?.to_hub || '';
        const fromHub = hub && hotelAddress
          ? await routeSafe(hub, hotelAddress, params.transfer_mode || 'driving', offerDepart(transportOptions[0]?.raw || {}) || new Date())
          : { duration_min: null, error: '枢纽或酒店地址缺失' };
        const totalCommute = Number.isFinite(toMeeting.duration_min) && Number.isFinite(fromHub.duration_min)
          ? toMeeting.duration_min + fromHub.duration_min
          : null;
        hotelOptions.push({
          title: offer.title || offer.hotel_name || '', hotel_name: offer.hotel_name || offer.title || '',
          option_index: offerIndex,
          address: hotelAddress, price: Number(offer.price || 0),
          nightly_price: Number(offer.nightly_price || offer.price || 0),
          checkin_date: checkin, checkout_date: checkout,
          hotel_to_meeting: toMeeting, hub_to_hotel: fromHub,
          total_commute_min: totalCommute,
          note: '', raw: offer,
        });
      }
      hotelOptions.sort((a, b) => {
        if (a.total_commute_min == null && b.total_commute_min == null) return a.price - b.price;
        if (a.total_commute_min == null) return 1;
        if (b.total_commute_min == null) return -1;
        return a.total_commute_min - b.total_commute_min || a.price - b.price;
      });
    }
  }

  return {
    ok: true,
    generated_at: new Date().toISOString(),
    query: { from, to, date, return_date: ymd(params.return_date) || null, origin: originAddress, destination: destinationAnchor, arrive_by: params.arrive_by || null },
    map: mapStatus, sources,
    origin_geo: originGeo, destination_geo: destGeo,
    transport: { options: transportOptions, recommended: transportOptions[0] || null },
    hotel: { options: hotelOptions, recommended: hotelOptions[0] || null },
    warnings,
  };
}

/* ---------------------------------------------------------------- 订单 */

export async function resolveTravelUser(sql, key) {
  const text = String(key || '').trim();
  if (!text) throw new Error('请用 --user 指定出差人账号');
  const rows = await sql`
    SELECT id, username, full_name, department, email
    FROM oa_users
    WHERE status = 'active' AND (username = ${text} OR full_name = ${text})
    ORDER BY CASE WHEN username = ${text} THEN 0 ELSE 1 END
    LIMIT 1`;
  if (!rows[0]) throw new Error(`未找到在职账号：${text}`);
  return rows[0];
}

function newOrderNo(vendor) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  return `${TRAVEL_VENDORS[vendor]?.code || 'TV'}${stamp}${crypto.randomInt(100000, 999999)}`;
}

function normalizeOffer(vendor, category, offer) {
  const vendorMeta = TRAVEL_VENDORS[vendor];
  if (!vendorMeta) throw new Error('未知差旅供应商');
  if (!vendorMeta.categories.includes(category)) throw new Error(`${vendorMeta.name} 不支持 ${TRAVEL_CATEGORY_LABELS[category] || category}`);
  if (!offer || typeof offer !== 'object') throw new Error('缺少预订报价');
  const amount = Number(offer.price ?? offer.amount ?? 0);
  if (!(amount > 0)) throw new Error('订单金额必须大于 0');
  return { ...offer, price: amount };
}

const CORPORATE_MODE_LABELS = { monthly: '月结', prepaid: '预存', enterprise: '企业支付' };

export async function getTravelPaymentOptions(sql, vendor) {
  const key = String(vendor || 'ctrip');
  const rows = await sql`
    SELECT enabled, settlement_mode, status, account_name
    FROM travel_settlement_configs
    WHERE vendor = ${key}
    LIMIT 1`;
  const row = rows[0];
  const enabled = Boolean(row && row.enabled && row.status === 'active' && row.settlement_mode && row.settlement_mode !== 'unconfigured');
  return {
    vendor: key,
    vendor_name: TRAVEL_VENDORS[key]?.name || key,
    corporate: {
      enabled,
      mode: row?.settlement_mode || 'unconfigured',
      mode_label: enabled ? (CORPORATE_MODE_LABELS[row?.settlement_mode] || row?.settlement_mode || '已开通') : '未开通',
      label: '公对公支付',
    },
    personal: { enabled: true, label: '个人支付（索要发票）', invoice: true },
  };
}

export async function createTravelOrder(sql, {
  user, vendor, category, offer, businessTripId = null, travelerName = '',
  extraDetail = {}, status = '', externalOrderId = null, externalStatus = '',
  autoInvoice = false, invoiceEmail = '', paymentUrl = '', paymentStatus = '',
  paymentExpiresAt = null, source = 'cli',
}) {
  const item = normalizeOffer(vendor, category, offer);
  const detail = { ...item, ...extraDetail };
  delete detail.price;
  const hotelName = String(item.hotel_name || '').trim();
  const hotelTitle = hotelName.startsWith(String(item.city || '').trim()) ? hotelName : `${item.city || ''} ${hotelName}`.trim();
  const title = category === 'hotel'
    ? `${hotelTitle} ${item.room_type || ''}`.trim()
    : category === 'taxi'
      ? `${item.from || item.route_from || ''} → ${item.to || item.route_to || ''}`.trim()
      : `${item.from || ''} → ${item.to || ''} ${item.flight_no || item.train_no || ''}`.trim();
  const orderStatus = status || (category === 'hotel' ? 'booked' : category === 'taxi' ? 'booked' : 'ticketed');
  const paymentToken = paymentUrl ? crypto.randomBytes(18).toString('hex') : null;
  // 有 token 才谈有效期；调用方显式传了就用传的，否则按 PAY_TTL_HOURS 兜默认值
  const paymentExpiry = paymentToken
    ? (paymentExpiresAt || (PAY_TTL_HOURS > 0 ? new Date(Date.now() + PAY_TTL_HOURS * 3600000) : null))
    : null;
  const rows = await sql`
    INSERT INTO travel_orders (
      order_no, user_id, vendor, category, status, title, traveler_name,
      route_from, route_to, depart_at, arrive_at, checkin_date, checkout_date,
      detail, amount, currency, business_trip_id, source,
      external_order_id, external_status, auto_invoice, invoice_email,
      payment_status, payment_url, payment_token, payment_expires_at, paid_at
    ) VALUES (
      ${newOrderNo(vendor)}, ${user.id}, ${vendor}, ${category},
      ${orderStatus},
      ${title || TRAVEL_CATEGORY_LABELS[category]}, ${travelerName || user.full_name || ''},
      ${item.from || item.city || null}, ${item.to || item.city || null},
      ${item.depart_at || (category === 'taxi' ? new Date().toISOString() : (item.checkin_date ? `${item.checkin_date}T14:00:00+08:00` : null))},
      ${item.arrive_at || (item.checkout_date ? `${item.checkout_date}T12:00:00+08:00` : null)},
      ${item.checkin_date || null}, ${item.checkout_date || null},
      ${sql.json(detail)}, ${item.price}, 'CNY', ${businessTripId}, ${source || 'cli'},
      ${externalOrderId}, ${externalStatus || null}, ${Boolean(autoInvoice)}, ${invoiceEmail || ''},
      ${paymentStatus || (paymentUrl ? 'pending' : 'none')}, ${paymentUrl || null}, ${paymentToken},
      ${paymentExpiry}, ${paymentStatus === 'paid' ? new Date() : null}
    ) RETURNING *`;
  const created = publicTravelOrder(rows[0]);
  created.username = user.username || '';
  created.owner_name = user.full_name || created.owner_name;
  return created;
}

export async function getTravelOrder(sql, idOrNo) {
  const rows = await sql`
    SELECT o.*, u.username, u.full_name
    FROM travel_orders o JOIN oa_users u ON u.id = o.user_id
    WHERE o.id::text = ${String(idOrNo)} OR o.order_no = ${String(idOrNo)}
    LIMIT 1`;
  return rows[0] ? publicTravelOrder(rows[0]) : null;
}

export async function listTravelOrders(sql, { userId = null, scope = 'all' } = {}) {
  const rows = userId
    ? await sql`SELECT o.*, u.username, u.full_name FROM travel_orders o JOIN oa_users u ON u.id = o.user_id WHERE o.user_id = ${userId} ORDER BY o.created_at DESC`
    : await sql`SELECT o.*, u.username, u.full_name FROM travel_orders o JOIN oa_users u ON u.id = o.user_id ORDER BY o.created_at DESC`;
  const items = rows.map(publicTravelOrder);
  if (scope === 'current') return items.filter((x) => !x.is_history);
  if (scope === 'history') return items.filter((x) => x.is_history);
  return items;
}

function orderEndDate(row) {
  return ymd(row.checkout_date || row.arrive_at || row.depart_at || row.created_at);
}

function publicTravelOrder(row) {
  const category = row.category;
  const end = orderEndDate(row);
  const history = ['cancelled', 'completed'].includes(row.status) || (end && end < todayYmd());
  const depart = row.depart_at ? new Date(row.depart_at).toISOString() : null;
  const arrive = row.arrive_at ? new Date(row.arrive_at).toISOString() : null;
  return {
    id: row.id,
    order_no: row.order_no,
    user_id: row.user_id,
    username: row.username || '',
    owner_name: row.full_name || row.traveler_name || '',
    vendor: row.vendor,
    vendor_name: TRAVEL_VENDORS[row.vendor]?.name || row.vendor,
    category,
    category_label: TRAVEL_CATEGORY_LABELS[category] || category,
    status: row.status,
    status_label: TRAVEL_STATUS_LABELS[row.status] || row.status,
    title: row.title,
    traveler_name: row.traveler_name || '',
    route_from: row.route_from || '',
    route_to: row.route_to || '',
    depart_at: depart,
    arrive_at: arrive,
    checkin_date: ymd(row.checkin_date) || null,
    checkout_date: ymd(row.checkout_date) || null,
    amount: Number(row.amount || 0),
    currency: row.currency || 'CNY',
    invoice_status: row.invoice_status || 'none',
    invoice_status_label: INVOICE_STATUS_LABELS[row.invoice_status] || row.invoice_status,
    invoice_id: row.invoice_id || null,
    invoice_no: row.invoice_no || '',
    invoice_issued_at: row.invoice_issued_at || null,
    detail: row.detail || {},
    business_trip_id: row.business_trip_id || null,
    external_order_id: row.external_order_id || '',
    external_status: row.external_status || '',
    auto_invoice: Boolean(row.auto_invoice),
    invoice_email: row.invoice_email || '',
    invoice_file_name: row.invoice_file_name || '',
    invoice_file_url: row.invoice_file_url || '',
    invoice_message: row.invoice_message || '',
    invoice_email_sent_at: row.invoice_email_sent_at || null,
    payment_status: row.payment_status || 'none',
    payment_url: row.payment_url || '',
    payment_token: row.payment_token || '',
    payment_expires_at: row.payment_expires_at || null,
    paid_at: row.paid_at || null,
    payment_page_url: row.payment_token
      ? `${String(process.env.PUBLIC_BASE_URL || process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '')}/pay/travel/${row.payment_token}`
      : '',
    last_sync_at: row.last_sync_at || null,
    is_history: Boolean(history),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function summarizeTravelOrders(items) {
  const current = items.filter((x) => !x.is_history);
  const summary = { flight: { count: 0, amount: 0 }, train: { count: 0, amount: 0 }, hotel: { count: 0, amount: 0 }, taxi: { count: 0, amount: 0 }, total: 0, current_count: current.length, history_count: items.length - current.length };
  for (const item of current) {
    if (summary[item.category]) {
      summary[item.category].count += 1;
      summary[item.category].amount += Number(item.amount || 0);
    }
    summary.total += Number(item.amount || 0);
  }
  return summary;
}

export async function updateTravelOrderStatus(sql, id, status) {
  const rows = await sql`UPDATE travel_orders SET status = ${status}, updated_at = now() WHERE id::text = ${String(id)} OR order_no = ${String(id)} RETURNING *`;
  if (!rows[0]) throw new Error('订单不存在');
  return publicTravelOrder(rows[0]);
}

function travelOrderTitle(category, item) {
  const hotelName = String(item.hotel_name || '').trim();
  const hotelTitle = hotelName.startsWith(String(item.city || '').trim()) ? hotelName : `${item.city || ''} ${hotelName}`.trim();
  return category === 'hotel'
    ? `${hotelTitle} ${item.room_type || ''}`.trim()
    : category === 'taxi'
      ? `${item.from || item.route_from || ''} → ${item.to || item.route_to || ''}`.trim()
      : `${item.from || ''} → ${item.to || ''} ${item.flight_no || item.train_no || ''}`.trim();
}

export async function rescheduleTravelOrder(sql, idOrNo, { offer, travelerName = '' } = {}) {
  const rows = await sql`SELECT * FROM travel_orders WHERE id::text = ${String(idOrNo)} OR order_no = ${String(idOrNo)} LIMIT 1`;
  const row = rows[0];
  if (!row) throw new Error('订单不存在');
  if (['cancelled', 'completed'].includes(row.status)) throw new Error('已完成或已取消的订单不能改签');
  const item = normalizeOffer(row.vendor, row.category, offer);
  const oldDetail = row.detail && typeof row.detail === 'object' ? row.detail : {};
  const history = Array.isArray(oldDetail.reschedule_history) ? oldDetail.reschedule_history.slice() : [];
  const detail = { ...oldDetail, ...item };
  delete detail.price;
  detail.reschedule_count = history.length + 1;
  detail.rescheduled_at = new Date().toISOString();
  detail.reschedule_history = history.concat({
    at: detail.rescheduled_at,
    from: {
      title: row.title, route_from: row.route_from, route_to: row.route_to,
      depart_at: row.depart_at, arrive_at: row.arrive_at,
      checkin_date: row.checkin_date, checkout_date: row.checkout_date, amount: Number(row.amount || 0),
    },
    to: {
      title: travelOrderTitle(row.category, item), route_from: item.from || item.city || '',
      route_to: item.to || item.city || '', depart_at: item.depart_at || null, arrive_at: item.arrive_at || null,
      checkin_date: item.checkin_date || null, checkout_date: item.checkout_date || null, amount: Number(item.price || 0),
    },
  });
  const hotel = row.category === 'hotel';
  const updated = await sql`
    UPDATE travel_orders SET
      title = ${travelOrderTitle(row.category, item) || row.title},
      traveler_name = ${travelerName || row.traveler_name},
      route_from = ${item.from || item.city || row.route_from},
      route_to = ${item.to || item.city || row.route_to},
      depart_at = ${item.depart_at || (hotel && item.checkin_date ? `${item.checkin_date}T14:00:00+08:00` : row.depart_at)},
      arrive_at = ${item.arrive_at || (hotel && item.checkout_date ? `${item.checkout_date}T12:00:00+08:00` : row.arrive_at)},
      checkin_date = ${item.checkin_date || null},
      checkout_date = ${item.checkout_date || null},
      detail = ${sql.json(detail)},
      amount = ${Number(item.price)},
      status = ${hotel ? 'booked' : 'ticketed'},
      external_status = 'rescheduled',
      updated_at = now()
    WHERE id = ${row.id} RETURNING *`;
  return publicTravelOrder(updated[0]);
}

export async function cancelTravelOrder(sql, idOrNo, { cancelledBy = '' } = {}) {
  const rows = await sql`SELECT * FROM travel_orders WHERE id::text = ${String(idOrNo)} OR order_no = ${String(idOrNo)} LIMIT 1`;
  const row = rows[0];
  if (!row) throw new Error('订单不存在');
  if (row.status === 'cancelled') return publicTravelOrder(row);
  if (row.status === 'completed') throw new Error('已完成订单不能取消');
  const detail = {
    ...(row.detail && typeof row.detail === 'object' ? row.detail : {}),
    cancelled_at: new Date().toISOString(),
    cancelled_by: cancelledBy || '',
  };
  const updated = await sql`
    UPDATE travel_orders SET status = 'cancelled', detail = ${sql.json(detail)}, updated_at = now()
    WHERE id = ${row.id} RETURNING *`;
  return publicTravelOrder(updated[0]);
}

/* ---------------------------------------------------------------- 开票与匹配 */

function newInvoiceNo() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  return `${stamp}${String(crypto.randomInt(100000000000, 999999999999))}`;
}

export async function requestTravelInvoice(sql, idOrNo, opts = {}) {
  const rows = await sql`
    SELECT o.*, u.username, u.full_name, u.email
    FROM travel_orders o JOIN oa_users u ON u.id = o.user_id
    WHERE o.id::text = ${String(idOrNo)} OR o.order_no = ${String(idOrNo)}
    LIMIT 1`;
  const order = rows[0];
  if (!order) throw new Error('订单不存在');
  if (order.invoice_no) return { order: publicTravelOrder(order), invoice: null, existing: true };

  const category = INVOICE_CATEGORY[order.category] || '其他';
  const vendorName = TRAVEL_VENDORS[order.vendor]?.name || order.vendor;
  const invoiceNo = newInvoiceNo();
  const invoiceDate = todayYmd();
  const city = order.category === 'hotel' ? (order.route_to || '') : (order.route_to || '');
  const title = String(opts.title || '').trim();
  const note = [`差旅订单 ${order.order_no}`, title ? `抬头 ${title}` : ''].filter(Boolean).join(' · ');

  const invoices = await sql`
    INSERT INTO mail_invoices (
      user_id, filename, invoice_no, amount, category, merchant, city,
      invoice_date, source, status, note, travel_order_id
    ) VALUES (
      ${order.user_id}, ${`${category}-${order.order_no}.pdf`}, ${invoiceNo},
      ${Number(order.amount || 0)}, ${category}, ${vendorName}, ${city || null},
      ${invoiceDate}, ${`${vendorName} CLI`}, 'pending', ${note}, ${order.id}
    ) RETURNING *`;

  const updated = await sql`
    UPDATE travel_orders SET
      invoice_status = 'issued', invoice_id = ${invoices[0].id}, invoice_no = ${invoiceNo},
      invoice_issued_at = now(), updated_at = now()
    WHERE id = ${order.id} RETURNING *`;
  return { order: publicTravelOrder(updated[0]), invoice: invoices[0], existing: false };
}

export async function matchTravelInvoices(sql, { userId = null } = {}) {
  const orders = userId
    ? await sql`SELECT * FROM travel_orders WHERE user_id = ${userId} AND invoice_id IS NULL AND status <> 'cancelled' ORDER BY created_at`
    : await sql`SELECT * FROM travel_orders WHERE invoice_id IS NULL AND status <> 'cancelled' ORDER BY created_at`;
  const invoices = userId
    ? await sql`SELECT * FROM mail_invoices WHERE travel_order_id IS NULL AND user_id = ${userId} ORDER BY invoice_date`
    : await sql`SELECT * FROM mail_invoices WHERE travel_order_id IS NULL ORDER BY invoice_date`;

  const used = new Set();
  const matched = [];
  const unmatched = [];
  for (const order of orders) {
    const category = INVOICE_CATEGORY[order.category];
    const orderDate = ymd(order.depart_at || order.checkin_date || order.created_at);
    const candidates = invoices
      .filter((inv) => !used.has(inv.id) && inv.category === category && inv.amount != null)
      .map((inv) => ({
        inv,
        amountGap: Math.abs(Number(inv.amount) - Number(order.amount)),
        dayGap: inv.invoice_date ? dateDiffDays(inv.invoice_date, orderDate) : 99,
      }))
      .filter((x) => x.amountGap <= 2 && x.dayGap <= 10)
      .sort((a, b) => a.amountGap - b.amountGap || a.dayGap - b.dayGap);

    if (!candidates.length) {
      unmatched.push({ order_no: order.order_no, category: order.category, category_label: TRAVEL_CATEGORY_LABELS[order.category], date: orderDate, amount: Number(order.amount) });
      continue;
    }
    const hit = candidates[0];
    used.add(hit.inv.id);
    await sql`UPDATE travel_orders SET invoice_status = 'issued', invoice_id = ${hit.inv.id}, invoice_no = ${hit.inv.invoice_no}, invoice_issued_at = now(), updated_at = now() WHERE id = ${order.id}`;
    await sql`UPDATE mail_invoices SET travel_order_id = ${order.id} WHERE id = ${hit.inv.id}`;
    matched.push({
      order_no: order.order_no,
      category: order.category,
      category_label: TRAVEL_CATEGORY_LABELS[order.category],
      date: orderDate,
      amount: Number(order.amount),
      invoice_no: hit.inv.invoice_no,
      invoice_date: ymd(hit.inv.invoice_date),
      invoice_amount: Number(hit.inv.amount),
      amount_gap: hit.amountGap,
    });
  }
  return { matched, unmatched, checked_orders: orders.length, checked_invoices: invoices.length };
}

/* ---------------------------------------------------------------- 滴滴打车 */

const DIDI_STATUS_MAP = {
  0: ['booked', '已叫车'],
  100: ['booked', '等待接单'],
  200: ['booked', '等待接单'],
  300: ['dispatched', '已派单'],
  400: ['dispatched', '已接单'],
  500: ['in_trip', '行程中'],
  600: ['in_trip', '行程中'],
  700: ['completed', '已完成'],
  800: ['completed', '已完成'],
  900: ['cancelled', '已取消'],
};

export function didiOffers(params) {
  const client = createDidiClient(params.config || loadDidiConfig());
  return client.estimate(params);
}

export async function createDidiRide(sql, { user, offer, passengerPhone, departureTime = '', type = 0, autoInvoice = false, invoiceEmail = '', extraInfo = '', travelerName = '' }) {
  const client = createDidiClient();
  const ride = await client.createRide({ offer, passengerPhone, departureTime, type, extraInfo });
  const didiOrderId = ride.didi_order_id || ride.id || '';
  const order = await createTravelOrder(sql, {
    user, vendor: 'didi', category: 'taxi', offer,
    travelerName: travelerName || user.full_name || '',
    status: ride.mode === 'sandbox' ? 'dispatched' : 'booked',
    externalOrderId: didiOrderId,
    autoInvoice,
    invoiceEmail,
    extraDetail: {
      mode: ride.mode,
      didi_order_id: didiOrderId,
      didi_status: ride.status || '',
      passenger_phone: passengerPhone || '',
      driver: ride.driver || null,
      estimate_price: ride.estimate_price ?? offer.price,
      order_time: ride.order_time || localDateTime(),
      request_rule: offer.rule,
      require_level: offer.require_level,
      product_category: offer.product_category,
      dynamic_md5: offer.dynamic_md5,
      sandbox_complete_after_sec: 20,
    },
  });
  await sql`UPDATE travel_orders SET external_status = ${String(ride.status || '')} WHERE id = ${order.id}`;
  return { ...order, mode: ride.mode, didi_order_id: didiOrderId, driver: ride.driver || null };
}

async function resolveInvoiceEmail(sql, userId, preferred = '') {
  if (String(preferred || '').includes('@')) return String(preferred).trim();
  const account = (await sql`SELECT email FROM mail_accounts WHERE user_id = ${userId} ORDER BY (is_demo = false) DESC, created_at LIMIT 1`)[0];
  if (account?.email) return account.email;
  const user = (await sql`SELECT email FROM oa_users WHERE id = ${userId}`)[0];
  return user?.email || '';
}

function didiInvoiceHtml({ order, invoiceNo, amount, email, title, sandbox }) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>滴滴行程发票</title>
<style>body{font-family:-apple-system,"Microsoft YaHei",sans-serif;padding:40px;color:#1f2937}.box{max-width:720px;margin:0 auto;border:1px solid #dbe3ef;border-radius:12px;padding:32px}h1{font-size:22px;margin:0 0 6px}p{line-height:1.9;margin:4px 0}.muted{color:#6b7280;font-size:12px}.hd{display:flex;justify-content:space-between;border-bottom:1px solid #e5eaf2;padding-bottom:16px;margin-bottom:18px}.amt{font-size:28px;font-weight:700;color:#111827}</style></head>
<body><div class="box"><div class="hd"><div><h1>滴滴出行 · 行程发票</h1><div class="muted">${sandbox ? '模拟凭证，非正式发票；配置滴滴企业开放平台凭证后由滴滴开具并邮件发送' : '电子发票'}</div></div><div class="amt">¥${Number(amount || 0).toFixed(2)}</div></div>
<p>发票号码：${invoiceNo || '-'}</p><p>发票抬头：${title || '-'}</p><p>订单号：${order.order_no}</p><p>滴滴订单号：${order.external_order_id || '-'}</p><p>行程：${order.route_from || ''} → ${order.route_to || ''}</p><p>乘车人：${order.traveler_name || '-'}</p><p>开票日期：${ymd(new Date())}</p><p>接收邮箱：${email}</p>
<p class="muted">本凭证由投行系统根据滴滴订单生成。</p></div></body></html>`;
}

export async function requestDidiInvoice(sql, ctx, idOrNo, opts = {}) {
  const rows = await sql`
    SELECT o.*, u.username, u.full_name, u.email
    FROM travel_orders o JOIN oa_users u ON u.id = o.user_id
    WHERE o.id::text = ${String(idOrNo)} OR o.order_no = ${String(idOrNo)}
    LIMIT 1`;
  const order = rows[0];
  if (!order) throw new Error('订单不存在');
  if (order.vendor !== 'didi' || order.category !== 'taxi') throw new Error('该订单不是滴滴打车订单');
  if (order.invoice_status === 'issued' && order.invoice_id) {
    let emailSent = Boolean(order.invoice_email_sent_at);
    let emailError = '';
    if (!emailSent && order.invoice_file_url && order.invoice_email) {
      const abs = path.join(ctx?.uploadDir || path.join(process.cwd(), 'uploads'), path.basename(order.invoice_file_url));
      if (fs.existsSync(abs)) {
        try {
          const r = await sendSystemMail({ ...(ctx || {}), sql, dataDir: ctx?.dataDir || path.join(process.cwd(), 'data') }, {
            userId: order.user_id, to: order.invoice_email,
            subject: `滴滴行程发票 · ${order.order_no}`,
            text: `滴滴行程发票见附件。\n订单号：${order.order_no}\n金额：¥${Number(order.amount || 0).toFixed(2)}\n发票号码：${order.invoice_no || '-'}`,
            html: `<p>滴滴行程发票见附件。</p><p>订单号：${order.order_no}<br>金额：¥${Number(order.amount || 0).toFixed(2)}<br>发票号码：${order.invoice_no || '-'}</p>`,
            attachments: [{ filename: order.invoice_file_name || path.basename(abs), path: abs }],
          });
          emailSent = true;
          await sql`UPDATE travel_orders SET invoice_email_sent_at = now(), updated_at = now() WHERE id = ${order.id}`;
          return { order: publicTravelOrder((await sql`SELECT * FROM travel_orders WHERE id = ${order.id}`)[0]), invoice: null, existing: true, email: order.invoice_email, email_sent: true, email_demo: Boolean(r.demo) };
        } catch (e) { emailError = String(e.message || e); }
      }
    }
    return { order: publicTravelOrder(order), invoice: null, existing: true, email: order.invoice_email || null, email_sent: emailSent, email_error: emailError };
  }

  const client = createDidiClient();
  const email = await resolveInvoiceEmail(sql, order.user_id, opts.email || order.invoice_email);
  if (!email) throw new Error('系统未添加可用邮箱，请先在邮箱设置中添加发件账户');
  const title = String(opts.title || client.cfg.invoiceTitle || (order.traveler_name || '') + ' 滴滴行程发票').trim();
  let detail = { ...(order.detail || {}) };
  let invoiceId = detail.didi_invoice_id || '';
  let invoiceNo = detail.didi_invoice_number || '';

  if (!invoiceId) {
    await sql`UPDATE travel_orders SET invoice_status = 'requested', invoice_email = ${email}, updated_at = now() WHERE id = ${order.id}`;
    try {
      if (client.mode === 'live') {
        const applied = await client.applyInvoice({
          orderId: order.external_order_id || detail.didi_order_id,
          amount: Number(order.amount || 0),
          email, title, taxNo: opts.tax_no || client.cfg.taxNo,
        });
        invoiceId = applied.invoice_id;
        invoiceNo = applied.invoice_no;
        detail = { ...detail, didi_invoice_id: invoiceId, didi_invoice_apply_no: applied.invoice_no, invoice_title: title, invoice_email: email };
      } else {
        const inv = client.sandboxInvoice({ orderNo: order.order_no, amount: order.amount, email, title });
        invoiceId = inv.invoice_id;
        invoiceNo = inv.invoice_number;
        detail = { ...detail, didi_invoice_id: invoiceId, didi_invoice_apply_no: inv.invoice_no, invoice_title: title, invoice_email: email, sandbox: true };
      }
      await sql`UPDATE travel_orders SET detail = ${sql.json(detail)}, invoice_no = ${invoiceNo}, invoice_message = ${client.mode === 'live' ? '已向滴滴申请发票，等待开具' : '模拟发票已生成'}, updated_at = now() WHERE id = ${order.id}`;
    } catch (e) {
      await sql`UPDATE travel_orders SET invoice_status = 'failed', invoice_message = ${String(e.message || e)}, updated_at = now() WHERE id = ${order.id}`;
      throw e;
    }
  }

  let invoiceNumber = invoiceNo;
  let pdfUrl = '';
  let pdf = null;
  let applyStatus = client.mode === 'live' ? '开票中' : '模拟已开具';
  if (client.mode === 'live') {
    try {
      const q = await client.queryInvoice(invoiceId);
      invoiceNumber = q.invoice_number || invoiceNo;
      pdfUrl = q.pdf_file_url || '';
      applyStatus = q.apply_status_name || applyStatus;
      if (pdfUrl) pdf = await client.download(pdfUrl);
    } catch (e) {
      await sql`UPDATE travel_orders SET invoice_message = ${'发票已申请，票据查询待重试：' + String(e.message || e)}, updated_at = now() WHERE id = ${order.id}`;
    }
    if (!pdf) {
      return { order: publicTravelOrder((await sql`SELECT * FROM travel_orders WHERE id = ${order.id}`)[0]), invoice: null, existing: false, email, pending: true };
    }
  }

  const baseName = `滴滴行程发票-${order.order_no}`;
  const fileName = client.mode === 'live' ? `${baseName}.pdf` : `${baseName}.html`;
  const storedName = `didi-invoice-${order.id}${client.mode === 'live' ? '.pdf' : '.html'}`;
  const dir = ctx?.uploadDir || path.join(process.cwd(), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, storedName);
  if (pdf) fs.writeFileSync(abs, pdf);
  else fs.writeFileSync(abs, didiInvoiceHtml({ order, invoiceNo: invoiceNumber, amount: order.amount, email, title, sandbox: client.mode !== 'live' }), 'utf8');

  const existingInv = (await sql`SELECT * FROM mail_invoices WHERE travel_order_id = ${order.id} LIMIT 1`)[0];
  const note = [`差旅订单 ${order.order_no}`, `滴滴订单 ${order.external_order_id || detail.didi_order_id || '-'}`, `抬头 ${title}`, `邮箱 ${email}`, client.mode === 'live' ? '' : '沙箱模拟票据'].filter(Boolean).join(' · ');
  const inv = existingInv || (await sql`
    INSERT INTO mail_invoices (
      user_id, filename, invoice_no, amount, category, merchant, city,
      invoice_date, source, status, note, travel_order_id
    ) VALUES (
      ${order.user_id}, ${fileName}, ${invoiceNumber || invoiceId}, ${Number(order.amount || 0)}, '打车', '滴滴出行',
      ${order.route_from || null}, ${ymd(new Date())}, '滴滴打车 CLI', 'pending', ${note}, ${order.id}
    ) RETURNING *`)[0];

  const updated = (await sql`
    UPDATE travel_orders SET
      invoice_status = 'issued', invoice_id = ${inv.id}, invoice_no = ${invoiceNumber || invoiceId},
      invoice_issued_at = now(), invoice_email = ${email}, invoice_file_name = ${fileName},
      invoice_file_url = ${'/uploads/' + storedName}, invoice_message = ${applyStatus}, detail = ${sql.json(detail)},
      updated_at = now()
    WHERE id = ${order.id} RETURNING *`)[0];

  let mailResult = null;
  let mailError = '';
  try {
    mailResult = await sendSystemMail({ ...(ctx || {}), sql, dataDir: ctx?.dataDir || path.join(process.cwd(), 'data') }, {
      userId: order.user_id,
      to: email,
      subject: `滴滴行程发票 · ${order.order_no}`,
      text: `滴滴行程发票已开具。\n\n订单号：${order.order_no}\n行程：${order.route_from || ''} → ${order.route_to || ''}\n金额：¥${Number(order.amount || 0).toFixed(2)}\n发票号码：${invoiceNumber || invoiceId}\n${client.mode === 'live' ? '' : '说明：当前为 sandbox 模拟票据，非正式发票。'}\n`,
      html: `<div style="font-family:-apple-system,Microsoft YaHei,sans-serif;line-height:1.9;color:#1f2937">
        <p>滴滴行程发票已${client.mode === 'live' ? '由滴滴开具' : '生成（模拟凭证）'}，详见附件。</p>
        <p>订单号：${order.order_no}<br>行程：${order.route_from || ''} → ${order.route_to || ''}<br>金额：¥${Number(order.amount || 0).toFixed(2)}<br>发票号码：${invoiceNumber || invoiceId}</p>
        ${client.mode === 'live' ? '' : '<p style="color:#b45309">当前未配置滴滴企业开放平台凭证，附件为模拟凭证，不可用于报销。</p>'}
      </div>`,
      attachments: [{ filename: fileName, path: abs, mime: client.mode === 'live' ? 'application/pdf' : 'text/html' }],
    });
    await sql`UPDATE travel_orders SET invoice_email_sent_at = now(), invoice_message = ${applyStatus + ' · 已发送至 ' + email} WHERE id = ${order.id}`;
  } catch (e) {
    mailError = String(e.message || e);
    await sql`UPDATE travel_orders SET invoice_message = ${applyStatus + ' · 邮件发送失败：' + mailError} WHERE id = ${order.id}`;
  }

  const finalOrder = publicTravelOrder((await sql`SELECT * FROM travel_orders WHERE id = ${order.id}`)[0]);
  return {
    order: finalOrder,
    invoice: inv,
    existing: Boolean(existingInv),
    email,
    email_sent: Boolean(mailResult),
    email_demo: Boolean(mailResult?.demo),
    email_error: mailError,
    pending: false,
  };
}

export async function syncDidiTravelOrder(sql, ctx, idOrNo, { completeSandbox = false, autoInvoice = true } = {}) {
  const rows = await sql`
    SELECT o.*, u.username, u.full_name, u.email
    FROM travel_orders o JOIN oa_users u ON u.id = o.user_id
    WHERE o.id::text = ${String(idOrNo)} OR o.order_no = ${String(idOrNo)}
    LIMIT 1`;
  const order = rows[0];
  if (!order) throw new Error('订单不存在');
  if (order.vendor !== 'didi') throw new Error('该订单不是滴滴订单');
  if (['completed', 'cancelled'].includes(order.status) && order.invoice_status === 'issued') {
    return { order: publicTravelOrder(order), invoice: null, skipped: true };
  }
  const client = createDidiClient();
  let status = order.status;
  let amount = Number(order.amount || 0);
  let detail = { ...(order.detail || {}) };
  let externalStatus = order.external_status || '';

  if (order.external_order_id) {
    if (client.mode === 'live') {
      const data = await client.getOrderDetail(order.external_order_id);
      const d = data.data || {};
      const o = d.order || {};
      const code = Number(o.status || 0);
      const mapped = DIDI_STATUS_MAP[code] || (code >= 700 ? ['completed', '已完成'] : code >= 500 ? ['in_trip', '行程中'] : ['dispatched', '已派单']);
      status = mapped[0];
      externalStatus = `${code} ${mapped[1]}`;
      amount = Number(d.fee_info?.total_pay ?? d.price?.total_price ?? amount) || amount;
      detail = {
        ...detail,
        didi_status: code,
        didi_status_text: mapped[1],
        driver: o.driver_name ? { name: o.driver_name, phone: o.driver_phone_real || o.driver_phone, car: `${o.driver_car_color || ''} ${o.driver_car_type || ''}`.trim(), plate: o.driver_card || '' } : detail.driver || null,
        finish_time: o.finish_time || detail.finish_time || null,
        pay_time: o.pay_time || detail.pay_time || null,
        distance_km: o.normal_distance ?? detail.distance_km,
        duration_min: o.normal_time ?? detail.duration_min,
        fee_detail: d.price?.detail || detail.fee_detail || null,
      };
    } else {
      const created = new Date(order.created_at).getTime();
      const elapsed = Math.round((Date.now() - created) / 1000);
      const complete = completeSandbox || detail.sandbox_complete || elapsed >= Number(detail.sandbox_complete_after_sec || 20);
      if (complete) {
        status = 'completed';
        externalStatus = '700 已完成';
        amount = Number((Number(order.amount || 0) * 1.06).toFixed(2));
        detail = { ...detail, sandbox_complete: true, finish_time: localDateTime(), pay_time: localDateTime(), distance_km: detail.distance_km, duration_min: detail.minute };
      } else {
        status = 'dispatched';
        externalStatus = '300 已派单';
        detail = { ...detail, driver: detail.driver || { name: '王师傅', phone: '13800000000', car: '白色 比亚迪秦', plate: '沪A·D12345' } };
      }
    }
  }

  await sql`
    UPDATE travel_orders SET status = ${status}, amount = ${amount}, external_status = ${externalStatus},
      detail = ${sql.json(detail)}, last_sync_at = now(), updated_at = now()
    WHERE id = ${order.id}`;

  let invoice = null;
  if (status === 'completed' && autoInvoice && order.auto_invoice && order.invoice_status !== 'issued') {
    invoice = await requestDidiInvoice(sql, ctx, order.id, {});
  }
  const finalOrder = publicTravelOrder((await sql`SELECT * FROM travel_orders WHERE id = ${order.id}`)[0]);
  return { order: finalOrder, invoice, skipped: false };
}

export async function syncDidiOrders(sql, ctx, { orderId = null, autoOnly = true, completeSandbox = false } = {}) {
  const rows = orderId
    ? await sql`SELECT * FROM travel_orders WHERE vendor = 'didi' AND (id::text = ${String(orderId)} OR order_no = ${String(orderId)})`
    : autoOnly
      ? await sql`SELECT * FROM travel_orders WHERE vendor = 'didi' AND auto_invoice = true AND status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 50`
      : await sql`SELECT * FROM travel_orders WHERE vendor = 'didi' AND status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 50`;
  const results = [];
  for (const row of rows) {
    try {
      const r = await syncDidiTravelOrder(sql, ctx, row.id, { completeSandbox });
      results.push({ ok: true, order_no: row.order_no, status: r.order.status, invoice_status: r.order.invoice_status, invoice: r.invoice });
    } catch (e) {
      await sql`UPDATE travel_orders SET invoice_message = ${String(e.message || e)}, updated_at = now() WHERE id = ${row.id}`;
      results.push({ ok: false, order_no: row.order_no, error: String(e.message || e) });
    }
  }
  return results;
}

/* ---------------------------------------------------------------- API */

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderPaymentPage(order, qr) {
  const title = escapeHtml(order.title || `${order.category_label}订单`);
  const url = escapeHtml(order.payment_url);
  const amount = Number(order.amount || 0).toFixed(2);
  const isMobile = false;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>差旅支付 · ${escapeHtml(order.order_no)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#1f2329;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:460px;margin:0 auto;padding:28px 18px 40px}.card{background:#fff;border:1px solid #e6e8eb;border-radius:14px;padding:22px;box-shadow:0 8px 24px rgba(31,35,41,.06)}
h1{margin:0 0 4px;font-size:19px}.no{color:#8a9099;font-size:12px;margin-bottom:18px}.amount{font-size:30px;font-weight:700;letter-spacing:.5px}.amount small{font-size:13px;font-weight:400;color:#8a9099;margin-left:4px}
.qr{display:flex;justify-content:center;margin:18px 0 12px}.qr img{width:220px;height:220px;border:1px solid #eef0f2;border-radius:10px;background:#fff}
.tip{text-align:center;color:#646a73;font-size:13px;margin:0 0 18px}.btn{display:block;text-align:center;text-decoration:none;background:#3370ff;color:#fff;border-radius:10px;padding:12px 16px;font-weight:600}
.meta{margin-top:16px;border-top:1px solid #eef0f2;padding-top:12px;font-size:12px;color:#8a9099;line-height:1.9}.meta b{color:#4e5561;font-weight:500}
</style></head><body><div class="wrap"><div class="card">
<h1>${title}</h1><div class="no">${escapeHtml(order.order_no)}</div>
<div class="amount">¥${amount}<small>${escapeHtml(order.currency || 'CNY')}</small></div>
<div class="qr"><img alt="支付二维码" src="${qr}"></div>
<p class="tip">请使用支付宝或微信扫码支付</p>
<a class="btn" href="${url}" id="pay">打开支付</a>
<div class="meta"><div>出行人：<b>${escapeHtml(order.traveler_name || '-')}</b></div><div>行程：<b>${escapeHtml(order.route_from || '-')} → ${escapeHtml(order.route_to || '-')}</b></div><div>支付状态：<b>${escapeHtml(order.payment_status || 'pending')}</b></div></div>
</div></div>
<script>
(function(){var ua=navigator.userAgent||'';if(/Android|iPhone|iPad|Mobile/i.test(ua)){var a=document.getElementById('pay');a.textContent='打开支付宝/微信支付';a.addEventListener('click',function(e){e.preventDefault();location.href=${JSON.stringify(order.payment_url)};});}})();
</script></body></html>`;
}

function canViewAll(user) {
  if (!user) return false;
  return user.role === 'super_admin' || user.role === 'finance_cashier' || Boolean(user.permissions && (user.permissions.expense || user.permissions.account_admin));
}

/* 支付页的两种「不该再付款」状态：已完成 / 已过期。
   单独一页而不是复用 renderPaymentPage，就是为了保证这里永远不会渲染二维码和支付按钮。 */
function renderPaymentNotice({ tone, heading, message, order }) {
  const paid = tone === 'paid';
  const accent = paid ? '#16a34a' : '#b45309';
  const bg = paid ? '#f0fdf4' : '#fffbeb';
  const amount = order ? Number(order.amount || 0).toFixed(2) : '';
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(heading)}</title>
<style>
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f5f6f8;color:#1f2329;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:460px;margin:0 auto;padding:40px 18px}.card{background:#fff;border:1px solid #e6e8eb;border-radius:14px;padding:26px 22px;box-shadow:0 8px 24px rgba(31,35,41,.06);text-align:center}
.badge{display:inline-flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:50%;background:${bg};color:${accent};font-size:26px;font-weight:700;margin-bottom:14px}
h1{margin:0 0 8px;font-size:19px;color:${accent}}.msg{color:#4e5561;font-size:14px;margin:0 0 18px}
.meta{border-top:1px solid #eef0f2;padding-top:14px;text-align:left;font-size:13px;color:#8a9099;line-height:2}.meta b{color:#4e5561;font-weight:500}
.amt{font-size:24px;font-weight:700;color:#1f2329;margin:6px 0 14px}.amt small{font-size:12px;font-weight:400;color:#8a9099;margin-left:4px}
</style></head><body><div class="wrap"><div class="card">
<div class="badge">${paid ? '✓' : '!'}</div>
<h1>${escapeHtml(heading)}</h1>
${order && order.amount != null ? `<div class="amt">¥${amount}<small>${escapeHtml(order.currency || 'CNY')}</small></div>` : ''}
<p class="msg">${escapeHtml(message)}</p>
${order ? `<div class="meta"><div>订单号：<b>${escapeHtml(order.order_no || '-')}</b></div><div>出行人：<b>${escapeHtml(order.traveler_name || '-')}</b></div><div>行程：<b>${escapeHtml(order.route_from || '-')} → ${escapeHtml(order.route_to || '-')}</b></div></div>` : ''}
</div></div></body></html>`;
}

export default function registerTravel(app, { sql, auth, wrap, dataDir, uploadDir }) {
  const ctx = { sql, dataDir: dataDir || path.join(process.cwd(), 'data'), uploadDir: uploadDir || path.join(process.cwd(), 'uploads') };
  const allow = (user, key) => Boolean(user && (user.role === 'super_admin' || (user.permissions && user.permissions[key] === true)));
  app.get('/api/travel/payment-options', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查询权限' });
    const vendor = String(req.query.vendor || 'ctrip');
    if (!['ctrip', 'rail12306', 'didi'].includes(vendor)) return res.status(400).json({ error: '不支持的差旅供应商' });
    res.json({ data: await getTravelPaymentOptions(sql, vendor) });
  }));

  app.get('/api/travel/offers', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查询权限' });
    const data = searchTravelOffers({
      category: req.query.category || req.query.type,
      from: req.query.from,
      to: req.query.to,
      date: req.query.date,
      city: req.query.city,
      checkin: req.query.checkin,
      checkout: req.query.checkout,
      limit: req.query.limit,
    });
    res.json({ data, count: data.length });
  }));

  app.get('/api/travel/orders', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查看权限' });
    const scope = ['current', 'history', 'all'].includes(String(req.query.scope)) ? String(req.query.scope) : 'all';
    const wantsAll = String(req.query.all || '') === '1' || Boolean(req.query.user_id);
    let userId = req.user.id;
    if (wantsAll) {
      if (!canViewAll(req.user)) return res.status(403).json({ error: '无权查看他人差旅订单' });
      userId = req.query.user_id || null;
    }
    const data = await listTravelOrders(sql, { userId, scope });
    res.json({ data, summary: summarizeTravelOrders(await listTravelOrders(sql, { userId, scope: 'all' })) });
  }));

  app.post('/api/travel/plan', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.plan')) return res.status(403).json({ error: '当前账号无行程规划权限' });
    const data = await planTravelItinerary(req.body || {});
    res.json({ data });
  }));

  app.post('/api/travel/orders', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.book')) return res.status(403).json({ error: '当前账号无差旅预订权限' });
    const body = req.body || {};
    const paymentMode = body.payment_mode === 'corporate' || body.payment_mode === 'personal' ? body.payment_mode : '';
    const vendor = body.vendor || 'ctrip';
    if (paymentMode === 'corporate') {
      const options = await getTravelPaymentOptions(sql, vendor);
      if (!options.corporate.enabled) return res.status(400).json({ error: `${options.vendor_name}尚未开通公对公支付` });
    }
    let order = await createTravelOrder(sql, {
      user: req.user, vendor, category: body.category,
      offer: body.offer || {}, businessTripId: body.business_trip_id || null,
      travelerName: body.traveler_name || '', extraDetail: {
        ...(body.detail || {}),
        ...(paymentMode ? {
          payment_mode: paymentMode,
          payment_mode_label: paymentMode === 'corporate' ? '公对公支付' : '个人支付（索要发票）',
        } : {}),
      },
      status: body.status || '', externalOrderId: body.external_order_id || null,
      externalStatus: body.external_status || '', autoInvoice: paymentMode === 'personal' ? true : Boolean(body.auto_invoice),
      invoiceEmail: paymentMode === 'personal' ? (body.invoice_email || req.user.email || '') : (body.invoice_email || ''),
      paymentUrl: body.payment_url || '',
      paymentStatus: paymentMode === 'corporate' ? 'corporate' : paymentMode === 'personal' ? 'personal' : (body.payment_status || ''),
      source: body.source || 'api',
    });
    if (paymentMode === 'personal') {
      try {
        const requested = await requestTravelInvoice(sql, order.id, { title: body.invoice_title || '' });
        if (requested.order) order = requested.order;
      } catch (e) {
        order.invoice_message = `开票申请失败：${String(e.message || e)}`;
      }
    }
    res.json({ data: order });
  }));

  app.get('/api/travel/ctrip/tools', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查询权限' });
    const client = createCtripClient();
    const data = await client.listTools();
    res.json({ data, config: ctripConfig() });
  }));

  app.get('/api/travel/ctrip/status', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查询权限' });
    const client = createCtripClient();
    res.json({ data: await client.health(), config: ctripConfig() });
  }));

  app.post('/api/travel/ctrip/call', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查询权限' });
    const body = req.body || {};
    const client = createCtripClient();
    const data = await client.callTool(String(body.tool || ''), body.arguments || body.args || {});
    res.json({ data });
  }));

  app.post('/api/travel/ctrip/book', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.book')) return res.status(403).json({ error: '当前账号无差旅预订权限' });
    const body = req.body || {};
    if (body.confirm !== true) return res.status(400).json({ error: '预订需显式确认' });
    const client = createCtripClient();
    const result = await client.book({ ...body, confirm: true });
    const order = await createTravelOrder(sql, {
      user: req.user, vendor: 'ctrip', category: body.category || body.offer?.category || 'flight',
      offer: body.offer || {}, travelerName: body.traveler || '', extraDetail: { booking: result.raw },
      status: 'booked', externalOrderId: result.external_order_id || null,
      externalStatus: 'ctrip-booked', paymentUrl: result.payment?.url || '',
      paymentStatus: result.payment?.url ? 'pending' : 'none', source: 'api',
    });
    res.json({ data: { ...result, order } });
  }));

  app.post('/api/travel/orders/:id/payment-qr', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.view')) return res.status(403).json({ error: '当前账号无差旅查看权限' });
    let order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权操作该订单' });
    if (order.paid_at || order.payment_status === 'paid') {
      return res.status(409).json({ error: '该订单已完成支付，无需再获取支付链接' });
    }
    const url = String((req.body || {}).payment_url || order.payment_url || '');
    if (!url) return res.status(400).json({ error: '该订单没有待支付链接' });
    // token 缺失或已过期 → 换新 token 并重设有效期；旧链接随即失效
    const expired = order.payment_expires_at && new Date(order.payment_expires_at).getTime() < Date.now();
    const needReissue = !order.payment_token || expired;
    if (needReissue) {
      const token = crypto.randomBytes(18).toString('hex');
      const rows = await sql`
        UPDATE travel_orders
        SET payment_token = ${token},
            payment_expires_at = ${PAY_TTL_HOURS > 0 ? new Date(Date.now() + PAY_TTL_HOURS * 3600000) : null},
            payment_status = 'pending',
            updated_at = now()
        WHERE id = ${order.id}
        RETURNING *`;
      order = publicTravelOrder(rows[0]);
    }
    const qr = await paymentQr(url);
    res.json({ data: { order_no: order.order_no, payment_url: url, qr_data_url: qr, payment_page_url: order.payment_page_url, payment_expires_at: order.payment_expires_at, reissued: needReissue } });
  }));

  /* 财务确认收到款（月结/银行转账场景）：现在没有任何路径能把真实支付结果写回 paid，
     没有它，订单会永远停在 pending，链接也就永远有效。 */
  app.post('/api/travel/orders/:id/pay-confirm', auth, wrap(async (req, res) => {
    if (!canViewAll(req.user)) return res.status(403).json({ error: '仅财务或管理员可确认支付' });
    const order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (order.paid_at || order.payment_status === 'paid') {
      return res.json({ data: order, message: '该订单已是已支付状态' });
    }
    const rows = await sql`
      UPDATE travel_orders
      SET payment_status = 'paid', paid_at = now(), updated_at = now()
      WHERE id = ${order.id}
      RETURNING *`;
    res.json({ data: publicTravelOrder(rows[0]), message: '已标记为已支付，支付链接随即失效' });
  }));

  app.get('/pay/travel/:token', wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM travel_orders WHERE payment_token = ${String(req.params.token)} LIMIT 1`;
    if (!rows[0]) {
      return res.status(404).type('html').send(renderPaymentNotice({
        tone: 'expired',
        heading: '支付链接不存在',
        message: '该链接可能已被重新签发。请回到 OA 差旅报销页，重新获取最新的支付链接。',
      }));
    }
    const order = publicTravelOrder(rows[0]);
    // 先判已支付，再判过期：已付款的单子，提示「已完成支付」比提示「已过期」有用
    if (order.paid_at || order.payment_status === 'paid') {
      return res.type('html').send(renderPaymentNotice({
        tone: 'paid',
        heading: '该订单已完成支付',
        message: '无需重复支付。如需发票，请到 OA 差旅报销页查看开票状态。',
        order,
      }));
    }
    if (order.payment_expires_at && new Date(order.payment_expires_at).getTime() < Date.now()) {
      const when = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(order.payment_expires_at));
      return res.status(410).type('html').send(renderPaymentNotice({
        tone: 'expired',
        heading: '支付链接已过期',
        message: `该链接已于 ${when} 失效。请回到 OA 差旅报销页重新获取支付链接。`,
        order,
      }));
    }
    if (!order.payment_url) return res.status(400).send('该订单没有待支付链接');
    const qr = await paymentQr(order.payment_url);
    res.type('html').send(renderPaymentPage(order, qr));
  }));

  app.get('/api/travel/orders/:id', auth, wrap(async (req, res) => {
    const order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权查看该订单' });
    res.json({ data: order });
  }));

  app.post('/api/travel/orders/:id/invoice', auth, wrap(async (req, res) => {
    const order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权操作该订单' });
    if (order.vendor === 'didi') {
      const data = await requestDidiInvoice(sql, ctx, order.id, req.body || {});
      return res.json({ data });
    }
    const data = await requestTravelInvoice(sql, order.id, req.body || {});
    res.json({ data });
  }));

  app.post('/api/travel/orders/:id/reschedule', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.book')) return res.status(403).json({ error: '当前账号无差旅预订权限' });
    const order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权操作该订单' });
    const body = req.body || {};
    const data = await rescheduleTravelOrder(sql, order.id, {
      offer: body.offer || {},
      travelerName: body.traveler_name || order.traveler_name || '',
    });
    res.json({ data });
  }));

  app.post('/api/travel/orders/:id/cancel', auth, wrap(async (req, res) => {
    if (!allow(req.user, 'travel.book')) return res.status(403).json({ error: '当前账号无差旅预订权限' });
    const order = await getTravelOrder(sql, req.params.id);
    if (!order) return res.status(404).json({ error: '订单不存在' });
    if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权操作该订单' });
    const data = await cancelTravelOrder(sql, order.id, { cancelledBy: req.user.full_name || req.user.username || '' });
    res.json({ data });
  }));

  app.post('/api/travel/didi/sync', auth, wrap(async (req, res) => {
    const body = req.body || {};
    const orderId = body.order || body.order_no || body.id || null;
    if (orderId) {
      const order = await getTravelOrder(sql, orderId);
      if (!order) return res.status(404).json({ error: '订单不存在' });
      if (String(order.user_id) !== String(req.user.id) && !canViewAll(req.user)) return res.status(403).json({ error: '无权操作该订单' });
      const data = await syncDidiTravelOrder(sql, ctx, order.id, { completeSandbox: Boolean(body.complete), autoInvoice: body.auto_invoice !== false });
      return res.json({ data });
    }
    if (!canViewAll(req.user)) return res.status(403).json({ error: '无权同步全部滴滴订单' });
    const data = await syncDidiOrders(sql, ctx, { completeSandbox: Boolean(body.complete) });
    res.json({ data });
  }));

  app.post('/api/travel/match-invoices', auth, wrap(async (req, res) => {
    const wantsAll = String((req.body || {}).all || '') === '1' || (req.body || {}).user_id;
    let userId = req.user.id;
    if (wantsAll) {
      if (!canViewAll(req.user)) return res.status(403).json({ error: '无权匹配他人差旅发票' });
      userId = (req.body || {}).user_id || null;
    }
    const data = await matchTravelInvoices(sql, { userId });
    res.json({ data });
  }));

  if (String(process.env.DIDI_AUTO_SYNC || '1') !== '0') {
    const timer = setInterval(() => {
      syncDidiOrders(sql, ctx, { autoOnly: true }).catch(() => {});
    }, 5 * 60 * 1000);
    if (timer.unref) timer.unref();
  }
}
