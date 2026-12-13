import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createVoteRecord } from './votes.js';
import { validateFundCommittee } from './committee.js';
import { previewUploadedFile } from './resource-preview.js';
import { archiveResourceToKb } from './kb-archive.js';
import { normalizeConfig } from './permissions.js';
import { runAgentTurn } from './agent-runtime.js';
import { loadHarness } from './harness.js';
import { liveAgentReply, buildCollabSystem, COLLAB_TIMEOUT_MS, degradedNotice } from './collab-agent.js';
import { modelApiKey } from './llm.js';
import { registerMemoryRoutes, memoriesOf } from './related-memories.js';
import { extractFileText } from './file-text.js';
import { QY_AGENTS, QY_AGENT_BY_KEY, publicAgent, defaultAgentKeys, agentCommandsText } from './qy/agents.js';

/* 项目团队协同：项目列表、成员/Agent、多人对话与资源池 */

// 内置 Agent 统一来自乔天 Agent 层定义（lib/qy/agents.js，ADR-23）；投资类 Agent（投研/财务尽调/法务）已退役
const AGENT_CATALOG = QY_AGENTS.map(publicAgent);
const LEGACY_AGENT_KEYS = ['research', 'finance', 'legal'];
const AGENT_BY_KEY = Object.fromEntries(AGENT_CATALOG.map((a) => [a.key, a]));
const MEMBER_ROLES = ['项目负责人', '项目经理', '实施顾问', '合伙人', '投资经理', '风控经理', '运营经理', '分析师'];
// 数据治理项目阶段（v107）：合同前 / 进行中 / 已完成 / 已终结（收款完全自动转已终结）
const PROJECT_TABS = [
  ['pre_contract', '合同前'],
  ['active', '进行中'],
  ['done', '已完成'],
  ['closed', '已终结'],
];
const QY_STAGE_TAB = { 合同前: 'pre_contract', 进行中: 'active', 已完成: 'done', 已终结: 'closed' };
const QY_STAGE_FLOW = { 合同前: '进行中', 进行中: '已完成' };
const TAB_LABELS = Object.fromEntries(PROJECT_TABS);
const AUTO_WEEKLY_META = {
  intake: {
    category: 'pre_invest', suffix: '预沟通',
    last: (p) => `发起「${p.name}」项目，完成预沟通材料与项目组组建`,
    next: () => '预沟通：与创始人确认业务进展、团队与融资计划，判断是否进入立项',
  },
  initiation: {
    category: 'pre_invest', suffix: '立项',
    last: (p) => `完成「${p.name}」立项材料与内部预审`,
    next: () => '立项评审：汇报项目逻辑、关键假设与风险，提交立项投票',
  },
  decision: {
    category: 'pre_invest', suffix: '投决',
    last: (p) => `完成「${p.name}」尽调与投资建议书`,
    next: () => '投决评审：汇报估值、条款与风险，提交投决',
  },
  post: {
    category: 'post_invest', suffix: '投后',
    last: (p) => `完成「${p.name}」协议签署与交割准备`,
    next: () => '投后管理：跟踪经营与资金使用，制定并更新投后计划',
  },
  terminated: {
    category: 'general', suffix: '项目终止',
    last: (p, reason) => `项目终止：${reason || '根据当前判断终止推进'}`,
    next: (p) => `归档「${p.name}」项目材料并更新项目库`,
  },
};
const STAGE_FLOW = {
  '储备': { stage: '尽调', pipeline: 'pre', voteType: '立项投票', autoKind: 'initiation' },
  '尽调': { stage: '协议', pipeline: 'pre', voteType: '投决投票', autoKind: 'decision' },
  '协议': { stage: '投后', pipeline: 'post', autoKind: 'post' },
};
const STAGE_VOTE_TYPES = { 储备: '立项投票', 尽调: '投决投票' };
const STAGE_SUBSTATES = { 储备: '待立项', 尽调: '待投决' };

const voteSubstate = (stage, vote) => {
  if (!STAGE_VOTE_TYPES[stage] || !vote || vote.vote_type !== STAGE_VOTE_TYPES[stage]) return null;
  if (vote.status === 'passed') return null;
  return STAGE_SUBSTATES[stage] || null;
};
const stageDisplay = (stage, vote) => {
  const sub = voteSubstate(stage, vote);
  return sub ? `${stage} · ${sub}` : stage;
};


const projectTab = (row) => {
  if (QY_STAGE_TAB[row.stage]) return QY_STAGE_TAB[row.stage];
  // 投资版遗留阶段兜底
  if (row.pipeline === 'dropped' || row.stage === '放弃') return 'closed';
  if (row.pipeline === 'exited' || row.stage === '已退出' || row.stage === '退出') return 'done';
  if (row.pipeline === 'post' || row.stage === '投后') return 'active';
  return 'pre_contract';
};

