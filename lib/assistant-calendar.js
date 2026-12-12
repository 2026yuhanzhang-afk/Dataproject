/**
 * 个人助理的「窄工具层」——只开日程这一个白名单动作。
 *
 * 为什么不给助理 shell / Harness：
 *   DSH 的 workspace-write 实测只拦写、不拦读、放过 /tmp（内核 landlock 仅部分生效），
 *   而全局引用会把邮件正文、附件文字原样喂进提示词。一旦提示注入成功，助理就能读到
 *   .env 里的数据库口令和模型 Key。所以这里不让助理执行任何命令。
 *
 * 这一层怎么做事：
 *   1. 便宜的本地闸门（正则）判断这句是不是日程请求，不是就直接放行走原来的对话；
 *   2. 是的话，让模型只输出一段严格 JSON（日期/时间/标题/地点…），不做任何执行；
 *   3. 服务端校验这段 JSON，用**当前用户自己的会话令牌**调 OA 日历接口；
 *   4. 回复由服务端拼装，字段全部来自接口返回值，不让模型复述以免编造。
 */
import crypto from 'node:crypto';
import { chatCompletion } from './llm.js';
import { aivestorBaseUrl } from './harness.js';

const CN_OFFSET = '+08:00';
const pad2 = (v) => String(v).padStart(2, '0');

/* 一句话里同时出现「日程类名词」和「写动作或时间」，才值得花一次模型调用去抽取。
   纯「今天有什么日程」也要走工具，因为基模拿不到日历数据。 */
const CAL_NOUN = /(日程|日历|行程|会议|开会|例会|周会|评审|面谈|拜访|约见|碰头|饭局|提醒|排期|请假|休假|调休|外出)/;
const WRITE_VERB = /(加|放|写|记|安排|约|排|新建|创建|建|改|挪|调|推迟|提前|取消|删)/;
/* 中文数字也要认：「下午四点」不是 \d 能匹配的 */
const TIME_HINT = /(今天|今日|明天|明日|后天|大后天|下周|本周|这周|周[一二三四五六日天]|\d{1,2}\s*[点:：]|[一二三四五六七八九十两]\s*[点時时]|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\s*月\s*\d{1,2})/;
const CAL_DELETE = /(取消|删|撤掉|撤销|去掉|不用了|不去了|不开了|作废)/;
const CAL_UPDATE = /(改|挪|调|推迟|提前|延后|换到|移到|搬|顺延)/;
/* 「为何日程表里还有北京鹏」这类问句没有时间词也没有写动词，但它要的是真实数据，
   落到模型手里只会得到「我读不到你的日历」。 */
const QUERY_HINT = /(还有|有没有|为什么|为何|是不是|哪些|几条|查一下|查查|看看|显示|列一下|列出|有什么|在哪)/;

export function looksLikeCalendarRequest(text) {
  const s = String(text || '');
  if (!s || s.length > 2000) return false;
  if (CAL_NOUN.test(s)) return TIME_HINT.test(s) || WRITE_VERB.test(s) || QUERY_HINT.test(s);
  /* 「取消明天下午三点那个会」「把周例会改到四点」——没有「日程/会议」字样，
     但有改/删动词 + 时间指向，同样要接住，否则这句话会落到模型手里，然后它编一条「已取消」给你。 */
  return (CAL_DELETE.test(s) || CAL_UPDATE.test(s)) && TIME_HINT.test(s);
}

function isWriteRequest(text) {
  return WRITE_VERB.test(String(text || ''));
}

function cnToday() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
}

