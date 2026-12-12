import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/* PDF 预览：将每页渲染成图片，并返回绝对定位的文本行。
 * 前端用透明文本层叠在图片上，因此可以像普通文本一样划选引用。 */
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pdf-preview.py');

export function extractPdfPages(filePath, uploadDir, opts = {}) {
  const bytes = fs.readFileSync(filePath);
  const hash = crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 16);
  const subdir = String(opts.subdir || 'pdf-preview').replace(/^\/+|\/+$/g, '');
  const publicBase = String(opts.publicPath || '/uploads/pdf-preview').replace(/\/+$/, '');
  const outDir = path.join(uploadDir, subdir);
  fs.mkdirSync(outDir, { recursive: true });
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const result = spawnSync(python, ['-W', 'ignore', SCRIPT, filePath, outDir, hash], {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
    timeout: 30000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'PDF 解析失败').trim().slice(0, 300));
  let parsed;
  try {
    parsed = JSON.parse(String(result.stdout || ''));
  } catch {
    throw new Error('PDF 解析结果格式异常');
  }
  const pages = (parsed.pages || []).map((p) => ({
    ...p,
    image: p.image ? `${publicBase}/${path.basename(p.image)}` : '',
  }));
  return { page_count: parsed.page_count || pages.length, pages };
}
