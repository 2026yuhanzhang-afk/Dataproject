import { readZip, readZipText } from './kb-extract.js';

/* 把 OOXML 解析成更接近 Office 版式的结构。
 * 这些函数只服务于协同窗口预览，不改变知识库抽取结果。 */

const decode = (s) => String(s || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
  .replace(/&amp;/g, '&');

const attr = (s, name) => {
  const m = String(s || '').match(new RegExp(name + '="([^"]*)"'));
  return m ? decode(m[1]) : '';
};
const num = (s, name) => {
  const v = Number(attr(s, name));
  return Number.isFinite(v) ? v : null;
};
const pct = (v, total) => (total ? Math.max(0, Math.min(100, (v / total) * 100)) : 0);
const normColor = (v) => {
  const c = String(v || '').replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(c) ? '#' + c.toLowerCase() : '';
};

function paragraphText(xml) {
  const chunks = [];
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let m;
  while ((m = re.exec(xml))) chunks.push(decode(m[1]));
  return chunks.join('').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function docxRuns(xml) {
  const runs = [];
  const re = /<w:r\b[\s\S]*?<\/w:r>/g;
  let m;
  while ((m = re.exec(xml))) {
    const run = m[0];
    const text = paragraphText(run);
    if (!text) continue;
    const props = run.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    const p = props ? props[1] : '';
    const bold = /<w:b(?:\s|\/|>)/.test(p);
    const italic = /<w:i(?:\s|\/|>)/.test(p);
    const sizeHalf = num(p.match(/<w:sz[^>]*>/)?.[0] || '', 'w:val');
    const color = normColor(attr(p.match(/<w:color[^>]*>/)?.[0] || '', 'w:val'));
    runs.push({
      text,
      bold,
      italic,
      size: sizeHalf ? sizeHalf / 2 : 0,
      color,
    });
  }
  return runs;
}

function docxStyle(pPr) {
  const style = (attr(pPr.match(/<w:pStyle[^>]*>/)?.[0] || '', 'w:val') || '').toLowerCase();
  const align = attr(pPr.match(/<w:jc[^>]*>/)?.[0] || '', 'w:val');
  const bullet = /<w:numPr/.test(pPr) || style.includes('listbullet') || style.includes('listparagraph');
  if (style === 'title') return { style: 'title', align: align || 'center', bullet: false };
  if (style === 'subtitle') return { style: 'subtitle', align: align || 'center', bullet: false };
  if (style.includes('heading1') || style === '1' || style.includes('标题1')) return { style: 'h1', align, bullet: false };
  if (style.includes('heading2') || style === '2' || style.includes('标题2')) return { style: 'h2', align, bullet: false };
  if (style.includes('heading3') || style === '3' || style.includes('标题3')) return { style: 'h3', align, bullet: false };
  return { style: bullet ? 'bullet' : 'normal', align, bullet };
}

function docxTable(xml) {
  const rows = [];
  const rowRe = /<w:tr\b[\s\S]*?<\/w:tr>/g;
  let rm;
  while ((rm = rowRe.exec(xml))) {
    const cells = [];
    const cellRe = /<w:tc\b[\s\S]*?<\/w:tc>/g;
    let cm;
    while ((cm = cellRe.exec(rm[0]))) {
      cells.push(paragraphText(cm[0]));
    }
    if (cells.some(Boolean)) rows.push(cells);
  }
  return { type: 'table', rows };
}

export function extractDocxRich(buf) {
  const entries = readZip(buf);
  const xml = readZipText(buf, entries, 'word/document.xml');
  if (!xml) throw new Error('docx 结构异常：缺少 document.xml');
  const bodyMatch = xml.match(/<w:body[^>]*>([\s\S]*)<\/w:body>/);
  const body = bodyMatch ? bodyMatch[1] : xml;
  const blocks = [];
  const re = /<w:p\b[\s\S]*?<\/w:p>|<w:tbl\b[\s\S]*?<\/w:tbl>/g;
  let m;
  while ((m = re.exec(body))) {
    const node = m[0];
    if (node.startsWith('<w:tbl')) {
      const table = docxTable(node);
      if (table.rows.length) blocks.push(table);
      continue;
    }
    const pPrMatch = node.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/);
    const pPr = pPrMatch ? pPrMatch[1] : '';
    const text = paragraphText(node);
    if (!text) continue;
    const meta = docxStyle(pPr);
    const runs = docxRuns(node);
    const titleRun = runs[0] || {};
    blocks.push({
      type: 'paragraph',
      text,
      runs,
      style: meta.style,
      align: meta.align,
      bullet: meta.bullet,
      size: titleRun.size || 0,
      color: titleRun.color || '',
    });
  }
  return { blocks, text: blocks.filter((b) => b.type === 'paragraph').map((b) => b.text).join('\n') };
}

function schemeColor(v) {
  const map = {
    accent1: '#2f7cf6', accent2: '#e97132', accent3: '#9e5bd9', accent4: '#18a6a6',
    tx1: '#000000', tx2: '#44546a', bg1: '#ffffff', bg2: '#f2f2f2',
  };
  return map[String(v || '')] || '';
}

function fillColor(spPr) {
  if (!spPr) return '';
  const shapeOnly = String(spPr).replace(/<a:ln>[\s\S]*?<\/a:ln>/g, '');
  const solid = shapeOnly.match(/<a:solidFill>([\s\S]*?)<\/a:solidFill>/);
  if (!solid) {
    if (/<a:noFill\s*\/>/.test(shapeOnly)) return '';
    return '';
  }
  const rgb = solid[1].match(/<a:srgbClr[^>]*val="([0-9a-f]{6})"/i);
  if (rgb) return normColor(rgb[1]);
  const scheme = solid[1].match(/<a:schemeClr[^>]*val="([^"]+)"/i);
  return scheme ? schemeColor(scheme[1]) : '';
}

