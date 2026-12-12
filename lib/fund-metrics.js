// 基金指标自动测算：实缴规模、已投项目数、累计已投、DPI、TVPI、IRR
// 数据来源：investor_cashflows（出资/分配）+ fund_transactions（项目投资/退出）+ projects（最新估值）
const OUTFLOW_TYPES = new Set(['原始股', '增资', '受让老股', '并购']);
const INFLOW_TYPES = new Set(['转让老股', '回购', '二级市场卖出', '清算']);

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

function signedShares(tradeType, shares) {
  if (OUTFLOW_TYPES.has(tradeType)) return num(shares);
  if (INFLOW_TYPES.has(tradeType)) return -num(shares);
  return 0;
}

function todayDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function day10(raw) {
  if (!raw) return null;
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw).slice(0, 10);
}

function xirr(cashflows) {
  const flows = (cashflows || [])
    .map((x) => {
      const raw = x.date;
      const date = raw instanceof Date ? raw : new Date(`${String(raw).slice(0, 10)}T00:00:00Z`);
      return { date, amount: Number(x.amount) };
    })
    .filter((x) => Number.isFinite(x.amount) && !Number.isNaN(x.date.getTime()));
  if (flows.length < 2) return null;
  if (!flows.some((x) => x.amount < 0) || !flows.some((x) => x.amount > 0)) return null;
  const base = flows.reduce((min, x) => (x.date < min ? x.date : min), flows[0].date);
  const npv = (rate) => flows.reduce((sum, x) => {
    const years = (x.date.getTime() - base.getTime()) / (365 * 86400000);
    return sum + x.amount / Math.pow(1 + rate, years);
  }, 0);
  let low = -0.9999;
  let high = 100;
  let fLow = npv(low);
  let fHigh = npv(high);
  if (fLow === 0) return low;
  if (fHigh === 0) return high;
  if (fLow * fHigh > 0) return null;
  for (let i = 0; i < 120; i += 1) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7) return mid;
    if (fLow * fMid < 0) { high = mid; fHigh = fMid; } else { low = mid; fLow = fMid; }
  }
  return (low + high) / 2;
}

/**
 * @returns Map<fundId, {paid_in_size, distributions, invested_amount, portfolio_count,
 *   residual_value, total_value, dpi, tvpi, irr}>
 */
export async function computeFundMetrics(sql, fundIds = null) {
  const filter = Array.isArray(fundIds) && fundIds.length ? fundIds : null;
  const flows = filter
    ? await sql`SELECT fund_id, flow_type, amount, trade_date FROM investor_cashflows WHERE fund_id IN ${sql(filter)}`
    : await sql`SELECT fund_id, flow_type, amount, trade_date FROM investor_cashflows`;
  const txs = filter
    ? await sql`SELECT fund_id, project_id, trade_type, amount, shares, trade_date FROM fund_transactions WHERE fund_id IN ${sql(filter)}`
    : await sql`SELECT fund_id, project_id, trade_type, amount, shares, trade_date FROM fund_transactions`;
  const projectIds = [...new Set(txs.map((t) => t.project_id).filter(Boolean))];
  const projects = projectIds.length
    ? await sql`SELECT id, latest_price, total_shares FROM projects WHERE id IN ${sql(projectIds)}`
    : [];
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const state = new Map();
  const getState = (fundId) => {
    let s = state.get(fundId);
    if (!s) {
      s = { paid_in_size: 0, distributions: 0, invested_amount: 0, proceeds: 0, holdings: new Map(), cashflows: [] };
      state.set(fundId, s);
    }
    return s;
  };

  for (const f of flows) {
    const s = getState(f.fund_id);
    const amt = num(f.amount);
    if (f.flow_type === 'contribution') {
      s.paid_in_size += amt;
      s.cashflows.push({ date: f.trade_date, amount: -amt });
    } else if (f.flow_type === 'distribution') {
      s.distributions += amt;
      s.cashflows.push({ date: f.trade_date, amount: amt });
    }
  }

  for (const tx of txs) {
    const s = getState(tx.fund_id);
    const amt = num(tx.amount);
    if (amt < 0) {
      s.invested_amount += -amt;
    } else if (amt > 0) {
      s.proceeds += amt;
    }
    if (tx.project_id) {
      const cur = s.holdings.get(tx.project_id) || { shares: 0, cost: 0 };
      cur.shares += signedShares(tx.trade_type, tx.shares);
      if (amt < 0) cur.cost += -amt;
      s.holdings.set(tx.project_id, cur);
    }
  }

  const asOf = todayDate();
  const out = new Map();
  for (const [fundId, s] of state) {
    let residual = 0;
    let portfolioCount = 0;
    for (const [projectId, h] of s.holdings) {
      if (h.cost > 0) portfolioCount += 1;
      const p = projectById.get(projectId);
      const price = num(p && p.latest_price);
      residual += Math.max(0, h.shares) * 10000 * price;
    }
    const paidIn = s.paid_in_size;
    // 基金账上未投现金 = 实缴 − 已投 + 项目回款 − 已分配
    const cash = paidIn - s.invested_amount + s.proceeds - s.distributions;
    const nav = cash + residual;
    const totalValue = s.distributions + nav;
    const cashflows = [...s.cashflows];
    if (nav > 0) cashflows.push({ date: asOf, amount: nav });
    const irr = xirr(cashflows);
    out.set(fundId, {
      paid_in_size: paidIn,
      distributions: s.distributions,
      invested_amount: s.invested_amount,
      proceeds: s.proceeds,
      portfolio_count: portfolioCount,
      residual_value: residual,
      cash_value: cash,
      nav,
      total_value: totalValue,
      dpi: paidIn ? s.distributions / paidIn : null,
      tvpi: paidIn ? totalValue / paidIn : null,
      irr: irr == null ? null : irr * 100,
    });
  }
  return out;
}

