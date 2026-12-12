#!/usr/bin/env node
/**
 * 差旅 CLI 公用运行时。
 * 外部 CLI 直接连接本机 OA 数据库，统一输出 JSON。
 */
import process from 'node:process';
import postgres from 'postgres';
import {
  TRAVEL_VENDORS, TRAVEL_CATEGORY_LABELS,
  searchFlightOffers, searchTrainOffers, searchHotelOffers, planTravelItinerary,
  resolveTravelUser, createTravelOrder, listTravelOrders, requestTravelInvoice,
} from '../../lib/travel.js';
import { createCtripClient, ctripConfig } from '../../lib/ctrip.js';
import { mapConfig } from '../../lib/map.js';

function parseArgs(argv) {
  const path = [];
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq >= 0) {
        args[body.slice(0, eq)] = body.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) { args[body] = next; i += 1; }
        else args[body] = true;
      }
    } else {
      path.push(token);
    }
  }
  return { path, args };
}

function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

function localDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function help(vendor) {
  const isRail = vendor === 'rail12306';
  return {
    ok: true,
    vendor: TRAVEL_VENDORS[vendor].name,
    usage: `node cli/${isRail ? 'rail12306-cli' : 'ctrip-cli'}.js <command> [options]`,
    commands: isRail
      ? {
          health: '健康检查',
          'train search': '高铁票查询',
          'train book': '高铁票预订',
          orders: '订单查询',
          invoice: '开票',
        }
      : {
          health: '健康检查（含携程 MCP / 地图模式）',
          'flight search': '航班查询（携程 MCP）',
          'train search': '高铁查询（携程 MCP）',
          'hotel search': '酒店查询（携程 MCP）',
          plan: '行程规划（航班 + 高铁 + 酒店 + 转场时间）',
          'flight book': '机票预订（需 --confirm 1，返回扫码支付链接）',
          'train book': '高铁预订（需 --confirm 1）',
          'hotel book': '酒店预订（需 --confirm 1）',
          tools: '列出携程 MCP 工具',
          call: '调用携程 MCP 工具',
          orders: '订单查询',
          invoice: '开票',
        },
    examples: isRail
      ? [
          'node cli/rail12306-cli.js train search --from 上海 --to 北京 --date 2026-12-12',
          'node cli/rail12306-cli.js train book --from 上海 --to 北京 --date 2026-12-12 --option 0 --user lt666',
          'node cli/rail12306-cli.js invoice --order TR20261212123456',
        ]
      : [
          'node cli/ctrip-cli.js flight search --from 上海 --to 北京 --date 2026-12-12',
          'node cli/ctrip-cli.js plan --from 上海 --to 北京 --date 2026-12-12 --arrive-by "2026-12-12 14:00" --origin 上海市静安区 --meeting 北京国贸',
          'node cli/ctrip-cli.js flight book --from 上海 --to 北京 --date 2026-12-12 --option 0 --user lt666 --confirm 1',
          'node cli/ctrip-cli.js hotel search --city 北京 --checkin 2026-12-12 --checkout 2026-12-14',
          'node cli/ctrip-cli.js hotel book --city 北京 --checkin 2026-12-12 --checkout 2026-12-14 --option 0 --user lt666 --confirm 1',
          'node cli/ctrip-cli.js invoice --order CT20261212123456',
        ],
  };
}

function need(args, name, label) {
  const value = String(args[name] || '').trim();
  if (!value) throw new Error(`请提供 ${label || '--' + name}`);
  return value;
}

