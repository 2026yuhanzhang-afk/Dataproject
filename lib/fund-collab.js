import fs from 'node:fs';
import path from 'node:path';
import { previewUploadedFile } from './resource-preview.js';
import { archiveResourceToKb } from './kb-archive.js';
import { normalizeConfig } from './permissions.js';
import { registerMemoryRoutes, memoriesOf } from './related-memories.js';
import { computeFundMetrics } from './fund-metrics.js';
import { liveAgentReply, buildCollabSystem, COLLAB_TIMEOUT_MS, degradedNotice } from './collab-agent.js';

/* 基金协同：基金列表、成员/Agent、多人对话与同构资源池 */

const AGENT_CATALOG = [
  { key: 'kb', name: '知识库管理 Agent', role: '文档检索与归档', color: '#2f7cf6', icon: '◈', avatar: '/uploads/avatars/agent-kb.jpg', desc: '从公共知识库推荐资料，整理引用与归档建议' },
  { key: 'research', name: '投研分析 Agent', role: '行业与公司研究', color: '#7c5cff', icon: '✦', avatar: '/uploads/avatars/agent-research.jpg', desc: '提炼基金投向、项目组合与退出路径' },
  { key: 'finance', name: '财务尽调 Agent', role: '财务与模型分析', color: '#16a085', icon: '▤', avatar: '/uploads/avatars/agent-finance.jpg', desc: '核对 DPI、TVPI、IRR 与分配测算' },
  { key: 'legal', name: '法务合规 Agent', role: '协议与合规', color: '#e08c2b', icon: '§', avatar: '/uploads/avatars/agent-legal.jpg', desc: '提示 LPA、侧 letter 与合规材料清单' },
];
const AGENT_BY_KEY = Object.fromEntries(AGENT_CATALOG.map((a) => [a.key, a]));
const LEADER_ROLES = ['合伙人', '投资经理'];
const VIEW_ROLES = ['合伙人', '投资经理', '风控经理', '运营经理'];
const FUND_TABS = [
  ['prep', '筹备期'],
  ['raising', '募集期'],
  ['invest', '投资期'],
  ['exit', '退出期'],
  ['liquidated', '已清算'],
];
const TAB_LABELS = Object.fromEntries(FUND_TABS);

const fundTab = (stage) => ({
  筹备期: 'prep',
  募集期: 'raising',
  投资期: 'invest',
  退出期: 'exit',
  已清算: 'liquidated',
}[stage] || 'prep');

