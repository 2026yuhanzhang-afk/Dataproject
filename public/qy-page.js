/* 乔云业务系统：对话登记、确认中心、经营看板、经营台账、知识卡
   后端接口见 docs/新系统/04-接口设计.md；写操作一律走 /api/qy/proposals（确认卡片三段式）。 */
(() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = (k) => (window.uiActionIconSvg ? window.uiActionIconSvg(k) : '');
  const btn = (kind, text, attrs = '', cls = 'btn sm') => `<button class="${cls} qy-act" data-kind="${kind}" ${attrs}>${icon(kind)}<span>${esc(text)}</span></button>`;
  const money = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const day = (v) => (v ? String(v).slice(0, 10) : '—');
  const tip = (m, bad) => (window.kbTip ? window.kbTip(m, bad ? 'error' : 'ok') : (bad ? alert(m) : console.log(m)));
  const me = () => (typeof state !== 'undefined' && state.user) || {};
  const STATUS = { pending: '待确认', executed: '已执行', rejected: '已驳回', failed: '失败', undone: '已撤销', cancelled: '已撤回' };
  const KSTATUS = { draft: '草稿', review: '待评审', adopted: '已采纳', rejected: '已驳回', archived: '已归档' };

  async function call(path, opts) { return (await api(path, opts)).data; }

  function head(title, actions = '') {
    return typeof pageHead === 'function' ? pageHead(title, '', actions) : `<div class="topbar"><h2>${esc(title)}</h2><div class="actions">${actions}</div></div>`;
  }

  // 弹窗：标题栏固定顶部，操作按钮贴标题右侧，关闭叉在右上角，底部不放按钮（弹窗设计铁律）
  function modal(title, bodyHtml, actionsHtml = '', width = 720) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal qy-modal" style="max-width:${width}px">
      <div class="qy-modal-head"><h3>${esc(title)}</h3><div class="qy-modal-actions">${actionsHtml}</div>
        <button class="qy-modal-close" data-close aria-label="关闭">×</button></div>
      <div class="qy-modal-body">${bodyHtml}</div></div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    return { mask, close, q: (s) => mask.querySelector(s), qa: (s) => [...mask.querySelectorAll(s)] };
  }

  function table(columns, rows, fmt = {}) {
    if (!rows.length) return '<div class="empty">暂无数据</div>';
    return `<div class="qy-table-wrap"><table class="qy-table"><thead><tr>${columns.map((c) => `<th>${esc(c.label || c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${columns.map((c) => {
        const key = c.key || c;
        const f = fmt[key] || c.fmt;
        const v = f ? f(r[key], r) : r[key];
        const num = c.num || typeof r[key] === 'number' || (typeof r[key] === 'string' && /^-?\d+(\.\d+)?$/.test(r[key]) && /金额|回款|收入|成本|毛利|amount|received|invoiced/.test(key));
        return `<td class="${num ? 'num' : ''}">${v == null || v === '' ? '—' : (f ? v : esc(num ? money(v) : v))}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  /* ---------------- 卡片字段渲染（同一份 form_schemas 驱动） ---------------- */
  function fieldInput(f, value, display, candidates, editable) {
    const v = value == null ? '' : value;
    if (!editable) {
      let shown = display?.[f.key] || v;
      if (f.type === 'money') shown = money(v);
      if (f.type === 'json') shown = v ? JSON.stringify(v) : '';
      return `<div class="qy-field"><label>${esc(f.label)}</label><div class="qy-val">${esc(shown === '' ? '—' : shown)}</div></div>`;
    }
    const req = f.required ? ' <i class="qy-req">*</i>' : '';
    let input;
    if (f.type === 'enum') {
      input = `<select data-key="${f.key}"><option value="">请选择</option>${f.options.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else if (f.type.startsWith('ref:')) {
      const opts = (candidates?.[f.key] || []).slice();
      if (v && !opts.find((o) => o.id === v)) opts.unshift({ id: v, label: display?.[f.key] || v });
      input = `<select data-key="${f.key}" data-ref="${f.type.slice(4)}"><option value="">请选择</option>${opts.map((o) => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
        <input class="qy-ref-search" data-for="${f.key}" placeholder="请输入" />`;
    } else if (f.type === 'date') {
      input = `<input type="date" data-key="${f.key}" value="${esc(v)}" />`;
    } else if (f.type === 'json') {
      input = `<input data-key="${f.key}" value="${esc(v ? JSON.stringify(v) : '')}" placeholder="请输入" />`;
    } else {
      input = `<input data-key="${f.key}" value="${esc(v)}" placeholder="请输入" ${f.type === 'money' || f.type === 'integer' ? 'inputmode="decimal"' : ''} />`;
    }
    return `<div class="qy-field"><label>${esc(f.label)}${req}</label>${input}</div>`;
  }

  function bindRefSearch(scope) {
    scope.querySelectorAll('.qy-ref-search').forEach((inp) => {
      let t = null;
      inp.addEventListener('compositionstart', () => { inp.dataset.composing = '1'; clearTimeout(t); });
      inp.addEventListener('compositionend', () => { inp.dataset.composing = ''; inp.dispatchEvent(new Event('input')); });
      inp.addEventListener('input', (e) => {
        if (e.isComposing || inp.dataset.composing === '1') return;
        clearTimeout(t);
        t = setTimeout(async () => {
          const sel = scope.querySelector(`select[data-key="${inp.dataset.for}"]`);
          const rows = await call(`/qy/refs/${sel.dataset.ref}?q=${encodeURIComponent(inp.value)}`);
          const cur = sel.value;
          sel.innerHTML = `<option value="">请选择</option>${rows.map((o) => `<option value="${esc(o.id)}" ${o.id === cur ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}`;
        }, 250);
      });
    });
  }

  function readFields(scope) {
    const out = {};
    scope.querySelectorAll('[data-key]').forEach((el) => { out[el.dataset.key] = el.value === '' ? null : el.value; });
    return out;
  }

  function proposalCard(p, { display = p.display || {}, candidates = {}, onChange } = {}) {
    const fields = p.form_fields || [];
    const editable = p.status === 'pending' && p.can_confirm !== false && canConfirmClient(p);
    const undoable = p.status === 'executed' && p.risk_level === 'L1' && p.undo_deadline && new Date(p.undo_deadline) > new Date();
    const el = document.createElement('div');
    el.className = `card qy-card qy-${p.status}`;
    el.innerHTML = `
      <div class="qy-card-head">
        <span class="qy-level qy-${p.risk_level}">${p.risk_level}</span>
        <b>${esc(p.form_title || p.form_code)}</b><span class="qy-no">#${p.seq}</span>
        <span class="tag qy-st-${p.status}">${STATUS[p.status] || p.status}</span>
        <span class="qy-card-actions">
          ${editable ? btn('save', '确认') + btn('ban', '驳回') : ''}
          ${undoable ? btn('restart', '撤销') : ''}
          ${btn('detail', '留痕')}
        </span>
      </div>
      ${p.source_text ? `<div class="qy-src">“${esc(p.source_text)}”${p.proposed_by_agent ? ` · ${esc(p.proposed_by_agent)}` : ''}${p.proposed_by_name ? ` · ${esc(p.proposed_by_name)}` : ''}</div>` : ''}
      <div class="qy-fields">${fields.map((f) => fieldInput(f, p.payload?.[f.key], display, candidates, editable)).join('')}</div>
      ${p.status === 'executed' && p.confirmed_by_name ? `<div class="qy-foot">确认人：${esc(p.confirmed_by_name)}</div>` : ''}
      ${undoable ? `<div class="qy-foot">可撤销至 ${new Date(p.undo_deadline).toLocaleString('zh-CN')}</div>` : ''}
      ${p.error ? `<div class="qy-foot qy-err">${esc(p.error)}</div>` : ''}`;
    bindRefSearch(el);
    const act = (kind) => el.querySelector(`.qy-act[data-kind="${kind}"]`);
    act('save')?.addEventListener('click', async () => {
      try {
        const edits = readFields(el);
        const r = await call(`/qy/proposals/${p.id}/confirm`, { method: 'POST', body: { edits } });
        tip('已确认并执行');
        onChange?.(r);
      } catch (e) { tip(e.message, true); }
    });
    act('ban')?.addEventListener('click', async () => {
      const reason = prompt('驳回原因') || '';
      try { const r = await call(`/qy/proposals/${p.id}/reject`, { method: 'POST', body: { reason } }); onChange?.(r); } catch (e) { tip(e.message, true); }
    });
    act('restart')?.addEventListener('click', async () => {
      try { const r = await call(`/qy/proposals/${p.id}/undo`, { method: 'POST' }); tip('已撤销'); onChange?.(r); } catch (e) { tip(e.message, true); }
    });
    act('detail')?.addEventListener('click', () => showEvents(p.id));
    return el;
  }

  function canConfirmClient(p) {
    const u = me();
    if (u.role === 'super_admin') return true;
    const roles = p.confirm_roles || [];
    return roles.includes(u.role);
  }

  async function showEvents(id) {
    const p = await call(`/qy/proposals/${id}`);
    const EV = { proposed: '提案', edited: '修改', confirmed_executed: '确认并执行', auto_executed: '自动执行', rejected: '驳回', cancelled: '撤回', undone: '撤销', failed: '失败', execute_error: '执行出错' };
    modal(`留痕 · #${p.seq} ${p.form_title}`, table(
      [{ key: 'created_at', label: '时间' }, { key: 'event', label: '动作' }, { key: 'actor_name', label: '操作人' }, { key: 'detail', label: '内容' }],
      p.events,
      { created_at: (v) => esc(new Date(v).toLocaleString('zh-CN')), event: (v) => esc(EV[v] || v), detail: (v) => `<code class="qy-code">${esc(JSON.stringify(v))}</code>` },
    ));
  }

  /* ---------------- 对话登记 ---------------- */
  // 对话登记：个人助理式三栏。左：历史对话；中：问答（逐项追问 → 预填表单 → 审核提交）；右：项目 / 回款 / 人员查询，点一下填进输入框。
  async function pageChat(root) {
    const st = { sid: null, busy: false, scenes: [], side: { projects: '', receipts: '', people: '' } };
    root.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'qy-gw';
    wrap.innerHTML = `
      <aside class="qy-gw-left">
        <div class="qy-gw-brand"><b>对话登记</b><button class="qy-gw-new" id="qyNew" title="新对话">＋ 新对话</button></div>
        <div class="qy-gw-sub">历史对话</div>
        <div class="qy-gw-list" id="qySessions"></div>
      </aside>
      <section class="qy-gw-main">
        <div class="qy-gw-head"><b id="qyTitle">新对话</b><span id="qyScene" class="qy-gw-scene"></span></div>
        <div class="qy-thread" id="qyThread"></div>
        <div class="qy-gw-input">
          <div class="qy-scenes" id="qyScenes"></div>
          <textarea id="qyText" rows="2" placeholder="直接说要登记什么，比如“华东能源回款 30 万，今天到账”。Enter 发送，Shift+Enter 换行；右侧列表点一下可填入"></textarea>
          <div class="qy-input-bar"><button class="btn sm" id="qyForm" title="跳过剩余追问，直接出表单">直接填表</button>${btn('play', '发送', 'id="qySend"', 'btn')}</div>
        </div>
      </section>
      <aside class="qy-gw-right" id="qySide"></aside>`;
    root.appendChild(wrap);
    const thread = wrap.querySelector('#qyThread');
    const input = wrap.querySelector('#qyText');
    const scroll = () => { thread.scrollTop = thread.scrollHeight; };
    const clearChips = () => thread.querySelectorAll('.qy-chips').forEach((c) => c.remove());
    const say = (who, text) => {
      const el = document.createElement('div');
      el.className = `qy-msg qy-msg-${who}`;
      el.innerHTML = `<div class="qy-msg-bubble">${esc(text)}</div>`;
      thread.appendChild(el);
      scroll();
      return el;
    };
    const filledLine = (filled) => (filled && filled.length
      ? `<div class="qy-filled">${filled.map((f) => `<span><i>${esc(f.label)}</i>${esc(f.value)}</span>`).join('')}</div>` : '');
    const insertText = (text) => {
      const v = input.value;
      const a = input.selectionStart ?? v.length;
      const b = input.selectionEnd ?? v.length;
      const pad = a > 0 && !/[\s，,]$/.test(v.slice(0, a)) ? ' ' : '';
      input.value = v.slice(0, a) + pad + text + v.slice(b);
      const pos = a + pad.length + text.length;
      input.focus();
      input.setSelectionRange(pos, pos);
      try { navigator.clipboard?.writeText(text); } catch { /* 剪贴板不可用时只填入输入框 */ }
    };

    /* ---------- 中间：问答 ---------- */
    function formCard(r) {
      const el = document.createElement('div');
      el.className = 'card qy-card qy-draft qy-guide-form';
      el.innerHTML = `<div class="qy-card-head"><span class="qy-level qy-${r.form.risk_level}">${r.form.risk_level}</span><b>${esc(r.form.title)}</b>
          <span class="tag">待审核</span><span class="qy-card-actions">${btn('save', '提交审核')}</span></div>
        <div class="qy-guide-tip">以下内容根据对话自动填好，请逐项核对，可直接修改。${r.form.risk_level === 'L2' ? '提交后由有权限的人在确认中心确认才会生效。' : '提交后立即生效，24 小时内可撤销。'}</div>
        <div class="qy-fields">${r.form.fields.map((f) => fieldInput(f, r.payload[f.key], r.display, {}, true)).join('')}</div>`;
      bindRefSearch(el);
      const save = el.querySelector('.qy-act[data-kind="save"]');
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          const p = await call(`/qy/guide/${st.sid}/submit`, { method: 'POST', body: { payload: readFields(el) } });
          el.replaceWith(liveProposal(p));
          say('bot', p.status === 'executed' ? `已登记完成（#${p.seq}）。还要登记别的吗？` : `已提交审核（#${p.seq}），等待确认。还要登记别的吗？`);
          st.sid = null;
          renderScenes(true);
          loadSessions();
          refreshSide(r.form.code === 'receipt.register' ? 'receipts' : 'projects');
          if (r.form.code !== 'receipt.register') refreshSide('receipts');
        } catch (e) { save.disabled = false; tip(e.message, true); }
      });
      return el;
    }
    function liveProposal(p) {
      const card = proposalCard(p, { onChange: (np) => { card.replaceWith(liveProposal(np)); refreshSide('receipts'); refreshSide('projects'); } });
      return card;
    }

    function chipsEl(chips) {
      const el = document.createElement('div');
      el.className = 'qy-chips';
      chips.forEach((c) => {
        const b = document.createElement('button');
        b.className = 'qy-chip';
        b.textContent = c.label;
        b.addEventListener('click', () => {
          if (c.scene) turn({ scene: c.scene, text: c.label });
          else if (c.pick) turn({ pick: c.pick });
          else turn({ text: c.label });
        });
        el.appendChild(b);
      });
      return el;
    }

    function setHead(scene, title) {
      wrap.querySelector('#qyScene').textContent = scene?.title || '';
      if (title) wrap.querySelector('#qyTitle').textContent = title;
    }

    function show(r) {
      st.sid = r.session_id;
      setHead(r.scene);
      const m = say('bot', r.reply);
      if (r.status === 'asking' && r.filled?.length) m.insertAdjacentHTML('beforeend', filledLine(r.filled));
      if (r.chips?.length) m.appendChild(chipsEl(r.chips));
      if (r.status === 'ready') thread.appendChild(formCard(r));
      wrap.querySelector('#qyForm').style.display = r.status === 'asking' ? '' : 'none';
      renderScenes(r.status === 'choose');
      scroll();
      input.focus();
    }

    async function turn(req) {
      if (st.busy) return;
      st.busy = true;
      clearChips();
      const fresh = !st.sid;
      if (req.text) say('me', req.text);
      else if (req.pick) say('me', req.pick.label);
      const wait = say('bot', '…');
      wait.classList.add('qy-typing');
      try {
        const r = await call('/qy/guide', { method: 'POST', body: { session_id: st.sid, ...req } });
        wait.remove();
        if (fresh && req.text) wrap.querySelector('#qyTitle').textContent = req.text.slice(0, 40);
        show(r);
        if (fresh) loadSessions();
      } catch (e) { wait.remove(); tip(e.message, true); }
      st.busy = false;
    }

    function renderScenes(visible) {
      const box = wrap.querySelector('#qyScenes');
      box.innerHTML = visible ? st.scenes.map((s) => `<button class="qy-chip" data-code="${esc(s.code)}" title="${esc(s.hint)}">${esc(s.title)}</button>`).join('') : '';
      box.querySelectorAll('.qy-chip').forEach((b) => b.addEventListener('click', () => {
        if (st.sid) { st.sid = null; }
        turn({ scene: b.dataset.code, text: b.textContent });
      }));
    }

    function greet() {
      st.sid = null;
      thread.innerHTML = '';
      setHead(null, '新对话');
      say('bot', '你好，我是经营助理。要登记什么？点下面的类型开始，或者直接用一句话告诉我，我会一项项问你，最后生成表单给你审核。右边可以查项目、回款和人员，点一下就填进输入框。');
      wrap.querySelector('#qyForm').style.display = 'none';
      renderScenes(true);
      markActive();
    }

    /* ---------- 左侧：历史对话 ---------- */
    const STATUS_TXT = { open: '进行中', ready: '待提交', submitted: '已提交' };
    function markActive() {
      wrap.querySelectorAll('.qy-gw-item').forEach((x) => x.classList.toggle('on', x.dataset.id === st.sid));
    }
    async function loadSessions() {
      const box = wrap.querySelector('#qySessions');
      let rows = [];
      try { rows = await call('/qy/guide/sessions'); } catch { rows = []; }
      box.innerHTML = rows.length ? rows.map((r) => `
        <div class="qy-gw-item" data-id="${esc(r.id)}">
          <div class="qy-gw-item-t">${esc(r.title)}</div>
          <div class="qy-gw-item-s">${esc(r.scene || '未选类型')} · ${esc(STATUS_TXT[r.status] || r.status)} · ${esc(new Date(r.updated_at).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }))}
            <button class="qy-gw-del" title="删除">×</button></div>
        </div>`).join('') : '<div class="qy-gw-empty">还没有对话</div>';
      box.querySelectorAll('.qy-gw-item').forEach((el) => {
        el.addEventListener('click', (e) => {
          if (e.target.closest('.qy-gw-del')) return;
          openSession(el.dataset.id);
        });
        el.querySelector('.qy-gw-del').addEventListener('click', async () => {
          try { await call(`/qy/guide/${el.dataset.id}`, { method: 'DELETE' }); } catch (e) { tip(e.message, true); return; }
          if (st.sid === el.dataset.id) greet();
          loadSessions();
        });
      });
      markActive();
    }
    async function openSession(id) {
      try {
        const r = await call(`/qy/guide/${id}`);
        thread.innerHTML = '';
        st.sid = r.status === 'submitted' ? null : r.session_id;
        const first = r.messages.find((m) => m.role === 'user');
        setHead(r.scene, (first?.text || '对话').slice(0, 40));
        r.messages.forEach((m) => say(m.role === 'user' ? 'me' : 'bot', m.text));
        if (r.status === 'ready') thread.appendChild(formCard(r));
        if (r.proposal_id) {
          try { thread.appendChild(liveProposal(await call(`/qy/proposals/${r.proposal_id}`))); } catch { /* 提案可能已删 */ }
        }
        wrap.querySelector('#qyForm').style.display = r.status === 'open' && r.scene ? '' : 'none';
        renderScenes(r.status === 'submitted' || !r.scene);
        st.sid = r.status === 'submitted' ? null : r.session_id;
        markActive();
        wrap.querySelectorAll('.qy-gw-item').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
        scroll();
      } catch (e) { tip(e.message, true); }
    }

    /* ---------- 右侧：查询栏 ---------- */
    const SIDES = [
      { kind: 'projects', title: '项目', ph: '搜项目、客户、负责人' },
      { kind: 'receipts', title: '回款', ph: '搜合同编号、项目、客户' },
      { kind: 'people', title: '人员', ph: '搜姓名' },
    ];
    const side = wrap.querySelector('#qySide');
    side.innerHTML = SIDES.map((x) => `
      <div class="qy-side-block" data-kind="${x.kind}">
        <div class="qy-side-head"><b>${x.title}</b><span class="qy-side-n"></span>
          <button class="qy-side-refresh" title="刷新">⟳</button></div>
        <input class="qy-side-q" placeholder="${x.ph}" />
        <div class="qy-side-list"><div class="qy-gw-empty">加载中…</div></div>
      </div>`).join('');
    const wanTxt = (v) => `${(Number(v || 0) / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}万`;
    async function refreshSide(kind) {
      const blk = side.querySelector(`.qy-side-block[data-kind="${kind}"]`);
      if (!blk) return;
      const list = blk.querySelector('.qy-side-list');
      let rows = [];
      try { rows = await call(`/qy/guide/side/${kind}?q=${encodeURIComponent(st.side[kind] || '')}`); } catch (e) { list.innerHTML = `<div class="qy-gw-empty">${esc(e.message)}</div>`; return; }
      blk.querySelector('.qy-side-n').textContent = rows.length >= 60 ? '60+' : String(rows.length);
      list.innerHTML = rows.length ? rows.map((r) => `
        <div class="qy-side-item" data-copy="${esc(r.copy)}" title="点击填入输入框：${esc(r.copy)}">
          <div class="qy-side-t">${esc(r.title)}${r.tag ? `<span class="qy-side-tag ${r.tag === '未结清' ? 'warn' : ''}">${esc(r.tag)}</span>` : ''}</div>
          ${r.sub ? `<div class="qy-side-s">${esc(r.sub)}</div>` : ''}
          ${r.amounts ? `<div class="qy-side-m">合同 ${wanTxt(r.amounts.amount)} · 已回 ${wanTxt(r.amounts.paid)} · 可回 ${wanTxt(r.amounts.receivable)}${r.last_received ? ` · 最近 ${day(r.last_received)}` : ''}</div>` : ''}
        </div>`).join('') : '<div class="qy-gw-empty">没有匹配</div>';
      list.querySelectorAll('.qy-side-item').forEach((el) => el.addEventListener('click', () => {
        insertText(el.dataset.copy);
        el.classList.add('copied');
        setTimeout(() => el.classList.remove('copied'), 700);
      }));
    }
    side.querySelectorAll('.qy-side-block').forEach((blk) => {
      const kind = blk.dataset.kind;
      let t = null;
      const sq = blk.querySelector('.qy-side-q');
      const go = () => { clearTimeout(t); t = setTimeout(() => { if (sq.dataset.composing === '1') return; st.side[kind] = sq.value; refreshSide(kind); }, 250); };
      sq.addEventListener('compositionstart', () => { sq.dataset.composing = '1'; clearTimeout(t); });
      sq.addEventListener('compositionend', () => { sq.dataset.composing = ''; go(); });
      sq.addEventListener('input', (e) => { if (e.isComposing || sq.dataset.composing === '1') return; go(); });
      blk.querySelector('.qy-side-refresh').addEventListener('click', () => refreshSide(kind));
    });

    /* ---------- 输入 ---------- */
    const sendText = () => {
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      turn({ text });
    };
    wrap.querySelector('#qySend').addEventListener('click', sendText);
    wrap.querySelector('#qyForm').addEventListener('click', () => turn({ action: 'form' }));
    wrap.querySelector('#qyNew').addEventListener('click', greet);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(); }
    });
    try { st.scenes = await call('/qy/guide/scenes'); } catch { st.scenes = []; }
    greet();
    loadSessions();
    SIDES.forEach((x) => refreshSide(x.kind));
  }

  function draftCard(r) {
    const el = document.createElement('div');
    el.className = 'card qy-card qy-draft';
    el.innerHTML = `<div class="qy-card-head"><span class="qy-level qy-${r.form.risk_level}">${r.form.risk_level}</span><b>${esc(r.form.title)}</b>
        <span class="tag">待补全</span><span class="qy-card-actions">${btn('save', '提交')}</span></div>
      <div class="qy-fields">${r.form.fields.map((f) => fieldInput(f, r.payload[f.key], r.display, r.candidates, true)).join('')}</div>`;
    bindRefSearch(el);
    el.querySelector('.qy-act[data-kind="save"]').addEventListener('click', async () => {
      try {
        const p = await call('/qy/proposals', { method: 'POST', body: { form_code: r.form.code, payload: readFields(el), agent: '经营助理', source_kind: 'chat' } });
        el.replaceWith(proposalCard(p, { onChange: () => {} }));
      } catch (e) { tip(e.message, true); }
    });
    return el;
  }

  /* ---------------- 确认中心 ---------------- */
  async function pageConfirm(root) {
    const st = pageConfirm.st || (pageConfirm.st = { scope: 'todo' });
    root.innerHTML = head('确认中心', '<span id="qyCompliance" class="qy-compliance"></span>');
    const body = document.createElement('div');
    body.className = 'page-body';
    body.innerHTML = `<div class="qy-tabs">${[['todo', '待我确认'], ['mine', '我发起的'], ['all', '全部']].map(([k, l]) => `<button class="qy-tab ${st.scope === k ? 'on' : ''}" data-scope="${k}">${l}</button>`).join('')}</div><div id="qyList"></div>`;
    root.appendChild(body);
    body.querySelectorAll('.qy-tab').forEach((b) => b.addEventListener('click', () => { st.scope = b.dataset.scope; pageConfirm(root); }));
    call('/qy/compliance').then((c) => {
      const el = root.querySelector('#qyCompliance');
      if (el) el.innerHTML = `<span class="tag ${c.passed ? 'ok' : 'danger'}">L2+ 未确认执行 ${c.l2_unconfirmed_executions} 次</span>`;
    }).catch(() => {});
    const list = body.querySelector('#qyList');
    const rows = await call(`/qy/proposals?scope=${st.scope}`);
    if (!rows.length) { list.innerHTML = '<div class="card"><div class="empty">暂无卡片</div></div>'; return; }
    const forms = Object.fromEntries((await call('/qy/forms')).map((f) => [f.code, f]));
    for (const r of rows) {
      list.appendChild(proposalCard({ ...r, form_fields: forms[r.form_code]?.fields || [] }, { onChange: () => pageConfirm(root) }));
    }
  }

  /* ---------------- 经营看板 ---------------- */
  async function pageDashboard(root) {
    root.innerHTML = head('经营总览');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const cards = await call('/qy/dashboard');
    body.innerHTML = `<div class="qy-metrics">${cards.map((c) => `
      <div class="card qy-metric" data-code="${esc(c.code)}" title="${esc(c.definition)}">
        <div class="qy-metric-title">${esc(c.title)}</div>
        <div class="qy-metric-value">${c.error ? '<span class="qy-err">计算失败</span>' : `${c.unit === '元' ? money(c.value) : esc(c.value)}<small>${esc(c.unit)}</small>`}</div>
        <div class="qy-spark">${spark(c.trend)}</div>
        <div class="qy-metric-owner">口径负责人：${esc(c.owner || '—')}</div>
      </div>`).join('')}</div>`;
    body.querySelectorAll('.qy-metric').forEach((el) => el.addEventListener('click', async () => {
      try {
        const d = await call(`/qy/metrics/${el.dataset.code}/detail`);
        modal(`${d.title} · ${d.unit === '元' ? money(d.value) : d.value}${d.unit}`, `<div class="qy-def">${esc(d.definition)}</div>${table(d.columns, d.rows)}${d.truncated ? '<div class="qy-foot">仅显示前 500 行</div>' : ''}`, '', 960);
      } catch (e) { tip(e.message, true); }
    }));
  }

  function spark(trend) {
    if (!trend || trend.length < 2) return '';
    const vs = trend.map((t) => t.value);
    const min = Math.min(...vs); const max = Math.max(...vs);
    const pts = vs.map((v, i) => `${(i / (vs.length - 1)) * 100},${max === min ? 15 : 28 - ((v - min) / (max - min)) * 26}`).join(' ');
    return `<svg viewBox="0 0 100 30" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
  }

  /* ---------------- 经营台账 ---------------- */
  async function pageLedger(root) {
    const st = pageLedger.st || (pageLedger.st = { tab: 'contracts' });
    root.innerHTML = head('经营台账');
    const body = document.createElement('div');
    body.className = 'page-body';
    body.innerHTML = `<div class="qy-tabs">${[['contracts', '合同'], ['receipts', '回款'], ['projects', '项目']].map(([k, l]) => `<button class="qy-tab ${st.tab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div><div class="card" id="qyLedger"></div>`;
    root.appendChild(body);
    body.querySelectorAll('.qy-tab').forEach((b) => b.addEventListener('click', () => { st.tab = b.dataset.tab; pageLedger(root); }));
    const box = body.querySelector('#qyLedger');
    const rows = await call(`/qy/${st.tab}`);
    const cols = {
      contracts: [{ key: 'contract_no', label: '合同编号' }, { key: 'title', label: '合同名称' }, { key: 'company_name', label: '客户' }, { key: 'project_name', label: '项目' },
        { key: 'amount', label: '合同金额', num: true }, { key: 'received', label: '已回款', num: true }, { key: 'invoiced', label: '已开票', num: true }, { key: 'signed_date', label: '签订日期', fmt: (v) => day(v) }, { key: 'status', label: '状态' }],
      receipts: [{ key: 'received_date', label: '到账日期', fmt: (v) => day(v) }, { key: 'contract_no', label: '合同编号' }, { key: 'company_name', label: '客户' }, { key: 'installment', label: '期次' },
        { key: 'amount', label: '金额', num: true }, { key: 'payer', label: '付款方' }, { key: 'proposal_id', label: '来源', fmt: (v) => (v ? '确认卡片' : '导入') }],
      projects: [{ key: 'name', label: '项目' }, { key: 'company_name', label: '客户' }, { key: 'stage', label: '阶段' }, { key: 'progress', label: '进度%' }, { key: 'pm_name', label: 'PM' },
        { key: 'planned_end', label: '计划结束', fmt: (v) => day(v) }],
    }[st.tab];
    box.innerHTML = table(cols, rows);
  }

  /* ---------------- 知识卡 ---------------- */
  async function pageKnowledge(root) {
    const st = pageKnowledge.st || (pageKnowledge.st = { status: 'adopted' });
    root.innerHTML = head('知识卡', btn('edit', '起草知识卡', 'id="qyNewCard"', 'btn sm'));
    const body = document.createElement('div');
    body.className = 'page-body';
    body.innerHTML = `<div class="card qy-ask"><input id="qyQ" placeholder="请输入" />${btn('play', '提问', 'id="qyAsk"')}</div>
      <div id="qyAnswer"></div>
      <div class="qy-tabs">${[['adopted', '已采纳'], ['review', '待评审'], ['draft', '草稿'], ['rejected', '已驳回']].map(([k, l]) => `<button class="qy-tab ${st.status === k ? 'on' : ''}" data-st="${k}">${l}</button>`).join('')}</div>
      <div id="qyCards"></div>`;
    root.appendChild(body);
    body.querySelectorAll('.qy-tab').forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.st; pageKnowledge(root); }));
    root.querySelector('#qyNewCard').addEventListener('click', () => editCard(null, () => pageKnowledge(root)));
    const ask = async () => {
      const q = body.querySelector('#qyQ').value.trim();
      if (!q) return;
      const a = await call('/qy/knowledge/ask', { method: 'POST', body: { question: q } });
      body.querySelector('#qyAnswer').innerHTML = `<div class="card qy-answer"><pre>${esc(a.text)}</pre>
        ${a.citations.length ? `<div class="qy-cites">${a.citations.map((c) => `<span class="tag">${esc(c.ref)} ${esc(c.title)}${(c.sources || []).map((s) => ` · ${esc(s.title)}${s.page ? ` p.${esc(s.page)}` : ''}`).join('')}</span>`).join('')}</div>` : ''}</div>`;
    };
    body.querySelector('#qyAsk').addEventListener('click', ask);
    body.querySelector('#qyQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });
    const cards = await call(`/qy/knowledge/cards?status=${st.status}`);
    const box = body.querySelector('#qyCards');
    if (!cards.length) { box.innerHTML = '<div class="card"><div class="empty">暂无知识卡</div></div>'; return; }
    const reviewer = ['expert', 'management', 'super_admin'].includes(me().role);
    for (const c of cards) {
      const el = document.createElement('div');
      el.className = 'card qy-kcard';
      el.innerHTML = `<div class="qy-card-head"><b>K-${c.seq} ${esc(c.title)}</b><span class="tag">${KSTATUS[c.status]}</span>${c.industry ? `<span class="tag subtle">${esc(c.industry)}</span>` : ''}
          <span class="qy-card-actions">${btn('edit', '编辑')}${reviewer && ['draft', 'review'].includes(c.status) ? btn('save', '采纳') + btn('ban', '驳回') : ''}</span></div>
        ${c.question ? `<div class="qy-k-q">${esc(c.question)}</div>` : ''}
        <div class="qy-k-p">${esc(c.practice)}</div>
        ${c.applicable ? `<div class="qy-k-m"><b>适用：</b>${esc(c.applicable)}</div>` : ''}
        ${c.counter_example ? `<div class="qy-k-m"><b>反例：</b>${esc(c.counter_example)}</div>` : ''}
        <div class="qy-k-m"><b>出处：</b>${(c.sources || []).map((s) => `${esc(s.title)}${s.page ? ` p.${esc(s.page)}` : ''}`).join('；') || '—'}</div>
        <div class="qy-foot">起草：${esc(c.drafted_by_name || c.drafted_by_agent || '—')}${c.expert_name ? ` · 评审：${esc(c.expert_name)}` : ''}</div>`;
      el.querySelector('.qy-act[data-kind="edit"]').addEventListener('click', () => editCard(c, () => pageKnowledge(root)));
      el.querySelector('.qy-act[data-kind="save"]')?.addEventListener('click', () => review(c.id, 'adopt', () => pageKnowledge(root)));
      el.querySelector('.qy-act[data-kind="ban"]')?.addEventListener('click', () => review(c.id, 'reject', () => pageKnowledge(root)));
      box.appendChild(el);
    }
  }

  async function review(id, decision, done) {
    const note = decision === 'reject' ? (prompt('驳回原因') || '') : '';
    try { await call(`/qy/knowledge/cards/${id}/review`, { method: 'POST', body: { decision, note } }); done(); } catch (e) { tip(e.message, true); }
  }

  function editCard(c, done) {
    const v = c || { title: '', question: '', practice: '', applicable: '', counter_example: '', industry: '', sources: [] };
    const src = (v.sources || []).map((s) => `${s.title}${s.page ? `|${s.page}` : ''}`).join('\n');
    const m = modal(c ? `编辑 K-${c.seq}` : '起草知识卡', `<div class="qy-form">
        ${[['title', '标题'], ['question', '问题'], ['industry', '行业']].map(([k, l]) => `<label>${l}<input data-k="${k}" value="${esc(v[k])}" placeholder="请输入" /></label>`).join('')}
        ${[['practice', '做法'], ['applicable', '适用条件'], ['counter_example', '反例']].map(([k, l]) => `<label>${l}<textarea data-k="${k}" rows="3" placeholder="请输入">${esc(v[k])}</textarea></label>`).join('')}
        <label>出处（每行一条：文档名|页码）<textarea data-k="sources" rows="2" placeholder="请输入">${esc(src)}</textarea></label>
      </div>`, btn('save', '保存') + btn('share', '提交评审'));
    const collect = (submit) => {
      const o = { submit };
      m.qa('[data-k]').forEach((el) => { o[el.dataset.k] = el.value; });
      o.sources = o.sources.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [title, page] = l.split('|'); return { type: 'kb_document', title: title.trim(), page: (page || '').trim() }; });
      return o;
    };
    const save = async (submit) => {
      try {
        if (c) await call(`/qy/knowledge/cards/${c.id}`, { method: 'PUT', body: collect(submit) });
        else await call('/qy/knowledge/cards', { method: 'POST', body: collect(submit) });
        m.close(); done();
      } catch (e) { tip(e.message, true); }
    };
    m.q('.qy-act[data-kind="save"]').addEventListener('click', () => save(false));
    m.q('.qy-act[data-kind="share"]').addEventListener('click', () => save(true));
  }

  /* ---------------- 工作台口径页面：合同台账 / 交付项目 / 项目损益 / 区域经营 / 人天分布 / 业绩达成 ---------------- */
  const wan = (v) => (v == null || v === '' ? '—' : (Number(v) / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const pct = (v) => (v == null || v === '' ? '—' : `${Number(v).toFixed(1)}%`);
  const nd = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 1 }));
  const OVERDUE = { 已超期: 'danger', 有超期风险: 'warn', 健康: 'ok' };

  async function yearBar(root, st, onChange) {
    const years = await call('/qy/years').catch(() => []);
    if (!st.year) st.year = years[0] || new Date().getFullYear();
    const bar = document.createElement('div');
    bar.className = 'qy-tabs';
    bar.innerHTML = years.map((y) => `<button class="qy-tab ${Number(y) === Number(st.year) ? 'on' : ''}" data-y="${y}">${y} 年</button>`).join('');
    bar.querySelectorAll('.qy-tab').forEach((b) => b.addEventListener('click', () => { st.year = Number(b.dataset.y); onChange(); }));
    return bar;
  }

  function summaryRow(items) {
    return `<div class="qy-metrics qy-mini">${items.map(([t, v, u]) => `<div class="card qy-metric"><div class="qy-metric-title">${esc(t)}</div><div class="qy-metric-value">${v}<small>${esc(u || '')}</small></div></div>`).join('')}</div>`;
  }

  function filterBox(rows, keys, render) {
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="qy-filter"><input placeholder="请输入" /></div><div class="qy-filter-body"></div>`;
    const body = wrap.querySelector('.qy-filter-body');
    const draw = (q) => { body.innerHTML = render(q ? rows.filter((r) => keys.some((k) => String(r[k] || '').includes(q))) : rows); };
    wrap.querySelector('input').addEventListener('input', (e) => draw(e.target.value.trim()));
    draw('');
    return wrap;
  }

  async function pageContracts(root) {
    const st = pageContracts.st || (pageContracts.st = {});
    root.innerHTML = head('合同台账');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const draw = async () => {
      body.innerHTML = '';
      body.appendChild(await yearBar(root, st, draw));
      const rows = await call(`/qy/contracts?year=${st.year}`);
      const sum = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
      body.insertAdjacentHTML('beforeend', summaryRow([['合同额', wan(sum('amount')), '万元'], ['已回款', wan(sum('received')), '万元'], ['可回款', wan(sum('receivable')), '万元'], ['待回款', wan(sum('pending')), '万元'], ['合同数', rows.length, '份']]));
      const card = document.createElement('div');
      card.className = 'card';
      card.appendChild(filterBox(rows, ['contract_no', 'company_name', 'project_name', 'contract_owner', 'pm_name'], (list) => table([
        { key: 'contract_no', label: '合同编号' }, { key: 'company_name', label: '客户' }, { key: 'project_name', label: '项目' },
        { key: 'contract_owner', label: '合同负责人' }, { key: 'pm_name', label: 'PM' }, { key: 'region', label: '区域' }, { key: 'contract_type', label: '类型' },
        { key: 'amount', label: '合同额(万)', fmt: (v) => wan(v) }, { key: 'received', label: '已回款(万)', fmt: (v) => wan(v) },
        { key: 'receivable', label: '可回款(万)', fmt: (v) => wan(v) }, { key: 'pending', label: '待回款(万)', fmt: (v) => wan(v) },
        { key: 'has_po', label: 'PO', fmt: (v) => (v == null ? '—' : v ? '有' : '无') }, { key: 'status', label: '状态' },
      ], list)));
      body.appendChild(card);
    };
    await draw();
  }

  const STAGE_CLS = { 合同前: 'pre', 进行中: 'active', 已完成: 'done', 已终结: 'closed' };
  async function pageProjects(root) {
    root.innerHTML = head('交付项目');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const rows = await call('/qy/projects');
    const by = (st) => rows.filter((r) => r.stage === st).length;
    const open = rows.filter((r) => r.stage === '合同前' || r.stage === '进行中');
    body.innerHTML = summaryRow([['合同前', by('合同前'), '个'], ['进行中', by('进行中'), '个'], ['已完成', by('已完成'), '个 · 待收款'],
      ['已终结', by('已终结'), '个 · 收款完全/终止'], ['超期 / 风险', open.filter((r) => r.overdue_status === '已超期' || r.overdue_status === '有超期风险').length, '个']]);
    body.insertAdjacentHTML('beforeend', '<div class="qy-def">阶段口径：合同前 = 未签合同；进行中 = 已签合同交付中；已完成 = 交付完成待收款；已终结 = 合同已回款达到合同额（自动）或人工终止。可在搜索框输入阶段名筛选。</div>');
    const card = document.createElement('div');
    card.className = 'card';
    card.appendChild(filterBox(rows, ['name', 'company_name', 'pm', 'members', 'region', 'stage', 'project_code'], (list) => table([
      { key: 'name', label: '项目' }, { key: 'company_name', label: '客户' }, { key: 'pm', label: 'PM' },
      { key: 'region', label: '区域' }, { key: 'stage', label: '阶段', fmt: (v) => `<span class="tag qy-stage-${STAGE_CLS[v] || 'mute'}">${esc(v || '—')}</span>` },
      { key: 'plan_man_days', label: '计划人天', fmt: (v) => nd(v) }, { key: 'actual_man_days', label: '实际人天', fmt: (v) => nd(v) },
      { key: 'progress', label: '人天进度', fmt: (v) => `<span class="qy-bar"><i style="width:${Math.min(100, Number(v) || 0)}%"></i></span>${esc(v ?? 0)}%` },
      { key: 'planned_end', label: '计划结束', fmt: (v) => day(v) },
      { key: 'overdue_status', label: '预警', fmt: (v, r) => (v ? `<span class="tag qy-${OVERDUE[v] || 'mute'}" title="${esc(r.overdue_reason || '')}">${esc(v)}</span>` : '—') },
      { key: 'members', label: '成员' }, { key: 'project_code', label: '简道云编号', fmt: (v) => `<span class="hint">${esc(v || '')}</span>` },
    ], list)));
    body.appendChild(card);
  }

  async function pagePnl(root) {
    const st = pagePnl.st || (pagePnl.st = {});
    root.innerHTML = head('项目损益');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const draw = async () => {
      body.innerHTML = '';
      body.appendChild(await yearBar(root, st, draw));
      const d = await call(`/qy/pnl?year=${st.year}`);
      const k = d.summary?.kpis || {};
      const t = d.summary?.targets || {};
      body.insertAdjacentHTML('beforeend', summaryRow([
        ['确认收入', wan(k.revenue), `万元 · 目标 ${t.revenuePass ?? '—'}/${t.revenueStretch ?? '—'} 万`], ['毛利率（已核算）', pct(k.grossRate), ''],
        ['净利率', pct(k.netRate), t.netRate ? `目标 ${t.netRate}%` : ''], ['费用', wan(k.expense), '万元'], ['交付人天', nd(k.manDays), '人天'],
      ]));
      if (d.summary?.caveats?.length) body.insertAdjacentHTML('beforeend', `<div class="qy-def">${d.summary.caveats.map(esc).join('；')}</div>`);
      const card = document.createElement('div');
      card.className = 'card';
      card.appendChild(filterBox(d.rows, ['project_code', 'name', 'pm_name', 'company_name', 'region'], (list) => table([
        { key: 'project_code', label: '项目编号' }, { key: 'name', label: '项目' }, { key: 'pm_name', label: '负责人' }, { key: 'region', label: '区域' },
        { key: 'revenue', label: '收入(万)', fmt: (v) => wan(v) }, { key: 'cost', label: '成本(万)', fmt: (v, r) => (r.priced ? wan(v) : '<span class="qy-mute">未核算</span>') },
        { key: 'gross', label: '毛利(万)', fmt: (v) => wan(v) }, { key: 'gross_rate', label: '毛利率', fmt: (v) => pct(v) },
        { key: 'expense', label: '费用(万)', fmt: (v) => wan(v) }, { key: 'net', label: '净利(万)', fmt: (v) => wan(v) }, { key: 'man_days', label: '人天', fmt: (v) => nd(v) },
      ], list)));
      body.appendChild(card);
    };
    await draw();
  }

  async function pageRegions(root) {
    const st = pageRegions.st || (pageRegions.st = {});
    root.innerHTML = head('区域经营');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const draw = async () => {
      body.innerHTML = '';
      body.appendChild(await yearBar(root, st, draw));
      const d = await call(`/qy/regions?year=${st.year}`);
      body.insertAdjacentHTML('beforeend', `<div class="card">${table([
        { key: 'region', label: '区域' }, { key: 'owner', label: '区域负责人' }, { key: 'projects', label: '项目数', fmt: (v) => esc(v) },
        { key: 'revenue', label: '收入(万)', fmt: (v) => wan(v) }, { key: 'cost', label: '成本(万)', fmt: (v) => wan(v) }, { key: 'gross', label: '毛利(万)', fmt: (v) => wan(v) },
        { key: 'gross_rate', label: '毛利率', fmt: (v) => pct(v) }, { key: 'man_days', label: '人天', fmt: (v) => nd(v) },
        { key: 'contract', label: '合同额(万)', fmt: (v) => wan(v) }, { key: 'receivable', label: '可回款(万)', fmt: (v) => wan(v) },
      ], d.rows)}</div>`);
    };
    await draw();
  }

  async function pageManDays(root) {
    const st = pageManDays.st || (pageManDays.st = {});
    root.innerHTML = head('人天分布');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const CATS = ['正式项目', '日常运维', '售前项目', '内部事务', '内部培训', '请假休假'];
    const draw = async () => {
      body.innerHTML = '';
      body.appendChild(await yearBar(root, st, draw));
      const d = await call(`/qy/man-days?year=${st.year}`);
      body.insertAdjacentHTML('beforeend', `<div class="card">${table([
        { key: 'person_name', label: '姓名', fmt: (v, r) => `${esc(v)}${r.departed ? ' <span class="tag qy-mute">离职</span>' : ''}` },
        { key: 'total', label: '人天合计', fmt: (v) => nd(v) }, { key: 'plan', label: '计划', fmt: (v) => nd(v) }, { key: 'fill_rate', label: '填报率', fmt: (v) => pct(v) },
        ...CATS.map((c) => ({ key: c, label: c, fmt: (v, r) => nd(r.categories?.[c]) })),
      ], d.rows)}</div>`);
    };
    await draw();
  }

  async function pagePerformance(root) {
    const st = pagePerformance.st || (pagePerformance.st = {});
    root.innerHTML = head('业绩达成');
    const body = document.createElement('div');
    body.className = 'page-body';
    root.appendChild(body);
    const draw = async () => {
      body.innerHTML = '';
      body.appendChild(await yearBar(root, st, draw));
      const d = await call(`/qy/performance?year=${st.year}`);
      const box = document.createElement('div');
      box.className = 'card';
      box.innerHTML = table([
        { key: 'seq', label: '序号' }, { key: 'person_name', label: '姓名' }, { key: 'salary_weight', label: '财务权重', fmt: (v) => (v == null ? '—' : `${v}%`) },
        { key: 'target_t1', label: '挑战值(万)', fmt: (v) => nd(v) }, { key: 'target_t2', label: '合格值(万)', fmt: (v) => nd(v) }, { key: 'actual', label: '实际(万)', fmt: (v) => nd(v) },
        { key: 'achieve_t1', label: '挑战达成', fmt: (v) => pct(v) }, { key: 'achieve_t2', label: '合格达成', fmt: (v) => pct(v) }, { key: 'score', label: '得分', fmt: (v) => nd(v) },
        { key: 'projects', label: '业绩来源', fmt: (v, r) => (Array.isArray(v) && v.length ? `<a href="javascript:void 0" data-p="${esc(r.person_name)}">${v.length} 个项目</a>` : '—') },
      ], d.rows);
      box.querySelectorAll('[data-p]').forEach((a) => a.addEventListener('click', () => {
        const r = d.rows.find((x) => x.person_name === a.dataset.p);
        modal(`${r.person_name} · 业绩来源`, table([{ key: 'code', label: '项目编号' }, { key: 'name', label: '项目' }, { key: 'm', label: '管理业绩(元)', num: true }, { key: 'c', label: '顾问业绩(元)', num: true }, { key: 'amount', label: '合计(元)', num: true }], r.projects), '', 860);
      }));
      body.appendChild(box);
    };
    await draw();
  }

  const PAGES = {
    'qy-chat': pageChat, 'qy-confirm': pageConfirm, 'qy-dashboard': pageDashboard, 'qy-ledger': pageLedger, 'qy-knowledge': pageKnowledge,
    'qy-contracts': pageContracts, 'qy-projects': pageProjects, 'qy-pnl': pagePnl, 'qy-regions': pageRegions, 'qy-mandays': pageManDays, 'qy-performance': pagePerformance,
  };
  window.QY_PAGES = Object.keys(PAGES);
  window.renderQyPage = async function renderQyPage(root, key) {
    try { await (PAGES[key] || pageDashboard)(root); } catch (e) {
      root.innerHTML = `<div class="page-body"><div class="card"><div class="empty">${esc(e.message)}</div></div></div>`;
    }
  };
})();
