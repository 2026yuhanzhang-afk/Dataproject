// 基金交易记录：新增直接生效；修改/删除生成审批请求，合伙人 → 财务出纳通过后生效
import { emitEvent } from './event-listener.js';

const TRADE_TYPES = {
  '原始股': -1,
  '增资': -1,
  '受让老股': -1,
  '并购': -1,
  '转让老股': 1,
  '回购': 1,
  '二级市场卖出': 1,
  '清算': 1,
};
const WRITE_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin', 'finance_cashier'];

const n = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;

function normalizeTransaction(body) {
  const b = body || {};
  let amount = Math.abs(n(b.amount) || 0);
  let price = n(b.transaction_price);
  let shares = n(b.shares);
  if (price != null && price <= 0) price = null;
  if (shares != null && shares <= 0) shares = null;
  if (!amount && price && shares) amount = price * shares * 10000;
  if (amount && price && shares == null) shares = amount / price / 10000;
  if (amount && shares && price == null) price = amount / (shares * 10000);
  if (!amount || !price || !shares) throw new Error('交易金额、交易价格、交易股份数需填写任意两项');
  const factor = TRADE_TYPES[b.trade_type];
  if (factor == null) throw new Error('交易类型无效');
  const signedAmount = r2(factor < 0 ? -Math.abs(amount) : Math.abs(amount));
  return {
    fund_id: b.fund_id,
    project_id: b.project_id,
    trade_type: b.trade_type,
    amount: signedAmount,
    transaction_price: r4(price),
    shares: r4(shares),
    trade_date: b.trade_date || null,
    note: b.note || null,
  };
}

function ensureWriteRole(req, res) {
  if (!WRITE_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: '当前账号无权维护基金交易记录' });
    return false;
  }
  return true;
}

export async function applyFundTransactionChange(sql, requestId, approverId) {
  const reqRow = (await sql`SELECT * FROM fund_transaction_requests WHERE id = ${requestId}`)[0];
  if (!reqRow || reqRow.status !== 'approved') return false;
  if (reqRow.action === 'delete') {
    if (reqRow.transaction_id) await sql`DELETE FROM fund_transactions WHERE id = ${reqRow.transaction_id}`;
  } else if (reqRow.action === 'edit' && reqRow.transaction_id) {
    const raw = reqRow.payload || {};
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    await sql`UPDATE fund_transactions SET
      fund_id = ${p.fund_id}, project_id = ${p.project_id}, trade_type = ${p.trade_type},
      amount = ${p.amount}, transaction_price = ${p.transaction_price}, shares = ${p.shares},
      trade_date = ${p.trade_date}, note = ${p.note || null},
      updated_by = ${approverId || null}, updated_at = now()
      WHERE id = ${reqRow.transaction_id}`;
  }
  await sql`UPDATE fund_transaction_requests SET applied_at = now(),
    approver_id = coalesce(${approverId || null}, approver_id) WHERE id = ${requestId}`;
  return true;
}

