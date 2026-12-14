// AI 用量记账（v115）：每次 Harness / 基模调用落一行 ai_usage_events。
// 调用场景（哪个项目协同、个人助理、对话登记）通过 usageScope() 由上层带下来，runAgentTurn 不用改签名。
import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();

export function usageScope(ctx, fn) {
  return als.run({ ...(als.getStore() || {}), ...ctx }, fn);
}
export const currentScope = () => als.getStore() || {};

const int = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };

// OpenAI 兼容接口 usage（prompt_tokens / completion_tokens）与 DSH TokenUsage（inputTokens / outputTokens）统一成一种
export function normalizeUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const input = u.inputTokens ?? u.prompt_tokens ?? u.input_tokens;
  const output = u.outputTokens ?? u.completion_tokens ?? u.output_tokens;
  if (input == null && output == null) return null;
  return {
    input: int(input) + int(u.cacheReadTokens) + int(u.cacheWriteTokens),
    output: int(output),
    cacheRead: int(u.cacheReadTokens ?? u.prompt_cache_hit_tokens ?? u.prompt_tokens_details?.cached_tokens),
    reasoning: int(u.reasoningTokens ?? u.completion_tokens_details?.reasoning_tokens),
  };
}
// DSH 的 inputTokens 不含缓存读写；OpenAI 兼容接口的 prompt_tokens 已含缓存命中。上面对 DSH 补上缓存部分，口径都是“发给模型的输入总量”。

export function sumUsage(list) {
  let any = false;
  const t = { input: 0, output: 0, cacheRead: 0, reasoning: 0 };
  for (const u of list) {
    const n = normalizeUsage(u);
    if (!n) continue;
    any = true;
    t.input += n.input; t.output += n.output; t.cacheRead += n.cacheRead; t.reasoning += n.reasoning;
  }
  return any ? t : null;
}

// 按请求路径判断调用场景
const PLACES = [
  [/^\/api\/collab\/projects\/([0-9a-f-]{36})/i, 'project'],
  [/^\/api\/ops\/projects\/([0-9a-f-]{36})/i, 'ops'],
  [/^\/api\/assistant/i, 'assistant', '个人助理'],
  [/^\/api\/qy\/guide/i, 'guide', '对话登记'],
  [/^\/api\/qy\/knowledge/i, 'knowledge', '知识卡问答'],
  [/^\/api\/sysadmin/i, 'sysadmin', '系统管理员'],
];
async function placeOf(sql, req) {
  const p = String(req?.originalUrl || req?.path || '');
  for (const [re, type, label] of PLACES) {
    const m = p.match(re);
    if (!m) continue;
    if (type === 'project' || type === 'ops') {
      const name = (await sql`SELECT name FROM projects WHERE id = ${m[1]}`)[0]?.name || '项目';
      return { placeType: type, placeKey: `${type}:${m[1]}`, placeLabel: type === 'ops' ? `${name} · 运营协同` : name };
    }
    return { placeType: type, placeKey: type, placeLabel: label };
  }
  return p ? { placeType: 'other', placeKey: 'other', placeLabel: '其他' } : { placeType: 'system', placeKey: 'system', placeLabel: '后台任务' };
}

export async function recordUsage(sql, e) {
  if (!sql) return;
  const s0 = currentScope();
  const req = s0.req;
  let s = { ...s0, userId: s0.userId || req?.user?.id, userName: s0.userName || req?.user?.full_name };
  if (!e.placeType && !s.placeType) { try { s = { ...s, ...(await placeOf(sql, req)) }; } catch { /* 场景识别失败只影响归类 */ } }
  const usage = e.usage && 'input' in e.usage ? e.usage : normalizeUsage(e.usage);
  const userId = e.userId || s.userId || null;
  try {
    let userName = e.userName || s.userName || '';
    if (!userName && userId) userName = (await sql`SELECT full_name FROM oa_users WHERE id = ${userId}`)[0]?.full_name || '';
    await sql`INSERT INTO ai_usage_events
      (user_id, user_name, agent, engine, model, place_type, place_key, place_label,
       input_tokens, output_tokens, cache_read_tokens, reasoning_tokens, usage_source, duration_ms, ok, source_ref)
      VALUES (${userId}, ${userName}, ${String(e.agent || s.agent || '').slice(0, 80)}, ${e.engine || ''}, ${String(e.model || '').slice(0, 80)},
        ${e.placeType || s.placeType || 'other'}, ${String(e.placeKey || s.placeKey || '').slice(0, 120)}, ${String(e.placeLabel || s.placeLabel || '').slice(0, 120)},
        ${usage ? usage.input : 0}, ${usage ? usage.output : 0}, ${usage ? usage.cacheRead : 0}, ${usage ? usage.reasoning : 0},
        ${usage ? 'provider' : 'none'}, ${e.ms != null ? Math.round(e.ms) : null}, ${e.ok !== false}, ${e.sourceRef || null})
      ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING`;
  } catch (err) {
    console.error('[ai-usage] record failed:', err.message);
  }
}
