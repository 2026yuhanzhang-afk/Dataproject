import fs from 'node:fs';
import path from 'node:path';
import { previewUploadedFile } from './resource-preview.js';
import { normalizeConfig } from './permissions.js';
import { registerMemoryRoutes, memoriesOf } from './related-memories.js';
import { liveAgentReply, buildCollabSystem, COLLAB_TIMEOUT_MS, degradedNotice } from './collab-agent.js';

/* 运营协同：不挂接项目/基金的多人 + Agent 对话空间；所有登录用户均可发起 */

const OPS_AGENT_CATALOG = [
  { key: 'kb', name: '知识库管理 Agent', role: '制度检索与归档', color: '#2f7cf6', icon: '◈', avatar: '/uploads/avatars/agent-kb.jpg', desc: '查找制度、模板、历史材料，整理引用与归档建议' },
  { key: 'ops', name: '运营协同 Agent', role: '流程与事项推进', color: '#7c5cff', icon: '◇', avatar: '/uploads/avatars/agent-ops.jpg', desc: '把运营事项拆成责任人、截止时间与验收标准' },
  { key: 'finance', name: '财务核对 Agent', role: '费用与单据核对', color: '#16a085', icon: '▤', avatar: '/uploads/avatars/agent-finance.jpg', desc: '核对报销、采购、付款单据与预算口径' },
  { key: 'legal', name: '法务合规 Agent', role: '合同与合规', color: '#e08c2b', icon: '§', avatar: '/uploads/avatars/agent-legal.jpg', desc: '提示合同、用印、资质与合规风险' },
];
const AGENT_BY_KEY = Object.fromEntries(OPS_AGENT_CATALOG.map((a) => [a.key, a]));
const ROLE_LABELS = {
  super_admin: '系统管理员', management: '管理层', pm: '项目经理', consultant: '实施顾问', admin_staff: '行政', sales: '销售', expert: '专家', hr_admin: '人力资源', finance_cashier: '财务出纳', partner: '合伙人',
  investment_manager: '投资经理', operation_manager: '运营经理', risk_manager: '风控经理',
  analyst: '分析师', intern: '实习生',
};
const OPS_TABS = [['active', '进行中'], ['archived', '已归档']];
const STATUS_LABELS = Object.fromEntries(OPS_TABS);

