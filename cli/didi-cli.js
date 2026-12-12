#!/usr/bin/env node
/**
 * 滴滴打车 CLI
 * 真实模式需配置滴滴企业开放平台凭证；未配置时自动进入 sandbox，仅生成模拟行程。
 *
 * 常用：
 *   node cli/didi-cli.js health
 *   node cli/didi-cli.js ride estimate --from "上海虹桥站" --to "陆家嘴" --phone 13800000000
 *   node cli/didi-cli.js ride call --user lt666 --from "上海虹桥站" --to "陆家嘴" --phone 13800000000 --option 0 --auto-invoice 1
 *   node cli/didi-cli.js ride status --order DD20261207123456 --complete 1
 *   node cli/didi-cli.js ride watch --order DD20261207123456 --interval 15 --timeout 3600
 *   node cli/didi-cli.js invoice --order DD20261207123456
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { loadDidiConfig, createDidiClient } from '../lib/didi.js';
import {
  resolveTravelUser, listTravelOrders, createDidiRide,
  syncDidiTravelOrder, syncDidiOrders, requestDidiInvoice,
} from '../lib/travel.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ctx = { dataDir: path.join(ROOT, 'data'), uploadDir: path.join(ROOT, 'uploads') };

function parseArgs(argv) {
  const pathParts = [];
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq >= 0) args[body.slice(0, eq)] = body.slice(eq + 1);
      else {
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) { args[body] = next; i += 1; }
        else args[body] = true;
      }
    } else pathParts.push(token);
  }
  return { path: pathParts, args };
}

const print = (v) => process.stdout.write(JSON.stringify(v, null, 2) + '\n');
const need = (args, name, label) => {
  const v = String(args[name] || '').trim();
  if (!v) throw new Error(`请提供 ${label || '--' + name}`);
  return v;
};
const bool = (v, fallback = false) => (v === undefined ? fallback : !['0', 'false', 'no', 'off'].includes(String(v).toLowerCase()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function help() {
  const cfg = loadDidiConfig();
  return {
    ok: true,
    name: 'didi-cli',
    mode: cfg.mode,
    configured: cfg.canDispatch,
    usage: 'node cli/didi-cli.js <command> [options]',
    commands: {
      health: '检查滴滴凭证与数据库',
      'ride estimate': '价格预估 / 可选车型',
      'ride call': '手机号叫车并写入差旅订单',
      'ride status': '同步行程状态，完成后可按配置自动开票并邮件发送',
      'ride watch': '轮询行程直至完成 / 开票',
      'invoice': '对已完成的滴滴订单申请发票并发送到系统邮箱',
      sync: '批量同步滴滴订单并自动开票',
      orders: '查询本人滴滴订单',
    },
    examples: [
      'node cli/didi-cli.js ride call --user lt666 --from "上海虹桥站" --to "陆家嘴" --phone 13800000000 --option 0',
      'node cli/didi-cli.js ride call --user lt666 --from "上海虹桥站" --to "陆家嘴" --phone 13800000000 --from-lat 31.194 --from-lng 121.319 --to-lat 31.239 --to-lng 121.499',
      'node cli/didi-cli.js ride status --order DD20261207123456 --complete 1',
      'node cli/didi-cli.js invoice --order DD20261207123456 --email you@company.com',
    ],
    env: {
      DIDI_CLIENT_ID: '滴滴企业开放平台 AppKey',
      DIDI_CLIENT_SECRET: 'AppSecret',
      DIDI_SIGN_KEY: '签名 sign_key',
      DIDI_PHONE: '已导入滴滴的员工手机号',
      DIDI_COMPANY_ID: '企业 ID（开票必需）',
      DIDI_INVOICE_TITLE: '发票抬头',
      DIDI_TAX_NO: '税号',
      DIDI_MODE: 'live / sandbox',
    },
    missing: cfg.missing,
  };
}

function offerArgs(args) {
  return {
    from: {
      name: need(args, 'from', '出发地'),
      address: String(args['from-address'] || ''),
      lat: args['from-lat'], lng: args['from-lng'],
    },
    to: {
      name: need(args, 'to', '目的地'),
      address: String(args['to-address'] || ''),
      lat: args['to-lat'], lng: args['to-lng'],
    },
    departureTime: String(args.departure || ''),
    type: Number(args.type || 0),
    passengerPhone: String(args.phone || ''),
    products: String(args.products || ''),
    cityId: args['city-id'],
    toCityId: args['to-city-id'],
  };
}

async function main() {
  const { path: parts, args } = parseArgs(process.argv.slice(2));
  const command = parts.join(' ').toLowerCase().trim() || 'help';
  if (['help', '--help', '-h'].includes(command)) return print(help());

  const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1 });
  try {
    const cfg = loadDidiConfig();
    const client = createDidiClient(cfg);

    if (command === 'health') {
      await sql`SELECT 1`;
      const h = await client.health();
      return print({ ok: true, ...h, database: 'ok', company_id: cfg.companyId || null, invoice_title: cfg.invoiceTitle || null });
    }

    if (command === 'ride estimate' || command === 'estimate' || command === 'price') {
      const res = await client.estimate(offerArgs(args));
      return print({ ok: true, mode: res.mode, count: res.offers.length, offers: res.offers });
    }

    if (command === 'ride call' || command === 'call') {
      const params = offerArgs(args);
      if (cfg.mode === 'live' && (!params.from.lat || !params.to.lat)) throw new Error('真实叫车请用 --from-lat/--from-lng/--to-lat/--to-lng 指定起终点坐标');
      if (!String(params.passengerPhone || '').trim() && cfg.mode === 'live') throw new Error('请用 --phone 指定乘车人手机号');
      const est = await client.estimate(params);
      if (!est.offers.length) throw new Error('该行程暂无可用车型');
      let offer = est.offers[Number(args.option || 0)];
      if (args.product) {
        const want = String(args.product);
        offer = est.offers.find((x) => String(x.product_category) === want || String(x.require_level) === want || x.name.includes(want));
      }
      if (!offer) throw new Error(`车型无效，可选 0-${est.offers.length - 1}`);
      const user = await resolveTravelUser(sql, need(args, 'user', '乘车人账号'));
      const autoInvoice = bool(args['auto-invoice'], true);
      const order = await createDidiRide(sql, {
        user, offer,
        passengerPhone: params.passengerPhone || String(cfg.phone || ''),
        departureTime: params.departureTime,
        type: params.type,
        autoInvoice,
        invoiceEmail: String(args.email || ''),
        extraInfo: String(args.remark || ''),
        travelerName: String(args.traveler || ''),
      });
      if (bool(args.complete, false)) {
        const done = await syncDidiTravelOrder(sql, ctx, order.id, { completeSandbox: true, autoInvoice });
        return print({ ok: true, mode: cfg.mode, order: done.order, invoice: done.invoice || null });
      }
      return print({
        ok: true, mode: cfg.mode, order,
        notice: cfg.mode === 'live' ? '已向滴滴发单，可用 ride status / ride watch 查询' : 'sandbox 模拟叫车，未向滴滴发送真实订单',
      });
    }

    if (command === 'ride status' || command === 'status') {
      const orderNo = need(args, 'order', '投行订单号');
      const r = await syncDidiTravelOrder(sql, ctx, orderNo, {
        completeSandbox: bool(args.complete, false),
        autoInvoice: bool(args['auto-invoice'], true),
      });
      return print({ ok: true, mode: cfg.mode, order: r.order, invoice: r.invoice || null, skipped: r.skipped });
    }

    if (command === 'ride watch' || command === 'watch') {
      const orderNo = need(args, 'order', '投行订单号');
      const interval = Math.max(5, Number(args.interval || 15));
      const timeout = Math.max(30, Number(args.timeout || 3600));
      const deadline = Date.now() + timeout * 1000;
      let last = null;
      while (Date.now() < deadline) {
        last = await syncDidiTravelOrder(sql, ctx, orderNo, { autoInvoice: true });
        if (last.order.status === 'completed' && last.order.invoice_status === 'issued') break;
        if (last.order.status === 'cancelled') break;
        await sleep(interval * 1000);
      }
      return print({ ok: Boolean(last), mode: cfg.mode, order: last?.order || null, invoice: last?.invoice || null, timeout: Date.now() >= deadline });
    }

    if (command === 'invoice') {
      const orderNo = need(args, 'order', '投行订单号');
      const r = await requestDidiInvoice(sql, ctx, orderNo, { email: String(args.email || ''), title: String(args.title || ''), tax_no: String(args['tax-no'] || '') });
      return print({ ok: true, mode: cfg.mode, ...r });
    }

    if (command === 'sync') {
      const results = await syncDidiOrders(sql, ctx, { autoOnly: bool(args['auto-only'], true), completeSandbox: bool(args.complete, false) });
      return print({ ok: true, mode: cfg.mode, count: results.length, results });
    }

    if (command === 'orders') {
      const user = await resolveTravelUser(sql, need(args, 'user', '乘车人账号'));
      const scope = ['current', 'history', 'all'].includes(String(args.scope || '')) ? String(args.scope) : 'all';
      const items = await listTravelOrders(sql, { userId: user.id, scope });
      const didi = items.filter((x) => x.vendor === 'didi');
      return print({
        ok: true, mode: cfg.mode, user: { username: user.username, full_name: user.full_name },
        count: didi.length,
        items: didi.map((x) => ({
          order_no: x.order_no, title: x.title, route_from: x.route_from, route_to: x.route_to,
          date: x.depart_at, amount: x.amount, status: x.status, status_label: x.status_label,
          invoice_status: x.invoice_status, invoice_status_label: x.invoice_status_label,
          invoice_no: x.invoice_no, invoice_email: x.invoice_email, invoice_file_url: x.invoice_file_url,
          invoice_message: x.invoice_message, external_order_id: x.external_order_id, is_history: x.is_history,
        })),
      });
    }

    throw new Error(`未知命令：${command}。运行 help 查看可用命令。`);
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

main().catch((e) => {
  print({ ok: false, error: String(e && e.message ? e.message : e), code: e?.code || null, request_id: e?.request_id || null });
  process.exitCode = 1;
});
