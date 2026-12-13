#!/usr/bin/env node
/**
 * 投行系统 CLI
 * DeepSeek Harness 通过本命令调用 OA 能力。输出统一为 JSON，便于 Agent 解析。
 *
 * 环境变量：
 *   AIVESTOR_BASE_URL  默认 http://127.0.0.1:3000
 *   AIVESTOR_TOKEN     已有登录令牌（优先）
 *   AIVESTOR_USERNAME  账号（无 token 时使用）
 *   AIVESTOR_PASSWORD  密码
 */
import process from 'node:process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/* Harness 的 shell 环境会过滤部分变量，AIVESTOR_BASE_URL 可能被替换成旧默认值（3000），
   所以优先读项目根目录 .env 里的真实监听地址，其次才看环境变量 */
function dotEnvValue(key) {
  try {
    const text = fs.readFileSync(path.join(HERE, '..', '.env'), 'utf8');
    const m = text.match(new RegExp(`^\\s*${key}\\s*=\\s*(\\S+)\\s*$`, 'm'));
    return m ? m[1].trim() : '';
  } catch { return ''; }
}

function baseUrlFromDotEnv() {
  try {
    const text = fs.readFileSync(path.join(HERE, '..', '.env'), 'utf8');
    const direct = text.match(/^\s*AIVESTOR_BASE_URL\s*=\s*(\S+)\s*$/m);
    if (direct) return direct[1].trim();
    const port = text.match(/^\s*PORT\s*=\s*(\d+)\s*$/m);
    if (port) return `http://127.0.0.1:${port[1]}`;
  } catch {}
  return '';
}

