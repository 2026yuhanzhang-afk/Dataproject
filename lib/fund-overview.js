// 基金总览：规模、净值、项目贡献、赛道投向与项目账面 IRR
import { computeFundMetrics } from './fund-metrics.js';

const OUTFLOW_TYPES = new Set(['原始股', '增资', '受让老股', '并购']);
const INFLOW_TYPES = new Set(['转让老股', '回购', '二级市场卖出', '清算']);

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function todayDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function xirr(cashflows) {
  if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
  const flows = cashflows
    .map((x) => {
      const raw = x.date;
      const date = raw instanceof Date ? raw : new Date(`${String(raw).slice(0, 10)}T00:00:00Z`);
      return { date, amount: Number(x.amount) };
    })
    .filter((x) => Number.isFinite(x.amount) && !Number.isNaN(x.date.getTime()));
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

function signedShares(tradeType, shares) {
  if (OUTFLOW_TYPES.has(tradeType)) return num(shares);
  if (INFLOW_TYPES.has(tradeType)) return -num(shares);
  return 0;
}

function emptyTrackNode(name) {
  return { name, value: 0, children: new Map() };
}

function addTrackValue(root, l1, l2, l3, value) {
  const a = root.get(l1) || emptyTrackNode(l1);
  root.set(l1, a);
  a.value += value;
  const b = a.children.get(l2) || emptyTrackNode(l2);
  a.children.set(l2, b);
  b.value += value;
  const c = b.children.get(l3) || emptyTrackNode(l3);
  b.children.set(l3, c);
  c.value += value;
}

function sortTree(node) {
  const children = [...node.children.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'zh-CN'));
  const out = { name: node.name, value: Math.round(node.value * 100) / 100 };
  if (children.length) out.children = children.map(sortTree);
  return out;
}

function treeToData(root) {
  return [...root.values()]
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'zh-CN'))
    .map(sortTree);
}