/**
 * 基金组合明细：按项目汇总本基金的投资/退出/持仓
 * @returns [{project_id,name,short_name,first_invest_date,exit_date,invested,proceeds,
 *   holding_value,moic,irr,shares}]
 */
export async function computeFundPortfolio(sql, fundId) {
  if (!fundId) return [];
  const txs = await sql`SELECT project_id, trade_type, amount, shares, trade_date
    FROM fund_transactions WHERE fund_id = ${fundId} AND project_id IS NOT NULL
    ORDER BY trade_date, created_at`;
  const ids = [...new Set(txs.map((t) => t.project_id))];
  if (!ids.length) return [];
  const projects = await sql`SELECT id, name, latest_price FROM projects WHERE id IN ${sql(ids)}`;
  const projectById = new Map(projects.map((p) => [p.id, p]));

  const state = new Map();
  for (const tx of txs) {
    if (!projectById.has(tx.project_id)) continue;
    let s = state.get(tx.project_id);
    if (!s) {
      s = { invested: 0, proceeds: 0, shares: 0, cashflows: [], first: null, last: null, exit: null };
      state.set(tx.project_id, s);
    }
    const amount = num(tx.amount);
    const delta = signedShares(tx.trade_type, tx.shares);
    const date = day10(tx.trade_date);
    if (amount < 0) {
      s.invested += -amount;
      if (!s.first) s.first = date;
      s.last = date;
    } else if (amount > 0) {
      s.proceeds += amount;
      s.last = date;
    }
    if (amount !== 0) s.cashflows.push({ date, amount });
    const prev = s.shares;
    s.shares += delta;
    // 完全退出：持仓由正归零的当天；再次买入则清空退出时间
    if (prev > 0 && s.shares <= 0) s.exit = date;
    else if (s.shares > 0) s.exit = null;
  }

  const asOf = todayDate();
  const out = [];
  for (const [projectId, s] of state) {
    const p = projectById.get(projectId);
    const price = num(p.latest_price);
    const holding = Math.max(0, s.shares) * 10000 * price;
    const cashflows = [...s.cashflows];
    if (holding > 0) cashflows.push({ date: asOf, amount: holding });
    const irr = xirr(cashflows);
    out.push({
      project_id: projectId,
      name: p.name,
      short_name: p.name,
      first_invest_date: s.first || s.last,
      exit_date: s.shares > 0 ? null : (s.exit || null),
      invested: s.invested,
      proceeds: s.proceeds,
      holding_value: holding,
      holding_shares: Math.max(0, s.shares),
      fully_exited: s.shares <= 0 && s.invested > 0,
      moic: s.invested ? (s.proceeds + holding) / s.invested : null,
      irr: irr == null ? null : irr * 100,
    });
  }
  out.sort((a, b) => b.invested - a.invested || String(a.name).localeCompare(String(b.name), 'zh-CN'));
  return out;
}

/** 用测算值覆盖 funds 行上的手工字段 */export function applyFundMetrics(row, metrics) {
  if (!row) return row;
  const m = metrics && metrics.get ? metrics.get(row.id) : null;
  if (!m) {
    return row;
  }
  return {
    ...row,
    paid_in_size: m.paid_in_size,
    invested_amount: m.invested_amount,
    portfolio_count: m.portfolio_count,
    residual_value: m.residual_value,
    cash_value: m.cash_value,
    nav: m.nav,
    total_value: m.total_value,
    distributions: m.distributions,
    dpi: m.dpi,
    tvpi: m.tvpi,
    irr: m.irr,
  };
}
