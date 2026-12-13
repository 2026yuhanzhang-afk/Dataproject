// 首页“综合运营工作台”：所有数字在请求时从业务表实时计算（口径与简道云综合运营工作台一致）。
// 角色可见范围：
//   · 经营数字（业绩/成本/毛利/费用/净利/合同回款、按负责人看、项目金额）：finance / management / super_admin
//   · 人员业绩与人效：management / super_admin
//   · 人天：管理层与 PM 看全员，其他人只看自己
export const FIN_ROLES = ['finance', 'management', 'super_admin'];
export const MGMT_ROLES = ['management', 'super_admin'];

const n = (v) => (v == null ? 0 : Number(v) || 0);
const r2 = (v) => Math.round(v * 100) / 100;
const pct = (a, b) => (b ? r2((a / b) * 100) : null);

export async function workbenchYears(sql) {
  const rows = await sql`SELECT DISTINCT year FROM (
      SELECT year FROM project_financials UNION SELECT year FROM biz_year_summary
      UNION SELECT unnest(ledger_years) FROM contracts) t WHERE year IS NOT NULL ORDER BY year DESC`;
  return rows.map((r) => r.year);
}

export async function workbench(sql, user, year) {
  const role = user?.role || '';
  const fin = FIN_ROLES.includes(role);
  const mgmt = MGMT_ROLES.includes(role);
  const [summary] = await sql`SELECT targets FROM biz_year_summary WHERE year = ${year}`;
  const targets = summary?.targets || {};

  // ---------- 项目当年损益（逐项目） ----------
  const fins = await sql`SELECT f.project_id, f.revenue, f.cost, f.expense, f.man_days, p.pm_name, p.stage
    FROM project_financials f JOIN projects p ON p.id = f.project_id WHERE f.year = ${year}`;
  const revenueOf = new Map(fins.map((f) => [f.project_id, n(f.revenue)]));

  // ---------- 合同（当年台账）实时余额 ----------
  const contracts = await sql`SELECT b.contract_id, b.project_id, b.amount, b.paid, b.receivable, b.pending, p.pm_name, p.stage
    FROM qy_contract_balance b LEFT JOIN projects p ON p.id = b.project_id
    WHERE ${year} = ANY(b.ledger_years)`;

  // ---------- 台账项目：当年台账内有合同，或当年有收入，或尚未完成 ----------
  const ledger = await sql`
    WITH con AS (
      SELECT b.project_id, count(*)::int AS contracts, SUM(b.amount) AS amount, SUM(b.paid) AS paid,
             SUM(b.receivable) AS receivable, SUM(b.pending) AS pending
        FROM qy_contract_balance b WHERE ${year} = ANY(b.ledger_years) AND b.project_id IS NOT NULL GROUP BY b.project_id)
    SELECT p.id, p.project_code, p.name, p.stage, p.pm_name, p.members, p.region, p.plan_man_days, p.actual_man_days,
           p.cost_rate, p.note, p.overdue_status, p.stage_timeline->>'auto_closed_from' AS closed_from, p.overdue_reason, p.planned_end, co.full_name AS company_name,
           f.revenue, f.cost, f.expense, f.man_days, f.priced,
           con.contracts, con.amount, con.paid, con.receivable, con.pending
      FROM projects p
      LEFT JOIN companies co ON co.id = p.company_id
      LEFT JOIN project_financials f ON f.project_id = p.id AND f.year = ${year}
      LEFT JOIN con ON con.project_id = p.id
     WHERE p.biz_line = 'dg'
       AND (con.project_id IS NOT NULL OR COALESCE(f.revenue, 0) <> 0
            -- 未签合同但已立项排期的项目
            OR (p.stage IN ('合同前', '进行中') AND (p.plan_man_days IS NOT NULL OR p.planned_start IS NOT NULL)
                AND ${year} >= EXTRACT(year FROM COALESCE(p.planned_start, CURRENT_DATE))::int))
       -- 排除本年度无业绩且已结束的项目
       -- （收款完全自动转已终结、但交付仍在进行的项目保留）
       AND NOT (p.stage IN ('已完成', '已终结') AND COALESCE(f.revenue, 0) = 0
                AND COALESCE(p.stage_timeline->>'auto_closed_from', '') NOT IN ('进行中', '合同前'))
     ORDER BY CASE p.stage WHEN '进行中' THEN 0 WHEN '合同前' THEN 1 WHEN '已完成' THEN 2 ELSE 3 END,
              CASE p.overdue_status WHEN '已超期' THEN 0 WHEN '有超期风险' THEN 1 ELSE 2 END,
              con.amount DESC NULLS LAST, p.name`;

  const out = {
    year, generatedAt: new Date().toISOString(),
    scope: { finance: fin, management: mgmt },
    header: {
      ledgerCount: ledger.length,
      pricedCount: ledger.filter((p) => p.cost != null).length,
      manDays: r2(fins.reduce((s, f) => s + n(f.man_days), 0)),
    },
  };

  if (fin) {
    const revenue = fins.reduce((s, f) => s + n(f.revenue), 0);
    const priced = fins.filter((f) => f.cost != null);
    const revenuePriced = priced.reduce((s, f) => s + n(f.revenue), 0);
    const cost = priced.reduce((s, f) => s + n(f.cost), 0);
    const gross = revenuePriced - cost;
    const projExpense = fins.reduce((s, f) => s + n(f.expense), 0);
    const [{ internal }] = await sql`SELECT COALESCE(SUM(amount), 0) AS internal FROM internal_expenses WHERE year = ${year}`;
    const expense = projExpense + n(internal);
    const net = gross - expense;
    const c = contracts.reduce((a, x) => ({
      amount: a.amount + n(x.amount), paid: a.paid + n(x.paid), receivable: a.receivable + n(x.receivable), pending: a.pending + n(x.pending),
    }), { amount: 0, paid: 0, receivable: 0, pending: 0 });
    out.kpis = {
      revenue: r2(revenue), revenuePass: n(targets.revenuePass), revenueStretch: n(targets.revenueStretch),
      passRate: pct(revenue, n(targets.revenuePass) * 10000), stretchRate: pct(revenue, n(targets.revenueStretch) * 10000),
      cost: r2(cost), revenuePriced: r2(revenuePriced), gross: r2(gross), grossRate: pct(gross, revenuePriced),
      expense: r2(expense), projectExpense: r2(projExpense), internalExpense: r2(n(internal)),
      net: r2(net), netRate: pct(net, revenue), netRateTarget: targets.netRate ?? null,
      contractAmount: r2(c.amount), contractCount: contracts.length, paid: r2(c.paid), paidRate: pct(c.paid, c.amount),
      receivable: r2(c.receivable), pending: r2(c.pending), pendingRate: pct(c.pending, c.amount),
    };

    // 按负责人 / 按项目阶段
    const group = (keyOf) => {
      const m = new Map();
      const g = (k) => {
        if (!m.has(k)) m.set(k, { name: k, paid: 0, receivable: 0, pending: 0, revenue: 0, cost: 0, gross: 0, expense: 0, net: 0 });
        return m.get(k);
      };
      for (const x of contracts) { const o = g(keyOf(x)); o.paid += n(x.paid); o.receivable += n(x.receivable); o.pending += n(x.pending); }
      for (const f of fins) {
        const o = g(keyOf(f));
        o.revenue += n(f.revenue); o.expense += n(f.expense);
        if (f.cost != null) { o.cost += n(f.cost); o.gross += n(f.revenue) - n(f.cost); }
      }
      return [...m.values()].map((o) => {
        const row = { ...o, net: o.gross - o.expense };
        for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = r2(row[k]);
        return row;
      });
    };
    out.byOwner = group((x) => x.pm_name || '未填负责人');
    out.byStage = group((x) => x.stage || '未分阶段');
  }

  if (mgmt) {
    const perf = await sql`SELECT person_name, seq, salary_weight, detail FROM person_performance WHERE year = ${year} ORDER BY seq NULLS LAST, person_name`;
    const shares = await sql`SELECT person_name, project_id, m_ratio, c_ratio FROM person_project_shares WHERE year = ${year}`;
    const actual = new Map();
    for (const s of shares) {
      const rev = revenueOf.get(s.project_id) || 0;
      const a = actual.get(s.person_name) || { m: 0, c: 0 };
      a.m += n(s.m_ratio) * rev; a.c += n(s.c_ratio) * rev;
      actual.set(s.person_name, a);
    }
    const wan = (v) => r2(v / 10000);
    const people = perf.map((p) => {
      const d = p.detail || {};
      const a = actual.get(p.person_name) || { m: 0, c: 0 };
      return { name: p.person_name, seq: p.seq, salaryWeight: p.salary_weight == null ? null : n(p.salary_weight),
        m: d.m || {}, c: d.c || {}, overall: d.overall || null, noTargets: Boolean(d.noTargets), proxyFrom: d.proxyFrom || null,
        departed: false, actualM: wan(a.m), actualC: wan(a.c) };
    });
    const byName = new Map(people.map((p) => [p.name, p]));
    const ach = (actualV, t) => (n(t) > 0 ? r2((actualV / n(t)) * 100) : null);
    for (const p of people) {
      p.actual = r2(p.actualM + p.actualC);
      p.achieveM = ach(p.actualM, p.m.t1);
      p.achieveC = ach(p.actualC, p.c.t1);
      if (p.overall) {
        const teamActual = (p.overall.team || []).reduce((s, name) => s + (byName.get(name)?.actualM || 0), 0);
        p.overall = { ...p.overall, actual: r2(teamActual), achieve: ach(teamActual, p.overall.t1) };
      }
      const score = (tier) => {
        if (p.noTargets || p.salaryWeight == null) return null;
        const parts = [[p.m, p.actualM], [p.c, p.actualC]];
        if (p.overall) parts.push([p.overall, p.overall.actual]);
        let s = 0;
        // 单项达成率封顶 150%（与工作台算分规则一致）
        for (const [t, v] of parts) if (n(t.weight) && n(t[tier])) s += (n(t.weight) / 100) * Math.min((v / n(t[tier])) * 100, 150);
        return Math.round(s * (p.salaryWeight / 100) * 10) / 10;
      };
      p.scoreT1 = score('t1');
      p.scoreT2 = score('t2');
    }
    out.performance = people;

    const revenue = out.kpis ? out.kpis.revenue : fins.reduce((s, f) => s + n(f.revenue), 0);
    const headcount = n(targets.perCapitaHeadcount);
    out.efficiency = {
      perCapitaTarget: n(targets.perCapita), headcount, revenue: wan(revenue),
      perCapita: headcount ? r2(revenue / 10000 / headcount) : null,
      revenuePass: n(targets.revenuePass), revenueStretch: n(targets.revenueStretch),
      netRate: out.kpis?.netRate ?? null, netRateTarget: targets.netRate ?? null,
      targetM2Total: r2(people.reduce((s, p) => s + n(p.m.t2), 0)),
      targetC2Total: r2(people.reduce((s, p) => s + n(p.c.t2), 0)),
    };
  }

  // ---------- 人天 ----------
  const allMd = mgmt || role === 'pm';
  out.manDays = {
    scope: allMd ? 'all' : 'self',
    rows: await sql`SELECT person_name, total, plan, categories, departed FROM person_man_days
      WHERE year = ${year} AND (${allMd} OR person_name = ${user?.full_name || ''}) ORDER BY plan DESC NULLS LAST, total DESC`,
  };

  // ---------- 项目台账 ----------
  out.ledger = ledger.map((p) => {
    const row = {
      id: p.id, name: p.name, project_code: p.project_code, stage: p.stage, pm_name: p.pm_name, members: p.members,
      region: p.region, company_name: p.company_name, plan_man_days: p.plan_man_days, actual_man_days: p.actual_man_days,
      over_man_days: p.plan_man_days != null && p.actual_man_days != null ? r2(n(p.actual_man_days) - n(p.plan_man_days)) : null,
      note: p.note, overdue_status: p.overdue_status, overdue_reason: p.overdue_reason, planned_end: p.planned_end,
      priced: p.cost != null, has_contract: Boolean(p.contracts),
    };
    if (fin) {
      Object.assign(row, {
        cost_rate: p.cost_rate, revenue: p.revenue, cost: p.cost, expense: p.expense,
        amount: p.amount, paid: p.paid, receivable: p.receivable, pending: p.pending,
      });
    }
    return row;
  });
  return out;
}
