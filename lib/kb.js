import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

/* ---------------------------------------------------------------- 公共知识库（数据库存储）
 * 文档正文、分类、标签、附件全部存在应用自己的数据库与 data/kb-files 目录，
 * 不读取、不写入任何用户本地文件夹。
 */

const KB_TREE = [
  { id: '00', name: '未归档文件', desc: '知识库管理员 Agent 暂未确定归档位置的文件，等待后续归类或人工确认。' },
  { id: '01', name: '内部研究', desc: '用于存放内部形成的行业研究报告。按赛道创建索引。' },
  { id: '02', name: '外部研报', desc: '用于存放高质量的第三方研报。按赛道创建索引。' },
  { id: '03', name: '行业白皮书', desc: '用于存放行业白皮书。按赛道创建索引。' },
  { id: '04', name: '论文专著', desc: '用于存放行业相关的论文和专著。按赛道创建索引。' },
  { id: '05', name: '新闻报道', desc: '用于存放行业重要新闻报道。按赛道创建索引。' },
  { id: '06', name: '法律政策', desc: '用于存放跟产业有关的法律、政策文件或说明。' },
  { id: '07', name: '项目文档（保密）', desc: '用于存放项目方提供的商业计划书、技术说明、访谈和会议纪要、投资报告（含其他机构对此项目出具的投资报告）。按项目创建索引。' },
  { id: '08', name: '项目协议（保密）', desc: '用于存放项目全流程的协议文件。按项目创建索引。' },
  { id: '09', name: '专用模板', desc: '常用的协议模板、报告模板。' },
  { id: '10', name: '回收站', desc: '用于暂存删除的文档，可以恢复或永久删除。' },
];

const KB_RULES = [
  { cat: '09', re: /(模板|template|清单|checklist|指引|范例|使用说明|操作手册|演示视频|演示音频|沟通材料)/i },
  { cat: '08', re: /(nda|保密协议|条款清单|投资协议|增资协议|股东协议|spa|termla|协议|合同)/i },
  { cat: '07', re: /(bp|商业计划书|teaser|路演|pitch|技术说明|访谈|交流纪要|访谈记录|专家访谈|调研纪要|会议纪要|周会|例会|投决|评审会|尽调|dd报告|投资报告|财务模型|datapack|data pack|估值模型|财务预测)/i },
  { cat: '06', re: /(法律|法规|政策|条例|办法|指导意见|监管|合规|标准|备案)/ },
  { cat: '05', re: /(新闻|报道|专访|媒体|快讯|资讯)/ },
  { cat: '04', re: /(论文|期刊|专著|学术|文献|doi|arxiv)/i },
  { cat: '03', re: /(白皮书|市场洞察|第三方数据|咨询报告)/ },
  { cat: '02', re: /(券商|研报|证券研究报告|卖方|深度报告|招股|募集说明|prospectus|年报|年度报告|半年报|季报)/i },
  { cat: '01', re: /(行业研究|赛道|竞争格局|市场规模|技术路线|公司研究|立项|投资建议书|复盘|产业链图谱|投资观察)/ },
];
const KB_TAG_WORDS = ['人工智能', 'AI4S', 'AI4M', '大模型', '机器人', '具身智能', '量子', '半导体', '光电', '新材料', '新能源', '核聚变', '生物医药', '空天', '海洋', '脑机'];

const MIME = {
  '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const flatCats = () => {
  const map = new Map();
  for (const t of KB_TREE) {
    map.set(t.id, { id: t.id, name: t.name, parent: null, top: t });
    for (const c of (t.children || [])) map.set(c.id, { id: c.id, name: c.name, parent: t.id, top: t });
  }
  return map;
};

function catLabel(catId) {
  const c = flatCats().get(catId);
  if (!c) return catId;
  return c.parent ? `${c.top.id}-${c.top.name} / ${c.id}-${c.name}` : `${c.id}-${c.name}`;
}
function catSegments(catId) {
  const c = flatCats().get(catId);
  if (!c) return ['未分类'];
  return c.parent ? [`${c.top.id}-${c.top.name}`, `${c.id}-${c.name}`] : [`${c.id}-${c.name}`];
}
const safeName = (s) => String(s || '未命名').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120) || '未命名';

