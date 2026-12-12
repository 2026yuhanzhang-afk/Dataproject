import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  EVENT_DEFINITIONS,
  eventLabel,
  inferEvent,
  generateListenerScript,
  emitEvent,
  onEvent,
  recentEvents,
} from './event-listener.js';
import { ensureAssistantSourceTopic } from './assistant.js';

const FREQUENCIES = new Set(['year', 'quarter', 'month', 'week', 'day', 'condition']);
const MODES = new Set(['program', 'agent']);
const SCRIPT_LANGUAGES = new Set(['node', 'python']);
const MINUTES = new Set([0, 15, 30, 45]);
const WEEKDAYS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const STATUS_LABELS = { success: '成功', failed: '失败', running: '运行中', dispatched: '已分派' };
const MODE_LABELS = { program: '程序', agent: '智能体' };
const SCRIPT_LABELS = { node: 'Node.js', python: 'Python' };
const PROTECTED_SYSTEM_TASKS = new Set(['frontier_scan', 'scientist_scan', 'system_backup']);
const SYSTEM_TASK_KEYS = new Set(['frontier_scan', 'scientist_scan', 'system_backup', 'history_cleanup']);
const isProtectedSystemTask = (task) => PROTECTED_SYSTEM_TASKS.has(String(task?.builtin_key || ''));
const isTaggedSystemTask = (task) => SYSTEM_TASK_KEYS.has(String(task?.builtin_key || ''));

const PERSONAL_TASK_PERMISSIONS = [
  { key: 'web', label: '网络检索', detail: '检索公开网页、行业与公司信息，并保存检索结果摘要。' },
  { key: 'mail', label: '个人邮箱操作', detail: '同步、接收、下载附件、删除、回复、发送、标记，仅限当前用户本人的邮箱。' },
  { key: 'calendar', label: '个人日程表操作', detail: '读取、新建、调整本人日程与提醒。' },
  { key: 'attendance', label: '申请补卡', detail: '发起本人补卡申请，填写补卡日期、时段与事由。' },
  { key: 'message', label: '发送站内消息', detail: '向消息中心、个人助理、团队协同的对话窗口发送消息。' },
  { key: 'weekly', label: '提交个人周报', detail: '汇总本周工作并提交个人周报。' },
  { key: 'approval', label: '代理处理审批', detail: '按本人指令处理待办审批；资金、合同、用印等高风险审批须本人确认。' },
  { key: 'travel', label: '代理差旅订票', detail: '查询行程并预订差旅，可接入携程商旅 MCP；不接入支付，付款环节由用户接管（如弹窗支付码）。' },
  { key: 'invoice', label: '发票分类与报销', detail: '发票分类、归档、统计，并发起报销。' },
];
const PERSONAL_TASK_DENIED = [
  '读取、修改或删除其他用户的数据',
  '删除程序文件、配置表、数据表、知识库文件、项目文件',
  '修改系统权限、角色、账号或审批配置',
  '直接支付、转账或绕过用户确认完成付款',
  '访问未授权的外部系统或使用未授权凭证',
];
const SYSTEM_TASK_BOUNDARY = [
  '仅管理任务配置与运行状态：创建、编辑、启停、模拟运行、查看运行日志',
  '仅调用已注册的受控动作，如数据备份、月度考勤汇总、假期额度发放、历史对话清理',
  '所有执行结果写入运行日志，保留可追溯记录',
];
const SYSTEM_TASK_DENIED = [
  '删除或覆盖程序文件、脚本、依赖、部署文件',
  '删除或修改配置表、数据表、数据库记录、备份',
  '删除或覆盖知识库文件、项目文件、上传附件',
  '清空目录、批量删除、DROP / TRUNCATE 等破坏性操作',
  '修改系统权限、角色、账号或审批配置',
  '读取或外传密钥、环境变量等敏感凭证',
];
const TASK_PERMISSION_HINTS = {
  web: ['检索', '搜索', '查询资料', '查一下', '网页', '行业信息', '公司信息'],
  mail: ['邮件', '邮箱', '收件', '发件', '附件', '邮件标记'],
  calendar: ['日程', '日历', '会议提醒', '日程冲突'],
  attendance: ['补卡', '考勤', '打卡'],
  message: ['消息中心', '个人助理', '团队协同', '发消息', '站内通知'],
  weekly: ['周报'],
  approval: ['审批', '待办', '审核', '驳回', '通过申请'],
  travel: ['差旅', '订票', '机票', '酒店', '火车票', '行程规划'],
  invoice: ['发票', '报销'],
};

function permissionLabels(content) {
  return Object.entries(TASK_PERMISSION_HINTS)
    .filter(([, hints]) => hints.some((hint) => content.includes(hint)))
    .map(([key]) => key);
}

function inferTaskMode(content, scope) {
  const wantsProgram = /(脚本|命令行|批处理|固定指令|定时备份|执行程序)/.test(content);
  const wantsAgent = /(判断|分析|总结|整理|撰写|生成|回复|阅读|理解|识别|分类|审核|规划|建议|邮件|日程|发票|周报|审批|差旅|检索|搜索|对话)/.test(content);
  if (wantsProgram && !wantsAgent) return 'program';
  if (scope === 'personal') return 'agent';
  if (wantsProgram && /(备份|考勤汇总|额度发放|额度清零)/.test(content)) return 'program';
  return 'agent';
}

function programCodeFor(content) {
  const action = /(数据备份|备份数据|系统备份)/.test(content)
    ? { key: 'system_backup', done: "'数据备份完成：' + (data.id || '未知备份包')" }
    : (/(月度考勤|考勤汇总|考勤表)/.test(content)
      ? { key: 'attendance_monthly', done: "'月度考勤表制作完成：' + data.month + '，共 ' + data.users + ' 人'" }
      : (/(假期额度|年假额度|额度发放|额度清零)/.test(content)
        ? { key: 'leave_quota_monthly', done: "'假期额度处理完成：检查 ' + data.checked + ' 条'" }
        : null));
  if (!action) return '';
  return [
    "import { pathToFileURL } from 'node:url';",
    "const { runAction } = await import(pathToFileURL(process.env.APP_ROOT + '/scripts/task-helpers.mjs').href);",
    `const data = await runAction('${action.key}');`,
    `console.log(${action.done});`,
  ].join('\n');
}

function buildTaskName(content) {
  const first = content.split(/[。；;！？!?\n]/)[0] || '新任务';
  return first
    .replace(/^(请|帮我|麻烦|每天|每周|每月|每季|定时|自动|定期)\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20) || '新任务';
}

function buildTaskDescription(content, scope, notes) {
  let desc = content.trim();
  if (!/[。！？.!?]$/.test(desc)) desc += '。';
  desc += scope === 'personal'
    ? '\n\n执行边界：仅操作当前登录用户本人的数据；支付、转账等资金动作必须由本人接管，不得自动完成。'
    : '\n\n执行边界：仅管理任务配置与运行状态；严禁删除或覆盖程序文件、配置表、数据表、知识库文件、项目文件等重要文件和数据。';
  if (notes.length) desc += `\n补充约束：${notes.join('；')}。`;
  return desc;
}

function buildSkillDraft(name, content, scope, matched) {
  const labels = matched.map((key) => PERSONAL_TASK_PERMISSIONS.find((p) => p.key === key)?.label).filter(Boolean);
  return [
    `# ${name} · 执行 Skill`,
    '',
    '## 适用场景',
    content.trim(),
    '',
    '## 权限边界',
    scope === 'personal'
      ? `仅使用本人授权能力：${labels.length ? labels.join('、') : '内容生成，不读取业务数据'}。禁止读取其他用户数据、直接支付或修改系统权限。`
      : '仅管理任务配置与运行；严禁删除程序文件、配置表、数据表、知识库文件、项目文件。',
    '',
    '## 执行步骤',
    '1. 读取任务配置，确认执行对象、时间范围与输出位置。',
    `2. 仅调用已授权能力：${labels.length ? labels.join('、') : '内容生成'}。`,
    '3. 对结果去重、校验，并记录异常与待人工确认项。',
    '4. 输出结构化结果，写入任务运行日志。',
    '',
    '## 输出要求',
    '- 结果摘要、处理明细、异常清单、待人工确认项。',
    '- 遇到支付、删除、权限变更等高风险动作立即停止并请求用户确认。',
  ].join('\n');
}

