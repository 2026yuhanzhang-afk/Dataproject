// 简道云导入：Excel → 台账，可重复执行，坏行进报告不中断
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import XLSX from 'xlsx';
import { freshDatabase } from './helpers.mjs';
import { importJdy, readSheet } from '../lib/qy/jdy-import.js';

let sql; let dir;
before(async () => { sql = await freshDatabase('qy_import_test'); dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jdy-')); });
after(async () => { await sql?.end(); });

function xlsx(name, rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Sheet1');
  const f = path.join(dir, name);
  XLSX.writeFile(wb, f);
  return f;
}

test('导入项目/合同/回款，重复执行不重复，改值会更新', async () => {
  const sheets = {
    projects: readSheet(xlsx('p.xlsx', [{ 数据ID: 'p1', 项目名称: '甲项目', 客户名称: '甲公司', 项目阶段: '规划', 进度: '40' }])),
    contracts: readSheet(xlsx('c.xlsx', [
      { 数据ID: 'c1', 合同编号: 'HT-001', 合同名称: '甲合同', 客户名称: '甲公司', 项目名称: '甲项目', 合同金额: '1,000,000', 签订日期: '2026/10/01' },
      { 数据ID: 'c2', 合同编号: 'HT-002', 合同名称: '缺金额' },
    ])),
    receipts: readSheet(xlsx('r.xlsx', [
      { 数据ID: 'r1', 合同编号: 'HT-001', 期次: 1, 回款金额: 300000, 到账日期: '2026-11-05' },
      { 数据ID: 'r2', 合同编号: 'HT-999', 期次: 1, 回款金额: 1, 到账日期: '2026-11-05' },
    ])),
  };
  const r1 = await importJdy(sql, sheets);
  assert.equal(r1.projects, 1);
  assert.equal(r1.contracts, 1);
  assert.equal(r1.receipts, 1);
  assert.equal(r1.problems.length, 2);
  const [p] = await sql`SELECT stage, progress FROM projects WHERE jdy_id = 'p1'`;
  assert.equal(p.stage, '进行中');
  assert.equal(p.progress, 40);

  sheets.receipts[0]['回款金额'] = 350000;
  await importJdy(sql, sheets);
  const rows = await sql`SELECT amount FROM receipts`;
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].amount), 350000);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM companies`;
  assert.equal(n, 1);
});

test('dry-run 不写库', async () => {
  const r = await importJdy(sql, { contracts: [{ 数据ID: 'c9', 合同编号: 'HT-009', 合同金额: 5, 客户名称: '乙公司' }] }, { dryRun: true });
  assert.equal(r.dryRun, true);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM contracts WHERE jdy_id = 'c9'`;
  assert.equal(n, 0);
});
