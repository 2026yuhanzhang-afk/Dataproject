// 对话登记 · 问答式引导
// 流程：识别场景 → 从用户的话里抽取能确定的字段（规则 + 可选基模）→ 逐项追问缺的字段 → 生成预填表单 → 人审核后提交为提案。
// 只负责“收集字段”，最终仍由 form_schemas 校验、确认卡片给人看、白名单执行器写库。
import { extractAmount, extractDate, extractInstallment, cnToNumber, STAGES, normalizeStage } from './intent.js';
import { recordUsage } from '../ai-usage.js';
import { loadSchema, createProposal } from './proposals.js';
import { chatCompletion, modelApiKey } from '../llm.js';

const SKIP_RE = /^(跳过|略过|不知道|不清楚|没有|无|暂无|先不填|不填|以后再说|下一个|pass|skip)[。.!！]*$/i;
const RESTART_RE = /^(重新开始|重来|取消|算了|换一个)[。.!！]*$/;

export const SCENES = [
  { code: 'receipt.register', title: '回款登记', hint: '登记客户的一笔回款' },
  { code: 'project.register', title: '项目登记', hint: '新建项目，已签约的可一并登记合同' },
  { code: 'project.advance', title: '项目进度变更', hint: '变更项目阶段或交付进度' },
  { code: 'contract.register', title: '合同登记', hint: '给已有项目补登合同' },
];

// 每个场景的追问顺序；optional 的可以“跳过”，when 为出现条件
const STEPS = {
  'receipt.register': [
    { key: 'contract_id', ask: '这笔回款是哪份合同的？可以说客户名、项目名或合同编号。' },
    { key: 'amount', ask: '回款金额是多少？比如“30 万”。', money: true },
    { key: 'received_date', ask: '哪天到账的？比如“今天”“12月10日”。' },
    { key: 'installment', ask: '这是第几期回款？不确定可以说“跳过”。', optional: true },
  ],
  'project.register': [
    { key: 'name', ask: '项目名称是什么？' },
    { key: 'company_name', ask: '客户是哪家公司？' },
    { key: 'pm_name', ask: '项目负责人是谁？' },
    { key: 'stage', ask: '项目现在是“合同前”（还没签合同），还是“进行中”（已经签了合同）？' },
    { key: 'contract_no', ask: '合同编号是多少？', when: (p) => p.stage === '进行中' },
    { key: 'contract_amount', ask: '合同金额是多少？比如“80 万”。', money: true, when: (p) => p.stage === '进行中' },
    { key: 'signed_date', ask: '合同是哪天签订的？', when: (p) => p.stage === '进行中' },
    { key: 'planned_start', ask: '计划什么时候开始？也可以一次说起止时间，比如“1月5日到6月30日”。不确定可以说“跳过”。', optional: true },
    { key: 'planned_end', ask: '计划什么时候结束？', optional: true },
    { key: 'plan_man_days', ask: '计划投入多少人天？不确定可以说“跳过”。', optional: true },
  ],
  'project.advance': [
    { key: 'project_id', ask: '要变更哪个项目？说项目名称或客户名都可以。' },
    { key: 'stage', ask: '变更到哪个阶段？合同前 / 进行中 / 已完成 / 已终结。' },
    { key: 'progress', ask: '当前交付进度是百分之多少？不确定可以说“跳过”。', optional: true },
  ],
  'contract.register': [
    { key: 'company_id', ask: '客户是哪家公司？' },
    { key: 'project_id', ask: '这份合同对应哪个项目？如果是还没建的新项目，请说“新项目”；没有可以说“跳过”。', optional: true },
    { key: 'contract_no', ask: '合同编号是多少？' },
    { key: 'amount', ask: '合同金额是多少？比如“80 万”。', money: true },
    { key: 'signed_date', ask: '哪天签订的？' },
  ],
};

export function detectScene(text) {
  const t = String(text || '');
  const byTitle = SCENES.find((s) => t.includes(s.title));
  if (byTitle) return byTitle.code;
  if (/回款|到账|打款|收款|进账|付款到了|款到了|钱到了|(收到|收了|到了).{0,6}(款|钱)/.test(t)) return 'receipt.register';
  const newProject = /(新建|新增|创建|新开|立)\s*(一个|个)?\s*项目|新项目|立项|项目登记/.test(t)
    || (/签/.test(t) && /新客户|单子|新单|带队|牵头|进场|开工/.test(t));
  if (/合同|签约|签了/.test(t) && !newProject) return 'contract.register';
  if (newProject || /(添加|新加|登记|录入)\s*(一个|个)?\s*项目/.test(t)) return 'project.register';
  if (/进度|阶段|推进|进入|转入|转为|改为|验收|结项|完成|终止|终结|开工|启动|进场|变更/.test(t)) return 'project.advance';
  return null;
}

