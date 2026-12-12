// 导入简道云“综合运营工作台”导出 HTML。可重复执行。
// 用法：node scripts/import-workbench.mjs <综合运营工作台.html> [--dry-run]
// 真实数据只导入数据库，切勿把导出文件提交到仓库。
import 'dotenv/config';
import postgres from 'postgres';
import { readWorkbenchFile, importWorkbench } from '../lib/qy/workbench-import.js';

const file = process.argv[2];
if (!file) { console.error('用法：node scripts/import-workbench.mjs <文件.html> [--dry-run]'); process.exit(1); }
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
try {
  const report = await importWorkbench(sql, readWorkbenchFile(file), { dryRun: process.argv.includes('--dry-run'), actor: 'scripts/import-workbench.mjs' });
  console.log(JSON.stringify({ ...report, problems: report.problems.length }));
  for (const p of report.problems) console.log(`[${p.sheet}] ${p.message}`);
} catch (e) {
  console.error('导入失败，已整体回滚：', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
