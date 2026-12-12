// 意图识别与字段抽取（雏形版：规则 + 台账匹配，不依赖外部模型即可演示）。
// 产出的只是“提案草稿”，最终由 form_schemas 校验、确认卡片给人看、执行器执行。
// 接入模型时：用 form-schema.js 的 extractionPrompt(schema) 生成提示词，模型输出同样走 parseIntent 之后的流程。

const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_UNITS = { 十: 10, 百: 100, 千: 1000 };

// 项目阶段（v107 起）：合同前 / 进行中 / 已完成 / 已终结；收款完全的项目由数据库自动转为已终结
export const STAGES = ['合同前', '进行中', '已完成', '已终结'];
// 口语别名 → 标准阶段
const STAGE_ALIASES = [
  [/已终结|终结|终止|关闭项目/, '已终结'],
  [/已完成|完成了|完工|结项|验收通过|交付完成/, '已完成'],
  [/进行中|开工|启动实施|开始实施|进场|实施/, '进行中'],
  [/合同前|售前|商机/, '合同前'],
];
export function normalizeStage(text) {
  for (const [re, st] of STAGE_ALIASES) if (re.test(String(text || ''))) return st;
  return null;
}

// 中文数字（不含“万”“亿”）→ 数值，如 “三十五” → 35
function cnSmall(s) {
  let total = 0;
  let num = 0;
  for (const ch of s) {
    if (ch in CN_DIGITS) num = CN_DIGITS[ch];
    else if (ch in CN_UNITS) { total += (num || 1) * CN_UNITS[ch]; num = 0; }
    else return NaN;
  }
  return total + num;
}

export function cnToNumber(s) {
  if (!s) return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split('万');
  if (parts.length > 2) return NaN;
  if (parts.length === 2) {
    const hi = parts[0] ? cnSmall(parts[0]) : 1;
    const lo = parts[1] ? cnSmall(parts[1]) : 0;
    return hi * 10000 + lo;
  }
  return cnSmall(s);
}

// 金额：30万 / 30.5万 / 300000元 / 三十万 / 1,200,000
export function extractAmount(text) {
  const t = text.replace(/[,，](?=\d{3})/g, '');
  let m = /(\d+(?:\.\d+)?)\s*(万|w|W)/.exec(t);
  if (m) return Math.round(Number(m[1]) * 10000 * 100) / 100;
  m = /(\d+(?:\.\d+)?)\s*元/.exec(t);
  if (m) return Number(m[1]);
  m = /([零〇一二两三四五六七八九十百千]+万[零〇一二两三四五六七八九十百千]*)/.exec(t);
  if (m) { const v = cnToNumber(m[1]); if (Number.isFinite(v)) return v; }
  m = /(?:金额|回款|到账|收款|打款|合同额|签了?)\D{0,4}(\d{4,}(?:\.\d+)?)/.exec(t);
  if (m) return Number(m[1]);
  return null;
}

function fmt(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function extractDate(text, now = new Date()) {
  let m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(text);
  if (m) return fmt(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  m = /(\d{1,2})月(\d{1,2})[日号]/.exec(text);
  if (m) return fmt(new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2])));
  const rel = { 今天: 0, 今日: 0, 昨天: -1, 昨日: -1, 前天: -2 };
  for (const [k, off] of Object.entries(rel)) {
    if (text.includes(k)) { const d = new Date(now); d.setDate(d.getDate() + off); return fmt(d); }
  }
  return null;
}

export function extractInstallment(text) {
  const m = /第\s*([0-9一二三四五六七八九十]+)\s*(?:笔|期|次)/.exec(text);
  if (!m) return null;
  const v = cnToNumber(m[1]);
  return Number.isFinite(v) ? v : null;
}

export function detectIntent(text) {
  if (/回款|到账|打款|收款|付款到了/.test(text)) return 'receipt.register';
  if (/签约|签了合同|签合同|合同签|合同登记|签了.*合同/.test(text)) return 'contract.register';
  if (new RegExp(`(进入|推进到|转入|转为|改为|到了|进到)\\s*(${STAGES.join('|')})`).test(text) || /阶段|进度\s*\d+\s*%|项目(已经?)?(完成|结项|终止|终结)|验收通过/.test(text)) return 'project.advance';
  return null;
}

// 在文本中找出现过的客户：按简称、全称匹配，取最长命中
async function matchCompany(sql, text) {
  const rows = await sql`SELECT id, full_name, short_name FROM companies
    WHERE position(full_name in ${text}) > 0 OR (short_name IS NOT NULL AND short_name <> '' AND position(short_name in ${text}) > 0)`;
  if (!rows.length) {
    const m = /([A-Za-z0-9一-龥]{1,12}?)客户/.exec(text);
    if (m) {
      const key = m[1].replace(/^(给|帮|把|和|跟)/, '');
      const fuzzy = await sql`SELECT id, full_name, short_name FROM companies
        WHERE full_name ILIKE ${'%' + key + '%'} OR short_name ILIKE ${'%' + key + '%'} LIMIT 5`;
      return fuzzy.length === 1 ? { match: fuzzy[0], candidates: fuzzy } : { match: null, candidates: fuzzy };
    }
    return { match: null, candidates: [] };
  }
  const score = (r) => Math.max(text.includes(r.full_name) ? r.full_name.length : 0, r.short_name && text.includes(r.short_name) ? r.short_name.length : 0);
  rows.sort((a, b) => score(b) - score(a));
  return { match: rows[0], candidates: rows };
}