/* ---------------- 模糊匹配：按二字片段重合度给台账记录打分 ---------------- */
const FILLER_RE = /(这笔|那个|这个|一下|帮我|请|的|是|叫|项目名称|项目名|名称|合同编号|编号|客户|公司|回款|合同|项目|是哪个|哪个|了|呢|吧|啊|吗)/g;
function grams(s) {
  const t = String(s || '').toLowerCase().replace(/[\s，,。.、:：;；!！?？“”"'（）()【】\[\]-]/g, '');
  const g = new Set();
  for (let i = 0; i < t.length - 1; i += 1) g.add(t.slice(i, i + 2));
  if (t.length === 1) g.add(t);
  return g;
}
function score(query, target) {
  const q = grams(query);
  if (!q.size) return 0;
  const t = grams(target);
  let hit = 0;
  for (const x of q) if (t.has(x)) hit += 1;
  return hit / q.size;
}
// 错一两个字（如把“华东能源”打成“华东能原”）时按单字重合再兜一次，分数压低，只作候选
function charScore(query, target) {
  const q = [...new Set(String(query || '').replace(/[\s，,。.、:：;；!！?？]/g, ''))];
  if (q.length < 3) return 0;
  const t = String(target || '');
  const hit = q.filter((c) => t.includes(c)).length / q.length;
  return hit >= 0.75 ? 0.6 * hit : 0;
}
function rank(query, rows, textOf) {
  const q = String(query || '').replace(FILLER_RE, '').trim() || String(query || '');
  return rows.map((r) => {
    const label = textOf(r);
    const direct = label.includes(q) && q.length >= 2 ? 1 : 0;
    return { r, s: Math.max(direct, score(q, label), charScore(q, label)) };
  }).filter((x) => x.s >= 0.4).sort((a, b) => b.s - a.s);
}
function decide(ranked, labelOf) {
  if (!ranked.length) return { match: null, candidates: [] };
  const cands = ranked.slice(0, 6).map((x) => ({ id: x.r.id, label: labelOf(x.r) }));
  const [a, b] = ranked;
  if (a.s >= 0.8 && (!b || a.s - b.s >= 0.15)) return { match: { id: a.r.id, label: labelOf(a.r) }, candidates: cands };
  if (ranked.length === 1 && a.s >= 0.75) return { match: { id: a.r.id, label: labelOf(a.r) }, candidates: cands };
  return { match: null, candidates: cands };
}

async function findCompany(sql, q) {
  const rows = await sql`SELECT id, full_name, short_name FROM companies ORDER BY full_name LIMIT 2000`;
  return decide(rank(q, rows, (r) => `${r.full_name} ${r.short_name || ''}`), (r) => r.full_name);
}
async function findProject(sql, q) {
  const rows = await sql`SELECT p.id, p.name, p.stage, co.full_name AS company FROM projects p LEFT JOIN companies co ON co.id = p.company_id
    WHERE p.biz_line = 'dg' ORDER BY p.updated_at DESC NULLS LAST LIMIT 2000`;
  return decide(rank(q, rows, (r) => `${r.name} ${r.company || ''}`), (r) => `${r.name}（${r.stage || '—'}）`);
}
async function findContract(sql, q) {
  const rows = await sql`SELECT c.id, c.contract_no, c.title, co.full_name AS company, p.name AS project, b.receivable, b.pending
    FROM contracts c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN projects p ON p.id = c.project_id
    LEFT JOIN qy_contract_balance b ON b.contract_id = c.id
    WHERE c.status <> '已作废' ORDER BY c.signed_date DESC NULLS LAST LIMIT 3000`;
  const exact = rows.find((r) => String(q).includes(r.contract_no));
  const label = (r) => `${r.contract_no} ${r.project || r.title}`;
  if (exact) return { match: { id: exact.id, label: label(exact) }, candidates: [] };
  const ranked = rank(q, rows, (r) => `${r.contract_no} ${r.title} ${r.company || ''} ${r.project || ''}`);
  // 同分时未结清的合同排前面
  ranked.sort((a, b) => b.s - a.s || (Number(b.r.receivable || 0) + Number(b.r.pending || 0)) - (Number(a.r.receivable || 0) + Number(a.r.pending || 0)));
  return decide(ranked, label);
}

/* ---------------- 单个字段的回答解析 ---------------- */
function cleanText(text) {
  return String(text || '').trim()
    .replace(/^(项目名称|项目名|名称|客户|客户名称|负责人|项目负责人|合同编号|编号|区域|备注)?\s*(是|叫|为|：|:)\s*/, '')
    .replace(/^(就是|叫做|叫)\s*/, '')
    .replace(/[。.!！]+$/, '').trim();
}
function parseMoney(text, step) {
  const v = extractAmount(text);
  if (v != null) return v;
  const m = /^\s*(\d+(?:\.\d+)?)\s*$/.exec(String(text).replace(/[,，]/g, ''));
  if (m) {
    const n = Number(m[1]);
    // 只说了数字：金额类按“万”理解小于 1 万的数（“30” → 30 万），人天按原值
    return step?.money && n < 10000 ? n * 10000 : n;
  }
  const cn = /([零〇一二两三四五六七八九十百千万]+)/.exec(text);
  if (cn) { const n = cnToNumber(cn[1]); if (Number.isFinite(n)) return step?.money && n < 10000 ? n * 10000 : n; }
  return null;
}
function parseNumber(text) {
  const m = /(\d+(?:\.\d+)?)/.exec(String(text).replace(/[,，]/g, ''));
  if (m) return Number(m[1]);
  const cn = /([零〇一二两三四五六七八九十百千]+)/.exec(text);
  if (cn) { const n = cnToNumber(cn[1]); if (Number.isFinite(n)) return n; }
  return null;
}
// “明年1月开始做3个月”“下个月开始，做半年”“1月5日到6月30日”→ 计划起止
const MONTHS_CN = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12, 半: 0.5 };
function addMonths(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  const whole = Math.floor(n);
  d.setUTCMonth(d.getUTCMonth() + whole);
  if (n - whole) d.setUTCDate(d.getUTCDate() + 15);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
export function planFromText(text, now) {
  const t = String(text || '');
  const out = {};
  const range = /(\d{1,2}月\d{1,2}[日号]?|\d{4}-\d{1,2}-\d{1,2})\s*(?:到|至|~|—|－)\s*(\d{1,2}月\d{1,2}[日号]?|\d{4}-\d{1,2}-\d{1,2})/.exec(t);
  if (range) {
    const both = twoDates(`${range[1]}到${range[2]}`, now);
    if (both) { out.start = both[0]; out.end = both[1]; return out; }
  }
  const y = now.getFullYear();
  const wk = /(下周|下星期|下礼拜)\S{0,3}(开始|启动|进场|开工)/.exec(t);
  if (wk) {
    const d = new Date(now); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() + 7 - dow);
    out.start = d.toISOString().slice(0, 10);
  }
  const m = !out.start && /(明年|今年|下个?月)?\s*(?:(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号])?(?:初|份|中旬|底)?)?\s*(?:开始|启动|进场|开工|开做)/.exec(t);
  if (m && (m[1] || m[2]) && !out.start) {
    let year = y; let month; let dayN = Number(m[3] || 1);
    if (m[1] && m[1].startsWith('下')) { month = now.getMonth() + 2; if (month > 12) { month -= 12; year += 1; } }
    else { month = Number(m[2] || 1); if (m[1] === '明年') year = y + 1; }
    let start = `${year}-${String(month).padStart(2, '0')}-${String(dayN).padStart(2, '0')}`;
    if (!m[1]) start = rollForward(start, t, now);
    out.start = start;
  }
  const dur = /(?:做|干|周期|工期|为期|持续)\s*(\d+|[一两二三四五六七八九十]+|半)\s*(?:个)?\s*(月|年)/.exec(t) || /(\d+|[一两二三四五六七八九十]+|半)\s*个\s*月/.exec(t);
  if (out.start && dur) {
    let n = /^\d+$/.test(dur[1]) ? Number(dur[1]) : (MONTHS_CN[dur[1]] ?? cnToNumber(dur[1]));
    if (dur[2] === '年') n *= 12;
    if (Number.isFinite(n) && n > 0) out.end = addMonths(out.start, n);
  }
  return out;
}

