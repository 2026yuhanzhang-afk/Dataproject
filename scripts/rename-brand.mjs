#!/usr/bin/env node
/**
 * 品牌字串替换：领屹 -> 投行
 * 用法: node scripts/rename-brand.mjs [--dry]
 * 连接信息取 .env 的 DATABASE_URL（服务器上为 postgres://... /oa）
 * 做法：扫 public schema 所有 text/varchar/jsonb 列，命中即替换，逐表报告。
 */
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const DRY = process.argv.includes('--dry');
const OLD = '领屹';
const NEW = '投行';

function loadEnv() {
  const p = path.join(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

if (!process.env.DATABASE_URL) {
  const pass = process.env.PGPASSWORD || fs.existsSync('/root/.aivestor-dbpass')
    ? fs.readFileSync('/root/.aivestor-dbpass', 'utf8').trim() : '';
  process.env.DATABASE_URL = `postgres://postgres:${encodeURIComponent(pass)}@127.0.0.1:5432/oa`;
}

const sql = postgres(process.env.DATABASE_URL, { max: 4, onnotice: () => {} });

const cols = await sql`
  SELECT table_name, column_name, data_type, udt_name
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND data_type IN ('text', 'character varying', 'jsonb')
  ORDER BY table_name, column_name`;

let totalRows = 0;
const hits = [];
for (const c of cols) {
  const tbl = `"${c.table_name}"`;
  const col = `"${c.column_name}"`;
  let n = 0;
  try {
    const r = await sql.unsafe(
      `SELECT count(*)::int AS n FROM ${tbl} WHERE ${col}::text LIKE $1`, [`%${OLD}%`]);
    n = r[0]?.n || 0;
  } catch { continue; }
  if (!n) continue;
  hits.push(`${c.table_name}.${c.column_name}: ${n}`);
  totalRows += n;
  if (!DRY) {
    await sql.unsafe(
      `UPDATE ${tbl} SET ${col} = replace(${col}::text, $1, $2)::${c.data_type === 'jsonb' ? 'jsonb' : c.data_type} WHERE ${col}::text LIKE $3`,
      [OLD, NEW, `%${OLD}%`]);
  }
}

console.log(`扫描列 ${cols.length} 个，命中 ${hits.length} 列 / ${totalRows} 行${DRY ? '（dry-run，未写入）' : '（已替换）'}`);
for (const h of hits) console.log('  ' + h);

const left = [];
for (const c of cols) {
  try {
    const r = await sql.unsafe(
      `SELECT count(*)::int AS n FROM "${c.table_name}" WHERE "${c.column_name}"::text LIKE $1`, [`%${OLD}%`]);
    if (r[0]?.n) left.push(`${c.table_name}.${c.column_name}: ${r[0].n}`);
  } catch {}
}
console.log(left.length ? '残留：\n  ' + left.join('\n  ') : `校验：库内已无「${OLD}」`);
await sql.end();
