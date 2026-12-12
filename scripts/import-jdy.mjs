// 简道云导出 Excel 导入。可重复执行（按“数据ID”去重更新）。
// 用法：
//   node scripts/import-jdy.mjs --projects 项目.xlsx --contracts 合同.xlsx --invoices 开票.xlsx --receipts 回款.xlsx [--costs 成本.xlsx]
//        [--mapping scripts/jdy-mapping.json] [--dry-run]
// 先用 --dry-run 看报告，财务抽样核对 20 条后再正式导入。
import 'dotenv/config';
import fs from 'node:fs';
import postgres from 'postgres';
import { importJdy, readSheet, DEFAULT_MAPPING } from '../lib/qy/jdy-import.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const sheets = {};
for (const k of ['projects', 'contracts', 'invoices', 'receipts', 'costs']) {
  const f = opt(k);
  if (f) sheets[k] = readSheet(f);
}
if (!Object.keys(sheets).length) {
  console.error('请至少指定一个文件，例如 --contracts 合同.xlsx');
  process.exit(1);
}
const mapping = opt('mapping') ? { ...DEFAULT_MAPPING, ...JSON.parse(fs.readFileSync(opt('mapping'), 'utf8')) } : DEFAULT_MAPPING;
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
try {
  const report = await importJdy(sql, sheets, { mapping, dryRun: args.includes('--dry-run'), actor: 'scripts/import-jdy.mjs' });
  console.log(JSON.stringify({ ...report, problems: undefined }, null, 2));
  for (const p of report.problems) console.log(`[${p.sheet} 第${p.row}行] ${p.message}`);
  if (report.dryRun) console.log('dry-run：未写入数据库');
} catch (e) {
  console.error('导入失败，已整体回滚：', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
