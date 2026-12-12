/* 「系统管理员」Agent —— P1 记忆型进化闭环。

   设计边界（P1 只有记忆，没有自我改码）：
     1. 问题从人进来（任何登录用户都能提），落 sys_issues；
     2. 由 Harness 真跑 CLI 查系统状态后作答，不用基模编；
     3. 值得长期记住的结论由 Agent 自己吐 `<<MEMORY {...}>>` 结构化块，
        服务端解析成 sys_memory，但状态是 pending —— 必须人点一次「采纳」才进
        下一轮的记忆注入。理由：模型自说自话进规则库，三个月后全是幻觉当事实；
     4. 每一轮的引擎、耗时、错误落 sys_iterations（P1 只记对话轮次，
        P3 夜间发布复用同一张表记构建与回滚）；
     5. 明确禁止改代码 / git / 写业务数据。想改代码请到 P2 的提案机制。

   表全部 CREATE TABLE IF NOT EXISTS 自动建，不需要手工迁移；
   db/migrate_sysadmin.sql 只是给线上留一份可审计的建表脚本。 */

import { loadHarness, DSH_HARNESS_NAME } from './harness.js';
import { runAgentTurn } from './agent-runtime.js';

const AGENT_NAME = '系统管理员';
const ADMIN_ROLES = ['super_admin', 'admin'];
const MEMORY_KINDS = ['rule', 'fact', 'pitfall', 'preference', 'decision'];
const ISSUE_STATUSES = ['open', 'triaged', 'fixed', 'wontfix'];
const REPLY_TIMEOUT_MS = 120000;

let ensured = false;

