// 聊天附件文字提取
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import XLSX from 'xlsx';
import { extractFileText } from '../lib/file-text.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qy-ft-'));

test('文本与表格可提取，超长截断，不支持的类型给出原因', async () => {
  const txt = path.join(dir, 'a.md');
  fs.writeFileSync(txt, '# 需求\n客户要求 R1 一致率 100%\n' + '填充'.repeat(5000));
  let r = await extractFileText(txt, '需求.md', { maxChars: 100 });
  assert.ok(r.ok && r.truncated && r.text.startsWith('# 需求'));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['合同编号', '金额'], ['QY-001', 800000]]), '合同');
  const xlsx = path.join(dir, 'b.xlsx');
  XLSX.writeFile(wb, xlsx);
  r = await extractFileText(xlsx, '台账.xlsx');
  assert.ok(r.ok, r.error);
  assert.match(r.text, /QY-001 \| 800000/);
  r = await extractFileText(path.join(dir, 'nope.pdf'), 'nope.pdf');
  assert.equal(r.ok, false);
  fs.writeFileSync(path.join(dir, 'c.doc'), 'x');
  r = await extractFileText(path.join(dir, 'c.doc'), '旧版.doc');
  assert.match(r.error, /另存为/);
});

test('PDF 按页提取（本机有 PyMuPDF 时）', async (t) => {
  const has = spawnSync('python3', ['-c', 'import pymupdf']).status === 0;
  if (!has) return t.skip('没有 PyMuPDF');
  const pdf = path.join(dir, 'd.pdf');
  const py = `import pymupdf\ndoc=pymupdf.open()\nfor t in ['page one acceptance','page two risk']:\n    p=doc.new_page(); p.insert_text((72,72), t)\ndoc.save(r'${pdf}')`;
  assert.equal(spawnSync('python3', ['-c', py]).status, 0);
  const r = await extractFileText(pdf, '验收.pdf');
  assert.ok(r.ok, r.error);
  assert.match(r.text, /【第 2 页】\s*page two risk/);
});
