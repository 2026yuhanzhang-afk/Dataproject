// 团队知识库 · 目录管理（v114，ADR-27）
// 一级目录 = 知识库（首页卡片，显示最近文件），下面可多级建子文件夹、上传文件，带面包屑。
// 文件仍存在 kb_entries / kb_entry_files（与旧知识库、项目协同“归档到知识库”、Agent 检索共用），只是多了 folder_id。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { extractFileText } from './file-text.js';

const INBOX = '知识中转站';
// 旧文档 / 未指定目录的文档自动归入的规则（按标题、旧分类判断），没命中进知识中转站
const PLACE_RULES = [
  { lib: '02 标准模板库', re: /(模板|template|范本|样例|填报说明)/i },
  { lib: '05 复盘经验库', re: /(复盘|经验|总结|教训|使用手册|操作手册|部署手册|账号清单|会议工具)/i },
  { lib: '04 典型案例库', re: /(案例|case|demo|演示|最佳实践|标杆)/i },
  { lib: '01 交付方法论', re: /(方法论|交付规范|阶段规范|总则|培训|实施方法|项目治理)/i },
  { lib: '数据治理', re: /(数据治理|数据标准|数据质量|元数据|主数据|数据安全|数据资产|指标体系|数据模型|dcmm)/i },
  { lib: '03 业务线资产库', re: /(产品|指南|手册|mcp|接口|中台|白皮书|建模)/i },
];
export function placeByTitle(title, category = '') {
  if (String(category) === '09') return '02 标准模板库';
  const hit = PLACE_RULES.find((r) => r.re.test(String(title || '')));
  return hit ? hit.lib : INBOX;
}

const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
const MIME = {
  '.pdf': 'application/pdf', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4',
};

