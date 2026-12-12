// 迁移执行器：db/migrations/vNNN_*.sql 按版本号顺序执行，记录 sha256 校验和。
// - 每个迁移在独立事务中执行，失败整体回滚；
// - 已执行脚本的内容被改动（校验和不一致）时拒绝继续，必须新建迁移修正；
// - 版本号重复直接报错（基线 migrate_v*.sql 出现过 v6/v32/v40… 重号，这里从机制上杜绝）。
// 基线 db/migrate_v2…v84 视为已折叠进 schema-clean.sql，不由本执行器管理。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const FILE_RE = /^v(\d{3,})_([a-z0-9_]+)\.sql$/;

export function listMigrations(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const seen = new Map();
  const out = [];
  for (const file of files) {
    const m = FILE_RE.exec(file);
    if (!m) throw new Error(`迁移文件名不合规：${file}（应为 vNNN_小写下划线.sql）`);
    const version = Number(m[1]);
    if (seen.has(version)) throw new Error(`迁移版本号重复：v${version}（${seen.get(version)} / ${file}）`);
    seen.set(version, file);
    const body = fs.readFileSync(path.join(dir, file), 'utf8');
    out.push({ version, name: m[2], file, body, checksum: crypto.createHash('sha256').update(body).digest('hex') });
  }
  return out.sort((a, b) => a.version - b.version);
}

export async function ensureMigrationsTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (
    version integer PRIMARY KEY,
    name text NOT NULL,
    checksum text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    duration_ms integer DEFAULT 0 NOT NULL
  )`;
}

export async function migrationStatus(sql, dir) {
  await ensureMigrationsTable(sql);
  const files = listMigrations(dir);
  const applied = new Map((await sql`SELECT version, name, checksum, applied_at FROM schema_migrations`).map((r) => [r.version, r]));
  const rows = files.map((f) => {
    const a = applied.get(f.version);
    let state = 'pending';
    if (a) state = a.checksum === f.checksum ? 'applied' : 'checksum_mismatch';
    return { version: f.version, name: f.name, file: f.file, state, applied_at: a?.applied_at || null };
  });
  for (const [v, a] of applied) {
    if (!files.find((f) => f.version === v)) rows.push({ version: v, name: a.name, file: null, state: 'missing_file', applied_at: a.applied_at });
  }
  return rows.sort((a, b) => a.version - b.version);
}

export async function migrateUp(sql, dir, { log = () => {} } = {}) {
  const status = await migrationStatus(sql, dir);
  const bad = status.filter((s) => s.state === 'checksum_mismatch' || s.state === 'missing_file');
  if (bad.length) {
    throw new Error('迁移校验失败：' + bad.map((b) => `v${b.version}(${b.state})`).join('、') + '。已执行的迁移不得修改或删除，请新建迁移修正。');
  }
  const files = listMigrations(dir);
  const done = [];
  for (const s of status.filter((x) => x.state === 'pending')) {
    const f = files.find((x) => x.version === s.version);
    const t0 = Date.now();
    await sql.begin(async (tx) => {
      await tx.unsafe(f.body);
      await tx`INSERT INTO schema_migrations (version, name, checksum, duration_ms)
               VALUES (${f.version}, ${f.name}, ${f.checksum}, ${Date.now() - t0})`;
    });
    log(`applied v${f.version}_${f.name} (${Date.now() - t0}ms)`);
    done.push(f.version);
  }
  return done;
}
