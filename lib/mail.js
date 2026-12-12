import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { simpleParser } from 'mailparser';

/* ------------------------------------------------------------------ 加密 */
function keyOf(dataDir) {
  const f = path.join(dataDir, 'mail.key');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
}
function encSecret(dataDir, text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(dataDir), iv);
  const buf = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), buf.toString('base64')].join('.');
}
function decSecret(dataDir, blob) {
  if (!blob) return '';
  try {
    const [iv, tag, data] = String(blob).split('.');
    const d = crypto.createDecipheriv('aes-256-gcm', keyOf(dataDir), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch { return ''; }
}

/* ------------------------------------------------------------------ 常量与工具 */
const CITIES = ['上海', '北京', '深圳', '广州', '杭州', '南京', '苏州', '成都', '重庆', '武汉', '西安', '合肥', '天津', '青岛', '宁波', '厦门', '长沙', '郑州', '济南', '无锡', '常州', '东莞', '珠海', '香港', '新加坡'];
const CAT_RULES = [
  ['住宿', /(住宿|酒店|宾馆|hotel|携程.*酒店|房费)/i],
  ['餐饮', /(餐饮|餐费|美食|饭店|餐厅|外卖|咖啡|美团|饿了么)/i],
  ['机票', /(机票|航空|航班|登机|行程单|民航|机场)/i],
  ['高铁', /(高铁|火车|动车|12306|铁路|车票)/i],
  ['打车', /(打车|出租车|滴滴|网约车|高德打车|曹操出行|T3)/i],
  ['交通', /(交通|过路费|停车|加油|etc)/i],
];
const INVOICE_HINT = /(发票|报销|行程单|电子票据|收据|开票|invoice|receipt|税号)/i;
const BP_HINT = /(\bBP\b|商业计划书|business\s*plan|teaser|资料包|尽调资料|data\s*pack|datapack|融资材料)/i;

const dirOf = (ctx) => {
  const d = path.join(ctx.dataDir, 'mail-attach');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const stripHtml = (h = '') => String(h).replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const has = (txt, re) => re.test(txt || '');
const pickCity = (txt) => CITIES.find((c) => String(txt || '').includes(c)) || '';
const amountOf = (txt) => {
  const t = String(txt || '');
  const m = t.match(/(?:价税合计|合计金额|金额|总额|小写|应付|实付|票价|票价总额|支付金额)[^0-9]{0,8}[¥￥]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/) || t.match(/[¥￥]\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1000000 ? n : null;
};
const dateOf = (txt, fallback) => {
  const m = String(txt || '').match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  return fallback ? new Date(fallback).toISOString().slice(0, 10) : null;
};
const invoiceNoOf = (txt) => {
  const m = String(txt || '').match(/(?:发票号码|发票号|票据号码)[：:\s]*([0-9A-Za-z]{8,24})/);
  return m ? m[1] : null;
};
const catOf = (txt) => {
  for (const [name, re] of CAT_RULES) if (re.test(txt || '')) return name;
  return '其他';
};
const isInvoiceFile = (name = '') => /(发票|行程单|机票|酒店|住宿|餐饮|出租|滴滴|高铁|火车|车票|收据|invoice|receipt|itinerary|eticket)/i.test(name);
const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

function presetFor(email = '') {
  const domain = String(email).split('@')[1] || '';
  const map = {
    'qq.com': { in_host: 'imap.qq.com', in_port: 993, out_host: 'smtp.qq.com', out_port: 465 },
    'foxmail.com': { in_host: 'imap.qq.com', in_port: 993, out_host: 'smtp.qq.com', out_port: 465 },
    '163.com': { in_host: 'imap.163.com', in_port: 993, out_host: 'smtp.163.com', out_port: 465 },
    '126.com': { in_host: 'imap.126.com', in_port: 993, out_host: 'smtp.126.com', out_port: 465 },
    'aliyun.com': { in_host: 'imap.aliyun.com', in_port: 993, out_host: 'smtp.aliyun.com', out_port: 465 },
    'outlook.com': { in_host: 'outlook.office365.com', in_port: 993, out_host: 'smtp.office365.com', out_port: 587, out_ssl: false, starttls: true },
    'hotmail.com': { in_host: 'outlook.office365.com', in_port: 993, out_host: 'smtp.office365.com', out_port: 587, out_ssl: false, starttls: true },
    'gmail.com': { in_host: 'imap.gmail.com', in_port: 993, out_host: 'smtp.gmail.com', out_port: 465 },
    'sina.com': { in_host: 'imap.sina.com', in_port: 993, out_host: 'smtp.sina.com', out_port: 465 },
    '139.com': { in_host: 'imap.139.com', in_port: 993, out_host: 'smtp.139.com', out_port: 465 },
  };
  return map[domain] || {};
}

/* ------------------------------------------------------------------ POP3 客户端 */
class Pop3 {
  constructor(sock) { this.sock = sock; this.buf = ''; this.waiters = []; this.sock.on('data', (d) => { this.buf += d.toString('binary'); this.flush(); }); this.sock.on('error', (e) => this.fail(e)); }
  static connect({ host, port, secure, timeout = 20000 }) {
    return new Promise((resolve, reject) => {
      const sock = secure ? tls.connect({ host, port, servername: host, rejectUnauthorized: false }) : net.connect({ host, port });
      const done = () => { sock.removeListener('error', onErr); const p = new Pop3(sock); p.read().then((g) => (g.startsWith('+OK') ? resolve(p) : reject(new Error(g.trim())))).catch(reject); };
      const onErr = (e) => reject(e);
      sock.setTimeout(timeout, () => { sock.destroy(); reject(new Error('连接超时')); });
      sock.once(secure ? 'secureConnect' : 'connect', done);
      sock.once('error', onErr);
    });
  }
  flush() {
    if (!this.waiters.length) return;
    const w = this.waiters[0];
    if (w.multi) {
      if (this.buf.includes('\r\n.\r\n')) { const idx = this.buf.indexOf('\r\n.\r\n') + 5; const data = this.buf.slice(0, idx - 3); this.buf = this.buf.slice(idx); this.waiters.shift(); w.resolve(data); this.flush(); }
      return;
    }
    const i = this.buf.indexOf('\r\n');
    if (i < 0) return;
    const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2);
    this.waiters.shift(); w.resolve(line); this.flush();
  }
  read(multi = false) { return new Promise((resolve, reject) => { this.waiters.push({ resolve, reject, multi }); this.flush(); }); }
  async cmd(line, multi = false) {
    this.sock.write(line + '\r\n');
    const res = await this.read(multi);
    if (!multi && !String(res).startsWith('+OK')) throw new Error(`POP3 ${line.split(' ')[0]} 失败：${String(res).slice(5)}`);
    if (multi) return String(res).replace(/^\.\./gm, '.').replace(/\r\n$/, '');
    return res;
  }
  fail(e) { this.waiters.forEach((w) => w.reject(e)); this.waiters = []; }
  quit() { try { this.sock.write('QUIT\r\n'); this.sock.end(); } catch {} }
}

async function pop3Sync(acc, limit) {
  const c = await Pop3.connect({ host: acc.in_host, port: acc.in_port || 995, secure: acc.in_ssl !== false });
  try {
    await c.cmd(`USER ${acc.in_user || acc.email}`);
    await c.cmd(`PASS ${acc.in_pass}`);
    const stat = await c.cmd('STAT');
    const total = Number(String(stat).split(' ')[1] || 0);
    const from = Math.max(1, total - limit + 1);
    const out = [];
    for (let i = from; i <= total; i++) {
      const raw = await c.cmd(`RETR ${i}`, true);
      out.push({ uid: 'pop' + i, raw });
    }
    return out;
  } finally { c.quit(); }
}

/* IMAP 目录名归一：QQ 邮箱的「已发送」叫 Sent Messages、163 叫已发送，
   前端只认 INBOX / SENT，不归一会导致整箱邮件在界面上不可见 */
const FOLDER_BY_SPECIAL = { '\\Sent': 'SENT', '\\Drafts': 'DRAFTS', '\\Trash': 'TRASH', '\\Junk': 'JUNK' };
function canonFolder(pathOrName, specialUse) {
  if (specialUse && FOLDER_BY_SPECIAL[specialUse]) return FOLDER_BY_SPECIAL[specialUse];
  const p = String(pathOrName || '').trim();
  if (/^inbox$/i.test(p)) return 'INBOX';
  if (/^(sent|sent messages|sent items|已发送|已发送邮件)$/i.test(p)) return 'SENT';
  if (/^(drafts?|草稿箱|草稿)$/i.test(p)) return 'DRAFTS';
  if (/^(trash|deleted messages|deleted items|已删除|已删除邮件|废纸篓)$/i.test(p)) return 'TRASH';
  if (/^(junk|junk e-mail|spam|垃圾邮件)$/i.test(p)) return 'JUNK';
  return p;                                  /* 自定义文件夹保留原名 */
}

/* ------------------------------------------------------------------ IMAP 同步 */
async function imapSync(acc, limit) {
  const client = new ImapFlow({
    host: acc.in_host, port: acc.in_port || 993, secure: acc.in_ssl !== false,
    auth: { user: acc.in_user || acc.email, pass: acc.in_pass },
    logger: false, tls: { rejectUnauthorized: false },
  });
  const out = [];
  await client.connect();
  try {
    const boxes = [{ path: 'INBOX', direction: 'in', folder: 'INBOX' }];
    for (const box of await client.list()) {
      if (box.specialUse === '\\Sent') boxes.push({ path: box.path, direction: 'out', folder: 'SENT' });
    }
    for (const box of boxes) {
      const lock = await client.getMailboxLock(box.path);
      try {
        const exists = client.mailbox.exists;
        const start = Math.max(1, exists - limit + 1);
        for (let seq = start; seq <= exists; seq++) {
          const msg = await client.fetchOne(`${seq}`, { envelope: true, source: true, flags: true, uid: true });
          if (!msg || !msg.source) continue;
          out.push({
            uid: `${box.folder}:${msg.uid}`, raw: msg.source.toString('utf8'),
            seen: msg.flags && msg.flags.has('\\Seen'), direction: box.direction, folder: box.folder,
          });
        }
      } finally { lock.release(); }
    }
  } finally { await client.logout().catch(() => {}); }
  return out;
}

/* ------------------------------------------------------------------ 落库 */
async function saveParsed(ctx, acc, parsed, meta = {}) {
  const { sql } = ctx;
  const subject = parsed.subject || '(无主题)';
  const fromAddr = parsed.from && parsed.from.value && parsed.from.value[0] ? parsed.from.value[0].address : '';
  const fromName = parsed.from && parsed.from.value && parsed.from.value[0] ? parsed.from.value[0].name : '';
  const to = parsed.to ? (Array.isArray(parsed.to) ? parsed.to : [parsed.to]).map((t) => t.text).join(', ') : '';
  const cc = parsed.cc ? (Array.isArray(parsed.cc) ? parsed.cc : [parsed.cc]).map((t) => t.text).join(', ') : '';
  const sentAt = parsed.date || new Date();
  const text = (parsed.text || stripHtml(parsed.html || '')).slice(0, 120000);
  const snippet = (parsed.text || stripHtml(parsed.html || '')).replace(/\s+/g, ' ').slice(0, 140);
  const atts = (parsed.attachments || []).filter((a) => a && a.filename);
  const uid = String(meta.uid || parsed.messageId || crypto.createHash('md5').update(subject + sentAt).digest('hex'));
  const direction = meta.direction || 'in';
  const folder = canonFolder(meta.folder || (direction === 'out' ? 'SENT' : 'INBOX'));
  /* 自己在本系统发出的信，IMAP 回读时会再来一次。两级去重：
     ① 同 Message-ID；② 同主题且发送时间相差 3 分钟内（QQ 等会把 Message-ID 换成自己的） */
  if (direction === 'out') {
    if (parsed.messageId) {
      const dup = await sql`SELECT id FROM mail_messages
        WHERE account_id = ${acc.id} AND message_id = ${parsed.messageId} LIMIT 1`;
      if (dup.length) return null;
    }
    const near = await sql`SELECT id FROM mail_messages
      WHERE account_id = ${acc.id} AND folder = 'SENT' AND subject = ${subject}
        AND abs(extract(epoch FROM (sent_at - ${sentAt}::timestamptz))) < 180 LIMIT 1`;
    if (near.length) return null;
  }
  const rows = await sql`INSERT INTO mail_messages
    (account_id, user_id, folder, ext_uid, message_id, thread_key, direction, subject, from_name, from_addr, to_addrs, cc_addrs, sent_at, snippet, body_text, body_html, has_attach, unread)
    VALUES (${acc.id}, ${acc.user_id}, ${folder}, ${uid}, ${parsed.messageId || null}, ${(parsed.messageId || subject).slice(0, 120)},
      ${direction}, ${subject}, ${fromName || null}, ${fromAddr || null}, ${to || null}, ${cc || null}, ${sentAt},
      ${snippet}, ${text}, ${(parsed.html || '').slice(0, 240000) || null}, ${atts.length > 0}, ${direction === 'in' && !meta.seen})
    ON CONFLICT (account_id, folder, ext_uid) DO NOTHING RETURNING *`;
  const msg = rows[0];
  if (!msg) return null;
  const base = path.join(dirOf(ctx), acc.id);
  fs.mkdirSync(base, { recursive: true });
  for (const a of atts) {
    const safe = String(a.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const rel = path.join(acc.id, `${msg.id.slice(0, 8)}-${safe}`);
    const abs = path.join(dirOf(ctx), rel);
    try { fs.writeFileSync(abs, a.content); } catch { continue; }
    await sql`INSERT INTO mail_attachments (message_id, account_id, filename, mime, size, path, kind)
      VALUES (${msg.id}, ${acc.id}, ${safe}, ${a.contentType || null}, ${a.size || null}, ${rel}, ${isInvoiceFile(safe) ? 'invoice' : 'other'})`;
  }
  return msg;
}

/* ------------------------------------------------------------------ 分析：发票 / 差旅 / BP */
async function analyzeMessage(ctx, msg) {
  const { sql } = ctx;
  if (msg.direction !== 'in') return;
  const atts = await sql`SELECT * FROM mail_attachments WHERE message_id = ${msg.id}`;
  const blob = `${msg.subject || ''}\n${msg.body_text || ''}`;
  const labels = new Set();
  if (msg.project_id) labels.add('已归档');

  if (has(blob, INVOICE_HINT) || atts.some((a) => a.kind === 'invoice')) {
    labels.add('发票');
    for (const a of atts.filter((x) => x.kind === 'invoice')) {
      const exist = await sql`SELECT * FROM mail_invoices WHERE attachment_id = ${a.id} LIMIT 1`;
      const cat = catOf(`${a.filename} ${msg.subject} ${msg.body_text || ''}`);
      const amount = amountOf(blob);
      const city = pickCity(`${msg.subject} ${msg.body_text || ''}`);
      const dt = dateOf(`${msg.subject} ${msg.body_text || ''}`, msg.sent_at);
      if (exist.length) {
        await sql`UPDATE mail_invoices SET amount = coalesce(amount, ${amount}), city = coalesce(city, ${city || null}),
          invoice_date = coalesce(invoice_date, ${dt}), category = ${cat} WHERE id = ${exist[0].id}`;
        continue;
      }
      await sql`INSERT INTO mail_invoices (user_id, message_id, attachment_id, filename, invoice_no, amount, category, merchant, city, invoice_date, source)
        VALUES (${msg.user_id}, ${msg.id}, ${a.id}, ${a.filename}, ${invoiceNoOf(blob)}, ${amount}, ${cat}, ${(msg.from_name || msg.from_addr || '').slice(0, 80)}, ${city || null}, ${dt}, '邮件附件')`;
    }
    const needLink = atts.length === 0 && /https?:\/\//.test(blob);
    if (needLink) {
      const url = (blob.match(/https?:\/\/[^\s"'<>]+/) || [])[0] || '';
      const dup = await sql`SELECT 1 FROM mail_tasks WHERE related_id = ${msg.id} AND type = 'invoice_link' LIMIT 1`;
      if (!dup.length) {
        await sql`INSERT INTO mail_tasks (user_id, type, title, detail, related_id)
          VALUES (${msg.user_id}, 'invoice_link', ${'发票需下载：' + (msg.subject || '').slice(0, 40)}, ${sql.json({ url, message_id: msg.id, note: '邮件正文提供下载链接，需登录后下载发票' })}, ${msg.id})`;
      }
    }
  }

  if (has(blob, BP_HINT) && atts.length) {
    labels.add('BP');
    if (!msg.project_id) {
      const companies = await sql`SELECT id, full_name, short_name FROM companies ORDER BY created_at DESC LIMIT 200`;
      const hit = companies.find((c) => (c.full_name && blob.includes(c.full_name)) || (c.short_name && blob.includes(c.short_name)));
      let project = null;
      if (hit) project = (await sql`SELECT p.id, p.name FROM projects p WHERE p.company_id = ${hit.id} ORDER BY p.created_at DESC LIMIT 1`)[0] || null;
      if (project) {
        await archiveToProject(ctx, msg, atts, project.id, hit ? (hit.short_name || hit.full_name) : '');
        await sql`UPDATE mail_messages SET project_id = ${project.id} WHERE id = ${msg.id}`;
        labels.add('已归档');
      } else {
        const guess = hit ? (hit.short_name || hit.full_name) : ((msg.subject || '').match(/^[【\[]?([^】\]\-—\s]{2,18})/) || [])[1] || '';
        const dup = await sql`SELECT 1 FROM mail_tasks WHERE related_id = ${msg.id} AND type = 'project_missing' LIMIT 1`;
        if (!dup.length) {
          await sql`INSERT INTO mail_tasks (user_id, type, title, detail, related_id)
            VALUES (${msg.user_id}, 'project_missing', ${'待建项目/公司：' + (guess || '未知主体')},
              ${sql.json({ company: guess, message_id: msg.id, subject: msg.subject, note: hit ? '已有公司但未建项目' : '未匹配到公司，请先创建公司/项目' })}, ${msg.id})`;
        }
      }
    }
  }
  await sql`UPDATE mail_messages SET labels = ${sql.json([...labels])} WHERE id = ${msg.id}`;
}

async function archiveToProject(ctx, msg, atts, projectId, companyName) {
  const { sql } = ctx;
  for (const a of atts) {
    const src = path.join(dirOf(ctx), a.path);
    if (!fs.existsSync(src)) continue;
    const name = `${Date.now()}-${a.filename}`.replace(/[\\/:*?"<>|]/g, '_');
    const dest = path.join(ctx.uploadDir, name);
    fs.copyFileSync(src, dest);
    await sql`INSERT INTO project_attachments (project_id, category, file_name, file_url, file_size, uploaded_by)
      VALUES (${projectId}, 'BP', ${a.filename}, ${'/uploads/' + name}, ${a.size || null}, ${msg.user_id})`;
  }
  await sql`INSERT INTO mail_tasks (user_id, type, title, detail, status, related_id)
    VALUES (${msg.user_id}, 'bp_archived', ${'已归档到项目：' + (companyName || '')}, ${sql.json({ project_id: projectId, subject: msg.subject })}, 'done', ${msg.id})`;
}

async function rebuildTrips(ctx, userId) {
  const { sql } = ctx;
  const rows = await sql`SELECT * FROM mail_invoices WHERE user_id = ${userId} ORDER BY invoice_date NULLS LAST, created_at`;
  if (!rows.length) return [];
  await sql`DELETE FROM mail_trips WHERE user_id = ${userId} AND status = 'collecting'`;
  const clusters = [];
  for (const r of rows) {
    const d = r.invoice_date ? new Date(r.invoice_date).toISOString().slice(0, 10) : new Date(r.created_at).toISOString().slice(0, 10);
    const last = clusters[clusters.length - 1];
    if (last && dayDiff(last.end, d) <= 2) { last.end = d > last.end ? d : last.end; last.start = d < last.start ? d : last.start; last.items.push({ ...r, _d: d }); }
    else clusters.push({ start: d, end: d, items: [{ ...r, _d: d }] });
  }
  const trips = [];
  for (const c of clusters) {
    const cities = [...new Set(c.items.map((i) => i.city).filter(Boolean))];
    const title = `${cities[0] || '出差'} ${c.start} ~ ${c.end}`;
    const trip = (await sql`INSERT INTO mail_trips (user_id, title, start_date, end_date, cities, status)
      VALUES (${userId}, ${title}, ${c.start}, ${c.end}, ${sql.json(cities)}, 'collecting') RETURNING *`)[0];
    const ids = c.items.map((i) => i.id);
    await sql`UPDATE mail_invoices SET trip_id = ${trip.id} WHERE id IN ${sql(ids)}`;
    trips.push({ ...trip, invoices: c.items });
  }
  return trips;
}

function checklistOf(trip, invoices) {
  const days = Math.max(1, dayDiff(trip.start_date, trip.end_date) + 1);
  const nights = Math.max(0, dayDiff(trip.start_date, trip.end_date));
  const cnt = (c) => invoices.filter((i) => i.category === c).length;
  const lodging = cnt('住宿');
  const meal = cnt('餐饮');
  const ticket = cnt('机票') + cnt('高铁');
  const taxi = cnt('打车');
  const items = [
    { key: 'lodging', label: `住宿（${nights || 1} 晚）`, need: nights || 1, have: lodging, required: true, hint: '出差每晚都应有住宿发票' },
    { key: 'meal', label: `餐饮（${days} 天，每天至少 1 张）`, need: days, have: meal, required: true, hint: '每天至少一张餐饮发票' },
    { key: 'ticket', label: '往返机票 / 高铁票（2 程）', need: 2, have: ticket, required: true, hint: '去程与返程各一张' },
    { key: 'taxi', label: '市内交通 / 打车（可选）', need: 1, have: taxi, required: false, hint: '有打车票可一并报销' },
  ].map((x) => ({ ...x, ok: x.have >= x.need }));
  const missing = items.filter((x) => x.required && !x.ok);
  const total = invoices.reduce((a, b) => a + Number(b.amount || 0), 0);
  return { days, nights, items, missing: missing.map((m) => m.label), complete: missing.length === 0, total };
}

/* ------------------------------------------------------------------ 系统发信 */
/** 供差旅等模块复用系统已添加邮箱发送邮件；无真实 SMTP 账户时只落库。 */
export async function sendSystemMail(ctx, { userId, to, subject, text = '', html = '', attachments = [], accountId = null }) {
  const { sql, dataDir } = ctx;
  const rows = accountId
    ? await sql`SELECT * FROM mail_accounts WHERE id = ${accountId} LIMIT 1`
    : await sql`SELECT * FROM mail_accounts WHERE user_id = ${userId} ORDER BY (is_demo = false) DESC, created_at LIMIT 1`;
  let acc = rows[0];
  if (!acc && !accountId) {
    acc = (await sql`SELECT * FROM mail_accounts WHERE is_demo = false ORDER BY created_at LIMIT 1`)[0]
      || (await sql`SELECT * FROM mail_accounts ORDER BY created_at LIMIT 1`)[0];
  }
  if (!acc) throw new Error('系统未添加可用邮箱，请先在邮箱设置中添加发件账户');
  const a = { ...acc, out_pass: decSecret(dataDir, acc.out_pass) };
  const isDemo = Boolean(acc.is_demo) || !a.out_host || !a.out_pass;
  const files = attachments.filter((x) => x && x.path && fs.existsSync(x.path));
  const transporter = isDemo ? null : nodemailer.createTransport({
    host: a.out_host, port: a.out_port || 465, secure: a.out_ssl !== false,
    auth: { user: a.out_user || a.email, pass: a.out_pass },
  });
  const info = transporter ? await transporter.sendMail({
    from: `"${a.from_name || a.name || ''}" <${a.email}>`,
    to, subject, text, html: html || undefined,
    attachments: files.map((f) => ({ filename: f.filename, path: f.path })),
  }) : { messageId: `demo-${Date.now()}@lingyi.vc` };
  const msg = (await sql`INSERT INTO mail_messages
    (account_id, user_id, folder, ext_uid, message_id, direction, subject, from_name, from_addr, to_addrs, sent_at, snippet, body_text, body_html, unread)
    VALUES (${acc.id}, ${userId}, 'SENT', ${String(info.messageId || Date.now())}, ${info.messageId || null}, 'out', ${subject},
      ${a.from_name || null}, ${a.email}, ${to}, now(), ${String(text || '').slice(0, 140)}, ${text}, ${html || null}, false)
    RETURNING *`)[0];
  if (files.length) {
    const base = path.join(dirOf(ctx), acc.id);
    fs.mkdirSync(base, { recursive: true });
    for (const f of files) {
      const safe = String(f.filename || path.basename(f.path)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
      const rel = path.join(acc.id, `${msg.id.slice(0, 8)}-${safe}`);
      try {
        fs.copyFileSync(f.path, path.join(dirOf(ctx), rel));
        await sql`INSERT INTO mail_attachments (message_id, account_id, filename, mime, size, path, kind)
          VALUES (${msg.id}, ${acc.id}, ${safe}, ${f.mime || null}, ${f.size || null}, ${rel}, 'invoice')`;
      } catch {}
    }
  }
  return { sent: !isDemo, demo: isDemo, from: a.email, message_id: msg.id, smtp_message_id: info.messageId || null };
}

/* ------------------------------------------------------------------ 注册路由 */
export default function registerMail(app, ctx) {
  const { sql, auth, wrap, startApproval } = ctx;

  const ownAccount = async (req) => {
    const rows = await sql`SELECT * FROM mail_accounts WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    return rows[0];
  };
  const accOf = (row) => ({ ...row, in_pass: decSecret(ctx.dataDir, row.in_pass), out_pass: decSecret(ctx.dataDir, row.out_pass) });
  const maskAcc = (row) => ({ ...row, in_pass: row.in_pass ? '••••••' : '', out_pass: row.out_pass ? '••••••' : '' });

  app.get('/api/mail/preset', auth, wrap(async (req, res) => {
    res.json({ data: presetFor(req.query.email) });
  }));

  app.get('/api/mail/accounts', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM mail_accounts WHERE user_id = ${req.user.id} ORDER BY created_at`;
    res.json({ data: rows.map(maskAcc) });
  }));

  app.post('/api/mail/accounts', auth, wrap(async (req, res) => {
    const b = req.body || {};
    if (!String(b.email || '').includes('@')) return res.status(400).json({ error: '邮箱地址无效' });
    if (!b.in_host || !b.out_host) return res.status(400).json({ error: '请填写收件与发件服务器' });
    const row = (await sql`INSERT INTO mail_accounts
      (user_id, name, email, protocol, in_host, in_port, in_ssl, in_user, in_pass, out_host, out_port, out_ssl, out_user, out_pass, from_name, auto_sync, sync_interval_min)
      VALUES (${req.user.id}, ${b.name || b.email}, ${b.email}, ${b.protocol || 'imap'}, ${b.in_host}, ${b.in_port || (b.protocol === 'pop3' ? 995 : 993)}, ${b.in_ssl !== false},
        ${b.in_user || b.email}, ${encSecret(ctx.dataDir, b.in_pass || '')}, ${b.out_host}, ${b.out_port || 465}, ${b.out_ssl !== false},
        ${b.out_user || b.email}, ${encSecret(ctx.dataDir, b.out_pass || '')}, ${b.from_name || null}, ${b.auto_sync !== false}, ${b.sync_interval_min || 15}) RETURNING *`)[0];
    res.status(201).json({ data: maskAcc(row) });
  }));

  app.patch('/api/mail/accounts/:id', auth, wrap(async (req, res) => {
    const acc = await ownAccount(req);
    if (!acc) return res.status(404).json({ error: '账户不存在' });
    const b = req.body || {};
    await sql`UPDATE mail_accounts SET name = ${b.name || acc.name}, email = ${b.email || acc.email},
      protocol = ${b.protocol || acc.protocol},
      in_host = ${b.in_host || acc.in_host}, in_port = ${Number(b.in_port || acc.in_port)}, in_ssl = ${b.in_ssl !== undefined ? b.in_ssl !== false : acc.in_ssl},
      in_user = ${b.in_user || acc.in_user}, in_pass = ${b.in_pass && !b.in_pass.includes('••') ? encSecret(ctx.dataDir, b.in_pass) : acc.in_pass},
      out_host = ${b.out_host || acc.out_host}, out_port = ${Number(b.out_port || acc.out_port)}, out_ssl = ${b.out_ssl !== undefined ? b.out_ssl !== false : acc.out_ssl},
      out_user = ${b.out_user || acc.out_user}, out_pass = ${b.out_pass && !b.out_pass.includes('••') ? encSecret(ctx.dataDir, b.out_pass) : acc.out_pass},
      from_name = ${b.from_name !== undefined ? b.from_name : acc.from_name},
      auto_sync = ${b.auto_sync !== undefined ? b.auto_sync !== false : acc.auto_sync}, sync_interval_min = ${Number(b.sync_interval_min || acc.sync_interval_min)}
      WHERE id = ${acc.id}`;
    res.json({ ok: true });
  }));

  app.delete('/api/mail/accounts/:id', auth, wrap(async (req, res) => {
    await sql`DELETE FROM mail_accounts WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/mail/accounts/:id/test', auth, wrap(async (req, res) => {
    const acc = await ownAccount(req);
    if (!acc) return res.status(404).json({ error: '账户不存在' });
    const a = accOf(acc);
    const out = { incoming: false, outgoing: false, errors: [] };
    try {
      if (a.protocol === 'pop3') { const c = await Pop3.connect({ host: a.in_host, port: a.in_port || 995, secure: a.in_ssl !== false }); await c.cmd(`USER ${a.in_user || a.email}`); await c.cmd(`PASS ${a.in_pass}`); c.quit(); }
      else { const cl = new ImapFlow({ host: a.in_host, port: a.in_port || 993, secure: a.in_ssl !== false, auth: { user: a.in_user || a.email, pass: a.in_pass }, logger: false, tls: { rejectUnauthorized: false } }); await cl.connect(); await cl.logout(); }
      out.incoming = true;
    } catch (e) { out.errors.push('收件：' + e.message); }
    try {
      const t = nodemailer.createTransport({ host: a.out_host, port: a.out_port || 465, secure: a.out_ssl !== false, auth: { user: a.out_user || a.email, pass: a.out_pass } });
      await t.verify(); out.outgoing = true;
    } catch (e) { out.errors.push('发件：' + e.message); }
    await sql`UPDATE mail_accounts SET status = ${out.incoming && out.outgoing ? 'active' : 'error'}, last_error = ${out.errors.join('；') || null} WHERE id = ${acc.id}`;
    res.json({ data: out });
  }));

  async function doSync(accRow, limit = 40) {
    const a = accOf(accRow);
    let raws = [];
    if (a.protocol === 'pop3') raws = await pop3Sync(a, limit);
    else raws = await imapSync(a, limit);
    let saved = 0, failed = 0, lastErr = null;
    for (const r of raws) {
      try {
        const parsed = await simpleParser(r.raw, { skipHtmlToText: false });
        const msg = await saveParsed(ctx, a, parsed, { uid: r.uid, direction: r.direction, folder: r.folder, seen: r.seen });
        if (msg) { saved++; await analyzeMessage(ctx, msg); }
      } catch (e) {
        /* 单封失败不影响整体，但要留痕：全部失败时日志必须能看出原因，
           否则「0 封新收」既可能是没新邮件、也可能是每封都解析失败 */
        failed++; lastErr = e.message;
      }
    }
    await sql`UPDATE mail_accounts SET last_sync_at = now(), status = 'active', last_error = null WHERE id = ${accRow.id}`;
    if (failed) console.log('mail sync', a.email, `${failed}/${raws.length} 封处理失败：`, lastErr);
    return saved;
  }
  ctx.mailSync = doSync;

  app.post('/api/mail/accounts/:id/sync', auth, wrap(async (req, res) => {
    const acc = await ownAccount(req);
    if (!acc) return res.status(404).json({ error: '账户不存在' });
    try {
      const saved = await doSync(acc);
      await rebuildTrips(ctx, req.user.id);
      res.json({ ok: true, saved });
    } catch (e) {
      await sql`UPDATE mail_accounts SET status = 'error', last_error = ${e.message} WHERE id = ${acc.id}`;
      res.status(400).json({ error: '同步失败：' + e.message });
    }
  }));

  app.get('/api/mail/messages', auth, wrap(async (req, res) => {
    const folder = String(req.query.folder || 'INBOX');
    const q = String(req.query.q || '').trim();
    const acc = req.query.account || '';
    const rows = await sql`SELECT id, account_id, folder, direction, subject, from_name, from_addr, to_addrs, sent_at, snippet, has_attach, unread, labels, project_id
      FROM mail_messages
      WHERE user_id = ${req.user.id} AND folder = ${folder}
        ${acc ? sql`AND account_id = ${acc}` : sql``}
        ${q ? sql`AND (subject ILIKE ${'%' + q + '%'} OR body_text ILIKE ${'%' + q + '%'} OR from_addr ILIKE ${'%' + q + '%'})` : sql``}
      ORDER BY sent_at DESC LIMIT 100`;
    res.json({ data: rows });
  }));

  /* 批量已读 / 未读 / 删除；ids 为空时作用于当前 folder + account + 搜索条件下的全部邮件 */
  app.post('/api/mail/messages/bulk', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const action = String(b.action || '');
    if (!['read', 'unread', 'delete'].includes(action)) return res.status(400).json({ error: '批量操作类型无效' });
    const ids = Array.isArray(b.ids)
      ? [...new Set(b.ids.map((x) => String(x || '')).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))]
      : [];
    const folder = String(b.folder || 'INBOX');
    const account = String(b.account || '');
    const q = String(b.q || '').trim();
    if (!ids.length && !b.all) return res.status(400).json({ error: '请选择邮件，或指定全部操作' });

    const conds = [sql`user_id = ${req.user.id}`];
    if (ids.length) conds.push(sql`id IN ${sql(ids)}`);
    else {
      conds.push(sql`folder = ${folder}`);
      if (account) conds.push(sql`account_id = ${account}`);
      if (q) conds.push(sql`(subject ILIKE ${'%' + q + '%'} OR body_text ILIKE ${'%' + q + '%'} OR from_addr ILIKE ${'%' + q + '%'})`);
    }
    const where = conds.reduce((a, c) => sql`${a} AND ${c}`);

    if (action === 'read' || action === 'unread') {
      const rows = await sql`UPDATE mail_messages SET unread = ${action === 'unread'}
        WHERE ${where} RETURNING id`;
      return res.json({ ok: true, action, count: rows.length });
    }

    const targets = await sql`SELECT id FROM mail_messages WHERE ${where}`;
    const idsToDelete = targets.map((x) => x.id);
    if (!idsToDelete.length) return res.json({ ok: true, action, count: 0 });
    const atts = await sql`SELECT id, path FROM mail_attachments WHERE message_id IN ${sql(idsToDelete)}`;
    await sql`DELETE FROM mail_attachments WHERE message_id IN ${sql(idsToDelete)}`;
    const removed = await sql`DELETE FROM mail_messages WHERE id IN ${sql(idsToDelete)} AND user_id = ${req.user.id} RETURNING id`;
    for (const a of atts) {
      if (!a.path) continue;
      try { fs.unlinkSync(path.join(dirOf(ctx), a.path)); } catch {}
    }
    res.json({ ok: true, action, count: removed.length });
  }));

  app.delete('/api/mail/messages/:id', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT id FROM mail_messages WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    if (!rows.length) return res.status(404).json({ error: '邮件不存在' });
    const atts = await sql`SELECT id, path FROM mail_attachments WHERE message_id = ${req.params.id}`;
    await sql`DELETE FROM mail_attachments WHERE message_id = ${req.params.id}`;
    await sql`DELETE FROM mail_messages WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    for (const a of atts) {
      if (!a.path) continue;
      try { fs.unlinkSync(path.join(dirOf(ctx), a.path)); } catch {}
    }
    res.json({ ok: true });
  }));

  app.get('/api/mail/messages/:id', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM mail_messages WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    const msg = rows[0];
    if (!msg) return res.status(404).json({ error: '邮件不存在' });
    await sql`UPDATE mail_messages SET unread = false WHERE id = ${msg.id}`;
    const atts = await sql`SELECT id, filename, mime, size, kind FROM mail_attachments WHERE message_id = ${msg.id}`;
    res.json({ data: { ...msg, attachments: atts } });
  }));

  app.get('/api/mail/attachments/:id', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT a.* FROM mail_attachments a JOIN mail_messages m ON m.id = a.message_id WHERE a.id = ${req.params.id} AND m.user_id = ${req.user.id}`;
    const a = rows[0];
    if (!a) return res.status(404).json({ error: '附件不存在' });
    const abs = path.join(dirOf(ctx), a.path);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: '文件已丢失' });
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(a.filename)}`);
    res.sendFile(abs);
  }));

  app.post('/api/mail/send', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const acc = (await sql`SELECT * FROM mail_accounts WHERE id = ${b.account_id} AND user_id = ${req.user.id}`)[0];
    if (!acc) return res.status(404).json({ error: '账户不存在' });
    if (!b.to) return res.status(400).json({ error: '收件人必填' });
    const a = accOf(acc);
    const isDemo = Boolean(acc.is_demo);
    const transporter = isDemo ? null : nodemailer.createTransport({ host: a.out_host, port: a.out_port || 465, secure: a.out_ssl !== false, auth: { user: a.out_user || a.email, pass: a.out_pass } });
    const files = [];
    for (const id of b.attachment_ids || []) {
      const row = (await sql`SELECT a.* FROM mail_attachments a JOIN mail_messages m ON m.id = a.message_id WHERE a.id = ${id} AND m.user_id = ${req.user.id}`)[0];
      if (row && fs.existsSync(path.join(dirOf(ctx), row.path))) files.push({ filename: row.filename, path: path.join(dirOf(ctx), row.path) });
    }
    // 写信时新上传的附件：前端先调用 /api/upload，再把返回的 file_url / file_name 传进来。
    const uploaded = [];
    for (const f of b.attachments || []) {
      const url = String(f.file_url || f.url || '').trim();
      if (!url.startsWith('/uploads/')) continue;
      const abs = path.join(ctx.uploadDir, path.basename(url));
      if (!fs.existsSync(abs)) continue;
      let size = Number(f.size || 0);
      try { size = fs.statSync(abs).size; } catch {}
      uploaded.push({
        filename: String(f.file_name || f.filename || path.basename(abs)).replace(/[\\/:*?"<>|]/g, '_').slice(0, 160),
        path: abs,
        size,
      });
    }
    const allFiles = files.concat(uploaded.map((f) => ({ filename: f.filename, path: f.path })));
    const info = transporter ? await transporter.sendMail({
      from: `"${a.from_name || a.name || ''}" <${a.email}>`, to: b.to, cc: b.cc || undefined,
      subject: b.subject || '(无主题)', text: b.text || '', html: b.html || (b.text ? `<div style="white-space:pre-wrap">${String(b.text).replace(/</g, '&lt;')}</div>` : undefined),
      attachments: allFiles,
    }) : { messageId: `demo-${Date.now()}@lingyi.vc` };
    const sent = (await sql`INSERT INTO mail_messages (account_id, user_id, folder, ext_uid, message_id, direction, subject, from_name, from_addr, to_addrs, cc_addrs, sent_at, snippet, body_text, body_html, unread)
      VALUES (${acc.id}, ${req.user.id}, 'SENT', ${String(info.messageId || Date.now())}, ${info.messageId || null}, 'out', ${b.subject || '(无主题)'},
        ${a.from_name || null}, ${a.email}, ${b.to}, ${b.cc || null}, now(), ${String(b.text || '').slice(0, 140)}, ${String(b.text || '')}, ${b.html || null}, false) RETURNING *`)[0];
    // 保存本次新上传的附件，保证「已发送」里能再次下载。
    if (uploaded.length) {
      const base = path.join(dirOf(ctx), acc.id);
      fs.mkdirSync(base, { recursive: true });
      for (const f of uploaded) {
        const safe = String(f.filename).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
        const rel = path.join(acc.id, `${sent.id.slice(0, 8)}-${safe}`);
        const dest = path.join(dirOf(ctx), rel);
        try {
          fs.copyFileSync(f.path, dest);
          await sql`INSERT INTO mail_attachments (message_id, account_id, filename, mime, size, path, kind)
            VALUES (${sent.id}, ${acc.id}, ${f.filename}, ${null}, ${f.size || null}, ${rel}, 'other')`;
        } catch {}
      }
    }
    res.status(201).json({ data: sent, message_id: info.messageId });
  }));

  app.post('/api/mail/analyze', auth, wrap(async (req, res) => {
    const msgs = await sql`SELECT * FROM mail_messages WHERE user_id = ${req.user.id} AND direction = 'in' ORDER BY sent_at DESC LIMIT 200`;
    for (const m of msgs) await analyzeMessage(ctx, m);
    const trips = await rebuildTrips(ctx, req.user.id);
    const inv = await sql`SELECT count(*)::int AS n FROM mail_invoices WHERE user_id = ${req.user.id}`;
    const tasks = await sql`SELECT count(*)::int AS n FROM mail_tasks WHERE user_id = ${req.user.id} AND status = 'open'`;
    res.json({ data: { invoices: inv[0].n, trips: trips.length, tasks: tasks[0].n } });
  }));

  app.get('/api/mail/invoices', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM mail_invoices WHERE user_id = ${req.user.id} ORDER BY invoice_date NULLS LAST, created_at DESC LIMIT 300`;
    res.json({ data: rows });
  }));

  app.get('/api/mail/trips', auth, wrap(async (req, res) => {
    const trips = await sql`SELECT * FROM mail_trips WHERE user_id = ${req.user.id} ORDER BY start_date DESC`;
    const inv = await sql`SELECT * FROM mail_invoices WHERE user_id = ${req.user.id}`;
    res.json({ data: trips.map((t) => {
      const list = inv.filter((i) => i.trip_id === t.id);
      return { ...t, invoices: list, checklist: checklistOf(t, list) };
    }) });
  }));

  app.get('/api/mail/trips/:id', auth, wrap(async (req, res) => {
    const t = (await sql`SELECT * FROM mail_trips WHERE id = ${req.params.id} AND user_id = ${req.user.id}`)[0];
    if (!t) return res.status(404).json({ error: '行程不存在' });
    const inv = await sql`SELECT * FROM mail_invoices WHERE trip_id = ${t.id} AND user_id = ${req.user.id}`;
    res.json({ data: { ...t, invoices: inv, checklist: checklistOf(t, inv) } });
  }));

  app.post('/api/mail/invoices', auth, wrap(async (req, res) => {
    const b = req.body || {};
    if (!b.amount) return res.status(400).json({ error: '请填写金额' });
    const row = (await sql`INSERT INTO mail_invoices (user_id, trip_id, filename, amount, category, merchant, city, invoice_date, source, status, note)
      VALUES (${req.user.id}, ${b.trip_id || null}, ${b.filename || '手动补录'}, ${b.amount}, ${b.category || '其他'},
        ${b.merchant || null}, ${b.city || null}, ${b.invoice_date || null}, '手动补录', 'collected', ${b.note || null}) RETURNING *`)[0];
    res.status(201).json({ data: row });
  }));

  app.post('/api/mail/invoices/:id/manual', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM mail_invoices WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    const inv = rows[0];
    if (!inv) return res.status(404).json({ error: '发票不存在' });
    await sql`UPDATE mail_invoices SET status = ${req.body.status || 'collected'}, note = ${req.body.note || inv.note}, amount = ${req.body.amount != null ? req.body.amount : inv.amount} WHERE id = ${inv.id}`;
    await sql`UPDATE mail_tasks SET status = 'done', updated_at = now() WHERE related_id = ${inv.message_id} AND type = 'invoice_link' AND user_id = ${req.user.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/mail/trips/:id/expense', auth, wrap(async (req, res) => {
    const t = (await sql`SELECT * FROM mail_trips WHERE id = ${req.params.id} AND user_id = ${req.user.id}`)[0];
    if (!t) return res.status(404).json({ error: '行程不存在' });
    const inv = await sql`SELECT i.*, a.id AS att_id FROM mail_invoices i LEFT JOIN mail_attachments a ON a.id = i.attachment_id WHERE i.trip_id = ${t.id} AND i.user_id = ${req.user.id} ORDER BY i.invoice_date`;
    if (!inv.length) return res.status(400).json({ error: '该行程没有可报销发票' });
    const entities = await sql`SELECT id, name FROM company_entities ORDER BY created_at LIMIT 5`;
    const entity = req.body.company_entity_id || (entities[0] && entities[0].id);
    if (!entity) return res.status(400).json({ error: '未配置报销主体，请先在系统中维护公司主体' });
    const tripBiz = (await sql`SELECT id FROM business_trips WHERE user_id = ${req.user.id} AND status = 'approved'
      AND start_date <= ${t.end_date} AND end_date >= ${t.start_date} ORDER BY start_date DESC LIMIT 1`)[0];
    const items = inv.map((i) => ({
      item_type: ['住宿'].includes(i.category) ? '住宿' : (['餐饮'].includes(i.category) ? '餐饮' : '交通'),
      amount: Number(i.amount || 0), item_date: i.invoice_date, description: `${i.category} ${i.merchant || i.filename || ''}`.slice(0, 80),
      attachment_url: i.att_id ? `/api/mail/attachments/${i.att_id}` : null,
    })).filter((x) => x.amount > 0);
    if (!items.length) return res.status(400).json({ error: '发票金额未识别，请先补录金额' });
    const total = items.reduce((a, b) => a + b.amount, 0);
    const files = items.filter((x) => x.attachment_url).map((x) => x.attachment_url);
    const claim = (await sql`INSERT INTO expense_claims
      (user_id, company_entity_id, category, claim_type, business_trip_id, business_trip_ids, total_amount, remark, status, attachments)
      VALUES (${req.user.id}, ${entity}, 'travel', 'travel', ${tripBiz ? tripBiz.id : null}, ${sql.json(tripBiz ? [tripBiz.id] : [])},
        ${total}, ${'邮箱自动归集：' + t.title}, 'pending', ${sql.json(files)}) RETURNING *`)[0];
    for (const it of items) {
      await sql`INSERT INTO expense_items (claim_id, item_type, amount, item_date, description, attachment_url)
        VALUES (${claim.id}, ${it.item_type}, ${it.amount}, ${it.item_date || null}, ${it.description || null}, ${it.attachment_url || null})`;
    }
    if (startApproval) {
      const started = await startApproval('travel_expense', claim.id, files, req.user.id);
      if (!started.ok) {
        await sql`DELETE FROM expense_items WHERE claim_id = ${claim.id}`;
        await sql`DELETE FROM expense_claims WHERE id = ${claim.id}`;
        return res.status(400).json({ error: started.error || '审批发起失败' });
      }
      await sql`UPDATE mail_trips SET status = 'submitted', claim_id = ${claim.id} WHERE id = ${t.id}`;
      await sql`UPDATE mail_invoices SET status = 'used' WHERE trip_id = ${t.id}`;
      return res.status(201).json({ data: claim, approval_steps: started.steps, total });
    }
    res.status(201).json({ data: claim, total });
  }));

  app.get('/api/mail/tasks', auth, wrap(async (req, res) => {
    const status = String(req.query.status || 'open');
    const rows = await sql`SELECT * FROM mail_tasks WHERE user_id = ${req.user.id} AND status = ${status} ORDER BY created_at DESC LIMIT 60`;
    res.json({ data: rows });
  }));

  app.post('/api/mail/tasks/:id/:action', auth, wrap(async (req, res) => {
    const action = req.params.action === 'dismiss' ? 'dismissed' : 'done';
    const rows = await sql`SELECT * FROM mail_tasks WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
    if (!rows[0]) return res.status(404).json({ error: '任务不存在' });
    await sql`UPDATE mail_tasks SET status = ${action}, updated_at = now() WHERE id = ${req.params.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/mail/bp/archive', auth, wrap(async (req, res) => {
    const { message_id, project_id } = req.body || {};
    if (!message_id || !project_id) return res.status(400).json({ error: '缺少邮件或项目' });
    const msg = (await sql`SELECT * FROM mail_messages WHERE id = ${message_id} AND user_id = ${req.user.id}`)[0];
    if (!msg) return res.status(404).json({ error: '邮件不存在' });
    const atts = await sql`SELECT * FROM mail_attachments WHERE message_id = ${message_id} AND kind <> 'invoice'`;
    if (!atts.length) return res.status(400).json({ error: '该邮件没有可归档附件' });
    const company = (await sql`SELECT c.full_name AS name FROM projects p JOIN companies c ON c.id = p.company_id WHERE p.id = ${project_id}`)[0];
    await archiveToProject(ctx, msg, atts, project_id, company ? company.name : '');
    await sql`UPDATE mail_messages SET project_id = ${project_id} WHERE id = ${msg.id}`;
    await sql`UPDATE mail_tasks SET status = 'done', updated_at = now() WHERE related_id = ${msg.id} AND type = 'project_missing' AND user_id = ${req.user.id}`;
    res.json({ ok: true, archived: atts.length });
  }));

  app.get('/api/mail/overview', auth, wrap(async (req, res) => {
    const unread = await sql`SELECT count(*)::int AS n FROM mail_messages WHERE user_id = ${req.user.id} AND unread = true AND direction = 'in'`;
    const inv = await sql`SELECT count(*)::int AS n, coalesce(sum(amount),0)::float AS amt FROM mail_invoices WHERE user_id = ${req.user.id} AND status = 'pending'`;
    const trips = await sql`SELECT count(*)::int AS n FROM mail_trips WHERE user_id = ${req.user.id} AND status = 'collecting'`;
    const tasks = await sql`SELECT * FROM mail_tasks WHERE user_id = ${req.user.id} AND status = 'open' ORDER BY created_at DESC LIMIT 8`;
    const accounts = await sql`SELECT count(*)::int AS n FROM mail_accounts WHERE user_id = ${req.user.id}`;
    res.json({ data: { unread: unread[0].n, invoices: inv[0].n, invoice_amount: inv[0].amt, trips: trips[0].n, tasks, accounts: accounts[0].n } });
  }));

  /* 对外导出时把 ctx 绑死：外部（server.js 定时任务）只传业务参数，
     不再需要知道 sql 从哪来——历史上正因为少传 ctx 导致 sql is not a function */
  return {
    doSync,
    analyzeMessage: (msg) => analyzeMessage(ctx, msg),
    rebuildTrips: (userId) => rebuildTrips(ctx, userId),
    checklistOf,
  };
}
