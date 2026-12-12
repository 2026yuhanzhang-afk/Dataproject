/**
 * 系统工具箱 · 事件监听器
 * 负责把平台事件、Webhook 事件与“条件触发”任务连接起来。
 * 任务设置只保存触发条件与监听事件类型，真正的监听由本模块统一分发。
 */
import crypto from 'node:crypto';

export const EVENT_DEFINITIONS = [
  {
    key: 'project.created', label: '项目创建',
    description: '新增项目、完成立项或项目进入管线时触发。',
    keywords: ['项目创建', '新建项目', '新增项目', '项目立项', '完成立项', '立项通过', '进入管线'],
  },
  {
    key: 'project.stage_changed', label: '项目阶段变更',
    description: '项目阶段、轮次或推进状态发生变化时触发。',
    keywords: ['项目阶段', '阶段变更', '阶段变化', '推进项目', '项目推进', '轮次变化', '进入下一阶段'],
  },
  {
    key: 'fund.transaction.created', label: '基金交易新增',
    description: '新增投资记录、退出记录或基金资金流水时触发。',
    keywords: ['基金交易', '投资记录', '退出记录', '新增投资', '新增退出', '出资', '退出回款', '资金流水'],
  },
  {
    key: 'fund.transaction.approved', label: '基金交易审批通过',
    description: '投资/退出交易的变更审批通过后触发。',
    keywords: ['交易审批', '投资审批', '退出审批', '交易审批通过', '变更审批通过'],
  },
  {
    key: 'approval.completed', label: '审批完成',
    description: '任意审批单通过、驳回或结束时触发。',
    keywords: ['审批完成', '审批通过', '审批结束', '审批驳回', '流程结束', '审批结果'],
  },
  {
    key: 'mail.received', label: '收到新邮件',
    description: '邮箱同步到新邮件时触发。',
    keywords: ['收到邮件', '新邮件', '邮件到达', '收件箱', '邮件同步'],
  },
  {
    key: 'calendar.event.created', label: '新建日程',
    description: '新建日程、会议或邀请时触发。',
    keywords: ['新建日程', '新增日程', '创建日程', '新建会议', '会议邀请', '日程创建'],
  },
  {
    key: 'task.completed', label: '任务执行完成',
    description: '任意任务执行结束（成功或失败）时触发。',
    keywords: ['任务完成', '任务执行完成', '任务结束', '任务失败', '任务运行结束'],
  },
  {
    key: 'custom', label: '自定义事件',
    description: '由外部系统或系统工具箱通过事件接口推送的自定义事件。',
    keywords: ['自定义事件', '外部事件', 'webhook', '接口推送', '第三方事件'],
  },
];

const EVENT_MAP = new Map(EVENT_DEFINITIONS.map((x) => [x.key, x]));
const handlers = new Set();
let recent = [];

export function eventLabel(type) {
  return EVENT_MAP.get(type)?.label || type || '自定义事件';
}

export function eventDefinition(type) {
  return EVENT_MAP.get(type) || EVENT_MAP.get('custom');
}

/** 根据触发条件描述推断监听事件类型。 */
export function inferEvent(condition) {
  const text = String(condition || '').toLowerCase();
  if (!text.trim()) return 'custom';
  let best = { key: 'custom', score: 0 };
  for (const def of EVENT_DEFINITIONS) {
    let score = 0;
    for (const word of def.keywords) {
      if (text.includes(String(word).toLowerCase())) score += Math.max(1, word.length);
    }
    if (score > best.score) best = { key: def.key, score };
  }
  return best.key;
}

export function onEvent(handler) {
  if (typeof handler !== 'function') return () => {};
  handlers.add(handler);
  return () => handlers.delete(handler);
}

export async function emitEvent(type, payload = {}, source = 'system') {
  const event = {
    id: crypto.randomUUID(),
    type: String(type || 'custom').trim() || 'custom',
    payload: payload && typeof payload === 'object' ? payload : { value: payload },
    source: String(source || 'system').slice(0, 80),
    at: new Date().toISOString(),
  };
  recent = [event, ...recent].slice(0, 50);
  const results = await Promise.allSettled([...handlers].map((fn) => fn(event)));
  const errors = results.filter((x) => x.status === 'rejected').map((x) => String(x.reason?.message || x.reason));
  return { event, errors };
}

