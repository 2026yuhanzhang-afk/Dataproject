/* 首页 · 综合运营工作台
   数据来自 GET /api/qy/workbench?year=，全部在服务端实时计算；页面每 60 秒自动刷新一次。
   经营金额仅财务/管理层可见，人员业绩与人效仅管理层可见，人天非管理层只看自己（由接口按角色裁剪）。 */
(() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const N = (v) => (v == null || v === '' ? null : Number(v));
  const fmt2 = (v) => Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const wan = (v) => (N(v) == null ? '—' : `¥${fmt2(N(v) / 10000)}万`);
  const wanNum = (v) => (N(v) == null ? '—' : fmt2(N(v)));
  const pct = (v) => (N(v) == null ? '—' : `${fmt2(N(v))}%`);
  const num = (v, d = 2) => (N(v) == null ? '—' : N(v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const hm = (iso) => new Date(iso).toTimeString().slice(0, 8);
  const STAGES = ['合同前', '进行中', '已完成', '已终结'];
  const STAGE_CLS = { 合同前: 'pre', 进行中: 'active', 已完成: 'done', 已终结: 'closed' };
  const OVERDUE_CLS = { 已超期: 'danger', 有超期风险: 'warn', 健康: 'ok' };
  const MD_COLORS = { 正式项目: '#3b6ff5', 日常运维: '#17a9c2', 售前项目: '#9b63db', 内部事务: '#f0900c', 内部培训: '#2f9e44', 请假休假: '#8b929c' };
  const METRICS = [['paid', '回款'], ['revenue', '业绩'], ['cost', '成本'], ['gross', '毛利'], ['expense', '费用'], ['net', '净利']];

  const S = window.__qyWb || (window.__qyWb = { year: null, tab: null, groupBy: 'owner', metric: 'paid', perfKind: 'm', q: '', stage: '' });

  async function load(year) {
    return (await api('/qy/workbench' + (year ? `?year=${year}` : ''))).data;
  }

  function kpiCards(k) {
    const card = (title, value, sub, cls = '') => `<div class="qy-wb-kpi ${cls}"><span>${esc(title)}</span><b>${value}</b><small>${sub}</small></div>`;
    return `<div class="qy-wb-kpis">
      ${card('业绩', wan(k.revenue), `目标 ${esc(k.revenuePass)} 万 · 完成 <em class="${N(k.passRate) >= 100 ? 'up' : 'warn'}">${pct(k.passRate)}</em>（冲刺 ${pct(k.stretchRate)}）`)}
      ${card('成本', wan(k.cost), '已核算项目')}
      ${card('毛利', wan(k.gross), `毛利率 ${pct(k.grossRate)}（仅已核算）`)}
      ${card('费用', wan(k.expense), `项目 ${wan(k.projectExpense)} · 内部 ${wan(k.internalExpense)}`)}
      ${card('净利', wan(k.net), '毛利扣除费用')}
      ${card('净利率', pct(k.netRate), k.netRateTarget != null ? `${N(k.netRate) >= N(k.netRateTarget) ? '高于' : '低于'}基准 ${esc(k.netRateTarget)}%` : '', N(k.netRate) >= N(k.netRateTarget) ? 'good' : 'bad')}
      ${card('总合同额', wan(k.contractAmount), `${esc(k.contractCount)} 份合同`)}
      ${card('已回款', wan(k.paid), `占合同额 ${pct(k.paidRate)}`)}
      ${card('可回款', wan(k.receivable), '已达回款条件')}
      ${card('待回款', wan(k.pending), `含未到期 ${pct(k.pendingRate)}`)}
    </div>`;
  }

  function seg(items, cur, attr) {
    return `<div class="qy-wb-seg">${items.map(([k, label]) => `<button type="button" data-${attr}="${k}" class="${k === cur ? 'on' : ''}">${esc(label)}</button>`).join('')}</div>`;
  }

  /* ---------- 按负责人看 ---------- */
  function ownerPanel(d) {
    const rows = (S.groupBy === 'stage' ? d.byStage : d.byOwner) || [];
    const m = S.metric;
    const val = (r) => (m === 'paid' ? r.paid + r.receivable + r.pending : r[m]);
    const list = rows.filter((r) => val(r)).sort((a, b) => (S.groupBy === 'stage' ? STAGES.indexOf(a.name) - STAGES.indexOf(b.name) : val(b) - val(a)));
    const max = Math.max(1, ...list.map((r) => Math.abs(val(r))));
    const title = `按${S.groupBy === 'stage' ? '项目阶段' : '负责人'}看${METRICS.find((x) => x[0] === m)[1]}`;
    const legend = m === 'paid' ? '<div class="qy-wb-legend"><i style="--c:#7cc68d"></i>已回款<i style="--c:#f0a020"></i>可回款<i style="--c:#e0413a"></i>待回款</div>' : '';
    const bar = (r) => {
      if (m === 'paid') {
        const w = (v) => `${(v / max) * 100}%`;
        return `<span class="qy-wb-track"><i style="width:${w(r.paid)};background:#7cc68d"></i><i style="width:${w(r.receivable)};background:#f0a020"></i><i style="width:${w(r.pending)};background:#e0413a"></i></span>`;
      }
      const v = val(r);
      return `<span class="qy-wb-track"><i style="width:${(Math.abs(v) / max) * 100}%;background:${v < 0 ? '#e0413a' : '#3b6ff5'}"></i></span>`;
    };
    return `<div class="qy-wb-panel-head"><h3>${esc(title)}</h3>${seg([['owner', '负责人'], ['stage', '项目阶段']], S.groupBy, 'group')}${seg(METRICS, m, 'metric')}</div>
      ${legend}
      <div class="qy-wb-bars">${list.length ? list.map((r) => `<div class="qy-wb-bar" title="${m === 'paid' ? `已回款 ${wan(r.paid)} · 可回款 ${wan(r.receivable)} · 待回款 ${wan(r.pending)}` : ''}">
        <span class="qy-wb-bar-name">${esc(r.name)}</span>${bar(r)}<b>${wan(val(r))}</b></div>`).join('') : '<div class="empty">暂无数据</div>'}</div>`;
  }

  /* ---------- 年度业绩达成 ---------- */
  function achieveCell(v) {
    if (N(v) == null) return '—';
    const c = v >= 100 ? '#2f9e44' : v >= 80 ? '#3b6ff5' : '#e8590c';
    return `<div class="qy-wb-ach"><span>${pct(v)}</span><i><b style="width:${Math.min(100, v)}%;background:${c}"></b></i></div>`;
  }
  function perfPanel(d) {
    const t = (o) => (o && (o.t1 != null || o.t2 != null) ? `${num(o.t1, 0)} / ${num(o.t2, 0)}` : '—');
    const w = (o) => (o && o.weight != null ? `${o.weight}%` : '—');
    const rows = d.performance || [];
    return `<div class="qy-wb-panel-head"><h3>年度业绩达成</h3><span class="qy-wb-note">业绩 = 分配比例 × 项目当年确认收入，实时计算 · 完成百分比按 T1 挑战值计算 · 单项封顶 150%</span></div>
      <div class="qy-table-wrap"><table class="qy-table qy-wb-table"><thead><tr>
        <th>序号</th><th>姓名</th><th>财务权重</th><th>M类 T1/T2</th><th>M权重</th><th>M达成</th><th>M实际(万)</th>
        <th>C类 T1/T2</th><th>C权重</th><th>C达成</th><th>C实际(万)</th><th>整体 T1/T2</th><th>整体权重</th><th>整体实际(万)</th><th>整体达成</th>
        <th>实际完成(万)</th><th>T1得分</th><th>T2得分</th></tr></thead><tbody>
      ${rows.map((p) => `<tr>
        <td class="num">${p.seq ?? '—'}</td><td>${esc(p.name)}${p.proxyFrom ? `<small class="qy-wb-sub">参照 ${esc(p.proxyFrom)}</small>` : ''}</td>
        <td class="num">${p.salaryWeight == null ? '—' : p.salaryWeight + '%'}</td>
        <td class="num">${t(p.m)}</td><td class="num">${w(p.m)}</td><td>${achieveCell(p.achieveM)}</td><td class="num">${num(p.actualM)}</td>
        <td class="num">${t(p.c)}</td><td class="num">${w(p.c)}</td><td>${achieveCell(p.achieveC)}</td><td class="num">${num(p.actualC)}</td>
        <td class="num">${p.overall ? t(p.overall) : '—'}</td><td class="num">${p.overall ? w(p.overall) : '—'}</td>
        <td class="num">${p.overall ? num(p.overall.actual) : '—'}</td><td>${p.overall ? achieveCell(p.overall.achieve) : '—'}</td>
        <td class="num"><b>${num(p.actual)}</b></td><td class="num">${p.scoreT1 ?? '—'}</td><td class="num">${p.scoreT2 ?? '—'}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  /* ---------- 人效分析 ---------- */
  function effPanel(d) {
    const e = d.efficiency || {};
    const kind = S.perfKind;
    const rows = (d.performance || []).map((p) => {
      const cur = kind === 'm' ? p.actualM : p.actualC;
      const target = Number((kind === 'm' ? p.m : p.c)?.t2) || 0;
      return { name: p.name, cur, target, gap: Math.max(0, target - cur), rate: target ? (cur / target) * 100 : null };
    }).sort((a, b) => b.gap - a.gap);
    const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const totalRate = sum('target') ? (sum('cur') / sum('target')) * 100 : null;
    return `<div class="qy-wb-line">
        <span>人效目标 <b>${num(e.perCapitaTarget, 0)} 万/人</b>（分母 ${num(e.headcount, 0)} 人）</span>
        <span>${esc(d.year)} 业绩 <b>${num(e.revenue)} 万</b> → 人效 <b>${num(e.perCapita)} 万/人</b></span>
        <span>业绩合格 ${num(e.revenuePass, 0)} 万 · 冲刺 ${num(e.revenueStretch, 0)} 万</span>
        <span>净利率 ${pct(e.netRate)}（目标 ${e.netRateTarget ?? '—'}%）</span></div>
      <div class="qy-wb-panel-head"><h3>个人目标差距（T2）</h3>${seg([['m', '管理业绩'], ['c', '顾问业绩']], kind, 'perf')}</div>
      <div class="qy-table-wrap"><table class="qy-table qy-wb-table"><thead><tr><th>姓名</th><th>当前业绩(万)</th><th>个人目标 T2(万)</th><th>距目标(万)</th><th>达成率</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${num(r.cur)}</td><td class="num">${num(r.target)}</td><td class="num">${num(r.gap)}</td>
        <td class="num"><span class="${r.rate == null ? '' : r.rate >= 100 ? 'qy-wb-up' : 'qy-wb-warn'}">${r.rate == null ? '—' : pct(r.rate)}</span></td></tr>`).join('')}
      <tr class="qy-wb-total"><td>合计 · ${rows.length} 人</td><td class="num">${num(sum('cur'))}</td><td class="num">${num(sum('target'))}</td><td class="num">${num(sum('gap'))}</td><td class="num">${totalRate == null ? '—' : pct(totalRate)}</td></tr>
      </tbody></table></div>`;
  }

  /* ---------- 人天分布 ---------- */
  function mdPanel(d) {
    const rows = d.manDays?.rows || [];
    const cats = Object.keys(MD_COLORS);
    const totals = Object.fromEntries(cats.map((c) => [c, rows.reduce((s, r) => s + (Number(r.categories?.[c]) || 0), 0)]));
    const all = Object.values(totals).reduce((a, b) => a + b, 0);
    const plan = rows.reduce((s, r) => s + (Number(r.plan) || 0), 0);
    const max = Math.max(1, ...rows.map((r) => Math.max(Number(r.plan) || 0, Number(r.total) || 0)));
    return `<div class="qy-wb-line"><span>计划人天合计 <b>${num(plan, 0)}</b></span><span>实际工时记录 <b>${num(all, 0)}</b></span>
        ${cats.map((c) => `<span>${c} <b>${num(totals[c], 0)}</b>（${all ? fmt2((totals[c] / all) * 100) : '0.00'}%）</span>`).join('')}</div>
      <div class="qy-wb-panel-head"><h3>每人当年人天去向${d.manDays?.scope === 'self' ? '（仅本人）' : ''}</h3><span class="qy-wb-note">条长 = 实际工时，灰底 = 计划人天</span></div>
      <div class="qy-wb-legend">${cats.map((c) => `<i style="--c:${MD_COLORS[c]}"></i>${c}`).join('')}</div>
      <div class="qy-wb-bars md">${rows.length ? rows.map((r) => `<div class="qy-wb-bar md">
        <span class="qy-wb-bar-name">${esc(r.person_name)}${r.departed ? '<small class="qy-wb-sub">离职</small>' : ''}</span>
        <span class="qy-wb-track" style="--plan:${((Number(r.plan) || 0) / max) * 100}%">${cats.map((c) => `<i style="width:${((Number(r.categories?.[c]) || 0) / max) * 100}%;background:${MD_COLORS[c]}"></i>`).join('')}</span>
        <b>${num(r.total, 1)} / ${num(r.plan, 0)}</b>
        <div class="qy-wb-md-detail">${cats.filter((c) => Number(r.categories?.[c])).map((c) => `<span><i style="--c:${MD_COLORS[c]}"></i>${c} <b>${num(r.categories[c], 1)}</b></span>`).join('')}</div>
      </div>`).join('') : '<div class="empty">暂无人天数据</div>'}</div>`;
  }

  /* ---------- 项目台账 ---------- */
  function ledgerPanel(d) {
    const fin = d.scope.finance;
    const q = S.q.trim();
    const list = d.ledger.filter((r) => (!S.stage || r.stage === S.stage)
      && (!q || [r.name, r.company_name, r.pm_name, r.members, r.region, r.note].some((v) => String(v || '').includes(q))));
    const sum = (k) => list.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const counts = Object.fromEntries(STAGES.map((s) => [s, d.ledger.filter((r) => r.stage === s).length]));
    const over = (v) => (N(v) == null ? '—' : `<span class="${v > 0 ? 'qy-wb-bad' : ''}">${num(v)}</span>`);
    const warn = (r) => (r.overdue_status ? `<span class="tag qy-${OVERDUE_CLS[r.overdue_status] || 'mute'}">${esc(r.overdue_status)}</span>${r.overdue_reason ? `<small class="qy-wb-sub">${esc(r.overdue_reason)}</small>` : ''}` : '—');
    const moneyCols = fin ? '<th>总合同额</th><th>已回款</th><th>可回款</th><th>待回款</th>' : '';
    return `<div class="qy-wb-panel-head"><h3>项目台账</h3>
        <div class="qy-wb-tools"><input class="qy-wb-search" placeholder="搜索项目 / 客户 / 负责人" value="${esc(S.q)}" />
        <select class="qy-wb-stage"><option value="">全部阶段（${d.ledger.length}）</option>${STAGES.map((s) => `<option value="${s}" ${S.stage === s ? 'selected' : ''}>${s}（${counts[s]}）</option>`).join('')}</select>
        <span class="qy-wb-note">共 ${list.length} 个项目 · 已排除本年度无业绩且已结束的项目</span></div></div>
      <div class="qy-table-wrap qy-wb-ledger"><table class="qy-table qy-wb-table"><thead><tr><th>项目</th><th>阶段</th><th>计划人天</th><th>实际人天</th><th>超人天</th>${fin ? '<th>成本率</th>' : ''}<th>说明</th><th>超期预警</th>${moneyCols}</tr></thead><tbody>
      <tr class="qy-wb-total"><td>合计 · ${list.length} 个项目</td><td></td><td class="num">${num(sum('plan_man_days'))}</td><td class="num">${num(sum('actual_man_days'))}</td><td class="num">${num(sum('over_man_days'))}</td>${fin ? '<td></td>' : ''}<td></td><td></td>
        ${fin ? `<td class="num">${wan(sum('amount'))}</td><td class="num">${wan(sum('paid'))}</td><td class="num">${wan(sum('receivable'))}</td><td class="num">${wan(sum('pending'))}</td>` : ''}</tr>
      ${list.map((r) => `<tr>
        <td class="qy-wb-proj"><b>${esc(r.name)}</b>${r.priced ? '' : '<em class="qy-wb-tag">未核算</em>'}${r.has_contract ? '' : '<em class="qy-wb-tag pre">未签合同</em>'}
          <small class="qy-wb-sub">${esc([r.company_name, [r.pm_name, r.members].filter(Boolean).join('、')].filter(Boolean).join(' · '))}</small></td>
        <td><span class="tag qy-stage-${STAGE_CLS[r.stage] || 'mute'}">${esc(r.stage || '—')}</span></td>
        <td class="num">${num(r.plan_man_days)}</td><td class="num">${num(r.actual_man_days)}</td><td class="num">${over(r.over_man_days)}</td>
        ${fin ? `<td class="num">${N(r.cost_rate) == null ? "—" : pct(N(r.cost_rate) * 100)}</td>` : ""}
        <td class="qy-wb-noteCell">${esc(r.note || '—')}</td><td>${warn(r)}</td>
        ${fin ? `<td class="num">${r.amount == null ? '—' : wan(r.amount)}</td><td class="num">${r.paid == null ? '—' : wan(r.paid)}</td><td class="num">${r.receivable == null ? '—' : wan(r.receivable)}</td><td class="num">${r.pending == null ? '—' : wan(r.pending)}</td>` : ''}
      </tr>`).join('')}</tbody></table></div>`;
  }

  window.renderQyWorkbench = async function renderQyWorkbench(root) {
    if (window.__qyWbTimer) { clearInterval(window.__qyWbTimer); window.__qyWbTimer = null; }
    root.innerHTML = '<div class="qy-wb"><div class="empty">正在计算工作台…</div></div>';
    let d;
    const tabsOf = (dd) => [
      dd.scope.finance && ['owner', '按负责人看'],
      dd.scope.management && ['perf', '年度业绩达成'],
      dd.scope.management && ['eff', '人效分析'],
      ['md', '人天分布'],
    ].filter(Boolean);

    const render = () => {
      const tabs = tabsOf(d);
      if (!tabs.some(([k]) => k === S.tab)) S.tab = tabs[0][0];
      const panel = { owner: ownerPanel, perf: perfPanel, eff: effPanel, md: mdPanel }[S.tab](d);
      const yi = d.years.indexOf(d.year);
      root.innerHTML = `<div class="qy-wb">
        <div class="qy-wb-top">
          <h2>综合运营工作台</h2><span class="qy-wb-live"><i></i>实时 · 更新于 ${hm(d.generatedAt)}</span>
          <button type="button" class="qy-wb-refresh" title="立即刷新">刷新</button>
          <div class="qy-wb-year"><button type="button" data-yr="${d.years[yi + 1] || ''}" ${d.years[yi + 1] ? '' : 'disabled'}>‹</button><b>${d.year} 年</b><button type="button" data-yr="${d.years[yi - 1] || ''}" ${yi > 0 ? '' : 'disabled'}>›</button></div>
        </div>
        ${d.kpis ? `<div class="qy-wb-caption">财务口径 ${d.year} 年度（${d.header.pricedCount}/${d.header.ledgerCount} 个项目已核算成本，毛利率仅在已核算子集内计算）· 当年人天 ${num(d.header.manDays)} · 费用为当年累计 · 回款含系统内新登记的回款</div>${kpiCards(d.kpis)}` : ''}
        <div class="card qy-wb-card"><div class="qy-wb-tabs">${seg(tabs, S.tab, 'tab')}</div>${panel}</div>
        <div class="card qy-wb-card">${ledgerPanel(d)}</div>
      </div>`;
      const on = (sel, ev, fn) => root.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
      on('[data-tab]', 'click', (e) => { S.tab = e.currentTarget.dataset.tab; render(); });
      on('[data-group]', 'click', (e) => { S.groupBy = e.currentTarget.dataset.group; render(); });
      on('[data-metric]', 'click', (e) => { S.metric = e.currentTarget.dataset.metric; render(); });
      on('[data-perf]', 'click', (e) => { S.perfKind = e.currentTarget.dataset.perf; render(); });
      on('[data-yr]', 'click', (e) => { const y = Number(e.currentTarget.dataset.yr); if (y) { S.year = y; refresh(); } });
      on('.qy-wb-refresh', 'click', () => refresh());
      on('.qy-wb-stage', 'change', (e) => { S.stage = e.target.value; render(); });
      const search = root.querySelector('.qy-wb-search');
      // 中文输入法组合输入期间不重绘（重绘会打断拼音输入），上屏后再筛选
      let composing = false;
      const apply = (el) => {
        S.q = el.value;
        const pos = el.selectionStart;
        render();
        const s2 = root.querySelector('.qy-wb-search');
        if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
      };
      search?.addEventListener('compositionstart', () => { composing = true; });
      search?.addEventListener('compositionend', (e) => { composing = false; apply(e.target); });
      search?.addEventListener('input', (e) => { if (e.isComposing || composing) return; apply(e.target); });
    };
    const refresh = async () => {
      try {
        d = await load(S.year);
        S.year = d.year;
        if (root.isConnected) render();
      } catch (e) {
        root.innerHTML = `<div class="qy-wb"><div class="card"><div class="empty">${esc(e.message)}</div></div></div>`;
      }
    };
    await refresh();
    window.__qyWbTimer = setInterval(() => {
      if (!root.isConnected || !root.querySelector('.qy-wb')) { clearInterval(window.__qyWbTimer); window.__qyWbTimer = null; return; }
      if (document.visibilityState === 'visible' && document.activeElement?.className !== 'qy-wb-search') refresh();
    }, 60000);
  };
})();
