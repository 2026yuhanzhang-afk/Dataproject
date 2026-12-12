const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LIMITS = {
  body: 5000,
  linkTitle: 300,
  linkId: 120,
  recipients: 100,
};

const cleanText = (v, max) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, max);

export default function registerMessages(app, { sql, auth, wrap, readUserProfiles }) {
  const profiles = () => {
    try { return readUserProfiles ? readUserProfiles() : {}; } catch { return {}; }
  };

  const allow = (key) => wrap(async (req, res, next) => {
    const perms = req.user && req.user.permissions;
    if (req.user && (req.user.role === 'super_admin' || (perms && perms[key] === true))) return next();
    return res.status(403).json({ error: '当前账号无消息中心操作权限' });
  });

  const publicUser = (u, p = profiles()) => ({
    id: u.id,
    full_name: u.full_name || u.username || '未命名账号',
    username: u.username || '',
    role: u.role || '',
    avatar: String((p[u.id] || {}).avatar || ''),
    status: u.status || 'active',
  });

  async function activeRecipients(req) {
    const rows = await sql`
      SELECT id, username, full_name, role, status
      FROM oa_users
      WHERE status = 'active' AND id <> ${req.user.id}
      ORDER BY full_name, username`;
    const p = profiles();
    return rows.map((u) => publicUser(u, p));
  }

  async function peerById(id) {
    const rows = await sql`SELECT id, username, full_name, role, status FROM oa_users WHERE id = ${id} LIMIT 1`;
    return rows[0] || null;
  }

  async function unreadCount(userId) {
    const rows = await sql`
      SELECT count(*)::int AS n
      FROM oa_chat_messages
      WHERE recipient_id = ${userId} AND read_at IS NULL`;
    return rows[0]?.n || 0;
  }

  function parseRecipients(raw) {
    const list = Array.isArray(raw) ? raw : [];
    const ids = [...new Set(list.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!ids.length) return { error: '请选择至少一名接收人' };
    if (ids.length > LIMITS.recipients) return { error: `一次最多选择 ${LIMITS.recipients} 名接收人` };
    if (ids.some((id) => !UUID_RE.test(id))) return { error: '接收人格式不正确' };
    return { ids };
  }

  async function sendMessages(req, res) {
    const b = req.body || {};
    const parsed = parseRecipients(b.recipient_ids || b.recipients || []);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const linkType = cleanText(b.link_type, 40);
    const linkId = cleanText(b.link_id, LIMITS.linkId);
    const linkTitle = cleanText(b.link_title, LIMITS.linkTitle);
    let body = cleanText(b.body || b.text, LIMITS.body);
    if (!body && linkType && linkId) body = `向你分享一条审批：${linkTitle || '审批'}`;
    if (!body) return res.status(400).json({ error: '请填写消息正文' });

    const users = await sql`
      SELECT id, full_name FROM oa_users
      WHERE status = 'active' AND id IN ${sql(parsed.ids)}`;
    if (users.length !== parsed.ids.length) {
      return res.status(400).json({ error: '接收人中包含不存在或已停用的账号' });
    }

    const created = [];
    for (const recipientId of parsed.ids) {
      const rows = await sql`
        INSERT INTO oa_chat_messages
          (sender_id, recipient_id, kind, body, link_type, link_id, link_title)
        VALUES
          (${req.user.id}, ${recipientId}, 'chat', ${body},
           ${linkType || null}, ${linkId || null}, ${linkTitle || null})
        RETURNING id, recipient_id, created_at`;
      created.push(rows[0]);
    }

    res.status(201).json({ data: { sent: created.length, messages: created } });
  }

  /* ---------------------------------------------------------- 活跃账号 */
  app.get('/api/messages/recipients', auth, allow('messages.view'), wrap(async (req, res) => {
    res.json({ data: await activeRecipients(req) });
  }));

  /* ---------------------------------------------------------- 未读总数 */
  app.get('/api/messages/unread-count', auth, allow('messages.view'), wrap(async (req, res) => {
    res.json({ data: { count: await unreadCount(req.user.id) } });
  }));

  /* ---------------------------------------------------------- 会话列表 */
  app.get('/api/messages/conversations', auth, allow('messages.view'), wrap(async (req, res) => {
    const me = req.user.id;
    const people = await sql`
      SELECT u.id, u.username, u.full_name, u.role, u.status,
             lm.id AS last_id, lm.body AS last_body, lm.created_at AS last_at, lm.sender_id AS last_sender_id,
             (SELECT count(*)::int FROM oa_chat_messages m
              WHERE m.kind = 'chat' AND m.recipient_id = ${me}
                AND m.sender_id = u.id AND m.read_at IS NULL) AS unread
      FROM oa_users u
      JOIN LATERAL (
        SELECT m.id, m.body, m.created_at, m.sender_id
        FROM oa_chat_messages m
        WHERE m.kind = 'chat'
          AND ((m.sender_id = ${me} AND m.recipient_id = u.id)
            OR (m.recipient_id = ${me} AND m.sender_id = u.id))
        ORDER BY m.created_at DESC
        LIMIT 1
      ) lm ON true
      WHERE u.id <> ${me}
      ORDER BY lm.created_at DESC`;

    const systemLast = await sql`
      SELECT body, created_at FROM oa_chat_messages
      WHERE recipient_id = ${me} AND kind = 'system'
      ORDER BY created_at DESC LIMIT 1`;
    const systemUnread = await sql`
      SELECT count(*)::int AS n FROM oa_chat_messages
      WHERE recipient_id = ${me} AND kind = 'system' AND read_at IS NULL`;

    const p = profiles();
    res.json({
      data: {
        system: {
          last_body: systemLast[0]?.body || '',
          last_at: systemLast[0]?.created_at || null,
          unread: systemUnread[0]?.n || 0,
        },
        people: people.map((u) => ({
          ...publicUser(u, p),
          last_body: u.last_body || '',
          last_at: u.last_at || null,
          last_sender_id: u.last_sender_id || null,
          unread: u.unread || 0,
        })),
        total_unread: await unreadCount(me),
      },
    });
  }));

  /* ---------------------------------------------------------- 系统通知 */
  app.get('/api/messages/system', auth, allow('messages.view'), wrap(async (req, res) => {
    const me = req.user.id;
    await sql`
      UPDATE oa_chat_messages SET read_at = now()
      WHERE recipient_id = ${me} AND kind = 'system' AND read_at IS NULL`;
    const rows = await sql`
      SELECT id, body, created_at, read_at
      FROM oa_chat_messages
      WHERE recipient_id = ${me} AND kind = 'system'
      ORDER BY created_at ASC
      LIMIT 500`;
    res.json({ data: { messages: rows } });
  }));

  /* ---------------------------------------------------------- 单人聊天记录 */
  app.get('/api/messages/chat/:userId', auth, allow('messages.view'), wrap(async (req, res) => {
    const me = req.user.id;
    const peerId = String(req.params.userId || '');
    if (!UUID_RE.test(peerId)) return res.status(404).json({ error: '会话对象不存在' });
    const peer = await peerById(peerId);
    if (!peer) return res.status(404).json({ error: '会话对象不存在' });

    await sql`
      UPDATE oa_chat_messages SET read_at = now()
      WHERE kind = 'chat' AND recipient_id = ${me} AND sender_id = ${peerId} AND read_at IS NULL`;

    const rows = await sql`
      SELECT id, sender_id, recipient_id, body, link_type, link_id, link_title, read_at, created_at
      FROM oa_chat_messages
      WHERE kind = 'chat'
        AND ((sender_id = ${me} AND recipient_id = ${peerId})
          OR (sender_id = ${peerId} AND recipient_id = ${me}))
      ORDER BY created_at ASC
      LIMIT 500`;

    res.json({
      data: {
        peer: publicUser(peer),
        messages: rows,
        me: req.user.id,
      },
    });
  }));

  /* ---------------------------------------------------------- 发送 / 分享 */
  app.post('/api/messages/send', auth, allow('messages.send'), wrap(sendMessages));
  app.post('/api/messages/share', auth, allow('messages.send'), wrap(sendMessages));

  /* ---------------------------------------------------------- 消息中心入口自检 */
  app.get('/api/messages/health', auth, allow('messages.view'), wrap(async (req, res) => {
    res.json({ ok: true, unread: await unreadCount(req.user.id) });
  }));
}

export { LIMITS };
