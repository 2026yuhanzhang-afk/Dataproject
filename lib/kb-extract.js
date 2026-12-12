import zlib from 'node:zlib';

const EOCD = 0x06054b50;
const CEN = 0x02014b50;

export function readZip(buf) {
  let eocd = -1;
  const min = Math.max(0, buf.length - 70000);
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/OOXML 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== CEN) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    entries.set(name, { method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function readZipText(buf, entries, name) {
  const e = entries.get(name);
  if (!e) return '';
  const nameLen = buf.readUInt16LE(e.localOff + 26);
  const extraLen = buf.readUInt16LE(e.localOff + 28);
  const start = e.localOff + 30 + nameLen + extraLen;
  const raw = buf.slice(start, start + e.compSize);
  if (e.method === 0) return raw.toString('utf8');
  return zlib.inflateRawSync(raw).toString('utf8');
}

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
  .replace(/&amp;/g, '&');

export function extractDocx(buf) {
  const entries = readZip(buf);
  const xml = readZipText(buf, entries, 'word/document.xml');
  if (!xml) throw new Error('docx 结构异常：缺少 document.xml');
  const body = xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ');
  const text = decode(body.replace(/<[^>]+>/g, ''));
  return text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

export function extractXlsx(buf) {
  const entries = readZip(buf);
  const sharedXml = readZipText(buf, entries, 'xl/sharedStrings.xml');
  const shared = [];
  if (sharedXml) {
    const re = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = re.exec(sharedXml))) {
      shared.push(decode(m[1].replace(/<[^>]+>/g, '')).trim());
    }
  }
  const sheetNames = [...entries.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)/)[1]) - Number(b.match(/(\d+)/)[1]));
  const sheets = [];
  for (const name of sheetNames.slice(0, 8)) {
    const xml = readZipText(buf, entries, name);
    const rows = [];
    const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRe.exec(xml)) && rows.length < 200) {
      const cells = [];
      const cellRe = /<c\s+([^>]*?)>([\s\S]*?)<\/c>|<c\s+([^>]*?)\/>/g;
      let cm;
      while ((cm = cellRe.exec(rm[1]))) {
        const attrs = cm[1] || cm[3] || '';
        const inner = cm[2] || '';
        const isShared = /t="s"/.test(attrs);
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const tMatch = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        let val = '';
        if (isShared && vMatch) val = shared[Number(vMatch[1])] ?? '';
        else if (tMatch) val = decode(tMatch[1]);
        else if (vMatch) val = decode(vMatch[1]);
        cells.push(val.replace(/\s+/g, ' ').trim());
      }
      if (cells.some((c) => c)) rows.push(cells);
    }
    sheets.push({ name: name.replace(/^xl\/worksheets\//, '').replace('.xml', ''), rows });
  }
  return sheets;
}

export function extractPptx(buf) {
  const entries = readZip(buf);
  const slides = [...entries.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
  return slides.map((name, i) => {
    const xml = readZipText(buf, entries, name);
    const texts = [];
    const re = /<a:t>([\s\S]*?)<\/a:t>/g;
    let m;
    while ((m = re.exec(xml))) {
      const t = decode(m[1]).trim();
      if (t) texts.push(t);
    }
    return { index: i + 1, lines: texts };
  });
}

export function parseDrawio(xml) {
  const nodes = [];
  const cells = [];
  const cellRe = /<mxCell([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/g;
  let m;
  while ((m = cellRe.exec(xml))) {
    const attrs = m[1] || '';
    const inner = m[2] || '';
    const id = (attrs.match(/id="([^"]*)"/) || [])[1];
    const value = decode((attrs.match(/value="([^"]*)"/) || [])[1] || '');
    const source = (attrs.match(/source="([^"]*)"/) || [])[1];
    const target = (attrs.match(/target="([^"]*)"/) || [])[1];
    const geo = inner.match(/<mxGeometry([^>]*)/);
    const g = geo ? geo[1] : '';
    const num = (k) => {
      const r = g.match(new RegExp(k + '="([-0-9.]+)"'));
      return r ? Number(r[1]) : null;
    };
    const vertex = /vertex="1"/.test(attrs);
    const edge = /edge="1"/.test(attrs);
    const node = {
      id,
      label: value.replace(/\n/g, ' '),
      x: num('x'), y: num('y'), w: num('width'), h: num('height'),
      vertex, edge, source, target,
    };
    if (vertex || edge) nodes.push(node);
    if (source || target) cells.push({ source, target, label: value });
  }
  return { nodes, edges: cells };
}
