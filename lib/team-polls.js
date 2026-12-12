/* 团队协同 · 投票：发起、投票、查看实时结果 */

export default function registerTeamPolls(app, { sql, auth, wrap }) {
  const uid = (req) => req.user.id;
  const isSuper = (req) => req.user.role === 'super_admin';
  const one = (rows) => (rows && rows[0]) || null;

  const effectiveStatus = (poll) => {
    if (!poll) return 'closed';
    if (poll.status === 'closed') return 'closed';
    if (poll.closes_at && new Date(poll.closes_at).getTime() <= Date.now()) return 'closed';
    return 'active';
  };

  async function pollDetail(pollId, req) {
    const poll = one(await sql`
      SELECT p.id, p.title, p.description, p.mode, p.status, p.closes_at, p.created_by, p.created_at,
        u.full_name AS creator_name
      FROM team_polls p
      LEFT JOIN oa_users u ON u.id = p.created_by
      WHERE p.id = ${pollId}`);
    if (!poll) return null;
    const options = await sql`
      SELECT o.id, o.label, o.sort_order,
        (SELECT count(*)::int FROM team_poll_votes v WHERE v.option_id = o.id) AS votes,
        EXISTS (SELECT 1 FROM team_poll_votes v2 WHERE v2.option_id = o.id AND v2.user_id = ${uid(req)}) AS mine
      FROM team_poll_options o
      WHERE o.poll_id = ${pollId}
      ORDER BY o.sort_order, o.created_at`;
    const [stat] = await sql`
      SELECT count(DISTINCT user_id)::int AS voters, count(*)::int AS total_votes
      FROM team_poll_votes WHERE poll_id = ${pollId}`;
    const myVoteRows = await sql`
      SELECT option_id FROM team_poll_votes WHERE poll_id = ${pollId} AND user_id = ${uid(req)}`;
    return {
      ...poll,
      status: effectiveStatus(poll),
      voters: stat ? stat.voters : 0,
      total_votes: stat ? stat.total_votes : 0,
      my_votes: myVoteRows.map((x) => x.option_id),
      voted: myVoteRows.length > 0,
      can_close: isSuper(req) || poll.created_by === uid(req),
      options: (options || []).map((o) => ({ ...o, votes: Number(o.votes || 0) })),
    };
  }

  app.get('/api/team-polls', auth, wrap(async (req, res) => {
    const polls = await sql`
      SELECT p.id, p.title, p.description, p.mode, p.status, p.closes_at, p.created_by, p.created_at,
        u.full_name AS creator_name,
        (SELECT count(DISTINCT v.user_id)::int FROM team_poll_votes v WHERE v.poll_id = p.id) AS voters,
        EXISTS (SELECT 1 FROM team_poll_votes mv WHERE mv.poll_id = p.id AND mv.user_id = ${uid(req)}) AS voted
      FROM team_polls p
      LEFT JOIN oa_users u ON u.id = p.created_by
      ORDER BY CASE WHEN p.status = 'active' AND (p.closes_at IS NULL OR p.closes_at > now()) THEN 0 ELSE 1 END,
        p.created_at DESC`;
    const full = [];
    for (const p of polls) {
      const options = await sql`
        SELECT o.id, o.label, o.sort_order,
          (SELECT count(*)::int FROM team_poll_votes v WHERE v.option_id = o.id) AS votes,
          EXISTS (SELECT 1 FROM team_poll_votes v2 WHERE v2.option_id = o.id AND v2.user_id = ${uid(req)}) AS mine
        FROM team_poll_options o
        WHERE o.poll_id = ${p.id}
        ORDER BY o.sort_order, o.created_at`;
      full.push({
        ...p,
        status: effectiveStatus(p),
        voters: Number(p.voters || 0),
        voted: Boolean(p.voted),
        can_close: isSuper(req) || p.created_by === uid(req),
        options: (options || []).map((o) => ({ ...o, votes: Number(o.votes || 0) })),
      });
    }
    res.json({ data: full });
  }));

  app.post('/api/team-polls', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: '请填写投票主题' });
    const labels = (Array.isArray(b.options) ? b.options : [])
      .map((x) => String(x || '').trim())
      .filter(Boolean);
    if (labels.length < 2) return res.status(400).json({ error: '至少需要两个选项' });
    if (labels.length > 10) return res.status(400).json({ error: '最多支持 10 个选项' });
    const mode = b.mode === 'multi' ? 'multi' : 'single';
    let closesAt = null;
    if (b.closes_at) {
      const d = new Date(b.closes_at);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ error: '截止时间格式不正确' });
      if (d.getTime() <= Date.now()) return res.status(400).json({ error: '截止时间需晚于当前时间' });
      closesAt = d.toISOString();
    }
    const row = await sql.begin(async (tx) => {
      const polls = await tx`
        INSERT INTO team_polls (title, description, mode, status, closes_at, created_by)
        VALUES (${title}, ${String(b.description || '').trim() || null}, ${mode}, 'active', ${closesAt}, ${uid(req)})
        RETURNING *`;
      for (let i = 0; i < labels.length; i += 1) {
        await tx`INSERT INTO team_poll_options (poll_id, label, sort_order) VALUES (${polls[0].id}, ${labels[i]}, ${i})`;
      }
      return polls[0];
    });
    res.status(201).json({ data: await pollDetail(row.id, req) });
  }));

  app.post('/api/team-polls/:id/vote', auth, wrap(async (req, res) => {
    const poll = one(await sql`SELECT id, status, closes_at, mode FROM team_polls WHERE id = ${req.params.id}`);
    if (!poll) return res.status(404).json({ error: '投票不存在' });
    if (effectiveStatus(poll) !== 'active') return res.status(400).json({ error: '该投票已结束' });
    const optionIds = [...new Set((Array.isArray(req.body && req.body.option_ids) ? req.body.option_ids : [])
      .map((x) => String(x || '').trim()).filter(Boolean))];
    if (!optionIds.length) return res.status(400).json({ error: '请至少选择一个选项' });
    if (poll.mode !== 'multi' && optionIds.length > 1) return res.status(400).json({ error: '该投票为单选，只能选择一个选项' });
    const valid = await sql`SELECT id FROM team_poll_options WHERE poll_id = ${poll.id} AND id IN ${sql(optionIds)}`;
    if (valid.length !== optionIds.length) return res.status(400).json({ error: '包含无效的投票选项' });
    await sql.begin(async (tx) => {
      await tx`DELETE FROM team_poll_votes WHERE poll_id = ${poll.id} AND user_id = ${uid(req)}`;
      for (const optionId of optionIds) {
        await tx`INSERT INTO team_poll_votes (poll_id, option_id, user_id)
          VALUES (${poll.id}, ${optionId}, ${uid(req)})
          ON CONFLICT (poll_id, option_id, user_id) DO NOTHING`;
      }
    });
    res.json({ data: await pollDetail(poll.id, req) });
  }));

  app.patch('/api/team-polls/:id', auth, wrap(async (req, res) => {
    const poll = one(await sql`SELECT id, created_by, status FROM team_polls WHERE id = ${req.params.id}`);
    if (!poll) return res.status(404).json({ error: '投票不存在' });
    if (!isSuper(req) && poll.created_by !== uid(req)) return res.status(403).json({ error: '只有发起人可以结束投票' });
    const status = req.body && req.body.status;
    if (!['active', 'closed'].includes(status)) return res.status(400).json({ error: '状态无效' });
    await sql`UPDATE team_polls SET status = ${status} WHERE id = ${poll.id}`;
    res.json({ data: await pollDetail(poll.id, req) });
  }));
}
