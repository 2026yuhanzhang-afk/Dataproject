#!/usr/bin/env node
// Agent 引擎冒烟：按协同引擎的实际选择（Harness 优先、回落基模）真实问一句，打印引擎、耗时与回复摘要。
// 用法：在本系统目录下 node scripts/qy-ai-smoke.mjs [admin用户名]
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const envFile = path.join(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const { resolveCollabEngine } = await import('../lib/collab-engine.js');
const { runHarnessHeadless } = await import('../lib/harness.js');
const { chatCompletion, modelApiKey } = await import('../lib/llm.js');

const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const out = {};
try {
  const engine = await resolveCollabEngine(sql);
  out.engine = { kind: engine.kind, label: engine.label, error: engine.error || undefined };
  const [admin] = await sql`SELECT id FROM oa_users WHERE username = ${process.argv[2] || 'admin'} LIMIT 1`;
  if (engine.kind === 'harness') {
    const r = await runHarnessHeadless({
      sql, row: engine.row, userId: admin?.id, timeoutMs: 240000,
      prompt: '请在当前工作区执行 `node cli/aivestor-cli.js qy:workbench --limit 3`，然后用一句话告诉我今年的业绩和净利（万元，两位小数）。不要做其他操作。',
    });
    out.harness = { ok: true, ms: r.ms, model: r.model, reply: r.content.slice(-400) };
  }
  const [m] = await sql`SELECT * FROM ai_models WHERE status = 'active' ORDER BY sort, created_at LIMIT 1`;
  if (m && modelApiKey(m)) {
    const t = Date.now();
    const r = await chatCompletion({ baseUrl: m.base_url, apiKey: modelApiKey(m), model: m.model_id,
      messages: [{ role: 'user', content: '只回复两个字：正常' }], temperature: 0, maxTokens: 800 }); // 推理模型需要足够的 token 才会输出正文
    out.model = { ok: true, name: m.name, ms: Date.now() - t, reply: String(r.content || r || '').slice(0, 60) };
  } else out.model = { ok: false, reason: '没有启用且带 Key 的基模' };
} catch (e) {
  out.error = String(e.message || e).slice(0, 600);
} finally {
  await sql.end();
}
console.log(JSON.stringify(out, null, 2));