// 计划日期没说年份且已经过去时，理解为明年（“1月5日开始”在 12 月说，指的是明年 1 月）
function rollForward(date, text, now) {
  if (/\d{4}\s*年|\d{4}-/.test(text) || /今年|去年|上个?月|昨天|前天/.test(text)) return date;
  const today = now.toISOString().slice(0, 10);
  return date < today ? `${Number(date.slice(0, 4)) + 1}${date.slice(4)}` : date;
}
function twoDates(text, now) {
  const parts = String(text).split(/到|至|~|－|—|-(?=\d{1,2}月)|，|,/).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const a = extractDate(parts[0], now);
    const b = extractDate(parts[1], now);
    if (a && b) {
      const ra = rollForward(a, parts[0], now);
      let rb = rollForward(b, parts[1], now);
      if (rb < ra) rb = `${Number(rb.slice(0, 4)) + 1}${rb.slice(4)}`;
      return [ra, rb];
    }
  }
  return null;
}

// 返回 { set: {key: value}, display: {key: label}, candidates: [...], error }
async function parseAnswer(sql, field, step, text, session, now) {
  const t = String(text || '').trim();
  const out = { set: {}, display: {}, candidates: [] };
  const type = String(field.type || 'text');
  if (type === 'ref:contract') {
    const r = await findContract(sql, t);
    if (r.match) { out.set[field.key] = r.match.id; out.display[field.key] = r.match.label; } else out.candidates = r.candidates;
    if (!r.match && !r.candidates.length) out.error = '没有找到对应的合同，可以换个说法，比如客户名或合同编号。';
    return out;
  }
  if (type === 'ref:project') {
    const r = await findProject(sql, t);
    if (r.match) { out.set[field.key] = r.match.id; out.display[field.key] = r.match.label; } else out.candidates = r.candidates;
    if (!r.match && !r.candidates.length) out.error = '没有找到这个项目，可以换个说法，比如项目里的关键词或客户名。';
    return out;
  }
  if (type === 'ref:company') {
    const r = await findCompany(sql, t);
    if (r.match) { out.set[field.key] = r.match.id; out.display[field.key] = r.match.label; } else out.candidates = r.candidates;
    if (!r.match && !r.candidates.length) out.error = '客户档案里没有找到这家公司，请先在「客户管理」里建档，或换个说法。';
    return out;
  }
  if (type === 'money') {
    const v = parseMoney(t, step);
    if (v == null) out.error = '没听清金额，可以说“30 万”或“300000 元”。'; else out.set[field.key] = v;
    return out;
  }
  if (type === 'integer') {
    const v = field.key === 'installment' ? (extractInstallment(t) ?? parseNumber(t)) : parseNumber(t);
    if (v == null) out.error = '请回答一个数字。'; else out.set[field.key] = Math.round(v);
    return out;
  }
  if (type === 'date') {
    if (field.key === 'planned_start') {
      const both = twoDates(t, now);
      if (both) { out.set.planned_start = both[0]; out.set.planned_end = both[1]; return out; }
    }
    let v = extractDate(t, now);
    if (v && /^planned_/.test(field.key)) v = rollForward(v, t, now);
    if (!v) out.error = '没听清日期，可以说“今天”“12月10日”或“2026-12-10”。'; else out.set[field.key] = v;
    return out;
  }
  if (type === 'enum') {
    let v = (field.options || []).find((o) => t.includes(o));
    if (!v && field.key === 'stage') {
      const st = normalizeStage(t) || (/签了|已签|签约/.test(t) ? '进行中' : /没签|未签|还没/.test(t) ? '合同前' : null);
      if (st && (field.options || STAGES).includes(st)) v = st;
    }
    if (!v) out.error = `请从这几个里选：${(field.options || []).join(' / ')}。`; else out.set[field.key] = v;
    return out;
  }
  const v = cleanText(t);
  if (!v) out.error = '请再说一下。';
  else if (field.pattern && !new RegExp(field.pattern).test(v)) out.error = `${field.label}格式不对，只能包含字母、数字、短横线或下划线。`;
  else {
    out.set[field.key] = v;
    if (field.key === 'company_name') {
      const r = await findCompany(sql, v);
      if (r.match) { out.set[field.key] = r.match.label; out.display[field.key] = r.match.label; }
    }
  }
  return out;
}

