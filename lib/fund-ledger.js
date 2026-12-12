// 基金台账：把「投资人认缴/实缴 → 项目出资 → 退出回款 → 投资人分配 → 持有估值 → 基金净值」串成一套可对平的口径
// 口径说明：
//   项目出资 = 基金交易中的负向金额（买入/受让/增资）
//   退出回款 = 基金交易中的正向金额（转让/退出）
//   持有估值 = 未退出份额 × 项目最新价格
//   基金现金 = 实缴 - 项目出资 + 退出回款 - 对投资人分配
//   基金净值 = 基金现金 + 持有估值
//   TVPI = (基金净值 + 已分配) / 实缴；DPI = 已分配 / 实缴；RVPI = 基金净值 / 实缴
//   增值 = 基金净值 + 已分配 - 实缴
const TX_SHARE_SCALE = 10000;
const DAY_MS = 24 * 60 * 60 * 1000;

const num = (v) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const r4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
const dateOnly = (v) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v == null ? '' : v).slice(0, 10);
};
const dayDiff = (a, b) => (new Date(`${a}T00:00:00Z`) - new Date(`${b}T00:00:00Z`)) / DAY_MS;

function xirr(flows) {
  const items = (flows || []).filter((x) => Number.isFinite(x.amount) && x.amount !== 0 && x.date);
  if (!items.length || !items.some((x) => x.amount > 0) || !items.some((x) => x.amount < 0)) return null;
  const base = items.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)))[0].date;
  const npv = (rate) => items.reduce((s, x) => {
    const years = dayDiff(x.date, base) / 365;
    return s + x.amount / Math.pow(1 + rate, years);
  }, 0);
  let lo = -0.999;
  let hi = 10;
  let flo = npv(lo);
  let fhi = npv(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 120; i += 1) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-7) return mid;
    if (flo * fm <= 0) {
      hi = mid;
      fhi = fm;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

export async function computeFundLedgers(sql) {
  const funds = await sql`
    SELECT id, name, short_name, manager_name, gp_name, establishment_date, committed_size, paid_in_size,
           invested_amount, dpi, tvpi, irr, portfolio_count
    FROM funds
    WHERE status = 'active'
    ORDER BY establishment_date NULLS LAST, created_at`;
  const positions = await sql`
    SELECT fund_id, COUNT(*)::int AS investor_count,
           COALESCE(SUM(committed_amount), 0)::numeric AS committed_amount,
           COALESCE(SUM(share), 0)::numeric AS share_sum
    FROM fund_investor_positions
    GROUP BY fund_id`;
  const cashRows = await sql`
    SELECT fund_id, flow_type, amount, trade_date
    FROM investor_cashflows
    ORDER BY trade_date`;
  const txRows = await sql`
    SELECT t.fund_id, t.project_id, t.trade_type, t.amount::numeric AS amount, t.shares::numeric AS shares,
           t.trade_date, p.name AS project_name, p.latest_price::numeric AS latest_price
    FROM fund_transactions t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.fund_id IS NOT NULL`;
  const positionRows = await sql`
    SELECT p.fund_id, p.investor_id, p.role, p.committed_amount, p.share, i.name, i.investor_type
    FROM fund_investor_positions p
    JOIN investors i ON i.id = p.investor_id`;
  const flowByInvestor = await sql`
    SELECT fund_id, investor_id, flow_type, COALESCE(SUM(amount), 0)::numeric AS amount
    FROM investor_cashflows
    GROUP BY fund_id, investor_id, flow_type`;

  const posMap = new Map(positions.map((x) => [x.fund_id, x]));
  const cashMap = new Map();
  const flowDateMap = new Map();
  for (const c of cashRows) {
    if (!cashMap.has(c.fund_id)) cashMap.set(c.fund_id, { contribution: 0, distribution: 0, flows: [] });
    const item = cashMap.get(c.fund_id);
    if (c.flow_type === 'contribution') item.contribution += num(c.amount);
    if (c.flow_type === 'distribution') item.distribution += num(c.amount);
    item.flows.push({ date: dateOnly(c.trade_date), amount: c.flow_type === 'contribution' ? -num(c.amount) : num(c.amount) });
    flowDateMap.set(`${c.fund_id}:${c.flow_type}`, Math.max(flowDateMap.get(`${c.fund_id}:${c.flow_type}`) || '', dateOnly(c.trade_date)));
  }

  const projectMap = new Map();
  for (const t of txRows) {
    const key = `${t.fund_id}:${t.project_id || 'no-project'}`;
    if (!projectMap.has(key)) {
      projectMap.set(key, {
        fund_id: t.fund_id,
        project_id: t.project_id,
        project_name: t.project_name || '未关联项目',
        latest_price: t.latest_price == null ? null : num(t.latest_price),
        purchase_shares: 0,
        purchase_cost: 0,
        sale_shares: 0,
        exit_proceeds: 0,
        last_trade_date: dateOnly(t.trade_date),
      });
    }
    const p = projectMap.get(key);
    const amount = num(t.amount);
    const shares = Math.abs(num(t.shares));
    if (amount < 0) {
      p.purchase_shares += shares;
      p.purchase_cost += -amount;
    } else if (amount > 0) {
      p.sale_shares += shares;
      p.exit_proceeds += amount;
    }
    if (dateOnly(t.trade_date) > p.last_trade_date) p.last_trade_date = dateOnly(t.trade_date);
  }

  const positionByFundInvestor = new Map(positionRows.map((x) => [`${x.fund_id}:${x.investor_id}`, x]));
  const investorPaid = new Map();
  const investorDistributed = new Map();
  for (const x of flowByInvestor) {
    if (x.flow_type === 'contribution') investorPaid.set(`${x.fund_id}:${x.investor_id}`, num(x.amount));
    if (x.flow_type === 'distribution') investorDistributed.set(`${x.fund_id}:${x.investor_id}`, num(x.amount));
  }

  const asOf = dateOnly(new Date());
  const ledgers = funds.map((f) => {
    const pos = posMap.get(f.id) || { investor_count: 0, committed_amount: 0, share_sum: 0 };
    const cash = cashMap.get(f.id) || { contribution: 0, distribution: 0, flows: [] };
    const holdings = [];
    for (const p of projectMap.values()) {
      if (p.fund_id !== f.id) continue;
      const avgCost = p.purchase_shares > 0 ? p.purchase_cost / p.purchase_shares : 0;
      const soldCost = avgCost * p.sale_shares;
      const remainingShares = Math.max(0, p.purchase_shares - p.sale_shares);
      const holdingValue = p.latest_price == null ? 0 : remainingShares * p.latest_price * TX_SHARE_SCALE;
      const remainingCost = Math.max(0, p.purchase_cost - soldCost);
      const realizedGain = p.exit_proceeds - soldCost;
      const unrealizedGain = p.latest_price == null ? 0 : holdingValue - remainingCost;
      holdings.push({
        project_id: p.project_id,
        project_name: p.project_name,
        latest_price: p.latest_price,
        purchase_shares: r4(p.purchase_shares),
        sale_shares: r4(p.sale_shares),
        remaining_shares: r4(remainingShares),
        project_cost: r2(p.purchase_cost),
        exit_proceeds: r2(p.exit_proceeds),
        sold_cost: r2(soldCost),
        holding_value: r2(holdingValue),
        realized_gain: r2(realizedGain),
        unrealized_gain: r2(unrealizedGain),
        total_gain: r2(realizedGain + unrealizedGain),
        last_trade_date: p.last_trade_date,
        price_missing: p.latest_price == null && remainingShares > 0,
      });
    }
    const projectCost = r2(holdings.reduce((s, x) => s + x.project_cost, 0));
    const exitProceeds = r2(holdings.reduce((s, x) => s + x.exit_proceeds, 0));
    const holdingsValue = r2(holdings.reduce((s, x) => s + x.holding_value, 0));
    const committed = r2(num(pos.committed_amount));
    const paidIn = r2(cash.contribution);
    const distributions = r2(cash.distribution);
    const cashBalance = r2(paidIn - projectCost + exitProceeds - distributions);
    const nav = r2(cashBalance + holdingsValue);
    const totalValue = r2(nav + distributions);
    const gain = r2(totalValue - paidIn);
    const dpi = paidIn > 0 ? r4(distributions / paidIn) : 0;
    const rvpi = paidIn > 0 ? r4(nav / paidIn) : 0;
    const tvpi = paidIn > 0 ? r4(totalValue / paidIn) : 0;
    const contributionFlows = cash.flows.filter((x) => x.amount < 0);
    const distributionFlows = cash.flows.filter((x) => x.amount > 0);
    const terminalDate = asOf || distributionFlows.slice().sort((a, b) => b.date.localeCompare(a.date))[0]?.date;
    const irrRate = xirr([
      ...contributionFlows,
      ...distributionFlows,
      ...(terminalDate && nav !== 0 ? [{ date: terminalDate, amount: nav }] : []),
    ]);
    const positions = positionRows.filter((x) => x.fund_id === f.id).map((x) => {
      const key = `${x.fund_id}:${x.investor_id}`;
      const paid = investorPaid.get(key) || 0;
      const distributed = investorDistributed.get(key) || 0;
      return {
        investor_id: x.investor_id,
        investor_name: x.name,
        investor_type: x.investor_type,
        role: x.role,
        committed_amount: r2(num(x.committed_amount)),
        paid_in_amount: r2(paid),
        distributed_amount: r2(distributed),
        share: r4(num(x.share)),
        residual_value: r2(nav * num(x.share) / 100),
      };
    });
    const investorCommitted = r2(positions.reduce((s, x) => s + x.committed_amount, 0));
    const investorPaidTotal = r2(positions.reduce((s, x) => s + x.paid_in_amount, 0));
    const investorDistributedTotal = r2(positions.reduce((s, x) => s + x.distributed_amount, 0));
    const investorResidualTotal = r2(positions.reduce((s, x) => s + x.residual_value, 0));
    const shareSum = r4(num(pos.share_sum));
    const paidRate = committed > 0 ? r2(paidIn / committed * 100) : 0;
    const issues = [];
    if (Math.abs(shareSum - 100) > 0.01) issues.push(`份额合计 ${shareSum}%，应为 100%`);
    if (Math.abs(investorCommitted - committed) > 0.01) issues.push(`投资人认缴合计 ${(investorCommitted / 1e4).toFixed(2)} 万与基金认缴 ${(committed / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(investorPaidTotal - paidIn) > 0.01) issues.push(`投资人出资合计 ${(investorPaidTotal / 1e4).toFixed(2)} 万与基金实缴 ${(paidIn / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(investorDistributedTotal - distributions) > 0.01) issues.push(`投资人分配合计 ${(investorDistributedTotal / 1e4).toFixed(2)} 万与基金分配 ${(distributions / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(investorResidualTotal - nav) > 0.01 * Math.max(1, positions.length)) issues.push(`投资人持有净值合计 ${(investorResidualTotal / 1e4).toFixed(2)} 万与基金净值 ${(nav / 1e4).toFixed(2)} 万不一致`);
    if (committed < paidIn - 0.01) issues.push('实缴超过认缴');
    if (distributions > exitProceeds + 0.01) issues.push('分配超过项目退出回款');
    if (cashBalance < -0.01) issues.push('基金现金为负');
    if (holdings.some((x) => x.price_missing)) issues.push('存在未退出份额但缺少最新估值');
    const storedCommitted = r2(num(f.committed_size));
    const storedPaid = r2(num(f.paid_in_size));
    const storedInvested = r2(num(f.invested_amount));
    const storedDpi = r4(num(f.dpi));
    const storedTvpi = r4(num(f.tvpi));
    const storedPortfolio = num(f.portfolio_count);
    if (Math.abs(storedCommitted - committed) > 0.01) issues.push(`基金配置认缴 ${(storedCommitted / 1e4).toFixed(2)} 万与持仓认缴 ${(committed / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(storedPaid - paidIn) > 0.01) issues.push(`基金配置实缴 ${(storedPaid / 1e4).toFixed(2)} 万与出资流水 ${(paidIn / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(storedInvested - projectCost) > 0.01) issues.push(`基金配置已投 ${(storedInvested / 1e4).toFixed(2)} 万与项目出资 ${(projectCost / 1e4).toFixed(2)} 万不一致`);
    if (Math.abs(storedDpi - dpi) > 0.0002) issues.push(`基金配置 DPI ${storedDpi} 与台账 ${dpi} 不一致`);
    if (Math.abs(storedTvpi - tvpi) > 0.0002) issues.push(`基金配置 TVPI ${storedTvpi} 与台账 ${tvpi} 不一致`);
    if (storedPortfolio !== holdings.filter((x) => x.remaining_shares > 0).length) issues.push('基金配置项目数与持有项目数不一致');
    return {
      fund_id: f.id,
      fund_name: f.name,
      fund_short: f.short_name,
      manager_name: f.manager_name,
      gp_name: f.gp_name,
      establishment_date: dateOnly(f.establishment_date),
      investor_count: num(pos.investor_count),
      committed_amount: committed,
      paid_in_amount: paidIn,
      unpaid_commitment: r2(committed - paidIn),
      paid_rate: paidRate,
      project_cost: projectCost,
      exit_proceeds: exitProceeds,
      distribution_amount: distributions,
      cash_balance: cashBalance,
      holdings_value: holdingsValue,
      nav: nav,
      total_value: totalValue,
      gain: gain,
      dpi, rvpi, tvpi,
      irr: irrRate == null ? null : r4(irrRate * 100),
      share_sum: shareSum,
      portfolio_count: holdings.filter((x) => x.remaining_shares > 0).length,
      investor_committed_amount: investorCommitted,
      investor_paid_in_amount: investorPaidTotal,
      investor_distribution_amount: investorDistributedTotal,
      investor_residual_value: investorResidualTotal,
      holdings,
      issues,
      ok: issues.length === 0,
      positions,
      flow_dates: {
        first_contribution: contributionFlows.length ? contributionFlows.slice().sort((a, b) => a.date.localeCompare(b.date))[0].date : null,
        last_distribution: distributionFlows.length ? distributionFlows.slice().sort((a, b) => b.date.localeCompare(a.date))[0].date : null,
      },
    };
  });
  return ledgers;
}

export async function recomputeFunds(sql, fundIds = null) {
  const ledgers = await computeFundLedgers(sql);
  const targetIds = fundIds && fundIds.length ? new Set(fundIds) : null;
  for (const l of ledgers) {
    if (targetIds && !targetIds.has(l.fund_id)) continue;
    const positions = l.positions.map((p) => ({
      name: p.investor_name,
      type: p.role === 'GP' ? 'GP' : 'LP',
      committed_amount: p.committed_amount,
      share: p.share,
      paid_in_amount: p.paid_in_amount,
    })).sort((a, b) => (a.type === b.type ? b.committed_amount - a.committed_amount : a.type === 'GP' ? -1 : 1));
    await sql`
      UPDATE funds SET
        committed_size = ${l.committed_amount},
        paid_in_size = ${l.paid_in_amount},
        invested_amount = ${l.project_cost},
        dpi = ${l.dpi},
        tvpi = ${l.tvpi},
        irr = ${l.irr},
        portfolio_count = ${l.portfolio_count},
        investors = ${sql.json(positions)},
        updated_at = now()
      WHERE id = ${l.fund_id}`;
  }
  return ledgers;
}

export function reconciliationSummary(ledgers) {
  const items = (ledgers || []).map((l) => ({
    fund_id: l.fund_id,
    fund_name: l.fund_name,
    fund_short: l.fund_short,
    manager_name: l.manager_name,
    gp_name: l.gp_name,
    ok: l.ok,
    issues: l.issues,
    share_sum: l.share_sum,
    committed_amount: l.committed_amount,
    paid_in_amount: l.paid_in_amount,
    paid_rate: l.paid_rate,
    unpaid_commitment: l.unpaid_commitment,
    project_cost: l.project_cost,
    exit_proceeds: l.exit_proceeds,
    distribution_amount: l.distribution_amount,
    cash_balance: l.cash_balance,
    holdings_value: l.holdings_value,
    nav: l.nav,
    total_value: l.total_value,
    gain: l.gain,
    dpi: l.dpi,
    rvpi: l.rvpi,
    tvpi: l.tvpi,
    investor_committed_amount: l.investor_committed_amount,
    investor_paid_in_amount: l.investor_paid_in_amount,
    investor_distribution_amount: l.investor_distribution_amount,
    investor_residual_value: l.investor_residual_value,
  }));
  const total = (key) => r2(items.reduce((s, x) => s + num(x[key]), 0));
  return {
    fund_count: items.length,
    ok_count: items.filter((x) => x.ok).length,
    all_ok: items.length > 0 && items.every((x) => x.ok),
    totals: {
      committed_amount: total('committed_amount'),
      paid_in_amount: total('paid_in_amount'),
      project_cost: total('project_cost'),
      exit_proceeds: total('exit_proceeds'),
      distribution_amount: total('distribution_amount'),
      cash_balance: total('cash_balance'),
      holdings_value: total('holdings_value'),
      nav: total('nav'),
      total_value: total('total_value'),
      gain: total('gain'),
      investor_committed_amount: total('investor_committed_amount'),
      investor_paid_in_amount: total('investor_paid_in_amount'),
      investor_distribution_amount: total('investor_distribution_amount'),
      investor_residual_value: total('investor_residual_value'),
    },
    items,
  };
}