export default function registerFundCollab(app, { sql, auth, wrap, uploadDir, dataDir, extractDocx, extractXlsx, extractPptx, readUserProfiles = () => ({}) }) {
  const uid = (req) => req.user.id;
  const isAdmin = (req) => req.user.role === 'super_admin';
  const one = (rows) => (rows && rows[0]) || null;  const parseJson = (v, fallback) => {
    if (v == null) return fallback;
    if (typeof v === 'object') return v;
    try { return JSON.parse(v); } catch { return fallback; }
  };

  async function permissionMap(req) {
    if (req._fundCollabPermissionMap) return req._fundCollabPermissionMap;
    const rows = await sql`SELECT config FROM permission_settings WHERE id = 1 LIMIT 1`;
    const full = normalizeConfig(rows[0] && rows[0].config);
    req._fundCollabPermissionMap = full[req.user.role] || {};
    return req._fundCollabPermissionMap;
  }

  async function hasPerm(req, key) {
    if (isAdmin(req)) return true;
    const perms = await permissionMap(req);
    return perms[key] === true;
  }

  async function creatorIdOf(fundId) {
    const row = one(await sql`SELECT user_id FROM fund_collab_members
      WHERE fund_id = ${fundId} ORDER BY created_at ASC, user_id ASC LIMIT 1`);
    return row ? row.user_id : null;
  }

  async function canArchiveFund(fundId, req) {
    if (isAdmin(req)) return true;
    const access = await canAccess(fundId, req);
    if (!access.ok) return false;
    const creatorId = await creatorIdOf(fundId);
    const own = Boolean(creatorId && creatorId === uid(req));
    return hasPerm(req, own ? 'collab_fund.archive_own' : 'collab_fund.archive_other');
  }

  const RESOURCE_LAYER_PREFIX = {
    upload: 'collab_fund.res_upload',
    artifact: 'collab_fund.res_artifact',
    fund: 'collab_fund.res_fund_doc',
    kb: 'collab_fund.res_kb_doc',
  };

  async function isFundOwner(fundId, req) {
    if (isAdmin(req)) return true;
    const access = await canAccess(fundId, req);
    if (!access.ok) return false;
    const creatorId = await creatorIdOf(fundId);
    return Boolean(creatorId && creatorId === uid(req));
  }

  async function resourceAllowed(fundId, req, layer, action) {
    const prefix = RESOURCE_LAYER_PREFIX[layer];
    if (!prefix) return false;
    if (['delete', 'archive_project', 'archive_kb'].includes(action)) {
      const own = await isFundOwner(fundId, req);
      return hasPerm(req, `${prefix}_${action}_${own ? 'own' : 'other'}`);
    }
    return hasPerm(req, `${prefix}_${action}`);
  }

  const fundBase = async (fundId) => one(await sql`
    SELECT f.id, f.name, f.short_name, f.lifecycle_stage, f.status, f.fund_type, f.legal_form, f.currency,
      f.manager_name, f.gp_name, f.establishment_date, f.filing_date, f.committed_size, f.paid_in_size,
      f.portfolio_count, f.invested_amount, f.dpi, f.tvpi, f.irr, f.focus_tracks, f.investment_stage,
      f.investment_region, f.strategy, f.updated_at, f.created_at,
      COALESCE((SELECT max(m.created_at) FROM fund_collab_messages m WHERE m.fund_id = f.id), f.updated_at, f.created_at) AS last_active_at
    FROM funds f
    WHERE f.id = ${fundId} AND f.status = 'active'`);

  const membersOf = async (fundId) => {
    const rows = await sql`
      SELECT fm.user_id, fm.role, u.full_name, u.username
      FROM fund_collab_members fm JOIN oa_users u ON u.id = fm.user_id
      WHERE fm.fund_id = ${fundId}
      ORDER BY CASE fm.role WHEN '合伙人' THEN 1 WHEN '投资经理' THEN 2 WHEN '风控经理' THEN 3 WHEN '运营经理' THEN 4 ELSE 5 END,
        u.full_name`;
    const profiles = readUserProfiles() || {};
    return rows.map((m) => ({ ...m, avatar: String((profiles[m.user_id] || {}).avatar || '') }));
  };

  const agentsOf = async (fundId) => sql`
    SELECT agent_key, name, role, color, avatar FROM fund_collab_agents
    WHERE fund_id = ${fundId}
    ORDER BY CASE agent_key WHEN 'kb' THEN 1 WHEN 'research' THEN 2 WHEN 'finance' THEN 3 ELSE 4 END`;

  const memberRoleOf = async (fundId, userId) => {
    const row = one(await sql`SELECT role FROM fund_collab_members WHERE fund_id = ${fundId} AND user_id = ${userId}`);
    return row && row.role;
  };

  async function canAccess(fundId, req) {
    if (!(await hasPerm(req, 'collab_fund.view'))) return { ok: false, role: null, member: false };
    if (isAdmin(req)) return { ok: true, role: '管理员', member: false };
    const role = await memberRoleOf(fundId, uid(req));
    return role ? { ok: true, role, member: true } : { ok: false, role: null, member: false };
  }

  async function ensureAgents(fundId) {
    const existing = await sql`SELECT agent_key FROM fund_collab_agents WHERE fund_id = ${fundId}`;
    if (existing.length) return agentsOf(fundId);
    for (const a of AGENT_CATALOG) {
      await sql`INSERT INTO fund_collab_agents (fund_id, agent_key, name, role, color, avatar)
        VALUES (${fundId}, ${a.key}, ${a.name}, ${a.role}, ${a.color}, ${a.avatar || ''})
        ON CONFLICT (fund_id, agent_key) DO NOTHING`;
    }
    return agentsOf(fundId);
  }

  const keywordsFor = (fund) => {
    const hay = [fund.name, fund.short_name, fund.fund_type, fund.focus_tracks, fund.strategy, fund.investment_stage].join(' ');
    const kws = ['基金', 'LP', '募集', '投资', '尽调', '季度报告', '分配', '退出'];
    if (/量子/.test(hay)) kws.push('量子');
    if (/半导体|芯片|微电子|集成电路/.test(hay)) kws.push('半导体', '设备');
    if (/生物|医药|医疗|生命/.test(hay)) kws.push('AI4S', '医药', '药物');
    if (/储能|材料|能源/.test(hay)) kws.push('储能', '材料', '新能源');
    if (/软件|数据|智能|大模型/.test(hay)) kws.push('AI4S', '人工智能', '软件');
    if (/光电|机器人|制造/.test(hay)) kws.push('硬科技', '机器人', '制造');
    if (/退出|清算/.test(fund.lifecycle_stage || '')) kws.push('退出', '清算', '分配');
    return kws;
  };

  async function recommendKbDocs(fund, limit = 3) {
    const rows = await sql`SELECT path, title, doc_type, tags, note, category, status
      FROM kb_entries WHERE status = 'active' ORDER BY updated_at DESC`;
    const kws = keywordsFor(fund);
    const scored = rows.map((r) => {
      const title = String(r.title || '');
      const tags = Array.isArray(r.tags) ? r.tags : parseJson(r.tags, []);
      const text = `${title} ${tags.join(' ')} ${r.note || ''}`;
      let score = 0;
      for (const kw of kws) {
        if (!kw) continue;
        if (title.includes(kw)) score += 5;
        else if (text.includes(kw)) score += 2;
      }
      if (/使用说明/.test(title)) score -= 5;
      if (/模板/.test(title)) score -= 1;
      return { ...r, score };
    });
    return scored.sort((a, b) => b.score - a.score || String(a.title).localeCompare(String(b.title), 'zh-CN')).slice(0, limit);
  }

  async function ensureKbResources(fund) {
    const existing = await sql`SELECT count(*)::int AS n FROM fund_collab_resources WHERE fund_id = ${fund.id} AND layer = 'kb'`;
    if (existing[0].n > 0) return;
    const docs = await recommendKbDocs(fund);
    for (const doc of docs) {
      await sql`INSERT INTO fund_collab_resources (fund_id, layer, title, file_name, kb_path, status, uploaded_by_name, agent_key, note)
        VALUES (${fund.id}, 'kb', ${doc.title}, ${path.basename(doc.path)}, ${doc.path}, 'approved',
          ${'知识库管理 Agent'}, 'kb', ${'根据基金类型、投向与存续阶段自动推荐'})`;
    }
  }

  async function ensureWelcome(fund) {
    const count = one(await sql`SELECT count(*)::int AS n FROM fund_collab_messages WHERE fund_id = ${fund.id}`);
    if (count && count.n > 0) return;
    const docs = await sql`SELECT title FROM fund_collab_resources WHERE fund_id = ${fund.id} AND layer = 'kb' ORDER BY created_at LIMIT 3`;
    const names = docs.map((d) => `《${d.title}》`).join('、') || '相关资料';
    const content = `我是本基金的协同知识库管理 Agent。已根据「${fund.short_name || fund.name}」的基金类型、投向与存续阶段，从公共知识库推荐 ${names}，见右侧资源池。需要查找 LPA、季度报告、分配测算或整理 LP 沟通材料，直接 @我。`;
    await sql`INSERT INTO fund_collab_messages (fund_id, sender_type, sender_name, sender_role, agent_key, content)
      VALUES (${fund.id}, 'agent', ${'知识库管理 Agent'}, ${'文档检索与归档'}, 'kb', ${content})`;
  }

  async function bootstrapFund(fund) {
    await ensureAgents(fund.id);
    await ensureKbResources(fund);
    await ensureWelcome(fund);
  }

  const messagesOf = async (fundId, after) => {
    if (after) {
      return sql`SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, created_at
        FROM fund_collab_messages WHERE fund_id = ${fundId} AND created_at > ${new Date(after)}
        ORDER BY created_at ASC LIMIT 200`;
    }
    return sql`SELECT * FROM (
      SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, created_at
      FROM fund_collab_messages WHERE fund_id = ${fundId} ORDER BY created_at DESC LIMIT 200
    ) t ORDER BY created_at ASC`;
  };

  const resourcesOf = async (fundId) => sql`
    SELECT id, fund_id, layer, title, file_name, file_url, file_size, kb_path, status,
      uploaded_by, uploaded_by_name, approved_by, approved_by_name, agent_key, note, created_at, updated_at
    FROM fund_collab_resources WHERE fund_id = ${fundId}
    ORDER BY CASE layer WHEN 'kb' THEN 1 WHEN 'fund' THEN 2 WHEN 'upload' THEN 3 ELSE 4 END,
      created_at DESC`;

  async function detailOf(fundId, req) {
    const fund = await fundBase(fundId);
    if (!fund) return null;
    const access = await canAccess(fundId, req);
    if (!access.ok) return null;
    await bootstrapFund(fund);
    const members = await membersOf(fundId);
    const agents = await agentsOf(fundId);
    const messages = await messagesOf(fundId);
    const resources = await resourcesOf(fundId);
    const canApprove = Boolean(isAdmin(req) || (access.member && LEADER_ROLES.includes(access.role)));
    const creatorId = await creatorIdOf(fundId);
    const owner = await isFundOwner(fundId, req);
    const resourcePerms = {};
    for (const layer of Object.keys(RESOURCE_LAYER_PREFIX)) {
      resourcePerms[layer] = {
        view: await resourceAllowed(fundId, req, layer, 'view'),
        download: await resourceAllowed(fundId, req, layer, 'download'),
        print: await resourceAllowed(fundId, req, layer, 'print'),
        delete: await resourceAllowed(fundId, req, layer, 'delete'),
        archive_project: await resourceAllowed(fundId, req, layer, 'archive_project'),
        archive_kb: await resourceAllowed(fundId, req, layer, 'archive_kb'),
      };
    }
    const visibleResources = resources.filter((r) => resourcePerms[r.layer] && resourcePerms[r.layer].view);
    const tab = fundTab(fund.lifecycle_stage);
    const relatedMemories = await memoriesOf(sql, 'fund', fundId);
    return {
      ...fund,
      tab,
      tab_label: TAB_LABELS[tab],
      created_by: creatorId,
      members, agents, messages, resources: visibleResources,
      related_memories: relatedMemories,
      memory_viewer: {
        can_create: Boolean(access.ok),
        can_manage: owner || isAdmin(req),
      },
      viewer: {
        role: access.role,
        is_admin: isAdmin(req),
        is_member: access.member,
        is_creator: owner,
        can_upload: await hasPerm(req, 'collab_fund.res_upload_upload'),
        can_approve: canApprove,
        can_manage_members: await hasPerm(req, 'collab_fund.manage_members'),
        can_manage_agents: await hasPerm(req, 'collab_fund.manage_agents'),
        can_edit_fund: await hasPerm(req, owner ? 'collab_fund.edit_own' : 'collab_fund.edit_other'),
        can_archive: owner,
        can_chat: await hasPerm(req, 'collab_fund.chat_send'),
        resource_perms: resourcePerms,
      },
    };
  }

  app.get('/api/fund-collab/funds', auth, wrap(async (req, res) => {
    const visibility = isAdmin(req)
      ? sql`TRUE`
      : sql`EXISTS (SELECT 1 FROM fund_collab_members fmx WHERE fmx.fund_id = f.id AND fmx.user_id = ${uid(req)})`;
    const rows = await sql`
      SELECT f.id, f.name, f.short_name, f.lifecycle_stage, f.fund_type, f.manager_name, f.committed_size,
        f.paid_in_size, f.portfolio_count, f.invested_amount, f.dpi, f.tvpi, f.irr,
        COALESCE((SELECT max(m.created_at) FROM fund_collab_messages m WHERE m.fund_id = f.id), f.updated_at, f.created_at) AS last_active_at,
        (SELECT count(*)::int FROM fund_collab_messages m WHERE m.fund_id = f.id) AS message_count,
        (SELECT count(*)::int FROM fund_collab_resources r WHERE r.fund_id = f.id) AS resource_count,
        (SELECT content FROM fund_collab_messages m WHERE m.fund_id = f.id ORDER BY created_at DESC LIMIT 1) AS last_message,
        (SELECT sender_name FROM fund_collab_messages m WHERE m.fund_id = f.id ORDER BY created_at DESC LIMIT 1) AS last_sender,
        (SELECT count(*)::int FROM fund_collab_members fm WHERE fm.fund_id = f.id) AS member_count,
        (SELECT count(*)::int FROM fund_collab_agents fa WHERE fa.fund_id = f.id) AS agent_count
      FROM funds f
      WHERE f.status = 'active' AND ${visibility}
      ORDER BY last_active_at DESC`;
    const ids = rows.map((r) => r.id);
    const members = ids.length ? await sql`SELECT fm.fund_id, fm.user_id, fm.role, u.full_name, u.username
      FROM fund_collab_members fm JOIN oa_users u ON u.id = fm.user_id WHERE fm.fund_id IN ${sql(ids)}
      ORDER BY CASE fm.role WHEN '合伙人' THEN 1 WHEN '投资经理' THEN 2 WHEN '风控经理' THEN 3 ELSE 4 END` : [];
    const profiles = readUserProfiles() || {};
    res.json({
      data: rows.map((r) => {
        const tab = fundTab(r.lifecycle_stage);
        return {
          ...r,
          tab,
          tab_label: TAB_LABELS[tab],
          members: members.filter((m) => m.fund_id === r.id).map((m) => ({
            ...m, avatar: String((profiles[m.user_id] || {}).avatar || ''),
          })),
        };
      }),
      tabs: FUND_TABS.map(([key, label]) => ({ key, label })),
      can_create: ['super_admin', 'partner', 'investment_manager', 'operation_manager'].includes(req.user.role),
      can_manage: isAdmin(req) || VIEW_ROLES.includes(req.user.role),
    });
  }));

  app.get('/api/fund-collab/funds/:id', auth, wrap(async (req, res) => {
    const d = await detailOf(req.params.id, req);
    if (!d) return res.status(404).json({ error: '基金不存在，或当前账号未加入该基金协同' });
    res.json({ data: d });
  }));

  registerMemoryRoutes(app, {
    auth,
    wrap,
    sql,
    scope: 'fund',
    basePath: '/api/fund-collab/funds/:id/memories',
    resolve: async (req) => {
      const fund = await fundBase(req.params.id);
      if (!fund) return null;
      const access = await canAccess(fund.id, req);
      if (!access.ok) return null;
      return {
        ownerId: fund.id,
        canView: true,
        canCreate: true,
        canManage: (await isFundOwner(fund.id, req)) || isAdmin(req),
        messages: async () => (await messagesOf(fund.id))
          .filter((m) => m.sender_type === 'user')
          .map((m) => m.content),
      };
    },
  });

  app.get('/api/fund-collab/funds/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_fund.chat_view'))) return res.status(403).json({ error: '仅基金成员可查看该基金对话' });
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

  const FUND_AGENT_FOCUS = {
    kb: 'LPA、季度报告、分配测算等基金文档的检索、要点提炼与归档',
    research: '基金投向、项目组合结构、赛道集中度、后续融资与退出路径',
    finance: 'DPI / TVPI / IRR 口径、管理费与业绩报酬、分配瀑布与回拨测算',
    legal: 'LPA 条款、关键人条款、Side Letter、优先回报与返投合规',
  };

  const builtinLiveReply = async ({ agent, fund, content, resources, user }) => {
    const focus = FUND_AGENT_FOCUS[agent.agent_key];
    if (!focus) return { content: '', error: '未登记的角色' };
    const recent = await sql`SELECT sender_name, sender_type, content FROM fund_collab_messages
      WHERE fund_id = ${fund.id} ORDER BY created_at DESC LIMIT 11`;
    const history = recent.slice(1).reverse().map((m) => ({
      role: m.sender_type === 'user' ? 'user' : 'assistant',
      content: `${m.sender_name}：${String(m.content || '').slice(0, 4000)}`,
    }));
    const kbNames = resources.filter((r) => r.layer === 'kb').slice(0, 6).map((r) => `《${r.title}》`).join('、');
    let rules = [];
    try { rules = (await memoriesOf(sql, 'fund', fund.id)).slice(0, 20); } catch { rules = []; }
    const money = (v) => (v == null || v === '' ? '—' : `${Number(v).toLocaleString('zh-CN')} 元`);
    const multiple = (v) => (v == null || v === '' ? '—' : `${Number(v).toFixed(2)}x`);
    const pct = (v) => (v == null || v === '' ? '—' : `${(Number(v) * 100).toFixed(2)}%`);
    /* funds 行里 paid_in_size / dpi / tvpi / irr 常为空，实缴与业绩是出资流水动态算出来的；
       这里先把动态指标算好写进上下文，基模直连也能答对口径（Harness 仍可用 CLI 复核）。 */
    let metrics = null;
    try { metrics = (await computeFundMetrics(sql, [fund.id])).get(fund.id) || null; } catch { metrics = null; }
    const irrText = metrics && metrics.irr != null ? `${Number(metrics.irr).toFixed(2)}%` : pct(fund.irr);
    const system = buildCollabSystem({
      agentName: agent.name,
      agentRole: agent.role,
      focus,
      scopeLine: `当前基金：${fund.name}（简称 ${fund.short_name || '—'}）；类型：${fund.fund_type || '—'}；存续阶段：${fund.lifecycle_stage || '—'}；投资阶段：${fund.investment_stage || '—'}；策略：${fund.strategy || '—'}。`,
      contextLines: [
        `基金台账当前值：认缴 ${money(fund.committed_size)}；实缴 ${money(metrics ? metrics.paid_in_size : fund.paid_in_size)}；已投金额 ${money(metrics ? metrics.invested_amount : fund.invested_amount)}；已投项目数 ${(metrics ? metrics.portfolio_count : fund.portfolio_count) == null ? '—' : (metrics ? metrics.portfolio_count : fund.portfolio_count)}；DPI ${multiple(metrics ? metrics.dpi : fund.dpi)}；TVPI ${multiple(metrics ? metrics.tvpi : fund.tvpi)}；IRR ${irrText}${metrics ? `；NAV ${money(metrics.nav)}，累计分配 ${money(metrics.distributions)}` : ''}。`,
        `当前提问人：${(user && user.full_name) || '当前用户'}（${(user && user.role) || '成员'}）。`,
        fund.focus_tracks ? `重点关注赛道：${fund.focus_tracks}。` : '',
      ],
      kbNames,
      rules,
    });
    return liveAgentReply({
      sql,
      userId: user && user.id,
      system,
      history,
      text: content,
      timeoutMs: COLLAB_TIMEOUT_MS,
    });
  };

  const agentReply = async ({ agent, fund, resources, artifact, content, user }) => {
    const live = await builtinLiveReply({ agent, fund, content, resources, user });
    if (live.content) return (live.degraded ? degradedNotice(live.degraded) : '') + live.content;
    const engineNote = live.engine
      ? `（模型调用失败：${String(live.error || '').slice(0, 160)}）`
      : '（未连上 Harness，也未配置可用基模）';
    const offline = `⚠️ 模型暂时不可用${engineNote}，以下为通用建议：\n\n`;
    const kbNames = resources.filter((r) => r.layer === 'kb').slice(0, 3).map((r) => `《${r.title}》`).join('、');
    if (agent.agent_key === 'kb') {
      return offline + `已核对「${fund.short_name || fund.name}」的基金上下文。${kbNames ? `当前知识库推荐：${kbNames}。` : ''}如果需要查找 LPA、季度报告、分配测算或整理 LP 沟通材料，告诉我具体问题，我会按文档内容回答。`;
    }
    if (agent.agent_key === 'research') {
      return offline + `围绕「${fund.short_name || fund.name}」，建议按「基金策略 → 项目组合 → 行业集中度 → 退出路径」四层检查。${artifact ? `已生成《${artifact.title}》，可在右侧「产物文件」中打开。` : '需要我整理项目组合与赛道分布简报，直接说“生成简报”。'}`;
    }
    if (agent.agent_key === 'finance') {
      return offline + `财务侧先看三件事：DPI 与 TVPI 的口径是否一致、未实现项目的估值假设，以及管理费/业绩报酬对净收益的影响。把分配测算或季度报告上传到资源池，我可以逐项核对。`;
    }
    return offline + `法务侧建议先确认 LPA 的分配条款、关键人条款与 LP 侧 letter 是否一致，再检查项目退出时的优先回报与回拨机制。相关模板可从知识库推荐中打开，需要逐条风险提示就 @我。`;
  };

  async function createArtifact(fund, agent) {
    const recent = await sql`SELECT sender_name, content FROM fund_collab_messages
      WHERE fund_id = ${fund.id} ORDER BY created_at DESC LIMIT 6`;
    fs.mkdirSync(uploadDir, { recursive: true });
    const fname = `fund-collab-artifact-${fund.id.slice(0, 8)}-${Date.now()}.md`;
    const fpath = path.join(uploadDir, fname);
    const kb = await sql`SELECT title FROM fund_collab_resources WHERE fund_id = ${fund.id} AND layer = 'kb' ORDER BY created_at LIMIT 3`;
    const lines = [
      `# ${fund.short_name || fund.name} · ${agent.name.replace(' Agent', '')}简报`,
      '',
      `- 基金：${fund.name}`,
      `- 存续阶段：${fund.lifecycle_stage || '—'}`,
      `- 基金类型：${fund.fund_type || '—'}`,
      `- 生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`,
      `- 生成 Agent：${agent.name}`,
      '',
      '## 一、当前讨论摘要',
      ...(recent.length ? recent.map((m) => `- ${m.sender_name}：${String(m.content).replace(/\s+/g, ' ').slice(0, 120)}`) : ['- 暂无讨论']),
      '',
      '## 二、基金协同检查框架',
      '1. 策略与投向：基金类型、阶段、赛道集中度与区域配置。',
      '2. 项目组合：已投项目进度、账面估值与后续融资。',
      '3. 退出与分配：退出路径、DPI/TVPI、优先回报与回拨机制。',
      '4. LP 沟通：季度报告、分配通知与重大事项披露。',
      '',
      '## 三、知识库参考',
      ...(kb.length ? kb.map((d) => `- 《${d.title}》`) : ['- 暂无推荐']),
      '',
      '> 本文件由基金内 Agent 自动生成，仅作为内部讨论底稿。',
    ];
    fs.writeFileSync(fpath, lines.join('\n'), 'utf8');
    const size = fs.statSync(fpath).size;
    const title = `${fund.short_name || fund.name} · ${agent.name.replace(' Agent', '')}简报`;
    const row = one(await sql`INSERT INTO fund_collab_resources
      (fund_id, layer, title, file_name, file_url, file_size, status, uploaded_by_name, agent_key, note)
      VALUES (${fund.id}, 'artifact', ${title}, ${fname}, ${'/uploads/' + fname}, ${size}, 'approved',
        ${agent.name}, ${agent.agent_key}, ${'由 Agent 根据基金对话与知识库自动生成'})
      RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${fund.id}`;
    return row;
  }

  app.post('/api/fund-collab/funds/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_fund.chat_send'))) return res.status(403).json({ error: '仅基金成员可在该基金内发言' });
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ error: '消息不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    const fund = await fundBase(req.params.id);
    if (!fund) return res.status(404).json({ error: '基金不存在' });
    await bootstrapFund(fund);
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
    if (valid.some((m) => m.type === 'agent') && !(await hasPerm(req, 'collab_fund.chat_mention_agent'))) {
      return res.status(403).json({ error: '当前角色没有在基金对话中 @Agent 的权限' });
    }

    const userMessage = one(await sql`INSERT INTO fund_collab_messages
      (fund_id, sender_type, sender_user_id, sender_name, sender_role, content, mentions)
      VALUES (${fund.id}, 'user', ${uid(req)}, ${req.user.full_name}, ${req.user.role},
        ${content}, ${sql.json(valid)}) RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${fund.id}`;

    const mentionedAgents = valid.filter((m) => m.type === 'agent').map((m) => agents.find((a) => a.agent_key === m.id)).filter(Boolean);
    const out = [userMessage];
    let artifact = null;
    if (mentionedAgents.length) {
      const wantsArtifact = /生成|产出|输出|整理成|出一份|简报|报告|纪要/.test(content);
      if (wantsArtifact) artifact = await createArtifact(fund, mentionedAgents[0]);
      for (const agent of mentionedAgents.slice(0, 2)) {
        const reply = await agentReply({ agent, fund, resources, artifact, content, user: req.user });
        out.push(one(await sql`INSERT INTO fund_collab_messages
          (fund_id, sender_type, sender_name, sender_role, agent_key, content)
          VALUES (${fund.id}, 'agent', ${agent.name}, ${agent.role}, ${agent.agent_key}, ${reply}) RETURNING *`));
      }
      await sql`UPDATE funds SET updated_at = now() WHERE id = ${fund.id}`;
    }
    res.status(201).json({
      data: {
        messages: out.map((m) => ({ ...m, mentions: parseJson(m.mentions, []) })),
        artifact,
      },
    });
  }));

  app.get('/api/fund-collab/funds/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可查看资源池' });
    const rows = await resourcesOf(req.params.id);
    const visible = [];
    for (const row of rows) {
      if (await resourceAllowed(req.params.id, req, row.layer, 'view')) visible.push(row);
    }
    res.json({
      data: visible,
      permissions: {
        can_upload: await hasPerm(req, 'collab_fund.res_upload_upload'),
        can_approve: Boolean(access.ok && (isAdmin(req) || (access.member && LEADER_ROLES.includes(access.role)))),
      },
    });
  }));

  app.post('/api/fund-collab/funds/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_fund.res_upload_upload'))) return res.status(403).json({ error: '仅基金成员可上传资料' });
    const b = req.body || {};
    if (!b.file_url || !b.file_name) return res.status(400).json({ error: '文件信息不完整' });
    const row = one(await sql`INSERT INTO fund_collab_resources
      (fund_id, layer, title, file_name, file_url, file_size, status, uploaded_by, uploaded_by_name, note)
      VALUES (${req.params.id}, 'upload', ${String(b.title || b.file_name).slice(0, 200)}, ${String(b.file_name)},
        ${String(b.file_url)}, ${Number(b.file_size || 0)}, 'pending', ${uid(req)}, ${req.user.full_name},
        ${'成员上传，待基金合伙人或投资经理核准'}) RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${req.params.id}`;
    res.status(201).json({ data: row });
  }));

  app.get('/api/fund-collab/resources/:id/preview', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可查看资源内容' });
    if (!(await resourceAllowed(row.fund_id, req, row.layer, 'view'))) return res.status(403).json({ error: '当前角色没有查看该类文档的权限' });
    if (row.kb_path && !row.file_url) {
      return res.json({ data: { kind: 'kb', path: row.kb_path, title: row.title } });
    }
    const preview = previewUploadedFile(row.file_url, uploadDir);
    res.json({ data: { ...preview, title: row.title, resource_id: row.id, layer: row.layer } });
  }));

  app.get('/api/fund-collab/funds/:id/kb-docs', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_fund.res_kb_doc_view'))) {
      return res.status(403).json({ error: '仅基金成员可调整知识库匹配' });
    }
    const selected = new Set((await sql`SELECT kb_path FROM fund_collab_resources
      WHERE fund_id = ${req.params.id} AND layer = 'kb' AND kb_path IS NOT NULL`).map((r) => r.kb_path));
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

  app.put('/api/fund-collab/funds/:id/kb-docs', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_fund.res_kb_doc_manual_match'))) {
      return res.status(403).json({ error: '当前角色没有手动匹配基金知识库的权限' });
    }
    const rawPaths = Array.isArray((req.body || {}).paths) ? req.body.paths : [];
    const rows = await sql`SELECT path, title, doc_type FROM kb_entries WHERE status = 'active'`;
    const known = new Map(rows.map((r) => [r.path, r]));
    const next = new Set(rawPaths.map((p) => String(p || '')).filter((p) => known.has(p)).slice(0, 500));
    const current = await sql`SELECT id, kb_path FROM fund_collab_resources
      WHERE fund_id = ${req.params.id} AND layer = 'kb' AND kb_path IS NOT NULL`;
    for (const row of current) {
      if (!next.has(row.kb_path)) {
        await sql`DELETE FROM fund_collab_resources WHERE id = ${row.id}`;
      }
    }
    const existing = new Set(current.map((r) => r.kb_path));
    for (const p of next) {
      if (existing.has(p)) continue;
      const doc = known.get(p);
      await sql`INSERT INTO fund_collab_resources
        (fund_id, layer, title, file_name, kb_path, status, uploaded_by_name, agent_key, note)
        VALUES (${req.params.id}, 'kb', ${doc.title}, ${path.basename(doc.path)}, ${doc.path}, 'approved',
          ${'手动匹配'}, 'kb', ${'由成员手动匹配到基金知识库文档'})`;
    }
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${req.params.id}`;
    res.json({ data: { selected: next.size } });
  }));

  app.post('/api/fund-collab/resources/:id/approve', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok || (!isAdmin(req) && (!access.member || !LEADER_ROLES.includes(access.role)))) {
      return res.status(403).json({ error: '仅基金中的合伙人或投资经理可以核准资料' });
    }
    if (row.status === 'approved' && row.layer === 'fund') return res.status(400).json({ error: '该文件已核准' });
    const updated = one(await sql`UPDATE fund_collab_resources
      SET layer = 'fund', status = 'approved', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name},
        updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${row.fund_id}`;
    res.json({ data: updated });
  }));

  app.post('/api/fund-collab/resources/:id/reject', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok || (!isAdmin(req) && (!access.member || !LEADER_ROLES.includes(access.role)))) {
      return res.status(403).json({ error: '仅基金中的合伙人或投资经理可以驳回资料' });
    }
    const updated = one(await sql`UPDATE fund_collab_resources
      SET status = 'rejected', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${row.fund_id}`;
    res.json({ data: updated });
  }));

  app.get('/api/fund-collab/resources/:id/download', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可下载资源' });
    if (!(await resourceAllowed(row.fund_id, req, row.layer, 'download'))) return res.status(403).json({ error: '当前角色没有下载该类文档的权限' });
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

  app.delete('/api/fund-collab/resources/:id', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可管理资源' });
    if (!(await resourceAllowed(row.fund_id, req, row.layer, 'delete'))) return res.status(403).json({ error: '当前角色没有删除该类文档的权限' });
    await sql`DELETE FROM fund_collab_resources WHERE id = ${row.id}`;
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${row.fund_id}`;
    res.json({ ok: true, unlinked: row.layer === 'kb' });
  }));

  app.post('/api/fund-collab/resources/:id/archive-project', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可归档资料' });
    if (!(await canArchiveFund(row.fund_id, req))) return res.status(403).json({ error: '归档权归属基金协同创建者（运营经理）或超级管理员' });
    if (!(await resourceAllowed(row.fund_id, req, row.layer, 'archive_project'))) return res.status(403).json({ error: '当前角色没有归档基金文档的权限' });
    if (!['upload', 'artifact'].includes(row.layer)) return res.status(400).json({ error: '该文件已经在基金文档中' });
    const updated = one(await sql`UPDATE fund_collab_resources
      SET layer = 'fund', status = 'approved', approved_by = ${uid(req)}, approved_by_name = ${req.user.full_name},
        note = ${'由资源池归档到基金文档'}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${row.fund_id}`;
    res.json({ data: updated });
  }));

  app.post('/api/fund-collab/resources/:id/archive-kb', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM fund_collab_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.fund_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅基金成员可归档资料' });
    if (!(await canArchiveFund(row.fund_id, req))) return res.status(403).json({ error: '归档权归属基金协同创建者（运营经理）或超级管理员' });
    if (!(await resourceAllowed(row.fund_id, req, row.layer, 'archive_kb'))) return res.status(403).json({ error: '当前角色没有归档知识库的权限' });
    const archived = await archiveResourceToKb({
      sql, uploadDir, dataDir, resource: row, extractDocx, extractXlsx, extractPptx,
      note: '由基金资源池归档到知识库',
    });
    const updated = one(await sql`UPDATE fund_collab_resources
      SET layer = 'kb', status = 'approved', kb_path = ${archived.path}, updated_at = now()
      WHERE id = ${row.id} RETURNING *`);
    await sql`UPDATE funds SET updated_at = now() WHERE id = ${row.fund_id}`;
    res.json({ data: updated, kb_path: archived.path });
  }));

  app.get('/api/fund-collab/agents', auth, (req, res) => res.json({ data: AGENT_CATALOG }));
}
