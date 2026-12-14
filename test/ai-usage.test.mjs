// AI 用量（v115）：DSH 会话日志解析、用量口径换算、调用场景记账
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshDatabase } from './helpers.mjs';
import { readSessionUsage, listSessionFiles, findRunSession } from '../lib/dsh-usage.js';
import { normalizeUsage, recordUsage, usageScope } from '../lib/ai-usage.js';

let sql; let home;
const line = (o) => JSON.stringify(o);
function writeSession(id, created, usages) {
  const dir = path.join(home, 'sessions', '--opt-qiaoyun--', `session-${id}`);
  fs.mkdirSync(dir, { recursive: true });
  const rows = [line({ type: 'session', version: 4, id, createdAt: new Date(created).toISOString(), cwd: '/opt/qiaoyun' }),
    line({ type: 'turn/start', seq: 1, time: created, data: {} })];
  usages.forEach((u, i) => rows.push(line({ type: 'assistant/message', seq: 2 + i, time: created + 1000 * (i + 1),
    data: { turn: 1, step: i + 1, message: { role: 'assistant', content: '（略）', source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } }, usage: u } })));
  rows.push(line({ type: 'turn/end', seq: 99, time: created + 9000, data: { reason: { kind: 'completed' } } }));
  fs.writeFileSync(path.join(dir, 'session.v4.jsonl'), rows.join('\n') + '\n');
  return path.join(dir, 'session.v4.jsonl');
}

before(async () => {
  sql = await freshDatabase('qy_usage_test');
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-home-'));
});
after(async () => { await sql?.end(); fs.rmSync(home, { recursive: true, force: true }); });

test('读 DSH 会话：按每次模型请求累加 usage，输入口径含缓存命中', () => {
  const f = writeSession('a1', Date.now() - 60000, [
    { inputTokens: 3887, outputTokens: 2394, cacheReadTokens: 6016, cacheWriteTokens: 0, totalTokens: 12297 },
    { inputTokens: 189, outputTokens: 2407, cacheReadTokens: 20480, cacheWriteTokens: 0, totalTokens: 23076 },
  ]);
  const s = readSessionUsage(f);
  assert.equal(s.requests, 2);
  assert.equal(s.model, 'deepseek-flash');
  assert.equal(s.completed, 1);
  const n = normalizeUsage(s.usage);
  assert.equal(n.input + n.output, 12297 + 23076, '与 DSH 的 totalTokens 合计一致');
  assert.equal(n.cacheRead, 26496);
  assert.deepEqual(normalizeUsage({ prompt_tokens: 100, completion_tokens: 20 }), { input: 100, output: 20, cacheRead: 0, reasoning: 0 });
  assert.equal(normalizeUsage({}), null);
  assert.equal(listSessionFiles(home).length, 1);
});

test('认领本次运行的会话：只认开始之后创建的，且不重复认领', () => {
  const started = Date.now();
  writeSession('b2', started + 100, [{ inputTokens: 10, outputTokens: 5 }]);
  const hit = findRunSession(home, started);
  assert.ok(hit && hit.file.includes('session-b2'));
  assert.equal(findRunSession(home, started), null, '同一会话不重复认领');
});

test('记账：按调用场景记录账号、Agent、用量；没拿到用量只计次数', async () => {
  const [u] = await sql`INSERT INTO oa_users (username, password_hash, full_name, role) VALUES ('u1', 'x', '张三', 'consultant') RETURNING id`;
  await usageScope({ req: { originalUrl: '/api/assistant/topics/1/messages', user: { id: u.id, full_name: '张三' } } }, async () => {
    await recordUsage(sql, { agent: '个人助理', engine: 'model', model: 'deepseek-chat', usage: { prompt_tokens: 120, completion_tokens: 30 }, ms: 800 });
    await recordUsage(sql, { agent: '个人助理', engine: 'harness', model: 'deepseek-flash', ok: false });
  });
  await recordUsage(sql, { agent: 'x', engine: 'harness', usage: { inputTokens: 1, outputTokens: 1 }, sourceRef: '/s/1' });
  await recordUsage(sql, { agent: 'x', engine: 'harness', usage: { inputTokens: 1, outputTokens: 1 }, sourceRef: '/s/1' });
  const rows = await sql`SELECT user_name, place_type, place_label, input_tokens, output_tokens, usage_source, ok FROM ai_usage_events ORDER BY id`;
  assert.equal(rows.length, 3, '同一会话文件只记一次');
  assert.deepEqual({ ...rows[0] }, { user_name: '张三', place_type: 'assistant', place_label: '个人助理', input_tokens: 120, output_tokens: 30, usage_source: 'provider', ok: true });
  assert.equal(rows[1].usage_source, 'none');
  assert.equal(rows[1].ok, false);
  assert.equal(rows[2].place_type, 'system');
});