export async function buildFundOverview(sql) {
  const asOf = todayDate();
  const [funds, projects, txs, metrics] = await Promise.all([
    sql`SELECT id, name, short_name, committed_size, paid_in_size, invested_amount, portfolio_count,
        lifecycle_stage, fund_type, focus_tracks, manager_name
      FROM funds WHERE status = 'active'
      ORDER BY establishment_date DESC NULLS LAST, created_at`,
    sql`SELECT p.id, p.name, p.latest_price, p.total_shares, p.invested_amount, p.pipeline, p.stage,
        c.short_name AS company_short, c.full_name AS company_name,
        t1.name AS track_l1, t2.name AS track_l2, t3.name AS track_l3
      FROM projects p
      JOIN companies c ON c.id = p.company_id
      LEFT JOIN industry_tracks t1 ON t1.id = p.track_l1
      LEFT JOIN industry_tracks t2 ON t2.id = p.track_l2
      LEFT JOIN industry_tracks t3 ON t3.id = p.track_l3`,
    sql`SELECT id, fund_id, project_id, trade_type, amount, transaction_price, shares, trade_date
      FROM fund_transactions ORDER BY trade_date, created_at`,
    computeFundMetrics(sql),
  ]);

  const projectById = new Map(projects.map((p) => [p.id, p]));
  const fundById = new Map(funds.map((f) => {
    const m = metrics.get(f.id) || {};
    const paidIn = m.paid_in_size != null ? m.paid_in_size : num(f.paid_in_size);
    return [f.id, {
      ...f,
      paid_in_size: paidIn,
      invested_amount: m.invested_amount != null ? m.invested_amount : num(f.invested_amount),
      portfolio_count: m.portfolio_count != null ? m.portfolio_count : num(f.portfolio_count),
      computed_dpi: m.dpi != null ? m.dpi : null,
      computed_tvpi: m.tvpi != null ? m.tvpi : null,
      computed_irr: m.irr != null ? m.irr : null,
      nav: num(paidIn),
      invested: 0,
      proceeds: 0,
      portfolio_value: 0,
      contribution: 0,
    }];
  }));
  const projectFundState = new Map(); // `${fund}|${project}` -> { amount, shares, cost, proceeds }
  const holdings = new Map(); // project -> shares across funds
  const projectCashflows = new Map();
  const projectCost = new Map();
  const projectProceeds = new Map();
  const trackAmountRoot = new Map();
  const trackValueRoot = new Map();
  const investedProjectIds = new Set();

  const keyOf = (fundId, projectId) => `${fundId}|${projectId}`;
  for (const tx of txs) {
    const f = fundById.get(tx.fund_id);
    const p = projectById.get(tx.project_id);
    if (!f || !p) continue;
    const amount = num(tx.amount);
    const shares = num(tx.shares);
    const key = keyOf(tx.fund_id, tx.project_id);
    const st = projectFundState.get(key) || { amount: 0, shares: 0, cost: 0, proceeds: 0 };
    st.amount += amount;
    st.shares += signedShares(tx.trade_type, shares);
    if (amount < 0) st.cost += -amount;
    else st.proceeds += amount;
    projectFundState.set(key, st);
    f.contribution += amount;
    if (amount < 0) f.invested += -amount;
    else f.proceeds += amount;
    holdings.set(tx.project_id, num(holdings.get(tx.project_id)) + signedShares(tx.trade_type, shares));
    if (amount < 0) {
      projectCost.set(tx.project_id, num(projectCost.get(tx.project_id)) + -amount);
      investedProjectIds.add(tx.project_id);
    } else {
      projectProceeds.set(tx.project_id, num(projectProceeds.get(tx.project_id)) + amount);
    }
    if (!projectCashflows.has(tx.project_id)) projectCashflows.set(tx.project_id, []);
    projectCashflows.get(tx.project_id).push({ date: tx.trade_date, amount });
  }

  // 项目当前估值 = 最新股价（元/股）× 总股本（万股）× 10000
  const projectValue = new Map();
  for (const p of projects) {
    const price = num(p.latest_price);
    const totalShares = num(p.total_shares);
    projectValue.set(p.id, price > 0 && totalShares > 0 ? price * totalShares * 10000 : 0);
  }

  const projectMetric = new Map();
  for (const p of projects) {
    const shares = num(holdings.get(p.id));
    const price = num(p.latest_price);
    const currentValue = Math.max(0, shares) * 10000 * price;
    const invested = num(projectCost.get(p.id));
    const proceeds = num(projectProceeds.get(p.id));
    const cashflows = [...(projectCashflows.get(p.id) || [])];
    if (currentValue > 0) cashflows.push({ date: asOf, amount: currentValue });
    const irr = xirr(cashflows);
    projectMetric.set(p.id, {
      id: p.id,
      name: p.name,
      short_name: p.company_short || p.name,
      track_l1: p.track_l1 || '未分类',
      track_l2: p.track_l2 || '未分类',
      track_l3: p.track_l3 || '未分类',
      invested,
      current_value: currentValue,
      proceeds,
      total_value: currentValue + proceeds,
      moic: invested ? (currentValue + proceeds) / invested : null,
      irr,
      value: projectValue.get(p.id) || 0,
    });
  }

  // 基金贡献与净值
  const contributionsByFund = new Map(funds.map((f) => [f.id, []]));
  for (const [key, st] of projectFundState) {
    const [fundId, projectId] = key.split('|');
    const f = fundById.get(fundId);
    const p = projectById.get(projectId);
    if (!f || !p) continue;
    const shares = Math.max(0, st.shares);
    const value = shares * 10000 * num(p.latest_price);
    const contribution = st.amount + value;
    f.nav += contribution;
    f.portfolio_value += value;
    contributionsByFund.get(fundId).push({
      project_id: projectId,
      name: p.name,
      short_name: p.company_short || p.name,
      contribution,
      current_value: value,
      invested: st.cost,
      proceeds: st.proceeds,
    });
  }
  for (const f of fundById.values()) {
    f.return_multiple = f.paid_in_size ? f.nav / num(f.paid_in_size) : null;
    f.dpi = f.paid_in_size ? f.proceeds / num(f.paid_in_size) : null;
  }

  // 赛道金额
  for (const [projectId, amount] of projectCost) {
    const p = projectById.get(projectId);
    if (!p) continue;
    addTrackValue(trackAmountRoot, p.track_l1 || '未分类', p.track_l2 || '未分类', p.track_l3 || '未分类', amount);
  }
  // 赛道最新估值（每个项目只计一次）
  for (const projectId of investedProjectIds) {
    const p = projectById.get(projectId);
    if (!p) continue;
    const v = projectValue.get(projectId) || 0;
    if (v > 0) addTrackValue(trackValueRoot, p.track_l1 || '未分类', p.track_l2 || '未分类', p.track_l3 || '未分类', v);
  }

  const allContributions = [];
  for (const m of projectMetric.values()) {
    if (!m.invested && !m.current_value && !m.proceeds) continue;
    allContributions.push({
      project_id: m.id,
      name: m.name,
      short_name: m.short_name,
      contribution: m.current_value + m.proceeds - m.invested,
      current_value: m.current_value + m.proceeds,
      invested: m.invested,
      proceeds: m.proceeds,
    });
  }
  allContributions.sort((a, b) => b.contribution - a.contribution);
  contributionsByFund.set('all', allContributions);
  for (const list of contributionsByFund.values()) list.sort((a, b) => b.contribution - a.contribution);

  const fundList = [...fundById.values()].sort((a, b) => b.nav - a.nav);
  const totalCommitted = funds.reduce((s, f) => s + num(f.committed_size), 0);
  const totalPaid = fundList.reduce((s, f) => s + num(f.paid_in_size), 0);
  const totalNav = fundList.reduce((s, f) => s + f.nav, 0);
  const totalInvested = fundList.reduce((s, f) => s + f.invested, 0);
  const totalProceeds = fundList.reduce((s, f) => s + f.proceeds, 0);
  const totalPortfolioValue = fundList.reduce((s, f) => s + f.portfolio_value, 0);

  const topProjects = [...projectMetric.values()]
    .filter((p) => p.invested > 0 && p.irr != null)
    .sort((a, b) => b.irr - a.irr || b.current_value - a.current_value)
    .slice(0, 5);

  return {
    as_of: asOf,
    summary: {
      fund_count: funds.length,
      total_committed: totalCommitted,
      total_paid: totalPaid,
      total_nav: totalNav,
      total_invested: totalInvested,
      total_proceeds: totalProceeds,
      total_portfolio_value: totalPortfolioValue,
      portfolio_count: investedProjectIds.size,
    },
    funds: fundList.map((f) => ({
      id: f.id, name: f.name, short_name: f.short_name, fund_type: f.fund_type,
      lifecycle_stage: f.lifecycle_stage, focus_tracks: f.focus_tracks, manager_name: f.manager_name,
      committed_size: num(f.committed_size), paid_in_size: num(f.paid_in_size),
      nav: f.nav, invested: f.invested, proceeds: f.proceeds, portfolio_value: f.portfolio_value,
      portfolio_count: num(f.portfolio_count),
      return_multiple: f.return_multiple, dpi: f.dpi,
      tvpi: f.computed_tvpi != null ? f.computed_tvpi : f.return_multiple,
      irr: f.computed_irr,
    })),
    project_contributions: Object.fromEntries([...contributionsByFund.entries()].map(([k, v]) => [k, v.slice(0, 10)])),
    track_amount: treeToData(trackAmountRoot),
    track_valuation: treeToData(trackValueRoot),
    top_projects: topProjects,
  };
}
