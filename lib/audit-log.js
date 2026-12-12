import { promisify } from 'node:util';

const SENSITIVE_KEYS = /password|passwd|pwd|secret|token|credential|otp/i;
const RESOURCE_LABELS = {
  auth: '登录认证', users: '账号', attendance: '考勤', leave: '请假', outside: '外出', trip: '出差',
  expense: '报销', seal: '用印', approvals: '审批', projects: '项目', companies: '公司', funds: '基金',
  'fund-transactions': '基金交易', 'weekly': '周报', 'project-votes': '投票', 'team-polls': '团队投票',
  'collab': '团队协同', 'company-entities': '报销主体', 'kb': '知识库', 'mail': '邮箱',
  'ai': 'AI 管理', 'ai-agents': 'Agent', 'ai-mcp': 'MCP', 'ai-skills': 'Skill', 'ai-tools': '工具箱',
  'frontier': '前沿追踪', 'scientists': '科学家', 'system': '系统设置', 'backups': '数据备份',
};

function firstPath(req) {
  const p = String(req.path || '').replace(/^\/api\//, '');
  return p.split('/')[0] || 'api';
}

function actionLabel(req) {
  const method = String(req.method || '').toUpperCase();
  const pathName = String(req.path || '');
  const map = [
    [/^\/api\/auth\/login$/, '登录系统'],
    [/^\/api\/expense\/claims$/, method === 'POST' ? '新建报销单' : '查看报销单'],
    [/^\/api\/expense\/claims\/[^/]+\/resubmit$/, '重新提交报销单'],
    [/^\/api\/expense\/claims\/[^/]+$/, method === 'PATCH' ? '修改报销单' : (method === 'DELETE' ? '删除报销单' : '查看报销单')],
    [/^\/api\/approvals\/[^/]+\/[^/]+\/withdraw$/, '撤回审批'],
    [/^\/api\/approvals\/[^/]+\/[^/]+\/(approve|reject)$/, method === 'POST' ? '处理审批' : '审批操作'],
    [/^\/api\/system\/backups\/[^/]+\/rollback$/, '回滚数据备份'],
    [/^\/api\/system\/backups\/[^/]+$/, method === 'DELETE' ? '删除数据备份' : '查看数据备份'],
    [/^\/api\/system\/backups\/config$/, '修改自动备份设置'],
    [/^\/api\/system\/backups$/, method === 'POST' ? '立即备份' : '查看数据备份'],
    [/^\/api\/upload$/, '上传附件'],
    [/^\/api\/frontier\/scan$/, '执行前沿扫描'],
    [/^\/api\/frontier\/sources/, '维护前沿扫描源'],
    [/^\/api\/frontier\/keywords/, '维护前沿关键词'],
  ];
  for (const [re, label] of map) if (re.test(pathName)) return label;
  const resource = firstPath(req);
  const resourceLabel = RESOURCE_LABELS[resource] || resource;
  const verb = method === 'POST' ? '新增' : method === 'PATCH' || method === 'PUT' ? '修改' : method === 'DELETE' ? '删除' : '操作';
  return `${verb}${resourceLabel}`;
}

function summarizeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '';
  const parts = [];
  const keep = ['title', 'name', 'full_name', 'remark', 'reason', 'destination', 'status', 'decision', 'action', 'amount', 'total_amount', 'copies', 'claim_type'];
  for (const key of keep) {
    if (body[key] == null || body[key] === '') continue;
    if (SENSITIVE_KEYS.test(key)) continue;
    let value = String(body[key]);
    if (value.length > 80) value = value.slice(0, 80) + '…';
    parts.push(`${key}=${value}`);
  }
  if (Array.isArray(body.items)) parts.push(`items=${body.items.length}`);
  if (Array.isArray(body.business_trip_ids)) parts.push(`trips=${body.business_trip_ids.length}`);
  if (body.username && !body.password) parts.push(`account=${String(body.username).slice(0, 40)}`);
  return parts.join(' · ');
}

export function writeOperationLog(sql, entry) {
  try {
    return sql`INSERT INTO operation_logs
      (created_at, actor_type, actor_id, actor_name, username, action, resource, detail, ip, status_code, duration_ms, runtime)
      VALUES (now(), ${entry.actor_type || 'user'}, ${entry.actor_id || null}, ${entry.actor_name || null},
        ${entry.username || null}, ${entry.action || '操作'}, ${entry.resource || null}, ${entry.detail || null},
        ${entry.ip || null}, ${entry.status_code == null ? null : Number(entry.status_code)},
        ${entry.duration_ms == null ? null : Number(entry.duration_ms)},
        ${entry.runtime || null})`
      .catch((e) => console.error('operation log', e.message));
  } catch (e) {
    console.error('operation log', e.message);
    return Promise.resolve();
  }
}

export default function registerAuditLog(app, { sql, auth, wrap }) {
  const superOnly = wrap(async (req, res, next) => {
    if (!req.user || req.user.role !== 'super_admin') return res.status(403).json({ error: '仅超级管理员可查看操作日志' });
    next();
  });

  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(String(req.method || '').toUpperCase())) return next();
    if (String(req.path || '') === '/operation-logs') return next();
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      if (!req.user) return;
      const agentName = String(req.headers['x-agent-name'] || req.headers['x-ai-agent'] || '').trim();
      const detailParts = [summarizeBody(req.body)].filter(Boolean);
      if (req.file && req.file.originalname) detailParts.push(`file=${String(req.file.originalname).slice(0, 120)}`);
      writeOperationLog(sql, {
        actor_type: agentName ? 'agent' : 'user',
        actor_id: req.user.id,
        actor_name: agentName || req.user.full_name,
        username: req.user.username,
        action: actionLabel(req),
        resource: `${req.method} ${String(req.path || '')}`,
        detail: detailParts.join(' · '),
        ip: String(req.ip || '').slice(0, 80),
        status_code: res.statusCode,
        duration_ms: Number((process.hrtime.bigint() - started) / 1000000n),
      });
    });
    next();
  });

  app.get('/api/operation-logs', auth, superOnly, wrap(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const size = Math.max(10, Math.min(100, Number(req.query.size) || 30));
    const q = String(req.query.q || '').trim();
    const actor = String(req.query.actor || '').trim();
    const offset = (page - 1) * size;
    const conds = [sql`created_at >= now() - interval '90 days'`];
    if (q) conds.push(sql`(action ILIKE ${'%' + q + '%'} OR detail ILIKE ${'%' + q + '%'} OR resource ILIKE ${'%' + q + '%'} OR actor_name ILIKE ${'%' + q + '%'})`);
    if (actor) conds.push(sql`actor_type = ${actor}`);
    const where = conds.reduce((left, right) => sql`${left} AND ${right}`);
    const rows = await sql`SELECT * FROM operation_logs WHERE ${where}
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
    const totalRows = await sql`SELECT count(*)::int AS c FROM operation_logs WHERE ${where}`;
    res.json({ data: rows, total: Number(totalRows[0]?.c || 0), page, size, retention_days: 90 });
  }));

  const cleanup = () => sql`DELETE FROM operation_logs WHERE created_at < now() - interval '90 days'`
    .catch((e) => console.error('operation log cleanup', e.message));
  setTimeout(cleanup, 30 * 1000).unref?.();
  setInterval(cleanup, 6 * 60 * 60 * 1000).unref?.();
}