function assertSystemTaskSafe(code) {
  const source = String(code || '');
  const rules = [
    [/\b(?:fs\.)?(?:rm|rmSync|unlink|unlinkSync|rmdir|rmdirSync|truncate|truncateSync)\s*\(/, '删除或清空文件'],
    [/\brimraf(?:Sync)?\s*\(/, '批量删除目录'],
    [/\b(?:DROP|TRUNCATE)\s+(?:TABLE|DATABASE|SCHEMA)\b/i, '破坏性数据库语句'],
    [/\bDELETE\s+FROM\b/i, '删除数据表记录'],
    [/\bremove-item\b/i, '删除文件或目录'],
    [/\b(?:child_process|execSync|spawnSync|execFileSync)\b/, '调用系统命令壳'],
  ];
  const hit = rules.find(([re]) => re.test(source));
  if (hit) throw Object.assign(new Error(`任务脚本包含禁止操作：${hit[1]}`), { statusCode: 400 });
}

function analyzeTaskRequest(scope, raw) {  const content = clean(raw, 4000).trim();
  if (!content) return { allowed: false, reply: '请先描述这个任务的用途。' };
  const blocked = [];
  const notes = [];
  const destructive = /(删除|清空|移除|抹除|覆盖|重写|格式化|drop|truncate|rm\s|del\s)/i.test(content)
    && /(程序文件|程序|脚本|代码文件|依赖|部署文件|配置表|配置文件|配置|数据表|数据库|数据记录|数据|知识库|项目文件|项目资料|附件|备份|上传文件|目录)/.test(content);
  if (destructive) {
    blocked.push(scope === 'personal'
      ? '涉及删除或覆盖程序、配置、数据、知识库或项目文件，超出个人任务权限'
      : '涉及删除或覆盖程序文件、配置表、数据表、知识库文件或项目文件');
  }
  if (scope === 'personal') {
    if (/(其他用户|别的用户|他人|别人的|全员|所有用户|全部用户)/.test(content)) {
      blocked.push('涉及读取或操作其他用户的数据');
    }
    if (/(修改|调整|授予|提升|重置|新增|删除).{0,8}(权限|角色|账号)|(权限|角色|账号).{0,8}(修改|调整|授予|提升|重置)/.test(content)) {
      blocked.push('涉及修改系统权限、角色或账号');
    }
    if (/(直接支付|自动支付|免确认支付|代付|转账|绕过.{0,4}确认)/.test(content)) {
      blocked.push('涉及直接支付、转账或绕过用户确认付款');
    }
    if (/(密钥|密码|access[_\s-]?key|token|环境变量|凭证)/i.test(content)) {
      blocked.push('涉及读取或使用未授权凭证');
    }
    if (/(差旅|订票|机票|酒店|火车票)/.test(content)) {
      notes.push('差旅预订不接入支付，付款环节由用户接管（如弹窗支付码）');
    }
    if (/(审批|用印|合同|付款|报销)/.test(content)) {
      notes.push('资金、合同、用印类审批须本人确认后执行');
    }
  } else if (/(权限|角色|账号).{0,8}(修改|授予|提升|重置)/.test(content)) {
    blocked.push('系统任务不得修改系统权限、角色或账号');
  }
  const matched = scope === 'personal' ? permissionLabels(content) : [];
  const allowed = blocked.length === 0;
  const suggestedMode = allowed ? inferTaskMode(content, scope) : '';
  const programCode = suggestedMode === 'program' ? programCodeFor(content) : '';
  const mode = suggestedMode === 'program' && !programCode ? 'agent' : suggestedMode;
  if (allowed && mode === 'agent' && suggestedMode === 'program') {
    notes.push('未匹配到可用的受控动作，已改为 Agent 执行');
  }
  if (allowed && scope === 'personal' && matched.length === 0) {
    notes.push('该任务不读取业务数据，仅做内容生成或计算');
  }
  let reply = '';
  if (!allowed) {
    const rules = scope === 'personal'
      ? `个人任务仅允许：${PERSONAL_TASK_PERMISSIONS.map((p) => p.label).join('、')}。`
      : '系统任务仅可管理任务配置与运行，且严禁删除程序文件、配置表、数据表、知识库文件、项目文件等重要文件和数据。';
    reply = `权限校验未通过：\n${blocked.map((x) => `· ${x}`).join('\n')}\n\n${rules}\n请缩小任务范围后重试。`;
  } else {
    const labels = matched.map((key) => PERSONAL_TASK_PERMISSIONS.find((p) => p.key === key)?.label).filter(Boolean);
    const basis = scope === 'personal'
      ? (labels.length
        ? `该任务涉及「${labels.join('、')}」，均在你本人的授权范围内。`
        : '该任务不读取业务数据，属于内容生成或计算类任务。')
      : '该任务仅管理任务配置与运行状态，不触碰程序文件、配置表、数据表、知识库文件或项目文件。';
    const caution = notes.length ? `\n\n注意：${notes.join('；')}。` : '';
    reply = `${scope === 'personal' ? '权限校验通过' : '安全边界校验通过'}：${basis}\n建议执行方式：${mode === 'agent' ? 'Agent，复杂判断、内容生成与跨模块协同更适合由 Agent 执行。' : '程序，任务规则固定，可由受控脚本稳定执行。'}\n已生成任务草案${mode === 'agent' ? '和 Skill 草案' : ''}，点击下方按钮可填入左侧表单。${caution}`;
  }
  const suggestion = allowed ? {
    name: buildTaskName(content),
    mode,
    description: buildTaskDescription(content, scope, notes),
    program_code: mode === 'program' ? programCode : '',
    skill_draft: mode === 'agent' ? buildSkillDraft(buildTaskName(content), content, scope, matched) : '',
    permission_labels: matched.map((key) => PERSONAL_TASK_PERMISSIONS.find((p) => p.key === key)?.label).filter(Boolean),
    notes,
  } : null;
  return { allowed, reply, suggestion, permissions: PERSONAL_TASK_PERMISSIONS, denied: PERSONAL_TASK_DENIED };
}

const pad = (n) => String(n).padStart(2, '0');
const clean = (v, max = 2000) => String(v == null ? '' : v).slice(0, max);
const bool = (v, fallback = true) => (v == null ? fallback : Boolean(v));

function monthDays(year, month) {
  return new Date(year, month, 0).getDate();
}
function quarterDays(year, quarter) {
  return new Date(year, (quarter + 1) * 3, 0).getDate();
}
function localDate(year, month, day, hour, minute) {
  return new Date(year, month - 1, day, Number(hour) || 0, Number(minute) || 0, 0, 0);
}
function previousMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function scheduleText(t) {
  const time = `${pad(t.hour)}:${pad(t.minute)}`;
  if (t.frequency === 'condition') return t.trigger_condition || '条件触发';
  if (t.frequency === 'year') return `每年 ${t.month} 月 ${t.day} 日 ${time}`;
  if (t.frequency === 'quarter') return `每季${t.day_type === 'last' ? `倒数第 ${t.day} 日` : `第 ${t.day} 日`} ${time}`;
  if (t.frequency === 'month') return `每月${t.day_type === 'last' ? `倒数第 ${t.day} 日` : `第 ${t.day} 日`} ${time}`;
  if (t.frequency === 'week') return `每${WEEKDAYS[t.weekday] || '周一'} ${time}`;
  return `每天 ${time}`;
}

/**
 * 计算下一次执行时间。所有时间按服务器本地时区（当前部署为中国标准时间）计算。
 * 每季的“第 N 日”在小月自动落到该周期最后一天；“倒数第 N 日”同样按周期实际天数计算。 */
function nextRun(t, from = new Date()) {
  if (t.frequency === 'condition') throw new Error('条件触发任务由事件监听器触发，不计算定时执行时间');
  const hour = Number(t.hour);
  const minute = Number(t.minute);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !MINUTES.has(Number(minute))) {
    throw new Error('执行时间不合法');
  }
  if (t.frequency === 'day') {
    const d = new Date(from);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= from.getTime()) d.setDate(d.getDate() + 1);
    return d;
  }
  if (t.frequency === 'week') {
    const target = Number(t.weekday) === 7 ? 0 : Number(t.weekday);
    const d = new Date(from);
    const delta = (target - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + delta);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= from.getTime()) d.setDate(d.getDate() + 7);
    return d;
  }
  if (t.frequency === 'month') {
    let year = from.getFullYear();
    let month = from.getMonth() + 1;
    for (let i = 0; i < 14; i += 1) {
      const dim = monthDays(year, month);
      const day = t.day_type === 'last' ? dim - Number(t.day) + 1 : Math.min(Number(t.day), dim);
      const d = localDate(year, month, Math.max(1, day), hour, minute);
      if (d.getTime() > from.getTime()) return d;
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
  }
  if (t.frequency === 'quarter') {
    let year = from.getFullYear();
    let quarter = Math.floor(from.getMonth() / 3);
    for (let i = 0; i < 8; i += 1) {
      const qd = quarterDays(year, quarter);
      const day = t.day_type === 'last' ? qd - Number(t.day) + 1 : Math.min(Number(t.day), qd);
      const d = localDate(year, quarter * 3 + 1, Math.max(1, day), hour, minute);
      if (d.getTime() > from.getTime()) return d;
      quarter += 1;
      if (quarter > 3) { quarter = 0; year += 1; }
    }
  }
  if (t.frequency === 'year') {
    let year = from.getFullYear();
    for (let i = 0; i < 3; i += 1) {
      const dim = monthDays(year, Number(t.month));
      if (Number(t.month) === 2 && Number(t.day) === 29) throw new Error('年度任务不能设置在 2 月 29 日');
      if (Number(t.day) > dim) throw new Error(`${Number(t.month)} 月没有第 ${Number(t.day)} 日`);
      const d = localDate(year, Number(t.month), Number(t.day), hour, minute);
      if (d.getTime() > from.getTime()) return d;
      year += 1;
    }
  }
  throw new Error('无法计算下一次执行时间');
}

