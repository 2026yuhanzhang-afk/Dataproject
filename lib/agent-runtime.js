import { chatCompletion, modelApiKey } from './llm.js';
import { loadHarness, runHarnessHeadless } from './harness.js';
import { writeOperationLog } from './audit-log.js';
import { recordUsage } from './ai-usage.js';

function clip(value, max) {
  const text = String(value || '').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function buildHarnessPrompt({ system, history, text }) {
  const transcript = (Array.isArray(history) ? history : [])
    .filter((m) => m && ['user', 'assistant'].includes(m.role) && String(m.content || '').trim())
    .map((m) => `${m.role === 'user' ? '用户' : '助理'}：${clip(m.content, 6000)}`)
    .join('\n\n');
  return [
    clip(system, 12000),
    '',
    '【本话题对话历史】',
    transcript || '（暂无）',
    '',
    '【当前用户消息】',
    clip(text, 8000),
    '',
    '请直接回复当前用户。你可以调用本机 CLI 和投行 OA 接口；涉及 OA 操作时遵循 aivestor-oa 技能。',
    '所有新增、修改、删除、审批、预订等写操作，必须先复述对象、动作和影响，得到用户明确确认后才能执行，不能擅自写数据。',
  ].join('\n');
}

/* 执行器记账：DSH 验收要求「操作日志里能看到 runtime」。
   这条日志与 HTTP 中间件那条（runtime 为空）不是一回事——它记的是「这一轮到底谁在跑」，
   所以每次 Agent 回复都会单独落一行，actor_type=agent。失败也要记，否则看不到「切了引擎但全挂了」。 */
function logAgentTurn({ sql, agent, userId, engine, harness, startedAt, statusCode, error }) {
  if (!sql) return;
  const runtime = engine === 'harness' ? 'dsh' : engine === 'model' ? 'model' : null;
  const detailParts = [];
  if (runtime) detailParts.push(`执行器=${runtime}`);
  if (harness) detailParts.push(`harness=${harness}`);
  if (agent && agent.name) detailParts.push(`agent=${agent.name}`);
  if (error) detailParts.push(`错误=${clip(error, 120)}`);
  writeOperationLog(sql, {
    actor_type: 'agent',
    actor_id: userId || null,
    actor_name: (agent && agent.name) || 'Agent',
    action: 'AI 回复',
    resource: `agent:${(agent && agent.name) || '-'}`,
    detail: detailParts.join(' · '),
    status_code: statusCode,
    duration_ms: startedAt ? Date.now() - startedAt : null,
    runtime,
  });
}

export async function runAgentTurn({
  sql,
  agent,
  userId,
  system,
  history = [],
  text,
  model = null,
  apiKey = '',
  timeoutMs = 180000,
  workdir = '',
}) {
  const promptText = String(text || '').trim();
  if (!promptText) throw new Error('消息内容不能为空');
  const startedAt = Date.now();
  const base = { sql, agent, userId, startedAt };

  if (agent && agent.harness_id) {
    const harness = await loadHarness(sql, agent.harness_id);
    if (!harness) throw new Error('当前 Agent 绑定的 Harness 不存在');
    try {
      const result = await runHarnessHeadless({
        sql,
        row: harness,
        prompt: buildHarnessPrompt({ system, history, text: promptText }),
        userId,
        timeoutMs,
        workdir,
      });
      logAgentTurn({ ...base, engine: 'harness', harness: harness.name || harness.id, statusCode: 200 });
      await recordUsage(sql, { userId, agent: agent && agent.name, engine: 'harness', model: result.model || harness.model || '', usage: result.usage, sourceRef: result.usageRef, ms: Date.now() - startedAt });
      return { ...result, engine: 'harness', harness: harness.name || harness.id };
    } catch (e) {
      logAgentTurn({ ...base, engine: 'harness', harness: harness.name || harness.id, statusCode: 500, error: e.message });
      await recordUsage(sql, { userId, agent: agent && agent.name, engine: 'harness', model: harness.model || '', usage: e.usage, ms: Date.now() - startedAt, ok: false });
      throw e;
    }
  }

  if (!model) throw new Error('当前 Agent 未选择基模或 Harness');
  const key = apiKey || modelApiKey(model);
  if (!key) throw new Error(`基模未配置 API Key：${model.name || model.model_id}`);
  const modelLabel = model.name || model.model_id;
  try {
    const result = await chatCompletion({
      baseUrl: model.base_url,
      apiKey: key,
      model: model.model_id,
      messages: [
        { role: 'system', content: system },
        ...(Array.isArray(history) ? history : []),
        { role: 'user', content: promptText },
      ],
      temperature: model.temperature == null ? 0.3 : Number(model.temperature),
      maxTokens: model.max_tokens || 4096,
      timeoutMs,
    });
    logAgentTurn({ ...base, engine: 'model', harness: modelLabel, statusCode: 200 });
    await recordUsage(sql, { userId, agent: agent && agent.name, engine: 'model', model: modelLabel, usage: result.usage, ms: Date.now() - startedAt });
    return { ...result, engine: 'model' };
  } catch (e) {
    logAgentTurn({ ...base, engine: 'model', harness: modelLabel, statusCode: 500, error: e.message });
    await recordUsage(sql, { userId, agent: agent && agent.name, engine: 'model', model: modelLabel, ms: Date.now() - startedAt, ok: false });
    throw e;
  }
}