/* ---------------- 第一句话里的规则抽取 ---------------- */
async function ruleExtract(sql, code, text, now) {
  const t = String(text || '');
  const set = {};
  const display = {};
  const cands = {};
  const amount = extractAmount(t);
  const date = extractDate(t, now);
  if (code === 'receipt.register') {
    const bare = amount == null ? /(?:^|[^\d.年月日号-])(\d{4,}(?:\.\d+)?)(?![\d年月日号-])/.exec(t.replace(/[,，](?=\d{3})/g, '')) : null;
    if (amount != null) set.amount = amount;
    else if (bare) set.amount = Number(bare[1]);
    if (date) set.received_date = date;
    const inst = extractInstallment(t);
    if (inst != null) set.installment = inst;
    const q = t.replace(/\d+(?:\.\d+)?\s*(万元|万|元|块)?/g, ' ').replace(/(回款|到账|打款|收款|进账|收到|收了|今天|昨天|前天|第[一二三四五六七八九十\d]+期|月|日|号|帮我|登记|一笔|笔|款|钱|的|了)/g, ' ');
    const c = await findContract(sql, q);
    if (c.match) { set.contract_id = c.match.id; display.contract_id = c.match.label; } else cands.contract_id = c.candidates;
  } else if (code === 'contract.register') {
    if (amount != null) set.amount = amount;
    if (date) set.signed_date = date;
    const no = /(?:合同编号|编号)[:：\s]*([A-Za-z0-9\-_]{3,40})/.exec(t) || /\b([A-Z]{2,}[-_]?\d{4,}[-_A-Z0-9]*)\b/.exec(t);
    if (no) set.contract_no = no[1];
  } else if (code === 'project.advance') {
    const tail = t.replace(/^.*?(进入|推进到|转入|转为|改为|到了|进到|变更为|变成)/, '');
    const st = new RegExp(`(${STAGES.join('|')})`).exec(tail);
    const stage = st ? st[1] : normalizeStage(t);
    if (stage) set.stage = stage;
    const pg = /进度\s*(?:到|为|是)?\s*(\d{1,3})\s*%?/.exec(t) || /(\d{1,3})\s*%/.exec(t);
    if (pg) set.progress = Math.min(100, Number(pg[1]));
    const q = t.replace(new RegExp(`(帮我|把|将|进入|推进到|推进|转入|转为|改为|变更为|变更|变成|到了|阶段|进度|${STAGES.join('|')})`, 'g'), ' ').replace(/\d{1,3}\s*%/g, ' ');
    const pr = await findProject(sql, q);
    if (pr.match) { set.project_id = pr.match.id; display.project_id = pr.match.label; } else cands.project_id = pr.candidates;
  } else if (code === 'project.register') {
    const name = /(?:项目(?:名称|名)?(?:叫做?|是|为)|叫做?|名为|名称是)[：:\s]*[“"「]?([^，,。;；”"」]{2,60})/.exec(t);
    if (name) set.name = name[1].trim();
    const co = /(?<![新老大])客户(?:是|为|：|:)?\s*[“"「]?([^，,。;；”"」]{2,40})/.exec(t);
    if (co) {
      const r = await findCompany(sql, co[1]);
      set.company_name = r.match ? r.match.label : co[1].trim();
    }
    const pm = /负责人(?:是|为|：|:)?\s*([一-龥]{2,4}?)(?=[，,。;；\s]|$|负责|来|牵头)/.exec(t) || /负责人(?:是|为)?\s*([一-龥]{2,3})/.exec(t);
    const lead = !pm && /([一-龥]{2,3})\s*(?:带队|牵头|负责)/.exec(t);
    if (pm) set.pm_name = pm[1];
    else if (lead && !/^(我们|客户|公司|项目)$/.test(lead[1])) set.pm_name = lead[1];
    if (/还没签|没签|未签|尚未签|合同前/.test(t)) set.stage = '合同前';
    else if (/已签|签了|签约|签订|签下/.test(t)) set.stage = '进行中';
    const am = /金额\s*(?:是|为|：|:)?\s*([\d.,]+\s*(?:万元|万|元)?|[零一二两三四五六七八九十百千万]+\s*(?:万元|万|元)?)/.exec(t);
    const contractAmount = am ? extractAmount(am[1]) ?? parseMoney(am[1], { money: true }) : (/人天/.test(t) ? null : amount);
    const what = !set.name && /(?:做|搞|建设|实施)(?:一个|个)?\s*([^，,。;；]{2,30}?)(?:项目)?(?=[，,。;；]|$)/.exec(t);
    if (what && !/^(了|完|好)/.test(what[1])) set.name = what[1].trim();
    if (contractAmount != null && set.stage === '进行中') set.contract_amount = contractAmount;
    const md = /(\d+(?:\.\d+)?)\s*(?:个)?人天/.exec(t);
    if (md) set.plan_man_days = Number(md[1]);
    const plan = planFromText(t, now);
    if (plan.start) set.planned_start = plan.start;
    if (plan.end) set.planned_end = plan.end;
    if (set.stage === '进行中' && date && !/开始|启动|进场/.test(t)) set.signed_date = date;
  }
  return { set, display, cands };
}

