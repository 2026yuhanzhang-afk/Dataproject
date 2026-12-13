import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { previewFileAt } from './resource-preview.js';
import { planTravelItinerary } from './travel.js';
import { modelApiKey } from './llm.js';
import { runAgentTurn } from './agent-runtime.js';
import { loadHarness, DSH_HARNESS_NAME } from './harness.js';
import { tryCalendarTurn } from './assistant-calendar.js';
import { resolveCollabEngine } from './collab-engine.js';
import { registerMemoryRoutes } from './related-memories.js';
import { submitAssistantTicket, stripMentionMark } from './sysadmin.js';

const execFileAsync = promisify(execFile);
const DEV_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ 个人助理
 * 每个账号拥有独立的话题、消息、个性化长期记忆、技能开关与对话文档夹。
 * 文档夹落盘在 data/assistant-files/<user_id>/，容量上限读取 oa_users.assistant_quota_bytes。
 */

const DEFAULT_SKILLS = [
  { name: '项目数据梳理', icon: '▥', description: '汇总项目阶段、推进卡点与关键指标，输出可读的进展摘要' },
  { name: '邮箱与票据整理', icon: '✉', description: '按工作邮件 / 资料递送 / 发票归类未读邮件，提示待处理项' },
  { name: '知识库检索', icon: '▤', description: '在平台内建知识库中按行业、公司、主题检索文档' },
  { name: '文档起草', icon: '✎', description: '按话题上下文起草纪要、清单、汇报提纲，并存入对话文档夹' },
  { name: '差旅订票规划', icon: '✈', description: '读取已通过的出差申请，查询机票 / 高铁票 / 火车票、酒店与交通路线，计算门到门时间并生成订票计划；批准后调用携程、12306 CLI 订票' },
];

const MIME_FALLBACK = 'application/octet-stream';

/* 个人助理按来源收拢：每个来源在当前账号下只保留一个固定话题。
 * kb_path 复用为来源键，沿用 (user_id, kb_path) 唯一索引，避免新增表结构。 */
const SOURCE_TOPICS = {
  kb: { key: '__source_kb__', title: '知识库对话' },
  mail: { key: '__embed_mail__', title: '邮箱对话' },
  calendar: { key: '__embed_calendar__', title: '日程对话' },
  attachment: { key: '__source_attachment__', title: '审批流对话' },
  task: { key: '__source_task__', title: '任务对话' },
  /* 全局悬浮助理：任意界面元素右键/长按引用，parts[] 多引用累加 */
  workspace: { key: '__embed_workspace__', title: '全局助理' },
};

/* 全局引用允许的对象类型；与前端 ref-core.js 的 KINDS 一一对应 */
const WORKSPACE_KINDS = new Set([
  'table', 'table-row', 'table-col', 'table-cell',
  'stat-card', 'chart', 'nav-item', 'flow-node', 'chat-message',
  'doc-full', 'doc-page', 'doc-selection', 'excel-range',
  /* 兜底：选中文本、图片、链接、任意带 data-ref 的元素 */
  'text', 'image', 'link', 'generic',
]);

/* 引用类型说明：注入提示词，让模型知道每个 part 指的是什么粒度 */
const WORKSPACE_KIND_HINT = {
  table: '整张列表/表格（含列名与部分数据行）',
  'table-row': '表格的一行数据',
  'table-col': '表格的一列（即一个字段）及其取值',
  'table-cell': '表格的一个单元格',
  'stat-card': '一个统计指标卡',
  chart: '一张图表',
  'nav-item': '一个导航入口',
  'flow-node': '一个流程节点',
  'chat-message': '一段对话（含发言人）',
  'doc-full': '一份文档的全文',
  'doc-page': '文档的某一页',
  'doc-selection': '文档中被选中的一段内容（以它为准，doc-full 只是它所属的文档）',
  'excel-range': 'Excel 选中区域',
  text: '页面上的一段文字',
  image: '一张图片',
  link: '一个链接',
  generic: '一个界面对象',
};
const WORKSPACE_MAX_PARTS = 12;
const WORKSPACE_DIGEST_MAX = 1600;

export async function ensureAssistantSourceTopic(sql, userId, source, { create = true } = {}) {
  const meta = SOURCE_TOPICS[source];
  if (!meta) throw new Error(`未知的助理来源：${source}`);
  const rows = await sql`SELECT id, title, source, kb_path, kb_title, created_at, updated_at
    FROM assistant_topics
    WHERE user_id = ${userId} AND source = ${source}
    ORDER BY (kb_path = ${meta.key}) DESC, updated_at DESC, created_at ASC`;
  let topic = rows.find((r) => r.kb_path === meta.key) || rows[0] || null;
  if (!topic) {
    if (!create) return null;
    topic = (await sql`INSERT INTO assistant_topics (user_id, title, source, kb_path, kb_title)
      VALUES (${userId}, ${meta.title}, ${source}, ${meta.key}, ${meta.title})
      ON CONFLICT (user_id, kb_path) WHERE kb_path IS NOT NULL
      DO UPDATE SET title = EXCLUDED.title, source = EXCLUDED.source, kb_title = EXCLUDED.kb_title
      RETURNING id, title, source, kb_path, kb_title, created_at, updated_at`)[0];
  } else if (topic.kb_path !== meta.key) {
    try {
      topic = (await sql`UPDATE assistant_topics
        SET kb_path = ${meta.key}, title = ${meta.title}, kb_title = ${meta.title}
        WHERE id = ${topic.id} AND user_id = ${userId}
        RETURNING id, title, source, kb_path, kb_title, created_at, updated_at`)[0];
    } catch (e) {
      if (e.code !== '23505') throw e;
      topic = (await sql`SELECT id, title, source, kb_path, kb_title, created_at, updated_at
        FROM assistant_topics WHERE user_id = ${userId} AND kb_path = ${meta.key} LIMIT 1`)[0] || topic;
    }
  }

  /* 先把旧话题的消息和文件迁到固定话题，再删除旧话题，避免 topic 级联删文件。 */
  for (const old of rows) {
    if (old.id === topic.id) continue;
    await sql`UPDATE assistant_messages SET topic_id = ${topic.id} WHERE topic_id = ${old.id} AND user_id = ${userId}`;
    await sql`UPDATE assistant_files SET topic_id = ${topic.id} WHERE topic_id = ${old.id} AND user_id = ${userId}`;
    await sql`DELETE FROM assistant_topics WHERE id = ${old.id} AND user_id = ${userId}`;
  }
  const latest = (await sql`SELECT max(created_at) AS ts FROM assistant_messages WHERE topic_id = ${topic.id} AND user_id = ${userId}`)[0];
  if (latest && latest.ts) {
    topic = (await sql`UPDATE assistant_topics SET updated_at = GREATEST(updated_at, ${latest.ts})
      WHERE id = ${topic.id} AND user_id = ${userId}
      RETURNING id, title, source, kb_path, kb_title, created_at, updated_at`)[0];
  }
  return topic;
}

async function mergeAssistantSources(sql, userId) {
  for (const source of Object.keys(SOURCE_TOPICS)) {
    await ensureAssistantSourceTopic(sql, userId, source, { create: false });
  }
}

