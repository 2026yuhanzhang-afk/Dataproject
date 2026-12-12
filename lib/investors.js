// 投资人管理：GP / LP / 员工跟投主数据 + 基金认缴持仓 + 出资、分配流水
import { computeFundLedgers, recomputeFunds, reconciliationSummary } from './fund-ledger.js';

const INVESTOR_TYPES = ['GP', '高净值个人', '家族办公室', '上市公司', '母基金', '政府引导基金', '产业资本', '私募基金', '校友基金', '员工跟投', '其他机构'];
const FLOW_TYPES = {
  contribution: '出资',
  distribution: '分配',
};
// 分配类型：按私募基金瀑布分配（Waterfall）常见环节划分
const DISTRIBUTION_TYPES = ['本金返还', '门槛收益', '追补分配', '业绩报酬', '剩余收益分配', '费用返还', '其他'];
const WRITE_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin', 'finance_cashier'];
const ACTIVE_STATUS = ['active', 'inactive'];

const n = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const r4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const text = (v) => {
  const s = String(v == null ? '' : v).trim();
  return s || null;
};
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

function dateOnly(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v == null ? '' : v).trim().slice(0, 10);
}

function ensureWriteRole(req, res) {
  if (!WRITE_ROLES.includes(req.user.role)) {
    res.status(403).json({ error: '当前账号无权维护投资人信息与出资分配记录' });
    return false;
  }
  return true;
}

function normalizeInvestor(body) {
  const b = body || {};
  const name = text(b.name);
  const investor_type = text(b.investor_type) || '其他机构';
  if (!INVESTOR_TYPES.includes(investor_type)) throw bad('投资人类型无效');
  if (!name && investor_type !== '员工跟投') throw bad('投资人名称必填');
  const status = text(b.status) || 'active';
  if (!ACTIVE_STATUS.includes(status)) throw bad('投资人状态无效');
  const aum = n(b.aum);
  if (aum != null && aum < 0) throw bad('可投资产规模不能为负数');
  return {
    name: name || '',
    investor_type,
    avatar_url: text(b.avatar_url),
    contact_name: text(b.contact_name),
    phone: text(b.phone),
    email: text(b.email),
    region: text(b.region),
    tax_no: text(b.tax_no),
    aum: aum == null ? null : r2(aum),
    status,
    notes: text(b.notes),
    user_id: text(b.user_id),
  };
}

function normalizeFlow(body) {
  const b = body || {};
  const flow_type = text(b.flow_type);
  if (!FLOW_TYPES[flow_type]) throw bad('流水类型无效');
  const amount = n(b.amount);
  if (amount == null || amount <= 0) throw bad('金额必须大于 0');
  const trade_date = dateOnly(b.trade_date);
  if (!isDate(trade_date)) throw bad('交易日期格式应为 YYYY-MM-DD');
  if (!text(b.investor_id)) throw bad('请选择投资人');
  if (!text(b.fund_id)) throw bad('请选择基金');
  let distribution_type = null;
  if (flow_type === 'distribution') {
    distribution_type = text(b.distribution_type) || '本金返还';
    if (!DISTRIBUTION_TYPES.includes(distribution_type)) throw bad('分配类型无效');
  }
  return {
    investor_id: text(b.investor_id),
    fund_id: text(b.fund_id),
    flow_type,
    distribution_type,
    amount: r2(amount),
    trade_date,
    note: text(b.note),
  };
}

function decorateFlow(row) {
  return {
    ...row,
    flow_type_label: FLOW_TYPES[row.flow_type] || row.flow_type,
    distribution_type_label: row.distribution_type || null,
  };
}

async function resolveEmployee(sql, body, current = null) {
  const type = text(body.investor_type) || '其他机构';
  if (type !== '员工跟投') return { user_id: null, employee: null };
  const uid = text(body.user_id) || current?.user_id || null;
  if (!uid) throw bad('员工跟投必须选择账号中的员工');
  const user = (await sql`
    SELECT id, username, full_name, role, status, department
    FROM oa_users WHERE id = ${uid}`)[0];
  if (!user) throw bad('员工账号不存在');
  if (user.role === 'super_admin') throw bad('超级管理员不能作为员工跟投');
  return { user_id: user.id, employee: user };
}