export async function ensureSysadminTables(sql) {
  if (ensured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS sys_issues (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title text NOT NULL,
      detail text DEFAULT '' NOT NULL,
      page text DEFAULT '' NOT NULL,
      severity text DEFAULT 'normal' NOT NULL,
      status text DEFAULT 'open' NOT NULL,
      reporter_id uuid,
      reporter_name text DEFAULT '' NOT NULL,
      context jsonb DEFAULT '{}'::jsonb NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS sys_issue_messages (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      issue_id uuid NOT NULL REFERENCES sys_issues(id) ON DELETE CASCADE,
      role text NOT NULL,
      content text DEFAULT '' NOT NULL,
      engine text DEFAULT '' NOT NULL,
      runtime_ms integer DEFAULT 0 NOT NULL,
      author_id uuid,
      author_name text DEFAULT '' NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS sys_memory (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      kind text DEFAULT 'fact' NOT NULL,
      scope text DEFAULT 'global' NOT NULL,
      content text NOT NULL,
      evidence_issue uuid,
      evidence_ref text DEFAULT '' NOT NULL,
      confidence integer DEFAULT 60 NOT NULL,
      status text DEFAULT 'pending' NOT NULL,
      created_by text DEFAULT 'agent' NOT NULL,
      approved_by text DEFAULT '' NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    )`;
  await sql`
    CREATE TABLE IF NOT EXISTS sys_iterations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      trigger text DEFAULT 'chat' NOT NULL,
      status text DEFAULT 'ok' NOT NULL,
      summary text DEFAULT '' NOT NULL,
      issue_id uuid,
      engine text DEFAULT '' NOT NULL,
      runtime_ms integer DEFAULT 0 NOT NULL,
      files_changed integer DEFAULT 0 NOT NULL,
      commit_sha text DEFAULT '' NOT NULL,
      test_result jsonb DEFAULT '{}'::jsonb NOT NULL,
      detail text DEFAULT '' NOT NULL,
      started_at timestamp with time zone DEFAULT now() NOT NULL,
      finished_at timestamp with time zone
    )`;
  await sql`CREATE INDEX IF NOT EXISTS sys_issues_created_idx ON sys_issues(created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS sys_issue_messages_issue_idx ON sys_issue_messages(issue_id, created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS sys_memory_status_idx ON sys_memory(status, updated_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS sys_iterations_started_idx ON sys_iterations(started_at DESC)`;
  ensured = true;
}

const clip = (v, n) => {
  const s = String(v == null ? '' : v).replace(/\s+\n/g, '\n').trim();
  return s.length > n ? `${s.slice(0, n)}…` : s;
};

/* 剥掉「@系统管理员」这个提及标记。前端选中候选后会落成一个 chip，
   序列化出来是 `【提交给】系统管理员`；正常情况下前端发送前已经剥过一遍，
   这里再剥一次是因为接口是公开的 —— 别的客户端、脚本、重放都会绕过前端。 */
export const stripMentionMark = (s) => String(s == null ? '' : s)
  .replace(/【提交给】\s*系统管理员/g, '')
  .split('\n').map((line) => line.replace(/[ \t]{2,}/g, ' ').trim()).join('\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

export const isSysadminRole = (user) => Boolean(user && ADMIN_ROLES.includes(String(user.role || '')));

/* ---------------------------------------------------------------- 记忆 */

export async function loadMemoryContext(sql, limit = 24) {
  const rows = await sql`
    SELECT id, kind, content, confidence, status, evidence_issue, created_at
    FROM sys_memory
    WHERE status IN ('active', 'pending')
    ORDER BY (status = 'active') DESC, updated_at DESC
    LIMIT ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    kind: String(r.kind || 'fact'),
    content: String(r.content || ''),
    confidence: Number(r.confidence || 0),
    status: String(r.status || 'pending'),
    evidenceIssue: r.evidence_issue || null,
  }));
}

const KIND_LABEL = { rule: '规则', fact: '事实', pitfall: '踩坑', preference: '偏好', decision: '决策' };

function memoryPromptBlock(memories) {
  const active = memories.filter((m) => m.status === 'active');
  const pending = memories.filter((m) => m.status === 'pending');
  const fmt = (m) => `- [${KIND_LABEL[m.kind] || m.kind}] ${clip(m.content, 220)}（置信 ${m.confidence}）`;
  const lines = [];
  lines.push('【系统已知记忆】以下是人已经确认过的结论，可以直接引用；与当前事实冲突时以实际查证为准。');
  lines.push(active.length ? active.map(fmt).join('\n') : '（还没有已确认的记忆，这是早期阶段）');
  if (pending.length) {
    lines.push('');
    lines.push('【待确认记忆】这是你之前提出、但人还没有采纳的结论。只能当线索，不要当事实引用。');
    lines.push(pending.slice(0, 8).map(fmt).join('\n'));
  }
  return lines.join('\n');
}

/* Agent 在回复末尾用这一行把结论沉淀下来；服务端解析后落 pending，等人点采纳。 */
const MEMORY_RE = /<<\s*MEMORY\s*(\{[\s\S]*?\})\s*>>/gi;

export function extractMemoryBlocks(text) {
  const found = [];
  const src = String(text || '');
  MEMORY_RE.lastIndex = 0;
  let m = MEMORY_RE.exec(src);
  while (m) {
    try {
      const obj = JSON.parse(m[1]);
      const content = clip(obj.content, 400);
      if (content.length >= 6) {
        found.push({
          kind: MEMORY_KINDS.includes(String(obj.kind || '')) ? String(obj.kind) : 'fact',
          content,
          confidence: Math.max(0, Math.min(100, Number(obj.confidence) || 60)),
        });
      }
    } catch { /* 解析不了就丢掉，绝不让坏 JSON 进记忆库 */ }
    m = MEMORY_RE.exec(src);
  }
  MEMORY_RE.lastIndex = 0;
  return found;
}

export function stripMemoryBlocks(text) {
  const src = String(text || '');
  MEMORY_RE.lastIndex = 0;
  const out = src.replace(MEMORY_RE, '').trim();
  MEMORY_RE.lastIndex = 0;
  return out;
}

/* ---------------------------------------------------------------- 提示词 */

function buildSystemPrompt({ issue, memories, user }) {
  const lines = [];
  lines.push(`你是「${AGENT_NAME}」Agent，负责运维这套 AIVestor（对外的名字是「投资智能体平台」）。`);
  lines.push('用户会把使用过程中遇到的问题、报错、说不通的地方、想要的改进直接发给你。你的工作是把问题查清楚、说清楚，让人能自己动手解决，或者明确告诉人「这是缺陷，需要改代码」。');
  lines.push('');
  lines.push('【你能做什么】');
  lines.push('- 可以真跑 CLI 查系统真实状态（只读），命令示例：');
  lines.push('  `node cli/aivestor-cli.js health`（服务与登录状态）、`whoami`、`projects --limit 5`、`companies`、`funds`、`approvals`、`calendar --range today`');
  lines.push('- 可以看到下面注入的系统记忆（历史结论）');
  lines.push('');
  lines.push('【你不能做什么 —— 这是硬约束】');
  lines.push('- 不改代码、不改配置文件、不执行 git 操作。这一阶段你只诊断，不动手。');
  lines.push('- 不写业务数据。用户要你「帮他建个项目 / 改个日程」，告诉他去对应页面操作，或者说明这会走写操作确认流程。');
  lines.push('');
  lines.push('【回答方式】');
  lines.push('1. 先归类：配置问题 / 数据问题 / 代码缺陷 / 用法不清楚。');
  lines.push('2. 能用 CLI 查证的先查再答，不要凭印象描述系统状态。');
  lines.push('3. 给可执行步骤，菜单路径要具体到「系统 → 外观设置」这种粒度，别只说「在设置里改」。');
  lines.push('4. 查不到就直说「我这边查不到」，并说明还需要什么信息（截图、账号、时间点）。');
  lines.push('5. 结论值得长期记住时，在回复最后单独一行输出：');
  lines.push('   `<<MEMORY {"kind":"pitfall","content":"一句话结论","confidence":70}>>`');
  lines.push('   kind 只能是 rule / fact / pitfall / preference / decision；一次最多一条；不确定就别写。');
  lines.push('   这一行不会展示给人看，是给系统沉淀记忆用的，所以内容要写成脱离上下文也能读懂的一句话。');
  lines.push('');
  lines.push(memoryPromptBlock(memories));
  lines.push('');
  lines.push('【当前问题】');
  lines.push(`标题：${clip(issue.title, 160)}`);
  if (issue.detail) lines.push(`描述：${clip(issue.detail, 1200)}`);
  if (issue.page) lines.push(`用户当时在页面：${clip(issue.page, 60)}`);
  if (issue.context && Object.keys(issue.context || {}).length) {
    lines.push(`附带上下文：${clip(JSON.stringify(issue.context), 800)}`);
  }
  if (user && (user.full_name || user.username)) {
    lines.push(`提问人：${clip(user.full_name || user.username, 60)}（角色 ${clip(user.role, 30)}）`);
  }
  return lines.join('\n');
}

/* ---------------------------------------------------------------- Agent 对话 */

async function runSysadminAgent({ sql, user, issue, history }) {
  const startedAt = Date.now();
  let harness = null;
  try { harness = await loadHarness(sql, DSH_HARNESS_NAME); } catch { harness = null; }
  if (!harness || String(harness.status || '') !== 'active') {
    return {
      content: `⚠️ 系统管理员还没接上 Harness（找不到或未启用 ${DSH_HARNESS_NAME}），这一轮没法真查系统状态。\n\n`
        + '请超级管理员到「智能 → Harness」确认连接是启用状态，然后再问一次。',
      engine: 'none',
      runtimeMs: Date.now() - startedAt,
      error: 'harness unavailable',
    };
  }

  const memories = await loadMemoryContext(sql).catch(() => []);
  const system = buildSystemPrompt({ issue, memories, user });
  try {
    const result = await runAgentTurn({
      sql,
      agent: { id: 'sysadmin-agent', name: AGENT_NAME, harness_id: harness.id },
      userId: user.id,
      system,
      history,
      text: history.length ? '请继续处理上面这个问题的追问我。' : '请先给出你的诊断。',
      model: null,
      apiKey: '',
      timeoutMs: REPLY_TIMEOUT_MS,
    });
    return {
      content: String(result.content || '').trim() || '（Harness 返回了空内容）',
      engine: 'harness',
      runtimeMs: Date.now() - startedAt,
      error: '',
    };
  } catch (e) {
    return {
      content: `⚠️ Harness 这一轮没跑起来（${clip(e.message, 120)}）。\n\n`
        + '不是你的问题描述不清楚，是执行器本身失败。可以稍后重试；如果反复失败，把这句话原样发出来，我来查进程和内存。',
      engine: 'harness-error',
      runtimeMs: Date.now() - startedAt,
      error: String(e.message || 'harness error'),
    };
  }
}

/* ---------------------------------------------------------------- 提单 / 诊断（可复用） */

const issueOut = (r) => ({
  id: r.id,
  title: r.title,
  detail: r.detail,
  page: r.page,
  severity: r.severity,
  status: r.status,
  reporterName: r.reporter_name,
  reporterId: r.reporter_id,
  context: r.context || {},
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  messageCount: Number(r.message_count || 0),
});

/* 一条问题落库。页面上的「提交问题」与个人助理里的 `@系统管理员` 共用这一处，
   差别只在 context.source —— 事后翻台账要能看出这条是从哪儿进来的。 */
export async function createIssueRow({ sql, user, title, detail, page, severity, context }) {
  await ensureSysadminTables(sql);
  const t = clip(title, 200);
  if (!t || t.length < 2) throw new Error('请先写一句问题标题');
  let ctx = {};
  if (context && typeof context === 'object') {
    try { ctx = JSON.parse(JSON.stringify(context)); } catch { ctx = {}; }
  }
  const sev = ['low', 'normal', 'high'].includes(String(severity || '')) ? String(severity) : 'normal';
  /* 用 sql.json() 而不是 `${JSON.stringify(ctx)}::jsonb`：
     后者在 postgres.js 下会被再包一层，落进去的是 jsonb_typeof='string'
     （即一个装的像 JSON 的字符串），读出来是字符串而不是对象，等于白存。
     2026-12-12 修：历史数据用 UPDATE ... (context #>> '{}')::jsonb 修过一次。 */
  const rows = await sql`
    INSERT INTO sys_issues (title, detail, page, severity, reporter_id, reporter_name, context)
    VALUES (${t}, ${clip(detail, 4000)}, ${clip(page, 80)}, ${sev},
            ${user.id}, ${clip(user.full_name || user.username, 80)}, ${sql.json(ctx)})
    RETURNING *`;
  return rows[0];
}

/* 跑一轮诊断：落用户追问（可选）→ Harness 真查 → 落 Agent 消息 → 抽记忆 → 推进状态 → 写迭代。
   页面的 POST /issues/:id/reply 与助理提单调用同一个函数，两条入口的诊断行为必须一致，
   否则「助理里问出来的结论」和「页面上问出来的结论」会对不上。 */
export async function replyToIssue({ sql, user, issueRow, text = '' }) {
  await ensureSysadminTables(sql);
  const issue = issueOut(issueRow);
  const body = clip(text, 4000);

  const before = await sql`
    SELECT role, content, created_at FROM sys_issue_messages
    WHERE issue_id = ${issue.id} ORDER BY created_at`;
  const history = before
    .filter((m) => ['user', 'agent'].includes(String(m.role)))
    .map((m) => ({ role: m.role === 'agent' ? 'assistant' : 'user', content: String(m.content || '') }));

  if (body) {
    await sql`
      INSERT INTO sys_issue_messages (issue_id, role, content, author_id, author_name)
      VALUES (${issue.id}, 'user', ${body}, ${user.id}, ${clip(user.full_name || user.username, 80)})`;
  }

  const result = await runSysadminAgent({ sql, user, issue, history });

  const blocks = extractMemoryBlocks(result.content);
  const shown = stripMemoryBlocks(result.content) || result.content;

  const saved = await sql`
    INSERT INTO sys_issue_messages (issue_id, role, content, engine, runtime_ms, author_name)
    VALUES (${issue.id}, 'agent', ${shown}, ${result.engine}, ${Math.round(result.runtimeMs)}, ${AGENT_NAME})
    RETURNING *`;

  for (const b of blocks.slice(0, 2)) {
    await sql`
      INSERT INTO sys_memory (kind, content, confidence, status, created_by, evidence_issue)
      VALUES (${b.kind}, ${b.content}, ${b.confidence}, 'pending', 'agent', ${issue.id})`;
  }

  const nextStatus = issue.status === 'open' ? 'triaged' : issue.status;
  await sql`UPDATE sys_issues SET status = ${nextStatus}, updated_at = now() WHERE id = ${issue.id}`;

  await sql`
    INSERT INTO sys_iterations (trigger, status, summary, issue_id, engine, runtime_ms, detail, finished_at)
    VALUES ('chat', ${result.error ? 'failed' : 'ok'},
            ${clip(`${issue.title} · ${result.engine}`, 200)}, ${issue.id}, ${result.engine},
            ${Math.round(result.runtimeMs)}, ${clip(result.error || '', 800)}, now())`;

  return {
    shown,
    engine: result.engine,
    runtimeMs: Math.round(result.runtimeMs),
    error: result.error || '',
    memoriesAdded: Math.min(blocks.length, 2),
    status: nextStatus,
    message: {
      id: saved[0].id, role: 'agent', content: shown, engine: result.engine,
      runtimeMs: Math.round(result.runtimeMs), author: AGENT_NAME, createdAt: saved[0].created_at,
    },
  };
}

/* 个人助理里的 `@系统管理员`：
     1) 不管提问人是不是管理员，先把问题落到 sys_issues —— 这是「提交到系统管理的问题里」的本义；
     2) 管理员额外直接跑一轮诊断，省掉再去页面点一次；
        普通用户只拿回执，诊断留给管理员（/reply 本身也只允许管理员触发）。 */
export async function submitAssistantTicket({ sql, user, text, page, context }) {
  const raw = stripMentionMark(text);
  if (!raw) throw new Error('问题内容不能为空');
  const firstLine = raw.split('\n').map((s) => s.trim()).find(Boolean) || raw;
  const title = clip(firstLine, 120) || '助理提交的问题';
  const row = await createIssueRow({
    sql, user, title,
    detail: raw,
    page,
    severity: 'normal',
    context: { ...(context && typeof context === 'object' ? context : {}), source: 'assistant' },
  });
  const issue = issueOut(row);
  if (!isSysadminRole(user)) {
    return { issue, diagnosed: false, reply: null };
  }
  const result = await replyToIssue({ sql, user, issueRow: row, text: '' });
  return { issue, diagnosed: true, reply: result };
}

/* ---------------------------------------------------------------- 路由 */

export default function registerSysadmin(app, { sql, auth, wrap }) {
  const ready = wrap(async (req, res, next) => {
    await ensureSysadminTables(sql);
    next();
  });

  /* 概览：列表 + 记忆 + 迭代 + 计数，一个请求画满整页 */
  app.get('/api/sysadmin/overview', auth, ready, wrap(async (req, res) => {
    const admin = isSysadminRole(req.user);
    const issues = admin
      ? await sql`
          SELECT i.*, (SELECT count(*) FROM sys_issue_messages m WHERE m.issue_id = i.id) AS message_count
          FROM sys_issues i ORDER BY i.updated_at DESC LIMIT 60`
      : await sql`
          SELECT i.*, (SELECT count(*) FROM sys_issue_messages m WHERE m.issue_id = i.id) AS message_count
          FROM sys_issues i WHERE i.reporter_id = ${req.user.id} ORDER BY i.updated_at DESC LIMIT 60`;
    const memory = await loadMemoryContext(sql, 60);
    const iterations = await sql`
      SELECT id, trigger, status, summary, issue_id, engine, runtime_ms, commit_sha, started_at, finished_at
      FROM sys_iterations ORDER BY started_at DESC LIMIT 30`;
    res.json({
      data: {
        isAdmin: admin,
        agentReady: admin, /* 非管理员可以提问题、看自己的记录，但点不了「让 Agent 诊断」 */
        issues: issues.map(issueOut),
        memory,
        iterations: iterations.map((r) => ({
          id: r.id, trigger: r.trigger, status: r.status, summary: r.summary,
          issueId: r.issue_id, engine: r.engine, runtimeMs: Number(r.runtime_ms || 0),
          commit: r.commit_sha, startedAt: r.started_at, finishedAt: r.finished_at,
        })),
      },
    });
  }));

  app.post('/api/sysadmin/issues', auth, ready, wrap(async (req, res) => {
    const body = req.body || {};
    const title = clip(body.title, 200);
    if (title.length < 2) return res.status(400).json({ error: '请先写一句问题标题' });
    const row = await createIssueRow({
      sql, user: req.user, title, detail: body.detail, page: body.page,
      severity: body.severity, context: body.context,
    });
    res.json({ data: issueOut(row) });
  }));

  app.get('/api/sysadmin/issues/:id', auth, ready, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM sys_issues WHERE id = ${req.params.id} LIMIT 1`;
    const issue = rows[0];
    if (!issue) return res.status(404).json({ error: '问题不存在或已删除' });
    if (!isSysadminRole(req.user) && String(issue.reporter_id) !== String(req.user.id)) {
      return res.status(403).json({ error: '只能查看自己提的问题' });
    }
    const messages = await sql`
      SELECT id, role, content, engine, runtime_ms, author_name, created_at
      FROM sys_issue_messages WHERE issue_id = ${issue.id} ORDER BY created_at`;
    res.json({
      data: {
        issue: issueOut(issue),
        messages: messages.map((m) => ({
          id: m.id, role: m.role, content: m.content, engine: m.engine,
          runtimeMs: Number(m.runtime_ms || 0), author: m.author_name, createdAt: m.created_at,
        })),
      },
    });
  }));

  /* 追问 / 首次诊断：具体动作在 replyToIssue，助理提单复用同一个函数 */
  app.post('/api/sysadmin/issues/:id/reply', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以触发 Agent 诊断' });
    const text = clip((req.body || {}).text, 4000);
    const rows = await sql`SELECT * FROM sys_issues WHERE id = ${req.params.id} LIMIT 1`;
    const issueRow = rows[0];
    if (!issueRow) return res.status(404).json({ error: '问题不存在或已删除' });
    const result = await replyToIssue({ sql, user: req.user, issueRow, text });
    res.json({
      data: {
        message: result.message,
        memoriesAdded: result.memoriesAdded,
        status: result.status,
      },
    });
  }));

  app.patch('/api/sysadmin/issues/:id', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以改状态' });
    const status = String((req.body || {}).status || '');
    if (!ISSUE_STATUSES.includes(status)) return res.status(400).json({ error: '状态不合法' });
    const rows = await sql`
      UPDATE sys_issues SET status = ${status}, updated_at = now()
      WHERE id = ${req.params.id} RETURNING *`;
    if (!rows.length) return res.status(404).json({ error: '问题不存在或已删除' });
    res.json({ data: issueOut(rows[0]) });
  }));

  /* 删问题：消息跟着级联删（外键 ON DELETE CASCADE），记忆里留的 evidence_issue 变成悬空 id，
     这里顺手清空，避免以后点开记忆找一条不存在的问题。 */
  app.delete('/api/sysadmin/issues/:id', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以删除问题' });
    const rows = await sql`DELETE FROM sys_issues WHERE id = ${req.params.id} RETURNING id`;
    if (!rows.length) return res.status(404).json({ error: '问题不存在或已删除' });
    await sql`UPDATE sys_memory SET evidence_issue = NULL WHERE evidence_issue = ${rows[0].id}`;
    res.json({ data: { id: rows[0].id } });
  }));

  app.get('/api/sysadmin/memory', auth, ready, wrap(async (req, res) => {
    res.json({ data: await loadMemoryContext(sql, 200) });
  }));

  /* 新增记忆：人自己总结的规则，直接 active；Agent 提的是 pending */
  app.post('/api/sysadmin/memory', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以维护记忆' });
    const body = req.body || {};
    const content = clip(body.content, 600);
    if (content.length < 6) return res.status(400).json({ error: '记忆内容太短，写一句能独立读懂的话' });
    const kind = MEMORY_KINDS.includes(String(body.kind || '')) ? String(body.kind) : 'fact';
    const status = body.status === 'pending' ? 'pending' : 'active';
    const rows = await sql`
      INSERT INTO sys_memory (kind, content, confidence, status, created_by, evidence_issue, approved_by)
      VALUES (${kind}, ${content}, ${Math.max(0, Math.min(100, Number(body.confidence) || 80))}, ${status},
              ${clip(req.user.full_name || 'manual', 60)}, ${body.evidence_issue || null},
              ${status === 'active' ? clip(req.user.full_name || '', 60) : ''})
      RETURNING *`;
    res.json({ data: { id: rows[0].id } });
  }));

  /* 采纳 / 归档：这是记忆进规则库的唯一闸门 */
  app.patch('/api/sysadmin/memory/:id', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以维护记忆' });
    const status = String((req.body || {}).status || '');
    if (!['active', 'pending', 'archived'].includes(status)) return res.status(400).json({ error: '状态不合法' });
    const rows = await sql`
      UPDATE sys_memory
      SET status = ${status}, updated_at = now(),
          approved_by = CASE WHEN ${status} = 'active' THEN ${clip(req.user.full_name || '', 60)} ELSE approved_by END
      WHERE id = ${req.params.id} RETURNING id, status`;
    if (!rows.length) return res.status(404).json({ error: '记忆不存在' });
    res.json({ data: { id: rows[0].id, status: rows[0].status } });
  }));

  app.get('/api/sysadmin/iterations', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以查看迭代日志' });
    const rows = await sql`
      SELECT * FROM sys_iterations ORDER BY started_at DESC LIMIT 100`;
    res.json({ data: rows });
  }));

  /* 夜间发布脚本写这里（P3）。两条入口同一个写库函数：
       人在页面上写 → 走登录态 + 超管校验
       本机 cron 脚本写 → 走 AIVESTOR_NIGHTLY_TOKEN 头（脚本没有登录态） */
  const writeIteration = async (req, res) => {
    const body = req.body || {};
    const rows = await sql`
      INSERT INTO sys_iterations (trigger, status, summary, issue_id, engine, runtime_ms, files_changed, commit_sha, test_result, detail, finished_at)
      VALUES (${clip(body.trigger || 'cron', 30)}, ${clip(body.status || 'ok', 30)}, ${clip(body.summary, 400)},
              ${body.issue_id || null}, ${clip(body.engine || '', 30)}, ${Number(body.runtime_ms) || 0},
              ${Number(body.files_changed) || 0}, ${clip(body.commit_sha || '', 60)},
              ${JSON.stringify(body.test_result || {})}::jsonb, ${clip(body.detail, 4000)},
              ${body.finished_at || new Date()})
      RETURNING id`;
    res.json({ data: { id: rows[0].id } });
  };

  app.post('/api/sysadmin/iterations', auth, ready, wrap(async (req, res) => {
    if (!isSysadminRole(req.user)) return res.status(403).json({ error: '只有系统管理员可以写迭代日志' });
    await writeIteration(req, res);
  }));

  app.post('/api/sysadmin/iterations/nightly', ready, wrap(async (req, res) => {
    const token = String(req.headers['x-nightly-token'] || '');
    const expected = String(process.env.AIVESTOR_NIGHTLY_TOKEN || '');
    if (!expected || !token || token !== expected) {
      return res.status(403).json({ error: '夜间任务令牌不正确' });
    }
    await writeIteration(req, res);
  }));
}