function registerAssistant(app, { sql, auth, wrap, dataDir }) {
  const fileRoot = path.join(dataDir, 'assistant-files');
  fs.mkdirSync(fileRoot, { recursive: true });

  const asUpload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => {
        const dir = path.join(fileRoot, req.user.id);
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (req, file, cb) => {
        const ext = path.extname(Buffer.from(file.originalname, 'latin1').toString('utf8')) || '';
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: 512 * 1024 * 1024 },
  });

  const displayName = (file) => Buffer.from(file.originalname, 'latin1').toString('utf8');
  const uid = (req) => req.user.id;

  const quotaOf = async (userId) => {
    const r = (await sql`SELECT assistant_quota_bytes FROM oa_users WHERE id = ${userId}`)[0];
    return Number(r ? r.assistant_quota_bytes : 1073741824);
  };
  const usedOf = async (userId) => {
    const r = (await sql`SELECT coalesce(sum(size), 0)::bigint AS used FROM assistant_files WHERE user_id = ${userId}`)[0];
    return Number(r ? r.used : 0);
  };
  const storageOf = async (userId) => ({ used: await usedOf(userId), quota: await quotaOf(userId) });

  const ensureSkills = async (userId) => {
    for (let i = 0; i < DEFAULT_SKILLS.length; i += 1) {
      const s = DEFAULT_SKILLS[i];
      await sql`INSERT INTO assistant_skills (user_id, name, icon, description, sort_order)
        VALUES (${userId}, ${s.name}, ${s.icon}, ${s.description}, ${i})
        ON CONFLICT (user_id, name) DO NOTHING`;
    }
    return sql`SELECT id, name, icon, description, enabled, sort_order FROM assistant_skills WHERE user_id = ${userId} ORDER BY sort_order, created_at`;
  };

  const memoryOf = async (userId) => {
    const r = (await sql`SELECT persona, rules, memory, updated_at FROM assistant_memory WHERE user_id = ${userId}`)[0];
    return r || { persona: '', rules: '', memory: '', updated_at: null };
  };

  const topicsOf = async (userId) => {
    await mergeAssistantSources(sql, userId);
    return sql`
      SELECT t.id, t.title, t.source, t.kb_path, t.kb_title, t.created_at, t.updated_at,
             (SELECT count(*)::int FROM assistant_messages m
               WHERE m.topic_id = t.id AND m.user_id = t.user_id) AS message_count,
             (SELECT count(*)::int FROM assistant_files f
               WHERE f.topic_id = t.id AND f.user_id = t.user_id) AS file_count,
             (SELECT max(m.created_at) FROM assistant_messages m
               WHERE m.topic_id = t.id AND m.user_id = t.user_id) AS last_message_at
      FROM assistant_topics t
      WHERE t.user_id = ${userId}
      ORDER BY t.updated_at DESC`;
  };

  const statsOf = async (userId) => {
    const projectRows = await sql`SELECT stage, count(*)::int AS n FROM projects
      WHERE pipeline <> 'dropped' AND stage IN ('储备', '尽调', '协议') GROUP BY stage`;
    const projects = { reserve: 0, dd: 0, agreement: 0, total: 0 };
    for (const r of projectRows) {
      if (r.stage === '储备') projects.reserve = r.n;
      if (r.stage === '尽调') projects.dd = r.n;
      if (r.stage === '协议') projects.agreement = r.n;
      projects.total += r.n;
    }

    const mailRow = (await sql`
      SELECT
        count(*) FILTER (WHERE unread)::int AS total,
        count(*) FILTER (WHERE unread AND labels ? '发票')::int AS invoice,
        count(*) FILTER (WHERE unread AND (labels ? 'BP' OR labels ? '资料包'
          OR subject ILIKE '%BP%' OR subject ILIKE '%商业计划书%' OR subject ILIKE '%资料包%'))::int AS docs,
        count(*) FILTER (WHERE unread AND NOT (labels ? '发票')
          AND NOT (labels ? 'BP' OR labels ? '资料包'
            OR subject ILIKE '%BP%' OR subject ILIKE '%商业计划书%' OR subject ILIKE '%资料包%'))::int AS work
      FROM mail_messages WHERE user_id = ${userId}`)[0] || {};
    const mail = {
      total: Number(mailRow.total || 0),
      work: Number(mailRow.work || 0),
      docs: Number(mailRow.docs || 0),
      invoice: Number(mailRow.invoice || 0),
    };

    const tripUpcoming = (await sql`
      SELECT count(*)::int AS n FROM business_trips
      WHERE user_id = ${userId} AND status IN ('pending', 'approved') AND start_date >= current_date`)[0];
    const mailTripUpcoming = (await sql`
      SELECT count(*)::int AS n FROM mail_trips
      WHERE user_id = ${userId} AND status = 'collecting' AND start_date >= current_date`)[0];
    const tripClaim = (await sql`
      SELECT count(*)::int AS n FROM mail_trips
      WHERE user_id = ${userId} AND status = 'collecting' AND (end_date IS NULL OR end_date < current_date)`)[0];
    const claimPending = (await sql`
      SELECT count(*)::int AS n FROM expense_claims
      WHERE user_id = ${userId} AND status = 'pending'`)[0];
    const trips = {
      upcoming: Number(tripUpcoming ? tripUpcoming.n : 0) + Number(mailTripUpcoming ? mailTripUpcoming.n : 0),
      to_claim: Number(tripClaim ? tripClaim.n : 0) + Number(claimPending ? claimPending.n : 0),
    };

    const inv = (await sql`
      SELECT count(*) FILTER (WHERE i.status = 'pending')::int AS pending_count,
             coalesce(sum(i.amount) FILTER (WHERE i.status = 'pending'), 0) AS pending_amount,
             min(coalesce(m.sent_at, i.created_at)) FILTER (WHERE i.status = 'pending') AS pending_since
      FROM mail_invoices i
      LEFT JOIN mail_messages m ON m.id = i.message_id AND m.user_id = i.user_id
      WHERE i.user_id = ${userId}`)[0] || {};
    const pendingSince = inv.pending_since ? new Date(inv.pending_since) : null;
    const pendingDays = pendingSince ? Math.max(0, Math.floor((Date.now() - pendingSince.getTime()) / 86400000)) : 0;
    const invoices = {
      pending_count: Number(inv.pending_count || 0),
      pending_amount: Number(inv.pending_amount || 0),
      pending_since: pendingSince ? pendingSince.toISOString() : null,
      pending_days: pendingDays,
    };

    return { projects, mail, trips, invoices };
  };

  const cn = (n) => Number(n || 0).toLocaleString('zh-CN');
  const money = (n) => '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const statsText = (s) => [
    `**推进中项目** ${s.projects.total} 个（储备 ${s.projects.reserve} / 尽调 ${s.projects.dd} / 协议 ${s.projects.agreement}）`,
    `**未读邮件** ${s.mail.total} 封（工作邮件 ${s.mail.work} / 项目资料递送 ${s.mail.docs} / 发票 ${s.mail.invoice}）`,
    `**行程** 待出行 ${s.trips.upcoming} 项 · 待报销 ${s.trips.to_claim} 项`,
    `**发票** 待报销 ${s.invoices.pending_count} 张，合计 ${money(s.invoices.pending_amount)}；最早一笔已等待 ${s.invoices.pending_days} 天`,
  ].join('\n');

  const PERSONAL_AGENT_NAME = '个人助理';

  const idList = (value) => {
    if (Array.isArray(value)) return value.map((v) => String(v)).filter(Boolean);
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map((v) => String(v)).filter(Boolean) : [];
      } catch { return []; }
    }
    return [];
  };

  const clip = (value, max) => {
    const text = String(value || '').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
  };

  async function personalAgentConfig() {
    const agent = (await sql`
      SELECT * FROM ai_agents
      WHERE name = ${PERSONAL_AGENT_NAME}
      ORDER BY is_system DESC, created_at ASC LIMIT 1`)[0];
    if (!agent) throw new Error('个人助理 Agent 未配置');
    if (String(agent.status || '') !== 'active') throw new Error('个人助理 Agent 未启用');
    if (agent.harness_id) return { agent, model: null, apiKey: '' };
    let model = agent.model_id
      ? (await sql`SELECT * FROM ai_models WHERE id = ${agent.model_id} LIMIT 1`)[0]
      : null;
    if (!model) {
      /* 没单独指定时跟随系统的协同引擎（Harness 优先，回落基模），新部署开箱即可对话 */
      const engine = await resolveCollabEngine(sql);
      if (engine.kind === 'harness') return { agent: { ...agent, harness_id: engine.row.id }, model: null, apiKey: '' };
      if (engine.kind === 'model') model = engine.row;
    }
    if (!model) throw new Error('个人助理未选择基模或 Harness');
    if (String(model.status || '') !== 'active') throw new Error(`基模已停用：${model.name || model.model_id}`);
    const apiKey = modelApiKey(model);
    if (!apiKey) throw new Error(`基模未配置 API Key：${model.name || model.model_id}`);
    return { agent, model, apiKey };
  }

  async function personalAgentPrompt(agent, userId, context) {
    const mem = await memoryOf(userId);
    const skillIds = idList(agent.skill_ids);
    const toolIds = idList(agent.tool_ids);
    const cliIds = idList(agent.cli_ids);
    const [skills, tools, cli] = await Promise.all([
      skillIds.length ? sql`SELECT name, note FROM ai_skills WHERE id = ANY(${skillIds}::uuid[]) AND status = 'active' ORDER BY name` : [],
      toolIds.length ? sql`SELECT name, code, description, scenario FROM ai_tools WHERE id = ANY(${toolIds}::uuid[]) AND status = 'active' ORDER BY name` : [],
      cliIds.length ? sql`SELECT name, capabilities FROM ai_cli_connections WHERE id = ANY(${cliIds}::uuid[]) AND status = 'active' ORDER BY name` : [],
    ]);
    const lines = [
      `你是投行 OA 的${agent.name}。角色定位：${agent.role || '为当前用户提供投研与办公协助'}`,
      `当前用户：${context?.user?.full_name || '当前用户'}${context?.user?.role ? `（${context.user.role}）` : ''}。`,
      '回答要求：直接、具体、可执行；不要使用“已记录到话题”这类占位话术；不确定的信息要明确说明，不要编造平台数据或执行结果。',
      '你可以使用 Markdown，但保持简洁，优先给结论和下一步。',
      '差旅机票 / 高铁查询由平台直接调用已启用的携程商旅和铁路12306 CLI；用户问差旅查询时，不要声称无法访问这些 CLI。',
    ];
    if (mem.persona) lines.push(`用户设定的个性：${clip(mem.persona, 1200)}`);
    if (mem.rules) lines.push(`用户设定的工作要求：${clip(mem.rules, 2000)}`);
    if (mem.memory) lines.push(`用户长期记忆：${clip(mem.memory, 4000)}`);
    if (context?.topicId && context?.user?.id) {
      const rules = await sql`
        SELECT content FROM related_memories
        WHERE scope = 'assistant_topic' AND owner_id = ${context.topicId} AND pool = 'cloud'
        ORDER BY created_at DESC LIMIT 20`;
      if (rules.length) lines.push(`本话题相关记忆（铁律 / 必须要求，回答时必须遵守）：\n${rules.map((r) => `- ${clip(r.content, 300)}`).join('\n')}`);
    }
    if (context?.source === 'calendar') {
      /* 实测踩过的坑：上一轮工具层问「几点开始」、用户回「全天」，闸门没接住，
         模型就自己写了一整段 .ics 让用户去导入——看似专业，实际什么都没写进日历。 */
      lines.push('当前在「日程对话」页面：**不要输出 .ics / VCALENDAR 文本，也不要让用户自己导入文件**。');
      if (context.calendarEngine === 'harness') {
        lines.push('本页已接通 Harness，你可以**真跑 CLI** 读写日程，命令：\n'
          + '- 查询：`node cli/aivestor-cli.js calendar --range today|week` 或 `--from 2026-12-15 --to 2026-12-20`\n'
          + '- 新建：`node cli/aivestor-cli.js calendar:create --title "…" --start "2026-12-15 09:00" --duration 60 --confirm 1`\n'
          + '- 改期：`node cli/aivestor-cli.js calendar:update --id <id> --start "…" --duration 60 --confirm 1`\n'
          + '- 删除：`node cli/aivestor-cli.js calendar:delete --id <id> --confirm 1`');
        lines.push('规则：用户把「什么时间 + 什么事」说清楚就直接执行，然后**按接口返回的真实结果回报**（条目 id、时间、冲突情况），不要凭印象描述；'
          + '时间或对象含糊（"下午那个会"）先问一句再动；写之前先查一遍当天日程，避免重复建。'
          + '查询类问题一律先跑 calendar 命令拿真实数据，禁止凭上下文猜。');
      } else {
        lines.push('写日历由系统在服务端直接完成（台账接口），你不需要也不应该生成日历文件。'
          + '若某句话没被识别成日程操作，就直说「这条没有写进日历」，并给出正确说法示例（例如「明天下午 3 点加一个投决材料评审，一小时」）。');
      }
    }
    if (context?.topicTitle) lines.push(`当前话题：${clip(context.topicTitle, 80)}`);
    if (skills.length) lines.push(`已启用技能：\n${skills.map((s) => `- ${s.name}${s.note ? `：${clip(s.note, 160)}` : ''}`).join('\n')}`);
    if (tools.length) lines.push(`能力清单（用于理解你可以协助的范围；绑定 Harness 时可通过 aivestor-oa 技能调用本机 CLI 与 OA 接口）：\n${tools.map((t) => `- ${t.name}（${t.code}）${t.description ? `：${clip(t.description, 160)}` : ''}`).join('\n')}`);
    if (cli.length) lines.push(`可参考的 CLI 能力（绑定 Harness 时可通过 aivestor-oa 技能执行；写操作必须先确认）：\n${cli.map((c) => `- ${c.name}${c.capabilities ? `：${clip(c.capabilities, 160)}` : ''}`).join('\n')}`);
    if (context?.payload) {
      /* 全局引用可能一次带 12 个对象，默认 4000 会把后面的截掉 */
      const raw = JSON.stringify(context.payload);
      const parts = Array.isArray(context.payload.parts) ? context.payload.parts : null;
      if (parts && parts.length) {
        const kinds = [...new Set(parts.map((p) => p && p.kind).filter(Boolean))];
        lines.push(`引用对象说明（界面上的引用就是下面这些 part，回复里不必再复述来源或加标注）：\n${kinds.map((k) => `- ${k}：${WORKSPACE_KIND_HINT[k] || '界面对象'}`).join('\n')}`);
      }
      lines.push(`当前对话上下文：\n${clip(raw, context?.source === 'workspace' ? 14000 : 4000)}`);
    }
    return lines.join('\n');
  }

  async function buildAgentReply(text, userId, topicTitle, context = {}) {
    const { agent, model, apiKey } = await personalAgentConfig();

    /* 「日程对话」页面优先走 Harness：CLI 里有 calendar / calendar:create / calendar:update / calendar:delete，
       能真查真写。基模没有命令行能力，只会在旁边编 .ics 或者说「没识别成日程操作」。
       只有没配 Harness 时才退回窄工具层（基模出 JSON、服务端按用户令牌写库）。 */
    const isCalendarPage = String(context.source || '') === 'calendar';
    let pageAgent = agent;
    let pageModel = model;
    let pageApiKey = apiKey;
    let calendarEngine = model ? 'model' : 'none';
    if (isCalendarPage) {
      let harness = null;
      try { harness = await loadHarness(sql, DSH_HARNESS_NAME); } catch { harness = null; }
      if (harness && String(harness.status || '') === 'active') {
        pageAgent = { ...agent, harness_id: harness.id };
        pageModel = null;
        pageApiKey = '';
        calendarEngine = 'harness';
      }
    }

    if (calendarEngine !== 'harness') {
      /* 日程是助理唯一能「写」的东西，走窄工具层：模型只产出结构化指令，
         真正落库用当前用户自己的令牌。详情见 lib/assistant-calendar.js 顶部注释。
         工具层要看得到最近几句：用户常先说「周二 9 点去南通开会」，再补一句「加入日程」，
         单看最后那句什么都抽不出来。只取本话题最近 6 条，且排除当前这句本身。 */
      let calendarHistory = [];
      if (context.topicId && isCalendarPage) {
        try {
          const rows = await sql`
            SELECT role, content FROM assistant_messages
            WHERE topic_id = ${context.topicId} AND user_id = ${userId}
            ORDER BY created_at DESC LIMIT 7`;
          calendarHistory = rows
            .filter((m) => String(m.content || '').trim() && String(m.content).trim() !== String(text || '').trim())
            .slice(0, 6)
            .reverse()
            .map((m) => ({ role: m.role, content: m.content }));
        } catch { calendarHistory = []; }
      }
      const calendarReply = await tryCalendarTurn({
        sql, user: context.user, text, model, apiKey,
        topicId: context.topicId || '', source: context.source || '',
        history: calendarHistory,
      });
      if (calendarReply) return calendarReply.reply;
    }

    const system = await personalAgentPrompt(pageAgent, userId, { ...context, topicTitle, calendarEngine });
    const topicId = context.topicId;
    let history = [];
    if (topicId) {
      const rows = await sql`
        SELECT role, content FROM assistant_messages
        WHERE topic_id = ${topicId} AND user_id = ${userId}
        ORDER BY created_at DESC LIMIT 21`;
      history = rows.slice(1).reverse()
        .filter((m) => ['user', 'assistant'].includes(m.role) && String(m.content || '').trim())
        .map((m) => ({ role: m.role, content: clip(m.content, 6000) }));
    }
    const result = await runAgentTurn({
      sql,
      agent: pageAgent,
      userId,
      system,
      history,
      text: String(text || '').trim(),
      model: pageModel,
      apiKey: pageApiKey,
      ...(isCalendarPage ? { timeoutMs: 120000 } : {}),
    });
    return result.content;
  }

  async function buildReply(text, userId, topicTitle) {
    const s = await statsOf(userId);
    const mem = await memoryOf(userId);
    const skills = await ensureSkills(userId);
    const on = skills.filter((x) => x.enabled).map((x) => x.name);
    const t = String(text).toLowerCase();
    const prefix = mem.persona ? '' : '';

    if (/统计|待办|概览|进展|项目数|未读|发票|行程|多少/.test(text)) {
      return `${prefix}按平台当前数据，给你一版待办口径（仅统计你这个账号可见的数据）：\n\n${statsText(s)}\n\n你可以继续让我针对其中一项展开，例如「把储备项目按赛道列出来」「把待报销发票按行程归集」。`;
    }
    if (/能做什么|能力|会什么|help|怎么用/.test(t)) {
      return `我目前可以基于平台数据帮你做这些事：\n\n- **数据梳理**：项目阶段与推进情况、未读邮件结构、行程与发票口径\n- **文档整理**：在话题里起草纪要、清单、汇报提纲，并存入右下角的「对话文档夹」\n- **按你的要求工作**：你可以在「个性化」里设定我的个性、工作要求和长期记忆\n\n当前启用的技能：${on.length ? on.join('、') : '暂无'}。`;
    }
    if (/文档|纪要|清单|提纲|写作|起草/.test(text)) {
      return `可以。我会把内容按「${topicTitle || '当前话题'}」的上下文来组织，成稿后你可以点输入框左侧的「＋ 文件」上传附件，或告诉我要保存的文件名，我会把它放进你的对话文档夹（仅本账号可见）。\n\n建议结构：\n- 背景与目的\n- 关键事实与数据\n- 结论与待办\n\n把素材发我，我先出一版初稿。`;
    }
    const tail = mem.rules ? `\n\n我会继续遵循你设定的工作要求：${mem.rules.slice(0, 120)}${mem.rules.length > 120 ? '…' : ''}` : '';
    return `已记录到话题「${topicTitle || '新话题'}」。这条信息会作为本话题的上下文，后续追问不用重复背景。${tail}\n\n如果需要我直接产出，可以接着说：\n- 「按上面的信息出一份纪要」\n- 「用平台数据补充项目 / 发票口径」\n- 「把结论整理成待办清单」`;
  }

  /* ------------------------------------------------------------ 差旅订票规划 */
  const TRAVEL_CLI_FILES = { ctrip: 'ctrip-cli.js', rail12306: 'rail12306-cli.js' };
  const hasPerm = (user, key) => Boolean(user && (user.role === 'super_admin' || (user.permissions && user.permissions[key] === true)));

  const ymdOf = (value) => {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value || '').slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  };
  const cityOf = (value) => String(value || '').replace(/[省市]$/, '').trim();
  const tripCity = (trip) => {
    const list = Array.isArray(trip.destinations) ? trip.destinations : [];
    const first = list.map((x) => (x && x.city) || '').find(Boolean);
    const raw = first || String(trip.destination || '').split(/[-—/]/).filter(Boolean).pop() || '';
    return cityOf(raw);
  };
  const officeOrigin = async () => {
    const row = (await sql`SELECT office_address FROM funds
      WHERE office_address IS NOT NULL AND office_address <> ''
      ORDER BY CASE WHEN office_address LIKE '%上海%' THEN 0 ELSE 1 END, created_at
      LIMIT 1`)[0];
    const address = (row && row.office_address) || '上海市浦东新区世纪大道 100 号环球金融中心 28F';
    const city = ['上海', '北京', '深圳', '广州', '杭州', '南京', '成都', '武汉', '西安', '重庆', '苏州', '厦门']
      .find((name) => address.includes(name)) || '上海';
    return { address, city };
  };
  const fmtMin = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    if (n < 60) return `${Math.round(n)} 分钟`;
    const h = Math.floor(n / 60);
    const m = Math.round(n % 60);
    return `${h} 小时${m ? ` ${m} 分钟` : ''}`;
  };
  const shortAt = (v) => String(v || '').replace(/^\d{4}-/, '').replace('T', ' ');
  const routeText = (r) => {
    if (!r) return '';
    if (r.error) return r.error;
    const base = `${r.mode_label || '接驳'} ${fmtMin(r.duration_min)}`;
    return r.estimated ? `${base}（估算）` : base;
  };
  const compactTransport = (x) => x ? ({
    category: x.category,
    category_label: x.category_label,
    option_index: x.option_index,
    title: x.title,
    from: x.from,
    to: x.to,
    date: x.depart_at ? String(x.depart_at).slice(0, 10) : '',
    from_hub: x.from_hub,
    to_hub: x.to_hub,
    depart_at: x.depart_at,
    arrive_at: x.arrive_at,
    recommended_depart_at: x.recommended_depart_at,
    ride_min: x.ride_min,
    station_buffer_min: x.station_buffer_min,
    transfer_min: x.transfer_min,
    total_min: x.total_min,
    price: x.price,
    seats_left: x.seats_left,
    origin_to_hub: x.origin_to_hub ? {
      duration_min: x.origin_to_hub.duration_min, mode_label: x.origin_to_hub.mode_label,
      summary: x.origin_to_hub.summary, estimated: Boolean(x.origin_to_hub.estimated), error: x.origin_to_hub.error || '',
    } : null,
    hub_to_destination: x.hub_to_destination ? {
      duration_min: x.hub_to_destination.duration_min, mode_label: x.hub_to_destination.mode_label,
      summary: x.hub_to_destination.summary, estimated: Boolean(x.hub_to_destination.estimated), error: x.hub_to_destination.error || '',
    } : null,
  }) : null;
  const compactHotel = (x) => x ? ({
    option_index: x.option_index,
    title: x.title,
    hotel_name: x.hotel_name,
    address: x.address,
    price: x.price,
    nightly_price: x.nightly_price,
    checkin_date: x.checkin_date,
    checkout_date: x.checkout_date,
    hotel_to_meeting: x.hotel_to_meeting ? {
      duration_min: x.hotel_to_meeting.duration_min, mode_label: x.hotel_to_meeting.mode_label,
      summary: x.hotel_to_meeting.summary, estimated: Boolean(x.hotel_to_meeting.estimated), error: x.hotel_to_meeting.error || '',
    } : null,
    hub_to_hotel: x.hub_to_hotel ? {
      duration_min: x.hub_to_hotel.duration_min, mode_label: x.hub_to_hotel.mode_label,
      summary: x.hub_to_hotel.summary, estimated: Boolean(x.hub_to_hotel.estimated), error: x.hub_to_hotel.error || '',
    } : null,
    total_commute_min: x.total_commute_min,
    note: x.note || '',
  }) : null;

  const transportBlock = (x, label) => {
    if (!x) return '';
    const hubs = `${x.from_hub || x.from} → ${x.to_hub || x.to}`;
    const total = Number(x.total_min) > 0
      ? `门到门约 ${fmtMin(x.total_min)}`
      : `门到门约 ${fmtMin(Number(x.ride_min || 0) + Number(x.station_buffer_min || 0) + 70)}（两端接驳按各 35 分钟估算）`;
    const departHint = x.recommended_depart_at ? ` · 建议 ${shortAt(x.recommended_depart_at)} 出发` : '';
    const routeBits = [];
    if (x.origin_to_hub) routeBits.push(`出发地→枢纽 ${routeText(x.origin_to_hub)}${x.origin_to_hub.summary ? ` · ${x.origin_to_hub.summary}` : ''}`);
    if (x.hub_to_destination) routeBits.push(`枢纽→目的地 ${routeText(x.hub_to_destination)}${x.hub_to_destination.summary ? ` · ${x.hub_to_destination.summary}` : ''}`);
    const routeLine = routeBits.length ? routeBits.join('；') : '路线：出发地→枢纽→目的地（地图未配置，按各 35 分钟估算）';
    return `- **${label}** ${x.title || x.category_label} · ${hubs}
  ${shortAt(x.depart_at)} → ${shortAt(x.arrive_at)} · 在途 ${fmtMin(x.ride_min)} · ${money(x.price)}
  ${total}${departHint}
  ${routeLine}`;
  };
  const hotelBlock = (x, label) => {
    if (!x) return '';
    const commute = Number(x.total_commute_min) > 0
      ? ` · 枢纽到酒店 + 酒店到会场约 ${fmtMin(x.total_commute_min)}`
      : ' · 地图未配置，酒店到会场耗时未计算';
    const routeBits = [];
    if (x.hub_to_hotel) routeBits.push(`枢纽→酒店 ${routeText(x.hub_to_hotel)}${x.hub_to_hotel.summary ? ` · ${x.hub_to_hotel.summary}` : ''}`);
    if (x.hotel_to_meeting) routeBits.push(`酒店→会场 ${routeText(x.hotel_to_meeting)}${x.hotel_to_meeting.summary ? ` · ${x.hotel_to_meeting.summary}` : ''}`);
    const nights = x.checkin_date && x.checkout_date
      ? Math.max(1, Math.round((new Date(`${x.checkout_date}T00:00:00+08:00`) - new Date(`${x.checkin_date}T00:00:00+08:00`)) / 86400000))
      : 0;
    const nightly = Number(x.nightly_price || x.price || 0);
    const total = Number(x.price || 0);
    const priceText = nights > 1 ? `${money(nightly)}/晚 · ${nights} 晚共 ${money(total)}` : `${money(total)}/晚`;
    return `- **${label}** ${x.hotel_name || x.title} · ${x.address || '地址待确认'} · ${priceText}
  入住 ${x.checkin_date} → ${x.checkout_date}${commute}${routeBits.length ? `\n  ${routeBits.join('；')}` : ''}`;
  };

  const buildTripPlanText = (trip, from, to, plan, origin) => {
    const rec = plan.transport.recommended;
    const hotel = plan.hotel.recommended;
    const lines = [];
    lines.push(`主人，已按出差申请生成差旅计划：`);
    lines.push(`**出差** ${trip.owner_name || trip.full_name || ''} · ${from} → ${to} · ${ymdOf(trip.start_date)} 至 ${ymdOf(trip.end_date)}`);
    if (origin && origin.address) lines.push(`**出发** ${origin.address}`);
    if (trip.reason) lines.push(`**事由** ${trip.reason}`);
    if (from === to) {
      lines.push(`出发地与目的地同为 ${to}，本次不查询机票 / 高铁票${hotel ? '，仅安排住宿' : ''}。`);
    } else if (rec) {
      lines.push(transportBlock(rec, '推荐交通'));
      const alternatives = plan.transport.options.filter((x) => !(x.category === rec.category && x.option_index === rec.option_index)).slice(0, 2);
      if (alternatives.length) {
        lines.push(`**备选交通**`);
        lines.push(...alternatives.map((x) => `- ${x.title} · ${x.from_hub || x.from} → ${x.to_hub || x.to} · ${shortAt(x.depart_at)} → ${shortAt(x.arrive_at)} · ${money(x.price)}`));
      }
    } else {
      lines.push(`暂未查到可用航班 / 高铁票。`);
    }
    if (hotel) {
      lines.push(hotelBlock(hotel, '推荐酒店'));
      const hotelAlternatives = plan.hotel.options.filter((x) => !(x.hotel_name === hotel.hotel_name && x.option_index === hotel.option_index)).slice(0, 2);
      if (hotelAlternatives.length) {
        lines.push(`**备选酒店**`);
        lines.push(...hotelAlternatives.map((x) => `- ${x.hotel_name || x.title} · ${x.address || '地址待确认'} · ${money(x.nightly_price || x.price)}/晚`));
      }
    }
    const warnings = [...new Set((plan.warnings || []).filter(Boolean))];
    if (plan.map && plan.map.mode === 'unconfigured') {
      warnings.unshift('地图未配置：机场 / 车站按到达时间排序，酒店按价格排序；接驳时间按各 35 分钟估算。');
    } else if (plan.map && plan.map.mode === 'approx') {
      warnings.unshift('地图为估算模式：接驳时间为直线距离估算。');
    }
    if (warnings.length) {
      lines.push(`**提示**`);
      lines.push(...warnings.map((x) => `- ${x}`));
    }
    lines.push(`请主任批准。批准后我会调用携程 / 12306 CLI 按此计划订票${plan.map && plan.map.mode !== 'live' ? '；当前为本地联调模式，不会真实出票' : ''}。`);
    return lines.join('\n\n');
  };

  const runTravelCli = async (vendor, argv) => {
    const file = path.join(DEV_ROOT, 'cli', TRAVEL_CLI_FILES[vendor]);
    if (!fs.existsSync(file)) throw new Error(`未找到 ${vendor} 订票 CLI`);
    const { stdout } = await execFileAsync(process.execPath, [file, ...argv], {
      cwd: DEV_ROOT,
      timeout: 180000,
      maxBuffer: 20 * 1024 * 1024,
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa',
      },
    });
    const text = String(stdout || '').trim();
    const start = text.indexOf('{');
    if (start < 0) throw new Error(`${vendor} CLI 未返回结果`);
    let data;
    try { data = JSON.parse(text.slice(start)); } catch { throw new Error(`${vendor} CLI 返回格式无法解析`); }
    if (!data || data.ok !== true) throw new Error((data && data.error) || `${vendor} CLI 订票失败`);
    return data;
  };

  const travelCity = (value) => String(value || '')
    .replace(/(?:帮我|请|查一下|查询|查下|看下|看看|一下|明天|今天|后天|大后天|出发|从|去|到|飞|的|机票|航班|飞机|高铁票?|火车票?|票|有哪些|多少钱|价格|机场|火车站|车站|高铁站)/g, '')
    .replace(/^[我你他她它咱]+/, '')
    .replace(/[和与及、,，;；\s]+$/, '')
    .replace(/[省市]$/, '')
    .trim();

  const travelDateOf = (text) => {
    const explicit = String(text || '').match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})日?/);
    if (explicit) return `${explicit[1]}-${String(explicit[2]).padStart(2, '0')}-${String(explicit[3]).padStart(2, '0')}`;
    const md = String(text || '').match(/(\d{1,2})月(\d{1,2})日?/);
    if (md) {
      const today = ymdOf(new Date());
      const year = Number(md[1]) < Number(today.slice(5, 7)) ? Number(today.slice(0, 4)) + 1 : Number(today.slice(0, 4));
      return `${year}-${String(md[1]).padStart(2, '0')}-${String(md[2]).padStart(2, '0')}`;
    }
    const rel = [[/大后天/, 3], [/后天/, 2], [/明天|明日/, 1], [/今天|今日/, 0]].find(([re]) => re.test(text));
    if (rel) {
      const d = new Date(`${ymdOf(new Date())}T12:00:00+08:00`);
      d.setDate(d.getDate() + rel[1]);
      return ymdOf(d);
    }
    return '';
  };

  const travelIntentOf = (text) => {
    const raw = String(text || '');
    if (!/(查|搜|看看|看下|有哪些|多少|价格|班次|订|买|航班)/.test(raw)) return null;
    const flight = /机票|航班|飞机/.test(raw);
    const train = /高铁|动车|火车|12306/.test(raw);
    if (!flight && !train) return null;
    const route = raw.match(/(?:从)?([\u4e00-\u9fa5]{2,8})(?:飞|到|去)([\u4e00-\u9fa5]{2,8})/);
    let from = route ? travelCity(route[1]) : '';
    let to = route ? travelCity(route[2]) : '';
    if (!to) {
      const dest = raw.match(/(?:飞|到|去)([\u4e00-\u9fa5]{2,8})/);
      to = dest ? travelCity(dest[1]) : '';
    }
    return { flight, train, from, to, date: travelDateOf(raw) };
  };

  const hmOf = (value) => {
    const d = value ? new Date(value) : null;
    if (!d || Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(d);
  };

  const moneyText = (value) => '¥' + Number(value || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 });

  const buildTravelReply = async (text) => {
    const intent = travelIntentOf(text);
    if (!intent) return null;
    if (!intent.from || !intent.to || !intent.date) {
      const office = await officeOrigin();
      return [
        '可以查。请告诉我完整的出发城市、到达城市和日期，例如：',
        `“查一下明天${office.city}飞北京的机票和高铁票”。`,
      ].join('\n');
    }
    if (intent.from === intent.to) return `出发地和目的地都是 ${intent.to}，请换一个到达城市。`;

    const tasks = [];
    if (intent.flight) {
      tasks.push(runTravelCli('ctrip', [
        'flight', 'search', '--from', intent.from, '--to', intent.to, '--date', intent.date, '--limit', '5',
      ]).then((data) => ({ kind: 'flight', data })).catch((error) => ({ kind: 'flight', error })));
    }
    if (intent.train) {
      tasks.push(runTravelCli('rail12306', [
        'train', 'search', '--from', intent.from, '--to', intent.to, '--date', intent.date, '--limit', '5',
      ]).then((data) => ({ kind: 'train', data })).catch((error) => ({ kind: 'train', error })));
    }
    const results = await Promise.all(tasks);
    const lines = [`**${intent.from} → ${intent.to} · ${intent.date}**`];
    let sandbox = false;

    const byKind = (kind) => results.find((x) => x.kind === kind);
    const flight = byKind('flight');
    if (flight) {
      lines.push('**机票**');
      if (flight.error) {
        lines.push(`查询失败：${String(flight.error.message || flight.error).slice(0, 200)}`);
      } else {
        const offers = [...(flight.data.offers || [])].sort((a, b) => new Date(a.depart_at) - new Date(b.depart_at));
        if (!offers.length) lines.push('未查到可用航班。');
        else {
          lines.push('| 航班 | 时间 | 机场 | 舱位 | 价格 | 余票 |');
          lines.push('| --- | --- | --- | --- | --- | --- |');
          for (const o of offers) {
            lines.push(`| ${o.flight_no || o.title} | ${ymdOf(o.depart_at).slice(5)} ${hmOf(o.depart_at)} → ${hmOf(o.arrive_at)} | ${o.from_airport || ''} → ${o.to_airport || ''} | ${o.cabin || '—'} | ${moneyText(o.price)} | ${o.seats_left ?? '—'} |`);
          }
        }
        if (flight.data.mode === 'sandbox' || flight.data.warning) sandbox = true;
      }
    }

    const train = byKind('train');
    if (train) {
      lines.push('**高铁票**');
      if (train.error) {
        lines.push(`查询失败：${String(train.error.message || train.error).slice(0, 200)}`);
      } else {
        const offers = [...(train.data.offers || [])].sort((a, b) => new Date(a.depart_at) - new Date(b.depart_at));
        if (!offers.length) lines.push('未查到可用车次。');
        else {
          lines.push('| 车次 | 时间 | 车站 | 席别 | 价格 | 余票 |');
          lines.push('| --- | --- | --- | --- | --- | --- |');
          for (const o of offers) {
            lines.push(`| ${o.train_no || o.title} | ${ymdOf(o.depart_at).slice(5)} ${hmOf(o.depart_at)} → ${hmOf(o.arrive_at)} | ${o.from_station || ''} → ${o.to_station || ''} | ${o.seat_class || '—'} | ${moneyText(o.price)} | ${o.seats_left ?? '—'} |`);
          }
        }
        sandbox = true;
      }
    }

    if (sandbox) {
      lines.push('> 已调用携程商旅 CLI 与铁路12306 CLI；携程商旅 MCP 未配置，机票和高铁为本地联调数据，不是实时库存，不能直接出票。');
    }
    lines.push('需要我按起飞时间或价格重排、继续查返程或酒店，直接说。');
    return lines.join('\n\n');
  };

  /* ------------------------------------------------------------ 企查查工商查询 */
  const QCC_CLI = path.join(DEV_ROOT, 'cli', 'qcc-agent-cli.js');

  const qccCompanyOf = (text) => {
    const m = String(text || '').match(/[\u4e00-\u9fa5A-Za-z0-9（）()·]{2,60}?(?:股份有限公司|有限责任公司|有限公司|集团有限公司|集团|公司|企业|银行|事务所|研究院|合作社|中心|厂|店)/);
    if (!m) return '';
    let name = m[0];
    for (let i = 0; i < 5; i += 1) {
      const next = name.replace(/^(?:帮我|帮忙|请|麻烦|劳驾|给我|查询|查一下|查下|查|看看|看下|一下|关于|我想查询|我想查|想查询|想查|了解一下|了解|我|你)+/, '');
      if (next === name) break;
      name = next;
    }
    return name.replace(/^(?:一下|下)/, '').trim();
  };

  const qccIntentOf = (text) => {
    const raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    if (/(创建|新建|添加|发起|立项|建项目|建个|建一个)/.test(raw) && /项目/.test(raw)) return null;
    const company = qccCompanyOf(raw);
    const topic = /(工商|股东|股权结构|持股|法人|注册资本|统一社会信用代码|主要人员|高管|董监高|变更记录|工商变更|对外投资|分支机构|分公司|实控人|实际控制人|受益所有人|UBO|年报|年度报告|财务数据|营收|净利润|上市信息|股票代码|联系方式|公司信息|企业信息|风险|司法|诉讼|失信|被执行|招投标|标讯)/i.test(raw);
    const asks = /(查询|查一下|查下|查查|查一查|看看|看下|了解|多少|是什么|是谁|有哪些|怎么样|如何|帮我|给我|麻烦|(?:^|[，。！？\s])查)/.test(raw);
    if (!topic && !(company && asks)) return null;
    if (!company) {
      if (!asks) return null;
      /* 没说企业名时，只有明确的工商类问题才追问企业名；“今年业绩/净利润/推进中项目”这类是问本公司经营，交给经营数据和基模 */
      if (/(我们|我司|本公司|公司今年|今年|本年|本月|本周|业绩|项目|回款|合同|收入|毛利|人天|团队|部门)/.test(raw)) return null;
      if (!/(工商|股东|股权结构|法人|注册资本|统一社会信用代码|主要人员|董监高|变更记录|对外投资|分支机构|实控人|实际控制人|受益所有人|UBO|年报|上市信息|股票代码|司法|诉讼|失信|被执行)/i.test(raw)) return null;
      return { missing: true };
    }
    if (/(招投标|标讯|招标|中标)/.test(raw)) return { unsupported: true, label: '招投标' };
    const table = [
      ['risk', 'get_company_risk_scan', '风险扫描', /风险|司法|诉讼|失信|被执行/],
      ['company', 'get_beneficial_owners', '受益所有人', /受益所有人|UBO|最终受益/i],
      ['company', 'get_actual_controller', '实际控制人', /实际控制人|实控人/],
      ['company', 'get_change_records', '变更记录', /变更记录|工商变更|变更历史/],
      ['company', 'get_shareholder_info', '股东结构', /股东|股权结构|持股/],
      ['company', 'get_key_personnel', '主要人员', /主要人员|高管|董监高|核心人员/],
      ['company', 'get_external_investments', '对外投资', /对外投资|投资企业/],
      ['company', 'get_branches', '分支机构', /分支机构|分公司/],
      ['company', 'get_annual_reports', '年度报告', /年报|年度报告/],
      ['company', 'get_financial_data', '财务数据', /财务数据|营收|净利润/],
      ['company', 'get_listing_info', '上市信息', /上市信息|股票代码/],
      ['company', 'get_contact_info', '联系方式', /联系方式|电话|邮箱/],
      ['company', 'get_company_registration_info', '工商信息', /工商|注册|法人|注册资本|统一社会信用代码|成立|地址|经营范围|公司信息|企业信息/],
    ];
    const hit = table.find(([, , , re]) => re.test(raw));
    return { company, server: hit ? hit[0] : 'company', tool: hit ? hit[1] : 'get_company_registration_info', label: hit ? hit[2] : '工商信息' };
  };

  const runQccCli = async (server, tool, company) => {
    if (!fs.existsSync(QCC_CLI)) throw new Error('未找到企查查 CLI');
    const { stdout, stderr } = await execFileAsync(process.execPath, [QCC_CLI, server, tool, '--searchKey', company, '--json'], {
      cwd: DEV_ROOT,
      timeout: 120000,
      maxBuffer: 30 * 1024 * 1024,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1' },
    });
    const text = String(stdout || '');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error(String(stderr || '企查查 CLI 未返回结果').slice(0, 300));
    return JSON.parse(text.slice(start, end + 1));
  };

  const qccCell = (value) => {
    if (value == null) return '';
    if (Array.isArray(value)) return value.map(qccCell).join('、');
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
  };

  const qccRegistrationReply = (data, company) => {
    const lines = [`**${data['企业名称'] || company}**`];
    const fields = [
      ['统一社会信用代码', '统一社会信用代码'], ['法定代表人', '法定代表人'], ['登记状态', '登记状态'],
      ['成立日期', '成立日期'], ['注册资本', '注册资本'], ['实缴资本', '实缴资本'],
      ['企业类型', '企业类型'], ['所属地区', '所属地区'], ['参保人数', '参保人数'],
    ];
    for (const [label, key] of fields) {
      const value = qccCell(data[key]);
      if (value) lines.push(`- **${label}**：${value}`);
    }
    const scope = qccCell(data['经营范围']);
    if (scope) lines.push(`- **经营范围**：${scope.length > 220 ? `${scope.slice(0, 220)}…` : scope}`);
    lines.push('> 数据来源：企查查 CLI。');
    return lines.join('\n');
  };

  const qccGenericReply = (data, label, company) => {
    const lines = [`**${company} · ${label}**`];
    const summary = qccCell(data['摘要'] || data.summary);
    if (summary) lines.push(summary);
    const list = Object.values(data).find((v) => Array.isArray(v) && v.length);
    if (list) {
      const keys = Object.keys(list[0] || {}).filter((k) => typeof list[0][k] !== 'object').slice(0, 4);
      if (keys.length) {
        lines.push(`| ${keys.join(' | ')} |`);
        lines.push(`| ${keys.map(() => '---').join(' | ')} |`);
        for (const item of list.slice(0, 20)) lines.push(`| ${keys.map((k) => qccCell(item[k])).join(' | ')} |`);
        if (list.length > 20) lines.push(`> 共 ${list.length} 条，仅展示前 20 条。`);
      }
    } else {
      for (const [key, value] of Object.entries(data)) {
        if (['企业名称', '摘要'].includes(key)) continue;
        const text = qccCell(value);
        if (text) lines.push(`- **${key}**：${text.length > 240 ? `${text.slice(0, 240)}…` : text}`);
      }
    }
    lines.push('> 数据来源：企查查 CLI。');
    return lines.join('\n');
  };

  const buildQccReply = async (text) => {
    const intent = qccIntentOf(text);
    if (!intent) return null;
    if (intent.missing) return '请告诉我要查询的企业全称（或统一社会信用代码），例如：“查一下企查查科技股份有限公司的工商信息”。';
    if (intent.unsupported) return `企查查的${intent.label}查询还没有接入个人助理，目前支持工商信息、股东结构、主要人员、变更记录、对外投资、分支机构、实控人、受益所有人、年报、财务、上市、联系方式、风险扫描。`;
    let data;
    try {
      data = await runQccCli(intent.server, intent.tool, intent.company);
    } catch (error) {
      return `企查查查询失败：${String(error.message || error).slice(0, 240)}`;
    }
    if (data && data['无匹配项']) return `未查到「${intent.company}」：${data['无匹配项']}`;
    if (intent.tool === 'get_company_registration_info') return qccRegistrationReply(data, intent.company);
    return qccGenericReply(data, intent.label, intent.company);
  };

  const bookTripPlan = async (chosen, trip) => {
    const results = [];
    const username = trip.username;
    const traveler = trip.owner_name || trip.full_name || username;
    if (chosen.transport) {
      const t = chosen.transport;
      const vendor = t.category === 'train' ? 'rail12306' : 'ctrip';
      try {
        const data = await runTravelCli(vendor, [
          t.category, 'book',
          '--from', t.from, '--to', t.to, '--date', t.date,
          '--option', String(t.option_index), '--user', username, '--traveler', traveler, '--confirm', '1',
        ]);
        results.push({
          type: t.category, label: t.category_label || t.title,
          ok: true, vendor, mode: data.mode || (vendor === 'rail12306' ? 'sandbox' : ''), order: data.order || null,
          warning: data.warning || (vendor === 'rail12306' ? '铁路 12306 CLI 当前为本地联调，未向 12306 下单' : ''),
          payment: data.payment ? { url: data.payment.url || '', page_url: data.payment.page_url || '' } : null,
        });
      } catch (e) {
        results.push({ type: t.category, label: t.category_label || t.title, ok: false, vendor, error: String(e.message || e) });
      }
    }
    if (chosen.hotel) {
      const h = chosen.hotel;
      try {
        const data = await runTravelCli('ctrip', [
          'hotel', 'book',
          '--city', chosen.to || trip.to,
          '--checkin', h.checkin_date, '--checkout', h.checkout_date,
          '--option', String(h.option_index), '--user', username, '--traveler', traveler, '--confirm', '1',
        ]);
        results.push({
          type: 'hotel', label: '宾馆', ok: true, vendor: 'ctrip', mode: data.mode || '',
          order: data.order || null, warning: data.warning || '',
          payment: data.payment ? { url: data.payment.url || '', page_url: data.payment.page_url || '' } : null,
        });
      } catch (e) {
        results.push({ type: 'hotel', label: '宾馆', ok: false, vendor: 'ctrip', error: String(e.message || e) });
      }
    }
    return results;
  };

  const bookingText = (results) => {
    const ok = results.filter((x) => x.ok);
    const bad = results.filter((x) => !x.ok);
    const lines = [];
    lines.push(ok.length ? `已按批准计划完成订票：` : `订票未完成：`);
    for (const x of ok) {
      const order = x.order || {};
      lines.push(`- **${x.label}** ${order.title || ''} · 订单号 ${order.order_no || '-'} · ${money(order.amount || 0)}${x.mode === 'sandbox' ? '（本地联调）' : ''}`);
    }
    for (const x of bad) lines.push(`- **${x.label}** 订票失败：${x.error}`);
    const warnings = [...new Set(ok.map((x) => x.warning).filter(Boolean))];
    if (warnings.length) lines.push(`**提示**\n${warnings.map((x) => `- ${x}`).join('\n')}`);
    const pay = ok.map((x) => x.payment && x.payment.url).filter(Boolean);
    if (pay.length) lines.push(`**支付** ${pay.join('\n')}`);
    return lines.join('\n\n');
  };

  /* ------------------------------------------------------------ 差旅计划与审批订票 */
  app.post('/api/assistant/trip-plan', auth, wrap(async (req, res) => {
    const userId = uid(req);
    if (!hasPerm(req.user, 'travel.plan')) return res.status(403).json({ error: '当前账号无差旅规划权限' });
    const tripId = String((req.body || {}).trip_id || '').trim();
    if (!tripId) return res.status(400).json({ error: '缺少出差申请' });

    const trip = (await sql`SELECT t.*, u.username, u.full_name AS owner_name
      FROM business_trips t JOIN oa_users u ON u.id = t.user_id
      WHERE t.id = ${tripId} AND t.user_id = ${userId} LIMIT 1`)[0];
    if (!trip) return res.status(404).json({ error: '出差申请不存在，或仅本人可操作' });
    if (trip.status !== 'approved') return res.status(409).json({ error: '出差申请尚未通过，不能订票' });

    const existing = (await sql`SELECT m.id, m.topic_id FROM assistant_messages m
      WHERE m.user_id = ${userId} AND m.context->>'kind' = 'trip_plan'
        AND m.context->>'trip_id' = ${tripId}
        AND m.context->>'status' IN ('pending_approval', 'booked', 'partial')
      ORDER BY m.created_at DESC LIMIT 1`)[0];
    if (existing) {
      const topic = (await sql`SELECT id, title, source, kb_path, kb_title, created_at, updated_at
        FROM assistant_topics WHERE id = ${existing.topic_id} AND user_id = ${userId}`)[0];
      const messages = await sql`SELECT id, role, content, context, created_at FROM assistant_messages
        WHERE topic_id = ${existing.topic_id} AND user_id = ${userId} ORDER BY created_at ASC LIMIT 500`;
      return res.json({ data: { topic, messages, reused: true } });
    }

    const to = tripCity(trip);
    if (!to) return res.status(400).json({ error: '出差申请缺少目的地' });
    const origin = await officeOrigin();
    const from = origin.city;
    const start = ymdOf(trip.start_date);
    const end = ymdOf(trip.end_date);
    const nights = Math.max(0, Math.round((new Date(`${end}T00:00:00+08:00`) - new Date(`${start}T00:00:00+08:00`)) / 86400000));
    const sameCity = from === to;

    const plan = await planTravelItinerary({
      from,
      to,
      date: start,
      return_date: nights > 0 ? end : '',
      origin: origin.address,
      meeting: `${to}市中心`,
      modes: sameCity ? '' : 'flight,train',
      include_hotels: nights > 0,
      nights: nights || undefined,
      limit: 6,
    });

    const context = {
      kind: 'trip_plan',
      version: 1,
      status: 'pending_approval',
      trip_id: trip.id,
      trip: {
        id: trip.id,
        title: `出差 · ${from} → ${to}`,
        owner_name: trip.owner_name || trip.full_name || '',
        user_id: trip.user_id,
        username: trip.username,
        from,
        to,
        start_date: start,
        end_date: end,
        reason: trip.reason || '',
      },
      plan: {
        query: plan.query,
        map: plan.map,
        warnings: plan.warnings || [],
        transport: plan.transport.options.slice(0, 5).map(compactTransport),
        hotel: plan.hotel.options.slice(0, 5).map(compactHotel),
      },
      chosen: { to, transport: compactTransport(plan.transport.recommended), hotel: compactHotel(plan.hotel.recommended) },
      created_at: new Date().toISOString(),
    };
    const content = buildTripPlanText(trip, from, to, plan, origin);

    const topic = (await sql`INSERT INTO assistant_topics (user_id, title)
      VALUES (${userId}, ${`订票 · ${to}`.slice(0, 60)})
      RETURNING id, title, source, kb_path, kb_title, created_at, updated_at`)[0];
    const userMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content)
      VALUES (${topic.id}, ${userId}, 'user', ${`已通过的出差申请：${from} → ${to}，${start} 至 ${end}。事由：${trip.reason || '未填写'}。请查询机票 / 高铁票、酒店和交通路线，计算行程时间并给出订票计划。`})
      RETURNING id, role, content, context, created_at`)[0];
    const aiMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'assistant', ${content}, ${sql.json(context)})
      RETURNING id, role, content, context, created_at`)[0];
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
    res.status(201).json({ data: { topic, messages: [userMsg, aiMsg] } });
  }));

  app.post('/api/assistant/trip-plan/:id/approve', auth, wrap(async (req, res) => {
    const userId = uid(req);
    if (!hasPerm(req.user, 'travel.book')) return res.status(403).json({ error: '当前账号无差旅预订权限' });

    const msg = (await sql`SELECT m.id, m.topic_id, m.context, m.content
      FROM assistant_messages m JOIN assistant_topics t ON t.id = m.topic_id AND t.user_id = m.user_id
      WHERE m.id = ${req.params.id} AND m.user_id = ${userId} AND m.role = 'assistant' LIMIT 1`)[0];
    if (!msg) return res.status(404).json({ error: '订票计划不存在' });
    const current = msg.context || {};
    if (current.kind !== 'trip_plan') return res.status(400).json({ error: '不是订票计划' });
    if (current.status === 'booked') return res.status(409).json({ error: '该计划已完成订票' });
    if (!['pending_approval', 'failed'].includes(String(current.status || ''))) {
      return res.status(409).json({ error: '该计划正在处理或已部分完成，不能重复订票' });
    }

    const trip = (await sql`SELECT t.*, u.username, u.full_name AS owner_name
      FROM business_trips t JOIN oa_users u ON u.id = t.user_id
      WHERE t.id = ${current.trip_id} AND t.user_id = ${userId} LIMIT 1`)[0];
    if (!trip) return res.status(404).json({ error: '出差申请不存在' });
    if (trip.status !== 'approved') return res.status(409).json({ error: '出差申请已不是已通过状态，不能订票' });

    const locked = (await sql`UPDATE assistant_messages
      SET context = jsonb_set(context, '{status}', '"booking"', true)
      WHERE id = ${msg.id} AND user_id = ${userId} AND context->>'status' IN ('pending_approval', 'failed')
      RETURNING context`)[0];
    if (!locked) return res.status(409).json({ error: '该计划正在处理，请勿重复提交' });

    const ctx = locked.context || current;
    const chosen = ctx.chosen || {};
    if (!chosen.transport && !chosen.hotel) {
      await sql`UPDATE assistant_messages SET context = ${sql.json({ ...ctx, status: 'failed', error: '计划中没有可预订的交通或酒店' })} WHERE id = ${msg.id}`;
      return res.status(400).json({ error: '计划中没有可预订的交通或酒店' });
    }

    let results;
    try {
      results = await bookTripPlan(chosen, { ...trip, to: (ctx.trip && ctx.trip.to) || tripCity(trip) });
    } catch (e) {
      results = [{ type: 'plan', label: '订票', ok: false, error: String(e.message || e) }];
    }
    const okCount = results.filter((x) => x.ok).length;
    const failCount = results.filter((x) => !x.ok).length;
    const status = okCount && !failCount ? 'booked' : (okCount ? 'partial' : 'failed');
    const error = failCount ? results.filter((x) => !x.ok).map((x) => `${x.label}：${x.error}`).join('；') : '';
    const next = {
      ...ctx,
      status,
      bookings: results.map((x) => ({
        type: x.type, label: x.label, ok: x.ok, vendor: x.vendor || '', mode: x.mode || '',
        order_no: x.order ? x.order.order_no : '', order_id: x.order ? x.order.id : '',
        amount: x.order ? x.order.amount : null, title: x.order ? x.order.title : '',
        warning: x.warning || '', error: x.error || '',
      })),
      error,
      approved_at: new Date().toISOString(),
      approved_by: userId,
    };
    await sql`UPDATE assistant_messages SET context = ${sql.json(next)} WHERE id = ${msg.id}`;

    const resultText = bookingText(results);
    const resultCtx = {
      kind: 'trip_plan_result',
      status,
      trip_id: ctx.trip_id,
      plan_message_id: msg.id,
      bookings: next.bookings,
      error,
    };
    const resultMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${msg.topic_id}, ${userId}, 'assistant', ${resultText}, ${sql.json(resultCtx)})
      RETURNING id, role, content, context, created_at`)[0];
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${msg.topic_id}`;
    const messages = await sql`SELECT id, role, content, context, created_at FROM assistant_messages
      WHERE topic_id = ${msg.topic_id} AND user_id = ${userId} ORDER BY created_at ASC LIMIT 500`;
    res.json({ data: { status, bookings: next.bookings, error, message: resultMsg, messages } });
  }));

  /* ------------------------------------------------------------ 知识库上下文回答 */
  const kbDocOf = async (kbPath) => {
    if (!kbPath) return null;
    const rows = await sql`SELECT id, path, title, category, doc_type, content, note, tags, status
      FROM kb_entries WHERE path = ${kbPath} AND status <> 'deleted' LIMIT 1`;
    return rows[0] || null;
  };

  const kbPlainText = (doc) => {
    if (!doc) return '';
    const raw = String(doc.content || '');
    if (doc.doc_type === 'xlsx' || doc.doc_type === 'pptx') {
      try {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          return arr.map((x) => {
            if (Array.isArray(x.rows)) return `【${x.name || '工作表'}】\n${x.rows.map((r) => r.join(' | ')).join('\n')}`;
            if (Array.isArray(x.lines)) return `【第 ${x.index || ''} 页】\n${x.lines.join('\n')}`;
            return '';
          }).filter(Boolean).join('\n\n');
        }
      } catch {}
    }
    return raw;
  };

  const kbSummary = (doc, limit = 520) => {
    const lines = kbPlainText(doc).split('\n').map((l) => l.trim()).filter(Boolean);
    const picked = lines.slice(0, 10).join('\n');
    return picked.length > limit ? picked.slice(0, limit) + '…' : picked;
  };

  async function buildKbReply(content, context, topic) {
    const contextPath = context && context.path ? String(context.path) : '';
    const legacyPath = topic && topic.kb_path && !String(topic.kb_path).startsWith('__') ? topic.kb_path : '';
    const doc = await kbDocOf(contextPath || legacyPath);
    if (!doc) {
      return '这条「知识库对话」汇总了你在所有知识库文档中的提问。要继续针对具体文档提问，请从知识库文件预览窗进入，我会自动带上当前文档；也可以先告诉我文档名，我帮你定位。';
    }
    const title = doc.title || (topic && topic.kb_title) || '知识库文档';
    const ref = `**引用文件**：《${title}》  \n路径：${doc.path}`;
    if (/删除|删掉|移除|清掉|delete|remove/i.test(content)) {
      return `${ref}\n\n知识库文档的删除仅限超级管理员在文档面板中操作。助理和 Agent 都没有删除权限，也不会执行删除动作。`;
    }
    if (/新建|改名|重命名|移动|归档|上传|rename|move/i.test(content)) {
      return `${ref}\n\n知识库的新建、改名、移动、归档和上传附件仅限超级管理员在文档面板中操作。我可以帮你阅读、总结和定位内容，但不能改动这份文档。`;
    }
    const selection = context && context.selection ? context.selection : null;
    if (selection && selection.type === 'image') {
      return `${ref}\n\n已引用你选中的图片：**${selection.label || '文档图片'}**。\n\n我可以继续帮你解释这张图的结构、提取图中信息，或结合全文说明它在论证中的作用。你想先看哪一部分？`;
    }
    if (selection && selection.type === 'text' && selection.text) {
      const picked = String(selection.text).trim().slice(0, 600);
      return `${ref}\n\n你选中的内容是：\n\n> ${picked.replace(/\n/g, '\n> ')}\n\n结合全文看，这段主要在说明文档中的关键事实或判断。你可以继续问我「这段的依据是什么」「把它改写成结论」或「和文档其他部分是否一致」，我会只围绕这段和当前文档回答。`;
    }
    const plain = kbPlainText(doc);
    if (/总结|概括|讲什么|讲了什么|要点|摘要|主要内容|核心/.test(content)) {
      return `${ref}\n\n我按全文提炼了一版要点：\n\n${kbSummary(doc)}\n\n如果你要更细，我可以继续按「结论 / 数据 / 风险 / 建议」拆开。`;
    }
    if (/数据|指标|多少|财务|对比|表格/.test(content)) {
      const lines = plain.split('\n').map((l) => l.trim()).filter((l) => /\d/.test(l)).slice(0, 12);
      return `${ref}\n\n文档中与数据相关的段落如下：\n\n${lines.length ? lines.join('\n') : '这份文档没有明显的数据行，主要是文字论述。'}`;
    }
    const terms = String(content).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, ' ').split(/\s+/).filter((x) => x.length >= 2).slice(0, 6);
    const lines = plain.split('\n').map((l) => l.trim()).filter(Boolean);
    const hits = terms.length ? lines.filter((l) => terms.some((t) => l.includes(t))).slice(0, 8) : [];
    if (hits.length) {
      return `${ref}\n\n我在当前文档里找到这些相关段落：\n\n${hits.join('\n')}\n\n如果你要我把它们整理成结论或待办，可以直接说。`;
    }
    return `${ref}\n\n当前文档的核心内容：\n\n${kbSummary(doc, 380)}\n\n你的问题「${String(content).slice(0, 80)}」我已经记在这个话题里。你可以继续指定某一页、某一段或某个数据点，我会基于这份文档回答。`;
  }

  /* ------------------------------------------------------------ 邮箱 / 日程内嵌助理 */
  const embedText = (v, max = 4000) => String(v == null ? '' : v).replace(/\u0000/g, '').slice(0, max);
  const embedCtx = (type, raw) => {
    if (!raw || typeof raw !== 'object') return null;
    if (type === 'mail') {
      return {
        kind: 'mail',
        id: embedText(raw.id, 80),
        subject: embedText(raw.subject, 300),
        from_name: embedText(raw.from_name, 120),
        from_addr: embedText(raw.from_addr, 240),
        sent_at: embedText(raw.sent_at, 60),
        snippet: embedText(raw.snippet, 500),
        body: embedText(raw.body, 5000),
        has_attach: Boolean(raw.has_attach),
        labels: Array.isArray(raw.labels) ? raw.labels.slice(0, 12).map((x) => embedText(x, 40)) : [],
      };
    }
    if (type === 'calendar') {
      const list = Array.isArray(raw.events) ? raw.events.slice(0, 80) : [];
      return {
        kind: 'calendar',
        month: embedText(raw.month, 20),
        selected: embedText(raw.selected, 20),
        events: list.map((e) => ({
          title: embedText(e && e.title, 200),
          start_at: embedText(e && e.start_at, 60),
          end_at: embedText(e && e.end_at, 60),
          event_type: embedText(e && e.event_type, 20),
          all_day: Boolean(e && e.all_day),
          location: embedText(e && e.location, 160),
          request_status: embedText(e && e.request_status, 20),
        })),
      };
    }
    if (type === 'attachment') {
      const sel = raw.selection && typeof raw.selection === 'object' ? raw.selection : null;
      return {
        kind: 'attachment',
        session_key: embedText(raw.session_key, 160),
        title: embedText(raw.title || raw.file_name, 240),
        file_name: embedText(raw.file_name || raw.title, 240),
        file_url: embedText(raw.file_url, 1200),
        doc_text: embedText(raw.doc_text, 12000),
        selection: sel ? {
          type: embedText(sel.type, 20),
          label: embedText(sel.label, 300),
          text: embedText(sel.text, 4000),
          page: Number(sel.page) || null,
          screenshot: Boolean(sel.screenshot),
          src: embedText(sel.src, 1200000),
        } : null,
      };
    }
    if (type === 'workspace') {
      const list = Array.isArray(raw.parts) ? raw.parts.slice(0, WORKSPACE_MAX_PARTS) : [];
      const parts = list.map((p) => {
        const kind = String((p && p.kind) || '').trim();
        if (!WORKSPACE_KINDS.has(kind)) return null;
        /* ref 只留浅层标量：{table, id, page, url} 这类指针，杜绝把整行数据夹带进来 */
        const src = p && p.ref && typeof p.ref === 'object' ? p.ref : null;
        const ref = src ? Object.fromEntries(
          Object.entries(src).slice(0, 8)
            .filter(([, v]) => v === null || typeof v !== 'object')
            .map(([k, v]) => [embedText(k, 40), embedText(v, 240)]),
        ) : null;
        /* digest 先序列化再按字符截断，避免超长对象撑爆提示词 */
        let digest = '';
        if (p && p.digest) {
          try {
            digest = JSON.stringify(p.digest);
            if (digest.length > WORKSPACE_DIGEST_MAX) digest = digest.slice(0, WORKSPACE_DIGEST_MAX) + '…（已截断）';
          } catch { digest = ''; }
        }
        return {
          kind,
          label: embedText((p && p.label) || '', 300),
          ref,
          digest,
        };
      }).filter(Boolean);
      if (!parts.length) return null;
      return { kind: 'workspace', parts };
    }
    return null;
  };

  const embedRef = (type, ctx, topic) => {
    if (type === 'mail') {
      const subject = (ctx && ctx.subject) || '（无主题）';
      const from = [ctx && ctx.from_name, ctx && ctx.from_addr ? `<${ctx.from_addr}>` : ''].filter(Boolean).join(' ');
      return `**引用邮件**：《${subject}》  \n发件人：${from || '未知'}${ctx && ctx.sent_at ? ' · ' + new Date(ctx.sent_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : ''}`;
    }
    if (type === 'attachment') {
      const file = (ctx && (ctx.file_name || ctx.title)) || (topic && (topic.kb_title || topic.title)) || '当前附件';
      const page = ctx && ctx.selection && ctx.selection.page ? ` · 第 ${ctx.selection.page} 页` : '';
      return `**引用附件**：《${file}》${page}`;
    }
    const title = (topic && (topic.kb_title || topic.title)) || '当前日程';
    return `**当前日程**：${(ctx && ctx.month) || title}${ctx && ctx.selected ? ' · 选中 ' + ctx.selected : ''}`;
  };

  const mailLines = (ctx) => String((ctx && (ctx.body || ctx.snippet)) || '')
    .split(/\n+/).map((x) => x.trim()).filter(Boolean);

  const buildMailReply = (content, ctx, topic) => {
    const ref = embedRef('mail', ctx, topic);
    const lines = mailLines(ctx);
    const subject = (ctx && ctx.subject) || '这封邮件';
    if (/总结|摘要|要点|讲什么|讲了什么|核心|概括/.test(content)) {
      const picked = lines.slice(0, 12).join('\n');
      return `${ref}\n\n我按邮件正文提炼如下：\n\n${picked || (ctx && ctx.snippet) || '正文为空，只有邮件头信息。'}\n\n如果要更短，我可以继续压成三句话，或按「结论 / 待办 / 风险」拆开。`;
    }
    if (/回复|怎么回|起草|写回信|答复/.test(content)) {
      const ask = lines.find((l) => /请|需|于|截止|确认|回复|提供|提交|安排/.test(l));
      return `${ref}\n\n可以先这样回复：\n\n> 您好，已收到您关于《${subject}》的邮件。${ask ? '关于「' + ask.slice(0, 160) + '」，我们已记录并会尽快处理。' : '相关内容我们已收到，会按约定时间跟进。'}如有补充材料，请直接回复本邮件。\n\n需要的话，我可以再改成更正式、简短或偏商务的版本。`;
    }
    if (/待办|行动|要做|处理|跟进|截止|安排/.test(content)) {
      const todo = lines.filter((l) => /请|需|于|截止|确认|回复|提供|提交|安排|之前|尽快/.test(l)).slice(0, 8);
      return `${ref}\n\n我从邮件里挑出的待办线索：\n\n${todo.length ? todo.map((x, i) => `${i + 1}. ${x}`).join('\n') : '正文里没有明显的动作项，主要是信息同步。'}\n\n你可以让我把这些待办建成任务，或按优先级排序。`;
    }
    if (/附件|发票|报销|票据/.test(content)) {
      return `${ref}\n\n${ctx && ctx.has_attach ? '这封邮件带附件。' : '这封邮件没有检测到附件。'}${ctx && ctx.labels && ctx.labels.length ? `\n邮件标签：${ctx.labels.join('、')}。` : ''}\n\n${/发票|报销/.test(content) ? '如果附件是发票或行程单，可以在「发票中心」核对是否已归集；需要我按报销口径列清单也可以。' : '需要我列附件清单或说明每个附件可能对应什么材料，可以直接说。'}`;
    }
    return `${ref}\n\n这封邮件的关键信息：\n\n${lines.slice(0, 6).join('\n') || (ctx && ctx.snippet) || '正文为空。'}\n\n你可以继续问我「总结要点」「列出待办」「起草回复」或「这封邮件和哪个项目有关」。`;
  };

  const calFmt = (v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  };
  const calDay = (v) => {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
  };
  const buildCalendarReply = (content, ctx, topic) => {
    const ref = embedRef('calendar', ctx, topic);
    const all = (ctx && Array.isArray(ctx.events) ? ctx.events : []).filter((e) => e && e.start_at);
    const now = new Date();
    const dayKey = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
    const today = dayKey(now);
    const tomorrow = dayKey(new Date(now.getTime() + 86400000));
    let list = all;
    let scope = '当前视图';
    if (/今天|今日/.test(content)) { list = all.filter((e) => dayKey(new Date(e.start_at)) === today); scope = '今天'; }
    else if (/明天|明日/.test(content)) { list = all.filter((e) => dayKey(new Date(e.start_at)) === tomorrow); scope = '明天'; }
    else if (/本周|这周/.test(content)) {
      const monday = new Date(now);
      const wd = (monday.getDay() + 6) % 7;
      monday.setDate(monday.getDate() - wd);
      const start = dayKey(monday);
      const end = dayKey(new Date(monday.getTime() + 6 * 86400000));
      list = all.filter((e) => { const k = dayKey(new Date(e.start_at)); return k >= start && k <= end; });
      scope = '本周';
    }
    list = list.slice().sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    if (!list.length) return `${ref}\n\n${scope}没有已加载的日程安排。你可以在左侧日历上点某一天新建日程，或切换月份后再问我。`;
    const rows = list.slice(0, 14).map((e) => {
      const time = e.all_day ? '全天' : calFmt(e.start_at).slice(-5);
      const type = { schedule: '日程', meeting: '会议', leave: '请假', outside: '外出', trip: '出差' }[e.event_type] || '日程';
      return `- **${calDay(e.start_at)} ${time}** · ${e.title || '（无标题）'}（${type}${e.location ? ' · ' + e.location : ''}${e.request_status === 'pending' ? ' · 待审批' : ''}）`;
    }).join('\n');
    return `${ref}\n\n${scope}共 ${list.length} 项：\n\n${rows}\n\n${list.length > 14 ? `还有 ${list.length - 14} 项未展开。` : ''}你可以继续问「明天下午有什么」「哪些还在待审批」或让我把某一天整理成待办。`;
  };

  const buildAttachmentReply = (content, ctx, topic) => {
    const ref = embedRef('attachment', ctx, topic);
    const file = (ctx && (ctx.file_name || ctx.title)) || (topic && (topic.kb_title || topic.title)) || '当前附件';
    const sel = ctx && ctx.selection;
    if (sel && sel.screenshot) {
      return `${ref}\n\n已把你框选的截图加入本次提问的上下文。后续我会围绕《${file}》和这张截图回答。\n\n你可以继续问：\n- 「这张截图里的关键信息是什么」\n- 「结合附件，列出需要复核的点」\n- 「把截图内容整理成审批意见」`;
    }
    if (sel && sel.text) {
      const quote = String(sel.text).replace(/\s+/g, ' ').trim().slice(0, 900);
      return `${ref}\n\n你框选的内容是：\n\n> ${quote}\n\n这段内容会作为本次提问的上下文。你可以继续让我「解释这段条款」「提炼风险点」或「按这段内容起草审批意见」；如果要我结合附件其他部分，再框选一段即可。`;
    }
    if (sel && sel.type === 'image') {
      return `${ref}\n\n已引用附件中的图片。你可以继续问我「这张图里有哪些关键信息」「和审批材料是否一致」或「把图片内容整理成说明」。`;
    }
    const rawDoc = String((ctx && ctx.doc_text) || '');
    const lines = rawDoc.split(/\n+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const docText = lines.join(' ');
    if (/总结|摘要|要点|讲什么|讲了什么|核心|概括/.test(content) && docText) {
      const head = lines.slice(0, 10).map((x, i) => `${i + 1}. ${x.slice(0, 260)}`).join('\n');
      return `${ref}\n\n我从当前附件可读文字中提取到这些内容：\n\n${head}\n\n以上是基于预览文字层的开头摘要。你可以继续指定「签署主体」「保密期限」「违约责任」「争议解决」等关键词，我再定位对应段落。`;
    }
    if (docText) {
      const section = (re, span = 7) => {
        const i = lines.findIndex((line) => re.test(line));
        return i >= 0 ? lines.slice(i, i + span) : [];
      };
      let focused = [];
      if (/保密期限|保密期|期限.*(多久|多长)/.test(content)) focused = section(/^\d+(\.\d+)*\s*保密期限/, 6);
      else if (/违约责任|违约/.test(content)) focused = section(/^\d+(\.\d+)*\s*违约责任/, 6);
      else if (/争议解决|管辖|仲裁|诉讼/.test(content)) focused = section(/^\d+(\.\d+)*\s*(争议解决|适用法律)/, 6);
      else if (/签署主体|甲方|乙方|谁签/.test(content)) focused = lines.filter((line) => /^(甲方|乙方)[：:]/.test(line)).slice(0, 4);
      focused = focused.filter(Boolean);
      if (focused.length) {
        return `${ref}\n\n我在当前附件中定位到这一段：\n\n${focused.map((x) => `> ${x.slice(0, 420)}`).join('\n')}\n\n如需继续核对，可以框选原文或追问具体条款。`;
      }
      const runs = String(content).match(/[\u4e00-\u9fa5]{2,}|[A-Za-z][A-Za-z0-9_-]{1,}/g) || [];
      const terms = [];
      runs.forEach((run) => {
        if (/^[A-Za-z]/.test(run)) {
          if (!/^(the|and|for|with|this|that|what|how|please)$/i.test(run)) terms.push(run);
          return;
        }
        for (let n = 2; n <= Math.min(4, run.length); n += 1) {
          for (let i = 0; i + n <= run.length; i += 1) terms.push(run.slice(i, i + n));
        }
      });
      const useful = [...new Set(terms)]
        .filter((x) => !/这份|附件|什么|哪些|怎么|如何|可以|帮我|一下|主要|内容|问题|多久|多少|是否/.test(x))
        .sort((a, b) => b.length - a.length)
        .slice(0, 24);
      const ranked = lines
        .map((line) => ({ line, score: useful.reduce((sum, term) => sum + (line.includes(term) ? term.length : 0), 0) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      if (ranked.length) {
        return `${ref}\n\n我在当前附件中定位到这些相关段落：\n\n${ranked.map((x) => `> ${x.line.slice(0, 420)}`).join('\n\n')}\n\n如果要更精确，可以继续框选具体段落或补充关键词。`;
      }
      return `${ref}\n\n已引用当前附件（可读文字 ${docText.length} 字）。你可以直接问具体条款、金额、日期或签署主体，我会在附件文字里定位对应段落。`;
    }
    if (/总结|摘要|要点|讲什么|讲了什么|核心|概括/.test(content)) {
      return `${ref}\n\n当前预览提供的是附件原文和版面，我这边还没有拿到可检索的正文。你可以：\n\n1. 在中间预览里框选需要我解读的段落，或点「截图」框选关键区域；\n2. 直接问我「这份附件的签署主体是谁」「有哪些金额或日期」等具体问题；\n3. 我会结合当前附件名称、你框选的内容和截图来回答。`;
    }
    return `${ref}\n\n已记录你对《${file}》的提问。当前已引用附件${sel ? '和选中内容' : ''}，你可以继续追问具体条款、金额、日期或审批风险；也可以先在预览中框选一段文字/截图，我会把它作为上下文。`;
  };

  const buildEmbedReply = async (content, context, topic, userId, user) => {
    const type = topic && topic.source;
    try {
      return await buildAgentReply(content, userId, topic && topic.title, {
        user,
        topicId: topic && topic.id,
        payload: context,
        source: type,
      });
    } catch (error) {
      const notice = `> 模型调用失败：${String(error.message || error).slice(0, 240)}\n\n`;
      if (type === 'mail' && context && context.kind === 'mail') return notice + await buildMailReply(content, context, topic);
      if (type === 'calendar') return notice + await buildCalendarReply(content, context, topic);
      if (type === 'attachment') return notice + await buildAttachmentReply(content, context, topic);
      if (type === 'workspace' && context && context.kind === 'workspace') {
        const parts = Array.isArray(context.parts) ? context.parts : [];
        return notice + `**本次引用 ${parts.length} 项**：\n${parts.map((p, i) => `${i + 1}. ${p.label || p.kind}`).join('\n')}\n\n模型暂时不可用，先把引用对象列出来，恢复后可继续分析。`;
      }
      return notice + await buildReply(content, userId, topic && topic.title);
    }
  };

  /* ---------- 助理里 @系统管理员：直接提单到 sys_issues ----------
     用户不用切到「系统管理员」页面再手填一遍。这里是两条消息接口共用的那一轮：
       1) 原话落 assistant_messages（人类可见，不脱敏，就是他自己写的）
       2) 提单到 sys_issues（context.source = 'assistant'，带上当时所在页面与引用对象）
       3) 管理员当场跑一轮诊断；普通用户只拿回执
       4) Agent 侧消息带 context.kind = 'sysadmin-ticket'，前端据它渲染「查看问题」卡片 */
  const stripMention = stripMentionMark;

  const shortIssue = (id) => String(id || '').replace(/-/g, '').slice(0, 8);

  async function ticketTurn({ sql, topic, user, content, page, refs, saveMessage }) {
    const text = stripMention(content);
    if (!text) throw new Error('要提交给系统管理员的问题内容不能为空');

    /* 引用对象不塞进 detail（detail 是用户原话），单独记在 context 里，
       管理员点开问题时能看到「他当时引用的是哪条数据」。 */
    const context = {
      topicId: topic.id,
      topicTitle: topic.title || '',
      sourcePage: String(page || ''),
      refs: Array.isArray(refs) ? refs.slice(0, 12) : [],
    };

    const { issue, diagnosed, reply } = await submitAssistantTicket({
      sql, user, text, page: String(page || ''), context,
    });

    const head = `已按你的原话提交到系统管理员，问题编号 **#${shortIssue(issue.id)}**`;
    /* 提单成功但诊断失败，不能说成「已诊断」—— 卡片状态要跟内容一致 */
    const okDiag = Boolean(diagnosed && reply && !reply.error);
    let replyText;
    if (diagnosed && reply) {
      const tail = reply.error
        ? '本轮自动诊断没跑通（原因见上）。问题已经记下了，可以在「系统管理员」里点一次重试。'
        : '结论如果值得长期记住，系统管理员会提成记忆候选，采纳后才会进下一轮的规则。';
      replyText = `${head}（状态：${okDiag ? '已诊断' : '待处理'}）。\n\n---\n\n${reply.shown}\n\n---\n\n${tail}`;
    } else {
      replyText = `${head}，状态：待处理。\n\n`
        + `标题是「${stripMention(issue.title)}」，我在描述里附上了你当时所在的页面${context.refs.length ? `和你引用的 ${context.refs.length} 个对象` : ''}。\n\n`
        + '系统自身的问题由系统管理员来判断和修，我不在这里替你猜原因。他去看了会在同一条问题上回复。';
    }

    /* 用户那条消息也带上 kind：刷新后还能显示「提交给 · 系统管理员」这条来源标注 */
    const userMsg = await saveMessage('user', content, { kind: 'sysadmin' });
    const aiMsg = await saveMessage('assistant', replyText, {
      kind: 'sysadmin-ticket',
      issueId: issue.id,
      issueTitle: stripMention(issue.title),
      issueStatus: okDiag ? (reply && reply.status) || 'triaged' : issue.status,
      diagnosed: okDiag,
      page: String(page || ''),
    });
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
    return { messages: [userMsg, aiMsg], topic, ticket: { issueId: issue.id, diagnosed: Boolean(diagnosed) } };
  }

  app.post('/api/assistant/embed/session', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const type = String((req.body || {}).type || '');
    if (!['mail', 'calendar', 'attachment', 'workspace'].includes(type)) return res.status(400).json({ error: '内嵌助理类型无效' });
    const topic = await ensureAssistantSourceTopic(sql, userId, type);
    const messages = await sql`SELECT id, role, content, context, created_at FROM assistant_messages
      WHERE topic_id = ${topic.id} AND user_id = ${userId} ORDER BY created_at ASC LIMIT 500`;
    res.json({ data: { topic, messages } });
  }));

  app.post('/api/assistant/embed/topics/:id/messages', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ error: '消息内容不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    const topic = (await sql`SELECT id, title, source, kb_path, kb_title FROM assistant_topics
      WHERE id = ${req.params.id} AND user_id = ${userId} LIMIT 1`)[0];
    if (!topic || !['mail', 'calendar', 'attachment', 'workspace'].includes(topic.source)) return res.status(404).json({ error: '内嵌助理话题不存在' });
    /* @系统管理员：走提单，不进普通问答分支 */
    if (String((req.body || {}).target || '') === 'sysadmin') {
      const ctx = (req.body || {}).context || {};
      try {
        const out = await ticketTurn({
          sql, topic, user: req.user, content,
          page: (req.body || {}).page,
          refs: Array.isArray(ctx.parts) ? ctx.parts.map((p) => ({ kind: p.kind, label: p.label })) : [],
          saveMessage: async (role, text, extra) => (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
            VALUES (${topic.id}, ${userId}, ${role}, ${text}, ${extra ? sql.json(extra) : null})
            RETURNING id, role, content, context, created_at`)[0],
        });
        return res.status(201).json({ data: out });
      } catch (e) {
        return res.status(400).json({ error: String(e.message || '提交失败') });
      }
    }
    const context = embedCtx(topic.source, (req.body || {}).context);
    const userMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'user', ${content}, ${context ? sql.json(context) : null})
      RETURNING id, role, content, context, created_at`)[0];
    const replyText = await buildEmbedReply(content, context, topic, userId, req.user);
    const aiMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'assistant', ${replyText}, ${context ? sql.json(context) : null})
      RETURNING id, role, content, context, created_at`)[0];
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
    res.status(201).json({ data: { messages: [userMsg, aiMsg], topic } });
  }));

  /* ------------------------------------------------------------ 汇总 */
  app.get('/api/assistant/bootstrap', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const [topics, skills, memory, storage, stats] = await Promise.all([
      topicsOf(userId), ensureSkills(userId), memoryOf(userId), storageOf(userId), statsOf(userId),
    ]);
    const tasks = await sql`SELECT count(*)::int AS n FROM mail_tasks WHERE user_id = ${userId} AND status = 'open'`;
    res.json({ data: { topics, skills, memory, storage, stats, open_tasks: Number(tasks[0] ? tasks[0].n : 0) } });
  }));

  /* ------------------------------------------------------------ 话题 */
  app.get('/api/assistant/topics', auth, wrap(async (req, res) => {
    res.json({ data: await topicsOf(uid(req)) });
  }));

  app.post('/api/assistant/topics', auth, wrap(async (req, res) => {
    const title = String((req.body || {}).title || '新话题').trim().slice(0, 60) || '新话题';
    const row = (await sql`INSERT INTO assistant_topics (user_id, title) VALUES (${uid(req)}, ${title}) RETURNING id, title, created_at, updated_at`)[0];
    res.status(201).json({ data: { ...row, message_count: 0, file_count: 0, last_message_at: null } });
  }));

  app.patch('/api/assistant/topics/:id', auth, wrap(async (req, res) => {
    const title = String((req.body || {}).title || '').trim().slice(0, 60);
    if (!title) return res.status(400).json({ error: '话题名称不能为空' });
    const row = (await sql`UPDATE assistant_topics SET title = ${title}, updated_at = now()
      WHERE id = ${req.params.id} AND user_id = ${uid(req)} RETURNING id, title, updated_at`)[0];
    if (!row) return res.status(404).json({ error: '话题不存在' });
    res.json({ data: row });
  }));

  app.delete('/api/assistant/topics/:id', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const own = await sql`SELECT id FROM assistant_topics WHERE id = ${req.params.id} AND user_id = ${userId}`;
    if (!own.length) return res.status(404).json({ error: '话题不存在' });
    const removed = await sql`DELETE FROM assistant_files
      WHERE user_id = ${userId} AND topic_id = ${req.params.id} RETURNING stored_name`;
    await sql`DELETE FROM assistant_topics WHERE id = ${req.params.id} AND user_id = ${userId}`;
    for (const f of removed) {
      try { fs.unlinkSync(path.join(fileRoot, userId, f.stored_name)); } catch {}
    }
    res.json({ ok: true, storage: await storageOf(userId) });
  }));

  app.delete('/api/assistant/topics/:id/messages', auth, wrap(async (req, res) => {
    const own = await sql`SELECT id FROM assistant_topics WHERE id = ${req.params.id} AND user_id = ${uid(req)}`;
    if (!own.length) return res.status(404).json({ error: '话题不存在' });
    await sql`DELETE FROM assistant_messages WHERE topic_id = ${req.params.id} AND user_id = ${uid(req)}`;
    res.json({ ok: true });
  }));

  app.get('/api/assistant/topics/:id/messages', auth, wrap(async (req, res) => {
    const own = await sql`SELECT id, title FROM assistant_topics WHERE id = ${req.params.id} AND user_id = ${uid(req)}`;
    if (!own.length) return res.status(404).json({ error: '话题不存在' });
    const rows = await sql`SELECT id, role, content, context, created_at FROM assistant_messages
      WHERE topic_id = ${req.params.id} AND user_id = ${uid(req)} ORDER BY created_at ASC LIMIT 500`;
    res.json({ data: { topic: own[0], messages: rows } });
  }));

  app.post('/api/assistant/topics/:id/messages', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ error: '消息内容不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    const topic = (await sql`SELECT id, title, source, kb_path, kb_title FROM assistant_topics WHERE id = ${req.params.id} AND user_id = ${userId}`)[0];
    if (!topic) return res.status(404).json({ error: '话题不存在' });

    /* @系统管理员：提单到 sys_issues，而不是当成普通提问交给基模去猜系统状态 */
    if (String((req.body || {}).target || '') === 'sysadmin') {
      const ctx = (req.body || {}).context || {};
      try {
        const out = await ticketTurn({
          sql, topic, user: req.user, content,
          page: (req.body || {}).page,
          refs: Array.isArray(ctx.parts) ? ctx.parts.map((p) => ({ kind: p.kind, label: p.label })) : [],
          saveMessage: async (role, text, extra) => (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
            VALUES (${topic.id}, ${userId}, ${role}, ${text}, ${extra ? sql.json(extra) : null})
            RETURNING id, role, content, context, created_at`)[0],
        });
        /* 新话题用第一句当标题，和其它消息保持一致 */
        let title = topic.title;
        if (!title || title === '新话题') {
          title = content.replace(/\s+/g, ' ').slice(0, 24);
          await sql`UPDATE assistant_topics SET title = ${title} WHERE id = ${topic.id}`;
        }
        return res.status(201).json({ data: { ...out, topic: { id: topic.id, title } } });
      } catch (e) {
        return res.status(400).json({ error: String(e.message || '提交失败') });
      }
    }

    const rawContext = (req.body || {}).context;
    const context = ['mail', 'calendar'].includes(topic.source) ? embedCtx(topic.source, rawContext) : null;
    const userMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'user', ${content}, ${context ? sql.json(context) : null}) RETURNING id, role, content, context, created_at`)[0];
    let newTitle = topic.title;
    if (!newTitle || newTitle === '新话题') {
      newTitle = content.replace(/\s+/g, ' ').slice(0, 24);
      await sql`UPDATE assistant_topics SET title = ${newTitle} WHERE id = ${topic.id}`;
    }
    let replyText;
    if (topic.source === 'kb') {
      replyText = await buildKbReply(content, null, topic);
    } else if (['mail', 'calendar'].includes(topic.source)) {
      replyText = await buildEmbedReply(content, context, topic, userId, req.user);
    } else {
      const travelReply = await buildTravelReply(content);
      if (travelReply) {
        replyText = travelReply;
      } else {
        const qccReply = await buildQccReply(content);
        if (qccReply) {
          replyText = qccReply;
        } else {
          try {
            replyText = await buildAgentReply(content, userId, newTitle, {
              user: req.user,
              topicId: topic.id,
              payload: context,
              source: topic.source,
            });
          } catch (error) {
            replyText = `> 模型调用失败：${String(error.message || error).slice(0, 400)}\n\n本次没有回退到其他模型或模板回复。请检查 Harness 运行状态或 Agent 配置后重试。`;
          }
        }
      }
    }
    const aiMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content)
      VALUES (${topic.id}, ${userId}, 'assistant', ${replyText}) RETURNING id, role, content, context, created_at`)[0];
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
    res.status(201).json({ data: { messages: [userMsg, aiMsg], topic: { id: topic.id, title: newTitle } } });
  }));

  /* ------------------------------------------------------------ 知识库预览窗对话 */
  app.post('/api/assistant/kb/session', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const kbPath = String((req.body || {}).path || '').trim();
    if (!kbPath) return res.status(400).json({ error: '缺少知识库文档路径' });
    const doc = await kbDocOf(kbPath);
    if (!doc) return res.status(404).json({ error: '知识库文档不存在或已删除' });
    const topic = await ensureAssistantSourceTopic(sql, userId, 'kb');
    const messages = await sql`SELECT id, role, content, context, created_at FROM assistant_messages
      WHERE topic_id = ${topic.id} AND user_id = ${userId} ORDER BY created_at ASC LIMIT 500`;
    res.json({ data: { topic, messages } });
  }));

  app.post('/api/assistant/kb/topics/:id/messages', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ error: '消息内容不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    const topic = (await sql`SELECT id, title, source, kb_path, kb_title FROM assistant_topics
      WHERE id = ${req.params.id} AND user_id = ${userId} AND source = 'kb' LIMIT 1`)[0];
    if (!topic) return res.status(404).json({ error: '知识库话题不存在' });

    const raw = (req.body || {}).context;
    const rawPath = raw && raw.path ? String(raw.path).trim() : '';
    const legacyPath = topic.kb_path && !String(topic.kb_path).startsWith('__') ? topic.kb_path : '';
    const doc = await kbDocOf(rawPath || legacyPath);
    if (!doc) return res.status(400).json({ error: '请先在知识库文档预览窗中打开具体文档，再继续提问' });
    const rawSel = raw && raw.selection && typeof raw.selection === 'object' ? raw.selection : null;
    const selection = rawSel ? {
      type: rawSel.type === 'image' ? 'image' : 'text',
      text: rawSel.text ? String(rawSel.text).slice(0, 2000) : '',
      label: rawSel.label ? String(rawSel.label).slice(0, 80) : '',
      page: rawSel.page != null ? Number(rawSel.page) || null : null,
    } : null;
    const context = { path: doc.path, title: doc.title, doc_type: doc.doc_type, selection };

    const userMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'user', ${content}, ${sql.json(context)})
      RETURNING id, role, content, context, created_at`)[0];
    const replyText = await buildKbReply(content, context, topic);
    const aiMsg = (await sql`INSERT INTO assistant_messages (topic_id, user_id, role, content, context)
      VALUES (${topic.id}, ${userId}, 'assistant', ${replyText}, ${sql.json(context)})
      RETURNING id, role, content, context, created_at`)[0];
    await sql`UPDATE assistant_topics SET updated_at = now() WHERE id = ${topic.id}`;
    res.status(201).json({ data: { messages: [userMsg, aiMsg], topic } });
  }));

  /* ------------------------------------------------------------ 待办统计 */
  app.get('/api/assistant/stats', auth, wrap(async (req, res) => {
    res.json({ data: await statsOf(uid(req)) });
  }));

  app.get('/api/assistant/autotasks', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT id, type, title, detail, status, created_at FROM mail_tasks
      WHERE user_id = ${uid(req)} ORDER BY created_at DESC LIMIT 50`;
    res.json({ data: rows });
  }));

  /* ------------------------------------------------------------ 个性化 / 技能 */
  app.get('/api/assistant/memory', auth, wrap(async (req, res) => {
    res.json({ data: await memoryOf(uid(req)) });
  }));

  app.put('/api/assistant/memory', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const cut = (v) => String(v || '').slice(0, 4000);
    const row = (await sql`INSERT INTO assistant_memory (user_id, persona, rules, memory, updated_at)
      VALUES (${uid(req)}, ${cut(b.persona)}, ${cut(b.rules)}, ${cut(b.memory)}, now())
      ON CONFLICT (user_id) DO UPDATE SET persona = ${cut(b.persona)}, rules = ${cut(b.rules)},
        memory = ${cut(b.memory)}, updated_at = now()
      RETURNING persona, rules, memory, updated_at`)[0];
    res.json({ data: row });
  }));

  /* 话题相关记忆：随话题沉淀铁律 / 必须要求 / 统一口径 */
  registerMemoryRoutes(app, {
    auth,
    wrap,
    sql,
    scope: 'assistant_topic',
    basePath: '/api/assistant/topics/:id/memories',
    resolve: async (req) => {
      const topic = (await sql`SELECT id, user_id FROM assistant_topics WHERE id = ${req.params.id}`)[0];
      if (!topic || topic.user_id !== uid(req)) return null;
      return {
        ownerId: topic.id,
        canView: true,
        canCreate: true,
        canManage: true,
        messages: async () => (await sql`
          SELECT content FROM assistant_messages
          WHERE topic_id = ${topic.id} AND user_id = ${uid(req)} AND role = 'user'
          ORDER BY created_at DESC LIMIT 80`).reverse().map((r) => r.content),
      };
    },
  });

  app.get('/api/assistant/skills', auth, wrap(async (req, res) => {
    res.json({ data: await ensureSkills(uid(req)) });
  }));

  app.patch('/api/assistant/skills/:id', auth, wrap(async (req, res) => {
    const enabled = Boolean((req.body || {}).enabled);
    const row = (await sql`UPDATE assistant_skills SET enabled = ${enabled}
      WHERE id = ${req.params.id} AND user_id = ${uid(req)} RETURNING id, name, enabled`)[0];
    if (!row) return res.status(404).json({ error: '技能不存在' });
    res.json({ data: row });
  }));

  /* ------------------------------------------------------------ 文档夹 */
  app.get('/api/assistant/files', auth, wrap(async (req, res) => {
    const userId = uid(req);
    const topicId = String(req.query.topic_id || '').trim();
    if (!topicId) return res.status(400).json({ error: '请指定对话话题' });
    const own = await sql`SELECT id FROM assistant_topics WHERE id = ${topicId} AND user_id = ${userId}`;
    if (!own.length) return res.status(404).json({ error: '话题不存在' });
    const rows = await sql`SELECT id, topic_id, name, mime, size, created_at FROM assistant_files
      WHERE user_id = ${userId} AND topic_id = ${topicId} ORDER BY created_at DESC LIMIT 200`;
    res.json({ data: { files: rows, storage: await storageOf(userId) } });
  }));

  app.post('/api/assistant/files', auth, asUpload.single('file'), wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: '未收到文件' });
    const userId = uid(req);
    const storage = await storageOf(userId);
    if (storage.used + req.file.size > storage.quota) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(413).json({ error: `超出个人文档夹容量（上限 ${(storage.quota / 1073741824).toFixed(2)} GB，已用 ${(storage.used / 1073741824).toFixed(2)} GB）` });
    }
    const topicId = String((req.body || {}).topic_id || '').trim();
    if (!topicId) {
      try { fs.unlinkSync(req.file.path); } catch {}
      return res.status(400).json({ error: '请先选择或新建一个对话' });
    }
    const own = await sql`SELECT id FROM assistant_topics WHERE id = ${topicId} AND user_id = ${userId}`;
    if (!own.length) { try { fs.unlinkSync(req.file.path); } catch {}; return res.status(404).json({ error: '话题不存在' }); }
    const name = displayName(req.file);
    const row = (await sql`INSERT INTO assistant_files (user_id, topic_id, name, stored_name, mime, size)
      VALUES (${userId}, ${topicId}, ${name}, ${req.file.filename}, ${req.file.mimetype || MIME_FALLBACK}, ${req.file.size})
      RETURNING id, topic_id, name, mime, size, created_at`)[0];
    res.status(201).json({ data: { file: row, storage: await storageOf(userId) } });
  }));

  app.get('/api/assistant/files/:id/download', auth, wrap(async (req, res) => {
    const row = (await sql`SELECT name, stored_name, mime FROM assistant_files
      WHERE id = ${req.params.id} AND user_id = ${uid(req)}`)[0];
    if (!row) return res.status(404).json({ error: '文件不存在' });
    const abs = path.join(fileRoot, uid(req), row.stored_name);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: '文件已丢失' });
    res.download(abs, row.name);
  }));

  app.get('/api/assistant/files/:id/raw', auth, wrap(async (req, res) => {
    const row = (await sql`SELECT name, stored_name, mime FROM assistant_files
      WHERE id = ${req.params.id} AND user_id = ${uid(req)}`)[0];
    if (!row) return res.status(404).json({ error: '文件不存在' });
    const abs = path.join(fileRoot, uid(req), row.stored_name);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: '文件已丢失' });
    res.type(row.mime || MIME_FALLBACK);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.name)}`);
    res.sendFile(abs);
  }));

  app.get('/api/assistant/files/:id/preview', auth, wrap(async (req, res) => {
    const row = (await sql`SELECT name, stored_name, mime FROM assistant_files
      WHERE id = ${req.params.id} AND user_id = ${uid(req)}`)[0];
    if (!row) return res.status(404).json({ error: '文件不存在' });
    const abs = path.join(fileRoot, uid(req), row.stored_name);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: '文件已丢失' });
    const preview = previewFileAt(abs, {
      fileName: row.name,
      url: `/api/assistant/files/${req.params.id}/raw`,
      previewDir: path.join(fileRoot, uid(req), 'preview'),
      pdfPreviewSubdir: 'pdf-preview',
      pdfPublicPath: `/api/assistant/files/${req.params.id}/pages`,
    });
    res.json({ data: { ...preview, title: row.name, resource_id: req.params.id } });
  }));

  // 个人文档的 PDF 页图属于私有资源，单独走鉴权路由，不能落到公共 uploads
  app.get('/api/assistant/files/:id/pages/:name', auth, wrap(async (req, res) => {
    const own = await sql`SELECT id FROM assistant_files WHERE id = ${req.params.id} AND user_id = ${uid(req)}`;
    if (!own.length) return res.status(404).json({ error: '文件不存在' });
    const name = path.basename(String(req.params.name || ''));
    if (!name) return res.status(404).json({ error: '页面不存在' });
    const dir = path.join(fileRoot, uid(req), 'preview', 'pdf-preview');
    const abs = path.resolve(dir, name);
    if (!abs.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(abs)) {
      return res.status(404).json({ error: '页面不存在' });
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(abs);
  }));

  app.delete('/api/assistant/files/:id', auth, wrap(async (req, res) => {
    const row = (await sql`SELECT stored_name FROM assistant_files
      WHERE id = ${req.params.id} AND user_id = ${uid(req)}`)[0];
    if (!row) return res.status(404).json({ error: '文件不存在' });
    await sql`DELETE FROM assistant_files WHERE id = ${req.params.id} AND user_id = ${uid(req)}`;
    try { fs.unlinkSync(path.join(fileRoot, uid(req), row.stored_name)); } catch {}
    res.json({ ok: true, storage: await storageOf(uid(req)) });
  }));

  app.get('/api/assistant/storage', auth, wrap(async (req, res) => {
    res.json({ data: await storageOf(uid(req)) });
  }));
}

export default registerAssistant;
