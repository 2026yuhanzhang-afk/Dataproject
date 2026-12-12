// 用法：
//   node scripts/db-migrate.mjs status          查看迁移状态
//   node scripts/db-migrate.mjs up              执行待执行迁移
//   node scripts/db-migrate.mjs init            空库：导入 schema-clean.sql 后执行全部迁移
// 连接串取 DATABASE_URL（.env）。
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { migrationStatus, migrateUp } from '../lib/qy/migrator.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'db', 'migrations');
const cmd = process.argv[2] || 'status';
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });

try {
  if (cmd === 'init') {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'oa_users'`;
    if (!n) {
      await sql.unsafe(fs.readFileSync(path.join(root, 'db', 'schema-clean.sql'), 'utf8'));
      console.log('imported db/schema-clean.sql');
    } else {
      console.log('schema exists, skip schema-clean.sql');
    }
  }
  if (cmd === 'up' || cmd === 'init') {
    const done = await migrateUp(sql, dir, { log: console.log });
    console.log(done.length ? `done: ${done.length} migration(s)` : 'up to date');
  }
  const rows = await migrationStatus(sql, dir);
  for (const r of rows) console.log(`v${r.version}\t${r.state}\t${r.name}`);
  if (rows.some((r) => r.state !== 'applied' && cmd !== 'status')) process.exitCode = 1;
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