export default function registerCollab(app, { sql, auth, wrap, uploadDir, dataDir, extractDocx, extractXlsx, extractPptx, ensureMeeting, activeMeetingWeek, readUserProfiles = () => ({}) }) {
  const uid = (req) => req.user.id;
  const isAdmin = (req) => req.user.role === 'super_admin';
  const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const one = (rows) => (rows && rows[0]) || null;
  const parseJson = (v, fallback) => {
    if (v == null) return fallback;
    if (typeof v === 'object') return v;
    try { return JSON.parse(v); } catch { return fallback; }
  };

  async function permissionMap(req) {
    if (req._collabPermissionMap) return req._collabPermissionMap;
    const rows = await sql`SELECT config FROM permission_settings WHERE id = 1 LIMIT 1`;
    const full = normalizeConfig(rows[0] && rows[0].config);
    req._collabPermissionMap = full[req.user.role] || {};
    return req._collabPermissionMap;
  }

  async function hasPerm(req, key) {
    if (isAdmin(req)) return true;
    const perms = await permissionMap(req);
    return perms[key] === true;
  }

  const projectCreator = (project, req) => Boolean(project && project.entry_by && project.entry_by === uid(req));
  const ownOrOtherKey = (base, own) => `${base}_${own ? 'own' : 'other'}`;

  async function canProjectAction(project, req, base) {
    return hasPerm(req, ownOrOtherKey(base, projectCreator(project, req)));
  }

  async function canAccess(projectId, req) {
    if (!(await hasPerm(req, 'collab_project.view')) && !(await hasPerm(req, 'collab_project.view_unjoined'))) {
      return { ok: false, role: null, member: false };
    }
    const project = one(await sql`SELECT id, entry_by FROM projects WHERE id = ${projectId}`);
    if (!project) return { ok: false, role: null, member: false, missing: true };
    if (isAdmin(req)) return { ok: true, role: '管理员', member: false, project, unjoined: false };
    const role = await memberRoleOf(projectId, uid(req));
    if (role) return { ok: true, role, member: true, project, unjoined: false };
    if (await hasPerm(req, 'collab_project.view_unjoined')) {
      return { ok: true, role: '观察者', member: false, project, unjoined: true };
    }
    return { ok: false, role: null, member: false, project, unjoined: false };
  }

  const projectBase = async (projectId) => one(await sql`
    SELECT p.id, p.company_id, p.name, p.pipeline, p.stage, p.fund_id, p.first_invest_date, p.invested_amount,
      p.avg_cost, p.latest_price, p.moic, p.irr, p.entry_at, p.entry_by, p.dropped_at, p.drop_reason,
      p.exited_at, p.exit_reason, p.round, p.pre_money_valuation, p.financing_amount,
      p.track_l1, p.track_l2, p.track_l3, p.biz_line, p.pm_name, p.region, p.progress, p.planned_start, p.planned_end,
      COALESCE(p.stage_timeline, '{}'::jsonb) AS stage_timeline,
      p.created_at, p.updated_at, COALESCE(p.last_active_at, p.updated_at, p.created_at) AS last_active_at,
      c.full_name AS company_name, c.short_name AS company_short, c.logo_url AS company_logo,
      c.main_business AS company_business, c.founded_at AS company_founded_at,
      c.registered_capital AS company_registered_capital, c.location AS company_location,
      f.name AS fund_name, f.short_name AS fund_short,
      eu.full_name AS entry_by_name,
      t1.name AS track1_name, t2.name AS track2_name, t3.name AS track3_name
    FROM projects p
    JOIN companies c ON c.id = p.company_id
    LEFT JOIN funds f ON f.id = p.fund_id
    LEFT JOIN oa_users eu ON eu.id = p.entry_by
    LEFT JOIN industry_tracks t1 ON t1.id = p.track_l1
    LEFT JOIN industry_tracks t2 ON t2.id = p.track_l2
    LEFT JOIN industry_tracks t3 ON t3.id = p.track_l3
    WHERE p.id = ${projectId}`);

  const membersOf = async (projectId) => {
    const rows = await sql`
      SELECT pm.user_id, pm.role, u.full_name, u.username
      FROM project_members pm JOIN oa_users u ON u.id = pm.user_id
      WHERE pm.project_id = ${projectId}
      ORDER BY CASE pm.role WHEN '项目负责人' THEN 0 WHEN '项目经理' THEN 1 WHEN '合伙人' THEN 2 WHEN '实施顾问' THEN 3 WHEN '投资经理' THEN 4 ELSE 5 END, u.full_name`;
    const profiles = readUserProfiles() || {};
    return rows.map((m) => ({ ...m, avatar: String((profiles[m.user_id] || {}).avatar || '') }));
  };

  const agentsOf = async (projectId) => sql`
    SELECT agent_key, name, role, color, avatar FROM project_agents
    WHERE project_id = ${projectId}
    ORDER BY COALESCE(array_position(${AGENT_CATALOG.map((a) => a.key)}::text[], agent_key), 99), name`;

  const memberRoleOf = async (projectId, userId) => {
    const row = one(await sql`SELECT role FROM project_members WHERE project_id = ${projectId} AND user_id = ${userId}`);
    return row && row.role;
  };

  async function resolveAgent(key) {
    if (AGENT_BY_KEY[key]) return AGENT_BY_KEY[key];
    const customKey = String(key || '');
    if (!customKey.startsWith('ai:')) return null;
    const agentId = customKey.slice(3);
    const row = one(await sql`
      SELECT id, name, role, note, avatar, harness_id, model_id FROM ai_agents
      WHERE id = ${agentId} AND is_system = false AND status = 'active' LIMIT 1`);
    if (!row) return null;
    return {
      key: 'ai:' + row.id,
      name: row.name,
      role: row.role || '自定义智能体',
      color: '#5b7cfa',
      icon: '✦',
      avatar: row.avatar || '',
      desc: row.note || '自定义智能体',
      harness_id: row.harness_id || null,
      model_id: row.model_id || null,
      custom: true,
    };
  }

  async function ensureAgents(projectId, preferredKeys) {
    const existing = await sql`SELECT agent_key, name, role FROM project_agents WHERE project_id = ${projectId}`;
    const legacy = existing.filter((e) => LEGACY_AGENT_KEYS.includes(e.agent_key));
    const stale = existing.filter((e) => AGENT_BY_KEY[e.agent_key] && (AGENT_BY_KEY[e.agent_key].name !== e.name || AGENT_BY_KEY[e.agent_key].role !== e.role));
    for (const e of stale) {
      const a = AGENT_BY_KEY[e.agent_key];
      await sql`UPDATE project_agents SET name = ${a.name}, role = ${a.role}, color = ${a.color} WHERE project_id = ${projectId} AND agent_key = ${e.agent_key}`;
    }
    if (legacy.length) {
      // 老项目群里的投资类 Agent 换成乔天 Agent 层的默认组合
      await sql`DELETE FROM project_agents WHERE project_id = ${projectId} AND agent_key IN ${sql(LEGACY_AGENT_KEYS)}`;
      const [p] = await sql`SELECT stage FROM projects WHERE id = ${projectId}`;
      for (const key of defaultAgentKeys(p?.stage)) {
        const a = AGENT_BY_KEY[key];
        await sql`INSERT INTO project_agents (project_id, agent_key, name, role, color, avatar)
          VALUES (${projectId}, ${a.key}, ${a.name}, ${a.role}, ${a.color}, ${a.avatar || ''}) ON CONFLICT (project_id, agent_key) DO NOTHING`;
      }
      return agentsOf(projectId);
    }
    if (existing.length) return agentsOf(projectId);
    let fallbackKeys = AGENT_CATALOG.map((a) => a.key);
    if (!(preferredKeys && preferredKeys.length)) {
      const [p] = await sql`SELECT stage FROM projects WHERE id = ${projectId}`;
      fallbackKeys = defaultAgentKeys(p?.stage);
    }
    const requested = [...new Set((preferredKeys && preferredKeys.length ? preferredKeys : fallbackKeys))];
    const resolved = (await Promise.all(requested.map(resolveAgent))).filter(Boolean);
    if (!resolved.some((a) => a.key === 'kb')) resolved.unshift(AGENT_BY_KEY.kb);
    for (const a of resolved) {
      await sql`INSERT INTO project_agents (project_id, agent_key, name, role, color, avatar)
        VALUES (${projectId}, ${a.key}, ${a.name}, ${a.role}, ${a.color}, ${a.avatar || ''})
        ON CONFLICT (project_id, agent_key) DO NOTHING`;
    }
    return agentsOf(projectId);
  }

  /* 知识库自动匹配打分。
     旧实现有四个坑，实测都吃过：
       ① 关键词表里有「投资」，而知识库里几乎每篇都是投资类文档 ⇒ 每篇都命中，
          「创业投资引导基金管理办法」「投资建议书标准模板」被顶到第一名；
       ② 关键词靠正则硬编码，三级赛道名（如「大模型训练」）根本没参与匹配，
          正对口的《2026 年大模型推理成本与竞争格局》只靠 tags 得 2 分，排不进前三；
       ③ 没有最低分门槛，slize(0,3) 硬凑三条 ⇒ 20 个项目里有 7 个推荐结果一模一样；
       ④ 会把别的项目的私有文档推给本项目（07/08 类目、tags 含「保密」），属泄密。
     现在：赛道名拆词参与匹配 + 路径参与匹配 + 通用类目降权 + 最低分门槛 + 私有文档硬排除。 */

  /* 06/09 是「通用」类目（政策法规、模板），对任何项目都只是弱相关，降权处理 */
  const KB_GENERIC_CATEGORIES = new Set(['06', '09']);
  /* 07/08 是「项目文档 / 协议」类目，通常是某个项目的私有材料，一律不参与推荐 */
  const KB_PRIVATE_CATEGORIES = new Set(['07', '08']);
  /* 低于这个分数宁可不推荐，也不要拿不相关的文档凑数 */
  const KB_MIN_SCORE = 5;

  const KB_BASE_KEYWORDS = ['行业研究', '产业链', '公司研究', '竞品', '市场规模'];

  const kbTags = (r) => (Array.isArray(r.tags) ? r.tags : parseJson(r.tags, [])).map(String);

  const isPrivateKbDoc = (r) => kbTags(r).includes('保密') || KB_PRIVATE_CATEGORIES.has(String(r.category || ''));

  /* 把「大模型训练」拆成可用于匹配的词：整词 + 2~4 字滑窗。
     滑窗是为了让「大模型训练」能命中标题里的「大模型」，否则整词永远匹配不上。 */
  const trackTerms = (name) => {
    const s = String(name || '').trim();
    if (!s) return [];
    const out = new Set([s]);
    for (let n = 2; n <= 4; n += 1) {
      for (let i = 0; i + n <= s.length; i += 1) out.add(s.slice(i, i + n));
    }
    return [...out];
  };

  const keywordsFor = (project) => {
    const tracks = [project.track1_name, project.track2_name, project.track3_name]
      .filter((x) => x && String(x).length >= 3).map(String);
    const terms = new Set(KB_BASE_KEYWORDS);
    for (const t of tracks) for (const w of trackTerms(t)) terms.add(w);
    return { tracks, terms: [...terms] };
  };

  const scoreKbDoc = (row, kws) => {
    const title = String(row.title || '');
    const pathText = String(row.path || '');
    const body = `${kbTags(row).join(' ')} ${row.note || ''}`;
    let score = 0;
    for (const t of kws.tracks) {
      if (title.includes(t)) score += 6;
      else if (pathText.includes(t)) score += 4;
    }
    for (const term of kws.terms) {
      if (term.length < 2) continue;
      if (title.includes(term)) score += 2;
      else if (pathText.includes(term)) score += 1;
      else if (body.includes(term)) score += 1;
    }
    if (/使用说明/.test(title)) score -= 4;
    if (/模板/.test(title)) score -= 1;
    if (KB_GENERIC_CATEGORIES.has(String(row.category || ''))) score = Math.round(score * 0.4);
    return score;
  };

  async function recommendKbDocs(project, limit = 3) {
    const rows = await sql`SELECT path, title, doc_type, tags, note, category, status
      FROM kb_entries WHERE status = 'active' ORDER BY updated_at DESC`;
    const kws = keywordsFor(project);
    return rows
      .filter((r) => !isPrivateKbDoc(r))
      .map((r) => ({ ...r, score: scoreKbDoc(r, kws) }))
      .filter((r) => r.score >= KB_MIN_SCORE)
      .sort((a, b) => b.score - a.score || String(a.title).localeCompare(String(b.title), 'zh-CN'))
      .slice(0, limit);
  }

  async function ensureKbResources(project) {
    const existing = await sql`SELECT count(*)::int AS n FROM project_resources WHERE project_id = ${project.id} AND layer = 'kb'`;
    if (existing[0].n > 0) return;
    const docs = await recommendKbDocs(project);
    for (const doc of docs) {
      await sql`INSERT INTO project_resources (project_id, layer, title, file_name, kb_path, status, uploaded_by_name, agent_key, note)
        VALUES (${project.id}, 'kb', ${doc.title}, ${path.basename(doc.path)}, ${doc.path}, 'approved',
          ${'知识管家'}, 'kb', ${'根据项目行业、阶段与公司信息自动推荐'})`;
    }
  }

  async function ensureWelcome(project) {
    const count = one(await sql`SELECT count(*)::int AS n FROM project_collab_messages WHERE project_id = ${project.id}`);
    if (count && count.n > 0) return;
    const docs = await sql`SELECT title FROM project_resources WHERE project_id = ${project.id} AND layer = 'kb' ORDER BY created_at LIMIT 3`;
    const names = docs.map((d) => `《${d.title}》`).join('、') || '相关资料';
    const content = `我是本项目的知识管家。已根据「${project.company_name} · ${project.name}」从知识库推荐 ${names}，见右侧资源池。本群还有诊断专家、蓝图架构师、实施顾问、质量稽核、整改督办、经营助理等，按需 @ 对应的 Agent。`;
    await sql`INSERT INTO project_collab_messages (project_id, sender_type, sender_name, sender_role, agent_key, content)
      VALUES (${project.id}, 'agent', ${AGENT_BY_KEY.kb.name}, ${AGENT_BY_KEY.kb.role}, 'kb', ${content})`;
  }

  /* ---------------- 项目文档目录（v112）：默认 13 个一级目录，已有文件按名称归入 ---------------- */
  const DEFAULT_FOLDERS = [
    ['01.需求管理', /需求|调研|访谈|SOW|招标|标书/i],
    ['02.蓝图方案', /蓝图|方案|设计|架构|规划|技术方案|讲标/],
    ['03.开发规范', /规范|标准|命名|编码规则/],
    ['04.工程文件', /工程|代码|脚本|SQL|配置|接口文档|数据字典|ETL/i],
    ['05.测试报告', /测试|UAT|用例/i],
    ['06.培训文档', /培训|手册|操作指南|教程/],
    ['07.上线文档', /上线|部署|切换|割接|发布/],
    ['08.验收文档', /验收|确认单|结项/],
    ['09.项目复盘', /复盘|总结|回顾/],
    ['AA.周报与计划', /周报|月报|计划|排期|里程碑/],
    ['AB.团队管理', /团队|人员|分工|考勤|简历/],
    ['AC.风险问题管理', /风险|问题清单|问题跟踪|整改/],
    ['AD.会议管理', /会议|纪要|启动会|周会/],
  ];
  const foldersOf = async (projectId) => sql`
    SELECT f.id, f.parent_id, f.name, f.sort, f.is_default, f.created_by_name, f.updated_at
    FROM project_folders f WHERE f.project_id = ${projectId} ORDER BY f.sort, f.name`;

  async function ensureFolders(projectId) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM project_folders WHERE project_id = ${projectId}`;
    if (n > 0) return;
    const ids = {};
    for (let i = 0; i < DEFAULT_FOLDERS.length; i += 1) {
      const [name] = DEFAULT_FOLDERS[i];
      const [row] = await sql`INSERT INTO project_folders (project_id, name, sort, is_default)
        VALUES (${projectId}, ${name}, ${i + 1}, true)
        ON CONFLICT DO NOTHING RETURNING id`;
      if (row) ids[name] = row.id;
    }
    // 已有的上传 / 项目文档按文件名归入目录，认不出的留在根目录
    const files = await sql`SELECT id, title, file_name FROM project_resources
      WHERE project_id = ${projectId} AND layer IN ('upload', 'project') AND folder_id IS NULL`;
    for (const f of files) {
      const text = `${f.title || ''} ${f.file_name || ''}`;
      const hit = DEFAULT_FOLDERS.find(([, re]) => re.test(text));
      if (hit && ids[hit[0]]) await sql`UPDATE project_resources SET folder_id = ${ids[hit[0]]} WHERE id = ${f.id}`;
    }
  }

  async function bootstrapProject(project) {
    await ensureFolders(project.id);
    await ensureAgents(project.id);
    await ensureKbResources(project);
    await ensureWelcome(project);
  }

  async function nextWeeklySlot() {
    const ws = await activeMeetingWeek();
    const meeting = await ensureMeeting(ws);
    const row = one(await sql`SELECT week_start::text AS week_start FROM weekly_meetings WHERE id = ${meeting.id}`);
    return {
      week_start: String((row && row.week_start) || meeting.week_start).slice(0, 10),
      meeting_id: meeting.id,
    };
  }

  async function addAutoWeeklyReport(db, project, actorId, kind, slot, reason) {
    if (!slot) return null;
    const existing = await db`SELECT * FROM weekly_reports
      WHERE project_id = ${project.id} AND auto_kind = ${kind} LIMIT 1`;
    if (existing.length) return existing[0];
    const meta = AUTO_WEEKLY_META[kind];
    if (!meta) return null;
    const ownerId = project.entry_by || actorId;
    const last = meta.last(project, reason);
    const next = meta.next(project);
    const content = `${last}\n\n${next}`;
    const title = `${project.name} · ${meta.suffix}`;
    const row = (await db`INSERT INTO weekly_reports
      (user_id, meeting_id, week_start, category, project_id, title, content,
       last_week_work, next_week_plan, auto_kind, mentions)
      VALUES (${ownerId}, ${slot.meeting_id}, ${slot.week_start}, ${meta.category}, ${project.id},
        ${title}, ${content}, ${last}, ${next}, ${kind}, ${db.json([])})
      RETURNING *`)[0];
    return row;
  }

  const messagesOf = async (projectId, after) => {
    if (after) {
      return sql`SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, attachments, created_at
        FROM project_collab_messages WHERE project_id = ${projectId} AND created_at > ${new Date(after)}
        ORDER BY created_at ASC LIMIT 200`;
    }
    return sql`SELECT * FROM (
      SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, attachments, created_at
      FROM project_collab_messages WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 200
    ) t ORDER BY created_at ASC`;
  };

  const resourcesOf = async (projectId) => sql`    SELECT id, project_id, layer, folder_id, title, file_name, file_url, file_size, kb_path, status,
      uploaded_by, uploaded_by_name, approved_by, approved_by_name, agent_key, note, created_at, updated_at
    FROM project_resources WHERE project_id = ${projectId}
    ORDER BY CASE layer WHEN 'kb' THEN 1 WHEN 'project' THEN 2 WHEN 'upload' THEN 3 ELSE 4 END,
      created_at DESC`;

  /* Agent 能「看到」的资料：知识库推荐 + 已核准进「项目文档」的资料。
     此前只取 kb 层，导致项目详情页上传的 BP / 尽调报告（同步到 upload→核准 project 后）
     依然进不了回答依据。上传中(pending)的仍然不进 —— 没核准的东西不该成为回答基础。 */
  const agentVisibleDocs = (resources) => (resources || []).filter((r) =>
    r.layer === 'kb' || (r.layer === 'project' && r.status === 'approved'));

  async function detailOf(projectId, req) {
    const project = await projectBase(projectId);
    if (!project) return null;
    const access = await canAccess(projectId, req);
    if (!access.ok) return null;
    if (!access.unjoined) await bootstrapProject(project);
    const members = await membersOf(projectId);
    const agents = await agentsOf(projectId);
    const messages = await messagesOf(projectId);
    const resources = await resourcesOf(projectId);
    const stageVote = STAGE_VOTE_TYPES[project.stage]
      ? one(await sql`SELECT id, vote_type, status, created_at, closed_at
          FROM project_votes WHERE project_id = ${projectId} AND vote_type = ${STAGE_VOTE_TYPES[project.stage]}
          ORDER BY created_at DESC, id DESC LIMIT 1`)
      : null;
    const own = projectCreator(project, req);
    const canOr = async (...keys) => {
      for (const key of keys) if (await hasPerm(req, key)) return true;
      return false;
    };
    const ownOther = async (base) => hasPerm(req, ownOrOtherKey(base, own));
    const resourcePerms = {
      upload: {
        upload: await hasPerm(req, 'collab_project.res_upload_upload'),
        view: await hasPerm(req, 'collab_project.res_upload_view'),
        download: await hasPerm(req, 'collab_project.res_upload_download'),
        print: await hasPerm(req, 'collab_project.res_upload_print'),
        delete: await ownOther('collab_project.res_upload_delete'),
        archive_project: await ownOther('collab_project.res_upload_archive_project'),
        archive_kb: await ownOther('collab_project.res_upload_archive_kb'),
      },
      artifact: {
        view: await hasPerm(req, 'collab_project.res_artifact_view'),
        download: await hasPerm(req, 'collab_project.res_artifact_download'),
        print: await hasPerm(req, 'collab_project.res_artifact_print'),
        delete: await ownOther('collab_project.res_artifact_delete'),
        archive_project: await ownOther('collab_project.res_artifact_archive_project'),
        archive_kb: await ownOther('collab_project.res_artifact_archive_kb'),
      },
      project: {
        view: await hasPerm(req, 'collab_project.res_project_doc_view'),
        download: await hasPerm(req, 'collab_project.res_project_doc_download'),
        print: await hasPerm(req, 'collab_project.res_project_doc_print'),
        delete: await ownOther('collab_project.res_project_doc_delete'),
      },
      kb: {
        view: await hasPerm(req, 'collab_project.res_kb_doc_view'),
        view_in_kb: await hasPerm(req, 'collab_project.res_kb_doc_view_in_kb'),
        download: await hasPerm(req, 'collab_project.res_kb_doc_download'),
        print: await hasPerm(req, 'collab_project.res_kb_doc_print'),
        unmatch: await hasPerm(req, 'collab_project.res_kb_doc_unmatch'),
        manual_match: await hasPerm(req, 'collab_project.res_kb_doc_manual_match'),
      },
    };
    const visibleResources = resources.filter((r) => resourcePerms[r.layer] && resourcePerms[r.layer].view);
    const tab = projectTab(project);
    const relatedMemories = await memoriesOf(sql, 'project', projectId);
    return {
      ...project,
      stage_substate: voteSubstate(project.stage, stageVote),
      stage_label: stageDisplay(project.stage, stageVote),
      stage_vote: stageVote || null,
      tab,
      tab_label: TAB_LABELS[tab],
      members, agents, messages, resources: visibleResources, folders: access.ok ? await foldersOf(projectId) : [],
      related_memories: relatedMemories,
      memory_viewer: {
        can_create: !access.unjoined || isAdmin(req),
        can_manage: own || isAdmin(req),
      },
      viewer: {
        role: access.role,
        is_admin: isAdmin(req),
        is_member: access.member,
        is_unjoined: Boolean(access.unjoined),
        is_creator: own,
        can_upload: resourcePerms.upload.upload,
        can_approve: resourcePerms.upload.archive_project,
        can_manage_team: await canOr('collab_project.manage_members', 'collab_project.manage_agents'),
        can_manage_members: await hasPerm(req, 'collab_project.manage_members'),
        can_manage_agents: await hasPerm(req, 'collab_project.manage_agents'),
        can_edit_project: await ownOther('collab_project.edit'),
        can_advance: await ownOther('collab_project.advance'),
        can_terminate: await ownOther('collab_project.terminate'),
        can_view_chat: await hasPerm(req, 'collab_project.chat_view'),
        can_send_chat: await hasPerm(req, 'collab_project.chat_send'),
        can_mention_agent: await hasPerm(req, 'collab_project.chat_mention_agent'),
        can_manual_match: resourcePerms.kb.manual_match,
        resources: resourcePerms,
      },
    };
  }

  /* ------------------------------------------------------------ 项目列表 */
  app.get('/api/collab/projects', auth, wrap(async (req, res) => {
    const canViewUnjoined = await hasPerm(req, 'collab_project.view_unjoined');
    const visibility = isAdmin(req) || canViewUnjoined
      ? sql`TRUE`
      : sql`EXISTS (SELECT 1 FROM project_members pmx WHERE pmx.project_id = p.id AND pmx.user_id = ${uid(req)})`;
    const rows = await sql`
      SELECT p.id, p.company_id, p.name, p.pipeline, p.stage, p.fund_id, p.pm_name, p.region, p.biz_line,
        COALESCE(p.last_active_at, p.updated_at, p.created_at) AS last_active_at,
        c.full_name AS company_name, c.short_name AS company_short,
        f.name AS fund_name, f.short_name AS fund_short,
        t1.name AS track1_name, t2.name AS track2_name, t3.name AS track3_name,
        (SELECT count(*)::int FROM project_collab_messages m WHERE m.project_id = p.id) AS message_count,
        (SELECT count(*)::int FROM project_resources r WHERE r.project_id = p.id) AS resource_count,
        (SELECT content FROM project_collab_messages m WHERE m.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_message,
        (SELECT sender_name FROM project_collab_messages m WHERE m.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_sender
      FROM projects p
      JOIN companies c ON c.id = p.company_id
      LEFT JOIN funds f ON f.id = p.fund_id
      LEFT JOIN industry_tracks t1 ON t1.id = p.track_l1
      LEFT JOIN industry_tracks t2 ON t2.id = p.track_l2
      LEFT JOIN industry_tracks t3 ON t3.id = p.track_l3
      WHERE ${visibility}
      ORDER BY last_active_at DESC`;
    const ids = rows.map((r) => r.id);
    const members = ids.length ? await sql`SELECT pm.project_id, pm.user_id, pm.role, u.full_name, u.username
      FROM project_members pm JOIN oa_users u ON u.id = pm.user_id WHERE pm.project_id IN ${sql(ids)}
      ORDER BY CASE pm.role WHEN '项目负责人' THEN 0 WHEN '项目经理' THEN 1 WHEN '合伙人' THEN 2 WHEN '实施顾问' THEN 3 WHEN '投资经理' THEN 4 ELSE 5 END` : [];
    const agents = ids.length ? await sql`SELECT project_id, agent_key, name, color FROM project_agents
      WHERE project_id IN ${sql(ids)} ORDER BY agent_key` : [];
    const stageVotes = ids.length ? await sql`SELECT project_id, vote_type, status, created_at, closed_at
      FROM project_votes WHERE project_id IN ${sql(ids)} ORDER BY created_at DESC, id DESC` : [];
    const profiles = readUserProfiles() || {};
    res.json({
      data: rows.map((r) => {
        const tab = projectTab(r);
        const stageVote = stageVotes.find((v) => v.project_id === r.id
          && v.vote_type === STAGE_VOTE_TYPES[r.stage]) || null;
        return {
          ...r,
          stage_substate: voteSubstate(r.stage, stageVote),
          stage_label: stageDisplay(r.stage, stageVote),
          stage_vote: stageVote,
          tab,
          tab_label: TAB_LABELS[tab],
          members: members.filter((m) => m.project_id === r.id).map((m) => ({
            ...m, avatar: String((profiles[m.user_id] || {}).avatar || ''),
          })),
          agents: agents.filter((a) => a.project_id === r.id),
        };
      }),
      tabs: PROJECT_TABS.map(([key, label]) => ({ key, label })),
      can_create: await hasPerm(req, 'collab_project.create'),
    });
  }));

  app.get('/api/collab/projects/:id', auth, wrap(async (req, res) => {
    const d = await detailOf(req.params.id, req);
    if (!d) return res.status(404).json({ error: '项目不存在，或当前账号未加入该项目' });
    res.json({ data: d });
  }));

  registerMemoryRoutes(app, {
    auth,
    wrap,
    sql,
    scope: 'project',
    basePath: '/api/collab/projects/:id/memories',
    resolve: async (req) => {
      const project = await projectBase(req.params.id);
      if (!project) return null;
      const access = await canAccess(project.id, req);
      if (!access.ok) return null;
      return {
        ownerId: project.id,
        canView: true,
        canCreate: !access.unjoined || isAdmin(req),
        canManage: projectCreator(project, req) || isAdmin(req),
        messages: async () => (await messagesOf(project.id))
          .filter((m) => m.sender_type === 'user')
          .map((m) => m.content),
      };
    },
  });

  app.patch('/api/collab/projects/:id', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '无权修改该项目' });
    if (!(await canProjectAction(project, req, 'collab_project.edit'))) {
      return res.status(403).json({ error: '当前账号无「修改项目信息」权限' });
    }
    const b = req.body || {};
    if (b.name !== undefined && !String(b.name).trim()) return res.status(400).json({ error: '项目名称必填' });
    const fields = ['name', 'round', 'pre_money_valuation', 'financing_amount', 'track_l1', 'track_l2', 'track_l3'];
    const patch = {};
    for (const key of fields) if (b[key] !== undefined) patch[key] = b[key] === '' ? null : b[key];
    if (Object.keys(patch).length) {
      await sql`UPDATE projects SET ${sql(patch)}, updated_at = now(), last_active_at = now() WHERE id = ${project.id}`;
    }
    res.json({ data: await projectBase(project.id) });
  }));

  /* ------------------------------------------------------------ 项目成员与 Agent 管理 */
  app.post('/api/collab/projects/:id/members', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    if (!(await hasPerm(req, 'collab_project.manage_members'))) return res.status(403).json({ error: '当前账号无「配置项目成员组」权限' });
    const b = req.body || {};
    if (!b.user_id) return res.status(400).json({ error: '请选择要添加的成员' });
    const role = MEMBER_ROLES.includes(b.role) ? b.role : '实施顾问';
    const user = one(await sql`SELECT id, full_name FROM oa_users WHERE id = ${b.user_id} AND status = 'active'`);
    if (!user) return res.status(404).json({ error: '成员不存在或已停用' });
    const existing = one(await sql`SELECT user_id FROM project_members WHERE project_id = ${project.id} AND user_id = ${user.id}`);
    if (existing) return res.status(400).json({ error: `${user.full_name} 已在项目组中` });
    await sql`INSERT INTO project_members (project_id, user_id, role)
      VALUES (${project.id}, ${user.id}, ${role}) ON CONFLICT DO NOTHING`;
    await sql`UPDATE projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.json({ data: { members: await membersOf(project.id), agents: await agentsOf(project.id) } });
  }));

  app.delete('/api/collab/projects/:id/members/:userId', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    if (!(await hasPerm(req, 'collab_project.manage_members'))) return res.status(403).json({ error: '当前账号无「配置项目成员组」权限' });
    const count = one(await sql`SELECT count(*)::int AS n FROM project_members WHERE project_id = ${project.id}`);
    if (!count || count.n <= 1) return res.status(400).json({ error: '项目组至少保留一名成员' });
    const member = one(await sql`SELECT pm.user_id, u.full_name FROM project_members pm
      JOIN oa_users u ON u.id = pm.user_id WHERE pm.project_id = ${project.id} AND pm.user_id = ${req.params.userId}`);
    if (!member) return res.status(404).json({ error: '该成员不在项目组中' });
    await sql`DELETE FROM project_members WHERE project_id = ${project.id} AND user_id = ${req.params.userId}`;
    await sql`UPDATE projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.json({ data: { members: await membersOf(project.id), agents: await agentsOf(project.id) } });
  }));

  app.post('/api/collab/projects/:id/agents', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    if (!(await hasPerm(req, 'collab_project.manage_agents'))) return res.status(403).json({ error: '当前账号无「配置项目 Agent」权限' });
    const key = String((req.body || {}).agent_key || '').trim();
    if (!key) return res.status(400).json({ error: '请选择要添加的 Agent' });
    const agent = await resolveAgent(key);
    if (!agent) return res.status(404).json({ error: 'Agent 不存在或已停用' });
    const existing = one(await sql`SELECT agent_key FROM project_agents WHERE project_id = ${project.id} AND agent_key = ${key}`);
    if (existing) return res.status(400).json({ error: `${agent.name} 已在项目中` });
    await sql`INSERT INTO project_agents (project_id, agent_key, name, role, color, avatar)
      VALUES (${project.id}, ${agent.key}, ${agent.name}, ${agent.role}, ${agent.color}, ${agent.avatar || ''})
      ON CONFLICT (project_id, agent_key) DO UPDATE SET
        avatar = CASE WHEN project_agents.avatar IS NULL OR project_agents.avatar = '' THEN EXCLUDED.avatar ELSE project_agents.avatar END`;
    await sql`UPDATE projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.json({ data: { members: await membersOf(project.id), agents: await agentsOf(project.id) } });
  }));

  app.delete('/api/collab/projects/:id/agents/:agentKey', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    if (!(await hasPerm(req, 'collab_project.manage_agents'))) return res.status(403).json({ error: '当前账号无「配置项目 Agent」权限' });
    const count = one(await sql`SELECT count(*)::int AS n FROM project_agents WHERE project_id = ${project.id}`);
    if (!count || count.n <= 1) return res.status(400).json({ error: '项目至少保留一个 Agent' });
    const agent = one(await sql`SELECT agent_key, name FROM project_agents WHERE project_id = ${project.id} AND agent_key = ${req.params.agentKey}`);
    if (!agent) return res.status(404).json({ error: '该 Agent 不在项目中' });
    await sql`DELETE FROM project_agents WHERE project_id = ${project.id} AND agent_key = ${req.params.agentKey}`;
    await sql`UPDATE projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.json({ data: { members: await membersOf(project.id), agents: await agentsOf(project.id) } });
  }));

  /* ------------------------------------------------------------ 新建项目 */
  app.post('/api/collab/projects', auth, wrap(async (req, res) => {
    if (!(await hasPerm(req, 'collab_project.create'))) {
      return res.status(403).json({ error: '当前账号无「新建项目协同」权限' });
    }
    const b = req.body || {};
    if (!b.company_id) return res.status(400).json({ error: '请选择关联公司' });
    if (!String(b.name || '').trim()) return res.status(400).json({ error: '项目名称必填' });
    const company = one(await sql`SELECT * FROM companies WHERE id = ${b.company_id}`);
    if (!company) return res.status(404).json({ error: '客户不存在' });
    if (b.fund_id) {
      const fund = one(await sql`SELECT id, name FROM funds WHERE id = ${b.fund_id} AND status = 'active'`);
      if (!fund) return res.status(404).json({ error: '关联基金不存在或已停用' });
    }
    const pipeline = 'pre';
    const stage = ['合同前', '进行中'].includes(b.stage) ? b.stage : '合同前';
    const project = one(await sql`INSERT INTO projects
      (company_id, name, fund_id, track_l1, track_l2, track_l3, pipeline, stage, first_invest_date, invested_amount,
       avg_cost, latest_price, moic, irr, entry_at, entry_by, last_active_at,
       round, pre_money_valuation, financing_amount, stage_timeline)
      VALUES (${b.company_id}, ${String(b.name).trim()}, ${b.fund_id || null},
        ${b.track_l1 || company.track_l1}, ${b.track_l2 || company.track_l2}, ${b.track_l3 || company.track_l3},
        ${pipeline}, ${stage}, ${b.first_invest_date || null}, ${b.invested_amount || null}, ${b.avg_cost || null},
        ${b.latest_price || null}, ${b.moic || null}, ${b.irr || null},
        ${today()}, ${uid(req)}, now(),
        ${String(b.round || '').trim() || null}, ${b.pre_money_valuation || null}, ${b.financing_amount || null},
        jsonb_build_object(${stage}::text, ${today()}::text))
      RETURNING *`);
    await sql`UPDATE projects SET biz_line = 'dg' WHERE id = ${project.id}`;
    const members = (Array.isArray(b.members) ? b.members : [])
      .filter((m) => m && m.user_id)
      .map((m) => ({ user_id: m.user_id, role: MEMBER_ROLES.includes(m.role) ? m.role : '实施顾问' }));
    const creatorRole = { partner: '合伙人', operation_manager: '运营经理', pm: '项目经理', consultant: '实施顾问' }[req.user.role]
      || (['super_admin', 'management'].includes(req.user.role) ? '项目负责人' : '实施顾问');
    if (!members.some((m) => m.user_id === uid(req))) members.push({ user_id: uid(req), role: creatorRole });
    for (const m of members) {
      await sql`INSERT INTO project_members (project_id, user_id, role)
        VALUES (${project.id}, ${m.user_id}, ${m.role}) ON CONFLICT DO NOTHING`;
    }
    await ensureAgents(project.id, Array.isArray(b.agents) && b.agents.length ? b.agents : defaultAgentKeys(stage));
    const shown = await projectBase(project.id);
    await ensureKbResources(shown);
    await ensureWelcome(shown);
    const weeklySlot = null;
    const weeklyReport = null;
    res.status(201).json({
      data: {
        id: project.id, name: project.name, pipeline, tab: projectTab(project),
        stage: project.stage, weekly_report: weeklyReport,
        weekly_start: weeklySlot ? weeklySlot.week_start : null,
      },
      path: 'collab',
    });
  }));

  /* ------------------------------------------------------------ 推进 / 终止 */
  app.post('/api/collab/projects/:id/advance', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可以推进该项目' });
    if (!(await canProjectAction(project, req, 'collab_project.advance'))) {
      return res.status(403).json({ error: '当前账号无该项目阶段的推进权限' });
    }
    if (QY_STAGE_TAB[project.stage] || project.biz_line === 'dg') {
      const cur = QY_STAGE_TAB[project.stage] ? project.stage : '合同前';
      const next = QY_STAGE_FLOW[cur];
      if (!next) {
        return res.status(400).json({ error: cur === '已终结' ? '项目已终结，不能继续推进' : '项目已完成；收款完全后会自动转为已终结' });
      }
      const updated = one(await sql`UPDATE projects SET stage = ${next},
          progress = CASE WHEN ${next} = '已完成' THEN 100 ELSE progress END,
          actual_end_date = CASE WHEN ${next} = '已完成' THEN COALESCE(actual_end_date, ${today()}::date) ELSE actual_end_date END,
          stage_timeline = COALESCE(stage_timeline, '{}'::jsonb) || jsonb_build_object(${next}::text, ${today()}::text),
          last_active_at = now(), updated_at = now()
        WHERE id = ${project.id} RETURNING *`);
      await sql`SELECT qy_sync_project_stage(${project.id}::uuid)`;
      const fresh = one(await sql`SELECT * FROM projects WHERE id = ${project.id}`) || updated;
      const tab = projectTab(fresh);
      return res.json({ data: { id: fresh.id, name: fresh.name, pipeline: fresh.pipeline, stage: fresh.stage,
        stage_substate: null, stage_label: fresh.stage, stage_vote: null, tab, tab_label: TAB_LABELS[tab],
        vote: null, vote_warning: null, weekly_report: null, weekly_start: null } });
    }
    if (project.pipeline === 'dropped' || project.stage === '放弃') {
      return res.status(400).json({ error: '项目已放弃，不能继续推进' });
    }
    if (project.pipeline === 'post' || project.stage === '投后') {
      return res.status(400).json({ error: '项目已进入投后，无需继续推进' });
    }
    const currentStage = STAGE_FLOW[project.stage] ? project.stage : '储备';
    const flow = STAGE_FLOW[currentStage];
    if (!flow) return res.status(400).json({ error: '当前阶段不支持推进' });
    const weeklySlot = await nextWeeklySlot();

    // 立项 / 投决阶段门禁：先发起投票，投票通过后由投票接口推进阶段。
    if (flow.voteType) {
      if (!project.fund_id) {
        return res.status(400).json({ error: '项目尚未关联基金，请先关联基金并配置投委后再发起投票' });
      }
      let fund;
      try {
        fund = one(await sql`SELECT id, name, committee FROM funds WHERE id = ${project.fund_id} AND status = 'active'`);
      } catch (e) {
        throw e;
      }
      if (!fund) return res.status(400).json({ error: '项目关联的基金不存在或已停用，无法发起投票' });
      try {
        await validateFundCommittee(sql, fund.committee);
      } catch (e) {
        if (e.statusCode) return res.status(e.statusCode).json({ error: `基金「${fund.name}」投委配置不合法：${e.message}` });
        throw e;
      }
      const latest = one(await sql`SELECT id, status, created_at FROM project_votes
        WHERE project_id = ${project.id} AND vote_type = ${flow.voteType}
        ORDER BY created_at DESC, id DESC LIMIT 1`);
      if (latest) {
        if (latest.status === 'pending') return res.status(409).json({ error: `已发起${flow.voteType}，正在等待投委表决，不能重复提交` });
        if (latest.status === 'passed') return res.status(409).json({ error: `${flow.voteType}已通过，不能重复发起` });
        if (latest.status === 'rejected') return res.status(409).json({ error: `上一轮${flow.voteType}未通过，请先关闭该投票后再重新发起` });
      }
    }

    const result = await sql.begin(async (tx) => {
      let updated;
      let vote = null;
      if (flow.voteType) {
        // 阶段保持不变；只创建投票并推送投委。通过后才由投票接口推进。
        updated = project;
        vote = await createVoteRecord(tx, {
          project, fundId: project.fund_id, voteType: flow.voteType,
          title: `${project.name} · ${flow.voteType}`, createdBy: uid(req), createdByName: req.user.full_name,
        });
      } else {
        updated = (await tx`UPDATE projects SET
          pipeline = ${flow.pipeline}, stage = ${flow.stage},
          first_invest_date = COALESCE(first_invest_date, ${today()}),
          entry_at = COALESCE(entry_at, ${today()}),
          stage_timeline = COALESCE(stage_timeline, '{}'::jsonb) || jsonb_build_object('post_at', now()),
          last_active_at = now(), updated_at = now()
          WHERE id = ${project.id} RETURNING *`)[0];
      }
      const weeklyReport = await addAutoWeeklyReport(tx, project, uid(req), flow.autoKind, weeklySlot);
      return { updated, vote, weeklyReport };
    });

    const updated = result.updated;
    const stageVote = result.vote
      ? { id: result.vote.id, vote_type: result.vote.vote_type, status: result.vote.status, created_at: result.vote.created_at }
      : null;
    res.json({
      data: {
        id: updated.id, name: updated.name, pipeline: updated.pipeline, stage: updated.stage,
        stage_substate: voteSubstate(updated.stage, stageVote),
        stage_label: stageDisplay(updated.stage, stageVote),
        stage_vote: stageVote,
        tab: projectTab(updated), tab_label: TAB_LABELS[projectTab(updated)],
        vote: result.vote, vote_warning: null, weekly_report: result.weeklyReport, weekly_start: weeklySlot.week_start,
      },
    });
  }));

  app.post('/api/collab/projects/:id/terminate', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可以终止该项目' });
    if (!(await canProjectAction(project, req, 'collab_project.terminate'))) {
      return res.status(403).json({ error: '当前账号无该项目阶段的终止权限' });
    }
    if (project.stage === '已终结' || project.pipeline === 'dropped' || project.stage === '放弃') {
      return res.status(400).json({ error: '项目已终结' });
    }
    const reason = String((req.body || {}).reason || '').trim().slice(0, 500) || '项目终止';
    if (QY_STAGE_TAB[project.stage] || project.biz_line === 'dg') {
      const updated = one(await sql`UPDATE projects SET stage = '已终结', drop_reason = ${reason},
          dropped_at = COALESCE(dropped_at, ${today()}),
          stage_timeline = (COALESCE(stage_timeline, '{}'::jsonb) - 'auto_closed_from')
            || jsonb_build_object('已终结', ${today()}::text, 'terminated_from', ${project.stage}::text),
          last_active_at = now(), updated_at = now()
        WHERE id = ${project.id} RETURNING *`);
      return res.json({ data: { id: updated.id, name: updated.name, pipeline: updated.pipeline, stage: '已终结',
        tab: 'closed', tab_label: TAB_LABELS.closed, weekly_report: null, weekly_start: null } });
    }
    const weeklySlot = await nextWeeklySlot();

    const result = await sql.begin(async (tx) => {
      const weeklyReport = await addAutoWeeklyReport(tx, project, uid(req), 'terminated', weeklySlot, reason);
      const updated = (await tx`UPDATE projects SET
        pipeline = 'dropped', stage = '放弃', dropped_at = COALESCE(dropped_at, ${today()}),
        drop_reason = ${reason}, last_active_at = now(), updated_at = now()
        WHERE id = ${project.id} RETURNING *`)[0];
      return { updated, weeklyReport };
    });

    res.json({
      data: {
        id: result.updated.id, name: result.updated.name, pipeline: 'dropped', stage: '放弃',
        tab: 'closed', tab_label: TAB_LABELS.closed,
        weekly_report: result.weeklyReport, weekly_start: weeklySlot.week_start,
      },
    });
  }));

  /* ------------------------------------------------------------ 对话 */
  app.get('/api/collab/projects/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可查看该项目的对话' });
    if (!(await hasPerm(req, 'collab_project.chat_view'))) return res.status(403).json({ error: '当前账号无「查看项目对话」权限' });
    const after = req.query.after ? String(req.query.after) : '';
    const messages = await messagesOf(req.params.id, after);
    res.json({ data: messages.map((m) => ({ ...m, mentions: parseJson(m.mentions, []) })) });
  }));

  const mentionNames = (content, members, agents) => {
    const names = [];
    for (const a of agents) if (content.includes('@' + a.name)) names.push({ type: 'agent', id: a.agent_key, name: a.name });
    for (const m of members) if (content.includes('@' + m.full_name)) names.push({ type: 'user', id: m.user_id, name: m.full_name });
    return names;
  };

  /* 内置 Agent（知识库 / 投研 / 财务 / 法务）原先只返回固定话术，答不到点子上。
     现在统一先走 Harness（真实模型 + aivestor-oa 技能查真数据），不可用时才回退固定话术。 */
  const BUILTIN_AGENT_FOCUS = Object.fromEntries(QY_AGENTS.map((a) => [a.key, a.focus]));

  const builtinLiveReply = async ({ agent, project, content, resources, user }) => {
    const focus = BUILTIN_AGENT_FOCUS[agent.agent_key];
    if (!focus) return { content: '', error: '' };

    const recent = await sql`
      SELECT sender_name, sender_type, content FROM project_collab_messages
      WHERE project_id = ${project.id} ORDER BY created_at DESC LIMIT 11`;
    const history = recent.slice(1).reverse().map((m) => ({
      role: m.sender_type === 'user' ? 'user' : 'assistant',
      content: `${m.sender_name}：${String(m.content || '').slice(0, 4000)}`,
    }));
    const kbNames = agentVisibleDocs(resources).slice(0, 6).map((r) => `《${r.title}》`).join('、');
    let relatedRules = [];
    try { relatedRules = (await memoriesOf(sql, 'project', project.id)).slice(0, 20); } catch { relatedRules = []; }
    const money = (v) => (v == null || v === '' ? '—' : `${Number(v).toLocaleString('zh-CN')} 元`);
    const def = QY_AGENT_BY_KEY[agent.agent_key];
    let dg = {};
    try {
      dg = one(await sql`SELECT p.pm_name, p.plan_man_days, p.planned_start, p.planned_end,
          sum(b.amount) AS contract_amount, sum(b.paid) AS paid, sum(b.receivable) AS receivable, sum(b.pending) AS pending
        FROM projects p LEFT JOIN qy_contract_balance b ON b.project_id = p.id
        WHERE p.id = ${project.id} GROUP BY p.id`) || {};
    } catch { dg = {}; }
    const system = buildCollabSystem({
      agentName: agent.name,
      agentRole: agent.role,
      focus,
      scopeLine: `当前项目：${project.name}；客户：${project.company_name || '—'}；阶段：${project.stage || '—'}；负责人：${dg.pm_name || '—'}。`,
      contextLines: [
        `项目台账当前值：合同额 ${money(dg.contract_amount)}；已回款 ${money(dg.paid)}；可回款 ${money(dg.receivable)}；待回款 ${money(dg.pending)}；计划人天 ${dg.plan_man_days ?? '—'}；计划起止 ${dg.planned_start || '—'} ~ ${dg.planned_end || '—'}。`,
        def ? `你的职责：${def.desc}。所属：${def.domain}域 · ${def.stage}。` : '',
        def && agentCommandsText(def) ? `需要真实数据时优先用这些只读命令：${agentCommandsText(def)}。` : '',
        '登记合同、回款、项目变更等写操作不要直接执行，请引导用户到「对话登记」生成确认卡片，由有权限的人确认。',
        `当前提问人：${user && user.full_name ? user.full_name : '当前用户'}（${(user && user.role) || '成员'}）。`,
      ],
      kbNames,
      rules: relatedRules,
    });
    const live = await liveAgentReply({
      sql,
      userId: user && user.id,
      system,
      history,
      text: content,
      timeoutMs: COLLAB_TIMEOUT_MS,
    });
    if (!live.content) {
      /* 原来这里直接把空内容丢掉，前端只能显示「未连上 Harness」，
         真实原因（超时 / 鉴权 / 空响应）谁都看不到——现在打日志并带回调用方 */
      console.warn('[collab] 未取到模型回复', agent.name, '::', String(live.error || '空响应').slice(0, 400));
    }
    /* degraded：Harness 超时后由基模兜底出了内容，要把原因一路带到展示层 */
    return { content: live.content, error: live.error, degraded: live.degraded || '' };
  };

  const agentReply = async ({ agent, project, content, resources, artifact, user }) => {
    if (String(agent.agent_key || '').startsWith('ai:')) {
      const agentId = String(agent.agent_key).slice(3);
      const cfg = one(await sql`SELECT * FROM ai_agents WHERE id = ${agentId} AND status = 'active' LIMIT 1`);
      if (!cfg) return `**${agent.name}** 未配置或已停用，请联系管理员。`;
      let model = null;
      let apiKey = '';
      if (!cfg.harness_id) {
        if (!cfg.model_id) return `**${agent.name}** 未选择基模或 Harness，请联系管理员。`;
        model = one(await sql`SELECT * FROM ai_models WHERE id = ${cfg.model_id} AND status = 'active' LIMIT 1`);
        if (!model) return `**${agent.name}** 绑定的基模不存在或已停用。`;
        apiKey = modelApiKey(model);
        if (!apiKey) return `**${agent.name}** 绑定的基模未配置 API Key。`;
      }
      const recent = await sql`
        SELECT sender_name, sender_type, content FROM project_collab_messages
        WHERE project_id = ${project.id} ORDER BY created_at DESC LIMIT 11`;
      const history = recent.slice(1).reverse().map((m) => ({
        role: m.sender_type === 'user' ? 'user' : 'assistant',
        content: `${m.sender_name}：${String(m.content || '').slice(0, 4000)}`,
      }));
      const kbNames = agentVisibleDocs(resources).slice(0, 5).map((r) => `《${r.title}》`).join('、');
      const relatedRules = (await memoriesOf(sql, 'project', project.id)).slice(0, 20);
      const system = [
        `你是乔天数据治理平台项目协同中的「${agent.name}」，角色：${agent.role || '项目协同智能体'}。`,
        `当前项目：${project.name}；客户：${project.company_name || '—'}；阶段：${project.stage || '—'}。`,
        `当前用户：${user && user.full_name ? user.full_name : '当前用户'}。`,
        kbNames ? `项目知识库参考：${kbNames}。` : '',
        relatedRules.length ? `项目相关记忆（铁律 / 必须要求，回复时必须遵守）：\n${relatedRules.map((r) => `- ${String(r.content || '').slice(0, 300)}`).join('\n')}` : '',
        '请直接回复项目群里的问题；需要查 OA 数据时使用 aivestor-oa 技能。',
        '所有新增、修改、删除、审批等写操作，必须先复述对象、动作和影响，得到明确确认后才能执行。',
      ].filter(Boolean).join('\n');
      try {
        const result = await runAgentTurn({
          sql,
          agent: cfg,
          userId: user && user.id,
          system,
          history,
          text: content,
          model,
          apiKey,
        });
        return result.content;
      } catch (error) {
        return `**${agent.name}** 调用${cfg.harness_id ? ' Harness' : '基模'}失败：${String(error.message || error).slice(0, 300)}`;
      }
    }
    const live = await builtinLiveReply({ agent, project, content, resources, user });
    /* Harness 挂了但基模给出了针对本例的真答案：照发，只在前面明说「这轮没查台账」 */
    if (live && live.content) return (live.degraded ? degradedNotice(live.degraded) : '') + live.content;
    /* 把真实原因（截断）挂在提示后面，用户截图一发就能定位，不用再靠猜 */
    const reason = live && live.error ? `｜原因：${String(live.error).replace(/\s+/g, ' ').slice(0, 140)}` : '';
    const offline = `⚠️ 模型暂时不可用（未连上 Harness${reason}），以下为通用建议：\n\n`;
    const kbNames = agentVisibleDocs(resources).slice(0, 3).map((r) => `《${r.title}》`).join('、');
    const def = QY_AGENT_BY_KEY[agent.agent_key];
    if (def) return offline + (agent.agent_key === 'kb' && kbNames ? `当前知识库推荐：${kbNames}。` : '') + def.offline;
    return offline + '请稍后重试，或换一个 Agent 提问。';
  };

  async function createArtifact(project, agent, content) {
    const recent = await sql`SELECT sender_name, content FROM project_collab_messages
      WHERE project_id = ${project.id} ORDER BY created_at DESC LIMIT 6`;
    fs.mkdirSync(uploadDir, { recursive: true });
    const fname = `collab-artifact-${project.id.slice(0, 8)}-${Date.now()}.md`;
    const fpath = path.join(uploadDir, fname);
    const kb = await sql`SELECT title FROM project_resources WHERE project_id = ${project.id} AND layer = 'kb' ORDER BY created_at LIMIT 3`;
    const lines = [
      `# ${project.name} · ${agent.name.replace(' Agent', '')}简报`,
      '',
      `- 公司：${project.company_name}`,
      `- 阶段：${project.stage || '—'}`,
      `- 生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`,
      `- 生成 Agent：${agent.name}`,
      '',
      '## 一、当前讨论摘要',
      ...(recent.length ? recent.map((m) => `- ${m.sender_name}：${String(m.content).replace(/\s+/g, ' ').slice(0, 120)}`) : ['- 暂无讨论']),
      '',
      '## 二、建议框架',
      '1. 现状诊断：业务域、系统清单、核心数据流与质量问题。',
      '2. 治理蓝图：组织制度、数据标准、主数据与指标模型、平台架构。',
      '3. 实施推进：里程碑、人天消耗、待客户确认事项。',
      '4. 质量与整改：稽核问题、责任人、期限与关闭情况。',
      '',
      '## 三、知识库参考',
      ...(kb.length ? kb.map((d) => `- 《${d.title}》`) : ['- 暂无推荐']),
      '',
      '> 本文件由项目内 Agent 自动生成，仅作为内部讨论底稿。',
    ];
    fs.writeFileSync(fpath, lines.join('\n'), 'utf8');
    const size = fs.statSync(fpath).size;
    const title = `${project.name} · ${agent.name.replace(' Agent', '')}简报`;
    const row = one(await sql`INSERT INTO project_resources
      (project_id, layer, title, file_name, file_url, file_size, status, uploaded_by_name, agent_key, note)
      VALUES (${project.id}, 'artifact', ${title}, ${fname}, ${'/uploads/' + fname}, ${size}, 'approved',
        ${agent.name}, ${agent.agent_key}, ${'由 Agent 根据项目对话与知识库自动生成'})
      RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${project.id}`;
    return row;
  }

  /* ---------------- 聊天附件（v113） ---------------- */
  const cleanAttachments = (raw) => {
    const list = Array.isArray(raw) ? raw : parseJson(raw, []);
    const out = [];
    for (const a of (Array.isArray(list) ? list : []).slice(0, 10)) {
      const url = String(a?.file_url || '').split('?')[0];
      if (!/^\/uploads\/[^/]+$/.test(url)) continue;
      const abs = path.join(uploadDir, path.basename(url));
      if (!fs.existsSync(abs)) continue;
      out.push({ file_name: String(a.file_name || path.basename(url)).slice(0, 200), file_url: url, file_size: Number(a.file_size || fs.statSync(abs).size) || 0 });
    }
    return out;
  };

  // Harness 的提示词走命令行参数（单个参数上限约 128KB），附件正文只放摘录；全文另存一份 .txt 供 Agent 用命令按需读取
  const ATTACH_BUDGET = 12000;
  const sidecarOf = (abs) => path.join(uploadDir, 'chat-text', `${path.basename(abs)}.txt`);
  async function attachmentContext(projectId, current) {
    const recent = await sql`SELECT attachments FROM project_collab_messages
      WHERE project_id = ${projectId} AND jsonb_array_length(attachments) > 0 ORDER BY created_at DESC LIMIT 6`;
    const seen = new Set();
    const files = [];
    for (const a of [...(current || []), ...recent.flatMap((r) => parseJson(r.attachments, []))]) {
      if (!a?.file_url || seen.has(a.file_url)) continue;
      seen.add(a.file_url);
      files.push(a);
      if (files.length >= 4) break;
    }
    if (!files.length) return '';
    const parts = [];
    let left = ATTACH_BUDGET;
    for (const [i, f] of files.entries()) {
      const abs = path.join(uploadDir, path.basename(f.file_url));
      const isNew = i < (current || []).length;
      const r = await extractFileText(abs, f.file_name, { maxChars: 2000000 });
      const head = `【附件${isNew ? '（本条消息）' : '（对话中较早发送）'}：${f.file_name}】`;
      if (!r.ok) { parts.push(`${head}\n（未能提取文字：${r.error}）`); continue; }
      const side = sidecarOf(abs);
      try { fs.mkdirSync(path.dirname(side), { recursive: true }); if (!fs.existsSync(side)) fs.writeFileSync(side, r.text, 'utf8'); } catch { /* 写不了全文副本也不影响摘录 */ }
      const quota = Math.max(1500, Math.floor(left / (files.length - i)));
      const excerpt = r.text.slice(0, quota);
      left -= excerpt.length;
      const more = r.text.length > excerpt.length
        ? `（全文约 ${r.text.length} 字，以下为前 ${excerpt.length} 字；全文文本在 ${side}，需要后面的内容可用命令读取，例如 grep / sed）\n` : '';
      parts.push(`${head}\n${more}${excerpt}`);
    }
    return `以下是用户在对话中上传的附件内容，请基于附件回答，并在引用时注明出自哪个附件、第几页或哪个工作表：\n\n${parts.join('\n\n')}`;
  }

  // 把聊天附件存入项目文档（进“待核准”，可选目录）
  app.post('/api/collab/messages/:id/attachments/save', auth, wrap(async (req, res) => {
    const msg = one(await sql`SELECT * FROM project_collab_messages WHERE id = ${req.params.id}`);
    if (!msg) return res.status(404).json({ error: '消息不存在' });
    const access = await canAccess(msg.project_id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) return res.status(403).json({ error: '仅项目成员可存入项目文档' });
    if (!(await hasPerm(req, 'collab_project.res_upload_upload'))) return res.status(403).json({ error: '当前账号无「上传文档」权限' });
    const att = parseJson(msg.attachments, []).find((a) => a.file_url === req.body?.file_url);
    if (!att) return res.status(400).json({ error: '附件不存在' });
    let folderId = null;
    if (req.body?.folder_id) {
      const f = one(await sql`SELECT id FROM project_folders WHERE id = ${req.body.folder_id} AND project_id = ${msg.project_id}`);
      if (f) folderId = f.id;
    }
    const dup = one(await sql`SELECT id FROM project_resources WHERE project_id = ${msg.project_id} AND file_url = ${att.file_url} AND layer IN ('upload', 'project')`);
    if (dup) return res.status(409).json({ error: '这个附件已经在项目文档里了' });
    const row = one(await sql`INSERT INTO project_resources
      (project_id, layer, folder_id, title, file_name, file_url, file_size, status, uploaded_by, uploaded_by_name, note)
      VALUES (${msg.project_id}, 'upload', ${folderId}, ${att.file_name}, ${att.file_name}, ${att.file_url}, ${att.file_size || 0},
        'pending', ${uid(req)}, ${req.user.full_name}, ${'由聊天附件存入，待项目负责人核准'}) RETURNING *`);
    res.status(201).json({ data: row });
  }));

  app.post('/api/collab/projects/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可在项目内发言' });
    if (!(await hasPerm(req, 'collab_project.chat_send'))) return res.status(403).json({ error: '当前账号无「对话内发言」权限' });
    const attachments = cleanAttachments((req.body || {}).attachments);
    const content = String((req.body || {}).content || '').trim() || (attachments.length ? `发送了 ${attachments.length} 个附件` : '');
    if (!content) return res.status(400).json({ error: '消息不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    const project = await projectBase(req.params.id);
    await bootstrapProject(project);
    const members = await membersOf(req.params.id);
    const agents = await agentsOf(req.params.id);
    const resources = await resourcesOf(req.params.id);

    const inputMentions = parseJson((req.body || {}).mentions, []);
    const valid = [];
    for (const m of Array.isArray(inputMentions) ? inputMentions : []) {
      if (!m || !m.id) continue;
      const human = members.find((x) => x.user_id === m.id);
      const agent = agents.find((x) => x.agent_key === m.id);
      if (human) valid.push({ type: 'user', id: human.user_id, name: human.full_name });
      else if (agent) valid.push({ type: 'agent', id: agent.agent_key, name: agent.name });
    }
    for (const extra of mentionNames(content, members, agents)) {
      if (!valid.some((v) => v.id === extra.id)) valid.push(extra);
    }
    const hasMentionedAgent = valid.some((m) => m.type === 'agent');
    if (hasMentionedAgent && !(await hasPerm(req, 'collab_project.chat_mention_agent'))) {
      return res.status(403).json({ error: '当前账号无「@Agent」权限' });
    }

    const userMessage = one(await sql`INSERT INTO project_collab_messages
      (project_id, sender_type, sender_user_id, sender_name, sender_role, content, mentions, attachments)
      VALUES (${project.id}, 'user', ${uid(req)}, ${req.user.full_name}, ${req.user.role},
        ${content}, ${sql.json(valid)}, ${sql.json(attachments)}) RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${req.params.id}`;

    const mentionedAgents = valid.filter((m) => m.type === 'agent').map((m) => agents.find((a) => a.agent_key === m.id)).filter(Boolean);
    const out = [userMessage];
    let artifact = null;
    if (mentionedAgents.length) {
      const wantsArtifact = /生成|产出|输出|整理成|出一份|简报|报告|纪要/.test(content);
      if (wantsArtifact) artifact = await createArtifact(project, mentionedAgents[0], content);
      // 本条和最近几条消息里的附件：解析文字后随问题一起交给 Agent
      const fileCtx = await attachmentContext(project.id, attachments);
      const askText = fileCtx ? `${content}\n\n${fileCtx}` : content;
      for (const agent of mentionedAgents.slice(0, 2)) {
        const reply = await agentReply({ agent, project, content: askText, resources, artifact, user: req.user });
        out.push(one(await sql`INSERT INTO project_collab_messages
          (project_id, sender_type, sender_name, sender_role, agent_key, content)
          VALUES (${project.id}, 'agent', ${agent.name}, ${agent.role}, ${agent.agent_key}, ${reply}) RETURNING *`));
      }
      await sql`UPDATE projects SET last_active_at = now() WHERE id = ${req.params.id}`;
    }
    res.status(201).json({
      data: {
        messages: out.map((m) => ({ ...m, mentions: parseJson(m.mentions, []) })),
        artifact,
      },
    });
  }));

  /* ------------------------------------------------------------ 资源池 */
  const RESOURCE_LAYER_PREFIX = {
    upload: 'collab_project.res_upload',
    project: 'collab_project.res_project_doc',
    artifact: 'collab_project.res_artifact',
    kb: 'collab_project.res_kb_doc',
  };
  const resourceLayerPerm = async (req, project, layer, action) => {
    const prefix = RESOURCE_LAYER_PREFIX[layer];
    if (!prefix) return false;
    if (['delete', 'archive_project', 'archive_kb'].includes(action)) {
      return hasPerm(req, ownOrOtherKey(`${prefix}_${action}`, projectCreator(project, req)));
    }
    return hasPerm(req, `${prefix}_${action}`);
  };

  const resourcesPayload = async (projectId, req) => {
    const access = await canAccess(projectId, req);
    const project = await projectBase(projectId);
    const rows = access.ok ? await resourcesOf(projectId) : [];
    const can = {};
    for (const layer of ['upload', 'project', 'artifact', 'kb']) {
      can[layer] = {
        view: await resourceLayerPerm(req, project, layer, 'view'),
        download: await resourceLayerPerm(req, project, layer, 'download'),
        print: await resourceLayerPerm(req, project, layer, 'print'),
        delete: await resourceLayerPerm(req, project, layer, 'delete'),
        archive_project: await resourceLayerPerm(req, project, layer, 'archive_project'),
        archive_kb: await resourceLayerPerm(req, project, layer, 'archive_kb'),
        upload: layer === 'upload' ? await hasPerm(req, 'collab_project.res_upload_upload') : false,
        view_in_kb: layer === 'kb' ? await hasPerm(req, 'collab_project.res_kb_doc_view_in_kb') : false,
        unmatch: layer === 'kb' ? await hasPerm(req, 'collab_project.res_kb_doc_unmatch') : false,
        manual_match: layer === 'kb' ? await hasPerm(req, 'collab_project.res_kb_doc_manual_match') : false,
      };
    }
    if (access.ok) await ensureFolders(projectId);
    return {
      data: rows.filter((r) => can[r.layer] && can[r.layer].view),
      folders: access.ok ? await foldersOf(projectId) : [],
      permissions: {
        can_upload: can.upload.upload,
        can_approve: can.upload.archive_project,
        can_manage_members: await hasPerm(req, 'collab_project.manage_members'),
        can_manage_agents: await hasPerm(req, 'collab_project.manage_agents'),
        resources: can,
      },
    };
  };

  app.get('/api/collab/projects/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可查看资源池' });
    res.json(await resourcesPayload(req.params.id, req));
  }));

  app.post('/api/collab/projects/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) return res.status(403).json({ error: '仅项目成员可上传资料' });
    if (!(await hasPerm(req, 'collab_project.res_upload_upload'))) return res.status(403).json({ error: '当前账号无「上传文档」权限' });
    const b = req.body || {};
    if (!b.file_url || !b.file_name) return res.status(400).json({ error: '文件信息不完整' });
    let folderId = null;
    if (b.folder_id) {
      const f = one(await sql`SELECT id FROM project_folders WHERE id = ${b.folder_id} AND project_id = ${req.params.id}`);
      if (!f) return res.status(400).json({ error: '目标文件夹不存在' });
      folderId = f.id;
    }
    const row = one(await sql`INSERT INTO project_resources
      (project_id, layer, folder_id, title, file_name, file_url, file_size, status, uploaded_by, uploaded_by_name, note)
      VALUES (${req.params.id}, 'upload', ${folderId}, ${String(b.title || b.file_name).slice(0, 200)}, ${String(b.file_name)},
        ${String(b.file_url)}, ${Number(b.file_size || 0)}, 'pending', ${uid(req)}, ${req.user.full_name}, ${'成员上传，待项目负责人核准'})
      RETURNING *`);
    if (folderId) await sql`UPDATE project_folders SET updated_at = now() WHERE id = ${folderId}`;
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${req.params.id}`;
    res.status(201).json({ data: row });
  }));

  // ---------------- 项目文档目录
  const folderAccess = async (req, folderId) => {
    const f = one(await sql`SELECT * FROM project_folders WHERE id = ${folderId}`);
    if (!f) return { error: [404, '文件夹不存在'] };
    const access = await canAccess(f.project_id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) return { error: [403, '仅项目成员可管理项目文档'] };
    return { f, access };
  };
  const cleanFolderName = (v) => String(v || '').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 80);

  app.get('/api/collab/projects/:id/folders', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可查看项目文档' });
    await ensureFolders(req.params.id);
    res.json({ data: await foldersOf(req.params.id) });
  }));
  app.post('/api/collab/projects/:id/folders', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) return res.status(403).json({ error: '仅项目成员可新建文件夹' });
    const name = cleanFolderName(req.body?.name);
    if (!name) return res.status(400).json({ error: '请输入文件夹名称' });
    let parentId = req.body?.parent_id || null;
    if (parentId) {
      const p = one(await sql`SELECT id FROM project_folders WHERE id = ${parentId} AND project_id = ${req.params.id}`);
      if (!p) return res.status(400).json({ error: '上级文件夹不存在' });
      parentId = p.id;
    }
    const dup = one(await sql`SELECT id FROM project_folders WHERE project_id = ${req.params.id}
      AND parent_id IS NOT DISTINCT FROM ${parentId} AND name = ${name}`);
    if (dup) return res.status(409).json({ error: '同一目录下已有同名文件夹' });
    const [{ s: sortNo }] = await sql`SELECT COALESCE(max(sort), 0) + 1 AS s FROM project_folders WHERE project_id = ${req.params.id} AND parent_id IS NOT DISTINCT FROM ${parentId}`;
    const row = one(await sql`INSERT INTO project_folders (project_id, parent_id, name, sort, created_by, created_by_name)
      VALUES (${req.params.id}, ${parentId}, ${name}, ${sortNo}, ${uid(req)}, ${req.user.full_name}) RETURNING *`);
    res.status(201).json({ data: row });
  }));
  app.patch('/api/collab/folders/:id', auth, wrap(async (req, res) => {
    const { f, error } = await folderAccess(req, req.params.id);
    if (error) return res.status(error[0]).json({ error: error[1] });
    if (f.is_default) return res.status(400).json({ error: '默认目录不能改名' });
    const name = cleanFolderName(req.body?.name);
    if (!name) return res.status(400).json({ error: '请输入文件夹名称' });
    const dup = one(await sql`SELECT id FROM project_folders WHERE project_id = ${f.project_id}
      AND parent_id IS NOT DISTINCT FROM ${f.parent_id} AND name = ${name} AND id <> ${f.id}`);
    if (dup) return res.status(409).json({ error: '同一目录下已有同名文件夹' });
    res.json({ data: one(await sql`UPDATE project_folders SET name = ${name}, updated_at = now() WHERE id = ${f.id} RETURNING *`) });
  }));
  app.delete('/api/collab/folders/:id', auth, wrap(async (req, res) => {
    const { f, error } = await folderAccess(req, req.params.id);
    if (error) return res.status(error[0]).json({ error: error[1] });
    if (f.is_default) return res.status(400).json({ error: '默认目录不能删除' });
    const [{ n }] = await sql`SELECT (SELECT count(*) FROM project_folders WHERE parent_id = ${f.id})
      + (SELECT count(*) FROM project_resources WHERE folder_id = ${f.id}) AS n`;
    if (Number(n) > 0) return res.status(400).json({ error: '文件夹不是空的，请先移走里面的文件和子文件夹' });
    await sql`DELETE FROM project_folders WHERE id = ${f.id}`;
    res.json({ ok: true });
  }));
  app.patch('/api/collab/resources/:id/folder', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    if (!['upload', 'project'].includes(row.layer)) return res.status(400).json({ error: '只有项目文档可以移动目录' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) return res.status(403).json({ error: '仅项目成员可移动文件' });
    let folderId = req.body?.folder_id || null;
    if (folderId) {
      const f = one(await sql`SELECT id FROM project_folders WHERE id = ${folderId} AND project_id = ${row.project_id}`);
      if (!f) return res.status(400).json({ error: '目标文件夹不存在' });
    }
    res.json({ data: one(await sql`UPDATE project_resources SET folder_id = ${folderId}, updated_at = now() WHERE id = ${row.id} RETURNING *`) });
  }));

  app.get('/api/collab/resources/:id/preview', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可查看资源内容' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'view'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的查看权限' });
    }
    if (row.kb_path && !row.file_url) {
      return res.json({ data: { kind: 'kb', path: row.kb_path, title: row.title } });
    }
    const preview = previewUploadedFile(row.file_url, uploadDir);
    res.json({ data: { ...preview, title: row.title, resource_id: row.id, layer: row.layer } });
  }));

  app.get('/api/collab/projects/:id/kb-docs', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) {
      return res.status(403).json({ error: '仅项目成员可调整知识库匹配' });
    }
    if (!(await hasPerm(req, 'collab_project.res_kb_doc_manual_match'))) {
      return res.status(403).json({ error: '当前账号无「手动匹配」权限' });
    }
    const selected = new Set((await sql`SELECT kb_path FROM project_resources
      WHERE project_id = ${req.params.id} AND layer = 'kb' AND kb_path IS NOT NULL`).map((r) => r.kb_path));
    const rows = await sql`SELECT path, title, category, doc_type, tags, updated_at
      FROM kb_entries WHERE status = 'active' ORDER BY updated_at DESC`;
    res.json({
      data: rows.map((r) => ({
        path: r.path,
        title: r.title,
        category: r.category,
        doc_type: r.doc_type,
        tags: parseJson(r.tags, []),
        updated_at: r.updated_at,
        selected: selected.has(r.path),
      })),
    });
  }));

  app.put('/api/collab/projects/:id/kb-docs', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) {
      return res.status(403).json({ error: '仅项目成员可调整知识库匹配' });
    }
    if (!(await hasPerm(req, 'collab_project.res_kb_doc_manual_match'))) {
      return res.status(403).json({ error: '当前账号无「手动匹配」权限' });
    }
    const rawPaths = Array.isArray((req.body || {}).paths) ? req.body.paths : [];
    const rows = await sql`SELECT path, title, doc_type FROM kb_entries WHERE status = 'active'`;
    const known = new Map(rows.map((r) => [r.path, r]));
    const next = new Set(rawPaths.map((p) => String(p || '')).filter((p) => known.has(p)).slice(0, 500));
    const current = await sql`SELECT id, kb_path FROM project_resources
      WHERE project_id = ${req.params.id} AND layer = 'kb' AND kb_path IS NOT NULL`;
    for (const row of current) {
      if (!next.has(row.kb_path)) {
        await sql`DELETE FROM project_resources WHERE id = ${row.id}`;
      }
    }
    const existing = new Set(current.map((r) => r.kb_path));
    for (const p of next) {
      if (existing.has(p)) continue;
      const doc = known.get(p);
      await sql`INSERT INTO project_resources
        (project_id, layer, title, file_name, kb_path, status, uploaded_by_name, agent_key, note)
        VALUES (${req.params.id}, 'kb', ${doc.title}, ${path.basename(doc.path)}, ${doc.path}, 'approved',
          ${'手动匹配'}, 'kb', ${'由成员手动匹配到项目知识库文档'})`;
    }
    await sql`UPDATE projects SET last_active_at = now(), updated_at = now() WHERE id = ${req.params.id}`;
    res.json({ data: { selected: next.size } });
  }));

  /* 重新匹配知识库：清掉「自动推荐」的行后按当前打分重算一遍。
     手动匹配的行不动 —— 那是人做的判断，不能被机器覆盖。 */
  app.post('/api/collab/projects/:id/kb-docs/rematch', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || (!access.member && !isAdmin(req))) {
      return res.status(403).json({ error: '仅项目成员可重新匹配知识库' });
    }
    if (!(await hasPerm(req, 'collab_project.res_kb_doc_manual_match'))) {
      return res.status(403).json({ error: '当前账号无「手动匹配」权限' });
    }
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '项目不存在' });
    const removed = await sql`DELETE FROM project_resources
      WHERE project_id = ${req.params.id} AND layer = 'kb'
        AND coalesce(note, '') LIKE '%自动推荐%'
      RETURNING id`;
    const kept = one(await sql`SELECT count(*)::int AS n FROM project_resources
      WHERE project_id = ${req.params.id} AND layer = 'kb'`);
    const docs = await recommendKbDocs(project);
    const existing = new Set((await sql`SELECT kb_path FROM project_resources
      WHERE project_id = ${req.params.id} AND layer = 'kb' AND kb_path IS NOT NULL`).map((r) => r.kb_path));
    let added = 0;
    for (const doc of docs) {
      if (existing.has(doc.path)) continue;
      await sql`INSERT INTO project_resources
        (project_id, layer, title, file_name, kb_path, status, uploaded_by_name, agent_key, note)
        VALUES (${req.params.id}, 'kb', ${doc.title}, ${path.basename(doc.path)}, ${doc.path}, 'approved',
          ${'知识管家'}, 'kb', ${'根据项目行业、阶段与公司信息自动推荐'})`;
      added += 1;
    }
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${req.params.id}`;
    res.json({ data: {
      removed: removed.length,
      added,
      manual_kept: kept ? kept.n : 0,
      docs: docs.map((d) => ({ title: d.title, path: d.path, score: d.score })),
    } });
  }));

  app.post('/api/collab/resources/:id/approve', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '无权核准该资源' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'archive_project'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的核准权限' });
    }
    if (row.status === 'approved' && row.layer === 'project') return res.status(400).json({ error: '该文件已核准' });
    const updated = one(await sql`UPDATE project_resources
      SET layer = 'project', status = 'approved', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name},
        updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${row.project_id}`;
    res.json({ data: updated });
  }));

  app.post('/api/collab/resources/:id/reject', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '无权驳回该资源' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'archive_project'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的驳回权限' });
    }
    const updated = one(await sql`UPDATE project_resources
      SET status = 'rejected', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${row.project_id}`;
    res.json({ data: updated });
  }));

  app.get('/api/collab/resources/:id/download', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可下载资源' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'download'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的下载权限' });
    }
    if (row.file_url) {
      const filePath = path.join(uploadDir, path.basename(row.file_url));
      if (fs.existsSync(filePath)) return res.download(filePath, row.file_name || path.basename(filePath));
    }
    if (row.kb_path) {
      const entry = one(await sql`SELECT * FROM kb_entries WHERE path = ${row.kb_path} LIMIT 1`);
      const attachment = entry ? one(await sql`SELECT * FROM kb_entry_files WHERE entry_id = ${entry.id} ORDER BY created_at LIMIT 1`) : null;
      if (attachment && fs.existsSync(attachment.storage_path)) return res.download(attachment.storage_path, attachment.name);
      if (entry) {
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent((entry.title || '文档') + '.md')}`);
        res.type('text/markdown; charset=utf-8');
        return res.send(entry.content || '');
      }
    }
    res.status(404).json({ error: '原文件不存在，无法下载' });
  }));

  app.delete('/api/collab/resources/:id', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可管理资源' });
    if (row.layer === 'kb') {
      if (!(await hasPerm(req, 'collab_project.res_kb_doc_unmatch'))) {
        return res.status(403).json({ error: '当前账号无「解除匹配」权限' });
      }
    } else if (!(await resourceLayerPerm(req, access.project, row.layer, 'delete'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的删除权限' });
    }
    await sql`DELETE FROM project_resources WHERE id = ${row.id}`;
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${row.project_id}`;
    res.json({ ok: true, unlinked: row.layer === 'kb' });
  }));

  app.post('/api/collab/resources/:id/archive-project', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可归档资料' });
    if (!['upload', 'artifact'].includes(row.layer)) return res.status(400).json({ error: '该文件已经在项目文档中' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'archive_project'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的归档项目文档权限' });
    }
    const updated = one(await sql`UPDATE project_resources
      SET layer = 'project', status = 'approved', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name},
        note = ${'由资源池归档到项目文档'}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${row.project_id}`;
    res.json({ data: updated });
  }));

  app.post('/api/collab/resources/:id/archive-kb', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM project_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅项目成员可归档资料' });
    if (!(await resourceLayerPerm(req, access.project, row.layer, 'archive_kb'))) {
      return res.status(403).json({ error: '当前账号无该资料分类的归档知识库权限' });
    }
    const archived = await archiveResourceToKb({
      sql, uploadDir, dataDir, resource: row, extractDocx, extractXlsx, extractPptx,
      note: '由项目资源池归档到知识库',
    });
    const updated = one(await sql`UPDATE project_resources
      SET layer = 'kb', status = 'approved', kb_path = ${archived.path}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE projects SET last_active_at = now() WHERE id = ${row.project_id}`;
    res.json({ data: updated, kb_path: archived.path });
  }));

  app.get('/api/collab/agents', auth, wrap(async (req, res) => {
    const custom = await sql`
      SELECT id, name, role, note, avatar FROM ai_agents
      WHERE is_system = false AND status = 'active'
      ORDER BY created_at`;
    const available = [
      ...AGENT_CATALOG,
      ...custom.map((a) => ({
        key: 'ai:' + a.id,
        name: a.name,
        role: a.role || '自定义智能体',
        color: '#5b7cfa',
        icon: '✦',
        avatar: a.avatar || '',
        desc: a.note || '自定义智能体，可加入项目协同',
        custom: true,
      })),
    ];
    res.json({ data: available });
  }));

  app.locals.collabAutoWeekly = { nextWeeklySlot, addAutoWeeklyReport };
}
