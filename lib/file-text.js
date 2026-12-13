// 从上传文件里提取纯文本，供 Agent 针对文件内容对话（项目协同的聊天附件）。
// 支持 PDF（PyMuPDF，回落 pdftotext）、Word（docx）、Excel（xlsx/xls/csv）、PPT（pptx）、文本/Markdown/JSON。
// 结果按“路径 + 修改时间”缓存在内存里，同一文件反复被问不会重复解析。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { extractDocx, extractXlsx, extractPptx } from './kb-extract.js';

const cache = new Map();
const MAX_CACHE = 200;

const PDF_PY = [
  'import sys, json',
  'try:',
  '    import pymupdf as fitz',
  'except ImportError:',
  '    import fitz',
  'doc = fitz.open(sys.argv[1])',
  'out = []',
  'for i, p in enumerate(doc):',
  '    if i >= 300: break',
  '    out.append(p.get_text("text"))',
  'sys.stdout.write(json.dumps({"pages": out, "count": len(doc)}, ensure_ascii=False))',
].join('\n');

function pdfText(abs) {
  const python = process.env.PYTHON || 'python3';
  const r = spawnSync(python, ['-W', 'ignore', '-c', PDF_PY, abs], { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024, timeout: 60000 });
  if (r.status === 0) {
    try {
      const j = JSON.parse(r.stdout || '{}');
      return { text: (j.pages || []).map((t, i) => `【第 ${i + 1} 页】\n${String(t || '').trim()}`).join('\n\n'), pages: j.count || 0 };
    } catch { /* 落到 pdftotext */ }
  }
  const t = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', abs, '-'], { encoding: 'utf8', maxBuffer: 80 * 1024 * 1024, timeout: 60000 });
  if (t.status === 0) return { text: String(t.stdout || '').replace(/\f/g, '\n\n'), pages: 0 };
  throw new Error('服务器缺少 PDF 解析组件（PyMuPDF 或 pdftotext）');
}

async function sheetText(abs, ext) {
  if (ext === '.xlsx' || ext === '.xlsm') {
    const sheets = extractXlsx(fs.readFileSync(abs)) || [];
    return sheets.map((s) => `【工作表 ${s.name}】\n${s.rows.map((r) => r.join(' | ')).join('\n')}`).join('\n\n');
  }
  // .xls / .csv 走 xlsx 库
  const XLSX = (await import('xlsx')).default;
  const wb = XLSX.readFile(abs, { cellDates: true });
  return wb.SheetNames.slice(0, 8).map((n) => `【工作表 ${n}】\n${XLSX.utils.sheet_to_csv(wb.Sheets[n], { FS: ' | ' }).split('\n').slice(0, 300).join('\n')}`).join('\n\n');
}

export const PARSABLE_EXT = ['.pdf', '.docx', '.xlsx', '.xlsm', '.xls', '.csv', '.pptx', '.txt', '.md', '.markdown', '.json', '.log', '.tsv', '.yaml', '.yml', '.xml', '.sql'];

// 返回 { ok, text, chars, truncated, pages?, error? }
export async function extractFileText(abs, fileName = '', { maxChars = 30000 } = {}) {
  const ext = (path.extname(fileName || abs) || '').toLowerCase();
  let stat;
  try { stat = fs.statSync(abs); } catch { return { ok: false, error: '文件不存在或已被清理' }; }
  if (stat.size > 50 * 1024 * 1024) return { ok: false, error: '文件超过 50MB，未解析' };
  const key = `${abs}|${stat.mtimeMs}`;
  let full = cache.get(key);
  if (!full) {
    try {
      let text = '';
      let pages;
      if (ext === '.pdf') ({ text, pages } = pdfText(abs));
      else if (ext === '.docx') text = extractDocx(fs.readFileSync(abs));
      else if (ext === '.pptx') text = (extractPptx(fs.readFileSync(abs)) || []).map((s) => `【第 ${s.index} 页】\n${s.lines.join('\n')}`).join('\n\n');
      else if (['.xlsx', '.xlsm', '.xls', '.csv'].includes(ext)) text = await sheetText(abs, ext);
      else if (PARSABLE_EXT.includes(ext)) text = fs.readFileSync(abs, 'utf8');
      else if (['.doc', '.ppt'].includes(ext)) return { ok: false, error: `旧版 ${ext} 格式暂不支持解析，请另存为 ${ext}x 后再上传` };
      else if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(ext)) return { ok: false, error: '图片暂不识别文字' };
      else return { ok: false, error: `暂不支持解析 ${ext || '该类型'} 文件` };
      full = { text: String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(), pages };
    } catch (e) {
      return { ok: false, error: `解析失败：${String(e.message || e).slice(0, 200)}` };
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(key, full);
  }
  if (!full.text) return { ok: false, error: '没有提取到文字（可能是扫描件或纯图片）' };
  const truncated = full.text.length > maxChars;
  return { ok: true, text: truncated ? full.text.slice(0, maxChars) : full.text, chars: full.text.length, truncated, pages: full.pages };
}