function nextRunIso(t, from = new Date()) {
  try { return nextRun(t, from).toISOString(); } catch { return null; }
}

function normalizeInput(body, existing = null) {
  const pick = (key, fallback) => (body[key] !== undefined ? body[key] : fallback);
  const name = clean(pick('name', existing?.name), 80).trim();
  if (!name) throw new Error('请填写任务名称');
  let mode = String(pick('mode', existing?.mode || 'program'));
  if (!MODES.has(mode)) throw new Error('执行方式无效');
  const frequency = String(pick('frequency', existing?.frequency || 'day'));
  if (!FREQUENCIES.has(frequency)) throw new Error('启动频率无效');
  // 条件触发任务由 AI 生成监听脚本，执行方式固定为程序。
  if (frequency === 'condition') mode = 'program';
  const description = clean(pick('description', existing?.description || ''), 3000);
  const enabled = bool(pick('enabled', existing?.enabled), true);
  const hour = Number(pick('hour', existing?.hour ?? 0));
  const minute = Number(pick('minute', existing?.minute ?? 0));
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error('执行小时需在 0-23 之间');
  if (!MINUTES.has(minute)) throw new Error('执行分钟只能选择 00 / 15 / 30 / 45');

  const out = {
    name, mode, frequency, description, enabled, hour, minute,
    month: null, day: null, day_type: 'day', weekday: null,
    trigger_condition: null, trigger_event: null,
    agent_id: null, mcp_ids: [], skill_ids: [], program_code: null, script_language: 'node',
  };

  if (frequency === 'condition') {
    out.trigger_condition = clean(pick('trigger_condition', existing?.trigger_condition || ''), 2000).trim();
    if (!out.trigger_condition) throw new Error('条件触发任务需要填写触发条件');
    out.trigger_event = inferEvent(out.trigger_condition);
    out.hour = 0;
    out.minute = 0;
  }

  if (mode === 'program') {
    out.script_language = String(pick('script_language', existing?.script_language || 'node'));
    if (!SCRIPT_LANGUAGES.has(out.script_language)) throw new Error('脚本语言无效');
    out.program_code = clean(pick('program_code', existing?.program_code || ''), 200000);
    if (!out.program_code.trim() && frequency !== 'condition') throw new Error('程序任务需要填写脚本代码');
  } else {
    out.agent_id = pick('agent_id', existing?.agent_id) || null;
    if (!out.agent_id) throw new Error('请选择执行任务的智能体');
    if (!description.trim()) throw new Error('智能体任务需要填写任务描述');
    const mcpIds = pick('mcp_ids', existing?.mcp_ids || []);
    const skillIds = pick('skill_ids', existing?.skill_ids || []);
    out.mcp_ids = Array.isArray(mcpIds) ? [...new Set(mcpIds.map(String).filter(Boolean))] : [];
    out.skill_ids = Array.isArray(skillIds) ? [...new Set(skillIds.map(String).filter(Boolean))] : [];
  }

  if (frequency === 'condition') {
    // 条件触发不参与定时计算，日期字段保持为空。
  } else if (frequency === 'year') {
    out.month = Number(pick('month', existing?.month));
    out.day = Number(pick('day', existing?.day));
    out.day_type = 'day';
    if (!Number.isInteger(out.month) || out.month < 1 || out.month > 12) throw new Error('月份需在 1-12 之间');
    if (!Number.isInteger(out.day) || out.day < 1 || out.day > 31) throw new Error('日期需在 1-31 之间');
    if (out.month === 2 && out.day === 29) throw new Error('年度任务不能设置在 2 月 29 日');
    if (out.day > monthDays(2025, out.month)) throw new Error(`${out.month} 月没有第 ${out.day} 日`);
  } else if (frequency === 'quarter') {
    out.day_type = String(pick('day_type', existing?.day_type || 'day')) === 'last' ? 'last' : 'day';
    out.day = Number(pick('day', existing?.day));
    if (!Number.isInteger(out.day) || out.day < 1 || out.day > 46) throw new Error('每季日期需在 1-46 之间');
  } else if (frequency === 'month') {
    out.day_type = String(pick('day_type', existing?.day_type || 'day')) === 'last' ? 'last' : 'day';
    out.day = Number(pick('day', existing?.day));
    if (!Number.isInteger(out.day) || out.day < 1 || out.day > 16) throw new Error('每月日期需在 1-16 之间');
  } else if (frequency === 'week') {
    out.weekday = Number(pick('weekday', existing?.weekday || 1));
    if (!Number.isInteger(out.weekday) || out.weekday < 1 || out.weekday > 7) throw new Error('星期需在周一至周日之间');
  }
  return out;
}

async function prepareConditionScript(task) {
  if (task.frequency !== 'condition') return task;
  const generated = await generateListenerScript({
    condition: task.trigger_condition,
    eventType: task.trigger_event,
    taskName: task.name,
  });
  task.program_code = generated.code;
  task.script_language = 'node';
  task.script_generated_by = generated.provider;
  return task;
}

function decorate(row, maps) {
  const mcpIds = Array.isArray(row.mcp_ids) ? row.mcp_ids : [];
  const skillIds = Array.isArray(row.skill_ids) ? row.skill_ids : [];
  return {
    ...row,
    mcp_ids: mcpIds,
    skill_ids: skillIds,
    mode_label: MODE_LABELS[row.mode] || row.mode,
    script_language: row.script_language || 'node',
    script_language_label: SCRIPT_LABELS[row.script_language || 'node'] || 'Node.js',
    schedule_text: scheduleText(row),
    trigger_condition: row.trigger_condition || '',
    trigger_event: row.trigger_event || (row.frequency === 'condition' ? inferEvent(row.trigger_condition) : ''),
    trigger_event_label: row.frequency === 'condition' ? eventLabel(row.trigger_event || inferEvent(row.trigger_condition)) : '',
    status_label: row.enabled ? '启用' : '停用',
    system_locked: isProtectedSystemTask(row),
    system_task: isTaggedSystemTask(row),
    last_status_label: STATUS_LABELS[row.last_status] || '—',
    agent_name: row.agent_name || maps.agentNames.get(row.agent_id) || '',
    mcp_names: mcpIds.map((id) => maps.mcpNames.get(id)).filter(Boolean),
    skill_names: skillIds.map((id) => maps.skillNames.get(id)).filter(Boolean),
  };
}

function childRun(scriptFile, env, language = 'node', timeoutMs = 5 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const command = language === 'python' ? (process.env.PYTHON || 'python') : process.execPath;
    const child = spawn(command, [scriptFile], {
      cwd: env.TASK_CWD || env.APP_ROOT,
      env: { ...env, TASK_SCRIPT_LANGUAGE: language, PYTHONIOENCODING: 'utf-8' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`程序执行超时（最多 ${Math.round(timeoutMs / 60000)} 分钟）`));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk.toString()).slice(-200000); });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-200000); });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const output = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');
      if (code === 0) resolve(output || '脚本执行完成，无输出');
      else reject(new Error(`脚本退出码 ${code ?? signal}${output ? `：${output}` : ''}`));
    });
  });
}