function cnWeekday(date) {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const [y, m, d] = String(date).split('-').map(Number);
  return names[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function localDateOf(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value || '').slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function localClockOf(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

function hourLabel(hhmm) {
  const [h, m] = String(hhmm || '').split(':');
  if (h === undefined) return '';
  return Number(m) ? `${Number(h)}:${m}` : `${Number(h)} 点`;
}

/* 从模型输出里抠 JSON：它有时会包 ```json 或加一句解释 */
function parseJsonLoose(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

function todayContext() {
  const today = cnToday();
  return `${today}（${cnWeekday(today)}），时区 Asia/Shanghai（UTC+8）`;
}

/* --------------------------------------------------------------- 抽取 */
/* ------------------------------------------------- 多轮补全：pending 意图
   实测问题：工具层问「「外滩开会」定在 2026-12-14，几点开始？全天的话也可以直接说「全天」」，
   用户回一句「全天」—— 这句话单看既没有日程名词也没有时间词，闸门判定「不是日程请求」就放行了，
   落到普通模型手里，它没有写日历的能力，于是编一份 .ics 给用户导入。

   所以：只要工具层问了句（缺标题 / 缺日期 / 缺时间 / 改哪条 / 改成什么），
   就在这里记一条 pending；下一条消息直接并进来抽，不再看闸门。
   10 分钟过期，避免过期意图把无关对话拐到日程上。 */
const PENDING_TTL_MS = 10 * 60 * 1000;
const pendingByKey = new Map();

function pendingKey(userId, topicId) {
  return `${userId || 'u'}:${topicId || 'na'}`;
}

function rememberPending(userId, topicId, brief) {
  pendingByKey.set(pendingKey(userId, topicId), { brief, at: Date.now() });
}

function takePending(userId, topicId) {
  const key = pendingKey(userId, topicId);
  const row = pendingByKey.get(key);
  if (!row) return null;
  if (Date.now() - row.at > PENDING_TTL_MS) { pendingByKey.delete(key); return null; }
  pendingByKey.delete(key);   /* 一次有效：这一句用完就清，避免连续几句都被当成日程 */
  return row;
}

function clearPending(userId, topicId) {
  pendingByKey.delete(pendingKey(userId, topicId));
}

/* 把已知字段压成一行给抽取器看，让它知道「这句是在补哪条日程的哪个空」 */
function briefOfIntent(intent) {
  if (!intent) return '';
  const parts = [];
  if (intent.action) parts.push(`动作=${intent.action}`);
  if (intent.title) parts.push(`标题=${intent.title}`);
  if (intent.date) parts.push(`日期=${intent.date}`);
  if (intent.start_time) parts.push(`开始=${intent.start_time}`);
  if (intent.all_day) parts.push('已定为全天');
  if (intent.event_type && intent.event_type !== 'schedule') parts.push(`类型=${intent.event_type}`);
  if (intent.target_title) parts.push(`目标=${intent.target_title}`);
  if (intent.target_date) parts.push(`目标日期=${intent.target_date}`);
  if (intent.new_date) parts.push(`改到=${intent.new_date}`);
  if (intent.new_start_time) parts.push(`改成=${intent.new_start_time}`);
  return parts.join('；');
}

async function extractIntent({ text, model, apiKey, writeMode, brief = '', page = '', history = [] }) {
  const system = [
    '你是日程指令解析器。只输出一个 JSON 对象，不要解释、不要 Markdown 代码块。',
    `今天是 ${todayContext()}。用户说「明天」就是今天+1 天，以此类推。`,
    'JSON 字段：',
    '{"action":"create|query|update|delete|none","title":"","date":"YYYY-MM-DD","start_time":"HH:mm","end_time":"HH:mm",',
    ' "duration_minutes":null,"all_day":false,"location":"","note":"","event_type":"schedule|meeting|leave|outside|trip",',
    ' "meeting_url":"","range":"today|week|month","from":"YYYY-MM-DD","to":"YYYY-MM-DD",',
    ' "target_title":"","target_date":"YYYY-MM-DD","target_time":"HH:mm",',
    ' "new_title":"","new_date":"YYYY-MM-DD","new_start_time":"HH:mm","new_end_time":"HH:mm","new_location":"","new_duration_minutes":null}',
    '规则：',
    '- 要新建日程用 create；只查看用 query；要改已有日程用 update；要取消/删除已有日程用 delete；都不是用 none。',
    '- update / delete 必须填 target_* —— 用来定位「哪一条」。用户只说了标题就填 target_title，只说了时间就填 target_date + target_time。',
    '- target_title 要填用户能辨认的原词（如「北京鹏」「周例会」），不要擅自补全成你没见过的名字。',
    '- update 时把「要改成什么」写进 new_* 字段；没提到的字段留空表示不改。',
    '- date / new_date / target_date 必须是绝对日期，不要把「明天」原样写回来。',
    '- 用户只说时长就用 duration_minutes；只说结束时间就用 end_time；什么都没说留空。',
    '- 用户只说日期没给时间，且像整天的事（如「团建」「出差一天」），all_day 置 true。',
    '- event_type 默认 schedule；明确说线上会议/腾讯会议才用 meeting；提到请假/休假用 leave，外出/居家用 outside，出差用 trip。',
    '- 请假、外出、出差只需填 event_type，其余可留空——它们不走日程直写。',
    '- query 用 range（today/week/month）或 from/to 表示范围。',
    '- 不要编造用户没说的标题、地点、参会人；不确定就留空。',
  ].join('\n');
  const historyLines = (Array.isArray(history) ? history : [])
    .filter((m) => m && String(m.content || '').trim())
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : '助理'}：${String(m.content).replace(/\s+/g, ' ').slice(0, 200)}`);
  const user = [
    brief ? `上一轮已经在补全这条日程，已知：${brief}\n用户这次只是补充：${String(text || '').slice(0, 600)}\n`
      + '请把「已知」和「这次补充」合并成一个完整意图；这次只说了全天的，就 all_day=true 且不要编造具体钟点。'
      : `用户原话：${String(text || '').slice(0, 1200)}`,
    historyLines.length
      ? `\n最近对话（用来补全用户这次没说完的信息；用户只说「加入日程」「就这样」「好」这类确认语时，要取最近一条提到的具体事项作为意图主体）：\n${historyLines.join('\n')}`
      : '',
  ].filter(Boolean).join('\n');
  const result = await chatCompletion({
    baseUrl: model.base_url,
    apiKey,
    model: model.model_id,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature: 0,
    maxTokens: 500,
    timeoutMs: 45000,
  });
  const parsed = parseJsonLoose(result.content);
  if (!parsed) return null;
  const action = String(parsed.action || 'none').trim().toLowerCase();
  if (!['create', 'query', 'update', 'delete', 'none'].includes(action)) return null;

  /* 三道闸门是同一个道理：建/改/删都必须有用户亲口的动词。
     否则模型一句「这句像是在取消」就能真删掉一条日程。宁可回问一句，也不猜。 */
  const spoken = String(text || '');
  const DELETE_VERB = /(取消|删|撤掉|撤销|去掉|不用了|不去了|不开了|作废)/;
  const UPDATE_VERB = /(改|挪|调|推迟|提前|延后|换到|移到|搬|顺延)/;
  if (action === 'create' && !writeMode) {
    /* 实测卡点：在「日程对话」页面里，用户最常见的说法是陈述句——
       「周二上午9:00到南通开智能制造会议」，没有「加/写/安排」这类动词，
       于是被上面这条保险判成 none，放给普通模型，模型只能吐 .ics。
       所以：只在日程对话页面、且时间与事项都给全时，才认陈述句为新建；
       缺 title 或时间的（多半是「周二有什么日程」这种问句）仍然落回 query/none。 */
    const title = String(parsed.title || '').trim();
    /* 只要「事项 + 具体日期」齐了就让进 runCreate：缺几点、缺结束时间由它去追问，
       追问会留下 pending，用户下一句「9 点」就能接住。 */
    const concrete = title.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || ''));
    if (!(page === 'calendar' && concrete)) return { action: 'none' };
  }
  if (action === 'delete' && !(DELETE_VERB.test(spoken) || UPDATE_VERB.test(spoken))) return { action: 'none' };
  if (action === 'update' && !UPDATE_VERB.test(spoken)) return { action: 'none' };
  return { ...parsed, action };
}

/* --------------------------------------------------------------- 执行 */
async function withUserToken(sql, userId, fn) {
  const token = crypto.randomBytes(32).toString('hex');
  await sql`INSERT INTO oa_sessions (user_id, token, expires_at, user_agent)
            VALUES (${userId}, ${token}, ${new Date(Date.now() + 5 * 60000)}, 'assistant-tool')`;
  try {
    return await fn(token);
  } finally {
    try { await sql`DELETE FROM oa_sessions WHERE token = ${token}`; } catch {}
  }
}

async function callApi(token, path, options = {}) {
  const base = aivestorBaseUrl().replace(/\/+$/, '');
  const res = await fetch(base + path, {
    ...options,
    headers: {
      accept: 'application/json',
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      authorization: 'Bearer ' + token,
      ...(options.headers || {}),
    },
  });
  let json = null;
  try { json = await res.json(); } catch {}
  if (!res.ok) {
    const error = new Error((json && json.error) || `HTTP ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return json;
}

function eventLine(row) {
  const date = localDateOf(row.start_at);
  const clock = row.all_day ? '全天' : `${localClockOf(row.start_at)}–${localClockOf(row.end_at)}`;
  const parts = [`**${date} ${clock}** · ${row.title || '（无标题）'}`];
  if (row.location) parts.push(row.location);
  if (row.event_type && row.event_type !== 'schedule') {
    parts.push({ meeting: '线上会议', leave: '请假', outside: '外出', trip: '出差' }[row.event_type] || row.event_type);
  }
  if (row.request_status === 'pending') parts.push('待审批');
  return `- ${parts.join(' · ')}`;
}

async function runQuery({ token, intent }) {
  const today = cnToday();
  const ymd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? String(s) : '');
  let from = ymd(intent.from);
  let to = ymd(intent.to);
  if (!from || !to) {
    const range = String(intent.range || '').toLowerCase();
    if (range === 'week') {
      const [y, m, d] = today.split('-').map(Number);
      const monday = new Date(Date.UTC(y, m - 1, d) - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) * 86400e3);
      from = monday.toISOString().slice(0, 10);
      to = new Date(monday.getTime() + 6 * 86400e3).toISOString().slice(0, 10);
    } else if (range === 'month') {
      from = `${today.slice(0, 7)}-01`;
      const [y, m] = today.split('-').map(Number);
      const nextFirst = m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`;
      to = new Date(Date.UTC(Number(nextFirst.slice(0, 4)), Number(nextFirst.slice(5, 7)) - 1, 1) - 86400e3)
        .toISOString().slice(0, 10);
    } else {
      /* 用户没给范围时不要只查今天——「日程表里怎么还有某条」这类问题，
         给一个近 7 天的窗口才有用，且回复里会标明区间，不会误导。 */
      from = today;
      to = addDays(today, 6);
    }
  }
  const qs = `from=${encodeURIComponent(from + 'T00:00:00' + CN_OFFSET)}&to=${encodeURIComponent(to + 'T23:59:59' + CN_OFFSET)}`;
  const data = await callApi(token, `/api/calendar/events?${qs}`);
  const rows = (Array.isArray(data.data) ? data.data : [])
    .slice()
    .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
  const label = from === to ? from : `${from} ~ ${to}`;
  if (!rows.length) {
    return { reply: `**${label}** 你名下没有日程。\n\n要新建的话直接说，比如「明天下午 3 点加一个投决材料评审，一小时」。`, wrote: false };
  }
  return {
    reply: `**${label}** 共 ${rows.length} 项：\n\n${rows.slice(0, 12).map(eventLine).join('\n')}${rows.length > 12 ? `\n\n另有 ${rows.length - 12} 项未展开。` : ''}`,
    wrote: false,
  };
}

const APPROVAL_TYPES = { leave: '请假', outside: '外出', trip: '出差' };

async function runCreate({ token, intent, text }) {
  const type = String(intent.event_type || 'schedule').toLowerCase();
  if (APPROVAL_TYPES[type]) {
    return {
      reply: `**${APPROVAL_TYPES[type]}不能直接写进日程。**\n\n在 OA 里它是一张审批单（` +
        (type === 'leave' ? '请假申请' : type === 'outside' ? '外出/居家申请' : '出差申请') +
        `），要先提交、再等审批通过后才会出现在日历上。如果你只是想把时间先占住，我可以按「日程」写一条并标注「待提交审批」，需要的话告诉我。`,
      wrote: false,
    };
  }

  const title = String(intent.title || '').trim().slice(0, 200);
  if (!title) return { reply: '这条日程我还差一个标题——叫什么？比如「投决材料评审」。', wrote: false };

  const date = String(intent.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { reply: '这条日程我还差具体哪一天——你可以说「明天」「12 月 10 日」或「下周四」。', wrote: false };
  }

  const allDay = Boolean(intent.all_day);
  const startClock = String(intent.start_time || '').trim();
  if (!allDay && !/^\d{1,2}:\d{2}$/.test(startClock)) {
    return { reply: `「${title}」定在 ${date}，几点开始？全天的话也可以直接说「全天」。`, wrote: false };
  }

  let startIso;
  let endIso;
  let allDayFlag = false;
  if (allDay) {
    allDayFlag = true;
    startIso = `${date}T00:00:00${CN_OFFSET}`;
    endIso = `${date}T23:59:59${CN_OFFSET}`;
  } else {
    const [h, mi] = startClock.split(':').map(Number);
    if (h > 23 || mi > 59) return { reply: `「${startClock}」不是有效时间，再说一次？`, wrote: false };
    startIso = `${date}T${pad2(h)}:${pad2(mi)}:00${CN_OFFSET}`;
    const endClock = String(intent.end_time || '').trim();
    if (/^\d{1,2}:\d{2}$/.test(endClock)) {
      const [eh, em] = endClock.split(':').map(Number);
      endIso = `${date}T${pad2(eh)}:${pad2(em)}:00${CN_OFFSET}`;
    } else {
      const minutes = Number(intent.duration_minutes);
      const span = Number.isFinite(minutes) && minutes >= 1 && minutes <= 1440 ? minutes : 60;
      endIso = new Date(new Date(startIso).getTime() + span * 60000).toISOString();
    }
    if (new Date(endIso) <= new Date(startIso)) {
      return { reply: `结束时间要晚于开始时间——「${hourLabel(startClock)}」开始的话，几点结束？`, wrote: false };
    }
  }

  if (type === 'meeting' && !String(intent.meeting_url || '').trim()) {
    return { reply: '线上会议需要一个会议链接（腾讯会议 / 飞书邀请链接）。把链接发我，或者我按普通日程写。', wrote: false };
  }

  /* 同一标题同一开始时间已经存在：当作重复提交，不重复写 */
  const dayFrom = `${date}T00:00:00${CN_OFFSET}`;
  const dayTo = `${date}T23:59:59${CN_OFFSET}`;
  const sameDay = (await callApi(token, `/api/calendar/events?from=${encodeURIComponent(dayFrom)}&to=${encodeURIComponent(dayTo)}`)).data || [];
  const dup = sameDay.find((e) => e.title === title && new Date(e.start_at).getTime() === new Date(startIso).getTime());
  if (dup) {
    return {
      reply: `这条已经有了，没有重复写：\n${eventLine(dup)}\n\n要改时间或改标题的话告诉我改成什么。`,
      wrote: false,
      duplicate: true,
    };
  }

  const conflicts = sameDay
    .filter((e) => e.source !== 'weekly_meeting')
    .filter((e) => new Date(e.start_at) < new Date(endIso) && new Date(e.end_at) > new Date(startIso));

  const created = (await callApi(token, '/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify({
      title,
      event_type: type,
      start_at: startIso,
      end_at: endIso,
      all_day: allDayFlag,
      location: String(intent.location || '').trim() || null,
      note: String(intent.note || '').trim() || null,
      reminder_minutes: 15,
      meeting_provider: type === 'meeting' ? (/meeting\.tencent\.com|voovmeeting/i.test(intent.meeting_url) ? 'tencent' : 'other') : null,
      meeting_url: type === 'meeting' ? String(intent.meeting_url || '').trim() : null,
    }),
  })).data;

  const head = `已加到你的日程：\n\n${eventLine(created)}`;
  const conflictText = conflicts.length
    ? `\n\n⚠️ 这个时段还压着 ${conflicts.length} 项：${conflicts.map((e) => `${localClockOf(e.start_at)}–${localClockOf(e.end_at)} ${e.title}`).join('；')}`
    : '\n\n这个时段没有冲突。';
  const caveat = '\n\n说明：这条只在你本人日历上，不占用会议室，也不会自动邀请参会人。';
  return { reply: head + conflictText + caveat, wrote: true, event: created, conflicts };
}

/* ------------------------------------------------------- 定位「要动哪一条」 */
function addDays(date, n) {
  const [y, m, d] = String(date).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400e3).toISOString().slice(0, 10);
}

const ymdOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');

/* 比标题时要抹掉空格和标点，否则「北京 鹏」和「北京鹏」对不上 */
function normText(v) {
  return String(v || '').replace(/[\s·・,，。.、_\-—()（）[\]【】"'"'']/g, '').toLowerCase();
}

function clockMinutes(hhmm) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/* 不带真实数据去猜「你说的是哪条」是不可接受的，所以定位这件事必须在服务端做：
   - 给了日期就查那天前后各 1 天；
   - 只给了标题就在未来 60 天里找，再回看 7 天（防止用户说的是已经过去的）。 */
function searchWindow(intent) {
  const exact = ymdOf(intent.target_date) || ymdOf(intent.date);
  if (exact) return { from: addDays(exact, -1), to: addDays(exact, 1), exact };
  const today = cnToday();
  return { from: addDays(today, -7), to: addDays(today, 60), exact: '' };
}

async function loadWindow(token, from, to) {
  const qs = `from=${encodeURIComponent(from + 'T00:00:00' + CN_OFFSET)}&to=${encodeURIComponent(to + 'T23:59:59' + CN_OFFSET)}`;
  const data = await callApi(token, `/api/calendar/events?${qs}`);
  return Array.isArray(data.data) ? data.data : [];
}

function scoreEvent(event, intent) {
  const wantTitle = normText(intent.target_title || intent.title);
  const title = normText(event.title);
  let score = 0;
  if (wantTitle) {
    if (title === wantTitle) score += 100;
    else if (title.includes(wantTitle) || wantTitle.includes(title)) score += 60;
    else if (wantTitle.length >= 2 && commonRunLength(title, wantTitle) >= 2) score += 25;
    else return -1;
  }
  const wantTime = clockMinutes(intent.target_time);
  if (wantTime !== null) {
    const diff = Math.abs(clockMinutes(localClockOf(event.start_at)) - wantTime);
    if (diff > 90) return -1;
    score += diff <= 5 ? 40 : diff <= 30 ? 25 : 10;
  }
  const wantDate = ymdOf(intent.target_date) || ymdOf(intent.date);
  if (wantDate) score += localDateOf(event.start_at) === wantDate ? 20 : 0;
  return score;
}

/* 两串之间最长公共子串长度，用来兜住「北京鹏」对「北京出差-鹏辉」这种模糊叫法 */
function commonRunLength(a, b) {
  let best = 0;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = i + best; j < a.length; j += 1) {
      if (b.includes(a.slice(i, j + 1))) best = Math.max(best, j - i + 1);
      else break;
    }
  }
  return best;
}

function dedupeById(rows) {
  const seen = new Set();
  return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

function candidateList(rows) {
  return rows.slice(0, 6).map((e, i) => `${i + 1}. ${eventLine(e).replace(/^- /, '')}（id \`${e.id}\`）`).join('\n');
}

/**
 * 找到唯一目标才动手；有歧义就摆出来让用户挑。
 * 返回 { hit } / { ambiguous } / { missing }
 */
async function resolveTarget({ token, intent }) {
  const win = searchWindow(intent);
  const rows = dedupeById(await loadWindow(token, win.from, win.to)).filter((e) => e.source !== 'weekly_meeting');
  const scored = rows
    .map((e) => ({ e, s: scoreEvent(e, intent) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || new Date(a.e.start_at) - new Date(b.e.start_at));
  if (!scored.length) return { missing: true, window: win, rows };
  const top = scored[0];
  const second = scored[1];
  /* 分差太小说明「你说的是哪条」站不住，必须问，不能赌 */
  if (second && top.s - second.s < 20) {
    return { ambiguous: true, rows: scored.slice(0, 6).map((x) => x.e) };
  }
  return { hit: top.e, score: top.s };
}

function describeTarget(event) {
  return eventLine(event).replace(/^- /, '');
}

async function runDelete({ token, intent }) {
  const target = await resolveTarget({ token, intent });

  if (target.missing) {
    const rows = target.rows || [];
    if (!rows.length) {
      return {
        reply: `我在 **${target.window.from} ~ ${target.window.to}** 没找到匹配的日程，所以什么都没删。\n\n如果你确定它在，把日期说得更具体一点（比如「12 月 10 日」），我再查。`,
        wrote: false,
      };
    }
    return {
      reply: `没匹配上。这个区间里你名下有 ${rows.length} 项，看看是不是其中之一：\n\n${candidateList(rows)}\n\n把标题或时间告诉我，我再删。`,
      wrote: false,
    };
  }

  if (target.ambiguous) {
    return {
      reply: `有 ${target.rows.length} 条都像你指的那条，我不猜——你说哪个编号：\n\n${candidateList(target.rows)}`,
      wrote: false,
    };
  }

  const event = target.hit;
  if (event.request_type || event.source === 'weekly_meeting') {
    return {
      reply: `这条不能从这里删：\n\n${describeTarget(event)}\n\n它是周会或审批单生成的日程，得去对应模块撤（审批单在「审批」里撤销，周会找 HR 改）。`,
      wrote: false,
    };
  }

  await callApi(token, `/api/calendar/events/${event.id}`, { method: 'DELETE' });
  /* 删完回读一次，确认真的没了——不复述、只报事实 */
  const win = searchWindow({ target_date: localDateOf(event.start_at) });
  const left = dedupeById(await loadWindow(token, win.from, win.to));
  const gone = !left.some((e) => e.id === event.id);
  return {
    reply: gone
      ? `已取消，回读确认已从日历删除：\n\n${describeTarget(event)}\n\n这条是你的一人日程，不影响其他人。刷新日历页即可看到变化。`
      : `删除请求发出去了，但回读还能看到这条，可能没生效：\n\n${describeTarget(event)}\n\n建议在日历页面手动删，或者告诉我再试一次。`,
    wrote: gone,
    deleted: gone,
    event,
  };
}

async function runUpdate({ token, intent }) {
  const target = await resolveTarget({ token, intent });
  if (target.missing) {
    const rows = target.rows || [];
    return {
      reply: rows.length
        ? `没匹配上要改的那条。这个区间里有 ${rows.length} 项：\n\n${candidateList(rows)}\n\n告诉我标题或时间。`
        : `我在 **${target.window.from} ~ ${target.window.to}** 没找到要改的日程，所以什么都没动。`,
      wrote: false,
    };
  }
  if (target.ambiguous) {
    return { reply: `有 ${target.rows.length} 条都像，你说改哪个编号：\n\n${candidateList(target.rows)}`, wrote: false };
  }
  const event = target.hit;
  if (event.request_type || event.source === 'weekly_meeting') {
    return { reply: `这条不能从这里改：\n\n${describeTarget(event)}\n\n周会和审批单生成的日程要去对应模块改。`, wrote: false };
  }

  const body = {};
  const newTitle = String(intent.new_title || '').trim();
  if (newTitle) body.title = newTitle.slice(0, 200);
  const newLocation = String(intent.new_location || '').trim();
  if (newLocation) body.location = newLocation;

  const baseDate = ymdOf(intent.new_date) || localDateOf(event.start_at);
  const newStart = String(intent.new_start_time || '').trim();
  const newEnd = String(intent.new_end_time || '').trim();
  const wantTimeChange = /^\d{1,2}:\d{2}$/.test(newStart) || /^\d{1,2}:\d{2}$/.test(newEnd) || ymdOf(intent.new_date);
  if (wantTimeChange) {
    const startClock = /^\d{1,2}:\d{2}$/.test(newStart) ? newStart : localClockOf(event.start_at);
    const [h, mi] = startClock.split(':').map(Number);
    const startIso = `${baseDate}T${pad2(h)}:${pad2(mi)}:00${CN_OFFSET}`;
    let endIso;
    if (/^\d{1,2}:\d{2}$/.test(newEnd)) {
      const [eh, em] = newEnd.split(':').map(Number);
      endIso = `${baseDate}T${pad2(eh)}:${pad2(em)}:00${CN_OFFSET}`;
    } else {
      /* 只挪开始时间时，保持原来的时长，否则结束时间留在原地会把日程拉长 */
      const spanMin = Number(intent.new_duration_minutes);
      const keep = Number.isFinite(spanMin) && spanMin >= 1 && spanMin <= 1440
        ? spanMin
        : Math.max(15, Math.round((new Date(event.end_at) - new Date(event.start_at)) / 60000));
      endIso = new Date(new Date(startIso).getTime() + keep * 60000).toISOString();
    }
    if (new Date(endIso) <= new Date(startIso)) {
      return { reply: '改完之后结束时间不晚于开始时间，我没动这条。请给我一个更晚的结束时间。', wrote: false };
    }
    body.start_at = startIso;
    body.end_at = endIso;
  }

  if (!Object.keys(body).length) {
    return { reply: `「${event.title}」要改成什么？告诉我新的时间、标题或地点。`, wrote: false };
  }

  const updated = (await callApi(token, `/api/calendar/events/${event.id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })).data;
  return {
    reply: `已改好，回读结果：\n\n改前：${describeTarget(event)}\n改后：${describeTarget(updated)}`,
    wrote: true,
    updated: true,
    event: updated,
  };
}

/**
 * 入口：命中就返回 { reply, handled:true }，没命中返回 null 让调用方走原来的对话。
 */
export async function tryCalendarTurn({ sql, user, text, model, apiKey, topicId = '', source = '', history = [] }) {
  if (!user || !user.id) return null;
  /* 上一轮工具层刚问过一句（缺时间 / 缺日期 / 改成什么），这一句就是它的补充答案——
     哪怕只有「全天」两个字，也必须接住，不能放给普通模型去编 .ics */
  const pending = takePending(user.id, topicId);
  if (!looksLikeCalendarRequest(text) && !pending) return null;
  /* 没有可用基模（例如该 Agent 绑了 Harness）时不做抽取，避免重复执行 */
  if (!model || !apiKey) {
    if (pending) rememberPending(user.id, topicId, pending.brief);  /* 没抽成，把 pending 还回去 */
    return null;
  }

  const writeMode = isWriteRequest(text) || Boolean(pending);
  let intent = null;
  try {
    intent = await extractIntent({ text, model, apiKey, writeMode, brief: pending ? pending.brief : '', page: source, history });
  } catch (error) {
    console.error('[assistant-calendar] 抽取失败', error && error.message);
    if (pending) rememberPending(user.id, topicId, pending.brief);
    return null;
  }
  if (!intent || intent.action === 'none') {
    if (pending) rememberPending(user.id, topicId, pending.brief);
    return null;
  }

  try {
    const result = await withUserToken(sql, user.id, async (token) => {
      let out;
      if (intent.action === 'query') out = await runQuery({ token, intent });
      else if (intent.action === 'delete') out = await runDelete({ token, intent });
      else if (intent.action === 'update') out = await runUpdate({ token, intent });
      else out = await runCreate({ token, intent, text });
      return { ...out, handled: true, action: intent.action };
    });

    /* 工具层在追问（缺字段 / 多条候选 / 改成什么）→ 记 pending，下一句并进来 */
    const asking = !result.wrote && intent.action !== 'query' && /[？?]/.test(String(result.reply || ''));
    if (asking) rememberPending(user.id, topicId, briefOfIntent(intent));
    else clearPending(user.id, topicId);
    return result;
  } catch (error) {
    clearPending(user.id, topicId);
    const status = error && error.status;
    const reason = status === 403 ? '当前账号没有日程权限。' : String((error && error.message) || error);
    return { handled: true, wrote: false, reply: `日程操作没有成功：${reason}\n\n这条没有被写入，你可以到日历页面手动建，或让我重试。` };
  }
}