function paragraphFromPpt(pXml) {
  const text = (() => {
    const parts = [];
    const re = /<a:t>([\s\S]*?)<\/a:t>/g;
    let m;
    while ((m = re.exec(pXml))) parts.push(decode(m[1]));
    return parts.join('').trim();
  })();
  const pPr = pXml.match(/<a:pPr[^>]*>[\s\S]*?<\/a:pPr>|<a:pPr[^>]*\/>/)?.[0] || '';
  const rPr = pXml.match(/<a:rPr[^>]*>[\s\S]*?<\/a:rPr>|<a:rPr[^>]*\/>/)?.[0] || '';
  const styleChunk = rPr || pPr;
  const sz = num(styleChunk.match(/<a:rPr[^>]*>/)?.[0] || pPr.match(/<a:defRPr[^>]*>/)?.[0] || '', 'sz')
    || num(styleChunk.match(/<a:defRPr[^>]*>/)?.[0] || '', 'sz');
  const colorMatch = styleChunk.match(/<a:srgbClr[^>]*val="([0-9a-f]{6})"/i);
  const schemeMatch = styleChunk.match(/<a:schemeClr[^>]*val="([^"]+)"/i);
  const bold = /(?:<a:rPr|<a:defRPr)[^>]*\bb="1"/.test(styleChunk);
  return {
    text,
    size: sz ? sz / 100 : 0,
    bold,
    color: colorMatch ? normColor(colorMatch[1]) : (schemeMatch ? schemeColor(schemeMatch[1]) : ''),
    align: attr(pPr, 'algn'),
  };
}