export default function registerTasks(app, { sql, auth, wrap, appRoot, port = 3000, actions = {} }) {
  const taskScriptDir = path.join(appRoot, 'data', 'task-scripts');
  fs.mkdirSync(taskScriptDir, { recursive: true });
  const actionSecret = crypto.randomBytes(24).toString('hex');
  const running = new Set();
  let ticking = false;

  const superOnly = wrap(async (req, res, next) => {
    if (!req.user || req.user.role !== 'super_admin') return res.status(403).json({ error: '仅超级管理员可管理任务' });
    next();
  });

  async function ensureSchema() {
    await sql`
      CREATE TABLE IF NOT EXISTS scheduled_tasks (
        id uuid PRIMARY KEY,
        builtin_key text UNIQUE,
        name text NOT NULL,
        description text,
        enabled boolean NOT NULL DEFAULT true,
        mode text NOT NULL DEFAULT 'program',
        frequency text NOT NULL DEFAULT 'day',
        month int,
        day int,
        day_type text NOT NULL DEFAULT 'day',
        weekday int,
        hour int NOT NULL DEFAULT 0,
        minute int NOT NULL DEFAULT 0,
        agent_id uuid,
        mcp_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        skill_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        program_code text,
        next_run_at timestamptz,
        last_run_at timestamptz,
        last_status text,
        last_output text,
        created_by uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS scheduled_task_runs (
        id uuid PRIMARY KEY,
        task_id uuid NOT NULL,
        trigger_type text NOT NULL DEFAULT 'schedule',
        status text NOT NULL DEFAULT 'running',
        started_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz,
        duration_ms int,
        output text,
        error text
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_due ON scheduled_tasks (enabled, next_run_at)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_scheduled_task_runs_task ON scheduled_task_runs (task_id, started_at DESC)`;
    await sql`ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS script_language text NOT NULL DEFAULT 'node'`;
    await sql`ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'system'`;
    await sql`ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS owner_id uuid`;
    await sql`ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS trigger_condition text`;
    await sql`ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS trigger_event text`;
    await sql`CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_scope_owner ON scheduled_tasks (scope, owner_id, created_at)`;
    await sql`
      CREATE TABLE IF NOT EXISTS task_events (
        id uuid PRIMARY KEY,
        event_type text NOT NULL,
        source text,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        matched_tasks int NOT NULL DEFAULT 0,
        processed_tasks int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_task_events_created ON task_events (created_at DESC)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_task_events_type ON task_events (event_type, created_at DESC)`;
    await sql`
      INSERT INTO ai_tools (code, name, kind, module, method, path, auth, status, description, scenario, params, returns)
      VALUES (
        'internal.event_listener', '事件监听器', 'internal', '任务调度', 'POST', '/api/internal/events',
        '系统任务密钥 / Webhook 密钥', 'active',
        '接收平台内部事件与外部 Webhook，按事件类型匹配并触发「条件触发」任务。',
        '条件触发任务、跨系统事件联动、Webhook 自动化',
        '[{"name":"type","type":"string","required":true,"desc":"事件类型，如 project.created"},{"name":"payload","type":"object","required":false,"desc":"事件负载"}]'::jsonb,
        '[{"name":"event","type":"object","desc":"已接收的事件与匹配任务数"}]'::jsonb
      )
      ON CONFLICT (code) DO UPDATE SET
        name = EXCLUDED.name, kind = EXCLUDED.kind, module = EXCLUDED.module, method = EXCLUDED.method,
        path = EXCLUDED.path, auth = EXCLUDED.auth, status = EXCLUDED.status,
        description = EXCLUDED.description, scenario = EXCLUDED.scenario, params = EXCLUDED.params,
        returns = EXCLUDED.returns, updated_at = now()
    `;
  }

  async function names() {
    const [agents, mcps, skills] = await Promise.all([
      sql`SELECT id, name FROM ai_agents ORDER BY created_at`,
      sql`SELECT id, name FROM ai_mcp_servers ORDER BY created_at`,
      sql`SELECT id, name FROM ai_skills ORDER BY created_at`,
    ]);
    return {
      agents,
      mcps,
      skills,
      agentNames: new Map(agents.map((x) => [x.id, x.name])),
      mcpNames: new Map(mcps.map((x) => [x.id, x.name])),
      skillNames: new Map(skills.map((x) => [x.id, x.name])),
    };
  }

  async function taskRows(opts = {}) {
    const scope = opts.scope || 'system';
    const where = scope === 'all'
      ? sql`TRUE`
      : scope === 'personal'
        ? sql`t.scope = 'personal' AND t.owner_id = ${opts.ownerId || null}`
        : sql`t.scope = 'system'`;
    const [rows, maps] = await Promise.all([
      sql`SELECT t.*, a.name AS agent_name FROM scheduled_tasks t LEFT JOIN ai_agents a ON a.id = t.agent_id WHERE ${where} ORDER BY t.created_at`,
      names(),
    ]);
    return { rows, maps };
  }

  async function seedTasks() {
    const maps = await names();
    const byName = (list, name) => list.find((x) => x.name === name)?.id || null;
    const frontierAgent = byName(maps.agents, '前沿追踪Agent');
    const scientistAgent = byName(maps.agents, '科学家画像Agent');
    const archiveAgent = byName(maps.agents, '归档助手');
    const oaMcp = byName(maps.mcps, 'OA 业务 MCP（自建）');
    const frontierSkill = byName(maps.skills, '前沿资讯摘要');
    const researchSkill = byName(maps.skills, '行业研究（硬科技）');
    const [followSources, followKeywords] = await Promise.all([
      sql`SELECT name FROM frontier_sources WHERE enabled = true ORDER BY created_at`,
      sql`SELECT keyword, field FROM frontier_keywords WHERE enabled = true ORDER BY field, weight DESC, created_at`,
    ]);
    const sourceNames = [...new Set(followSources.map((x) => x.name).filter(Boolean))];
    const keywordFields = new Map();
    for (const k of followKeywords) {
      const field = k.field || '其他';
      if (!keywordFields.has(field)) keywordFields.set(field, []);
      keywordFields.get(field).push(k.keyword);
    }
    const keywordText = [...keywordFields.entries()]
      .map(([field, words]) => `${field}（${words.join('、')}）`)
      .join('；');
    const frontierDescription = [
      `扫描关注源：${sourceNames.length ? sourceNames.join('、') : '沿用关注设置中的启用来源'}。`,
      keywordText ? `关注关键词按赛道：${keywordText}。` : '关注关键词沿用关注设置中的启用关键词。',
      '按创业项目、融资事件、IPO、前沿突破、政策与行业五类输出，保留原文链接并去重。',
    ].join('');

    const backupCode = [
      "import { pathToFileURL } from 'node:url';",
      "const { runAction } = await import(pathToFileURL(process.env.APP_ROOT + '/scripts/task-helpers.mjs').href);",
      "const data = await runAction('system_backup');",
      "console.log('数据备份完成：' + (data.id || '未知备份包'));",
    ].join('\n');
    const attendanceCode = [
      "import { pathToFileURL } from 'node:url';",
      "const { runAction } = await import(pathToFileURL(process.env.APP_ROOT + '/scripts/task-helpers.mjs').href);",
      "const data = await runAction('attendance_monthly');",
      "console.log('月度考勤表制作完成：' + data.month + '，共 ' + data.users + ' 人');",
    ].join('\n');
    const leaveQuotaCode = [
      "import { pathToFileURL } from 'node:url';",
      "const { runAction } = await import(pathToFileURL(process.env.APP_ROOT + '/scripts/task-helpers.mjs').href);",
      "const data = await runAction('leave_quota_monthly');",
      "console.log('假期额度发放/清零完成：检查 ' + data.checked + ' 条，发放 ' + data.grants + ' 条，清零 ' + data.resets + ' 条，异常 ' + data.errors + ' 条');",
    ].join('\n');
    const seeds = [
      {
        builtin_key: 'frontier_scan', name: '前沿跟踪', mode: 'agent',
        description: frontierDescription,
        frequency: 'day', hour: 5, minute: 0,
        agent_id: frontierAgent, mcp_ids: oaMcp ? [oaMcp] : [], skill_ids: frontierSkill ? [frontierSkill] : [],
      },
      {
        builtin_key: 'scientist_scan', name: '科学家扫描', mode: 'agent',
        description: '按关注赛道扫描 OpenAlex 高被引学者，更新画像、引用变化与技术转化评分。',
        frequency: 'week', weekday: 1, hour: 6, minute: 30,
        agent_id: scientistAgent, mcp_ids: [], skill_ids: researchSkill ? [researchSkill] : [],
      },
      {
        builtin_key: 'system_backup', name: '数据备份', mode: 'program',
        description: '生成数据库、上传文件、知识库文件与系统配置的完整备份包，并按保留数量清理旧包。',
        frequency: 'week', weekday: 7, hour: 2, minute: 0, program_code: backupCode,
      },
      {
        builtin_key: 'attendance_monthly', name: '月度考勤表制作', mode: 'program',
        description: '每月生成上一个月度考勤汇总，统计打卡、迟到、早退、请假、出差与外出。',
        frequency: 'month', day_type: 'day', day: 1, hour: 8, minute: 0, program_code: attendanceCode,
      },
      {
        builtin_key: 'leave_quota_monthly', name: '假期额度自动程序', mode: 'program',
        description: '每日校验假期额度发放与清零日期，按配置自动发放、结转、清零，漏发自动补发。',
        frequency: 'day', hour: 1, minute: 0, program_code: leaveQuotaCode,
      },
      {
        builtin_key: 'history_cleanup', name: '清理历史对话', mode: 'agent',
        description: '每月扫描一次超过 180 天的历史对话与往来记录，范围包括个人助理会话、团队协同会话、消息中心会话和个人邮箱。'
          + '先按用户、项目与主题聚类，提取长期有效的偏好、决策、承诺、待办、项目结论、关键联系人和时间节点，生成可检索的记忆摘要并写回对应用户记忆或项目、知识库归档；'
          + '确认摘要落库后，再清理原始消息正文、邮件正文及非必要附件缓存，保留标题、参与人、时间、摘要和归档索引。'
          + '审批、合同、投资、财务、法务、用印、考勤等证据性记录只压缩会话描述，不删除原始凭证。'
          + '执行结束输出清理报告：扫描条数、压缩条数、释放空间、失败项和需人工确认项。',
        frequency: 'month', day_type: 'day', day: 1, hour: 3, minute: 0,
        agent_id: archiveAgent, mcp_ids: [], skill_ids: [],
      },
    ];
    for (const seed of seeds) {
      const exists = await sql`SELECT id FROM scheduled_tasks WHERE builtin_key = ${seed.builtin_key} LIMIT 1`;
      if (exists.length) continue;
      const t = { ...seed, enabled: true, month: seed.month || null, day: seed.day || null, day_type: seed.day_type || 'day', weekday: seed.weekday || null, mcp_ids: seed.mcp_ids || [], skill_ids: seed.skill_ids || [], agent_id: seed.agent_id || null };
      const nextAt = nextRunIso(t);
      await sql`
        INSERT INTO scheduled_tasks
          (id, builtin_key, name, description, enabled, mode, frequency, month, day, day_type, weekday, hour, minute, agent_id, mcp_ids, skill_ids, program_code, next_run_at)
        VALUES
          (${crypto.randomUUID()}, ${t.builtin_key}, ${t.name}, ${t.description}, true, ${t.mode}, ${t.frequency},
           ${t.month}, ${t.day}, ${t.day_type}, ${t.weekday}, ${t.hour}, ${t.minute}, ${t.agent_id},
           ${sql.json(t.mcp_ids)}, ${sql.json(t.skill_ids)}, ${t.program_code || null}, ${nextAt})
        ON CONFLICT (builtin_key) DO NOTHING
      `;
    }
  }

  async function repairNextRuns() {
    const rows = await sql`SELECT * FROM scheduled_tasks WHERE enabled = true AND frequency <> 'condition' AND next_run_at IS NULL`;
    for (const row of rows) {
      const nextAt = nextRunIso(row);
      if (nextAt) await sql`UPDATE scheduled_tasks SET next_run_at = ${nextAt}, updated_at = now() WHERE id = ${row.id}`;
    }
  }

  async function writeRun(task, trigger, status, startedAt, output, error) {
    const runId = crypto.randomUUID();
    const duration = Date.now() - new Date(startedAt).getTime();
    await sql`
      INSERT INTO scheduled_task_runs (id, task_id, trigger_type, status, started_at, finished_at, duration_ms, output, error)
      VALUES (${runId}, ${task.id}, ${trigger}, ${status}, ${startedAt}, now(), ${duration}, ${clean(output, 30000) || null}, ${clean(error, 8000) || null})
    `;
    return runId;
  }

  async function executeTask(task, trigger = 'manual', event = null) {
    if (running.has(task.id)) throw new Error('该任务正在执行，请稍后再试');
    running.add(task.id);
    const startedAt = new Date().toISOString();
    try {
      let result;
      /* 旧版种子把内置任务存成 program_code='builtin.xxx' 的标记串，历史数据里仍有残留。
         标记串不是脚本：能对上内置分发的（frontier_scan / scientist_scan）就地改走内置分支，
         其余的给出可读报错——否则 node 只会抛 ReferenceError: builtin is not defined。 */
      const rawCode = String(task.program_code || '').trim();
      const legacyMarker = /^builtin\.[a-z0-9_]+$/i.test(rawCode);
      if (task.mode === 'program' && legacyMarker && ['frontier_scan', 'scientist_scan'].includes(String(task.builtin_key || ''))) {
        task = { ...task, mode: 'agent', program_code: '' };
      }
      if (task.mode === 'program' && legacyMarker) {
        throw new Error(`脚本内容仍是旧版内置标记「${rawCode}」，不是可执行脚本。请在任务设置里填写真实脚本，或把任务改成内置任务。`);
      }
      if (task.mode === 'program') assertSystemTaskSafe(task.program_code);
      if (task.mode === 'program') {
        const language = SCRIPT_LANGUAGES.has(task.script_language) ? task.script_language : 'node';
        const ext = language === 'python' ? 'py' : 'mjs';
        const scriptFile = path.join(taskScriptDir, `task-${task.id}.${ext}`);
        fs.writeFileSync(scriptFile, task.program_code || '', 'utf8');
        const output = await childRun(scriptFile, {
          ...process.env,
          APP_ROOT: appRoot,
          TASK_ID: task.id,
          TASK_NAME: task.name,
          TASK_RUN_AT: startedAt,
          TASK_HELPERS: path.join(appRoot, 'scripts', 'task-helpers.mjs'),
          TASK_ACTION_URL: `http://127.0.0.1:${port}/api/internal/task-action`,
          TASK_ACTION_SECRET: actionSecret,
          TASK_CONDITION: task.trigger_condition || '',
          EVENT_ID: event?.id || '',
          EVENT_TYPE: event?.type || task.trigger_event || '',
          EVENT_PAYLOAD: event ? JSON.stringify(event.payload || {}) : '',
        }, language);
        result = { status: 'success', output };
      } else if (task.builtin_key === 'frontier_scan') {
        if (typeof actions.frontierScan !== 'function') throw new Error('前沿跟踪扫描器未接入');
        const r = await actions.frontierScan();
        result = r && r.busy
          ? { status: 'success', output: '前沿跟踪扫描已在运行，本次跳过。' }
          : { status: 'success', output: `前沿跟踪扫描完成。${r?.run_id ? `运行 ID：${r.run_id}` : ''}` };
      } else if (task.builtin_key === 'scientist_scan') {
        if (typeof actions.scientistScan !== 'function') throw new Error('科学家扫描器未接入');
        try {
          const r = await actions.scientistScan();
          result = { status: 'success', output: `科学家扫描完成。${r?.run_id ? `运行 ID：${r.run_id}` : ''}` };
        } catch (err) {
          if (err?.code === 'BUSY') result = { status: 'success', output: '科学家扫描已在运行，本次跳过。' };
          else throw err;
        }
      } else {
        const agent = task.agent_name || (task.agent_id ? (await sql`SELECT name FROM ai_agents WHERE id = ${task.agent_id}`)[0]?.name : '智能体');
        const extras = [
          task.mcp_names?.length ? `MCP：${task.mcp_names.join('、')}` : '',
          task.skill_names?.length ? `Skill：${task.skill_names.join('、')}` : '',
        ].filter(Boolean).join('；');
        result = {
          status: 'dispatched',
          output: `已分派给智能体「${agent || '未命名'}」${extras ? extras + '；' : ''}任务描述：${task.description || '—'}`,
        };
      }
      const runId = await writeRun(task, trigger, result.status, startedAt, result.output, '');
      const now = new Date();
      const keepNext = trigger !== 'schedule' && task.next_run_at && new Date(task.next_run_at).getTime() > now.getTime();
      const nextAt = task.enabled && task.frequency !== 'condition' ? (keepNext ? task.next_run_at : nextRunIso(task, now)) : null;
      await sql`
        UPDATE scheduled_tasks SET last_run_at = now(), last_status = ${result.status},
          last_output = ${clean(result.output, 4000)}, next_run_at = ${nextAt}, updated_at = now()
        WHERE id = ${task.id}
      `;
      return { run_id: runId, status: result.status, output: result.output };
    } catch (err) {
      const message = String(err?.message || err);
      const runId = await writeRun(task, trigger, 'failed', startedAt, '', message);
      const now = new Date();
      const nextAt = task.enabled && task.frequency !== 'condition' ? nextRunIso(task, now) : null;
      await sql`
        UPDATE scheduled_tasks SET last_run_at = now(), last_status = 'failed',
          last_output = ${clean(message, 4000)}, next_run_at = ${nextAt}, updated_at = now()
        WHERE id = ${task.id}
      `;
      return { run_id: runId, status: 'failed', error: message };
    } finally {
      running.delete(task.id);
    }
  }

  async function simulateTask(task) {
    const startedAt = new Date().toISOString();
    const startedMs = Date.now();
    let scriptFile = '';
    try {
      if (task.mode === 'program') assertSystemTaskSafe(task.program_code);
      if (task.mode === 'program') {
        const language = SCRIPT_LANGUAGES.has(task.script_language) ? task.script_language : 'node';
        const ext = language === 'python' ? 'py' : 'mjs';
        const simDir = path.join(taskScriptDir, 'simulate');
        fs.mkdirSync(simDir, { recursive: true });
        scriptFile = path.join(simDir, `sim-${task.id}-${Date.now()}.${ext}`);
        fs.writeFileSync(scriptFile, task.program_code || '', 'utf8');
        const output = await childRun(scriptFile, {
          PATH: process.env.PATH || '',
          SystemRoot: process.env.SystemRoot || '',
          TEMP: process.env.TEMP || simDir,
          TMP: process.env.TMP || process.env.TEMP || simDir,
          HOME: process.env.HOME || '',
          USERPROFILE: process.env.USERPROFILE || '',
          APPDATA: process.env.APPDATA || '',
          LOCALAPPDATA: process.env.LOCALAPPDATA || '',
          APP_ROOT: appRoot,
          TASK_CWD: simDir,
          TASK_SIMULATE: '1',
          TASK_ID: task.id,
          TASK_NAME: task.name,
          TASK_RUN_AT: startedAt,
          TASK_HELPERS: path.join(appRoot, 'scripts', 'task-helpers-simulate.mjs'),
          TASK_ACTION_URL: '',
          TASK_ACTION_SECRET: '',
          TASK_CONDITION: task.trigger_condition || '',
          EVENT_ID: 'simulated-event',
          EVENT_TYPE: task.trigger_event || '',
          EVENT_PAYLOAD: JSON.stringify({ simulated: true, task: task.name }),
        }, language, 60 * 1000);
        return {
          simulated: true,
          status: 'success',
          output,
          duration_ms: Date.now() - startedMs,
          started_at: startedAt,
        };
      }
      const agent = task.agent_name || (task.agent_id ? (await sql`SELECT name FROM ai_agents WHERE id = ${task.agent_id}`)[0]?.name : '智能体');
      const extras = [
        task.mcp_names?.length ? `MCP：${task.mcp_names.join('、')}` : '',
        task.skill_names?.length ? `Skill：${task.skill_names.join('、')}` : '',
      ].filter(Boolean).join('；');
      return {
        simulated: true,
        status: 'success',
        output: `模拟分派给智能体「${agent || '未命名'}」${extras ? extras + '；' : ''}\n任务描述：${task.description || '—'}\n\n本次为模拟预演，未实际调用 Agent，未写入运行日志，也未改变任务状态与业务数据。`,
        duration_ms: Date.now() - startedMs,
        started_at: startedAt,
      };
    } catch (err) {
      return {
        simulated: true,
        status: 'failed',
        error: String(err?.message || err),
        output: '',
        duration_ms: Date.now() - startedMs,
        started_at: startedAt,
      };
    } finally {
      if (scriptFile) { try { fs.unlinkSync(scriptFile); } catch {} }
    }
  }

  app.post('/api/internal/task-action', async (req, res) => {
    if (req.get('x-task-secret') !== actionSecret) return res.status(403).json({ error: '无权调用任务动作' });
    try {
      const action = String(req.body?.action || '');
      if (action === 'system_backup') {
        if (typeof actions.createBackup !== 'function') throw new Error('备份服务未接入');
        const data = await actions.createBackup();
        return res.json({ data });
      }
      if (action === 'attendance_monthly') {
        if (typeof actions.attendanceMonthly !== 'function') throw new Error('考勤汇总服务未接入');
        const month = String(req.body?.month || previousMonth());
        const users = await actions.attendanceMonthly(month);
        return res.json({ data: { month, users: Number(users || 0) } });
      }
      if (action === 'leave_quota_monthly') {
        if (typeof actions.leaveQuotaMonthly !== 'function') throw new Error('假期额度服务未接入');
        const data = await actions.leaveQuotaMonthly();
        return res.json({ data });
      }
      if (action === 'event_ack') {
        const eventId = String(req.body?.event_id || '');
        if (eventId) {
          await sql`UPDATE task_events SET processed_tasks = processed_tasks + 1 WHERE id = ${eventId}`;
        }
        return res.json({ data: { id: eventId || 'ok' } });
      }
      return res.status(400).json({ error: '未知任务动作' });
    } catch (err) {
      return res.status(500).json({ error: String(err?.message || err) });
    }
  });

  async function publishEvent(type, payload, source) {
    const normalizedType = String(type || 'custom').trim() || 'custom';
    const eventId = crypto.randomUUID();
    const eventPayload = payload && typeof payload === 'object' ? payload : { value: payload };
    const rows = await sql`
      SELECT t.*, a.name AS agent_name FROM scheduled_tasks t
      LEFT JOIN ai_agents a ON a.id = t.agent_id
      WHERE t.enabled = true AND t.frequency = 'condition' AND t.trigger_event = ${normalizedType}
      ORDER BY t.created_at
    `;
    await sql`
      INSERT INTO task_events (id, event_type, source, payload, matched_tasks)
      VALUES (${eventId}, ${normalizedType}, ${clean(source || 'system', 80)}, ${sql.json(eventPayload)}, ${rows.length})
    `;
    const event = { id: eventId, type: normalizedType, payload: eventPayload, source: source || 'system', at: new Date().toISOString() };
    const { maps } = rows.length ? await taskRows({ scope: 'all' }) : { maps: null };
    for (const row of rows) {
      const task = decorate(row, maps);
      if (running.has(task.id)) continue;
      await executeTask(task, 'event', event);
    }
    return { event, matched: rows.length };
  }

  app.post('/api/internal/events', async (req, res) => {
    const secret = req.get('x-event-secret') || req.get('x-task-secret');
    if (secret !== actionSecret) return res.status(403).json({ error: '事件密钥无效' });
    try {
      const type = String(req.body?.type || req.body?.event_type || 'custom');
      const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};
      const result = await publishEvent(type, payload, req.body?.source || 'webhook');
      res.json({ data: { event: result.event, matched: result.matched } });
    } catch (err) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  app.get('/api/system/event-listener', auth, superOnly, wrap(async (req, res) => {
    const { rows, maps } = await taskRows();
    const listeners = rows.filter((r) => r.frequency === 'condition').map((r) => decorate(r, maps));
    const events = await sql`SELECT id, event_type, source, payload, matched_tasks, processed_tasks, created_at
      FROM task_events ORDER BY created_at DESC LIMIT 30`;
    res.json({
      data: {
        definitions: EVENT_DEFINITIONS,
        listeners,
        events,
        recent: recentEvents(),
      },
    });
  }));

  app.post('/api/system/event-listener/test', auth, superOnly, wrap(async (req, res) => {
    const type = String(req.body?.type || 'custom');
    const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : { test: true, note: '系统工具箱手动测试事件' };
    const result = await publishEvent(type, payload, 'system-toolbox');
    res.json({ data: { event: result.event, matched: result.matched }, definitions: EVENT_DEFINITIONS });
  }));

  app.get('/api/system/tasks', auth, superOnly, wrap(async (req, res) => {
    const { rows, maps } = await taskRows();
    const q = clean(req.query.q, 80).trim().toLowerCase();
    const mode = clean(req.query.mode, 20);
    const enabled = clean(req.query.enabled, 20);
    const data = rows.map((r) => decorate(r, maps)).filter((r) => {
      if (q && !`${r.name} ${r.description || ''} ${r.agent_name || ''}`.toLowerCase().includes(q)) return false;
      if (mode && r.mode !== mode) return false;
      if (enabled === 'active' && !r.enabled) return false;
      if (enabled === 'inactive' && r.enabled) return false;
      return true;
    });
    res.json({ data, agents: maps.agents, mcps: maps.mcps, skills: maps.skills });
  }));

  app.get('/api/system/task-runs', auth, superOnly, wrap(async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 200));
    const rows = await sql`
      SELECT r.*, t.name AS task_name, t.mode AS task_mode, t.frequency AS task_frequency
      FROM scheduled_task_runs r
      JOIN scheduled_tasks t ON t.id = r.task_id
      WHERE t.scope = 'system'
      ORDER BY r.started_at DESC
      LIMIT ${limit}
    `;
    res.json({ data: rows });
  }));

  app.get('/api/system/tasks/:id', auth, superOnly, wrap(async (req, res) => {
    const { rows, maps } = await taskRows();
    const task = rows.find((r) => String(r.id) === String(req.params.id));
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const runs = await sql`SELECT * FROM scheduled_task_runs WHERE task_id = ${task.id} ORDER BY started_at DESC LIMIT 100`;
    res.json({ data: decorate(task, maps), runs });
  }));

  app.post('/api/system/tasks', auth, superOnly, wrap(async (req, res) => {
    let t = normalizeInput(req.body || {});
    assertSystemTaskSafe(t.program_code);
    await prepareConditionScript(t);
    assertSystemTaskSafe(t.program_code);
    if (t.agent_id) {
      const a = await sql`SELECT id FROM ai_agents WHERE id = ${t.agent_id}`;
      if (!a.length) return res.status(400).json({ error: '智能体不存在' });
    }
    const nextAt = t.enabled && t.frequency !== 'condition' ? nextRunIso(t) : null;
    const id = crypto.randomUUID();
    await sql`
      INSERT INTO scheduled_tasks
        (id, name, description, enabled, mode, frequency, month, day, day_type, weekday, hour, minute, agent_id, mcp_ids, skill_ids, program_code, script_language, trigger_condition, trigger_event, scope, next_run_at, created_by)
      VALUES
        (${id}, ${t.name}, ${t.description}, ${t.enabled}, ${t.mode}, ${t.frequency}, ${t.month}, ${t.day}, ${t.day_type}, ${t.weekday}, ${t.hour}, ${t.minute},
         ${t.agent_id}, ${sql.json(t.mcp_ids)}, ${sql.json(t.skill_ids)}, ${t.program_code}, ${t.script_language},
         ${t.trigger_condition}, ${t.trigger_event}, 'system', ${nextAt}, ${req.user.id})
    `;
    const { rows, maps } = await taskRows();
    res.status(201).json({ data: decorate(rows.find((r) => r.id === id), maps) });
  }));

  app.patch('/api/system/tasks/:id', auth, superOnly, wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'system'`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const locked = isProtectedSystemTask(existing);
    if (locked && req.body?.enabled === false) return res.status(400).json({ error: '系统任务不可停用' });
    const t = normalizeInput(req.body || {}, existing);
    assertSystemTaskSafe(t.program_code);
    if (locked) t.enabled = true;
    await prepareConditionScript(t);
    assertSystemTaskSafe(t.program_code);
    if (t.agent_id) {
      const a = await sql`SELECT id FROM ai_agents WHERE id = ${t.agent_id}`;
      if (!a.length) return res.status(400).json({ error: '智能体不存在' });
    }
    const nextAt = t.enabled && t.frequency !== 'condition' ? nextRunIso(t) : null;
    await sql`
      UPDATE scheduled_tasks SET name = ${t.name}, description = ${t.description}, enabled = ${t.enabled}, mode = ${t.mode},
        frequency = ${t.frequency}, month = ${t.month}, day = ${t.day}, day_type = ${t.day_type}, weekday = ${t.weekday},
        hour = ${t.hour}, minute = ${t.minute}, agent_id = ${t.agent_id}, mcp_ids = ${sql.json(t.mcp_ids)},
        skill_ids = ${sql.json(t.skill_ids)}, program_code = ${t.program_code}, script_language = ${t.script_language},
        trigger_condition = ${t.trigger_condition}, trigger_event = ${t.trigger_event},
        next_run_at = ${nextAt}, updated_at = now()
      WHERE id = ${existing.id}
    `;
    const { rows, maps } = await taskRows();
    res.json({ data: decorate(rows.find((r) => r.id === existing.id), maps) });
  }));

  app.patch('/api/system/tasks/:id/enabled', auth, superOnly, wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'system'`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const enabled = bool(req.body?.enabled, existing.enabled);
    if (isProtectedSystemTask(existing) && !enabled) return res.status(400).json({ error: '系统任务不可停用' });
    const nextAt = enabled && existing.frequency !== 'condition' ? nextRunIso({ ...existing, enabled }) : null;
    await sql`UPDATE scheduled_tasks SET enabled = ${enabled}, next_run_at = ${nextAt}, updated_at = now() WHERE id = ${existing.id}`;
    const { rows, maps } = await taskRows();
    res.json({ data: decorate(rows.find((r) => r.id === existing.id), maps) });
  }));

  app.delete('/api/system/tasks/:id', auth, superOnly, wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'system'`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    if (isTaggedSystemTask(existing)) return res.status(400).json({ error: '系统任务不可删除' });
    if (running.has(existing.id)) return res.status(409).json({ error: '任务正在执行，暂不能删除' });
    await sql`DELETE FROM scheduled_tasks WHERE id = ${existing.id}`;
    await sql`DELETE FROM scheduled_task_runs WHERE task_id = ${existing.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/system/tasks/:id/run', auth, superOnly, wrap(async (req, res) => {
    const task = (await sql`SELECT t.*, a.name AS agent_name FROM scheduled_tasks t LEFT JOIN ai_agents a ON a.id = t.agent_id WHERE t.id = ${req.params.id} AND t.scope = 'system'`)[0];
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const { rows, maps } = await taskRows();
    const decorated = decorate(task, maps);
    const result = await executeTask(decorated, 'manual');
    if (result.status === 'failed') return res.status(500).json({ error: result.error || '任务执行失败', data: result });
    res.json({ data: result });
  }));

  app.post('/api/system/tasks/:id/simulate', auth, superOnly, wrap(async (req, res) => {
    const { rows, maps } = await taskRows();
    const existing = rows.find((r) => String(r.id) === String(req.params.id));
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const input = normalizeInput(req.body && typeof req.body === 'object' ? req.body : {}, existing);
    assertSystemTaskSafe(input.program_code);
    const merged = { ...existing, ...input };
    const decorated = decorate(merged, maps);
    const result = await simulateTask(decorated);
    res.json({ data: result });
  }));

  async function personalAssistant() {
    return (await sql`SELECT id, name FROM ai_agents WHERE name = '个人助理' ORDER BY created_at LIMIT 1`)[0] || null;
  }

  const taskPerm = (key) => wrap(async (req, res, next) => {
    if (req.user && req.user.role === 'super_admin') return next();
    if (req.user && req.user.permissions && req.user.permissions[key] === true) return next();
    return res.status(403).json({ error: '当前账号没有该任务操作权限' });
  });

  app.get('/api/personal/task-permissions', auth, taskPerm('task.view'), wrap(async (req, res) => {
    res.json({
      data: {
        permissions: PERSONAL_TASK_PERMISSIONS,
        denied: PERSONAL_TASK_DENIED,
        travel: {
          provider: '携程商旅 MCP',
          payment: '不接入支付，付款环节由用户接管',
        },
      },
    });
  }));

  app.post('/api/task-assistant/analyze', auth, wrap(async (req, res) => {
    const scope = String(req.body?.scope || 'personal') === 'system' ? 'system' : 'personal';
    if (scope === 'system' && (!req.user || req.user.role !== 'super_admin')) {
      return res.status(403).json({ error: '仅超级管理员可创建系统任务' });
    }
    const userContent = String(req.body?.content || '').slice(0, 4000);
    const result = analyzeTaskRequest(scope, userContent);
    if (userContent.trim()) {
      try {
        const topic = await ensureAssistantSourceTopic(sql, req.user.id, 'task');
        const context = { kind: 'task', scope, allowed: Boolean(result.allowed) };
        await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
          VALUES (${topic.id}, ${req.user.id}, 'user', ${userContent.trim()}, ${sql.json(context)})`;
        await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
          VALUES (${topic.id}, ${req.user.id}, 'assistant', ${String(result.reply || '')}, ${sql.json(context)})`;
        await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
      } catch (e) {
        console.error('[task-assistant] 对话落库失败', e);
      }
    }
    res.json({ data: { scope, ...result } });
  }));

  async function personalTaskRows(ownerId) {
    return taskRows({ scope: 'personal', ownerId });
  }

  app.get('/api/personal/tasks', auth, taskPerm('task.view'), wrap(async (req, res) => {
    const { rows, maps } = await personalTaskRows(req.user.id);
    const q = clean(req.query.q, 80).trim().toLowerCase();
    const mode = clean(req.query.mode, 20);
    const enabled = clean(req.query.enabled, 20);
    const data = rows.map((r) => decorate(r, maps)).filter((r) => {
      if (q && !`${r.name} ${r.description || ''} ${r.agent_name || ''}`.toLowerCase().includes(q)) return false;
      if (mode && r.mode !== mode) return false;
      if (enabled === 'active' && !r.enabled) return false;
      if (enabled === 'inactive' && r.enabled) return false;
      return true;
    });
    const assistant = await personalAssistant();
    res.json({ data, agents: assistant ? [assistant] : [], mcps: maps.mcps, skills: maps.skills, personal_agent: assistant });
  }));

  app.get('/api/personal/task-runs', auth, taskPerm('task.view'), wrap(async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 200));
    const rows = await sql`
      SELECT r.*, t.name AS task_name, t.mode AS task_mode, t.frequency AS task_frequency
      FROM scheduled_task_runs r
      JOIN scheduled_tasks t ON t.id = r.task_id
      WHERE t.scope = 'personal' AND t.owner_id = ${req.user.id}
      ORDER BY r.started_at DESC
      LIMIT ${limit}
    `;
    res.json({ data: rows });
  }));

  app.get('/api/personal/tasks/:id', auth, taskPerm('task.view'), wrap(async (req, res) => {
    const { rows, maps } = await personalTaskRows(req.user.id);
    const task = rows.find((r) => String(r.id) === String(req.params.id));
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const runs = await sql`SELECT * FROM scheduled_task_runs WHERE task_id = ${task.id} ORDER BY started_at DESC LIMIT 100`;
    res.json({ data: decorate(task, maps), runs });
  }));

  app.post('/api/personal/tasks', auth, taskPerm('task.create'), wrap(async (req, res) => {
    const t = normalizeInput(req.body || {});
    await prepareConditionScript(t);
    assertSystemTaskSafe(t.program_code);
    if (t.mode === 'agent') {
      const assistant = await personalAssistant();
      if (!assistant) return res.status(400).json({ error: '个人助理 Agent 未配置' });
      t.agent_id = assistant.id;
    }
    const nextAt = t.enabled && t.frequency !== 'condition' ? nextRunIso(t) : null;
    const id = crypto.randomUUID();
    await sql`
      INSERT INTO scheduled_tasks
        (id, name, description, enabled, mode, frequency, month, day, day_type, weekday, hour, minute, agent_id, mcp_ids, skill_ids, program_code, script_language, trigger_condition, trigger_event, scope, owner_id, next_run_at, created_by)
      VALUES
        (${id}, ${t.name}, ${t.description}, ${t.enabled}, ${t.mode}, ${t.frequency}, ${t.month}, ${t.day}, ${t.day_type}, ${t.weekday}, ${t.hour}, ${t.minute},
         ${t.agent_id}, ${sql.json(t.mcp_ids)}, ${sql.json(t.skill_ids)}, ${t.program_code}, ${t.script_language},
         ${t.trigger_condition}, ${t.trigger_event}, 'personal', ${req.user.id}, ${nextAt}, ${req.user.id})
    `;
    const { rows, maps } = await personalTaskRows(req.user.id);
    res.status(201).json({ data: decorate(rows.find((r) => r.id === id), maps) });
  }));

  app.patch('/api/personal/tasks/:id', auth, taskPerm('task.edit'), wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'personal' AND owner_id = ${req.user.id}`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const t = normalizeInput(req.body || {}, existing);
    await prepareConditionScript(t);
    assertSystemTaskSafe(t.program_code);
    if (t.mode === 'agent') {
      const assistant = await personalAssistant();
      if (!assistant) return res.status(400).json({ error: '个人助理 Agent 未配置' });
      t.agent_id = assistant.id;
    }
    const nextAt = t.enabled && t.frequency !== 'condition' ? nextRunIso(t) : null;
    await sql`
      UPDATE scheduled_tasks SET name = ${t.name}, description = ${t.description}, enabled = ${t.enabled}, mode = ${t.mode},
        frequency = ${t.frequency}, month = ${t.month}, day = ${t.day}, day_type = ${t.day_type}, weekday = ${t.weekday},
        hour = ${t.hour}, minute = ${t.minute}, agent_id = ${t.agent_id}, mcp_ids = ${sql.json(t.mcp_ids)},
        skill_ids = ${sql.json(t.skill_ids)}, program_code = ${t.program_code}, script_language = ${t.script_language},
        trigger_condition = ${t.trigger_condition}, trigger_event = ${t.trigger_event},
        next_run_at = ${nextAt}, updated_at = now()
      WHERE id = ${existing.id}
    `;
    const { rows, maps } = await personalTaskRows(req.user.id);
    res.json({ data: decorate(rows.find((r) => r.id === existing.id), maps) });
  }));

  app.patch('/api/personal/tasks/:id/enabled', auth, taskPerm('task.edit'), wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'personal' AND owner_id = ${req.user.id}`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const enabled = bool(req.body?.enabled, existing.enabled);
    const nextAt = enabled && existing.frequency !== 'condition' ? nextRunIso({ ...existing, enabled }) : null;
    await sql`UPDATE scheduled_tasks SET enabled = ${enabled}, next_run_at = ${nextAt}, updated_at = now() WHERE id = ${existing.id}`;
    const { rows, maps } = await personalTaskRows(req.user.id);
    res.json({ data: decorate(rows.find((r) => r.id === existing.id), maps) });
  }));

  app.delete('/api/personal/tasks/:id', auth, taskPerm('task.edit'), wrap(async (req, res) => {
    const existing = (await sql`SELECT * FROM scheduled_tasks WHERE id = ${req.params.id} AND scope = 'personal' AND owner_id = ${req.user.id}`)[0];
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    if (running.has(existing.id)) return res.status(409).json({ error: '任务正在执行，暂不能删除' });
    await sql`DELETE FROM scheduled_tasks WHERE id = ${existing.id}`;
    await sql`DELETE FROM scheduled_task_runs WHERE task_id = ${existing.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/personal/tasks/:id/simulate', auth, taskPerm('task.edit'), wrap(async (req, res) => {
    const { rows, maps } = await personalTaskRows(req.user.id);
    const existing = rows.find((r) => String(r.id) === String(req.params.id));
    if (!existing) return res.status(404).json({ error: '任务不存在' });
    const input = normalizeInput(req.body && typeof req.body === 'object' ? req.body : {}, existing);
    assertSystemTaskSafe(input.program_code);
    const merged = { ...existing, ...input };
    if (merged.mode === 'agent') {
      const assistant = await personalAssistant();
      if (!assistant) return res.status(400).json({ error: '个人助理 Agent 未配置' });
      merged.agent_id = assistant.id;
    }
    const result = await simulateTask(decorate(merged, maps));
    res.json({ data: result });
  }));

  app.post('/api/personal/tasks/:id/run', auth, taskPerm('task.edit'), wrap(async (req, res) => {
    const task = (await sql`SELECT t.*, a.name AS agent_name FROM scheduled_tasks t LEFT JOIN ai_agents a ON a.id = t.agent_id
      WHERE t.id = ${req.params.id} AND t.scope = 'personal' AND t.owner_id = ${req.user.id}`)[0];
    if (!task) return res.status(404).json({ error: '任务不存在' });
    const { maps } = await taskRows({ scope: 'all' });
    const decorated = decorate(task, maps);
    const result = await executeTask(decorated, 'manual');
    if (result.status === 'failed') return res.status(500).json({ error: result.error || '任务执行失败', data: result });
    res.json({ data: result });
  }));

  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const due = await sql`SELECT t.*, a.name AS agent_name FROM scheduled_tasks t LEFT JOIN ai_agents a ON a.id = t.agent_id
        WHERE t.enabled = true AND t.next_run_at IS NOT NULL AND t.next_run_at <= now() ORDER BY t.next_run_at LIMIT 5`;
      if (due.length) {
        const { rows, maps } = await taskRows({ scope: 'all' });
        const map = new Map(rows.map((r) => [r.id, decorate(r, maps)]));
        for (const row of due) {
          const task = map.get(row.id);
          if (task && !running.has(task.id)) await executeTask(task, 'schedule');
        }
      }
    } catch (e) {
      console.error('task scheduler', e.message);
    } finally {
      ticking = false;
    }
  }

  const boot = async () => {
    await ensureSchema();
    await seedTasks();
    await repairNextRuns();
    onEvent(async (event) => {
      try {
        await publishEvent(event.type, event.payload, event.source || 'platform');
      } catch (e) {
        console.error('event listener dispatch', e.message);
      }
    });
    setTimeout(tick, 12000).unref?.();
    setInterval(tick, 30000).unref?.();
  };
  boot().catch((e) => console.error('task scheduler init', e));

  return { executeTask, tick };
}