const BASE = String(baseUrlFromDotEnv() || process.env.AIVESTOR_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
/* 同机多套系统各用各的令牌文件：Harness 的 shell 会过滤环境变量，所以优先读项目 .env 里的 AIVESTOR_TOKEN_FILE */
const TOKEN_FILE = String(dotEnvValue('AIVESTOR_TOKEN_FILE') || process.env.AIVESTOR_TOKEN_FILE || path.join(os.homedir(), '.dsh', 'aivestor-token'));
let token = String(process.env.AIVESTOR_TOKEN || '').trim();
if (!token) {
  try { token = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch {}
}

function help() {
  return {
    ok: true,
    name: 'aivestor-cli',
    runtime: 'DeepSeek Harness',
    usage: 'node cli/aivestor-cli.js <command> [--limit N]',
    commands: {
      health: '检查服务与登录状态',
      'qy:workbench': '综合运营工作台：业绩/成本/毛利/费用/净利、合同回款、按负责人、人效、超期项目（--year 2026）',
      'qy:projects': '数据治理项目（--stage 合同前|进行中|已完成|已终结，--q 关键词）',
      'qy:contracts': '合同台账（--year 2026，--q 关键词）',
      'qy:metrics': '经营看板指标与口径',
      whoami: '当前操作人',
      projects: '项目列表',
      'projects:create': '创建公司档案与投资项目（需 --confirm 1）',
      companies: '公司档案列表',
      funds: '基金列表',
      approvals: '待我审批',
      flows: '审批流配置',
      travel: '差旅订单查询（机票 / 高铁票 / 宾馆）',
      'travel-plan': '行程规划（航班 + 高铁 + 酒店 + 转场时间）',
      'travel-book': '携程真实预订（需 --confirm 1，返回扫码支付链接）',
      'travel-ctrip': '直接调用携程商旅 CLI（flight/train/hotel search|book、plan、tools、call）',
      'travel-match': '差旅订单与发票匹配',
      settlement: '结算配置与差旅台账',
      calendar: '日程查询（--range today|week|month 或 --from/--to）',
      'calendar:create': '新建日程（需 --confirm 1）',
      'calendar:update': '修改日程（需 --confirm 1）',
      'calendar:delete': '删除日程（需 --confirm 1）',
    },
    examples: [
      'node cli/aivestor-cli.js health',
      'node cli/aivestor-cli.js projects --limit 5',
      'node cli/aivestor-cli.js projects:create --company "跃维盛域（北京）量子科技有限公司" --fund "硬科技二期" --create-company 1 --confirm 1',
      'node cli/aivestor-cli.js projects:create --company "广州幻码科技技术有限公司" --fund "硬科技二期" --name "幻码跃迁" --round "A+轮" --owner "王晓伟" --members "朱赫婷,魏康" --confirm 1',
      'node cli/aivestor-cli.js travel --scope current',
      'node cli/aivestor-cli.js travel-match --all 1',
      'node cli/aivestor-cli.js calendar --range today',
      'node cli/aivestor-cli.js calendar:create --title "与幻码跃迁创始团队复盘" --start "明天 14:00" --duration 60 --location "3 号会议室" --confirm 1',
    ],
  };
}

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function localDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function localTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/* ---------- 日程：时间解析 ----------
   CLI 可能跑在任意宿主上，服务器时区是 Asia/Shanghai。
   所以这里不依赖宿主本地时区，一律显式补 +08:00，避免「14:00 写成 UTC 14:00」。 */
const CN_OFFSET = '+08:00';
const pad2 = (v) => String(v).padStart(2, '0');

function cnToday() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

function addDays(date, n) {
  const [y, m, d] = String(date).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400e3).toISOString().slice(0, 10);
}

function toCnIso(raw, { endOfDay = false, label = '时间' } = {}) {
  let text = String(raw == null ? '' : raw).trim();
  if (!text) throw new Error(`缺少${label}`);

  // 今天 / 明天 / 后天 这类相对说法，交给 CLI 换算，避免模型算错日期
  const REL = { 今天: 0, today: 0, 明天: 1, tomorrow: 1, 后天: 2 };
  const head = text.split(/\s+/)[0];
  if (Object.prototype.hasOwnProperty.call(REL, head)) {
    const base = new Date(Date.now() + 8 * 3600e3 + REL[head] * 86400e3);
    const rest = text.slice(head.length).trim();
    text = `${base.toISOString().slice(0, 10)}${rest ? ' ' + rest : ''}`;
  }

  const dateOnly = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (dateOnly) {
    const date = `${dateOnly[1]}-${pad2(dateOnly[2])}-${pad2(dateOnly[3])}`;
    return { iso: `${date}T${endOfDay ? '23:59:59' : '00:00:00'}${CN_OFFSET}`, date, clock: endOfDay ? '23:59' : '00:00', allDay: !endOfDay };
  }

  const withClock = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (withClock) {
    const date = `${withClock[1]}-${pad2(withClock[2])}-${pad2(withClock[3])}`;
    const clock = `${pad2(withClock[4])}:${withClock[5]}`;
    return { iso: `${date}T${clock}:${withClock[6] || '00'}${CN_OFFSET}`, date, clock, allDay: false };
  }

  // 已经带时区偏移或 ISO 全串，直接交给 Date
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${label}无法识别：${raw}。请用 "2026-12-10" 或 "2026-12-10 14:30"`);
  }
  return { iso: parsed.toISOString(), date: localDate(parsed), clock: localTime(parsed), allDay: false };
}

/* 直接写库的只有这两类；请假/外出/出差走审批流，不能走这个接口 */
const CAL_DIRECT_TYPES = { schedule: '日程', meeting: '线上会议' };
const CAL_APPROVAL_TYPES = { leave: '请假', outside: '外出', trip: '出差' };

function calTypeOf(raw) {
  const key = String(raw || 'schedule').trim().toLowerCase();
  if (CAL_DIRECT_TYPES[key]) return key;
  if (CAL_APPROVAL_TYPES[key]) {
    throw new Error(`「${CAL_APPROVAL_TYPES[key]}」不能直接写日程，需要走 OA 审批流申请。当前 CLI 只支持直接写入：${Object.entries(CAL_DIRECT_TYPES).map(([k, v]) => `${k}（${v}）`).join('、')}`);
  }
  throw new Error(`--type 无效：${raw}。可选：${Object.keys(CAL_DIRECT_TYPES).join(' / ')}`);
}

function calendarItem(row) {
  return {
    id: row.id,
    title: row.title,
    event_type: row.event_type,
    event_type_label: CAL_DIRECT_TYPES[row.event_type] || CAL_APPROVAL_TYPES[row.event_type] || row.event_type,
    date: localDate(row.start_at),
    start: localDate(row.start_at) === localDate(row.end_at) ? localTime(row.start_at) : localDate(row.start_at) + ' ' + localTime(row.start_at),
    end: localTime(row.end_at),
    start_at: row.start_at,
    end_at: row.end_at,
    all_day: Boolean(row.all_day),
    location: row.location || '',
    note: row.note || '',
    project_id: row.project_id || null,
    reminder_minutes: row.reminder_minutes,
    meeting_url: row.meeting_url || null,
    owner_name: row.owner_name || null,
    /* 周会、请假/外出/出差这类由别的模块生成，日程接口改不了，标出来免得模型白试一次。
       服务端对周会已自带 editable（强权限为 true），优先尊重它。 */
    editable: row.editable === undefined || row.editable === null
      ? row.source !== 'weekly_meeting' && !row.request_type
      : Boolean(row.editable),
  };
}

async function request(path, options = {}) {
  if (!token && process.env.AIVESTOR_USERNAME && process.env.AIVESTOR_PASSWORD) {
    const login = await fetch(BASE + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: String(process.env.AIVESTOR_USERNAME),
        password: String(process.env.AIVESTOR_PASSWORD),
      }),
    });
    const data = await login.json().catch(() => ({}));
    if (!login.ok) throw new Error(data.error || `登录失败 HTTP ${login.status}`);
    token = data.token || '';
  }
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      accept: 'application/json',
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

async function main() {
  const command = String(process.argv[2] || 'help').toLowerCase();
  if (['help', '--help', '-h'].includes(command)) return print(help());
  if (command === 'health') {
    const health = await request('/api/health');
    let me = null;
    try { me = await request('/api/auth/me'); } catch {}
    return print({ ok: true, base: BASE, service: health, user: me?.user || null });
  }
  if (command === 'whoami') {
    const me = await request('/api/auth/me');
    return print({ ok: true, user: me.user || null });
  }
  const limit = Math.max(1, Math.min(100, Number(arg('--limit', '20')) || 20));
  /* ---------- 日程 ---------- */
  if (command === 'calendar' || command === 'calendar:list') {
    const range = String(arg('--range', '') || '').trim().toLowerCase();
    let from = String(arg('--from', '') || '').trim().slice(0, 10);
    let to = String(arg('--to', '') || '').trim().slice(0, 10);
    const today = cnToday();
    if (!from || !to) {
      if (range === 'week' || range === '7d') {
        from = today; to = addDays(today, 6);
      } else if (range === 'month') {
        const y = Number(today.slice(0, 4));
        const m = Number(today.slice(5, 7));
        from = `${today.slice(0, 7)}-01`;
        const nextFirst = m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`;
        to = addDays(nextFirst, -1);
      } else if (/^\d+d$/.test(range)) {
        from = today; to = addDays(today, Math.max(0, Number(range.replace('d', '')) - 1));
      } else {
        from = today; to = today;
      }
    }
    const scope = String(arg('--scope', 'mine')) === 'company' ? 'company' : 'mine';
    const qs = `from=${encodeURIComponent(from + 'T00:00:00' + CN_OFFSET)}&to=${encodeURIComponent(to + 'T23:59:59' + CN_OFFSET)}&scope=${scope}`;
    const data = await request(`/api/calendar/events?${qs}`);
    const all = Array.isArray(data.data) ? data.data : [];
    const items = all.slice(0, limit).map(calendarItem);
    return print({
      ok: true,
      range: from === to ? from : `${from} ~ ${to}`,
      scope: data.scope || scope,
      count: all.length,
      items,
    });
  }
  if (command === 'calendar:create') {
    if (String(arg('--confirm', '0')) !== '1') throw new Error('写入日程必须显式传 --confirm 1');
    const title = String(arg('--title') || '').trim();
    if (!title) throw new Error('缺少 --title 日程标题');
    const type = calTypeOf(arg('--type', 'schedule'));

    // 开始时间：--start 优先；否则 --date + --start-time（默认 09:00）
    let startInput = String(arg('--start', '') || '').trim();
    if (!startInput) {
      const date = String(arg('--date', '') || '').trim();
      if (!date) throw new Error('缺少时间：用 --start "2026-12-10 14:00"，或 --date 2026-12-10 --start-time 14:00');
      const st = String(arg('--start-time', '') || '').trim();
      startInput = st ? `${date} ${st}` : date;
    }
    const start = toCnIso(startInput, { label: '开始时间' });

    // 结束时间：--end 优先；否则按 --duration（默认 60 分钟）；只给日期则视为全天
    const endArg = String(arg('--end', '') || '').trim();
    const durationArg = String(arg('--duration', '') || '').trim();
    let allDay = String(arg('--all-day', '0')) === '1';
    let end;
    if (endArg) {
      end = toCnIso(endArg, { endOfDay: /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(endArg), label: '结束时间' });
    } else if (start.allDay) {
      allDay = true;
      end = toCnIso(start.date, { endOfDay: true, label: '结束时间' });
    } else {
      const minutes = durationArg ? Number(durationArg) : 60;
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) throw new Error('--duration 需为 1–1440 分钟');
      end = { iso: new Date(new Date(start.iso).getTime() + minutes * 60000).toISOString(), allDay: false };
    }
    if (new Date(end.iso) < new Date(start.iso)) throw new Error('结束时间不能早于开始时间');

    const reminder = Number(String(arg('--reminder', '15')));
    if (!Number.isFinite(reminder) || reminder < 0 || reminder > 120) throw new Error('--reminder 需为 0–120 分钟');

    let meetingUrl = String(arg('--meeting-url', '') || '').trim();
    if (type === 'meeting') {
      if (!meetingUrl) throw new Error('--type meeting 需要 --meeting-url 会议链接');
      if (!/^https?:\/\//i.test(meetingUrl)) throw new Error('--meeting-url 需以 http:// 或 https:// 开头');
    }
    let provider = String(arg('--meeting-provider', '') || '').trim();
    if (!provider && meetingUrl) {
      if (/meeting\.tencent\.com|voovmeeting/i.test(meetingUrl)) provider = 'tencent';
      else if (/feishu|larksuite/i.test(meetingUrl)) provider = 'feishu';
      else provider = 'other';
    }

    let projectId = null;
    const projectArg = String(arg('--project', '') || '').trim();
    if (projectArg) {
      const projects = (await request('/api/projects')).data || [];
      const norm = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
      const hit = projects.find((p) => p.id === projectArg) || projects.find((p) => norm(p.name) === norm(projectArg));
      if (!hit) throw new Error(`未找到项目「${projectArg}」`);
      projectId = hit.id;
    }

    // 冲突只提示、不阻断：用户已确认写入，硬拦会让人以为写失败
    const dayFrom = `${localDate(start.iso)}T00:00:00${CN_OFFSET}`;
    const dayTo = `${localDate(end.iso)}T23:59:59${CN_OFFSET}`;
    let conflicts = [];
    try {
      const exist = (await request(`/api/calendar/events?from=${encodeURIComponent(dayFrom)}&to=${encodeURIComponent(dayTo)}`)).data || [];
      conflicts = exist
        .filter((e) => e.source !== 'weekly')
        .filter((e) => new Date(e.start_at) < new Date(end.iso) && new Date(e.end_at) > new Date(start.iso))
        .map((e) => ({ id: e.id, title: e.title, start: localTime(e.start_at), end: localTime(e.end_at) }));
    } catch {}

    const body = {
      title: title.slice(0, 200),
      event_type: type,
      start_at: start.iso,
      end_at: end.iso,
      all_day: allDay,
      location: String(arg('--location', '') || '').trim() || null,
      note: String(arg('--note', '') || '').trim() || null,
      reminder_minutes: reminder,
      project_id: projectId,
      meeting_provider: provider || null,
      meeting_url: meetingUrl || null,
    };
    const created = (await request('/api/calendar/events', { method: 'POST', body: JSON.stringify(body) })).data;
    return print({ ok: true, created: true, event: calendarItem(created), conflicts });
  }
  if (command === 'calendar:update') {
    if (String(arg('--confirm', '0')) !== '1') throw new Error('修改日程必须显式传 --confirm 1');
    const id = String(arg('--id', '') || '').trim();
    if (!id) throw new Error('缺少 --id 日程 ID');
    const body = {};
    if (String(arg('--title', '') || '').trim()) body.title = String(arg('--title')).trim().slice(0, 200);
    const startArg = String(arg('--start', '') || '').trim();
    const endArg = String(arg('--end', '') || '').trim();
    const durationArg = String(arg('--duration', '') || '').trim();
    if (startArg) {
      const s = toCnIso(startArg, { label: '开始时间' });
      body.start_at = s.iso;
      if (endArg) {
        body.end_at = toCnIso(endArg, { label: '结束时间' }).iso;
      } else if (durationArg) {
        const minutes = Number(durationArg);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) throw new Error('--duration 需为 1–1440 分钟');
        body.end_at = new Date(new Date(s.iso).getTime() + minutes * 60000).toISOString();
      } else {
        throw new Error('移动开始时间时请同时给 --duration 或 --end，否则结束时间会留在原地把日程拉长');
      }
      if (new Date(body.end_at) < new Date(body.start_at)) throw new Error('结束时间不能早于开始时间');
    } else if (endArg) {
      body.end_at = toCnIso(endArg, { label: '结束时间' }).iso;
    }
    if (arg('--location')) body.location = String(arg('--location')).trim() || null;
    if (arg('--note')) body.note = String(arg('--note')).trim() || null;
    if (String(arg('--reminder', '') || '').trim()) {
      const reminder = Number(arg('--reminder'));
      if (!Number.isFinite(reminder) || reminder < 0 || reminder > 120) throw new Error('--reminder 需为 0–120 分钟');
      body.reminder_minutes = reminder;
    }
    if (String(arg('--all-day', '') || '').trim()) body.all_day = String(arg('--all-day')) === '1';
    if (!Object.keys(body).length) throw new Error('没有要修改的字段：可用 --title / --start / --end / --duration / --location / --note / --reminder / --all-day');
    const updated = (await request(`/api/calendar/events/${id}`, { method: 'PATCH', body: JSON.stringify(body) })).data;
    return print({ ok: true, updated: true, event: calendarItem(updated) });
  }
  if (command === 'calendar:delete') {
    if (String(arg('--confirm', '0')) !== '1') throw new Error('删除日程必须显式传 --confirm 1');
    const id = String(arg('--id', '') || '').trim();
    if (!id) throw new Error('缺少 --id 日程 ID');
    await request(`/api/calendar/events/${id}`, { method: 'DELETE' });
    return print({ ok: true, deleted: true, id });
  }
  if (command === 'travel') {
    const scope = ['current', 'history', 'all'].includes(String(arg('--scope', 'current'))) ? String(arg('--scope', 'current')) : 'current';
    const all = String(arg('--all', '0')) === '1' ? '&all=1' : '';
    const data = await request(`/api/travel/orders?scope=${encodeURIComponent(scope)}${all}`);
    const items = (data.data || []).slice(0, limit).map((x) => ({
      order_no: x.order_no, category: x.category, category_label: x.category_label,
      date: x.checkin_date || localDate(x.depart_at),
      amount: x.amount, status: x.status, status_label: x.status_label,
      invoice_status: x.invoice_status, invoice_status_label: x.invoice_status_label,
      invoice_no: x.invoice_no, title: x.title, is_history: x.is_history,
    }));
    return print({ ok: true, scope, count: items.length, summary: data.summary || null, items });
  }
  if (command === 'travel-plan') {
    const body = {
      from: arg('--from'), to: arg('--to'), date: arg('--date'),
      return_date: arg('--return-date') || arg('--return_date'),
      origin: arg('--origin'), meeting: arg('--meeting'),
      arrive_by: arg('--arrive-by') || arg('--arrive_by'),
      modes: arg('--modes', 'flight,train'), nights: arg('--nights'),
      include_hotels: String(arg('--no-hotels', '0')) !== '1',
    };
    const data = await request('/api/travel/plan', { method: 'POST', body: JSON.stringify(body) });
    return print({ ok: true, ...data });
  }
  if (command === 'travel-book') {
    if (String(arg('--confirm', '0')) !== '1') throw new Error('真实预订必须显式传 --confirm 1');
    const raw = arg('--offer-json') || arg('--offer') || '{}';
    let offer = {};
    try { offer = JSON.parse(raw); } catch { throw new Error('--offer-json 必须是 JSON'); }
    const body = {
      confirm: true, category: arg('--category', offer.category || 'flight'), offer,
      traveler: arg('--traveler'), phone: arg('--phone'),
    };
    const data = await request('/api/travel/ctrip/book', { method: 'POST', body: JSON.stringify(body) });
    return print({ ok: true, ...data });
  }
  if (command === 'travel-ctrip') {
    const sub = process.argv.slice(3);
    const result = spawnSync(process.execPath, [path.join(HERE, 'ctrip-cli.js'), ...sub], {
      cwd: path.resolve(HERE, '..'), env: process.env, encoding: 'utf8', timeout: 120000,
    });
    if (result.error) throw result.error;
    const text = String(result.stdout || '').trim();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return print(parsed || { ok: result.status === 0, code: result.status, output: text, error: String(result.stderr || '').trim() || undefined });
  }
  if (command === 'settlement') {
    const configs = await request('/api/settlement/travel/configs');
    const ledger = String(arg('--ledger', '0')) === '1'
      ? await request(`/api/settlement/travel/ledger?from=${encodeURIComponent(arg('--from'))}&to=${encodeURIComponent(arg('--to'))}`)
      : null;
    return print({ ok: true, configs: configs.data || [], ledger: ledger?.data || null });
  }
  if (command === 'travel-match') {
    const all = String(arg('--all', '0')) === '1' ? '1' : '';
    const data = await request('/api/travel/match-invoices', { method: 'POST', body: JSON.stringify({ all }) });
    return print({ ok: true, ...data.data });
  }
  /* ---------- 乔天数据治理平台：经营与交付（只读） ---------- */
  if (command === 'qy:workbench') {
    const year = arg('--year');
    const d = (await request('/api/qy/workbench' + (year ? `?year=${encodeURIComponent(year)}` : ''))).data || {};
    const top = (rows) => (rows || []).slice().sort((a, b) => (b.revenue || 0) - (a.revenue || 0)).slice(0, limit);
    return print({ ok: true, year: d.year, years: d.years, unit: '元', header: d.header, kpis: d.kpis || '当前账号无权查看经营金额',
      byOwner: top(d.byOwner), byStage: d.byStage, efficiency: d.efficiency,
      ledger_count: (d.ledger || []).length,
      overdue: (d.ledger || []).filter((r) => r.overdue_status === '已超期' || r.overdue_status === '有超期风险').slice(0, limit)
        .map((r) => ({ name: r.name, stage: r.stage, pm: r.pm_name, overdue: r.overdue_status, reason: r.overdue_reason, note: r.note })) });
  }
  if (command === 'qy:projects') {
    const stage = arg('--stage');
    const q = arg('--q');
    const rows = ((await request('/api/qy/projects')).data || [])
      .filter((r) => (!stage || r.stage === stage) && (!q || [r.name, r.company_name, r.pm, r.members, r.region].some((v) => String(v || '').includes(q))));
    return print({ ok: true, count: rows.length, items: rows.slice(0, limit).map((r) => ({
      name: r.name, customer: r.company_name, stage: r.stage, pm: r.pm, members: r.members, region: r.region,
      plan_man_days: r.plan_man_days, actual_man_days: r.actual_man_days, progress: r.progress, planned_end: r.planned_end,
      overdue: r.overdue_status, overdue_reason: r.overdue_reason })) });
  }
  if (command === 'qy:contracts') {
    const year = arg('--year');
    const q = arg('--q');
    const rows = ((await request('/api/qy/contracts' + (year ? `?year=${encodeURIComponent(year)}` : ''))).data || [])
      .filter((r) => !q || [r.contract_no, r.company_name, r.project_name, r.contract_owner, r.pm_name].some((v) => String(v || '').includes(q)));
    return print({ ok: true, unit: '元', count: rows.length, items: rows.slice(0, limit) });
  }
  if (command === 'qy:metrics') {
    const data = (await request('/api/qy/dashboard')).data || [];
    return print({ ok: true, items: data.map((m) => ({ code: m.code, title: m.title, value: m.value, unit: m.unit, definition: m.definition })) });
  }
  if (command === 'projects') {
    const data = await request('/api/projects');
    return print({ ok: true, count: Array.isArray(data.data) ? data.data.length : 0, items: (data.data || []).slice(0, limit) });
  }
  if (command === 'companies') {
    const data = await request('/api/companies');
    const items = (data.data || []).slice(0, limit).map((c) => ({
      id: c.id, full_name: c.full_name, short_name: c.short_name, credit_code: c.credit_code,
      legal_representative: c.legal_representative, founded_at: c.founded_at,
      registered_capital: c.registered_capital, location: c.location,
      registration_status: c.registration_status, registered_address: c.registered_address,
    }));
    return print({ ok: true, count: Array.isArray(data.data) ? data.data.length : 0, items });
  }
  if (command === 'projects:create') {
    if (String(arg('--confirm', '0')) !== '1') throw new Error('创建项目必须显式传 --confirm 1');
    const companyQuery = String(arg('--company') || '').trim();
    if (!companyQuery) throw new Error('缺少 --company 公司全称');
    const normalize = (v) => String(v || '').replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').toLowerCase();

    const fundList = ((await request('/api/funds')).data || []).filter((f) => f.status === 'active');
    const fundQuery = String(arg('--fund') || '').trim();
    let fund = null;
    if (fundQuery) {
      fund = fundList.find((f) => f.id === fundQuery)
        || fundList.find((f) => normalize(f.name) === normalize(fundQuery) || normalize(f.short_name) === normalize(fundQuery))
        || fundList.find((f) => normalize(f.name).includes(normalize(fundQuery)) || normalize(f.short_name).includes(normalize(fundQuery)));
    } else if (fundList.length === 1) {
      fund = fundList[0];
    }
    if (!fund) {
      throw new Error(`请用 --fund 指定基金。当前启用：${fundList.map((f) => `${f.name}${f.short_name ? `（${f.short_name}）` : ''}`).join('；') || '无'}`);
    }

    const orgUsers = (await request('/api/org-users')).data || [];
    const findUser = (name) => {
      const key = normalize(name);
      return orgUsers.find((u) => normalize(u.full_name) === key || normalize(u.username) === key) || null;
    };
    const ownerName = String(arg('--owner') || '').trim();
    const owner = ownerName ? findUser(ownerName) : null;
    if (ownerName && !owner) throw new Error(`未找到项目负责人「${ownerName}」`);
    const allowedRoles = ['合伙人', '投资经理', '风控经理', '分析师'];
    const ownerRole = String(arg('--owner-role') || '项目负责人').trim();
    const memberRoleMap = new Map();
    for (const pair of String(arg('--member-roles') || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean)) {
      const [name, role] = pair.split(/[=:：]/).map((x) => String(x || '').trim());
      if (!name || !role) throw new Error(`--member-roles 格式应为「姓名=角色」，收到：${pair}`);
      if (!allowedRoles.includes(role)) throw new Error(`成员角色「${role}」无效，可选：${allowedRoles.join('、')}`);
      memberRoleMap.set(normalize(name), role);
    }
    const memberNames = String(arg('--members') || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
    const extraMembers = [];
    const missingMembers = [];
    for (const name of memberNames) {
      const user = findUser(name);
      if (user) {
        if (!extraMembers.some((m) => m.id === user.id)) extraMembers.push(user);
      } else {
        missingMembers.push(name);
      }
    }
    if (missingMembers.length) throw new Error(`未找到项目成员：${missingMembers.join('、')}`);

    const companyList = (await request('/api/companies')).data || [];
    let company = companyList.find((c) => normalize(c.full_name) === normalize(companyQuery))
      || companyList.find((c) => normalize(c.short_name) === normalize(companyQuery));
    if (!company && String(arg('--create-company', '0')) === '1') {
      const lookup = await request(`/api/companies/qcc/lookup?name=${encodeURIComponent(companyQuery)}`);
      const payload = lookup.data && lookup.data.company ? lookup.data.company : lookup.data;
      if (!payload || !payload.full_name) throw new Error('企查查未返回可创建的公司档案');
      company = (await request('/api/companies', { method: 'POST', body: JSON.stringify(payload) })).data;
    }
    if (!company) throw new Error(`未找到公司「${companyQuery}」，如需自动建档请传 --create-company 1`);

    const body = {
      company_id: company.id,
      fund_id: fund.id,
      name: String(arg('--name') || company.short_name || company.full_name).trim(),
      pipeline: ['pre', 'post', 'reserve', 'dropped'].includes(String(arg('--pipeline', 'pre'))) ? String(arg('--pipeline', 'pre')) : 'pre',
      stage: String(arg('--stage', '储备')),
      round: arg('--round') || null,
      pre_money_valuation: arg('--pre-money-valuation') || null,
      financing_amount: arg('--financing-amount') || null,
    };
    const allProjects = (await request('/api/projects')).data || [];
    const applyMembers = async (projectId) => {
      if (!owner && !extraMembers.length) return null;
      if (!projectId) throw new Error('项目已创建，但接口未返回项目 ID，无法配置项目组');
      const detail = await request(`/api/projects/${projectId}`);
      const merged = new Map((detail.data.members || []).map((m) => [m.user_id, { user_id: m.user_id, role: m.role }]));
      if (owner) merged.set(owner.id, { user_id: owner.id, role: ownerRole });
      for (const user of extraMembers) {
        const role = memberRoleMap.get(normalize(user.full_name)) || memberRoleMap.get(normalize(user.username)) || '投资经理';
        if (!merged.has(user.id)) merged.set(user.id, { user_id: user.id, role });
      }
      try {
        await request(`/api/projects/${projectId}`, {
          method: 'PATCH',
          body: JSON.stringify({ members: [...merged.values()] }),
        });
        return {
          owner: owner ? { id: owner.id, full_name: owner.full_name, role: ownerRole } : null,
          members: extraMembers.map((u) => ({
            id: u.id,
            full_name: u.full_name,
            role: memberRoleMap.get(normalize(u.full_name)) || memberRoleMap.get(normalize(u.username)) || '投资经理',
          })),
        };
      } catch (error) {
        return { error: `项目已创建，但项目组配置失败：${String(error.message || error)}` };
      }
    };
    const existing = allProjects.find((p) => p.company_id === company.id && p.fund_id === fund.id && normalize(p.name) === normalize(body.name));
    if (existing) {
      return print({
        ok: true, skipped: true, reason: '项目已存在，未重复创建',
        company: { id: company.id, full_name: company.full_name, short_name: company.short_name || '' },
        fund: { id: fund.id, name: fund.name, short_name: fund.short_name || '' },
        project: existing,
        members: await applyMembers(existing.id),
      });
    }
    const created = await request('/api/projects', { method: 'POST', body: JSON.stringify(body) });
    const memberResult = await applyMembers(created.data && created.data.id);
    return print({
      ok: true,
      company: { id: company.id, full_name: company.full_name, short_name: company.short_name || '' },
      fund: { id: fund.id, name: fund.name, short_name: fund.short_name || '' },
      project: created.data || null,
      members: memberResult,
    });
  }
  if (command === 'funds') {
    const data = await request('/api/funds');
    return print({ ok: true, count: Array.isArray(data.data) ? data.data.length : 0, items: (data.data || []).slice(0, limit) });
  }
  if (command === 'approvals') {
    const data = await request('/api/approvals/pending');
    return print({ ok: true, count: Array.isArray(data.data) ? data.data.length : 0, items: (data.data || []).slice(0, limit) });
  }
  if (command === 'flows') {
    const data = await request('/api/approval-flows');
    return print({ ok: true, count: Array.isArray(data.data) ? data.data.length : 0, items: (data.data || []).slice(0, limit) });
  }
  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((e) => {
  print({ ok: false, error: String(e && e.message ? e.message : e) });
  process.exitCode = 1;
});