export default function registerOpsCollab(app, { sql, auth, wrap, uploadDir, readUserProfiles = () => ({}) }) {
  const uid = (req) => req.user.id;
  const isAdmin = (req) => req.user.role === 'super_admin';
  const one = (rows) => (rows && rows[0]) || null;
  const parseJson = (v, fallback) => {
    if (v == null) return fallback;
    if (typeof v === 'object') return v;
    try { return JSON.parse(v); } catch { return fallback; }
  };
  const roleLabel = (role) => ROLE_LABELS[role] || role || '成员';

  async function permissionMap(req) {
    if (req._opsCollabPermissionMap) return req._opsCollabPermissionMap;
    const rows = await sql`SELECT config FROM permission_settings WHERE id = 1 LIMIT 1`;
    const full = normalizeConfig(rows[0] && rows[0].config);
    req._opsCollabPermissionMap = full[req.user.role] || {};
    return req._opsCollabPermissionMap;
  }

  async function hasPerm(req, key) {
    if (isAdmin(req)) return true;
    const perms = await permissionMap(req);
    return perms[key] === true;
  }

  const isCreator = (project, req) => Boolean(project && project.created_by && project.created_by === uid(req));
  const ownOrOther = (base, own) => `${base}_${own ? 'own' : 'other'}`;
  async function projectAction(project, req, base) {
    return hasPerm(req, ownOrOther(base, isCreator(project, req)));
  }

  const projectBase = async (projectId) => one(await sql`
    SELECT p.id, p.name, p.description, p.status, p.created_by, p.created_by_name,
      p.archived_at, p.archived_by, p.created_at, p.updated_at,
      COALESCE(p.last_active_at, p.updated_at, p.created_at) AS last_active_at
    FROM ops_projects p WHERE p.id = ${projectId}`);

  const membersOf = async (projectId) => {
    const rows = await sql`
      SELECT om.user_id, om.role, om.joined_at, u.full_name, u.username
      FROM ops_members om JOIN oa_users u ON u.id = om.user_id
      WHERE om.project_id = ${projectId}
      ORDER BY om.joined_at ASC, u.full_name`;
    const profiles = readUserProfiles() || {};
    return rows.map((m) => ({ ...m, avatar: String((profiles[m.user_id] || {}).avatar || '') }));
  };

  const agentsOf = async (projectId) => sql`
    SELECT agent_key, name, role, color, avatar FROM ops_agents
    WHERE project_id = ${projectId}
    ORDER BY CASE agent_key WHEN 'kb' THEN 1 WHEN 'ops' THEN 2 WHEN 'finance' THEN 3 ELSE 4 END`;

  const memberRoleOf = async (projectId, userId) => {
    const row = one(await sql`SELECT role FROM ops_members WHERE project_id = ${projectId} AND user_id = ${userId}`);
    return row && row.role;
  };

  async function canAccess(projectId, req) {
    if (!(await hasPerm(req, 'collab_ops.view'))) return { ok: false, role: null, member: false };
    if (isAdmin(req)) return { ok: true, role: '管理员', member: false };
    const role = await memberRoleOf(projectId, uid(req));
    return role ? { ok: true, role, member: true } : { ok: false, role: null, member: false };
  }

  const OPS_LAYER_PREFIX = {
    upload: 'collab_ops.res_upload',
    artifact: 'collab_ops.res_artifact',
    project: 'collab_ops.res_doc',
    archive: 'collab_ops.res_doc',
    kb: 'collab_ops.res_kb_doc',
  };

  async function resourceAllowed(project, req, layer, action) {
    const prefix = OPS_LAYER_PREFIX[layer];
    if (!prefix) return false;
    if (['delete', 'archive_project', 'archive_kb'].includes(action)) {
      return hasPerm(req, `${prefix}_${action}_${isCreator(project, req) ? 'own' : 'other'}`);
    }
    return hasPerm(req, `${prefix}_${action}`);
  }

  async function ensureAgents(projectId, preferredKeys) {
    const existing = await sql`SELECT agent_key FROM ops_agents WHERE project_id = ${projectId}`;
    if (existing.length) return agentsOf(projectId);
    const requested = (preferredKeys && preferredKeys.length ? preferredKeys : OPS_AGENT_CATALOG.map((a) => a.key));
    const keys = [...new Set(requested.filter((k) => AGENT_BY_KEY[k]))];
    if (!keys.includes('kb')) keys.unshift('kb');
    for (const key of keys) await addAgent(projectId, key);
    return agentsOf(projectId);
  }

  async function addAgent(projectId, key) {
    const a = AGENT_BY_KEY[key];
    if (!a) return;
    await sql`INSERT INTO ops_agents (project_id, agent_key, name, role, color, avatar)
      VALUES (${projectId}, ${a.key}, ${a.name}, ${a.role}, ${a.color}, ${a.avatar || ''})
      ON CONFLICT (project_id, agent_key) DO NOTHING`;
  }

  async function ensureWelcome(project) {
    const count = one(await sql`SELECT count(*)::int AS n FROM ops_messages WHERE project_id = ${project.id}`);
    if (count && count.n > 0) return;
    const content = `这里是「${project.name}」运营协同群。我是知识库管理 Agent，可以帮大家查制度、找模板、整理材料。把需要跟进的事项发在群里，@ 相关同事或 Agent 即可开始协作。`;
    await sql`INSERT INTO ops_messages (project_id, sender_type, sender_name, sender_role, agent_key, content)
      VALUES (${project.id}, 'agent', ${'知识库管理 Agent'}, ${'制度检索与归档'}, 'kb', ${content})`;
  }

  async function bootstrapProject(project) {
    await ensureAgents(project.id);
    await ensureWelcome(project);
  }

  const messagesOf = async (projectId, after) => {
    if (after) {
      return sql`SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, created_at
        FROM ops_messages WHERE project_id = ${projectId} AND created_at > ${new Date(after)}
        ORDER BY created_at ASC LIMIT 200`;
    }
    return sql`SELECT * FROM (
      SELECT id, sender_type, sender_user_id, sender_name, sender_role, agent_key, content, mentions, created_at
      FROM ops_messages WHERE project_id = ${projectId} ORDER BY created_at DESC LIMIT 200
    ) t ORDER BY created_at ASC`;
  };

  const resourcesOf = async (projectId) => sql`
    SELECT id, project_id, layer, title, file_name, file_url, file_size, status,
      uploaded_by, uploaded_by_name, agent_key, note, created_at, updated_at
    FROM ops_resources WHERE project_id = ${projectId}
    ORDER BY CASE layer WHEN 'kb' THEN 1 WHEN 'project' THEN 2 WHEN 'archive' THEN 3 WHEN 'upload' THEN 4 WHEN 'artifact' THEN 5 ELSE 6 END, created_at DESC`;

  async function detailOf(projectId, req) {
    const project = await projectBase(projectId);
    if (!project) return null;
    const access = await canAccess(projectId, req);
    if (!access.ok) return null;
    await bootstrapProject(project);
    const members = await membersOf(projectId);
    const agents = await agentsOf(projectId);
    const messages = await messagesOf(projectId);
    const resources = await resourcesOf(projectId);
    const canManage = access.member || isAdmin(req);
    const own = isCreator(project, req);
    const resourcePerms = {};
    for (const layer of Object.keys(OPS_LAYER_PREFIX)) {
      resourcePerms[layer] = {
        view: await resourceAllowed(project, req, layer, 'view'),
        download: await resourceAllowed(project, req, layer, 'download'),
        print: await resourceAllowed(project, req, layer, 'print'),
        delete: await resourceAllowed(project, req, layer, 'delete'),
        archive_project: await resourceAllowed(project, req, layer, 'archive_project'),
        archive_kb: await resourceAllowed(project, req, layer, 'archive_kb'),
      };
    }
    const memories = await memoriesOf(sql, 'ops', projectId);
    return {
      ...project,
      status_label: STATUS_LABELS[project.status] || '进行中',
      members, agents, messages,
      resources: resources.filter((r) => resourcePerms[r.layer] && resourcePerms[r.layer].view),
      related_memories: memories,
      memory_viewer: {
        can_create: Boolean(access.ok),
        can_manage: own || isAdmin(req),
      },
      viewer: {
        role: access.role,
        is_admin: isAdmin(req),
        is_member: access.member,
        is_creator: own,
        can_manage: canManage,
        can_archive: isAdmin(req) || own,
        can_message: project.status !== 'archived' && (await hasPerm(req, 'collab_ops.chat_send')),
        can_upload: project.status !== 'archived' && (await hasPerm(req, 'collab_ops.res_upload_upload')),
        can_manage_members: await hasPerm(req, 'collab_ops.manage_members'),
        can_manage_agents: await hasPerm(req, 'collab_ops.manage_agents'),
        can_edit: project.status !== 'archived' && (await projectAction(project, req, 'collab_ops.edit')),
        resource_perms: resourcePerms,
      },
    };
  }

  /* ------------------------------------------------------------ 项目列表 */
  app.get('/api/ops-collab/projects', auth, wrap(async (req, res) => {
    const visibility = isAdmin(req)
      ? sql`TRUE`
      : sql`EXISTS (SELECT 1 FROM ops_members omx WHERE omx.project_id = p.id AND omx.user_id = ${uid(req)})`;
    const rows = await sql`
      SELECT p.id, p.name, p.description, p.status, p.created_by, p.created_by_name,
        p.archived_at, p.last_active_at, p.created_at, p.updated_at,
        (SELECT count(*)::int FROM ops_messages m WHERE m.project_id = p.id) AS message_count,
        (SELECT count(*)::int FROM ops_members om WHERE om.project_id = p.id) AS member_count,
        (SELECT count(*)::int FROM ops_resources r WHERE r.project_id = p.id) AS resource_count,
        (SELECT content FROM ops_messages m WHERE m.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_message,
        (SELECT sender_name FROM ops_messages m WHERE m.project_id = p.id ORDER BY created_at DESC LIMIT 1) AS last_sender
      FROM ops_projects p
      WHERE ${visibility}
      ORDER BY (p.status = 'active') DESC, p.last_active_at DESC`;
    const ids = rows.map((r) => r.id);
    const members = ids.length ? await sql`SELECT om.project_id, om.user_id, om.role, u.full_name, u.username
      FROM ops_members om JOIN oa_users u ON u.id = om.user_id WHERE om.project_id IN ${sql(ids)}
      ORDER BY om.joined_at` : [];
    const agents = ids.length ? await sql`SELECT project_id, agent_key, name, color, avatar FROM ops_agents
      WHERE project_id IN ${sql(ids)} ORDER BY agent_key` : [];
    const profiles = readUserProfiles() || {};
    res.json({
      data: rows.map((r) => ({
        ...r,
        status_label: STATUS_LABELS[r.status] || '进行中',
        members: members.filter((m) => m.project_id === r.id).map((m) => ({
          ...m, avatar: String((profiles[m.user_id] || {}).avatar || ''),
        })),
        agents: agents.filter((a) => a.project_id === r.id),
      })),
      tabs: OPS_TABS.map(([key, label]) => ({ key, label })),
      can_create: await hasPerm(req, 'collab_ops.create'),
    });
  }));

  app.get('/api/ops-collab/projects/:id', auth, wrap(async (req, res) => {
    const d = await detailOf(req.params.id, req);
    if (!d) return res.status(404).json({ error: '协同项目不存在，或当前账号未被拉入该群' });
    res.json({ data: d });
  }));

  registerMemoryRoutes(app, {
    auth,
    wrap,
    sql,
    scope: 'ops',
    basePath: '/api/ops-collab/projects/:id/memories',
    resolve: async (req) => {
      const project = await projectBase(req.params.id);
      if (!project) return null;
      const access = await canAccess(project.id, req);
      if (!access.ok) return null;
      return {
        ownerId: project.id,
        canView: true,
        canCreate: true,
        canManage: isCreator(project, req) || isAdmin(req),
        messages: async () => (await messagesOf(project.id))
          .filter((m) => m.sender_type === 'user')
          .map((m) => m.content),
      };
    },
  });

  /* ------------------------------------------------------------ 新建运营协同项目 */
  app.post('/api/ops-collab/projects', auth, wrap(async (req, res) => {
    if (!(await hasPerm(req, 'collab_ops.create'))) return res.status(403).json({ error: '当前角色没有发起运营协同的权限' });
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: '请填写协同项目名称' });
    if (name.length > 80) return res.status(400).json({ error: '名称不能超过 80 字' });
    const userIds = [...new Set((Array.isArray(b.user_ids) ? b.user_ids : []).filter(Boolean))];
    if (!userIds.includes(uid(req))) userIds.push(uid(req));
    const users = userIds.length ? await sql`SELECT id, full_name, role FROM oa_users
      WHERE id IN ${sql(userIds)} AND status = 'active'` : [];
    if (userIds.length && !users.length) return res.status(400).json({ error: '所选成员不存在或已停用' });
    const project = one(await sql`INSERT INTO ops_projects (name, description, created_by, created_by_name, last_active_at)
      VALUES (${name}, ${String(b.description || '').trim().slice(0, 500) || null}, ${uid(req)}, ${req.user.full_name}, now())
      RETURNING *`);
    for (const u of users) {
      await sql`INSERT INTO ops_members (project_id, user_id, role)
        VALUES (${project.id}, ${u.id}, ${roleLabel(u.role)}) ON CONFLICT DO NOTHING`;
    }
    const keys = (Array.isArray(b.agent_keys) ? b.agent_keys : []).slice(0, 4);
    await ensureAgents(project.id, keys.length ? keys : ['kb', 'ops']);
    await ensureWelcome(project);
    res.status(201).json({ data: { id: project.id, name: project.name, status: 'active' }, path: 'collab-ops' });
  }));

  /* ------------------------------------------------------------ 归档 / 恢复 */
  app.post('/api/ops-collab/projects/:id/archive', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '协同项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅群成员可以归档该协同项目' });
    if (!isAdmin(req) && !isCreator(project, req)) return res.status(403).json({ error: '归档权归属协同创建者' });
    if (!(await hasPerm(req, 'collab_ops.archive_own'))) return res.status(403).json({ error: '当前角色没有归档运营协同的权限' });
    if (project.status === 'archived') return res.status(400).json({ error: '该协同项目已在已归档中' });
    const updated = one(await sql`UPDATE ops_projects
      SET status = 'archived', archived_at = now(), archived_by = ${uid(req)}, updated_at = now()
      WHERE id = ${project.id} RETURNING *`);
    res.json({ data: { ...updated, status_label: '已归档' } });
  }));

  app.post('/api/ops-collab/projects/:id/unarchive', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '协同项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅群成员可以恢复该协同项目' });
    if (!isAdmin(req) && !isCreator(project, req)) return res.status(403).json({ error: '恢复权归属协同创建者' });
    if (!(await hasPerm(req, 'collab_ops.archive_own'))) return res.status(403).json({ error: '当前角色没有恢复运营协同的权限' });
    if (project.status !== 'archived') return res.status(400).json({ error: '该协同项目仍在进行中' });
    const updated = one(await sql`UPDATE ops_projects
      SET status = 'active', archived_at = NULL, archived_by = NULL, last_active_at = now(), updated_at = now()
      WHERE id = ${project.id} RETURNING *`);
    res.json({ data: { ...updated, status_label: '进行中' } });
  }));

  /* ------------------------------------------------------------ 邀请成员 / Agent */
  app.post('/api/ops-collab/projects/:id/invite', auth, wrap(async (req, res) => {
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '协同项目不存在' });
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅群成员可以邀请同事或 Agent' });
    if (!(await hasPerm(req, 'collab_ops.manage_members')) && !(await hasPerm(req, 'collab_ops.manage_agents'))) {
      return res.status(403).json({ error: '当前角色没有配置运营成员或 Agent 的权限' });
    }
    if (project.status === 'archived') return res.status(400).json({ error: '已归档的协同项目不能继续邀请，请先恢复' });
    const b = req.body || {};
    const userIds = [...new Set((Array.isArray(b.user_ids) ? b.user_ids : []).filter(Boolean))];
    if (userIds.length) {
      const users = await sql`SELECT id, full_name, role FROM oa_users WHERE id IN ${sql(userIds)} AND status = 'active'`;
      for (const u of users) {
        await sql`INSERT INTO ops_members (project_id, user_id, role)
          VALUES (${project.id}, ${u.id}, ${roleLabel(u.role)}) ON CONFLICT DO NOTHING`;
      }
    }
    const keys = [...new Set((Array.isArray(b.agent_keys) ? b.agent_keys : []).filter((k) => AGENT_BY_KEY[k]))];
    for (const key of keys) await addAgent(project.id, key);
    await sql`UPDATE ops_projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.json({ data: { members: await membersOf(project.id), agents: await agentsOf(project.id) } });
  }));

  /* ------------------------------------------------------------ 对话 */
  app.get('/api/ops-collab/projects/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_ops.chat_view'))) return res.status(403).json({ error: '仅群成员可查看该协同项目的对话' });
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

  const OPS_AGENT_FOCUS = {
    kb: '制度、模板、历史材料的检索与归档，会议/访谈纪要整理',
    ops: '运营事项拆解、责任人/截止时间/验收标准、跨部门推进与阻塞消除',
    finance: '报销与采购单据核对、费用归属与预算科目、发票与付款凭证、审批链闭环',
    legal: '合同条款与用印、签署主体与资质、合规风险与归档要求',
  };

  const builtinLiveReply = async ({ agent, project, content, user }) => {
    const focus = OPS_AGENT_FOCUS[agent.agent_key];
    if (!focus) return { content: '', error: '未登记的角色' };
    const recent = await sql`SELECT sender_name, sender_type, content FROM ops_messages
      WHERE project_id = ${project.id} ORDER BY created_at DESC LIMIT 11`;
    const history = recent.slice(1).reverse().map((m) => ({
      role: m.sender_type === 'user' ? 'user' : 'assistant',
      content: `${m.sender_name}：${String(m.content || '').slice(0, 4000)}`,
    }));
    let rules = [];
    try { rules = (await memoriesOf(sql, 'ops', project.id)).slice(0, 20); } catch { rules = []; }
    const system = buildCollabSystem({
      agentName: agent.name,
      agentRole: agent.role,
      focus,
      scopeLine: `当前运营协同空间：${project.name}；状态：${project.status === 'archived' ? '已归档' : '进行中'}；发起人：${project.created_by_name || '—'}。`,
      contextLines: [
        project.description ? `空间说明：${String(project.description).slice(0, 500)}` : '',
        `当前提问人：${(user && user.full_name) || '当前用户'}（${(user && user.role) || '成员'}）。`,
      ],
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

  const agentReply = async ({ agent, project, artifact, content, user }) => {
    const live = await builtinLiveReply({ agent, project, content, user });
    if (live.content) return (live.degraded ? degradedNotice(live.degraded) : '') + live.content;
    const engineNote = live.engine
      ? `（模型调用失败：${String(live.error || '').slice(0, 160)}）`
      : '（未连上 Harness，也未配置可用基模）';
    const offline = `⚠️ 模型暂时不可用${engineNote}，以下为通用建议：\n\n`;
    if (agent.agent_key === 'kb') {
      return offline + `已记录「${project.name}」的上下文。需要查找制度、历史模板或整理会议/访谈材料，直接告诉我要找什么；把文件发到右侧资源池，我也可以按标题和内容帮你归档。`;
    }
    if (agent.agent_key === 'ops') {
      return offline + `收到。建议先把这件事拆成「事项 → 责任人 → 截止时间 → 验收标准」四栏，再在群里确认。${artifact ? `已生成《${artifact.title}》，可在右侧「产物文件」中打开。` : '需要我出一份推进清单，直接说“生成清单”。'}`;
    }
    if (agent.agent_key === 'finance') {
      return offline + `财务侧先核对三件事：费用归属与预算科目、发票/付款凭证是否齐全、审批链条是否闭合。把报销单或采购单发到群里，我可以按口径逐项检查。`;
    }
    return offline + `合同与用印侧建议先确认：审批依据、签署主体、用印类型、合同关键条款与归档要求。需要逐条风险提示，把合同或申请单发到资源池并 @我。`;
  };

  async function createArtifact(project, agent) {
    const recent = await sql`SELECT sender_name, content FROM ops_messages
      WHERE project_id = ${project.id} ORDER BY created_at DESC LIMIT 6`;
    fs.mkdirSync(uploadDir, { recursive: true });
    const fname = `ops-artifact-${project.id.slice(0, 8)}-${Date.now()}.md`;
    const fpath = path.join(uploadDir, fname);
    const lines = [
      `# ${project.name} · ${agent.name.replace(' Agent', '')}清单`,
      '',
      `- 协同主题：${project.name}`,
      `- 发起人：${project.created_by_name || '—'}`,
      `- 生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}`,
      `- 生成 Agent：${agent.name}`,
      '',
      '## 一、当前讨论摘要',
      ...(recent.length ? recent.map((m) => `- ${m.sender_name}：${String(m.content).replace(/\s+/g, ' ').slice(0, 120)}`) : ['- 暂无讨论']),
      '',
      '## 二、推进清单',
      '1. 事项：明确本次要解决的具体问题。',
      '2. 责任人：指定唯一负责人，协办人列在备注。',
      '3. 截止时间：给出日期与需要同步的节点。',
      '4. 验收标准：用可检查的交付物或状态描述结果。',
      '',
      '> 本文件由运营协同 Agent 自动生成，仅作为内部推进底稿。',
    ];
    fs.writeFileSync(fpath, lines.join('\n'), 'utf8');
    const size = fs.statSync(fpath).size;
    const title = `${project.name} · ${agent.name.replace(' Agent', '')}清单`;
    const row = one(await sql`INSERT INTO ops_resources
      (project_id, layer, title, file_name, file_url, file_size, status, uploaded_by_name, agent_key, note)
      VALUES (${project.id}, 'artifact', ${title}, ${fname}, ${'/uploads/' + fname}, ${size}, 'approved',
        ${agent.name}, ${agent.agent_key}, ${'由 Agent 根据群内讨论自动生成'})
      RETURNING *`);
    await sql`UPDATE ops_projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    return row;
  }

  app.post('/api/ops-collab/projects/:id/messages', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok || !(await hasPerm(req, 'collab_ops.chat_send'))) return res.status(403).json({ error: '仅群成员可在该协同项目内发言' });
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '协同项目不存在' });
    if (project.status === 'archived') return res.status(400).json({ error: '该协同项目已归档，恢复后才能继续发言' });
    const content = String((req.body || {}).content || '').trim();
    if (!content) return res.status(400).json({ error: '消息不能为空' });
    if (content.length > 8000) return res.status(400).json({ error: '单条消息不能超过 8000 字' });
    await bootstrapProject(project);
    const members = await membersOf(project.id);
    const agents = await agentsOf(project.id);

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
    if (valid.some((m) => m.type === 'agent') && !(await hasPerm(req, 'collab_ops.chat_mention_agent'))) {
      return res.status(403).json({ error: '当前角色没有在运营对话中 @Agent 的权限' });
    }

    const userMessage = one(await sql`INSERT INTO ops_messages
      (project_id, sender_type, sender_user_id, sender_name, sender_role, content, mentions)
      VALUES (${project.id}, 'user', ${uid(req)}, ${req.user.full_name}, ${roleLabel(req.user.role)},
        ${content}, ${sql.json(valid)}) RETURNING *`);
    await sql`UPDATE ops_projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;

    const mentionedAgents = valid.filter((m) => m.type === 'agent').map((m) => agents.find((a) => a.agent_key === m.id)).filter(Boolean);
    const out = [userMessage];
    let artifact = null;
    if (mentionedAgents.length) {
      const wantsArtifact = /生成|产出|输出|整理成|出一份|清单|简报|报告|纪要/.test(content);
      if (wantsArtifact) artifact = await createArtifact(project, mentionedAgents[0]);
      for (const agent of mentionedAgents.slice(0, 2)) {
        const reply = await agentReply({ agent, project, artifact, content, user: req.user });
        out.push(one(await sql`INSERT INTO ops_messages
          (project_id, sender_type, sender_name, sender_role, agent_key, content)
          VALUES (${project.id}, 'agent', ${agent.name}, ${agent.role}, ${agent.agent_key}, ${reply}) RETURNING *`));
      }
      await sql`UPDATE ops_projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    }
    res.status(201).json({
      data: { messages: out.map((m) => ({ ...m, mentions: parseJson(m.mentions, []) })), artifact },
    });
  }));

  /* ------------------------------------------------------------ 资源池 */
  app.get('/api/ops-collab/projects/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    if (!access.ok) return res.status(403).json({ error: '仅群成员可查看资源池' });
    const project = await projectBase(req.params.id);
    const rows = await resourcesOf(req.params.id);
    const visible = [];
    for (const row of rows) {
      if (await resourceAllowed(project, req, row.layer, 'view')) visible.push(row);
    }
    res.json({
      data: visible,
      permissions: {
        can_upload: project && project.status !== 'archived' && (await hasPerm(req, 'collab_ops.res_upload_upload')),
      },
    });
  }));

  app.get('/api/ops-collab/resources/:id/preview', auth, wrap(async (req, res) => {
    const row = one(await sql`SELECT * FROM ops_resources WHERE id = ${req.params.id}`);
    if (!row) return res.status(404).json({ error: '资源不存在' });
    const access = await canAccess(row.project_id, req);
    if (!access.ok) return res.status(403).json({ error: '仅群成员可查看文件内容' });
    const project = await projectBase(row.project_id);
    if (!(await resourceAllowed(project, req, row.layer, 'view'))) return res.status(403).json({ error: '当前角色没有查看该类文档的权限' });
    const preview = previewUploadedFile(row.file_url, uploadDir);
    res.json({ data: { ...preview, title: row.title, resource_id: row.id, layer: row.layer } });
  }));

  app.post('/api/ops-collab/projects/:id/resources', auth, wrap(async (req, res) => {
    const access = await canAccess(req.params.id, req);
    const project = await projectBase(req.params.id);
    if (!project) return res.status(404).json({ error: '协同项目不存在' });
    if (!access.ok || !(await hasPerm(req, 'collab_ops.res_upload_upload'))) return res.status(403).json({ error: '当前角色没有上传运营资料的权限' });
    if (project.status === 'archived') return res.status(400).json({ error: '已归档的协同项目不能上传文件' });
    const b = req.body || {};
    if (!b.file_url || !b.file_name) return res.status(400).json({ error: '文件信息不完整' });
    const row = one(await sql`INSERT INTO ops_resources
      (project_id, layer, title, file_name, file_url, file_size, status, uploaded_by, uploaded_by_name, note)
      VALUES (${project.id}, 'upload', ${String(b.title || b.file_name).slice(0, 200)}, ${String(b.file_name)},
        ${String(b.file_url)}, ${Number(b.file_size || 0)}, 'approved', ${uid(req)}, ${req.user.full_name},
        ${'群成员上传到资源池'})
      RETURNING *`);
    await sql`UPDATE ops_projects SET last_active_at = now(), updated_at = now() WHERE id = ${project.id}`;
    res.status(201).json({ data: row });
  }));

  app.get('/api/ops-collab/agents', auth, (req, res) => res.json({ data: OPS_AGENT_CATALOG }));
}
