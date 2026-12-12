/* 相关记忆：按业务实体 + 资源池沉淀“铁律 / 必须要求 / 统一口径”。
   个人助理按话题隔离；项目 / 基金 / 运营协同按实体隔离，团队共享读取。
   修改、删除默认只对项目创建者或管理员开放，新增对有查看权的成员开放。 */

export const RELATED_MEMORY_POOLS = ['cloud', 'kb', 'project', 'fund', 'upload', 'archive', 'artifact'];
const MAX_CONTENT = 2000;
const MAX_CAPTURE = 8;

const RULE_RE = /(铁律|必须|不得|禁止|严禁|一律|统一|只能|务必|不允许|硬性要求|强制|规则|口径|要求)/;
const META_RE = /(相关记忆|进行记忆|记住本对话|记忆功能|新增记忆|编辑记忆|删除记忆)/;
const NOISE_RE = /^(好|好的|收到|可以|行|嗯|ok|OK|谢谢)[。.!！]?$/;

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export async function memoriesOf(sql, scope, ownerId) {
  return sql`
    SELECT m.id, m.scope, m.owner_id, m.pool, m.content, m.created_by,
      m.created_at, m.updated_at, u.full_name AS created_by_name
    FROM related_memories m
    LEFT JOIN oa_users u ON u.id = m.created_by
    WHERE m.scope = ${scope} AND m.owner_id = ${ownerId}
    ORDER BY m.created_at DESC`;
}

export function extractRuleLines(messages) {
  const out = [];
  const seen = new Set();
  for (const raw of messages || []) {
    const text = String(raw || '');
    for (const part of text.split(/[\n\r。；;]+/)) {
      const line = norm(part).replace(/^[-*•\d.、)）\s]+/, '');
      if (line.length < 6 || line.length > 240) continue;
      if (!RULE_RE.test(line) || META_RE.test(line) || NOISE_RE.test(line)) continue;
      const key = line.replace(/[，,、：:；;“”"'‘’（）()《》【】\[\]\s]/g, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(line);
    }
  }
  return out.slice(0, MAX_CAPTURE);
}

export function registerMemoryRoutes(app, { auth, wrap, sql, scope, basePath, resolve }) {
  const ctxOf = async (req) => {
    const ctx = await resolve(req);
    if (!ctx || !ctx.ownerId) return null;
    return ctx;
  };

  app.get(basePath, auth, wrap(async (req, res) => {
    const ctx = await ctxOf(req);
    if (!ctx || !ctx.canView) return res.status(403).json({ error: '无权查看相关记忆' });
    const memories = await memoriesOf(sql, scope, ctx.ownerId);
    res.json({
      data: {
        memories,
        can_create: Boolean(ctx.canCreate),
        can_manage: Boolean(ctx.canManage),
      },
    });
  }));

  app.post(basePath, auth, wrap(async (req, res) => {
    const ctx = await ctxOf(req);
    if (!ctx || !ctx.canCreate) return res.status(403).json({ error: '无权新增相关记忆' });
    const pool = String(req.body?.pool || 'cloud');
    const content = norm(req.body?.content);
    if (!RELATED_MEMORY_POOLS.includes(pool)) return res.status(400).json({ error: '资源池参数不正确' });
    if (!content) return res.status(400).json({ error: '请输入记忆内容' });
    if (content.length > MAX_CONTENT) return res.status(400).json({ error: `记忆内容不能超过 ${MAX_CONTENT} 字` });
    const [row] = await sql`
      INSERT INTO related_memories (scope, owner_id, pool, content, created_by)
      VALUES (${scope}, ${ctx.ownerId}, ${pool}, ${content}, ${req.user.id})
      RETURNING id`;
    const memories = await memoriesOf(sql, scope, ctx.ownerId);
    res.json({ data: { id: row.id, memories } });
  }));

  app.post(`${basePath}/capture`, auth, wrap(async (req, res) => {
    const ctx = await ctxOf(req);
    if (!ctx || !ctx.canCreate) return res.status(403).json({ error: '无权提取相关记忆' });
    const pool = String(req.body?.pool || 'cloud');
    if (!RELATED_MEMORY_POOLS.includes(pool)) return res.status(400).json({ error: '资源池参数不正确' });
    if (typeof ctx.messages !== 'function') return res.status(400).json({ error: '当前场景不支持自动提取' });

    const lines = extractRuleLines(await ctx.messages());
    const existing = new Set((await memoriesOf(sql, scope, ctx.ownerId)).map((m) => norm(m.content)));
    const fresh = lines.filter((line) => !existing.has(line));
    for (const content of fresh) {
      await sql`
        INSERT INTO related_memories (scope, owner_id, pool, content, created_by)
        VALUES (${scope}, ${ctx.ownerId}, ${pool}, ${content}, ${req.user.id})`;
    }
    const memories = await memoriesOf(sql, scope, ctx.ownerId);
    res.json({ data: { inserted: fresh.length, memories } });
  }));

  app.put(`${basePath}/:memoryId`, auth, wrap(async (req, res) => {
    const ctx = await ctxOf(req);
    if (!ctx || !ctx.canManage) return res.status(403).json({ error: '仅项目创建者可修改相关记忆' });
    const content = norm(req.body?.content);
    if (!content) return res.status(400).json({ error: '请输入记忆内容' });
    if (content.length > MAX_CONTENT) return res.status(400).json({ error: `记忆内容不能超过 ${MAX_CONTENT} 字` });
    const rows = await sql`
      UPDATE related_memories SET content = ${content}, updated_at = now()
      WHERE id = ${req.params.memoryId} AND scope = ${scope} AND owner_id = ${ctx.ownerId}
      RETURNING id`;
    if (!rows.length) return res.status(404).json({ error: '相关记忆不存在' });
    const memories = await memoriesOf(sql, scope, ctx.ownerId);
    res.json({ data: { memories } });
  }));

  app.delete(`${basePath}/:memoryId`, auth, wrap(async (req, res) => {
    const ctx = await ctxOf(req);
    if (!ctx || !ctx.canManage) return res.status(403).json({ error: '仅项目创建者可删除相关记忆' });
    const rows = await sql`
      DELETE FROM related_memories
      WHERE id = ${req.params.memoryId} AND scope = ${scope} AND owner_id = ${ctx.ownerId}
      RETURNING id`;
    if (!rows.length) return res.status(404).json({ error: '相关记忆不存在' });
    const memories = await memoriesOf(sql, scope, ctx.ownerId);
    res.json({ data: { memories } });
  }));
}
