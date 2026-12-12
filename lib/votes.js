/* 投资决策投票：项目 + 基金 + 投委名单，全员同步表决 */

import { validateFundCommittee } from './committee.js';

const VOTE_TYPES = ['立项投票', '投决投票', '退出投票'];
const DECISIONS = ['agree', 'oppose', 'abstain'];
const DECISION_LABELS = { agree: '同意', oppose: '反对', abstain: '弃权' };
const VOTE_STATUSES = ['pending', 'passed', 'rejected', 'closed'];
const STAGE_VOTE_FLOW = {
  '立项投票': { from: '储备', to: '尽调', timelineKey: 'initiation_at' },
  '投决投票': { from: '尽调', to: '协议', timelineKey: 'decision_at' },
};

const numOrNull = (v) => (v === '' || v == null ? null : Number(v));
const fmtNameList = (rows, key = 'full_name') => rows.map((x) => x[key]).filter(Boolean).join('、');
const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });

function tally(members) {
  const agree = members.filter((m) => m.decision === 'agree');
  const oppose = members.filter((m) => m.decision === 'oppose');
  const abstain = members.filter((m) => m.decision === 'abstain');
  const unvoted = members.filter((m) => !m.decision);
  return {
    agree, oppose, abstain, unvoted,
    counts: {
      agree: agree.length,
      oppose: oppose.length,
      abstain: abstain.length,
      unvoted: unvoted.length,
      total: members.length,
      voted: agree.length + oppose.length + abstain.length,
    },
  };
}

/**
 * 同一项目、同一类投票只允许一条有效流程：
 * - 有 pending：禁止重复提交；
 * - 有 passed：已通过，禁止重复发起；
 * - 最新 rejected 且未关闭：禁止发起，需先关闭上一轮；
 * - 最新 closed：允许重新发起。
 */
async function assertVoteCanStart(sql, projectId, voteType) {
  const rows = await sql`
    SELECT id, status, created_at FROM project_votes
    WHERE project_id = ${projectId} AND vote_type = ${voteType}
    ORDER BY created_at DESC, id DESC`;
  if (!rows.length) return;
  const latest = rows[0];
  if (latest.status === 'pending') throw conflict('该类投票已发起，正在等待投委表决，不能重复提交');
  if (latest.status === 'passed') throw conflict('该类投票已通过，不能重复发起');
  if (latest.status === 'rejected') throw conflict('上一轮投票未通过，请先关闭该投票后再重新发起');
  // closed：允许重新发起
}

export async function createVoteRecord(sql, {
  project, fundId, voteType, title, createdBy, createdByName,
  investment_amount, shares_acquired, pre_money_valuation,
  exit_price, shares_sold, exit_valuation,
}) {
  const fund = (await sql`SELECT id, name, committee FROM funds WHERE id = ${fundId} AND status = 'active'`)[0];
  if (!fund) throw Object.assign(new Error('关联基金不存在或已停用'), { statusCode: 404 });
  let committee;
  try {
    committee = await validateFundCommittee(sql, fund.committee);
  } catch (e) {
    if (e.statusCode) throw e;
    throw Object.assign(new Error(`基金「${fund.name}」投委名单不合法：${e.message}`), { statusCode: 400 });
  }
  await assertVoteCanStart(sql, project.id, voteType);
  const row = (await sql`INSERT INTO project_votes
    (project_id, fund_id, vote_type, title, status, created_by,
     investment_amount, shares_acquired, pre_money_valuation, exit_price, shares_sold, exit_valuation)
    VALUES (${project.id}, ${fund.id}, ${voteType}, ${title}, 'pending', ${createdBy},
      ${numOrNull(investment_amount)}, ${numOrNull(shares_acquired)}, ${numOrNull(pre_money_valuation)},
      ${numOrNull(exit_price)}, ${numOrNull(shares_sold)}, ${numOrNull(exit_valuation)})
    RETURNING *`)[0];
  for (let i = 0; i < committee.length; i += 1) {
    const m = committee[i];
    await sql`INSERT INTO project_vote_members (vote_id, user_id, full_name, role, sort_order)
      VALUES (${row.id}, ${m.user_id}, ${m.full_name}, ${m.role}, ${i})
      ON CONFLICT (vote_id, user_id) DO NOTHING`;
  }
  return row;
}

