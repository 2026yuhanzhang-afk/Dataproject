/* 协同类内置 Agent 的引擎解析与真实调用。
   引擎由「系统 → 协同引擎」统一指定（auto / harness / model），
   解析逻辑见 lib/collab-engine.js；这里只负责拼 prompt 与跑一轮。 */

import { runAgentTurn } from './agent-runtime.js';
import { resolveCollabEngine, readCollabEnginePref } from './collab-engine.js';
import { modelApiKey } from './llm.js';

export { resolveCollabEngine };

/* 协同对话的单轮上限。实测 Harness 单轮中位 133s、尾部更长，原来的 150s 是一半请求
   注定被砍的线；nignx 侧 proxy_read_timeout 已是 600s，够用。
   可用环境变量调整，不必改代码。 */
export const COLLAB_TIMEOUT_MS = Math.max(60000, Number(process.env.AIVESTOR_COLLAB_TIMEOUT_MS || 200000) || 200000);

/* 降级到基模时给用户看的一句说明：必须讲清「不含台账查询」，
   否则用户会以为这轮真的查过库 */
export function degradedNotice(error) {
  const why = String(error || '').replace(/\s+/g, ' ').slice(0, 80);
  return `⚠️ Harness 本轮未完成${why ? `（${why}）` : ''}，已改用基模作答：**本轮没有查台账**，`
    + '涉及金额、阶段、负责人等事实请以台账为准；需要真实数据请稍后重试或 @我重跑。\n\n';
}

export const COLLAB_AGENT_RULES = '要求：1) 紧扣提问人的原话和当前上下文回答，不要给通用模板话术；'
  + '2) 涉及金额、日期、阶段、负责人等事实，优先用本轮可用工具从平台台账取真实数据，并在回答里说明数据来源；'
  + '拿不到就说拿不到，禁止编造，禁止把推测、上下文片段表述成「查询结果」；'
  + '3) 先给结论，再给依据，必要时用表格；'
  + '4) 所有新增、修改、删除、审批等写操作，必须先复述对象、动作和影响，得到用户明确确认后才能执行。';

/* 拼一段统一的 system prompt */
export function buildCollabSystem({ agentName, agentRole, focus, scopeLine, contextLines = [], kbNames = '', rules = [] }) {
  return [
    `你是乔天数据治理平台协同空间中的「${agentName}」，角色：${agentRole || '协同智能体'}${focus ? `，专业侧重：${focus}` : ''}。`,
    scopeLine ? `${scopeLine}` : '',
    ...contextLines.filter(Boolean),
    kbNames ? `可用项目资料（知识库推荐 + 已核准的项目文档）：${kbNames}。` : '',
    rules.length ? `本空间沉淀的铁律 / 必须要求（回复时必须遵守）：\n${rules.map((r) => `- ${String(r.content || '').slice(0, 300)}`).join('\n')}` : '',
    COLLAB_AGENT_RULES,
  ].filter(Boolean).join('\n');
}

/* 真实调用一轮；失败返回空内容 + 错误，由调用方决定回退话术。
   auto 模式下 Harness 跑挂（超时/报错）会自动改用基模再跑一次：
   基模 3 秒出文，总比让用户等 200 秒后看到一段写死的模板强。 */
export async function liveAgentReply({ sql, userId, system, history = [], text, timeoutMs = COLLAB_TIMEOUT_MS }) {
  const engine = await resolveCollabEngine(sql);
  if (!engine || engine.kind === 'none') {
    return { content: '', engine: null, error: (engine && engine.error) || '未找到可用的 Harness 或基模' };
  }
  const harnessNote = '\n\n【引擎说明】本轮通过 Harness 执行：你可以运行 cli/aivestor-cli.js 的只读命令取真实数据'
    + '（可用：qy:workbench / qy:projects / qy:contracts / qy:metrics / health / whoami / companies / approvals / flows），'
    + '也可用只读 GET 接口补充核对，并在回答里说明用了哪个命令或接口。';
  const modelNote = '\n\n【引擎说明】本轮为基模直连，你没有任何命令行、接口或台账查询能力；'
    + '上一条消息给出的空间上下文是唯一可用信息。严禁声称「执行了 CLI 命令」「调用了某接口」「查了台账」「重跑一次」之类并未发生的动作，'
    + '只能表述为「依据当前空间上下文」；缺哪项数据就直接说缺，不要用推测补位。';

  const runOnce = () => (engine.kind === 'harness'
    ? runAgentTurn({
      sql,
      agent: { harness_id: engine.row.id, name: `协同/${engine.label || 'Harness'}` },
      userId,
      system: `${system}${harnessNote}`,
      history,
      text,
      timeoutMs,
    })
    : runAgentTurn({
      sql,
      agent: { name: `协同/${engine.label || '基模'}` },
      userId,
      system: `${system}${modelNote}`,
      history,
      text,
      model: engine.row,
      apiKey: modelApiKey(engine.row),
      timeoutMs,
    }));

  /* 一次失败不再直接降级成「未连上 Harness」那种空响应：
     先重试一次（超时除外，否则用户白等两倍时间），仍失败则把真实原因带回调用方 */
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await runOnce();
      const content = String(result.content || '').trim();
      if (content) return { content, engine, error: '' };
      lastError = '模型返回空内容';
    } catch (error) {
      lastError = String((error && error.message) || error);
      if (/超时/.test(lastError)) break;
      console.warn('[collab] 引擎调用失败（第 ' + (attempt + 1) + ' 次）：' + lastError.slice(0, 300));
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 700));
  }

  /* Harness 失败 → auto 模式下换基模兜底。刻意不在「仅 Harness」模式里做：
     那种模式是管理员显式选择「宁可报错也不换引擎」，偷偷换掉等于骗人。 */
  if (engine.kind === 'harness') {
    const pref = await readCollabEnginePref(sql);
    if (pref.mode !== 'harness') {
      const fb = await pickFallbackModel(sql, pref.model_id);
      if (fb) {
        try {
          const result = await runAgentTurn({
            sql,
            agent: { name: `协同/兜底 ${fb.name || fb.model_id}` },
            userId,
            system: `${system}${modelNote}`,
            history,
            text,
            model: fb,
            apiKey: modelApiKey(fb),
            timeoutMs: Math.min(timeoutMs, 90000),
          });
          const content = String(result.content || '').trim();
          if (content) {
            console.warn('[collab] Harness 失败，已降级基模作答：' + lastError.slice(0, 200));
            return { content, engine: { kind: 'model', row: fb, label: fb.name || fb.model_id }, error: lastError, degraded: lastError };
          }
          lastError = `${lastError}；基模兜底也只回了空内容`;
        } catch (error) {
          lastError = `${lastError}；基模兜底失败：${String((error && error.message) || error).slice(0, 160)}`;
        }
      } else {
        lastError = `${lastError}；没有可用的基模可兜底`;
      }
    }
  }

  return { content: '', engine, error: lastError, degraded: '' };
}

/* 兜底基模：优先用「协同引擎」里指定的那个，否则取第一个启用且配了 Key 的基模 */
async function pickFallbackModel(sql, preferredId) {
  try {
    if (preferredId) {
      const rows = await sql`SELECT * FROM ai_models WHERE id = ${preferredId} LIMIT 1`;
      if (rows[0] && modelApiKey(rows[0])) return rows[0];
    }
    const rows = await sql`SELECT * FROM ai_models WHERE status = 'active' ORDER BY sort, created_at`;
    for (const m of rows) if (modelApiKey(m)) return m;
  } catch { /* 表缺失或查询失败：当作没有可兜底模型 */ }
  return null;
}