export function extractPptxRich(buf) {
  const entries = readZip(buf);
  const pres = readZipText(buf, entries, 'ppt/presentation.xml') || '';
  const sizeTag = pres.match(/<p:sldSz[^>]*>/)?.[0] || '';
  const width = num(sizeTag, 'cx') || 12192000;
  const height = num(sizeTag, 'cy') || 6858000;
  const names = [...entries.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
  const slides = names.map((name, i) => {
    const xml = readZipText(buf, entries, name);
    const bg = xml.match(/<p:bg>[\s\S]*?<a:srgbClr[^>]*val="([0-9a-f]{6})"/i);
    const shapes = [];
    const spRe = /<p:sp\b[\s\S]*?<\/p:sp>/g;
    let sm;
    while ((sm = spRe.exec(xml))) {
      const sp = sm[0];
      const spPr = sp.match(/<p:spPr>([\s\S]*?)<\/p:spPr>/)?.[1] || '';
      const off = spPr.match(/<a:off[^>]*>/)?.[0] || '';
      const ext = spPr.match(/<a:ext[^>]*>/)?.[0] || '';
      const x = num(off, 'x');
      const y = num(off, 'y');
      const cx = num(ext, 'cx');
      const cy = num(ext, 'cy');
      if (x === null || y === null || !cx || !cy) continue;
      const nameAttr = attr(sp.match(/<p:cNvPr[^>]*>/)?.[0] || '', 'name');
      const fill = fillColor(spPr);
      const paragraphs = [];
      const pRe = /<a:p\b[\s\S]*?<\/a:p>/g;
      let pm;
      while ((pm = pRe.exec(sp))) {
        const para = paragraphFromPpt(pm[0]);
        if (para.text) paragraphs.push(para);
      }
      const text = paragraphs.map((p) => p.text).join('\n');
      if (!text && !fill) continue;
      shapes.push({
        name: nameAttr,
        x: pct(x, width), y: pct(y, height), w: pct(cx, width), h: pct(cy, height),
        fill,
        paragraphs,
      });
    }
    return {
      index: i + 1,
      background: bg ? normColor(bg[1]) : '#ffffff',
      shapes,
      lines: shapes.flatMap((s) => s.paragraphs.map((p) => p.text)),
    };
  });
  return { width, height, slides };
}

function colIndex(ref) {
  const letters = String(ref || '').match(/^[A-Z]+/i)?.[0].toUpperCase() || '';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n ? n - 1 : 0;
}

export function extractXlsxRich(buf) {
  const entries = readZip(buf);
  const sharedXml = readZipText(buf, entries, 'xl/sharedStrings.xml');
  const shared = [];
  if (sharedXml) {
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(sharedXml))) {
      shared.push(decode(m[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
    }
  }
  const workbook = readZipText(buf, entries, 'xl/workbook.xml') || '';
  const rels = readZipText(buf, entries, 'xl/_rels/workbook.xml.rels') || '';
  const relMap = new Map();
  const relRe = /<Relationship\b([^>]*)\/?>/g;
  let rm;
  while ((rm = relRe.exec(rels))) {
    const id = attr(rm[1], 'Id');
    const target = attr(rm[1], 'Target');
    if (id && target) {
      let t = target.replace(/^\/+/, '');
      if (!t.startsWith('xl/')) t = 'xl/' + t.replace(/^\.\//, '');
      relMap.set(id, t);
    }
  }
  const sheetMeta = [];
  const sheetRe = /<sheet\b([^>]*)\/?>/g;
  let sm;
  while ((sm = sheetRe.exec(workbook))) {
    const name = attr(sm[1], 'name');
    const rid = attr(sm[1], 'r:id') || attr(sm[1], 'id');
    sheetMeta.push({ name, path: relMap.get(rid) || '' });
  }
  const sheetPaths = [...entries.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]));
  const sheets = [];
  for (const [idx, name] of sheetPaths.entries()) {
    const xml = readZipText(buf, entries, name);
    const rows = [];
    let maxCol = 0;
    const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch;
    while ((rowMatch = rowRe.exec(xml)) && rows.length < 200) {
      const row = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g;
      let cm;
      while ((cm = cellRe.exec(rowMatch[1]))) {
        const attrs = cm[1] || cm[3] || '';
        const inner = cm[2] || '';
        const ref = attr(attrs, 'r');
        const col = colIndex(ref);
        const isShared = /t="s"/.test(attrs);
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const tMatch = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        let val = '';
        if (isShared && vMatch) val = shared[Number(vMatch[1])] ?? '';
        else if (tMatch) val = decode(tMatch[1]);
        else if (vMatch) val = decode(vMatch[1]);
        val = val.replace(/\s+/g, ' ').trim();
        row[col] = val;
        if (col > maxCol) maxCol = col;
      }
      if (row.some((c) => String(c || '').trim())) {
        for (let i = 0; i < row.length; i += 1) if (row[i] == null) row[i] = '';
        rows.push(row);
      }
    }
    const meta = sheetMeta.find((m) => m.path === name) || sheetMeta[idx] || {};
    const displayName = meta.name || name.replace(/^xl\/worksheets\//, '').replace('.xml', '');
    sheets.push({ name: displayName, path: name, rows, max_col: Math.min(Math.max(maxCol + 1, 1), 18) });
  }
  return { sheets };
}