export function recentEvents() {
  return recent.slice();
}

function scriptComment(text) {
  return String(text || '').replace(/\*\//g, '* /').slice(0, 1200);
}

/**
 * 生成条件触发任务的可执行监听脚本。
 * 优先调用 OpenAI 兼容的模型接口（默认 DeepSeek），未配置时使用内置生成器，
 * 保证任务在离线或未配置模型密钥时也能保存并运行。
 */
export async function generateListenerScript({ condition, eventType, taskName }) {
  const fallback = buildListenerScript({ condition, eventType, taskName });
  const endpoint = String(process.env.TASK_AI_ENDPOINT || '').trim();
  const apiKey = String(process.env.TASK_AI_API_KEY || '').trim();
  if (!endpoint || !apiKey) return { code: fallback, provider: 'builtin' };
  try {
    const url = endpoint.replace(/\/$/, '') + '/chat/completions';
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: process.env.TASK_AI_MODEL || 'deepseek-flash',
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: [
              '你是 OA 系统的任务脚本生成器，只输出一个可直接运行的 Node.js ESM 脚本，不要 Markdown 代码围栏。',
              '脚本通过 process.env.EVENT_TYPE、EVENT_PAYLOAD、EVENT_ID、TASK_CONDITION 读取事件。',
              '必须从 process.env.TASK_HELPERS 动态 import runAction，并调用 runAction("event_ack", {...}) 回写处理结果。',
              '脚本最长运行 5 分钟，不能读取本机敏感文件，不能访问未授权网络。',
            ].join('\n'),
          },
          {
            role: 'user',
            content: `任务名称：${taskName}\n监听事件：${eventType}\n触发条件：${condition}\n请生成监听脚本。`,
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`模型接口 HTTP ${res.status}`);
    const body = await res.json();
    let code = String(body?.choices?.[0]?.message?.content || '').trim();
    code = code.replace(/^```(?:js|javascript|mjs)?\s*/i, '').replace(/\s*```$/, '').trim();
    if (!code || !code.includes('runAction')) throw new Error('模型返回的脚本不完整');
    return { code, provider: 'ai' };
  } catch (err) {
    console.error('task listener ai fallback', err.message);
    return { code: fallback, provider: 'builtin', warning: err.message };
  }
}

export function buildListenerScript({ condition, eventType, taskName }) {
  const safeCondition = scriptComment(condition);
  const safeName = scriptComment(taskName || '条件触发任务');
  const safeType = scriptComment(eventType || 'custom');
  return [
    '/**',
    ` * ${safeName}`,
    ` * 触发条件：${safeCondition}`,
    ` * 监听事件：${safeEventLabel(safeType)}（${safeType}）`,
    ' * 本脚本由任务设置根据触发条件自动生成，由系统工具箱「事件监听器」调用。',
    ' */',
    "import { pathToFileURL } from 'node:url';",
    "const { runAction } = await import(pathToFileURL(process.env.TASK_HELPERS).href);",
    '',
    'const parse = (value) => {',
    '  if (!value) return {};',
    '  try { return JSON.parse(value); } catch { return { raw: String(value) }; }',
    '};',
    '',
    "const eventType = process.env.EVENT_TYPE || '" + safeType + "';",
    'const eventId = process.env.EVENT_ID || "";',
    'const condition = process.env.TASK_CONDITION || ' + JSON.stringify(safeCondition) + ';',
    'const payload = parse(process.env.EVENT_PAYLOAD);',
    '',
    'console.log(`[事件监听器] 命中事件：${eventType}`);',
    'console.log(`[触发条件] ${condition}`);',
    'console.log(`[事件内容] ${JSON.stringify(payload).slice(0, 2000)}`);',
    '',
    'const data = await runAction("event_ack", {',
    '  event_id: eventId,',
    '  event_type: eventType,',
    '  condition,',
    '  payload,',
    '});',
    'console.log(`[事件监听器] 已记录并确认，事件编号：${data?.id || eventId || "ok"}`);',
  ].join('\n');
}

function safeEventLabel(type) {
  return eventLabel(type).replace(/\*\//g, '* /');
}