/* ---------------- 可选：基模识别场景与抽取字段 ---------------- */
// 依次尝试可用基模；调用失败的（如密钥失效）10 分钟内跳过，避免每句话都白等
const badModels = new Map();
async function usableModels(sql) {
  try {
    const rows = await sql`SELECT * FROM ai_models WHERE status = 'active' ORDER BY sort, created_at`;
    return rows.filter((m) => {
      if ((badModels.get(m.id) || 0) > Date.now()) return false;
      try { return Boolean(modelApiKey(m)); } catch { return false; }
    });
  } catch { return []; }
}

// 从模型回复里取出 JSON 对象：兼容 ```json 代码块、前后带说明文字
export function parseJsonReply(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const starts = [];
  for (let i = 0; i < t.length; i += 1) if (t[i] === '{') starts.push(i);
  for (const st of starts) {
    for (let en = t.lastIndexOf('}'); en > st; en = t.lastIndexOf('}', en - 1)) {
      try { const v = JSON.parse(t.slice(st, en + 1)); if (v && typeof v === 'object') return v; } catch { /* 继续 */ }
    }
  }
  return null;
}

const LLM_KEYS = {
  'receipt.register': '{"contract_hint":"合同编号、客户名或项目名","amount":"金额（元，数字）","received_date":"YYYY-MM-DD","installment":"第几期（整数）","payer":"付款方"}',
  'project.register': '{"name":"项目名称","company_name":"客户名称","pm_name":"项目负责人","stage":"合同前 或 进行中","region":"区域","members":"项目成员","planned_start":"YYYY-MM-DD","planned_end":"YYYY-MM-DD","plan_man_days":"计划人天（数字）","contract_no":"合同编号","contract_amount":"合同金额（元，数字）","signed_date":"YYYY-MM-DD"}',
  'project.advance': '{"project_hint":"项目名称或客户名","stage":"合同前/进行中/已完成/已终结","progress":"进度百分比（整数）"}',
  'contract.register': '{"company_hint":"客户名称","project_hint":"项目名称","contract_no":"合同编号","amount":"合同金额（元，数字）","signed_date":"YYYY-MM-DD","title":"合同名称"}',
};

async function llmExtract(sql, text, code, now) {
  const models = (await usableModels(sql)).slice(0, 2);
  if (!models.length) return null;
  const today = now.toISOString().slice(0, 10);
  const sys = `你是数据治理公司的经营登记助手。今天是 ${today}。只输出一个 JSON 对象，不要输出其他文字。日期一律换算成 YYYY-MM-DD（“明年1月”指 ${now.getFullYear() + 1}-01-01；“做3个月”要算出结束日期）。`;
  const user = code
    ? `从下面这句话里抽取字段，按这个格式输出 ${LLM_KEYS[code]}。话里没有说到的字段不要输出，不要猜测。\n话：${text}`
    : `判断这句话想做哪类登记：receipt.register（回款登记）、project.register（新建项目）、project.advance（项目进度/阶段变更）、contract.register（给已有项目登记合同），都不是则为 none。输出 {"scene":"..."}。\n话：${text}`;
  for (const model of models) {
    const t0 = Date.now();
    try {
      const r = await chatCompletion({
        baseUrl: model.base_url, apiKey: modelApiKey(model), model: model.model_id,
        messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
        temperature: 0, maxTokens: 2000, timeoutMs: 25000,
      });
      await recordUsage(sql, { agent: '对话登记 · 字段抽取', engine: 'model', model: model.name || model.model_id, usage: r.usage, ms: Date.now() - t0, placeType: 'guide', placeKey: 'guide', placeLabel: '对话登记' });
      const data = parseJsonReply(r.content);
      if (process.env.QY_GUIDE_DEBUG) console.log(`[guide] ${model.name} ${Date.now() - t0}ms raw=${String(r.content || '').slice(0, 400)}`);
      if (data) return data;
    } catch (e) {
      await recordUsage(sql, { agent: '对话登记 · 字段抽取', engine: 'model', model: model.name || model.model_id, ms: Date.now() - t0, ok: false, placeType: 'guide', placeKey: 'guide', placeLabel: '对话登记' });
      if (process.env.QY_GUIDE_DEBUG) console.log(`[guide] ${model.name} 失败 ${Date.now() - t0}ms：${e.message}`);
      badModels.set(model.id, Date.now() + 10 * 60 * 1000);
    }
  }
  return null;
}

async function applyLlm(sql, code, data, fields, now) {
  const set = {};
  const display = {};
  if (!data) return { set, display };
  const fieldOf = (k) => fields.find((f) => f.key === k);
  const put = async (key, raw) => {
    const f = fieldOf(key);
    if (!f || raw == null || raw === '') return;
    const r = await parseAnswer(sql, f, (STEPS[code] || []).find((s) => s.key === key), String(raw), {}, now);
    if (!r.error) { Object.assign(set, r.set); Object.assign(display, r.display); }
  };
  for (const [k, v] of Object.entries(data)) {
    if (k === 'contract_hint') await put('contract_id', v);
    else if (k === 'project_hint') await put('project_id', v);
    else if (k === 'company_hint') await put('company_id', v);
    else if (/amount|plan_man_days/.test(k) && typeof v === 'number') { if (fieldOf(k)) set[k] = v; }
    else await put(k, v);
  }
  return { set, display };
}

// 只有一句话里带了实际内容（不只是“帮我新建一个项目”）才请基模抽取，避免每次多等几秒
function worthAsking(text) {
  return String(text).replace(/帮我|帮忙|麻烦|请|我要|我想|想要|需要|新建|新增|添加|新加|创建|登记|录入|一个|一份|一笔|个|项目|合同|回款|进度|阶段|变更|的|了|下|吧|[，,。.!！?？\s]/g, '').length >= 4;
}