function withIsoTime(date, time, fallback) {
  if (time) return new Date(`${date}T${String(time)}:00+08:00`).toISOString();
  const d = new Date(`${date}T${fallback}:00+08:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function explicitOffer(vendor, category, args) {
  const amount = Number(args.amount || 0);
  if (!(amount > 0)) throw new Error('非交互下单请用 --amount 指定金额，或先用 search 查询后用 --option 选择报价');
  if (category === 'flight' || category === 'train') {
    const from = need(args, 'from', '出发城市');
    const to = need(args, 'to', '到达城市');
    const date = need(args, 'date', '出发日期');
    const no = String(args.no || args.flight || args.train || '').trim();
    if (!no) throw new Error('请用 --no 指定航班号 / 车次');
    const departAt = withIsoTime(date, args.depart, '09:00');
    const arriveAt = args.arrive ? withIsoTime(date, args.arrive, '11:00') : new Date(new Date(departAt).getTime() + (category === 'flight' ? 135 : 270) * 60000).toISOString();
    return {
      vendor, category, price: amount, from, to,
      ...(category === 'flight' ? { flight_no: no, airline: String(args.airline || '') } : { train_no: no }),
      depart_at: departAt, arrive_at: arriveAt,
      ...(category === 'flight' ? { cabin: String(args.cabin || '经济舱') } : { seat_class: String(args.seat || '二等座') }),
    };
  }
  const city = need(args, 'city', '入住城市');
  const checkin = need(args, 'checkin', '入住日期');
  const checkout = need(args, 'checkout', '离店日期');
  return {
    vendor, category, price: amount, city,
    hotel_name: need(args, 'hotel', '宾馆名称'),
    room_type: String(args.room || '大床房'),
    checkin_date: checkin, checkout_date: checkout,
    depart_at: `${checkin}T14:00:00+08:00`, arrive_at: `${checkout}T12:00:00+08:00`,
  };
}

async function ctripSearch(kind, args) {
  const limit = Math.max(1, Math.min(12, Number(args.limit || 6)));
  const client = createCtripClient();
  if (client.configured()) {
    const result = await client.search(kind, {
      from: args.from, to: args.to, date: args.date,
      city: args.city || args.to, checkin: args.checkin, checkout: args.checkout, limit,
    });
    return { ok: true, mode: 'live', category: kind, count: result.count, offers: result.items, tool: result.tool };
  }
  const offers = kind === 'flight'
    ? searchFlightOffers({ from: args.from, to: args.to, date: args.date, limit })
    : kind === 'train'
      ? searchTrainOffers({ from: args.from, to: args.to, date: args.date, limit })
      : searchHotelOffers({ city: args.city, checkin: args.checkin, checkout: args.checkout, limit });
  return { ok: true, mode: 'sandbox', category: kind, count: offers.length, offers, warning: '携程商旅 MCP 未配置，当前为本地联调数据，不可用于真实出票' };
}

async function ctripBook(kind, args, sql) {
  if (args.confirm !== '1' && args.confirm !== 1 && args.confirm !== true) {
    throw new Error('预订必须显式传 --confirm 1，避免 Agent 误下单');
  }
  const limit = Math.max(1, Math.min(12, Number(args.limit || 6)));
  const client = createCtripClient();
  if (!client.configured()) {
    const offer = args.option != null ? pickOffer('ctrip', kind, args) : explicitOffer('ctrip', kind, args);
    const user = await resolveTravelUser(sql, need(args, 'user', '出差人账号'));
    const order = await createTravelOrder(sql, { user, vendor: 'ctrip', category: kind, offer, travelerName: args.traveler || '' });
    return { ok: true, mode: 'sandbox', order, payment: null, warning: '携程商旅 MCP 未配置，订单仅为本地联调，未向携程下单' };
  }
  const found = await ctripSearch(kind, args);
  const index = Number(args.option || 0);
  const offer = found.offers[index];
  if (!offer) throw new Error(`报价序号无效，可选 0-${found.offers.length - 1}`);
  if (args.confirm !== '1' && args.confirm !== 1 && args.confirm !== true) {
    throw new Error('真实预订必须显式传 --confirm 1，避免 Agent 误下单');
  }
  const booked = await client.book({
    ...offer, offer, category: kind, confirm: true,
    traveler: args.traveler || '', phone: args.phone || '',
  });
  const user = await resolveTravelUser(sql, need(args, 'user', '出差人账号'));
  const order = await createTravelOrder(sql, {
    user, vendor: 'ctrip', category: kind, offer: { ...offer, ...booked.raw },
    travelerName: args.traveler || '', status: 'booked',
    externalOrderId: booked.external_order_id || null, externalStatus: 'ctrip-booked',
    paymentUrl: booked.payment?.url || '', paymentStatus: booked.payment?.url ? 'pending' : 'none',
    extraDetail: { ctrip_booking: booked.raw },
  });
  return {
    ok: true, mode: 'live', order,
    external_order_id: booked.external_order_id || '',
    payment: booked.payment ? {
      url: booked.payment.url,
      qr_path: booked.payment.qr_path || '',
      qr_data_url: booked.payment.qr_data_url || '',
      page_url: order.payment_page_url || '',
    } : null,
  };
}

function pickOffer(vendor, category, args) {  const limit = Math.max(1, Math.min(12, Number(args.limit || 6)));
  if (category === 'flight') {
    const offers = searchFlightOffers({ from: args.from, to: args.to, date: args.date, limit });
    const index = Number(args.option || 0);
    if (!offers[index]) throw new Error(`报价序号无效，可选 0-${offers.length - 1}`);
    return offers[index];
  }
  if (category === 'train') {
    const offers = searchTrainOffers({ from: args.from, to: args.to, date: args.date, limit });
    const index = Number(args.option || 0);
    if (!offers[index]) throw new Error(`报价序号无效，可选 0-${offers.length - 1}`);
    return offers[index];
  }
  const offers = searchHotelOffers({ city: args.city, checkin: args.checkin, checkout: args.checkout, limit });
  const index = Number(args.option || 0);
  if (!offers[index]) throw new Error(`报价序号无效，可选 0-${offers.length - 1}`);
  return offers[index];
}

export async function runTravelCli(vendor) {
  const { path, args } = parseArgs(process.argv.slice(2));
  const command = path.join(' ').toLowerCase().trim() || 'help';
  const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1 });
  try {
    if (['help', '--help', '-h'].includes(command)) return print(help(vendor));
    if (command === 'health') {
      await sql`SELECT 1`;
      let ctrip = { mode: 'unconfigured' };
      let map = mapConfig();
      try { ctrip = await createCtripClient().health(); } catch (e) { ctrip = { ok: false, mode: ctripConfig().mode, error: String(e.message || e) }; }
      return print({ ok: true, configured: true, vendor: TRAVEL_VENDORS[vendor].name, database: 'ok', ctrip, map });
    }
    if (vendor === 'ctrip' && command === 'plan') {
      const data = await planTravelItinerary({
        from: args.from, to: args.to, date: args.date, return_date: args['return-date'] || args.return_date,
        origin: args.origin, meeting: args.meeting, arrive_by: args['arrive-by'], modes: args.modes,
        hotel: args.hotel, nights: args.nights, include_hotels: args['no-hotels'] ? false : true,
      });
      return print(data);
    }
    if (vendor === 'ctrip' && command === 'tools') {
      const client = createCtripClient();
      const tools = await client.listTools();
      return print({ ok: true, mode: 'live', count: tools.length, tools });
    }
    if (vendor === 'ctrip' && command === 'call') {
      const tool = need(args, 'tool', '--tool 工具名');
      const payload = args.args ? JSON.parse(String(args.args)) : {};
      const client = createCtripClient();
      const result = await client.callTool(tool, payload);
      return print({ ok: true, tool, result: result.normalized });
    }
    if (vendor === 'ctrip' && (command === 'flight search' || command === 'search flight')) {
      return print(await ctripSearch('flight', args));
    }
    if (vendor === 'ctrip' && (command === 'train search' || command === 'search train')) {
      return print(await ctripSearch('train', args));
    }
    if (vendor === 'ctrip' && (command === 'hotel search' || command === 'search hotel')) {
      return print(await ctripSearch('hotel', args));
    }
    if (vendor === 'ctrip' && (command === 'flight book' || command === 'book flight')) {
      return print(await ctripBook('flight', args, sql));
    }
    if (vendor === 'ctrip' && (command === 'train book' || command === 'book train')) {
      return print(await ctripBook('train', args, sql));
    }
    if (vendor === 'ctrip' && (command === 'hotel book' || command === 'book hotel')) {
      return print(await ctripBook('hotel', args, sql));
    }
    if (command === 'orders') {
      const user = await resolveTravelUser(sql, need(args, 'user', '出差人账号'));
      const scope = ['current', 'history', 'all'].includes(String(args.scope || '')) ? String(args.scope) : 'all';
      const items = await listTravelOrders(sql, { userId: user.id, scope });
      return print({
        ok: true,
        user: { username: user.username, full_name: user.full_name },
        count: items.length,
        items: items.map((x) => ({
          order_no: x.order_no, vendor: x.vendor, vendor_name: x.vendor_name,
          category: x.category, category_label: x.category_label,
          date: x.checkin_date || localDate(x.depart_at),
          amount: x.amount, status: x.status, status_label: x.status_label,
          invoice_status: x.invoice_status, invoice_no: x.invoice_no,
          title: x.title, is_history: x.is_history,
        })),
      });
    }
    if (command === 'invoice') {
      const orderNo = need(args, 'order', '订单号');
      const result = await requestTravelInvoice(sql, orderNo, { title: args.title || '' });
      return print({ ok: true, existing: result.existing, order: result.order, invoice: result.invoice });
    }
    if (vendor === 'rail12306' && (command === 'train search' || command === 'search train')) {
      const offers = searchTrainOffers({ from: args.from, to: args.to, date: args.date, limit: args.limit || 6 });
      return print({ ok: true, category: 'train', category_label: '高铁票', count: offers.length, offers });
    }
    if (vendor === 'rail12306' && (command === 'train book' || command === 'book train')) {
      const offer = args.option != null ? pickOffer('rail12306', 'train', args) : explicitOffer('rail12306', 'train', args);
      const user = await resolveTravelUser(sql, need(args, 'user', '出差人账号'));
      const order = await createTravelOrder(sql, { user, vendor: 'rail12306', category: 'train', offer, travelerName: args.traveler || '' });
      return print({ ok: true, mode: 'sandbox', order, warning: '铁路 12306 CLI 当前为本地联调，未向 12306 下单' });
    }
    throw new Error(`未知命令：${command}。运行 health / help 查看可用命令。`);
  } catch (e) {
    print({ ok: false, error: String(e && e.message ? e.message : e) });
    process.exitCode = 1;
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

export { TRAVEL_CATEGORY_LABELS };
