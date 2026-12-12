import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/* 将资源池中的上传文件归档为公共知识库文档。
 * 只复制文件到 data/kb-files，不读取或写入任何用户本地知识库目录。 */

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

const safeName = (value) => String(value || '未命名')
  .replace(/[\\/:*?"<>|]/g, '-')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 120) || '未命名';

const uniquePath = async (sql, title) => {
  const base = `main/07-项目文档（保密）/${safeName(title)}.md`;
  let candidate = base;
  let index = 2;
  while (true) {
    const rows = await sql`SELECT id FROM kb_entries WHERE path = ${candidate}`;
    if (!rows.length) return candidate;
    candidate = `main/07-项目文档（保密）/${safeName(title)}-${index}.md`;
    index += 1;
  }
};

const extractContent = (buffer, ext, extractors) => {
  try {
    if (ext === '.md' || ext === '.txt') return buffer.toString('utf8');
    if (ext === '.docx' && extractors.extractDocx) return extractors.extractDocx(buffer);
    if ((ext === '.xlsx' || ext === '.xlsm') && extractors.extractXlsx) {
      return JSON.stringify(extractors.extractXlsx(buffer));
    }
    if (ext === '.pptx' && extractors.extractPptx) return JSON.stringify(extractors.extractPptx(buffer));
  } catch {}
  return '';
};

export async function archiveResourceToKb({ sql, uploadDir, dataDir, resource, extractDocx, extractXlsx, extractPptx, note = '' }) {
  if (resource.kb_path) return { path: resource.kb_path, created: false };
  const sourceUrl = String(resource.file_url || '');
  if (!sourceUrl) throw Object.assign(new Error('该文件没有可归档的原件'), { status: 400 });

  const fileName = String(resource.file_name || path.basename(sourceUrl) || '文档');
  const ext = path.extname(fileName || sourceUrl).toLowerCase();
  const sourcePath = path.join(uploadDir, path.basename(sourceUrl));
  if (!fs.existsSync(sourcePath)) throw Object.assign(new Error('原文件不存在，无法归档到知识库'), { status: 400 });

  const sourceBuffer = fs.readFileSync(sourcePath);
  const title = path.basename(String(resource.title || fileName).trim(), ext).trim() || path.basename(fileName, ext);
  const kbPath = await uniquePath(sql, title);
  const kbFileDir = path.join(dataDir, 'kb-files');
  fs.mkdirSync(kbFileDir, { recursive: true });
  const storedName = `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`;
  const storedPath = path.join(kbFileDir, storedName);
  fs.copyFileSync(sourcePath, storedPath);

  const extracted = extractContent(sourceBuffer, ext, { extractDocx, extractXlsx, extractPptx });
  const content = extracted
    ? `# ${title}\n\n${extracted}`
    : `# ${title}\n\n> 原件以附件形式保存，可在信息面板下载查看。`;
  const entry = (await sql`INSERT INTO kb_entries
    (path, title, category, tags, source, note, content, content_text, owner_id, owner_name, archived_at)
    VALUES (${kbPath}, ${title}, '07', ${sql.json([])}, '内部', ${note || '由资源池归档'},
      ${content}, ${content}, ${resource.uploaded_by || null}, ${resource.uploaded_by_name || '资源池'}, now())
    RETURNING *`)[0];

  const size = fs.statSync(storedPath).size;
  await sql`INSERT INTO kb_entry_files (entry_id, name, mime, size, storage_path, uploaded_by, uploaded_by_name)
    VALUES (${entry.id}, ${fileName}, ${MIME[ext] || 'application/octet-stream'}, ${size}, ${storedPath},
      ${resource.uploaded_by || null}, ${resource.uploaded_by_name || '资源池'})`;

  return { path: kbPath, created: true, entry_id: entry.id };
}
