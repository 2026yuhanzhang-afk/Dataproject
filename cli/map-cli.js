#!/usr/bin/env node
/**
 * 高德地图 CLI（个人行程选择机场 / 车站 / 酒店、转场时间与出发倒推）。
 * 只输出路线和耗时；没有 AMAP_KEY 时返回未配置，或显式使用 --approx 估算。
 */
import process from 'node:process';
import {
  mapConfig, geocode, route, planDeparture, poiAround, hubCandidates,
  hotelCandidates, matrix, health, parseLocalDateTime, formatLocal,
} from '../lib/map.js';

function parseArgs(argv) {
  const path = [];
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
    } else path.push(token);
  }
  return { path, args };
}

function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

function need(args, name, label) {
  const value = String(args[name] || '').trim();
  if (!value) throw new Error(`请提供 ${label || '--' + name}`);
  return value;
}

function listArg(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  return String(value).split('|').map((x) => x.trim()).filter(Boolean);
}

function help() {
  return {
    ok: true,
    provider: 'amap',
    usage: 'node cli/map-cli.js <command> [options]',
    commands: {
      health: '检查高德 Key 与连接',
      geo: '地址转经纬度',
      route: '两点路径与耗时',
      depart: '按最晚到达时间倒推出发时间',
      poi: '周边 POI 查询',
      hubs: '机场 / 车站候选',
      hotels: '酒店候选',
      matrix: '多点路网耗时矩阵',
      plan: '行程转场方案（门到门）',
    },
    examples: [
      'node cli/map-cli.js geo --address 上海虹桥站',
      'node cli/map-cli.js route --from 上海市静安区 --to 上海虹桥机场 --mode transit --depart-at "2026-12-12 07:00"',
      'node cli/map-cli.js depart --from 上海市静安区 --to 上海虹桥机场 --arrive-by "2026-12-12 09:00" --buffer 120',
      'node cli/map-cli.js hubs --near 北京市朝阳区 --kind airport',
      'node cli/map-cli.js hotels --near 北京国贸 --radius 3000',
      'node cli/map-cli.js plan --from 上海市静安区 --to 北京国贸 --arrive-by "2026-12-12 14:00"',
    ],
  };
}

async function main() {
  const { path, args } = parseArgs(process.argv.slice(2));
  const command = path.join(' ').toLowerCase().trim() || 'help';
  if (['help', '--help', '-h'].includes(command)) return print(help());
  if (args.approx) process.env.MAP_MODE = 'approx';
  if (command === 'health') return print(await health());
  if (command === 'geo') {
    return print({ ok: true, data: await geocode(need(args, 'address', '地址'), String(args.city || '')) });
  }
  if (command === 'route') {
    const data = await route({
      from: need(args, 'from', '起点'),
      to: need(args, 'to', '终点'),
      mode: String(args.mode || 'transit'),
      departAt: parseLocalDateTime(args['depart-at']) || new Date(),
    });
    return print({ ok: true, data });
  }
  if (command === 'depart') {
    const data = await planDeparture({
      from: need(args, 'from', '起点'),
      to: need(args, 'to', '终点'),
      arriveBy: need(args, 'arrive-by', '最晚到达时间'),
      bufferMin: Number(args.buffer || 30),
      mode: String(args.mode || 'transit'),
    });
    return print({ ok: true, data });
  }
  if (command === 'poi') {
    const data = await poiAround({
      center: need(args, 'center', '中心点'),
      keywords: String(args.keywords || '酒店'),
      radius: Number(args.radius || 3000),
      limit: Number(args.limit || 10),
      city: String(args.city || ''),
    });
    return print({ ok: true, data });
  }
  if (command === 'hubs') {
    const data = await hubCandidates({
      near: need(args, 'near', '位置'),
      kind: String(args.kind || 'airport') === 'train' ? 'train' : 'airport',
      radius: Number(args.radius || 50000),
      limit: Number(args.limit || 8),
    });
    return print({ ok: true, data });
  }
  if (command === 'hotels') {
    const data = await hotelCandidates({
      near: need(args, 'near', '位置'),
      radius: Number(args.radius || 3000),
      limit: Number(args.limit || 8),
    });
    return print({ ok: true, data });
  }
  if (command === 'matrix') {
    const rows = await matrix({
      from: listArg(args.from),
      to: listArg(args.to),
      mode: String(args.mode || 'transit'),
      departAt: parseLocalDateTime(args['depart-at']) || new Date(),
    });
    return print({ ok: true, count: rows.length, rows });
  }
  if (command === 'plan') {
    const arriveBy = parseLocalDateTime(need(args, 'arrive-by', '最晚到达时间'));
    const origin = need(args, 'from', '出发地');
    const target = need(args, 'to', '目的地');
    const buffer = Math.max(0, Number(args.buffer || 30));
    const direct = await planDeparture({ from: origin, to: target, arriveBy: formatLocal(arriveBy), bufferMin: buffer, mode: String(args.mode || 'transit') });
    return print({ ok: true, data: direct, map: mapConfig() });
  }
  throw new Error(`未知命令：${command}`);
}

main().catch((error) => {
  print({ ok: false, error: String(error.message || error) });
  process.exitCode = 1;
});