function registerKb(app, { sql, auth, wrap, dataDir, uploadDir, extractDocx, extractXlsx, extractPptx }) {
  const fileDir = path.join(dataDir, 'kb-files');
  fs.mkdirSync(fileDir, { recursive: true });

  const kbUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, fileDir),
      filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(Buffer.from(file.originalname, 'latin1').toString('utf8')) || ''}`),
    }),
    limits: { fileSize: 50 * 1024 * 1024 },
  });
  const rawUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadDir),
      filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(Buffer.from(file.originalname, 'latin1').toString('utf8')) || ''}`),
    }),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  const isAdmin = (req) => req.user && req.user.role === 'super_admin';
  const can = (req, key) => Boolean(req.user && (isAdmin(req) || (req.user.permissions && req.user.permissions[key])));
  const PERM_LABEL = {
    'kb.view': '查看知识库文件',
    'kb.upload': '上传文档',
    'kb.download': '下载文档',
    'kb.edit': '编辑文档',
    'kb.delete': '删除文档',
  };
  const kbPerm = (key) => (req, res, next) => (can(req, key) ? next() : res.status(403).json({ error: `当前账号无「${PERM_LABEL[key] || key}」权限` }));
  const kbAdminOnly = (req, res, next) => (isAdmin(req) ? next() : res.status(403).json({ error: '仅超级管理员可执行该操作' }));
  const kbNavOnly = (req, res, next) => (can(req, 'nav.knowledge') ? next() : res.status(403).json({ error: '当前账号无「知识」导航权限' }));

  const entryPath = async (category, title, excludeId = null, folder = '', ext = '.md') => {
    const segs = catSegments(category);
    const folderSeg = String(folder || '').trim() ? safeName(folder) : '';
    const parts = ['main', ...segs, ...(folderSeg ? [folderSeg] : [])];
    const safeExt = ext && String(ext).startsWith('.') ? String(ext).toLowerCase() : '.md';
    const base = `${parts.join('/')}/${safeName(title)}${safeExt}`;
    let candidate = base;
    let i = 2;
    while (true) {
      const rows = await sql`SELECT id FROM kb_entries WHERE path = ${candidate} ${excludeId ? sql`AND id <> ${excludeId}` : sql``}`;
      if (!rows.length) return candidate;
      candidate = `${parts.join('/')}/${safeName(title)}-${i}${safeExt}`;
      i += 1;
    }
  };

  const toMeta = (r) => ({
    id: r.id, path: r.path, title: r.title, category: r.category, category_label: catLabel(r.category),
    folder: r.folder || '', archive_reason: r.archive_reason || '',
    doc_type: r.doc_type || 'md', source: r.source, tags: r.tags || [], note: r.note, status: r.status,
    version: r.version, superseded_by: r.superseded_by, archived_at: r.archived_at,
    archived_by_name: r.owner_name, updated_at: r.updated_at, created_at: r.created_at,
    deletion_reason: r.deletion_reason || '', deleted_at: r.deleted_at || null, deleted_by_name: r.deleted_by_name || '',
    owner_id: r.owner_id, size: (r.content || '').length,
  });

  const ensureSeed = async () => {
    for (const t of KB_TREE) {
      await sql`INSERT INTO kb_categories (id, name, parent_id, sort) VALUES (${t.id}, ${t.name}, ${null}, ${Number(t.id)})
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, parent_id = NULL, sort = EXCLUDED.sort`;
    }
    const rows = await sql`SELECT count(*)::int AS n FROM kb_entries`;
    if (!rows[0].n) {
      const content = `# 公共知识库

这是投行 AI 办公平台自带的公共知识库，文档正文保存在平台数据库中，不依赖任何本地文件夹。

## 怎么用

- 左侧按 10 个资料库目录浏览，点击「新建文档」直接撰写 Markdown。
- 支持标签、来源、备注，可上传 PDF / Word / Excel / PPT 作为附件随文档保存。
- 文件提交归档由超级管理员审核后入库。
- 删除的文档先进入「10-回收站」，确认后才物理清除。
`;
      await sql`INSERT INTO kb_entries (path, title, category, tags, source, note, content, content_text, owner_name)
        VALUES ('main/09-专用模板/公共知识库使用说明.md', '公共知识库使用说明', '09', ${sql.json(['使用说明'])}, '内部', '平台自带说明', ${content}, ${content}, '系统')`;
    }
  };
  ensureSeed().catch((e) => console.error('[kb] seed failed:', e.message));

  /* ---------------- 目录树 ---------------- */
  app.get('/api/kb/roots', auth, wrap(async (req, res) => {
    res.json({ data: [{ id: 'main', name: '公共知识库', path: 'main', exists: true }] });
  }));

  app.get('/api/kb/tree', auth, kbNavOnly, wrap(async (req, res) => {
    const rows = await sql`SELECT id, path, title, category, folder, status, content, doc_type, updated_at, archive_reason FROM kb_entries WHERE status <> 'deleted'`;
    const files = await sql`SELECT entry_id, id, name, size FROM kb_entry_files ORDER BY created_at`;
    const fileMap = new Map();
    for (const f of files) if (!fileMap.has(f.entry_id)) fileMap.set(f.entry_id, f);
    const byCat = new Map();
    const bySub = new Map();
    const trash = [];
    for (const r of rows) {
      const f = fileMap.get(r.id);
      const item = {
        id: r.id, name: path.basename(r.path), path: r.path, type: 'file', ext: '.' + (r.doc_type || 'md'),
        size: f ? Number(f.size) : (r.content || '').length, mtime: new Date(r.updated_at).getTime(), status: r.status,
        folder: r.folder || '', archive_reason: r.archive_reason || '',
        file_id: f ? f.id : null,
      };
      if (r.status === 'pending_delete') { trash.push(item); continue; }
      if (r.folder) {
        const key = `${r.category}\u0000${r.folder}`;
        if (!bySub.has(key)) bySub.set(key, []);
        bySub.get(key).push(item);
        continue;
      }
      if (!byCat.has(r.category)) byCat.set(r.category, []);
      byCat.get(r.category).push(item);
    }
    const dirNode = (id, name, relPrefix, children, desc = null) => ({
      name, path: relPrefix, type: 'dir', desc,
      children: [...(children || []), ...(byCat.get(id) || [])].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'zh') : a.type === 'dir' ? -1 : 1)),
    });
    const prefix = 'main';
    const tree = {
      name: '公共知识库', path: 'main', type: 'dir',
      children: KB_TREE.map((t) => {
        const kids = (t.children || []).map((c) => dirNode(c.id, `${c.id}-${c.name}`, `${prefix}/${t.id}-${t.name}/${c.id}-${c.name}`, []));
        const subs = [...bySub.entries()]
          .filter(([key]) => key.startsWith(`${t.id}\u0000`))
          .map(([key, list]) => {
            const folder = key.split('\u0000')[1];
            return dirNode(null, folder, `${prefix}/${t.id}-${t.name}/${folder}`, list, '知识库管理员 Agent 自动创建的子文件夹');
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'zh'));
        return dirNode(t.id, `${t.id}-${t.name}`, `${prefix}/${t.id}-${t.name}`, t.id === '10' ? [...trash] : [...kids, ...subs], t.desc);
      }),
    };
    res.json({ data: [tree] });
  }));

  /* ---------------- 文档读取 ---------------- */
  const findEntry = async (p) => {
    const rows = await sql`SELECT * FROM kb_entries WHERE path = ${p} LIMIT 1`;
    return rows[0] || null;
  };

  app.get('/api/kb/preview', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const p = String(req.query.path || '');
    const row = await findEntry(p);
    if (!row) return res.status(404).json({ error: '文档不存在' });
    const ext = '.' + (row.doc_type || 'md');
    const base = {
      name: path.basename(row.path), path: row.path, ext,
      size: (row.content || '').length, mtime: new Date(row.updated_at).getTime(),
      root: '公共知识库',
    };
    if (['.mp4', '.m4v', '.mov', '.avi', '.webm', '.mkv', '.wmv', '.flv'].includes(ext)) {
      return res.json({ data: { ...base, kind: 'video' } });
    }
    if (['.mp3', '.m4a', '.wav', '.aac', '.ogg'].includes(ext)) {
      return res.json({ data: { ...base, kind: 'audio' } });
    }
    if (ext === '.pdf') {
      let images = [];
      try { images = Array.isArray(row.preview_images) ? row.preview_images : JSON.parse(row.preview_images || '[]'); } catch { images = []; }
      return res.json({ data: { ...base, kind: 'pdf', pages: images.length, text: row.content || '' } });
    }
    if (ext === '.docx' || ext === '.doc') {
      return res.json({ data: { ...base, kind: 'docx', text: row.content || '' } });
    }
    if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
      let sheets = [];
      try { sheets = JSON.parse(row.content || '[]'); } catch { sheets = []; }
      if (!Array.isArray(sheets)) sheets = [];
      return res.json({ data: { ...base, kind: 'xlsx', sheets } });
    }
    if (ext === '.pptx' || ext === '.ppt') {
      let slides = [];
      try { slides = JSON.parse(row.content || '[]'); } catch { slides = []; }
      if (!Array.isArray(slides)) slides = [];
      return res.json({ data: { ...base, kind: 'pptx', slides } });
    }
    if (ext === '.md' || ext === '.markdown') {
      return res.json({ data: { ...base, kind: 'md', text: row.content || '' } });
    }
    if (['.txt', '.json', '.xml', '.log'].includes(ext)) {
      return res.json({ data: { ...base, kind: 'text', text: row.content || '' } });
    }
    return res.json({ data: { ...base, kind: 'other', text: row.content || '' } });
  }));

  app.get('/api/kb/preview-file', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const p = String(req.query.path || '');
    const page = Math.max(1, Number(req.query.page || 1));
    const row = await findEntry(p);
    if (!row) return res.status(404).json({ error: '文档不存在' });
    let images = [];
    try { images = Array.isArray(row.preview_images) ? row.preview_images : JSON.parse(row.preview_images || '[]'); } catch { images = []; }
    const target = images[page - 1];
    if (!target || !fs.existsSync(target)) return res.status(404).json({ error: '预览页不存在' });
    res.type('image/png');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.resolve(target));
  }));

  app.get('/api/kb/file', auth, wrap(async (req, res) => {
    const downloading = req.query.download === '1';
    if (downloading && (!can(req, 'kb.view') || !can(req, 'kb.download'))) {
      return res.status(403).json({ error: '当前账号无「查看/下载知识库文件」权限' });
    }
    if (!downloading && !can(req, 'kb.view')) {
      return res.status(403).json({ error: '当前账号无「查看知识库文件」权限' });
    }
    const p = String(req.query.path || '');
    const fileId = String(req.query.file || '');
    if (fileId) {
      const rows = await sql`SELECT * FROM kb_entry_files WHERE id = ${fileId} LIMIT 1`;
      const f = rows[0];
      if (!f || !fs.existsSync(f.storage_path)) return res.status(404).json({ error: '附件不存在' });
      res.type(f.mime || MIME[path.extname(f.name).toLowerCase()] || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
      return res.sendFile(path.resolve(f.storage_path));
    }
    const row = await findEntry(p);
    if (!row) return res.status(404).json({ error: '文档不存在' });
    if ((row.doc_type || 'md') !== 'md') {
      const rows = await sql`SELECT * FROM kb_entry_files WHERE entry_id = ${row.id} ORDER BY created_at LIMIT 1`;
      const f = rows[0];
      if (!f || !fs.existsSync(f.storage_path)) return res.status(404).json({ error: '原件不存在' });
      res.type(f.mime || MIME[path.extname(f.name).toLowerCase()] || 'application/octet-stream');
      res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`);
      return res.sendFile(path.resolve(f.storage_path));
    }
    res.type('text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(row.title + '.md')}`);
    res.send(row.content || '');
  }));

  app.get('/api/kb/doc', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const p = String(req.query.path || '');
    const row = await findEntry(p);
    if (!row) return res.json({ data: null });
    const files = await sql`SELECT id, name, mime, size, created_at FROM kb_entry_files WHERE entry_id = ${row.id} ORDER BY created_at`;
    res.json({ data: { ...toMeta(row), files } });
  }));

  app.get('/api/kb/docs', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_entries WHERE status <> 'deleted' ORDER BY updated_at DESC LIMIT 500`;
    res.json({ data: rows.map((r) => ({ ...toMeta(r), tags: r.tags || [] })) });
  }));

  app.get('/api/kb/taxonomy', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const tax = KB_TREE.filter((t) => t.id !== '10').map((t) => ({
      id: t.id, name: t.name, desc: t.desc, path: `main/${t.id}-${t.name}`,
      children: (t.children || []).map((c) => ({ id: c.id, name: c.name, path: `main/${t.id}-${t.name}/${c.id}-${c.name}` })),
    }));
    res.json({ data: tax, writable: isAdmin(req) });
  }));

  /* ---------------- 知识库管理员 Agent：上传即归档 ---------------- */
  const extractStoredText = (ext, buf) => {
    try {
      if (ext === '.md' || ext === '.markdown' || ext === '.txt' || ext === '.json' || ext === '.log' || ext === '.csv') return buf.toString('utf8').slice(0, 20000);
      if (ext === '.docx') return String(extractDocx(buf) || '');
      if (ext === '.xlsx' || ext === '.xlsm') return JSON.stringify(extractXlsx(buf) || []);
      if (ext === '.pptx') return JSON.stringify(extractPptx(buf) || []);
    } catch {}
    return '';
  };

  const knownEntityIn = async (hay) => {
    try {
      const [companies, projects] = await Promise.all([
        sql`SELECT name FROM companies WHERE name IS NOT NULL LIMIT 800`,
        sql`SELECT name FROM projects WHERE name IS NOT NULL LIMIT 800`,
      ]);
      const names = [...companies, ...projects].map((r) => String(r.name || '').trim()).filter((n) => n.length >= 2);
      return names.sort((a, b) => b.length - a.length).find((n) => hay.includes(n)) || '';
    } catch { return ''; }
  };

  const agentClassify = async ({ filename = '', note = '', text = '' }) => {
    const hay = `${filename}\n${note}\n${String(text).slice(0, 6000)}`;
    const scores = {};
    const hits = [];
    for (const r of KB_RULES) {
      if (r.re.test(hay)) {
        scores[r.cat] = (scores[r.cat] || 0) + 1;
        hits.push(r.cat);
      }
    }
    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    let category = best ? best[0] : '00';
    if (category === '10') category = '00';
    const tags = KB_TAG_WORDS.filter((w) => hay.includes(w));
    let entity = await knownEntityIn(hay);
    if (!entity) {
      const m = hay.match(/([\u4e00-\u9fa5A-Za-z0-9·]{2,24}(?:有限公司|股份有限公司|科技|智能|微电子|半导体|量子|生物|材料|能源))/);
      if (m) entity = m[1].replace(/^(这是|来自|关于|由|项目方|公司|标的)/, '');
    }
    const explicit = (String(note).match(/(?:子文件夹|文件夹|归入|归档到)[：:\s]*([^\n，。；;]{2,30})/) || [])[1];
    let folder = '';
    if (category === '07' || category === '08') folder = entity || (explicit || '').trim();
    else if (['01', '02', '03', '04', '05'].includes(category)) folder = (explicit || '').trim() || (tags[0] || '');
    folder = folder ? safeName(folder) : '';
    const matched = hits.length ? `命中 ${best[1]} 条归档规则（${catLabel(category)}）` : '未命中既有归档规则，先放入未归档区';
    const folderText = folder ? `，并为${category === '07' || category === '08' ? '项目' : '赛道'}创建子文件夹「${folder}」` : '';
    const reason = `${matched}${folderText}${entity ? `；识别到公司/项目「${entity}」` : ''}`;
    return {
      category,
      category_path: catLabel(category),
      folder,
      folder_path: folder ? `main/${catSegments(category).join('/')}/${folder}` : '',
      tags,
      confidence: best ? Math.min(0.94, 0.52 + best[1] * 0.13) : 0.35,
      reason,
    };
  };

  app.post('/api/kb/upload', auth, kbPerm('kb.upload'), kbUpload.single('file'), wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: '请选择需要上传的文件' });
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(originalName).toLowerCase();
    const title = String(req.body?.title || '').trim() || path.basename(originalName, ext);
    const note = String(req.body?.note || '').trim();
    const buf = fs.readFileSync(req.file.path);
    const text = extractStoredText(ext, buf);
    const placement = await agentClassify({ filename: originalName, note, text });
    const p = await entryPath(placement.category, title, null, placement.folder, ext || '.dat');
    const content = text || `# ${title}\n\n> 原件已上传，可在预览区查看或下载。\n\n${note ? `来源/背景：${note}` : ''}`;
    const row = (await sql`INSERT INTO kb_entries
      (path, title, category, folder, tags, source, note, content, content_text, doc_type, owner_id, owner_name, archived_at, archive_reason)
      VALUES (${p}, ${title}, ${placement.category}, ${placement.folder || null}, ${sql.json(placement.tags)}, '上传', ${note || null},
        ${content}, ${text || content}, ${ext ? ext.slice(1) : 'dat'}, ${req.user.id}, ${req.user.full_name}, now(), ${placement.reason}) RETURNING *`)[0];
    const stored = {
      name: originalName, mime: req.file.mimetype || MIME[ext] || 'application/octet-stream',
      size: req.file.size, path: req.file.path,
    };
    await sql`INSERT INTO kb_entry_files (entry_id, name, mime, size, storage_path, uploaded_by, uploaded_by_name)
      VALUES (${row.id}, ${stored.name}, ${stored.mime}, ${stored.size}, ${stored.path}, ${req.user.id}, ${req.user.full_name})`;
    res.status(201).json({
      data: toMeta(row), path: row.path,
      placement: { ...placement, path: p },
    });
  }));

  app.post('/api/kb/classify', auth, kbPerm('kb.upload'), wrap(async (req, res) => {
    const { title = '', filename = '', note = '' } = req.body || {};
    const placement = await agentClassify({ filename: `${title} ${filename}`, note });
    res.json({ data: placement });
  }));

  /* ---------------- 新建 / 编辑 / 删除 ---------------- */
  app.post('/api/kb/entries', auth, kbPerm('kb.upload'), wrap(async (req, res) => {
    const { title, category = '01', tags = [], content = '', note = '', source = '内部' } = req.body || {};
    if (!String(title || '').trim()) return res.status(400).json({ error: '请填写标题' });
    if (!flatCats().has(category) || category === '10') return res.status(400).json({ error: '分类不存在或不可直接写入回收站' });
    const p = await entryPath(category, title);
    const row = (await sql`INSERT INTO kb_entries (path, title, category, tags, source, note, content, content_text, owner_id, owner_name, archived_at)
      VALUES (${p}, ${String(title).trim()}, ${category}, ${sql.json(tags)}, ${source}, ${note},
        ${content}, ${content}, ${req.user.id}, ${req.user.full_name}, now()) RETURNING *`)[0];
    res.status(201).json({ data: toMeta(row), path: row.path });
  }));

  app.patch('/api/kb/entries/:id', auth, kbPerm('kb.edit'), wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_entries WHERE id = ${req.params.id}`;
    const row = rows[0];
    if (!row) return res.status(404).json({ error: '文档不存在' });
    const b = req.body || {};
    const title = b.title != null ? String(b.title).trim() || row.title : row.title;
    const category = b.category || row.category;
    const folder = b.folder != null ? String(b.folder).trim() : (row.folder || '');
    if (!flatCats().has(category) || category === '10') return res.status(400).json({ error: '分类不存在或不可直接写入回收站' });
    const ext = '.' + (row.doc_type || 'md');
    const moved = title !== row.title || category !== row.category || folder !== (row.folder || '');
    const p = moved ? await entryPath(category, title, row.id, folder, ext) : row.path;
    const content = b.content != null ? String(b.content) : row.content;
    const updated = (await sql`UPDATE kb_entries SET path = ${p}, title = ${title}, category = ${category}, folder = ${folder},
      tags = ${sql.json(b.tags != null ? b.tags : (row.tags || []))}, source = ${b.source != null ? b.source : row.source},
      note = ${b.note != null ? b.note : row.note}, archive_reason = ${b.archive_reason != null ? b.archive_reason : (row.archive_reason || null)},
      content = ${content}, content_text = ${content},
      version = ${Number(b.version || row.version) + (b.content != null && b.content !== row.content ? 1 : 0)},
      updated_at = now() WHERE id = ${row.id} RETURNING *`)[0];
    if (b.file_name) {
      const sourceExt = path.extname(row.path) || ('.' + (row.doc_type || 'md'));
      let nextName = safeName(b.file_name);
      if (path.extname(nextName).toLowerCase() !== sourceExt.toLowerCase()) {
        nextName = safeName(path.basename(nextName, path.extname(nextName)) + sourceExt);
      }
      const first = (await sql`SELECT id, name FROM kb_entry_files WHERE entry_id = ${row.id} ORDER BY created_at LIMIT 1`)[0];
      if (first) await sql`UPDATE kb_entry_files SET name = ${nextName} WHERE id = ${first.id}`;
    }
    res.json({ data: toMeta(updated), path: updated.path });
  }));

  app.delete('/api/kb/entries/:id', auth, kbPerm('kb.delete'), wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_entries WHERE id = ${req.params.id}`;
    const row = rows[0];
    if (!row) return res.status(404).json({ error: '文档不存在' });
    const reason = String(req.body?.reason || req.query.reason || '').trim();
    if (!reason) return res.status(400).json({ error: '请填写删除理由' });
    if (req.query.purge === '1') {
      const files = await sql`SELECT storage_path FROM kb_entry_files WHERE entry_id = ${row.id}`;
      for (const f of files) { try { fs.unlinkSync(f.storage_path); } catch {} }
      await sql`DELETE FROM kb_entries WHERE id = ${row.id}`;
      return res.json({ ok: true, purged: true });
    }
    await sql`UPDATE kb_entries SET status = 'pending_delete', deletion_reason = ${reason},
      deleted_at = now(), deleted_by_name = ${req.user.full_name || req.user.username || ''}, updated_at = now()
      WHERE id = ${row.id}`;
    res.json({ ok: true, status: 'pending_delete', reason });
  }));

  app.post('/api/kb/docs/:id/status', auth, kbAdminOnly, wrap(async (req, res) => {
    const { status, superseded_by = null } = req.body || {};
    if (!['active', 'superseded', 'archived', 'pending_delete'].includes(status)) return res.status(400).json({ error: '状态无效' });
    const rows = await sql`UPDATE kb_entries SET status = ${status}, superseded_by = ${superseded_by}, updated_at = now()
      WHERE id = ${req.params.id} RETURNING *`;
    if (!rows[0]) return res.status(404).json({ error: '文档不存在' });
    res.json({ ok: true, status });
  }));

  // 兼容旧前端：改分类 / 归档（按 id 更新，不再移动任何本地文件）
  app.post('/api/kb/docs/archive', auth, kbAdminOnly, wrap(async (req, res) => {
    const b = req.body || {};
    const id = b.id || b.doc_id;
    if (!id) return res.status(400).json({ error: '缺少文档 id' });
    const rows = await sql`SELECT * FROM kb_entries WHERE id = ${id}`;
    const row = rows[0];
    if (!row) return res.status(404).json({ error: '文档不存在' });
    if (row.owner_id && row.owner_id !== req.user.id && !isAdmin(req)) return res.status(403).json({ error: '无权修改' });
    const category = b.category || row.category;
    const folder = b.folder != null ? String(b.folder).trim() : (row.folder || '');
    if (!flatCats().has(category) || category === '10') return res.status(400).json({ error: '分类不存在或不可直接写入回收站' });
    const title = b.title || row.title;
    const p = await entryPath(category, title, row.id, folder, '.' + (row.doc_type || 'md'));
    const updated = (await sql`UPDATE kb_entries SET path = ${p}, title = ${title}, category = ${category}, folder = ${folder},
      tags = ${sql.json(b.tags || row.tags || [])}, note = ${b.note != null ? b.note : row.note}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`)[0];
    res.json({ data: toMeta(updated), moved_to: updated.path });
  }));

  /* ---------------- 附件 ---------------- */
  app.post('/api/kb/entries/:id/files', auth, kbPerm('kb.upload'), kbUpload.single('file'), wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: '请选择文件' });
    const rows = await sql`SELECT * FROM kb_entries WHERE id = ${req.params.id}`;
    if (!rows[0]) return res.status(404).json({ error: '文档不存在' });
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const row = (await sql`INSERT INTO kb_entry_files (entry_id, name, mime, size, storage_path, uploaded_by, uploaded_by_name)
      VALUES (${req.params.id}, ${name}, ${req.file.mimetype}, ${req.file.size}, ${req.file.path}, ${req.user.id}, ${req.user.full_name}) RETURNING *`)[0];
    res.status(201).json({ data: { id: row.id, name: row.name, mime: row.mime, size: Number(row.size) } });
  }));

  app.delete('/api/kb/entries/:id/files/:fid', auth, kbPerm('kb.delete'), wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_entry_files WHERE id = ${req.params.fid} AND entry_id = ${req.params.id}`;
    if (!rows[0]) return res.status(404).json({ error: '附件不存在' });
    try { fs.unlinkSync(rows[0].storage_path); } catch {}
    await sql`DELETE FROM kb_entry_files WHERE id = ${req.params.fid}`;
    res.json({ ok: true });
  }));

  /* ---------------- 归档申请 ---------------- */
  app.post('/api/kb/submissions', auth, kbAdminOnly, rawUpload.single('file'), wrap(async (req, res) => {
    const { title, note = '', tags = '', category = '' } = req.body || {};
    const file = req.file;
    const fileName = file ? Buffer.from(file.originalname, 'latin1').toString('utf8') : '';
    if (!file && !title) return res.status(400).json({ error: '请上传文件或至少填写标题' });
    const hay = `${title || fileName} ${note}`;
    const scores = {};
    for (const r of KB_RULES) if (r.re.test(hay)) scores[r.cat] = (scores[r.cat] || 0) + 1;
    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    const advice = { category: best ? best[0] : '01', category_path: catLabel(best ? best[0] : '01'), tags: KB_TAG_WORDS.filter((w) => hay.includes(w)), confidence: best ? Math.min(0.92, 0.52 + best[1] * 0.14) : 0.38 };
    const row = (await sql`INSERT INTO kb_submissions (title, file_name, file_url, category, tags, note, submitter, submitter_name, agent_advice)
      VALUES (${title || path.basename(fileName, path.extname(fileName))}, ${file ? fileName : null}, ${file ? '/uploads/' + file.filename : null},
        ${category || advice.category}, ${sql.json(String(tags).split(/[,，]/).map((s) => s.trim()).filter(Boolean))},
        ${note}, ${req.user.id}, ${req.user.full_name}, ${sql.json(advice)}) RETURNING *`)[0];
    res.status(201).json({ data: row, advice });
  }));

  app.get('/api/kb/submissions', auth, wrap(async (req, res) => {
    const status = req.query.status || '';
    const rows = status
      ? await sql`SELECT * FROM kb_submissions WHERE status = ${status} ORDER BY created_at DESC LIMIT 100`
      : await sql`SELECT * FROM kb_submissions ORDER BY created_at DESC LIMIT 100`;
    res.json({ data: rows, is_admin: isAdmin(req) });
  }));

  app.post('/api/kb/submissions/:id/approve', auth, kbAdminOnly, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_submissions WHERE id = ${req.params.id}`;
    const sub = rows[0];
    if (!sub) return res.status(404).json({ error: '申请不存在' });
    if (sub.status !== 'pending') return res.status(400).json({ error: '该申请已处理' });
    const category = req.body?.category || sub.category || '01';
    if (!flatCats().has(category) || category === '10') return res.status(400).json({ error: '分类不存在或不可直接写入回收站' });
    const title = String(req.body?.title || sub.title).trim();
    const p = await entryPath(category, title);
    let content = '';
    let attachment = null;
    if (sub.file_url) {
      const src = path.join(uploadDir, path.basename(sub.file_url));
      if (!fs.existsSync(src)) return res.status(400).json({ error: '原文件已不存在' });
      const ext = path.extname(sub.file_name || src).toLowerCase();
      let extracted = '';
      try {
        const buf = fs.readFileSync(src);
        if (ext === '.md' || ext === '.txt') extracted = buf.toString('utf8');
        else if (ext === '.docx') extracted = extractDocx(buf);
        else if (ext === '.xlsx' || ext === '.xlsm') extracted = JSON.stringify(extractXlsx(buf));
        else if (ext === '.pptx') extracted = JSON.stringify(extractPptx(buf));
      } catch {}
      const storedName = `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
      const storedPath = path.join(fileDir, storedName);
      fs.copyFileSync(src, storedPath);
      attachment = { name: sub.file_name || path.basename(src), path: storedPath, mime: MIME[ext] || 'application/octet-stream', size: fs.statSync(storedPath).size, extracted };
      content = extracted ? `# ${title}\n\n${extracted}` : `# ${title}\n\n> 原件以附件形式保存，可在信息面板下载查看。`;
    } else {
      content = `# ${title}\n\n${sub.note || ''}`;
    }
    const entry = (await sql`INSERT INTO kb_entries (path, title, category, tags, source, note, content, content_text, owner_id, owner_name)
      VALUES (${p}, ${title}, ${category}, ${sql.json((sub.tags || []).length ? sub.tags : [])}, '外部', ${sub.note || null},
        ${content}, ${content}, ${sub.submitter}, ${sub.submitter_name}) RETURNING *`)[0];
    if (attachment) {
      const stored = path.relative(dataDir, attachment.path).split(path.sep).join('/');
      await sql`INSERT INTO kb_entry_files (entry_id, name, mime, size, storage_path, uploaded_by, uploaded_by_name)
        VALUES (${entry.id}, ${attachment.name}, ${attachment.mime}, ${attachment.size}, ${path.join(dataDir, stored)},
          ${sub.submitter}, ${sub.submitter_name})`;
    }
    await sql`UPDATE kb_submissions SET status = 'approved', decided_at = now(), decided_by = ${req.user.full_name}, target_path = ${p}, category = ${category} WHERE id = ${sub.id}`;
    res.json({ data: toMeta(entry), moved_to: p });
  }));

  app.post('/api/kb/submissions/:id/reject', auth, kbAdminOnly, wrap(async (req, res) => {
    await sql`UPDATE kb_submissions SET status = 'rejected', decided_at = now(), decided_by = ${req.user.full_name} WHERE id = ${req.params.id}`;
    res.json({ ok: true });
  }));

  /* ---------------- 检索 / 更迭 ---------------- */
  app.get('/api/kb/search', auth, kbPerm('kb.view'), wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ data: [] });
    const like = '%' + q + '%';
    const rows = await sql`SELECT id, path, title, category, tags, note, content, status, archived_at, owner_name, updated_at
      FROM kb_entries WHERE status <> 'deleted' AND (title ILIKE ${like} OR content ILIKE ${like} OR note ILIKE ${like} OR tags::text ILIKE ${like})
      ORDER BY updated_at DESC LIMIT 40`;
    const data = rows.map((r) => {
      const content = r.content || '';
      const idx = content.toLowerCase().indexOf(q.toLowerCase());
      const snippet = idx >= 0 ? content.slice(Math.max(0, idx - 40), idx + q.length + 80).replace(/\s+/g, ' ') : (r.note || '');
      return { ...toMeta(r), tags: r.tags || [], snippet, hit: idx >= 0 ? 'content' : 'meta' };
    });
    res.json({ data });
  }));

  app.get('/api/kb/stale', auth, wrap(async (req, res) => {
    const stale = await sql`SELECT * FROM kb_entries WHERE status IN ('superseded','pending_delete') ORDER BY updated_at DESC LIMIT 100`;
    const dup = await sql`SELECT lower(regexp_replace(title, '\\s|（.*?）|\\(.*?\\)|v[0-9.]+', '', 'g')) AS norm, array_agg(id) AS ids, count(*)::int AS n
      FROM kb_entries WHERE status <> 'deleted' GROUP BY 1 HAVING count(*) > 1 ORDER BY n DESC LIMIT 20`;
    res.json({ data: { stale: stale.map((r) => ({ ...toMeta(r), tags: r.tags || [] })), duplicates: dup } });
  }));

  app.get('/api/kb/submissions/:id/file', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM kb_submissions WHERE id = ${req.params.id}`;
    if (!rows[0] || !rows[0].file_url) return res.status(404).json({ error: '文件不存在' });
    const abs = path.join(uploadDir, path.basename(rows[0].file_url));
    if (!fs.existsSync(abs)) return res.status(404).json({ error: '文件不存在' });
    res.download(abs, rows[0].file_name || path.basename(abs));
  }));

  return { KB_TREE, catLabel };
}

export default registerKb;