async function ensureFlowMatchesPosition(sql, flow, current = null) {
  const pos = (await sql`
    SELECT committed_amount FROM fund_investor_positions
    WHERE fund_id = ${flow.fund_id} AND investor_id = ${flow.investor_id}`)[0];
  if (!pos) throw bad('该投资人在该基金下没有认缴持仓，请先维护基金持仓');
  if (flow.flow_type === 'contribution') {
    const excludeId = current && current.flow_type === 'contribution'
      && current.fund_id === flow.fund_id && current.investor_id === flow.investor_id
      ? current.id : null;
    const rows = await sql`
      SELECT COALESCE(SUM(amount), 0)::numeric AS amount
      FROM investor_cashflows
      WHERE fund_id = ${flow.fund_id} AND investor_id = ${flow.investor_id}
        AND flow_type = 'contribution'
        AND (${excludeId}::uuid IS NULL OR id <> ${excludeId})`;
    const paid = Number(rows[0]?.amount || 0);
    if (paid + flow.amount > Number(pos.committed_amount) + 0.01) {
      throw bad(`本次出资超过该投资人在该基金的认缴余额（已出资 ${(paid / 1e4).toFixed(2)} 万，认缴 ${(Number(pos.committed_amount) / 1e4).toFixed(2)} 万）`);
    }
  }
  if (flow.flow_type === 'distribution') {
    const ledgers = await computeFundLedgers(sql);
    const ledger = ledgers.find((x) => x.fund_id === flow.fund_id);
    if (!ledger) throw bad('基金不存在');
    const currentSame = current && current.flow_type === 'distribution' && current.fund_id === flow.fund_id ? Number(current.amount) : 0;
    if (ledger.distribution_amount - currentSame + flow.amount > ledger.exit_proceeds + 0.01) {
      throw bad(`分配金额超过基金已实现项目退出回款（可分配 ${(ledger.exit_proceeds / 1e4).toFixed(2)} 万）`);
    }
  }
}

function investorMetrics(row, positions, flows, ledgers) {
  const pos = positions.filter((p) => p.investor_id === row.id);
  const flowRows = flows.filter((f) => f.investor_id === row.id);
  const committed = r2(pos.reduce((s, p) => s + Number(p.committed_amount || 0), 0));
  const contributed = r2(flowRows.filter((f) => f.flow_type === 'contribution').reduce((s, f) => s + Number(f.amount || 0), 0));
  const distributed = r2(flowRows.filter((f) => f.flow_type === 'distribution').reduce((s, f) => s + Number(f.amount || 0), 0));
  const residual = r2(pos.reduce((s, p) => {
    const ledger = ledgers.find((l) => l.fund_id === p.fund_id);
    return s + (ledger ? ledger.nav * Number(p.share || 0) / 100 : 0);
  }, 0));
  const totalValue = r2(residual + distributed);
  const gain = r2(totalValue - contributed);
  const fundIds = new Set(pos.map((p) => p.fund_id));
  const paidRate = committed > 0 ? r2(contributed / committed * 100) : 0;
  const tvpi = contributed > 0 ? r4(totalValue / contributed) : 0;
  return {
    ...row,
    fund_count: fundIds.size,
    position_count: pos.length,
    committed_amount: committed,
    contributed_amount: contributed,
    distributed_amount: distributed,
    residual_value: residual,
    total_value: totalValue,
    gain,
    unpaid_commitment: r2(committed - contributed),
    paid_rate: paidRate,
    tvpi,
  };
}

