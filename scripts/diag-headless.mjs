/* 诊断 headless 里 CLI 的身份传递：让 Harness 打印 env 与 whoami 原始输出 */
import postgres from 'postgres';
import { loadHarness, runHarnessHeadless } from '../lib/harness.js';

const sql = postgres({
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE || 'oa',
  max: 3,
});

const row = await loadHarness(sql, 'DeepSeek Harness');
console.log('harness:', row && row.name, '| model:', row && row.model);

const adminId = (await sql`SELECT id FROM oa_users WHERE username = 'admin' LIMIT 1`)[0].id;

const prompt = [
  '这是一次环境诊断，请严格照做，不要总结、不要改写：',
  '1) 在项目根目录执行 shell：`env | grep -i aivestor`，把 stdout 原样贴出（token 值请用前 8 位 + … 代替）。',
  '2) 执行：`node cli/aivestor-cli.js whoami`，把完整 JSON 原样贴出。',
  '3) 执行：`ls -l ~/.dsh/aivestor-token`，把输出原样贴出。',
  '只输出以上三段结果。',
].join('\n');

const out = await runHarnessHeadless({ sql, row, prompt, userId: adminId, timeoutMs: 240000 });
console.log('\n=== headless output ===\n' + out.content.slice(0, 4000));
console.log('\n=== stderr tail ===\n' + String(out.stderr || '').slice(-1200));
await sql.end();
