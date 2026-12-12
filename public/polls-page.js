/* 团队协同 · 投票 */
(function () {
  const PS = window.__pollState || (window.__pollState = { filter: 'active', polls: [], selection: {} });
  const pEsc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (iso) => {
    if (!iso) return '不设截止';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const relDeadline = (iso) => {
    if (!iso) return '长期有效';
    const diff = new Date(iso).getTime() - Date.now();
    if (diff <= 0) return '已截止';
    const h = Math.floor(diff / 3600000);
    if (h < 24) return `剩余 ${Math.max(1, h)} 小时`;
    return `剩余 ${Math.floor(h / 24)} 天`;
  };
  const roleName = (r) => (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[r]) || r || '';
  function tip(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    const el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:22px;transform:translateX(-50%);z-index:99999;padding:9px 14px;border-radius:8px;font-size:12px;color:' + (kind === 'err' ? '#fff' : '#153b22') + ';background:' + (kind === 'err' ? '#b3261e' : '#e4f7ea') + ';box-shadow:0 6px 22px rgba(0,0,0,.18)';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  function head(title, desc, actions) {
    if (typeof pageHead === 'function') return pageHead(title, desc, actions || '');
    return `<div class="topbar"><div><h2 style="font-size:20px">${pEsc(title)}</h2><div class="desc">${pEsc(desc || '')}</div></div><div class="actions">${actions || ''}</div></div>`;
  }
  function rerender() { if (typeof window.renderApp === 'function') window.renderApp(); else if (typeof renderApp === 'function') renderApp(); }

  function myOptions(poll) {
    if (!poll) return [];
    return (poll.options || []).filter((o) => o.mine).map((o) => o.id);
  }

  async function renderTeamPolls(root) {
    root.innerHTML = head('投票', '团队决策与意见征集 · 发起投票、实时查看结果', '<button class="btn" id="pollNew">＋ 发起投票</button>');
    const body = document.createElement('div');
    body.className = 'page-body polls-page';
    root.appendChild(body);
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    const newBtn = root.querySelector('#pollNew');
    if (newBtn) newBtn.onclick = () => openPollCreate();
    try {
      const d = await window.api('/team-polls');
      PS.polls = d.data || [];
      PS.selection = {};
      PS.polls.forEach((p) => PS.selection[p.id] = myOptions(p));
      renderPollBody(body);
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${pEsc(e.message)}</div></div>`;
    }
  }

  async function reloadPolls(body) {
    try {
      const d = await window.api('/team-polls');
      PS.polls = d.data || [];
      PS.polls.forEach((p) => { if (p.voted) PS.selection[p.id] = myOptions(p); });
      renderPollBody(body);
    } catch (e) { tip(e.message, 'err'); }
  }

  function renderPollBody(body) {
    const all = PS.polls || [];
    const active = all.filter((p) => p.status === 'active');
    const closed = all.filter((p) => p.status !== 'active');
    const list = PS.filter === 'all' ? all : PS.filter === 'closed' ? closed : active;
    body.innerHTML = `
      <div class="poll-list-card">
        <div class="poll-list-head">
          <h3>团队投票 <em>共 ${all.length} 项</em></h3>
          <div class="poll-toolbar">
            <button class="poll-filter ${PS.filter === 'active' ? 'on' : ''}" data-pfilter="active">进行中</button>
            <button class="poll-filter ${PS.filter === 'closed' ? 'on' : ''}" data-pfilter="closed">已结束</button>
            <button class="poll-filter ${PS.filter === 'all' ? 'on' : ''}" data-pfilter="all">全部</button>
          </div>
        </div>
        ${list.length ? `<div class="poll-grid">${list.map(renderPollCard).join('')}</div>` : '<div class="poll-empty">暂无投票。点击右上角「发起投票」，让团队一起做选择。</div>'}
        <div class="poll-foot-note">投票结果实时汇总；单选只能选择一项，多选可同时选择多项。发起人可随时结束投票。</div>
      </div>`;
    body.querySelectorAll('[data-pfilter]').forEach((b) => b.onclick = () => { PS.filter = b.dataset.pfilter; renderPollBody(body); });
    body.querySelectorAll('.poll-card').forEach(bindPollCard);
  }

  function renderPollCard(p) {
    const selected = PS.selection[p.id] || [];
    const total = (p.options || []).reduce((s, o) => s + Number(o.votes || 0), 0);
    const active = p.status === 'active';
    return `<article class="poll-card ${active ? '' : 'closed'}" data-poll="${p.id}">
      <div class="poll-card-top">
        <div class="poll-status ${active ? 'active' : 'closed'}">${active ? '进行中' : '已结束'}</div>
        <div class="poll-kind">${p.mode === 'multi' ? '多选' : '单选'}</div>
        ${p.voted ? '<div class="poll-voted">已投票</div>' : ''}
      </div>
      <h3 class="poll-title">${pEsc(p.title)}</h3>
      ${p.description ? `<p class="poll-desc">${pEsc(p.description)}</p>` : ''}
      <div class="poll-meta">
        <span>${pEsc(p.creator_name || '—')} 发起</span>
        <span>${pEsc(p.status === 'active' ? relDeadline(p.closes_at) : '已结束')}</span>
        <span>${p.voters || 0} 人参与</span>
      </div>
      <div class="poll-options">
        ${(p.options || []).map((o) => {
          const on = selected.includes(o.id);
          const pct = total ? Math.round((Number(o.votes || 0) / total) * 100) : 0;
          return `<button class="poll-option ${on ? 'selected' : ''} ${active ? '' : 'readonly'}" data-opt="${o.id}" ${active ? '' : 'disabled'}>
            <span class="poll-dot ${p.mode === 'multi' ? 'multi' : ''}">${on ? '✓' : ''}</span>
            <span class="poll-option-main">
              <span class="poll-option-line"><b>${pEsc(o.label)}</b><em>${o.votes || 0} 票 · ${pct}%</em></span>
              <span class="poll-bar"><i style="width:${pct}%"></i></span>
            </span>
          </button>`;
        }).join('')}
      </div>
      <div class="poll-card-foot">
        <span class="poll-deadline">${p.status === 'active' ? (p.closes_at ? '截止 ' + fmtDate(p.closes_at) : '不设截止时间') : '投票已结束'}</span>
        <div class="poll-actions">
          ${active ? `<button class="poll-submit" data-submit="${p.id}" ${selected.length ? '' : 'disabled'}>${p.voted ? '更新投票' : '提交投票'}</button>` : ''}
          ${p.can_close && active ? `<button class="poll-close" data-close="${p.id}">结束投票</button>` : ''}
        </div>
      </div>
    </article>`;
  }

  function bindPollCard(card) {
    const poll = PS.polls.find((p) => p.id === card.dataset.poll);
    if (!poll) return;
    card.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.onclick = () => {
        if (poll.status !== 'active') return;
        const id = btn.dataset.opt;
        const cur = PS.selection[poll.id] || [];
        let next;
        if (poll.mode === 'multi') next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
        else next = [id];
        PS.selection[poll.id] = next;
        card.querySelectorAll('[data-opt]').forEach((b) => {
          const on = next.includes(b.dataset.opt);
          b.classList.toggle('selected', on);
          const dot = b.querySelector('.poll-dot');
          if (dot) dot.textContent = on ? '✓' : '';
        });
        const submit = card.querySelector('[data-submit]');
        if (submit) submit.disabled = !next.length;
      };
    });
    const submit = card.querySelector('[data-submit]');
    if (submit) submit.onclick = async () => {
      const ids = PS.selection[poll.id] || [];
      if (!ids.length) return;
      submit.disabled = true;
      try {
        await window.api('/team-polls/' + poll.id + '/vote', { method: 'POST', body: { option_ids: ids } });
        tip(poll.voted ? '投票已更新' : '投票已提交');
        const body = card.closest('.polls-page');
        if (body) reloadPolls(body);
      } catch (e) { submit.disabled = false; tip(e.message, 'err'); }
    };
    const close = card.querySelector('[data-close]');
    if (close) close.onclick = async () => {
      if (!confirm(`确认结束「${poll.title}」？结束后不能再投票。`)) return;
      try {
        await window.api('/team-polls/' + poll.id, { method: 'PATCH', body: { status: 'closed' } });
        tip('投票已结束');
        const body = card.closest('.polls-page');
        if (body) reloadPolls(body);
      } catch (e) { tip(e.message, 'err'); }
    };
  }

  function openPollCreate() {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(18, 0, 0, 0);
    mask.innerHTML = `<div class="modal settings-modal poll-modal">
      <h3>发起投票</h3>
      <div class="settings-modal-head-note">投票发起后团队成员可在「团队协同 → 投票」中参与。单选适合确定方案，多选适合收集偏好；结束前可修改自己的选择。</div>
      <div class="settings-grid">
        <div class="settings-field full"><label>投票主题</label><input id="pollTitle" placeholder="例如：下周团建地点选择" maxlength="80" /></div>
        <div class="settings-field full"><label>说明（可选）</label><textarea id="pollDesc" placeholder="补充背景、投票规则或注意事项"></textarea></div>
        <div class="settings-field"><label>投票方式</label><select id="pollMode"><option value="single">单选 · 只能选一项</option><option value="multi">多选 · 可选多项</option></select></div>
        <div class="settings-field"><label>截止时间（可选）</label><input id="pollDeadline" type="datetime-local" value="${toLocalInput(tomorrow)}" /></div>
      </div>
      <div class="settings-section-title">投票选项</div>
      <div class="poll-option-editor" id="pollOptionEditor">
        <div class="poll-option-row"><span>1</span><input class="pollOptionInput" placeholder="选项 1" maxlength="80" /><button type="button" class="poll-row-del" disabled>删除</button></div>
        <div class="poll-option-row"><span>2</span><input class="pollOptionInput" placeholder="选项 2" maxlength="80" /><button type="button" class="poll-row-del" disabled>删除</button></div>
      </div>
      <button type="button" class="poll-add-option" id="pollAddOption">＋ 添加选项</button>
      <div class="err" id="pollErr"></div>
      <div class="form-actions" style="margin-top:14px"><button class="btn subtle" id="pollCancel">取消</button><button class="btn" id="pollSave">发起投票</button></div>
    </div>`;
    document.body.appendChild(mask);
    const q = (s) => mask.querySelector(s);
    const renumber = () => {
      [...mask.querySelectorAll('.poll-option-row')].forEach((row, i) => {
        row.querySelector('span').textContent = i + 1;
        row.querySelector('.poll-row-del').disabled = mask.querySelectorAll('.poll-option-row').length <= 2;
      });
    };
    q('#pollAddOption').onclick = () => {
      const rows = mask.querySelectorAll('.poll-option-row').length;
      if (rows >= 10) { q('#pollErr').textContent = '最多支持 10 个选项'; return; }
      const row = document.createElement('div');
      row.className = 'poll-option-row';
      row.innerHTML = `<span>${rows + 1}</span><input class="pollOptionInput" placeholder="选项 ${rows + 1}" maxlength="80" /><button type="button" class="poll-row-del">删除</button>`;
      q('#pollOptionEditor').appendChild(row);
      row.querySelector('.poll-row-del').onclick = () => { row.remove(); renumber(); };
      row.querySelector('input').focus();
      renumber();
    };
    mask.querySelectorAll('.poll-row-del').forEach((b) => b.onclick = () => { b.closest('.poll-option-row').remove(); renumber(); });
    q('#pollCancel').onclick = () => mask.remove();
    q('#pollSave').onclick = async () => {
      const err = q('#pollErr');
      err.textContent = '';
      const title = q('#pollTitle').value.trim();
      const labels = [...mask.querySelectorAll('.pollOptionInput')].map((x) => x.value.trim()).filter(Boolean);
      if (!title) { err.textContent = '请填写投票主题'; return; }
      if (labels.length < 2) { err.textContent = '至少填写两个选项'; return; }
      const payload = {
        title,
        description: q('#pollDesc').value.trim(),
        mode: q('#pollMode').value,
        closes_at: q('#pollDeadline').value ? new Date(q('#pollDeadline').value).toISOString() : null,
        options: labels,
      };
      try {
        await window.api('/team-polls', { method: 'POST', body: payload });
        mask.remove(); tip('投票已发起'); rerender();
      } catch (e) { err.textContent = e.message; }
    };
    q('#pollTitle').focus();
  }

  window.renderTeamPolls = renderTeamPolls;
})();