function decorate(vote, members, userId, isAdmin = false) {
  const t = tally(members);
  const mine = members.find((m) => m.user_id === userId) || null;
  const status = VOTE_STATUSES.includes(vote.status) ? vote.status : 'pending';
  const resultLabel = status === 'passed' ? '通过' : status === 'rejected' ? '未通过' : status === 'closed' ? '未通过 · 已关闭' : '待投票';
  return {
    ...vote,
    status,
    result_label: resultLabel,
    result_remark: vote.result_remark || null,
    committee: members,
    agree: t.agree,
    oppose: t.oppose,
    abstain: t.abstain,
    unvoted: t.unvoted,
    counts: t.counts,
    agree_names: fmtNameList(t.agree),
    oppose_names: fmtNameList(t.oppose),
    abstain_names: fmtNameList(t.abstain),
    unvoted_names: fmtNameList(t.unvoted),
    my_decision: mine ? mine.decision : null,
    my_membership: Boolean(mine),
    can_vote: Boolean(mine && !mine.decision && status === 'pending'),
    can_close: Boolean(status === 'rejected' && (isAdmin || String(vote.created_by) === String(userId))),
  };
}

async function advanceProjectAfterPass(sql, vote) {
  const flow = STAGE_VOTE_FLOW[vote.vote_type];
  if (!flow) return null;
  const project = (await sql`SELECT id, stage, pipeline, stage_timeline FROM projects WHERE id = ${vote.project_id}`)[0];
  if (!project || project.stage !== flow.from) return null;
  const updated = (await sql`UPDATE projects SET
    stage = ${flow.to}, pipeline = 'pre',
    stage_timeline = COALESCE(stage_timeline, '{}'::jsonb) || jsonb_build_object((${flow.timelineKey})::text, now()),
    last_active_at = now(), updated_at = now()
    WHERE id = ${project.id} RETURNING id, stage, pipeline`)[0];
  return updated || null;
}