/* ---------------- 会话 ---------------- */
function summary(schema, payload, display) {
  return schema.fields.filter((f) => payload[f.key] != null && payload[f.key] !== '')
    .map((f) => ({ key: f.key, label: f.label, value: display[f.key] || (f.type === 'money' && !/人天/.test(f.label) ? `${Number(payload[f.key]).toLocaleString('zh-CN')} 元` : String(payload[f.key])) }));
}

function nextStep(code, payload, skipped) {
  return (STEPS[code] || []).find((s) => (payload[s.key] == null || payload[s.key] === '')
    && !skipped.includes(s.key) && (!s.when || s.when(payload))) || null;
}

async function fillDefaults(sql, code, payload, display) {
  if (code === 'contract.register' && !payload.title) {
    if (payload.project_id) {
      const [p] = await sql`SELECT name FROM projects WHERE id = ${payload.project_id}`;
      if (p) payload.title = `${p.name}合同`;
    } else if (payload.company_id) {
      const [c] = await sql`SELECT COALESCE(NULLIF(short_name, ''), full_name) AS n FROM companies WHERE id = ${payload.company_id}`;
      if (c) payload.title = `${c.n}数据治理服务合同`;
    }
  }
  if (code === 'project.advance' && !payload.note) payload.note = '对话登记';
  if (code === 'receipt.register' && payload.contract_id && !payload.payer) {
    const [c] = await sql`SELECT co.full_name FROM contracts c LEFT JOIN companies co ON co.id = c.company_id WHERE c.id = ${payload.contract_id}`;
    if (c?.full_name) payload.payer = c.full_name;
  }
  return { payload, display };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function loadSession(sql, user, id) {
  if (!id || !UUID_RE.test(String(id))) return null;
  const [s] = await sql`SELECT * FROM qy_chat_sessions WHERE id = ${id} AND user_id = ${user.id}`;
  return s || null;
}

async function saveSession(sql, s) {
  const [row] = s.id
    ? await sql`UPDATE qy_chat_sessions SET form_code = ${s.form_code}, payload = ${sql.json(s.payload)}, display = ${sql.json(s.display)},
        skipped = ${sql.json(s.skipped)}, asking = ${s.asking}, status = ${s.status}, messages = ${sql.json(s.messages)}, updated_at = now()
        WHERE id = ${s.id} RETURNING *`
    : await sql`INSERT INTO qy_chat_sessions (user_id, form_code, payload, display, skipped, asking, status, messages)
        VALUES (${s.user_id}, ${s.form_code}, ${sql.json(s.payload)}, ${sql.json(s.display)}, ${sql.json(s.skipped)}, ${s.asking}, ${s.status}, ${sql.json(s.messages)})
        RETURNING *`;
  return row;
}

const sceneTitle = (code) => SCENES.find((s) => s.code === code)?.title || code;
const chooseChips = () => SCENES.map((s) => ({ label: s.title, scene: s.code }));

// 一轮对话。body: { session_id, text, pick: {key,id,label}, scene, action: 'restart'|'form' }
export async function guideTurn(sql, user, body = {}, { now = new Date(), useModel = true } = {}) {
  const text = String(body.text || '').trim();
  let s = await loadSession(sql, user, body.session_id);
  if (!s || s.status === 'submitted' || s.status === 'cancelled' || body.action === 'restart' || RESTART_RE.test(text)) {
    s = { id: null, user_id: user.id, form_code: null, payload: {}, display: {}, skipped: [], asking: null, status: 'open', messages: [] };
    if (body.action === 'restart' || RESTART_RE.test(text)) {
      const reply = '好的，重新开始。这次要登记什么？';
      s.messages.push({ role: 'assistant', text: reply });
      const row = await saveSession(sql, s);
      return { session_id: row.id, status: 'choose', reply, chips: chooseChips() };
    }
  }
  if (text) s.messages.push({ role: 'user', text });
  if (body.pick?.label) s.messages.push({ role: 'user', text: body.pick.label });

  let notes = [];
  let candidates = [];
  let firstCands = {};
  let error = '';

  // 1) 场景
  if (!s.form_code) {
    let code = body.scene && SCENES.some((x) => x.code === body.scene) ? body.scene : detectScene(text);
    if (!code && text && useModel) {
      const r = await llmExtract(sql, text, null, now);
      if (r && SCENES.some((x) => x.code === r.scene)) code = r.scene;
    }
    if (!code) {
      const reply = text ? '我还没听明白要登记什么。目前可以帮你做这几类登记，选一个吧：' : '你好！要登记什么？选一个，或者直接用一句话告诉我。';
      s.messages.push({ role: 'assistant', text: reply });
      const row = await saveSession(sql, s);
      return { session_id: row.id, status: 'choose', reply, chips: chooseChips() };
    }
    s.form_code = code;
    // 场景确定时，先把这句话里能确定的字段都抽出来
    const schema = await loadSchema(sql, code);
    if (text && !(body.scene && SCENES.some((x) => x.title === text))) {
      const rule = await ruleExtract(sql, code, text, now);
      Object.assign(s.payload, rule.set); Object.assign(s.display, rule.display);
      firstCands = rule.cands;
      if (useModel && worthAsking(text)) {
        const llm = await applyLlm(sql, code, await llmExtract(sql, text, code, now), schema.fields, now);
        for (const [k, v] of Object.entries(llm.set)) if (s.payload[k] == null || s.payload[k] === '') { s.payload[k] = v; if (llm.display[k]) s.display[k] = llm.display[k]; }
      }
    }
  } else if (body.action !== 'form') {
    // 2) 回答当前追问
    const schema = await loadSchema(sql, s.form_code);
    const step = (STEPS[s.form_code] || []).find((x) => x.key === s.asking);
    const field = schema.fields.find((f) => f.key === s.asking);
    if (body.pick && body.pick.key && schema.fields.some((f) => f.key === body.pick.key)) {
      s.payload[body.pick.key] = body.pick.id;
      s.display[body.pick.key] = body.pick.label;
    } else if (step && field && text) {
      if (SKIP_RE.test(text)) {
        if (step.optional) s.skipped.push(step.key);
        else error = `${field.label}是必填的，没法跳过。${step.ask}`;
      } else if (s.form_code === 'contract.register' && step.key === 'project_id' && /新项目|还没(建|有)项目|没有项目/.test(text)) {
        // 合同对应的是新项目：转到项目登记，已填的信息带过去
        const carry = { stage: '进行中' };
        if (s.payload.contract_no) carry.contract_no = s.payload.contract_no;
        if (s.payload.amount != null) carry.contract_amount = s.payload.amount;
        if (s.payload.signed_date) carry.signed_date = s.payload.signed_date;
        if (s.display.company_id) carry.company_name = s.display.company_id;
        s.form_code = 'project.register';
        s.payload = carry; s.display = {}; s.skipped = [];
        notes.push('好的，那我们先把这个新项目登记上，合同信息一起填。');
      } else {
        const r = await parseAnswer(sql, field, step, text, s, now);
        if (r.error) error = r.error;
        Object.assign(s.payload, r.set); Object.assign(s.display, r.display);
        candidates = r.candidates;
        if (!r.error && !Object.keys(r.set).length && candidates.length) error = '';
      }
    }
  }

  // 3) 下一问 / 生成表单
  const schema = await loadSchema(sql, s.form_code);
  const fieldOf = (k) => schema.fields.find((f) => f.key === k);
  const next = body.action === 'form' ? null : nextStep(s.form_code, s.payload, s.skipped);
  let reply;
  let chips = [];
  if (next) {
    s.asking = next.key;
    s.status = 'open';
    if (!candidates.length && firstCands[next.key]?.length) candidates = firstCands[next.key];
    const f = fieldOf(next.key);
    const got0 = summary(schema, s.payload, s.display);
    const intro = s.messages.filter((m) => m.role === 'assistant').length === 0 && got0.length
      ? `好的，${sceneTitle(s.form_code)}。我已经记下：${got0.map((g) => `${g.label} ${g.value}`).join('，')}。` : '';
    if (candidates.length && s.asking === next.key) {
      reply = `${intro}找到几个可能的${f.label}，是哪一个？也可以在右侧列表里点选，或者换个说法。`;
      chips = candidates.map((c) => ({ label: c.label, pick: { key: next.key, id: c.id, label: c.label } }));
    } else if (error) {
      reply = error;
    } else {
      const got = summary(schema, s.payload, s.display);
      const first = s.messages.filter((m) => m.role === 'assistant').length === 0;
      let prefix = '';
      if (notes.length) prefix = notes.join(' ') + ' ';
      else if (first && got.length) prefix = `好的，${sceneTitle(s.form_code)}。我已经记下：${got.map((g) => `${g.label} ${g.value}`).join('，')}。`;
      else if (first) prefix = `好的，我们来做${sceneTitle(s.form_code)}。`;
      reply = prefix + next.ask;
    }
    if (!chips.length) {
      if (f?.type === 'enum') chips = f.options.map((o) => ({ label: o }));
      if (next.key === 'received_date' || next.key === 'signed_date') chips = [{ label: '今天' }, { label: '昨天' }];
      const saidNew = s.messages.some((m) => m.role === 'user' && /新客户/.test(m.text));
      if (next.key === 'company_name' && saidNew) {
        reply += ' 新客户请说公司全称，提交后会自动建客户档案。';
      } else if (next.key === 'company_name' || next.key === 'company_id') {
        const recent = await sql`SELECT co.id, co.full_name FROM companies co JOIN projects p ON p.company_id = co.id
          WHERE p.biz_line = 'dg' AND co.full_name NOT LIKE '（%' GROUP BY co.id, co.full_name ORDER BY max(p.updated_at) DESC NULLS LAST LIMIT 5`;
        chips = recent.map((c) => (next.key === 'company_id' ? { label: c.full_name, pick: { key: 'company_id', id: c.id, label: c.full_name } } : { label: c.full_name }));
      }
      if (s.form_code === 'contract.register' && next.key === 'project_id') chips.push({ label: '新项目' });
      if (next.optional) chips.push({ label: '跳过' });
    }
    s.messages.push({ role: 'assistant', text: reply });
    const row = await saveSession(sql, s);
    return {
      session_id: row.id, status: 'asking', scene: { code: s.form_code, title: sceneTitle(s.form_code) },
      reply, ask: next.key, chips, filled: summary(schema, s.payload, s.display),
    };
  }

  await fillDefaults(sql, s.form_code, s.payload, s.display);
  s.asking = null;
  s.status = 'ready';
  reply = (notes.length ? notes.join(' ') + ' ' : '') + '信息齐了。我把内容填进了下面的表单，请核对，有不对的直接改，确认无误后点“提交审核”。';
  s.messages.push({ role: 'assistant', text: reply });
  const row = await saveSession(sql, s);
  return {
    session_id: row.id, status: 'ready', scene: { code: s.form_code, title: sceneTitle(s.form_code) },
    reply, form: schema, payload: s.payload, display: s.display, filled: summary(schema, s.payload, s.display),
  };
}

export async function guideSubmit(sql, user, id, payload) {
  const s = await loadSession(sql, user, id);
  if (!s) throw Object.assign(new Error('会话不存在或已过期，请重新开始'), { status: 404 });
  if (s.status === 'submitted') throw Object.assign(new Error('这次登记已经提交过了'), { status: 409 });
  if (!s.form_code) throw Object.assign(new Error('还没有确定登记类型'), { status: 400 });
  const sourceText = s.messages.filter((m) => m.role === 'user').map((m) => m.text).join(' / ').slice(0, 2000);
  const p = await createProposal(sql, {
    formCode: s.form_code, payload: payload || s.payload, user, agent: '经营助理', sourceText, sourceKind: 'chat', sourceRef: s.id,
  });
  await sql`UPDATE qy_chat_sessions SET status = 'submitted', proposal_id = ${p.id}, payload = ${sql.json(payload || s.payload)}, updated_at = now() WHERE id = ${s.id}`;
  return p;
}

/* ---------------- 历史会话 ---------------- */
export async function listSessions(sql, user, limit = 50) {
  const rows = await sql`SELECT id, form_code, status, messages, proposal_id, created_at, updated_at
    FROM qy_chat_sessions WHERE user_id = ${user.id} AND status <> 'cancelled' AND jsonb_array_length(messages) > 1
    ORDER BY updated_at DESC LIMIT ${Math.min(Number(limit) || 50, 200)}`;
  return rows.map((r) => {
    const firstUser = (r.messages || []).find((m) => m.role === 'user');
    return {
      id: r.id, scene: r.form_code ? sceneTitle(r.form_code) : '', status: r.status,
      title: (firstUser?.text || '新对话').slice(0, 40), count: (r.messages || []).length,
      proposal_id: r.proposal_id, updated_at: r.updated_at,
    };
  });
}

export async function getSession(sql, user, id) {
  const s = await loadSession(sql, user, id);
  if (!s) throw Object.assign(new Error('会话不存在'), { status: 404 });
  const out = {
    session_id: s.id, status: s.status, messages: s.messages || [], proposal_id: s.proposal_id,
    scene: s.form_code ? { code: s.form_code, title: sceneTitle(s.form_code) } : null,
  };
  if (s.form_code) {
    const schema = await loadSchema(sql, s.form_code);
    out.filled = summary(schema, s.payload || {}, s.display || {});
    if (s.status === 'ready') Object.assign(out, { form: schema, payload: s.payload, display: s.display });
  }
  return out;
}

export async function deleteSession(sql, user, id) {
  await sql`UPDATE qy_chat_sessions SET status = 'cancelled', updated_at = now() WHERE id = ${id} AND user_id = ${user.id} AND status <> 'submitted'`;
  await sql`DELETE FROM qy_chat_sessions WHERE id = ${id} AND user_id = ${user.id} AND status = 'submitted'`;
}

/* ---------------- 右侧查询栏：项目 / 回款 / 人员 ---------------- */
const SIDE_FIN = ['finance', 'management', 'super_admin'];
export async function sidePanel(sql, user, kind, q = '') {
  const like = `%${String(q || '').trim()}%`;
  const fin = SIDE_FIN.includes(user?.role);
  if (kind === 'projects') {
    const rows = await sql`SELECT p.id, p.name, p.stage, p.pm_name, co.full_name AS company
      FROM projects p LEFT JOIN companies co ON co.id = p.company_id
      WHERE p.biz_line = 'dg' AND (p.name ILIKE ${like} OR co.full_name ILIKE ${like} OR COALESCE(p.pm_name, '') ILIKE ${like})
      ORDER BY CASE p.stage WHEN '进行中' THEN 0 WHEN '合同前' THEN 1 WHEN '已完成' THEN 2 ELSE 3 END, p.updated_at DESC NULLS LAST LIMIT 60`;
    return rows.map((r) => ({ id: r.id, title: r.name, sub: [r.company, r.pm_name].filter(Boolean).join(' · '), tag: r.stage, copy: r.name }));
  }
  if (kind === 'receipts') {
    const rows = await sql`SELECT c.id, c.contract_no, c.title, co.full_name AS company, p.name AS project,
        b.amount, b.paid, b.receivable, b.pending,
        (SELECT max(received_date) FROM receipts r WHERE r.contract_id = c.id) AS last_received
      FROM contracts c JOIN qy_contract_balance b ON b.contract_id = c.id
      LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN projects p ON p.id = c.project_id
      WHERE (c.contract_no ILIKE ${like} OR c.title ILIKE ${like} OR co.full_name ILIKE ${like} OR COALESCE(p.name, '') ILIKE ${like})
      ORDER BY (b.receivable + b.pending) DESC, c.signed_date DESC NULLS LAST LIMIT 60`;
    return rows.map((r) => ({
      id: r.id, title: r.project || r.title, sub: `${r.contract_no}${r.company ? ` · ${r.company}` : ''}`,
      tag: Number(r.receivable) + Number(r.pending) > 0 ? '未结清' : '已结清',
      amounts: fin ? { amount: Number(r.amount), paid: Number(r.paid), receivable: Number(r.receivable), pending: Number(r.pending) } : null,
      last_received: r.last_received, copy: r.contract_no,
    }));
  }
  if (kind === 'people') {
    const rows = await sql`SELECT name, max(role) AS role, sum(n)::int AS n FROM (
        SELECT full_name AS name, role, 0 AS n FROM oa_users WHERE status = 'active' AND full_name ILIKE ${like}
        UNION ALL
        SELECT pm_name AS name, '' AS role, 1 AS n FROM projects WHERE biz_line = 'dg' AND COALESCE(pm_name, '') <> '' AND pm_name ILIKE ${like}
      ) x WHERE name NOT IN ('超级管理员') GROUP BY name ORDER BY sum(n) DESC, name LIMIT 60`;
    return rows.map((r) => ({ id: r.name, title: r.name, sub: r.n ? `负责 ${r.n} 个项目` : '', tag: '', copy: r.name }));
  }
  throw Object.assign(new Error('未知查询类型'), { status: 400 });
}
