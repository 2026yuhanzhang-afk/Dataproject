// 从 Harness（DSH）历史会话日志补导 token 用量到 ai_usage_events（v115）。可重复执行：已导入的会话按文件路径去重。
// 账号与 Agent 按时间对上操作日志里的“AI 回复”记录（Harness 每次回复都会记一条）；对不上的记为“未关联账号”。
// 用法：node scripts/backfill-dsh-usage.mjs [--home /opt/dsh-home-qiaoyun] [--dry-run]
import 'dotenv/config';
import postgres from 'postgres';
import { listSessionFiles, readSessionUsage } from '../lib/dsh-usage.js';
import { normalizeUsage } from '../lib/ai-usage.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const dryRun = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
try {
  let home = arg('--home') || process.env.DSH_HOME || '';
  if (!home) home = (await sql`SELECT home FROM ai_harness_connections WHERE status = 'active' AND coalesce(home, '') <> '' ORDER BY created_at DESC LIMIT 1`.catch(() => []))[0]?.home || '';
  if (!home) throw new Error('请用 --home 指定 DSH_HOME');
  const done = new Set((await sql`SELECT source_ref FROM ai_usage_events WHERE source_ref IS NOT NULL`).map((r) => r.source_ref));
  const logs = await sql`SELECT id, created_at, actor_id, detail, status_code FROM operation_logs WHERE action = 'AI 回复' AND detail LIKE '%执行器=dsh%' ORDER BY created_at`;
  const used = new Set();
  let n = 0; let skipped = 0; let matched = 0;
  const tot = { calls: 0, input: 0, output: 0 };
  for (const { file } of listSessionFiles(home)) {
    if (done.has(file)) { skipped += 1; continue; }
    const s = readSessionUsage(file);
    if (!s.requests) continue;
    const end = s.lastTime || Date.parse(s.createdAt);
    // 回复日志在 Harness 结束后立即写，取结束前 60 秒到结束后 180 秒内最近的一条
    let best = null;
    for (const l of logs) {
      if (used.has(l.id)) continue;
      const d = new Date(l.created_at).getTime() - end;
      if (d < -60000 || d > 180000) continue;
      if (!best || Math.abs(d) < Math.abs(new Date(best.created_at).getTime() - end)) best = l;
    }
    if (best) { used.add(best.id); matched += 1; }
    const agent = best ? ((String(best.detail).match(/agent=([^·]+)/) || [])[1] || '').trim() : '';
    const u = s.hasUsage ? normalizeUsage(s.usage) : null;
    const created = new Date(typeof s.createdAt === 'string' ? Date.parse(s.createdAt) : (s.createdAt || end));
    tot.calls += 1; tot.input += u ? u.input : 0; tot.output += u ? u.output : 0;
    n += 1;
    if (dryRun) continue;
    await sql`INSERT INTO ai_usage_events (created_at, day, user_id, user_name, agent, engine, model, place_type, place_key, place_label,
        input_tokens, output_tokens, cache_read_tokens, reasoning_tokens, usage_source, duration_ms, ok, source, source_ref)
      VALUES (${created}, (${created}::timestamptz AT TIME ZONE 'Asia/Shanghai')::date, ${best?.actor_id || null},
        coalesce((SELECT full_name FROM oa_users WHERE id::text = ${best?.actor_id || ''}), ${best ? '' : '未关联账号'}),
        ${agent || 'Harness'}, 'harness', ${s.model || ''}, ${best ? 'project' : 'other'}, ${best ? 'collab:history' : 'other'},
        ${best ? '项目协同（历史，补导）' : '其他'},
        ${u ? u.input : 0}, ${u ? u.output : 0}, ${u ? u.cacheRead : 0}, ${u ? u.reasoning : 0}, ${u ? 'provider' : 'none'},
        ${s.firstTime && s.lastTime ? s.lastTime - s.firstTime : null}, ${s.completed > 0 || s.turns === 0}, 'backfill', ${file})
      ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING`;
  }
  console.log(`${dryRun ? '【试运行，未写库】' : '【已写库】'}会话 ${n} 个（已导入跳过 ${skipped}），对上操作日志 ${matched} 个；调用 ${tot.calls} 次，输入 ${tot.input} token，输出 ${tot.output} token`);
} catch (e) {
  console.error('补导失败：', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
