/* 投资决策投票：项目 + 基金 + 投委名单，同步表决 */
(function () {
  const VS = window.__projectVoteState || (window.__projectVoteState = {
    tab: 'initiated', initiated: [], pending: [], pendingCount: 0, busy: false,
  });
  const vEsc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const vTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const vShort = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const roleName = (role) => (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[role]) || role || '投委';
  const decisionLabel = (d) => ({ agree: '同意', oppose: '反对', abstain: '弃权' }[d] || '未投票');
  const decisionClass = (d) => ({ agree: 'agree', oppose: 'oppose', abstain: 'abstain' }[d] || 'waiting');
  const clearVoteTodo = (id) => {
    const card = document.querySelector(`.vote-todo-card[data-rem-key="vote:${id}"]`);
    if (card) card.remove();
  };
  const moneyWan = (v) => {
    if (v == null || v === '') return '—';
    const n = Number(v) / 10000;
    return Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
  };
  const sharesWan = (v) => {
    if (v == null || v === '') return '—';
    const n = Number(v) / 10000;
    return Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—';
  };
  function rerender() {
    if (typeof window.renderApp === 'function') window.renderApp();
  }
  function toast(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
  }

  async function refreshVotes() {
    const [initiated, pending] = await Promise.all([
      window.api('/project-votes?tab=initiated'),
      window.api('/project-votes?tab=pending'),
    ]);
    VS.initiated = initiated.data || [];
    VS.pending = pending.data || [];
    VS.pendingCount = Number(pending.pending_count || 0);
  }

  function renderTabs(body) {
    body.innerHTML = `<div class="page-tabs" role="tablist">
      <button class="page-tab ${VS.tab === 'initiated' ? 'active' : ''}" data-vote-tab="initiated" type="button">我发起的 <em>${VS.initiated.length}</em></button>
      <button class="page-tab ${VS.tab === 'pending' ? 'active' : ''}" data-vote-tab="pending" type="button">待我投票 <em>${VS.pendingCount || VS.pending.length}</em></button>
    </div>
    <div id="votePane"></div>`;
  }

  function paintTabs(body) {
    body.querySelectorAll('[data-vote-tab]').forEach((b) => b.classList.toggle('active', b.dataset.voteTab === VS.tab));
    const initiated = body.querySelector('[data-vote-tab="initiated"] em');
    const pending = body.querySelector('[data-vote-tab="pending"] em');
    if (initiated) initiated.textContent = VS.initiated.length;
    if (pending) pending.textContent = VS.pendingCount || VS.pending.length;
  }

  function paneHtml() {
    const list = VS.tab === 'pending' ? VS.pending : VS.initiated;
    const isPending = VS.tab === 'pending';
    return `<div class="card vote-card-wrap">
      <div class="vote-card-head">
        <div><h3>${isPending ? '待我投票' : '我发起的'} <span class="appr-count">${list.length}</span></h3></div>
        <div class="vote-legend"><span><i class="agree"></i>同意</span><span><i class="oppose"></i>反对</span><span><i class="abstain"></i>弃权</span><span><i class="waiting"></i>未投</span></div>
      </div>
      ${list.length ? `<div class="vote-list">${list.map(voteCard).join('')}</div>` : `<div class="empty vote-empty">${isPending ? '暂无推送给你的投票。' : '还没有发起过投票。'}</div>`}
    </div>`;
  }

  function voteCard(v) {
    const pending = v.status === 'pending';
    const statusClass = v.status === 'passed' ? 'passed' : v.status === 'rejected' ? 'rejected' : v.status === 'closed' ? 'closed' : 'pending';
    const statusText = v.status === 'passed' ? '已通过' : v.status === 'rejected' ? '未通过' : v.status === 'closed' ? '已关闭' : '投票中';
    const members = Array.isArray(v.committee) ? v.committee : [];
    const decisionFields = v.vote_type === '投决投票' ? `
      <div class="vote-metrics">
        <div><span>投资金额</span><b>${moneyWan(v.investment_amount)} <em>万元</em></b></div>
        <div><span>获得股份数</span><b>${sharesWan(v.shares_acquired)} <em>万股</em></b></div>
        <div><span>投前估值</span><b>${moneyWan(v.pre_money_valuation)} <em>万元</em></b></div>
      </div>` : v.vote_type === '退出投票' ? `
      <div class="vote-metrics">
        <div><span>退出价格</span><b>${v.exit_price == null ? '—' : Number(v.exit_price).toLocaleString('zh-CN', { maximumFractionDigits: 2 })} <em>元/股</em></b></div>
        <div><span>卖出股份数</span><b>${sharesWan(v.shares_sold)} <em>万股</em></b></div>
        <div><span>退出估值</span><b>${moneyWan(v.exit_valuation)} <em>万元</em></b></div>
      </div>` : '';
    return `<article class="vote-card ${statusClass}">
      <div class="vote-card-top">
        <div class="vote-type ${v.vote_type === '投决投票' ? 'decision' : v.vote_type === '退出投票' ? 'exit' : 'initiation'}">${vEsc(v.vote_type)}</div>
        <div class="vote-title"><h3>${vEsc(v.title || `${v.project_name || ''} · ${v.vote_type}`)}</h3>
          <div class="vote-meta">
            <span><b>项目</b>${vEsc(v.project_name || '—')}</span>
            <span><b>基金</b>${vEsc(v.fund_name || '—')}</span>
            <span><b>投票时间</b>${vTime(v.created_at)}</span>
            <span><b>发起人</b>${vEsc(v.creator_name || '—')}</span>
          </div></div>
        <div class="vote-status ${statusClass}">${statusText}</div>
      </div>
      ${decisionFields}
      <div class="vote-tally">
        <div class="vote-tally-item agree"><b>${v.counts.agree}</b><span>同意</span></div>
        <div class="vote-tally-item oppose"><b>${v.counts.oppose}</b><span>反对</span></div>
        <div class="vote-tally-item abstain"><b>${v.counts.abstain}</b><span>弃权</span></div>
        <div class="vote-tally-item waiting"><b>${v.counts.unvoted}</b><span>未投</span></div>
        <div class="vote-tally-progress"><span>已投 ${v.counts.voted} / ${v.counts.total}</span><div><i style="width:${v.counts.total ? Math.round((v.counts.voted / v.counts.total) * 100) : 0}%"></i></div></div>
      </div>
      <div class="vote-name-lists">
        <div><span>同意名单</span><p>${vEsc(v.agree_names || '暂无')}</p></div>
        <div><span>反对名单</span><p>${vEsc(v.oppose_names || '暂无')}</p></div>
        <div><span>弃权名单</span><p>${vEsc(v.abstain_names || '暂无')}</p></div>
      </div>
      <div class="vote-committee">
        <div class="vote-committee-title">投委名单 <em>${members.length} 人</em><span>票型实时同步</span></div>
        <div class="vote-committee-list">
          ${members.map((m) => `<span class="vote-member ${decisionClass(m.decision)}" title="${vEsc(decisionLabel(m.decision))}${m.voted_at ? ' · ' + vTime(m.voted_at) : ''}">
            <b>${m.avatar ? `<img src="${vEsc(m.avatar)}" alt="" />` : vEsc((m.full_name || '').slice(0, 1))}</b>
            <span>${vEsc(m.full_name || '')}<em>${vEsc(decisionLabel(m.decision))}${m.voted_at ? ' · ' + vShort(m.voted_at) : ''}</em></span>
          </span>`).join('')}
        </div>
      </div>
      <div class="vote-card-foot">
        <div class="vote-result-note">${v.status === 'pending'
          ? (v.can_vote ? '轮到你投票：提交后不可修改。' : (v.my_decision ? `你已投「${decisionLabel(v.my_decision)}」，等待其他投委。` : '等待投委表决。'))
          : v.status === 'closed'
            ? '本轮投票未通过且已关闭，可重新发起该类投票。'
            : vEsc(v.result_remark || (v.status === 'passed' ? '全体投委已表决，结果通过。' : '全体投委已表决，结果未通过。'))}</div>
        <div class="vote-card-actions">
          ${v.can_vote ? `<button class="vote-ballot agree" data-ballot="${v.id}" data-decision="agree">${window.OA_LIST_ICONS.check}<span>同意</span></button>
            <button class="vote-ballot oppose" data-ballot="${v.id}" data-decision="oppose">${window.OA_LIST_ICONS.close}<span>反对</span></button>
            <button class="vote-ballot abstain" data-ballot="${v.id}" data-decision="abstain">${window.OA_LIST_ICONS.abstain}<span>弃权</span></button>` : ''}
          ${v.can_close ? `<button class="btn sm subtle vote-close" data-close-vote="${v.id}">关闭投票</button>` : ''}
        </div>
      </div>
    </article>`;
  }

  async function renderProjectVotes(root) {
    root.innerHTML = pageHead('投资决策投票');
    const body = document.createElement('div');
    body.className = 'page-body vote-page';
    root.appendChild(body);
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    try {
      await refreshVotes();
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${vEsc(e.message)}</div></div>`;
      return;
    }
    const paint = () => {
      renderTabs(body);
      paintTabs(body);
      const pane = body.querySelector('#votePane');
      pane.innerHTML = paneHtml();
      bindCards(body, paint);
    };
    paint();
  }

  function bindCards(body, repaint) {
    body.querySelectorAll('[data-vote-tab]').forEach((b) => b.onclick = () => {
      if (VS.tab === b.dataset.voteTab) return;
      VS.tab = b.dataset.voteTab;
      paintTabs(body);
      const pane = body.querySelector('#votePane');
      pane.innerHTML = paneHtml();
      bindCards(body, repaint);
    });
    body.querySelectorAll('[data-close-vote]').forEach((btn) => btn.addEventListener('click', async () => {
      if (VS.busy) return;
      const vote = [...VS.initiated, ...VS.pending].find((v) => v.id === btn.dataset.closeVote);
      if (!vote) return;
      const ok = await confirmDialog({
        title: '关闭投票',
        message: `「${vote.title}」本轮未通过，关闭后可重新发起同类投票。确认关闭？`,
        okText: '关闭投票',
      });
      if (!ok) return;
      VS.busy = true;
      btn.disabled = true;
      try {
        const d = await window.api(`/project-votes/${vote.id}/close`, { method: 'POST' });
        clearVoteTodo(vote.id);
        toast(d.notify || '投票已关闭');
        await refreshVotes();
        repaint();
      } catch (e) {
        btn.disabled = false;
        toast(e.message, 'err');
      } finally {
        VS.busy = false;
      }
    }));

    body.querySelectorAll('[data-ballot]').forEach((btn) => btn.addEventListener('click', async () => {
      if (VS.busy) return;
      const vote = [...VS.initiated, ...VS.pending].find((v) => v.id === btn.dataset.ballot);
      if (!vote) return;
      const decision = btn.dataset.decision;
      const ok = await confirmDialog({
        title: '确认投票',
        message: `确认对「${vote.title}」投出「${decisionLabel(decision)}」票？提交后不可修改。`,
        okText: '确认投票',
        danger: decision === 'oppose',
      });
      if (!ok) return;
      VS.busy = true;
      btn.disabled = true;
      try {
        const d = await window.api(`/project-votes/${vote.id}/ballot`, { method: 'POST', body: { decision } });
        clearVoteTodo(vote.id);
        toast(d.notify || '投票已提交');
        await refreshVotes();
        repaint();
      } catch (e) {
        btn.disabled = false;
        toast(e.message, 'err');
      } finally {
        VS.busy = false;
      }
    }));
  }

  async function openVoteCreate(preProjectId, onDone) {
    let projects = [];
    let funds = [];
    try {
      const [p, f] = await Promise.all([window.api('/projects'), window.api('/funds')]);
      projects = p.data || [];
      funds = f.data || [];
    } catch (e) { toast(e.message, 'err'); return; }
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const now = new Date();
    mask.innerHTML = `<div class="modal vote-create-modal">
      <div class="modal-head"><h3>发起投票</h3><button type="button" class="x" id="vcClose">✕</button></div>
      <div class="vote-create-time">投票时间：${vTime(now.toISOString())}（创建时自动记录）</div>
      <div class="form-grid">
        <div><label class="hint">关联项目 *</label><select id="vcProject"><option value="">请选择项目</option>${projects.map((p) => `<option value="${p.id}" ${p.id === preProjectId ? 'selected' : ''}>${vEsc(p.name)}</option>`).join('')}</select></div>
        <div><label class="hint">关联基金 *</label><select id="vcFund"><option value="">请选择基金</option>${funds.map((f) => `<option value="${f.id}">${vEsc(f.name)}</option>`).join('')}</select></div>
        <div class="full"><label class="hint">投票类型 *</label>
          <div class="vote-type-picker">
            <button type="button" class="vote-type-opt active" data-vtype="立项投票"><b>立项投票</b><span>是否进入立项</span></button>
            <button type="button" class="vote-type-opt" data-vtype="投决投票"><b>投决投票</b><span>投资金额与估值</span></button>
            <button type="button" class="vote-type-opt" data-vtype="退出投票"><b>退出投票</b><span>退出价格与股份</span></button>
          </div>
          <input type="hidden" id="vcType" value="立项投票" />
        </div>
        <div class="full"><label class="hint">投票主题</label><input id="vcTitle" maxlength="120" placeholder="选择项目后自动生成，也可手动修改" /></div>
      </div>
      <div class="vote-spec" id="vcDecisionSpec" style="display:none">
        <h4>投决要素</h4>
        <div class="form-grid">
          <div><label class="hint">投资金额（万元）*</label><input id="vcAmount" type="number" min="0" step="0.01" /></div>
          <div><label class="hint">获得股份数（万股）*</label><input id="vcShares" type="number" min="0" step="0.01" /></div>
          <div><label class="hint">投前估值（万元）*</label><input id="vcPreMoney" type="number" min="0" step="0.01" /></div>
        </div>
      </div>
      <div class="vote-spec" id="vcExitSpec" style="display:none">
        <h4>退出要素</h4>
        <div class="form-grid">
          <div><label class="hint">退出价格（元/股）*</label><input id="vcExitPrice" type="number" min="0" step="0.01" /></div>
          <div><label class="hint">卖出股份数（万股）*</label><input id="vcExitShares" type="number" min="0" step="0.01" /></div>
          <div><label class="hint">退出估值（万元）*</label><input id="vcExitValuation" type="number" min="0" step="0.01" /></div>
        </div>
      </div>
      <div class="vote-committee-preview" id="vcCommitteeBox">
        <div class="vote-committee-preview-title">投委名单 <span id="vcCommitteeCount">—</span></div>
        <div class="empty" style="padding:8px 0">选择基金后自动带出该基金投委名单</div>
      </div>
      <div class="err" id="vcErr"></div>
      <div class="form-actions"><button class="btn subtle" id="vcCancel">取消</button><button class="btn" id="vcSave">发起投票</button></div>
    </div>`;
    document.body.appendChild(mask);
    const q = (s) => mask.querySelector(s);
    const close = () => mask.remove();
    q('#vcClose').onclick = close;
    q('#vcCancel').onclick = close;
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });

    const fundById = (id) => funds.find((f) => f.id === id);
    const committeeOf = (fund) => (Array.isArray(fund && fund.committee) ? fund.committee : []);
    const syncFundFromProject = () => {
      const project = projects.find((p) => p.id === q('#vcProject').value);
      if (project && project.fund_id && funds.some((f) => f.id === project.fund_id)) q('#vcFund').value = project.fund_id;
      updateCommittee();
    };
    const updateCommittee = () => {
      const fund = fundById(q('#vcFund').value);
      const members = committeeOf(fund);
      const issue = !members.length ? '该基金尚未配置投委名单' : (members.length < 3 ? '投委不足 3 人' : (members.length % 2 === 0 ? '投委人数必须为奇数' : ''));
      q('#vcCommitteeBox').innerHTML = `<div class="vote-committee-preview-title">投委名单 <span>${fund ? `${members.length} 人` : '—'}</span></div>
        ${members.length ? `<div class="vote-committee-preview-list">${members.map((m) => `<span class="vote-member waiting"><b>${m.avatar ? `<img src="${vEsc(m.avatar)}" alt="" />` : vEsc((m.full_name || '').slice(0, 1))}</b><span>${vEsc(m.full_name || '')}<em>${vEsc(m.role || '投委')}</em></span></span>`).join('')}</div>`
          : fund ? '<div class="vote-committee-warn">该基金尚未配置投委名单。请先到基金配置中设置后，再发起投票。</div>'
            : '<div class="empty" style="padding:8px 0">选择基金后自动带出该基金投委名单</div>'}
        ${issue && members.length ? `<div class="vote-committee-warn">${vEsc(issue)}，请先到基金配置中修正。</div>` : ''}`;
    };
    const updateType = () => {
      const type = q('#vcType').value;
      q('#vcDecisionSpec').style.display = type === '投决投票' ? '' : 'none';
      q('#vcExitSpec').style.display = type === '退出投票' ? '' : 'none';
      q('#vcTitle').placeholder = `${projects.find((p) => p.id === q('#vcProject').value)?.name || '项目'} · ${type}`;
      if (!q('#vcTitle').dataset.dirty) {
        const p = projects.find((x) => x.id === q('#vcProject').value);
        q('#vcTitle').value = p ? `${p.name} · ${type}` : '';
      }
    };
    q('#vcProject').onchange = () => { syncFundFromProject(); updateType(); };
    q('#vcFund').onchange = updateCommittee;
    q('#vcTitle').addEventListener('input', () => { q('#vcTitle').dataset.dirty = '1'; });
    mask.querySelectorAll('[data-vtype]').forEach((b) => b.addEventListener('click', () => {
      q('#vcType').value = b.dataset.vtype;
      mask.querySelectorAll('[data-vtype]').forEach((x) => x.classList.toggle('active', x === b));
      updateType();
    }));
    if (preProjectId) syncFundFromProject();
    updateType();
    updateCommittee();

    q('#vcSave').onclick = async () => {
      const err = q('#vcErr');
      err.textContent = '';
      const projectId = q('#vcProject').value;
      const fundId = q('#vcFund').value;
      const type = q('#vcType').value;
      if (!projectId) { err.textContent = '请选择关联项目'; return; }
      if (!fundId) { err.textContent = '请选择关联基金'; return; }
      const fund = fundById(fundId);
      if (!committeeOf(fund).length) { err.textContent = '该基金尚未配置投委名单，请先在基金配置中设置'; return; }
      if (committeeOf(fund).length < 3) { err.textContent = '该基金投委不足 3 人，请先在基金配置中补足'; return; }
      if (committeeOf(fund).length % 2 === 0) { err.textContent = '该基金投委人数必须为奇数，请先在基金配置中调整'; return; }
      const payload = { project_id: projectId, fund_id: fundId, vote_type: type, title: q('#vcTitle').value.trim() };
      if (type === '投决投票') {
        const amount = Number(q('#vcAmount').value);
        const shares = Number(q('#vcShares').value);
        const pre = Number(q('#vcPreMoney').value);
        if (!(amount > 0) || !(shares > 0) || !(pre > 0)) { err.textContent = '请填写投资金额、获得股份数和投前估值'; return; }
        payload.investment_amount = amount * 10000;
        payload.shares_acquired = shares * 10000;
        payload.pre_money_valuation = pre * 10000;
      }
      if (type === '退出投票') {
        const price = Number(q('#vcExitPrice').value);
        const shares = Number(q('#vcExitShares').value);
        const valuation = Number(q('#vcExitValuation').value);
        if (!(price > 0) || !(shares > 0) || !(valuation > 0)) { err.textContent = '请填写退出价格、卖出股份数和退出估值'; return; }
        payload.exit_price = price;
        payload.shares_sold = shares * 10000;
        payload.exit_valuation = valuation * 10000;
      }
      const btn = q('#vcSave');
      btn.disabled = true;
      btn.textContent = '发起中…';
      try {
        const r = await window.api('/project-votes', { method: 'POST', body: payload });
        close();
        toast(`投票已发起，已推送给 ${r.data.counts.total} 位投委`);
        if (onDone) await onDone();
        else rerender();
      } catch (e) {
        btn.disabled = false;
        btn.textContent = '发起投票';
        err.textContent = e.message;
      }
    };
  }

  window.renderProjectVotes = renderProjectVotes;
  window.openProjectVoteCreate = openVoteCreate;
})();