export default function registerFundTransactions(app, { sql, auth, wrap, startApproval }) {
  const baseSelect = sql`
    SELECT t.*, f.name AS fund_name, f.short_name AS fund_short,
      p.name AS project_name, c.short_name AS project_short, c.full_name AS company_name,
      cu.full_name AS created_by_name, uu.full_name AS updated_by_name
    FROM fund_transactions t
    JOIN funds f ON f.id = t.fund_id
    JOIN projects p ON p.id = t.project_id
    JOIN companies c ON c.id = p.company_id
    LEFT JOIN oa_users cu ON cu.id = t.created_by
    LEFT JOIN oa_users uu ON uu.id = t.updated_by`;

  app.get('/api/fund-transactions', auth, wrap(async (req, res) => {
    const fundId = req.query.fund_id;
    const rows = fundId
      ? await sql`${baseSelect} WHERE t.fund_id = ${fundId} ORDER BY t.trade_date DESC, t.created_at DESC`
      : await sql`${baseSelect} ORDER BY t.trade_date DESC, t.created_at DESC`;
    const pending = await sql`SELECT DISTINCT ON (transaction_id) transaction_id, id, action, status, created_at
      FROM fund_transaction_requests WHERE status = 'pending'
      ORDER BY transaction_id, created_at DESC`;
    res.json({ data: rows.map((r) => ({
      ...r,
      pending_request: pending.find((x) => x.transaction_id === r.id) || null,
    })) });
  }));

  app.get('/api/fund-transactions/:id', auth, wrap(async (req, res) => {
    const row = (await sql`${baseSelect} WHERE t.id = ${req.params.id}`)[0];
    if (!row) return res.status(404).json({ error: '交易记录不存在' });
    const requests = await sql`SELECT r.*, u.full_name AS user_name, a.full_name AS approver_name
      FROM fund_transaction_requests r
      LEFT JOIN oa_users u ON u.id = r.user_id
      LEFT JOIN oa_users a ON a.id = r.approver_id
      WHERE r.transaction_id = ${req.params.id}
      ORDER BY r.created_at DESC`;
    res.json({ data: { ...row, requests } });
  }));

  app.post('/api/fund-transactions', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    let p;
    try { p = normalizeTransaction(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
    if (!p.fund_id || !p.project_id || !p.trade_date) return res.status(400).json({ error: '出资基金、投资主体和交易日期必填' });
    const fund = (await sql`SELECT id FROM funds WHERE id = ${p.fund_id} AND status = 'active'`)[0];
    const project = (await sql`SELECT id FROM projects WHERE id = ${p.project_id}`)[0];
    if (!fund || !project) return res.status(400).json({ error: '基金或投资主体不存在' });
    const row = (await sql`INSERT INTO fund_transactions
      (fund_id, project_id, trade_type, amount, transaction_price, shares, trade_date, note, created_by, updated_by)
      VALUES (${p.fund_id}, ${p.project_id}, ${p.trade_type}, ${p.amount}, ${p.transaction_price}, ${p.shares},
        ${p.trade_date}, ${p.note}, ${req.user.id}, ${req.user.id})
      RETURNING *`)[0];
    emitEvent('fund.transaction.created', {
      action: 'created',
      id: row.id,
      fund_id: row.fund_id,
      project_id: row.project_id,
      trade_type: row.trade_type,
      amount: row.amount,
      trade_date: row.trade_date,
    }, 'fund').catch((err) => console.error('fund transaction event', err.message));
    res.status(201).json({ data: row });
  }));

  async function createChangeRequest(req, res, action, payload) {
    if (!ensureWriteRole(req, res)) return;
    const tx = (await sql`SELECT * FROM fund_transactions WHERE id = ${req.params.id}`)[0];
    if (!tx) return res.status(404).json({ error: '交易记录不存在' });
    const pending = await sql`SELECT id FROM fund_transaction_requests
      WHERE transaction_id = ${req.params.id} AND status = 'pending'`;
    if (pending.length) return res.status(409).json({ error: '该交易已有待审批变更，请审批完成后再操作' });
    const request = (await sql`INSERT INTO fund_transaction_requests
      (transaction_id, action, payload, status, user_id)
      VALUES (${req.params.id}, ${action}, ${sql.json(payload)}, 'pending', ${req.user.id})
      RETURNING *`)[0];
    const started = await startApproval('fund_transaction_change', request.id, [], req.user.id);
    if (!started.ok) {
      await sql`DELETE FROM fund_transaction_requests WHERE id = ${request.id}`;
      return res.status(400).json({ error: started.error || '审批流启动失败' });
    }
    res.status(202).json({ data: request, message: '变更已提交审批，审批通过后生效' });
  }

  app.patch('/api/fund-transactions/:id', auth, wrap(async (req, res) => {
    let p;
    try { p = normalizeTransaction(req.body); } catch (e) { return res.status(400).json({ error: e.message }); }
    if (!p.fund_id || !p.project_id || !p.trade_date) return res.status(400).json({ error: '出资基金、投资主体和交易日期必填' });
    await createChangeRequest(req, res, 'edit', p);
  }));

  app.delete('/api/fund-transactions/:id', auth, wrap(async (req, res) => {
    await createChangeRequest(req, res, 'delete', {});
  }));
}
