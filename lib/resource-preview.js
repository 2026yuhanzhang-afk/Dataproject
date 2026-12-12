import fs from 'node:fs';
import path from 'node:path';
import { extractPdfPages } from './pdf-preview.js';

/* 将本地上传文件转换成可在协同窗口内查看的正文/表格数据。
 * 只读取调用方给出的文件路径，路径由各业务模块自行做归属校验。 */

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg']);

export function previewFileAt(filePath, opts = {}) {
  const abs = path.resolve(filePath);
  const fileName = String(opts.fileName || path.basename(abs));
  const raw = String(opts.url || '');
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return { kind: 'none', error: '文件不存在或已被清理', url: raw, file_name: fileName };
  }
  const ext = (path.extname(fileName) || path.extname(abs)).toLowerCase();
  const size = fs.statSync(abs).size;
  const base = { url: raw, file_name: fileName, size, ext: ext || '' };
  if (size > 20 * 1024 * 1024) {
    return { ...base, kind: 'other', error: '文件超过 20MB，建议下载后查看' };
  }
  try {
    if (IMAGE_EXT.has(ext)) return { ...base, kind: 'image' };
    if (ext === '.pdf') {
      if (opts.pdfPages === false) return { ...base, kind: 'pdf', pages: [] };
      try {
        const pdf = extractPdfPages(abs, opts.previewDir || path.dirname(abs), {
          subdir: opts.pdfPreviewSubdir,
          publicPath: opts.pdfPublicPath,
        });
        return { ...base, kind: 'pdf', ...pdf };
      } catch (err) {
        return { ...base, kind: 'pdf', pages: [], pdf_error: err.message || 'PDF 文字层解析失败' };
      }
    }
    if (ext === '.md' || ext === '.markdown') {
      return { ...base, kind: 'md', text: fs.readFileSync(abs, 'utf8') };
    }
    if (['.txt', '.json', '.xml', '.log', '.csv', '.tsv', '.yaml', '.yml'].includes(ext)) {
      return { ...base, kind: 'text', text: fs.readFileSync(abs, 'utf8') };
    }
    if (ext === '.docx') {
      return { ...base, kind: 'docx' };
    }
    if (ext === '.xlsx' || ext === '.xls') {
      return { ...base, kind: 'xlsx' };
    }
    if (ext === '.pptx') {
      return { ...base, kind: 'pptx' };
    }
    return { ...base, kind: 'other' };
  } catch (err) {
    return { ...base, kind: 'other', error: err.message || '文件解析失败' };
  }
}

export function previewUploadedFile(fileUrl, uploadDir) {
  const raw = String(fileUrl || '').trim();
  if (!raw) return { kind: 'none', error: '文件地址为空' };
  const clean = raw.split('?')[0];
  if (!clean.startsWith('/uploads/')) {
    return { kind: 'link', url: raw, note: '该文件不在本地上传目录中' };
  }
  const fileName = path.basename(clean);
  const root = path.resolve(uploadDir);
  const filePath = path.resolve(root, fileName);
  if (!filePath.startsWith(root + path.sep)) {
    return { kind: 'none', error: '文件路径非法' };
  }
  return previewFileAt(filePath, { url: raw, fileName, previewDir: root });
}