export default function registerKbLibs(app, { sql, auth, wrap, dataDir, extractDocx, extractXlsx, extractPptx }) {
  const fileDir = path.join(dataDir, 'kb-files');
  fs.mkdirSync(fileDir, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, fileDir),
      filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(Buffer.from(file.originalname, 'latin1').toString('utf8')) || ''}`),
    }),
    limits: { fileSize: 100 * 1024 * 1024 },
  });

  const isAdmin = (req) => req.user && req.user.role === 'super_admin';
  const can = (req, key) => Boolean(req.user && (isAdmin(req) || (req.user.permissions && req.user.permissions[key])));
  const need = (key, label) => (req, res, next) => (can(req, key) ? next() : res.status(403).json({ error: `当前账号无「${label}」权限` }));
  const canView = need('kb.view', '查看知识库');
  const canUpload = need('kb.upload', '上传知识');
  const canEdit = need('kb.edit', '编辑知识库');
  const httpErr = (res, code, msg) => res.status(code).json({ error: msg });

  const folderById = async (id) => (id && /^[0-9a-f-]{36}$/i.test(id) ? (await sql`SELECT * FROM kb_folders WHERE id = ${id}`)[0] : null);
  const chainOf = async (id) => sql`
    WITH RECURSIVE c AS (
      SELECT id, parent_id, name, 0 AS depth FROM kb_folders WHERE id = ${id}
      UNION ALL SELECT f.id, f.parent_id, f.name, c.depth + 1 FROM kb_folders f JOIN c ON f.id = c.parent_id)
    SELECT id, name FROM c ORDER BY depth DESC`;
  const fileMeta = (r) => ({
    id: r.id, title: r.title, path: r.path, ext: `.${r.doc_type || 'md'}`, folder_id: r.folder_id,
    size: r.file_size != null ? Number(r.file_size) : null, owner_name: r.owner_name || '', updated_at: r.updated_at, file_id: r.file_id || null,
  });

  // 未放进目录的文档按规则归位（旧知识库文档、协同“归档到知识库”、旧接口上传的文档）
  let placing = null;
  async function placeLoose() {
    if (placing) return placing;
    placing = (async () => {
      const libs = await sql`SELECT id, name FROM kb_folders WHERE parent_id IS NULL`;
      const byName = new Map(libs.map((l) => [l.name, l.id]));
      if (!byName.has(INBOX)) return 0;
      const loose = await sql`SELECT id, title, category FROM kb_entries WHERE folder_id IS NULL AND status NOT IN ('deleted', 'pending_delete') LIMIT 2000`;
      for (const e of loose) {
        const target = byName.get(placeByTitle(e.title, e.category)) || byName.get(INBOX);
        await sql`UPDATE kb_entries SET folder_id = ${target} WHERE id = ${e.id} AND folder_id IS NULL`;
      }
      return loose.length;
    })().finally(() => { placing = null; });
    return placing;
  }

  const uniquePath = async (chain, title, ext) => {
    const dir = ['lib', ...chain.map((c) => safeName(c.name) || '未命名')].join('/');
    const base = safeName(title) || '未命名';
    for (let i = 1; ; i += 1) {
      const p = `${dir}/${base}${i > 1 ? `-${i}` : ''}${ext}`;
      if (!(await sql`SELECT 1 FROM kb_entries WHERE path = ${p}`).length) return p;
    }
  };

  /* ---------------- 首页：知识库卡片 + 最近文件 ---------------- */
  app.get('/api/kb/libs', auth, canView, wrap(async (req, res) => {
    await placeLoose();
    const libs = await sql`SELECT id, name, icon, color, description, sort, is_default, created_at FROM kb_folders WHERE parent_id IS NULL ORDER BY sort, created_at`;
    const recent = await sql`
      WITH RECURSIVE t AS (
        SELECT id, id AS root FROM kb_folders WHERE parent_id IS NULL
        UNION ALL SELECT f.id, t.root FROM kb_folders f JOIN t ON f.parent_id = t.id),
      e AS (
        SELECT t.root, k.id, k.title, k.path, k.doc_type, k.updated_at,
          row_number() OVER (PARTITION BY t.root ORDER BY k.updated_at DESC) AS rn,
          count(*) OVER (PARTITION BY t.root) AS total
        FROM kb_entries k JOIN t ON t.id = k.folder_id WHERE k.status NOT IN ('deleted', 'pending_delete'))
      SELECT * FROM e WHERE rn <= 4 ORDER BY root, rn`;
    const by = new Map();
    for (const r of recent) {
      if (!by.has(r.root)) by.set(r.root, { total: Number(r.total), files: [] });
      by.get(r.root).files.push({ id: r.id, title: r.title, path: r.path, ext: `.${r.doc_type || 'md'}`, updated_at: r.updated_at });
    }
    res.json({
      data: libs.map((l) => ({ ...l, total: by.get(l.id)?.total || 0, recent: by.get(l.id)?.files || [] })),
      can: { upload: can(req, 'kb.upload'), edit: can(req, 'kb.edit'), download: can(req, 'kb.download') && can(req, 'kb.view'), delete: can(req, 'kb.delete') },
    });
  }));

  app.post('/api/kb/libs', auth, canEdit, wrap(async (req, res) => {
    const name = safeName(req.body?.name);
    if (!name) return httpErr(res, 400, '请填写知识库名称');
    if ((await sql`SELECT 1 FROM kb_folders WHERE parent_id IS NULL AND name = ${name}`).length) return httpErr(res, 409, '已有同名知识库');
    const [{ n }] = await sql`SELECT coalesce(max(sort), 0)::int + 1 AS n FROM kb_folders WHERE parent_id IS NULL`;
    const icons = ['book', 'asset', 'case', 'review', 'template', 'method', 'dg'];
    const colors = ['blue', 'green', 'amber', 'orange', 'violet', 'sky', 'purple'];
    const [row] = await sql`INSERT INTO kb_folders (name, icon, color, description, sort, created_by, created_by_name)
      VALUES (${name}, ${icons[n % icons.length]}, ${colors[n % colors.length]}, ${String(req.body?.description || '').slice(0, 200)}, ${n}, ${req.user.id}, ${req.user.full_name})
      RETURNING *`;
    res.status(201).json({ data: row });
  }));

  /* ---------------- 进入某个目录 ---------------- */
  app.get('/api/kb/folders/:id', auth, canView, wrap(async (req, res) => {
    const folder = await folderById(req.params.id);
    if (!folder) return httpErr(res, 404, '目录不存在');
    const [chain, subs, files] = await Promise.all([
      chainOf(folder.id),
      sql`SELECT f.id, f.name, f.is_default, f.updated_at,
            (SELECT count(*)::int FROM kb_folders c WHERE c.parent_id = f.id) AS folders,
            (SELECT count(*)::int FROM kb_entries e WHERE e.folder_id = f.id AND e.status NOT IN ('deleted', 'pending_delete')) AS files
          FROM kb_folders f WHERE f.parent_id = ${folder.id} ORDER BY f.sort, f.name`,
      sql`SELECT e.id, e.title, e.path, e.doc_type, e.folder_id, e.owner_name, e.updated_at,
            (SELECT size FROM kb_entry_files x WHERE x.entry_id = e.id ORDER BY created_at LIMIT 1) AS file_size,
            (SELECT id FROM kb_entry_files x WHERE x.entry_id = e.id ORDER BY created_at LIMIT 1) AS file_id
          FROM kb_entries e WHERE e.folder_id = ${folder.id} AND e.status NOT IN ('deleted', 'pending_delete')
          ORDER BY e.updated_at DESC`,
    ]);
    res.json({ data: { folder, chain, folders: subs, files: files.map(fileMeta) } });
  }));

  app.post('/api/kb/folders/:id/folders', auth, canUpload, wrap(async (req, res) => {
    const parent = await folderById(req.params.id);
    if (!parent) return httpErr(res, 404, '目录不存在');
    const name = safeName(req.body?.name);
    if (!name) return httpErr(res, 400, '请填写文件夹名称');
    if ((await sql`SELECT 1 FROM kb_folders WHERE parent_id = ${parent.id} AND name = ${name}`).length) return httpErr(res, 409, '这一层已有同名文件夹');
    const [row] = await sql`INSERT INTO kb_folders (parent_id, name, created_by, created_by_name)
      VALUES (${parent.id}, ${name}, ${req.user.id}, ${req.user.full_name}) RETURNING *`;
    res.status(201).json({ data: row });
  }));

  app.patch('/api/kb/folders/:id', auth, canEdit, wrap(async (req, res) => {
    const f = await folderById(req.params.id);
    if (!f) return httpErr(res, 404, '目录不存在');
    if (f.is_default) return httpErr(res, 400, '默认知识库不能改名');
    const name = safeName(req.body?.name);
    if (!name) return httpErr(res, 400, '请填写名称');
    const dup = f.parent_id
      ? await sql`SELECT 1 FROM kb_folders WHERE parent_id = ${f.parent_id} AND name = ${name} AND id <> ${f.id}`
      : await sql`SELECT 1 FROM kb_folders WHERE parent_id IS NULL AND name = ${name} AND id <> ${f.id}`;
    if (dup.length) return httpErr(res, 409, '这一层已有同名文件夹');
    const [row] = await sql`UPDATE kb_folders SET name = ${name}, updated_at = now() WHERE id = ${f.id} RETURNING *`;
    res.json({ data: row });
  }));

  app.delete('/api/kb/folders/:id', auth, canEdit, wrap(async (req, res) => {
    const f = await folderById(req.params.id);
    if (!f) return httpErr(res, 404, '目录不存在');
    if (f.is_default) return httpErr(res, 400, '默认知识库不能删除');
    const [{ n }] = await sql`
      WITH RECURSIVE t AS (SELECT id FROM kb_folders WHERE id = ${f.id} UNION ALL SELECT c.id FROM kb_folders c JOIN t ON c.parent_id = t.id)
      SELECT count(*)::int AS n FROM kb_entries WHERE folder_id IN (SELECT id FROM t) AND status NOT IN ('deleted', 'pending_delete')`;
    if (n) return httpErr(res, 400, `文件夹里还有 ${n} 个文件，请先移走或删除`);
    await sql`DELETE FROM kb_folders WHERE id = ${f.id}`;
    res.json({ ok: true });
  }));

  // 全部目录（移动文件时选目标）
  app.get('/api/kb/folders', auth, canView, wrap(async (req, res) => {
    const rows = await sql`
      WITH RECURSIVE t AS (
        SELECT id, parent_id, name, sort, ARRAY[sort::text || name] AS key, name::text AS label, 0 AS depth FROM kb_folders WHERE parent_id IS NULL
        UNION ALL SELECT f.id, f.parent_id, f.name, f.sort, t.key || (f.sort::text || f.name), t.label || ' / ' || f.name, t.depth + 1
        FROM kb_folders f JOIN t ON f.parent_id = t.id)
      SELECT id, parent_id, name, label, depth FROM t ORDER BY key`;
    res.json({ data: rows });
  }));

  /* ---------------- 上传 / 移动 ---------------- */
  app.post('/api/kb/folders/:id/upload', auth, canUpload, upload.single('file'), wrap(async (req, res) => {
    const folder = await folderById(req.params.id);
    if (!req.file) return httpErr(res, 400, '请选择要上传的文件');
    if (!folder) { try { fs.unlinkSync(req.file.path); } catch {} return httpErr(res, 404, '目录不存在'); }
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(originalName).toLowerCase();
    const title = path.basename(originalName, ext).trim() || '未命名';
    // 正文存可检索文字（Agent 知识检索、站内搜索用）；Office 预览仍按原件渲染
    let content = '';
    try {
      const buf = ['.docx', '.xlsx', '.xlsm', '.pptx'].includes(ext) ? fs.readFileSync(req.file.path) : null;
      if (ext === '.docx') content = String(extractDocx(buf) || '');
      else if (ext === '.xlsx' || ext === '.xlsm') content = JSON.stringify(extractXlsx(buf) || []);
      else if (ext === '.pptx') content = JSON.stringify(extractPptx(buf) || []);
      else {
        const r = await extractFileText(req.file.path, originalName, { maxChars: 200000 });
        if (r.ok) content = r.text;
      }
    } catch { content = ''; }
    const text = content || `# ${title}\n\n> 原件已上传，可在预览区查看或下载。`;
    const chain = await chainOf(folder.id);
    const p = await uniquePath(chain, title, ext || '.dat');
    const [row] = await sql`INSERT INTO kb_entries
      (path, title, category, folder_id, tags, source, content, content_text, doc_type, owner_id, owner_name, archived_at, archive_reason)
      VALUES (${p}, ${title}, '00', ${folder.id}, ${sql.json([])}, '上传', ${text}, ${text}, ${ext ? ext.slice(1) : 'dat'},
        ${req.user.id}, ${req.user.full_name}, now(), ${`上传到「${chain.map((c) => c.name).join(' / ')}」`}) RETURNING *`;
    const [f] = await sql`INSERT INTO kb_entry_files (entry_id, name, mime, size, storage_path, uploaded_by, uploaded_by_name)
      VALUES (${row.id}, ${originalName}, ${req.file.mimetype || MIME[ext] || 'application/octet-stream'}, ${req.file.size}, ${req.file.path}, ${req.user.id}, ${req.user.full_name})
      RETURNING id, size`;
    res.status(201).json({ data: fileMeta({ ...row, file_size: f.size, file_id: f.id }) });
  }));

  app.patch('/api/kb/entries/:id/folder', auth, canUpload, wrap(async (req, res) => {
    const [e] = await sql`SELECT id, title, doc_type, owner_id FROM kb_entries WHERE id = ${req.params.id}`;
    if (!e) return httpErr(res, 404, '文件不存在');
    if (e.owner_id !== req.user.id && !can(req, 'kb.edit')) return httpErr(res, 403, '只能移动自己上传的文件');
    const folder = await folderById(req.body?.folder_id);
    if (!folder) return httpErr(res, 400, '目标目录不存在');
    const p = await uniquePath(await chainOf(folder.id), e.title, `.${e.doc_type || 'md'}`);
    const [row] = await sql`UPDATE kb_entries SET folder_id = ${folder.id}, path = ${p}, updated_at = now() WHERE id = ${e.id} RETURNING *`;
    res.json({ data: fileMeta(row) });
  }));

  /* ---------------- 搜索 ---------------- */
  app.get('/api/kb/libs/search', auth, canView, wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 60);
    if (!q) return res.json({ data: { folders: [], files: [] } });
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const [folders, files] = await Promise.all([
      sql`SELECT id, name, parent_id FROM kb_folders WHERE name ILIKE ${like} ORDER BY name LIMIT 30`,
      sql`SELECT e.id, e.title, e.path, e.doc_type, e.folder_id, e.owner_name, e.updated_at, f.name AS folder_name
          FROM kb_entries e LEFT JOIN kb_folders f ON f.id = e.folder_id
          WHERE e.status NOT IN ('deleted', 'pending_delete') AND (e.title ILIKE ${like} OR e.content_text ILIKE ${like})
          ORDER BY (e.title ILIKE ${like}) DESC, e.updated_at DESC LIMIT 60`,
    ]);
    res.json({ data: { folders, files: files.map((r) => ({ ...fileMeta(r), folder_name: r.folder_name || '' })) } });
  }));
}