export default function registerVotes(app, { sql, auth, wrap }) {
  const one = (rows) => (rows && rows[0]) || null;
  const uid = (req) => req.user.id;

  async function detailOf(id, req) {
    const vote = one(await sql`
      SELECT v.*, p.name AS project_name, p.stage AS project_stage, p.pipeline AS project_pipeline,
        f.name AS fund_name, f.short_name AS fund_short_name,
        u.full_name AS creator_name
      FROM project_votes v
      LEFT JOIN projects p ON p.id = v.project_id
      LEFT JOIN funds f ON f.id = v.fund_id
      LEFT JOIN oa_users u ON u.id = v.created_by
      WHERE v.id = ${id}`);
    if (!vote) return null;
    const members = await sql`
      SELECT user_id, full_name, role, sort_order, decision, voted_at
      FROM project_vote_members WHERE vote_id = ${id}
      ORDER BY sort_order, full_name`;
    return decorate(vote, members, uid(req), req.user.role === 'super_admin');
  }

  app.get('/api/project-votes', auth, wrap(async (req, res) => {
    const tab = req.query.tab === 'pending' ? 'pending' : 'initiated';
    const projectId = String(req.query.project_id || '').trim();
    const where = projectId
      ? sql`WHERE v.project_id = ${projectId}`
      : tab === 'pending'
        ? sql`WHERE v.status = 'pending' AND EXISTS (SELECT 1 FROM project_vote_members m WHERE m.vote_id = v.id AND m.user_id = ${uid(req)})`
        : sql`WHERE v.created_by = ${uid(req)}`;
    const votes = await sql`
      SELECT v.*, p.name AS project_name, p.stage AS project_stage, p.pipeline AS project_pipeline,
        f.name AS fund_name, f.short_name AS fund_short_name,
        u.full_name AS creator_name
      FROM project_votes v
      LEFT JOIN projects p ON p.id = v.project_id
      LEFT JOIN funds f ON f.id = v.fund_id
      LEFT JOIN oa_users u ON u.id = v.created_by
      ${where}
      ORDER BY CASE WHEN v.status = 'pending' THEN 0 ELSE 1 END, v.created_at DESC
      LIMIT 200`;
    const out = [];
    for (const v of votes) {
      const members = await sql`
        SELECT user_id, full_name, role, sort_order, decision, voted_at
        FROM project_vote_members WHERE vote_id = ${v.id}
        ORDER BY sort_order, full_name`;
      out.push(decorate(v, members, uid(req), req.user.role === 'super_admin'));
    }
    res.json({ data: out, tab, pending_count: out.filter((v) => v.status === 'pending' && v.can_vote).length });
  }));

  app.get('/api/project-votes/:id', auth, wrap(async (req, res) => {
    const row = await detailOf(req.params.id, req);
    if (!row) return res.status(404).json({ error: '投票不存在' });
    res.json({ data: row });
  }));

  app.post('/api/project-votes', auth, wrap(async (req, res) => {
    const b = req.body || {};
    const projectId = String(b.project_id || '').trim();
    const fundId = String(b.fund_id || '').trim();
    const voteType = String(b.vote_type || '').trim();
    if (!VOTE_TYPES.includes(voteType)) return res.status(400).json({ error: '投票类型无效' });
    if (!projectId) return res.status(400).json({ error: '请选择关联项目' });
    if (!fundId) return res.status(400).json({ error: '请选择关联基金' });
    const project = one(await sql`SELECT id, name, stage, pipeline, fund_id FROM projects WHERE id = ${projectId}`);
    if (!project) return res.status(404).json({ error: '关联项目不存在' });
    const fund = one(await sql`SELECT id, name FROM funds WHERE id = ${fundId} AND status = 'active'`);
    if (!fund) return res.status(404).json({ error: '关联基金不存在或已停用' });
    const flow = STAGE_VOTE_FLOW[voteType];
    if (flow) {
      if (project.stage !== flow.from) {
        return res.status(400).json({ error: `${voteType}只能在项目「${flow.from}」阶段发起，当前项目阶段为「${project.stage}」` });
      }
      if (!project.fund_id) {
        return res.status(400).json({ error: '项目尚未关联基金，请先在项目编辑中关联本只基金后再发起投票' });
      }
      if (String(project.fund_id) !== String(fundId)) {
        return res.status(400).json({ error: '立项 / 投决投票必须使用项目关联基金的投委名单' });
      }
    }
    for (const k of ['investment_amount', 'shares_acquired', 'pre_money_valuation', 'exit_price', 'shares_sold', 'exit_valuation']) {
      if (b[k] !== undefined && b[k] !== '' && b[k] != null && !Number.isFinite(Number(b[k]))) {
        return res.status(400).json({ error: '金额 / 股份 / 估值字段必须是数字' });
      }
    }
    if (voteType === '投决投票') {
      for (const k of ['investment_amount', 'shares_acquired', 'pre_money_valuation']) {
        if (!(Number(b[k]) > 0)) return res.status(400).json({ error: '投决投票需填写投资金额、获得股份数和投前估值' });
      }
    }
    if (voteType === '退出投票') {
      for (const k of ['exit_price', 'shares_sold', 'exit_valuation']) {
        if (!(Number(b[k]) > 0)) return res.status(400).json({ error: '退出投票需填写退出价格、卖出股份数和退出估值' });
      }
    }
    const title = String(b.title || '').trim() || `${project.name} · ${voteType}`;
    try {
      const vote = await sql.begin(async (tx) => {
        const record = await createVoteRecord(tx, {
          project, fundId, voteType, title, createdBy: uid(req), createdByName: req.user.full_name,
          investment_amount: b.investment_amount, shares_acquired: b.shares_acquired,
          pre_money_valuation: b.pre_money_valuation, exit_price: b.exit_price,
          shares_sold: b.shares_sold, exit_valuation: b.exit_valuation,
        });
        return record;
      });
      res.status(201).json({ data: await detailOf(vote.id, req) });
    } catch (e) {
      if (e.statusCode) return res.status(e.statusCode).json({ error: e.message });
      throw e;
    }
  }));

  app.post('/api/project-votes/:id/ballot', auth, wrap(async (req, res) => {
    const decision = String((req.body || {}).decision || '').trim();
    if (!DECISIONS.includes(decision)) return res.status(400).json({ error: '投票选项无效' });
    const vote = one(await sql`SELECT * FROM project_votes WHERE id = ${req.params.id}`);
    if (!vote) return res.status(404).json({ error: '投票不存在' });
    if (vote.status !== 'pending') return res.status(400).json({ error: '投票已结束' });
    const member = one(await sql`SELECT * FROM project_vote_members WHERE vote_id = ${vote.id} AND user_id = ${uid(req)}`);
    if (!member) return res.status(403).json({ error: '你不在本次投票的投委名单中' });
    if (member.decision) return res.status(400).json({ error: '你已投过票，不能重复提交' });
    const result = await sql.begin(async (tx) => {
      await tx`UPDATE project_vote_members SET decision = ${decision}, voted_at = now()
        WHERE vote_id = ${vote.id} AND user_id = ${uid(req)}`;
      const members = await tx`SELECT decision FROM project_vote_members WHERE vote_id = ${vote.id}`;
      const total = members.length;
      const agree = members.filter((m) => m.decision === 'agree').length;
      const oppose = members.filter((m) => m.decision === 'oppose').length;
      const abstain = members.filter((m) => m.decision === 'abstain').length;
      const allVoted = members.every((m) => Boolean(m.decision));
      let status = 'pending';
      let decidedAt = null;
      let remark = null;
      if (allVoted && total > 0) {
        status = agree > total / 2 ? 'passed' : 'rejected';
        decidedAt = new Date().toISOString();
        remark = `同意 ${agree} 票 / 反对 ${oppose} 票 / 弃权 ${abstain} 票，全体投委 ${total} 人`;
      }
      await tx`UPDATE project_votes SET status = ${status}, decided_at = ${decidedAt}, result_remark = ${remark}
        WHERE id = ${vote.id}`;
      const advanced = status === 'passed' ? await advanceProjectAfterPass(tx, vote) : null;
      return { status, remark, advanced };
    });
    const detail = await detailOf(vote.id, req);
    res.json({
      data: detail,
      stage_advanced: result.advanced || null,
      notify: result.status === 'passed'
        ? (result.advanced ? `投票已通过，项目已推进至「${result.advanced.stage}」` : '投票已通过')
        : result.status === 'rejected' ? '投票未通过，项目保持当前阶段' : '已记录你的投票',
    });
  }));

  app.post('/api/project-votes/:id/close', auth, wrap(async (req, res) => {
    const vote = one(await sql`SELECT * FROM project_votes WHERE id = ${req.params.id}`);
    if (!vote) return res.status(404).json({ error: '投票不存在' });
    if (vote.status !== 'rejected') {
      return res.status(400).json({ error: vote.status === 'closed' ? '该投票已关闭' : '只有未通过的投票可以关闭' });
    }
    if (req.user.role !== 'super_admin' && String(vote.created_by) !== String(uid(req))) {
      return res.status(403).json({ error: '只有发起人或管理员可以关闭该投票' });
    }
    await sql`UPDATE project_votes SET status = 'closed', closed_at = now(), closed_by = ${uid(req)}
      WHERE id = ${vote.id}`;
    res.json({ data: await detailOf(vote.id, req), notify: '投票已关闭，可重新发起该类投票' });
  }));
}