export default function registerInvestors(app, { sql, auth, wrap }) {
  app.get('/api/investor-employees', auth, wrap(async (req, res) => {
    const rows = await sql`
      SELECT id, username, full_name, role, status, department
      FROM oa_users
      WHERE role <> 'super_admin'
      ORDER BY (status = 'active') DESC, full_name, username`;
    res.json({
      data: rows.map((u) => ({
        ...u,
        status_label: u.status === 'disabled' ? '已停用' : '在职',
        selectable: true,
      })),
    });
  }));

  app.get('/api/investors', auth, wrap(async (req, res) => {
    const rows = await sql`
      SELECT i.id, i.name, i.investor_type, i.avatar_url, i.contact_name, i.phone, i.email, i.region,
             i.tax_no, i.aum, i.status, i.notes, i.user_id, i.created_at, i.updated_at,
             u.username AS employee_username, u.status AS employee_status, u.role AS employee_role
      FROM investors i
      LEFT JOIN oa_users u ON u.id = i.user_id
      ORDER BY (i.investor_type = 'GP') DESC, i.created_at DESC, i.name`;
    const positions = await sql`
      SELECT p.investor_id, p.fund_id, p.role, p.committed_amount, p.share
      FROM fund_investor_positions p`;
    const flows = await sql`
      SELECT investor_id, fund_id, flow_type, amount, trade_date
      FROM investor_cashflows`;
    const ledgers = await computeFundLedgers(sql);
    const data = rows.map((row) => investorMetrics(row, positions, flows, ledgers));
    const summary = data.reduce((s, x) => {
      s.total += 1;
      s.active += x.status === 'active' ? 1 : 0;
      s.gp += x.investor_type === 'GP' ? 1 : 0;
      s.employee += x.investor_type === '员工跟投' ? 1 : 0;
      s.committed += Number(x.committed_amount || 0);
      s.contributed += Number(x.contributed_amount || 0);
      s.distributed += Number(x.distributed_amount || 0);
      s.residual += Number(x.residual_value || 0);
      s.total_value += Number(x.total_value || 0);
      return s;
    }, { total: 0, active: 0, gp: 0, employee: 0, committed: 0, contributed: 0, distributed: 0, residual: 0, total_value: 0 });
    summary.committed = r2(summary.committed);
    summary.contributed = r2(summary.contributed);
    summary.distributed = r2(summary.distributed);
    summary.residual = r2(summary.residual);
    summary.total_value = r2(summary.total_value);
    summary.unpaid_commitment = r2(summary.committed - summary.contributed);
    summary.paid_rate = summary.committed > 0 ? r2(summary.contributed / summary.committed * 100) : 0;
    summary.gain = r2(summary.total_value - summary.contributed);
    summary.net = r2(summary.distributed + summary.residual - summary.contributed);
    res.json({
      data,
      summary,
      types: INVESTOR_TYPES,
      flow_types: FLOW_TYPES,
      reconciliation: reconciliationSummary(ledgers),
    });
  }));

  app.get('/api/investors/:id', auth, wrap(async (req, res) => {
    const inv = (await sql`
      SELECT i.*, u.username AS employee_username, u.status AS employee_status, u.role AS employee_role
      FROM investors i LEFT JOIN oa_users u ON u.id = i.user_id
      WHERE i.id = ${req.params.id}`)[0];
    if (!inv) return res.status(404).json({ error: '投资人不存在' });
    const ledgers = await computeFundLedgers(sql);
    const posRows = await sql`
      SELECT p.fund_id, p.role, p.committed_amount, p.share,
             f.name AS fund_name, f.short_name AS fund_short, f.lifecycle_stage
      FROM fund_investor_positions p
      JOIN funds f ON f.id = p.fund_id
      WHERE p.investor_id = ${req.params.id}
      ORDER BY (p.role = 'GP') DESC, f.establishment_date`;
    const flowAgg = await sql`
      SELECT fund_id, flow_type, COALESCE(SUM(amount), 0)::numeric AS amount, MAX(trade_date) AS last_trade_date
      FROM investor_cashflows
      WHERE investor_id = ${req.params.id}
      GROUP BY fund_id, flow_type`;
    const flows = await sql`
      SELECT cf.*, f.name AS fund_name, f.short_name AS fund_short
      FROM investor_cashflows cf
      JOIN funds f ON f.id = cf.fund_id
      WHERE cf.investor_id = ${req.params.id}
      ORDER BY cf.trade_date DESC, cf.created_at DESC
      LIMIT 100`;
    const fundMap = new Map();
    for (const p of posRows) {
      fundMap.set(p.fund_id, {
        fund_id: p.fund_id,
        fund_name: p.fund_name,
        fund_short: p.fund_short,
        lifecycle_stage: p.lifecycle_stage,
        role: p.role,
        share: r4(Number(p.share || 0)),
        committed_amount: r2(Number(p.committed_amount || 0)),
        contributed_amount: 0,
        distributed_amount: 0,
        last_trade_date: null,
      });
    }
    for (const f of flowAgg) {
      if (!fundMap.has(f.fund_id)) {
        const fund = (await sql`SELECT name, short_name, lifecycle_stage FROM funds WHERE id = ${f.fund_id}`)[0];
        if (!fund) continue;
        fundMap.set(f.fund_id, {
          fund_id: f.fund_id, fund_name: fund.name, fund_short: fund.short_name,
          lifecycle_stage: fund.lifecycle_stage, role: 'LP', share: 0,
          committed_amount: 0, contributed_amount: 0, distributed_amount: 0, last_trade_date: null,
        });
      }
      const item = fundMap.get(f.fund_id);
      if (f.flow_type === 'contribution') item.contributed_amount = r2(Number(f.amount || 0));
      if (f.flow_type === 'distribution') item.distributed_amount = r2(Number(f.amount || 0));
      if (f.last_trade_date) item.last_trade_date = dateOnly(f.last_trade_date);
    }
    const funds = [...fundMap.values()].map((item) => {
      const ledger = ledgers.find((l) => l.fund_id === item.fund_id);
      const fundNav = ledger ? ledger.nav : 0;
      const residual = r2(fundNav * item.share / 100);
      const total = r2(residual + item.distributed_amount);
      return {
        ...item,
        unpaid_commitment: r2(item.committed_amount - item.contributed_amount),
        paid_rate: item.committed_amount > 0 ? r2(item.contributed_amount / item.committed_amount * 100) : 0,
        fund_nav: fundNav,
        fund_total_value: ledger ? ledger.total_value : 0,
        fund_tvpi: ledger ? ledger.tvpi : 0,
        fund_dpi: ledger ? ledger.dpi : 0,
        fund_gain: ledger ? ledger.gain : 0,
        residual_value: residual,
        total_value: total,
        gain: r2(total - item.contributed_amount),
        ok: ledger ? ledger.ok : true,
      };
    });
    const committed = r2(funds.reduce((s, x) => s + x.committed_amount, 0));
    const contributed = r2(funds.reduce((s, x) => s + x.contributed_amount, 0));
    const distributed = r2(funds.reduce((s, x) => s + x.distributed_amount, 0));
    const residual = r2(funds.reduce((s, x) => s + x.residual_value, 0));
    const totalValue = r2(residual + distributed);
    const summary = {
      fund_count: funds.length,
      committed_amount: committed,
      contributed_amount: contributed,
      distributed_amount: distributed,
      residual_value: residual,
      total_value: totalValue,
      gain: r2(totalValue - contributed),
      unpaid_commitment: r2(committed - contributed),
      paid_rate: committed > 0 ? r2(contributed / committed * 100) : 0,
      tvpi: contributed > 0 ? r4(totalValue / contributed) : 0,
    };
    res.json({
      data: inv,
      funds,
      summary,
      flows: flows.map(decorateFlow),
      reconciliation: reconciliationSummary(ledgers),
    });
  }));

  app.get('/api/fund-reconciliation', auth, wrap(async (req, res) => {
    const ledgers = await computeFundLedgers(sql);
    res.json({ data: ledgers, summary: reconciliationSummary(ledgers) });
  }));

  app.post('/api/investors', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const v = normalizeInvestor(req.body);
    if (v.investor_type === '员工跟投') {
      const employee = await resolveEmployee(sql, req.body);
      v.user_id = employee.user_id;
      v.name = employee.employee.full_name;
    } else {
      v.user_id = null;
    }
    const dup = await sql`SELECT 1 FROM investors WHERE lower(name) = lower(${v.name})`;
    if (dup.length) return res.status(409).json({ error: '同名投资人已存在' });
    const row = (await sql`
      INSERT INTO investors (name, investor_type, avatar_url, contact_name, phone, email, region, tax_no, aum, status, notes, user_id, created_by)
      VALUES (${v.name}, ${v.investor_type}, ${v.avatar_url}, ${v.contact_name}, ${v.phone}, ${v.email}, ${v.region},
        ${v.tax_no}, ${v.aum}, ${v.status}, ${v.notes}, ${v.user_id}, ${req.user.id})
      RETURNING *`)[0];
    res.status(201).json({ data: row });
  }));

  app.patch('/api/investors/:id', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const cur = (await sql`SELECT * FROM investors WHERE id = ${req.params.id}`)[0];
    if (!cur) return res.status(404).json({ error: '投资人不存在' });
    const merged = { ...cur, ...(req.body || {}) };
    const v = normalizeInvestor(merged);
    if (v.investor_type === '员工跟投') {
      const employee = await resolveEmployee(sql, merged, cur);
      v.user_id = employee.user_id;
      v.name = employee.employee.full_name;
    } else {
      v.user_id = null;
    }
    const dup = await sql`SELECT 1 FROM investors WHERE lower(name) = lower(${v.name}) AND id <> ${req.params.id}`;
    if (dup.length) return res.status(409).json({ error: '同名投资人已存在' });
    const row = (await sql`
      UPDATE investors SET name = ${v.name}, investor_type = ${v.investor_type}, avatar_url = ${v.avatar_url}, contact_name = ${v.contact_name},
        phone = ${v.phone}, email = ${v.email}, region = ${v.region}, tax_no = ${v.tax_no}, aum = ${v.aum},
        status = ${v.status}, notes = ${v.notes}, user_id = ${v.user_id}, updated_at = now()
      WHERE id = ${req.params.id} RETURNING *`)[0];
    res.json({ data: row });
  }));

  app.delete('/api/investors/:id', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const cur = (await sql`SELECT id, name FROM investors WHERE id = ${req.params.id}`)[0];
    if (!cur) return res.status(404).json({ error: '投资人不存在' });
    const [pos] = await sql`SELECT count(*)::int AS n FROM fund_investor_positions WHERE investor_id = ${req.params.id}`;
    const [flow] = await sql`SELECT count(*)::int AS n FROM investor_cashflows WHERE investor_id = ${req.params.id}`;
    if (pos.n || flow.n) {
      return res.status(400).json({ error: `该投资人已有 ${pos.n} 条基金认缴、${flow.n} 条资金流水，不能删除；请先处理关联数据` });
    }
    await sql`DELETE FROM investors WHERE id = ${req.params.id}`;
    res.json({ ok: true });
  }));

  app.get('/api/investor-cashflows', auth, wrap(async (req, res) => {
    const q = req.query || {};
    const flowType = text(q.flow_type);
    const fundId = text(q.fund_id);
    const investorId = text(q.investor_id);
    const from = isDate(q.from) ? q.from : null;
    const to = isDate(q.to) ? q.to : null;
    if (flowType && !FLOW_TYPES[flowType]) return res.status(400).json({ error: '流水类型无效' });
    const rows = await sql`
      SELECT cf.id, cf.investor_id, cf.fund_id, cf.flow_type, cf.distribution_type, cf.amount, cf.trade_date, cf.note,
             cf.created_at, cf.updated_at,
             i.name AS investor_name, i.investor_type, i.status AS investor_status,
             f.name AS fund_name, f.short_name AS fund_short, f.lifecycle_stage
      FROM investor_cashflows cf
      JOIN investors i ON i.id = cf.investor_id
      JOIN funds f ON f.id = cf.fund_id
      WHERE (${flowType}::text IS NULL OR cf.flow_type = ${flowType})
        AND (${fundId}::uuid IS NULL OR cf.fund_id = ${fundId})
        AND (${investorId}::uuid IS NULL OR cf.investor_id = ${investorId})
        AND (${from}::date IS NULL OR cf.trade_date >= ${from})
        AND (${to}::date IS NULL OR cf.trade_date <= ${to})
      ORDER BY cf.trade_date DESC, cf.created_at DESC`;
    const summary = rows.reduce((s, x) => {
      s.count += 1;
      s.amount += Number(x.amount || 0);
      return s;
    }, { count: 0, amount: 0 });
    summary.amount = r2(summary.amount);
    res.json({ data: rows.map(decorateFlow), summary, flow_types: FLOW_TYPES, distribution_types: DISTRIBUTION_TYPES });
  }));

  app.post('/api/investor-cashflows', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const v = normalizeFlow(req.body);
    const inv = await sql`SELECT 1 FROM investors WHERE id = ${v.investor_id}`;
    if (!inv.length) return res.status(404).json({ error: '投资人不存在' });
    const fund = await sql`SELECT 1 FROM funds WHERE id = ${v.fund_id}`;
    if (!fund.length) return res.status(404).json({ error: '基金不存在' });
    await ensureFlowMatchesPosition(sql, v);
    const row = (await sql`
      INSERT INTO investor_cashflows (investor_id, fund_id, flow_type, distribution_type, amount, trade_date, note, created_by)
      VALUES (${v.investor_id}, ${v.fund_id}, ${v.flow_type}, ${v.distribution_type}, ${v.amount}, ${v.trade_date}, ${v.note}, ${req.user.id})
      RETURNING *`)[0];
    await sql`UPDATE investors SET updated_at = now() WHERE id = ${v.investor_id}`;
    await recomputeFunds(sql, [v.fund_id]);
    res.status(201).json({ data: decorateFlow(row) });
  }));

  app.patch('/api/investor-cashflows/:id', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const cur = (await sql`SELECT * FROM investor_cashflows WHERE id = ${req.params.id}`)[0];
    if (!cur) return res.status(404).json({ error: '流水不存在' });
    const v = normalizeFlow({ ...cur, ...(req.body || {}) });
    const inv = await sql`SELECT 1 FROM investors WHERE id = ${v.investor_id}`;
    if (!inv.length) return res.status(404).json({ error: '投资人不存在' });
    const fund = await sql`SELECT 1 FROM funds WHERE id = ${v.fund_id}`;
    if (!fund.length) return res.status(404).json({ error: '基金不存在' });
    await ensureFlowMatchesPosition(sql, v, cur);
    const row = (await sql`
      UPDATE investor_cashflows SET investor_id = ${v.investor_id}, fund_id = ${v.fund_id},
        flow_type = ${v.flow_type}, distribution_type = ${v.distribution_type}, amount = ${v.amount}, trade_date = ${v.trade_date},
        note = ${v.note}, updated_at = now()
      WHERE id = ${req.params.id} RETURNING *`)[0];
    await recomputeFunds(sql);
    res.json({ data: decorateFlow(row) });
  }));

  app.delete('/api/investor-cashflows/:id', auth, wrap(async (req, res) => {
    if (!ensureWriteRole(req, res)) return;
    const row = (await sql`DELETE FROM investor_cashflows WHERE id = ${req.params.id} RETURNING investor_id, fund_id`)[0];
    if (!row) return res.status(404).json({ error: '流水不存在' });
    await sql`UPDATE investors SET updated_at = now() WHERE id = ${row.investor_id}`;
    await recomputeFunds(sql, [row.fund_id]);
    res.json({ ok: true });
  }));
}