async function matchProject(sql, text, companyId) {
  const rows = await sql`SELECT p.id, p.name, p.stage, p.company_id FROM projects p
    WHERE p.biz_line = 'dg' AND (position(p.name in ${text}) > 0 OR (${companyId}::uuid IS NOT NULL AND p.company_id = ${companyId}::uuid))
    ORDER BY length(p.name) DESC`;
  const named = rows.filter((r) => text.includes(r.name));
  if (named.length) return { match: named[0], candidates: rows };
  if (rows.length === 1) return { match: rows[0], candidates: rows };
  return { match: null, candidates: rows };
}

async function matchContract(sql, text, companyId) {
  const noHit = await sql`SELECT c.id, c.contract_no, c.title, c.amount, c.company_id FROM contracts c
    WHERE position(c.contract_no in ${text}) > 0 LIMIT 1`;
  if (noHit.length) return { match: noHit[0], candidates: noHit };
  if (!companyId) return { match: null, candidates: [] };
  const rows = await sql`SELECT c.id, c.contract_no, c.title, c.amount, c.company_id,
      c.amount - COALESCE((SELECT SUM(amount) FROM receipts r WHERE r.contract_id = c.id),0) AS unpaid
    FROM contracts c WHERE c.company_id = ${companyId} AND c.status <> '已作废'
    ORDER BY c.signed_date DESC NULLS LAST`;
  const open = rows.filter((r) => Number(r.unpaid) > 0);
  if (open.length === 1) return { match: open[0], candidates: rows };
  if (rows.length === 1) return { match: rows[0], candidates: rows };
  return { match: null, candidates: rows };
}

// 返回 { form_code, payload, display, candidates, missing }
export async function parseIntent(sql, text, { now = new Date() } = {}) {
  const t = String(text || '').trim();
  const form = detectIntent(t);
  if (!form) return { form_code: null, payload: {}, display: {}, candidates: {}, missing: [] };
  const company = await matchCompany(sql, t);
  const payload = {};
  const display = {};
  const candidates = {};

  if (form === 'receipt.register') {
    const c = await matchContract(sql, t, company.match?.id || null);
    if (c.match) { payload.contract_id = c.match.id; display.contract_id = `${c.match.contract_no} ${c.match.title}`; }
    candidates.contract_id = c.candidates.map((r) => ({ id: r.id, label: `${r.contract_no} ${r.title}` }));
    payload.amount = extractAmount(t);
    payload.received_date = extractDate(t, now);
    payload.installment = extractInstallment(t);
    if (company.match) payload.payer = company.match.full_name;
  } else if (form === 'contract.register') {
    if (company.match) { payload.company_id = company.match.id; display.company_id = company.match.full_name; }
    candidates.company_id = company.candidates.map((r) => ({ id: r.id, label: r.full_name }));
    const p = await matchProject(sql, t, company.match?.id || null);
    if (p.match) { payload.project_id = p.match.id; display.project_id = p.match.name; }
    payload.amount = extractAmount(t);
    payload.signed_date = extractDate(t, now);
    const no = /(?:合同编号|编号)[:：\s]*([A-Za-z0-9\-_]{3,40})/.exec(t) || /\b([A-Z]{2,}[-_]?\d{4,}[-_A-Z0-9]*)\b/.exec(t);
    if (no) payload.contract_no = no[1];
    const name = company.match ? (company.match.short_name || company.match.full_name) : '';
    payload.title = p.match ? `${p.match.name}合同` : (name ? `${name}数据治理服务合同` : null);
  } else if (form === 'project.advance') {
    const p = await matchProject(sql, t, company.match?.id || null);
    if (p.match) { payload.project_id = p.match.id; display.project_id = p.match.name; }
    candidates.project_id = p.candidates.map((r) => ({ id: r.id, label: r.name }));
    const tail = t.replace(/^.*?(进入|推进到|转入|转为|改为|到了|进到)/, '');
    const st = new RegExp(`(${STAGES.join('|')})`).exec(tail);
    payload.stage = st ? st[1] : normalizeStage(tail);
    const pg = /进度\s*(\d{1,3})\s*%/.exec(t);
    payload.progress = pg ? Number(pg[1]) : null;
    payload.note = t;
  }
  return { form_code: form, payload, display, candidates, company: company.match, missing: [] };
}
