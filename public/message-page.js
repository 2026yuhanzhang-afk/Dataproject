/* 消息中心：参考微信的一对一会话 + 系统通知 */
(() => {
  const S = {
    view: '',
    conv: null,
    chat: null,
    recipients: null,
    q: '',
    seq: 0,
  };
  let rootEl = null;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const roleLabel = (r) => (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[r]) || r || '';
  const tip = (m, t) => (window.kbTip ? window.kbTip(m, t) : console.log(m));
  const canSend = () => (typeof canPerm === 'function' ? canPerm('messages.send') : true);
  const meId = () => String((typeof state !== 'undefined' && state.user && state.user.id) || '');

  function modal(html, width = 560) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal msg-modal" style="max-width:${width}px">${html}</div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    return { mask, close, q: (s) => mask.querySelector(s), qa: (s) => Array.from(mask.querySelectorAll(s)) };
  }

  function initials(name) {
    const s = String(name || '?').trim();
    return (Array.from(s).slice(0, 2).join('') || '?').toUpperCase();
  }

  function avatarHtml(user, cls = '') {
    if (user && user.avatar) return `<img class="msg-avatar ${cls}" src="${esc(user.avatar)}" alt="${esc(user.full_name || '')}" />`;
    return `<span class="msg-avatar ${cls}">${esc(initials(user && user.full_name))}</span>`;
  }

  function fmtClock(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
  }

  function fmtDay(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    const one = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diff = Math.round((one - day) / 86400000);
    if (diff === 0) return '今天';
    if (diff === 1) return '昨天';
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function fmtConvTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    const one = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diff = Math.round((one - day) / 86400000);
    if (diff === 0) return fmtClock(iso);
    if (diff === 1) return '昨天';
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  function snippet(text) {
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 42) || '暂无消息';
  }

  function linkCard(m) {
    if (!m || !m.link_type || !m.link_id) return '';
    const title = m.link_title || '审批详情';
    return `<button type="button" class="msg-approval-card" data-link-type="${esc(m.link_type)}" data-link-id="${esc(m.link_id)}" title="查看审批详情">
      <span class="mac-kicker">审批分享</span>
      <span class="mac-title">${esc(title)}</span>
      <span class="mac-action">查看审批详情 <span>→</span></span>
    </button>`;
  }

  function convRows() {
    const conv = S.conv || { system: {}, people: [] };
    const q = S.q.trim().toLowerCase();
    const systemHit = !q || '系统通知'.includes(q) || String(conv.system?.last_body || '').toLowerCase().includes(q);
    const people = (conv.people || []).filter((u) => !q || `${u.full_name} ${u.username} ${roleLabel(u.role)} ${u.last_body || ''}`.toLowerCase().includes(q));
    const rows = [];
    if (systemHit) {
      rows.push(`<button type="button" class="msg-conv ${S.view === 'system' ? 'active' : ''}" data-view="system">
        <span class="msg-avatar sys">系</span>
        <span class="msg-conv-main">
          <span class="msg-conv-top"><b>系统通知</b><time>${esc(fmtConvTime(conv.system?.last_at))}</time></span>
          <span class="msg-conv-snip">${esc(snippet(conv.system?.last_body || '系统提醒会集中显示在这里'))}</span>
        </span>
        ${Number(conv.system?.unread || 0) ? `<span class="msg-unread">${Number(conv.system.unread) > 99 ? '99+' : Number(conv.system.unread)}</span>` : ''}
      </button>`);
    }
    for (const u of people) {
      const last = u.last_body ? `${String(u.last_sender_id) === meId() ? '我：' : ''}${snippet(u.last_body)}` : '开始聊天';
      rows.push(`<button type="button" class="msg-conv ${S.view === String(u.id) ? 'active' : ''}" data-view="${esc(u.id)}">
        ${avatarHtml(u)}
        <span class="msg-conv-main">
          <span class="msg-conv-top"><b>${esc(u.full_name || u.username)}</b><time>${esc(fmtConvTime(u.last_at))}</time></span>
          <span class="msg-conv-snip">${esc(last)}</span>
        </span>
        ${Number(u.unread || 0) ? `<span class="msg-unread">${Number(u.unread) > 99 ? '99+' : Number(u.unread)}</span>` : ''}
      </button>`);
    }
    if (!rows.length) return '<div class="msg-conv-empty">没有找到相关会话</div>';
    return rows.join('');
  }

  function paintSide() {
    const host = rootEl?.querySelector('#msgConvList');
    if (!host) return;
    host.innerHTML = convRows();
    host.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openView(b.dataset.view)));
  }

  function paintHead() {
    const title = rootEl?.querySelector('#msgChatTitle');
    const sub = rootEl?.querySelector('#msgChatSub');
    if (!title || !sub) return;
    if (S.chat?.kind === 'system') {
      title.innerHTML = `<span class="msg-avatar sys sm">系</span><span>系统通知</span>`;
      sub.textContent = '系统消息与自动提醒';
    } else if (S.chat?.peer) {
      title.innerHTML = `${avatarHtml(S.chat.peer, 'sm')}<span>${esc(S.chat.peer.full_name || S.chat.peer.username)}</span><em>${esc(roleLabel(S.chat.peer.role))}</em>`;
      sub.textContent = S.chat.peer.username ? `@${S.chat.peer.username}` : '一对一聊天';
    } else {
      title.textContent = '消息中心';
      sub.textContent = '选择一个会话开始';
    }
  }

  function paintThread() {
    const host = rootEl?.querySelector('#msgThread');
    if (!host) return;
    if (!S.chat) {
      host.innerHTML = '<div class="msg-empty"><div class="msg-empty-mark">◌</div><b>选择一个会话</b><span>左侧是同事与系统通知，审批分享会出现在你与分享人的对话中。</span></div>';
      return;
    }
    if (S.chat.kind === 'system') {
      const msgs = S.chat.messages || [];
      host.innerHTML = `<div class="msg-system-intro"><span class="msg-avatar sys sm">系</span><div><b>系统通知</b><span>系统的自动提醒会集中显示在这里。</span></div></div>
        ${msgs.length ? msgs.map((m) => `<div class="msg-system-item"><div class="msg-system-meta">系统通知 · ${esc(fmtConvTime(m.created_at))}</div><div class="msg-system-body">${esc(m.body).replace(/\n/g, '<br>')}${linkCard(m)}</div></div>`).join('') : '<div class="msg-empty small"><b>暂无系统通知</b><span>有新的系统提醒时会显示在这里。</span></div>'}`;
      paintComposer();
      bindLinks();
      host.scrollTop = host.scrollHeight;
      return;
    }
    const msgs = S.chat.messages || [];
    let lastDay = '';
    const html = [];
    for (const m of msgs) {
      const day = fmtDay(m.created_at);
      if (day !== lastDay) {
        html.push(`<div class="msg-day"><span>${esc(day)}</span></div>`);
        lastDay = day;
      }
      const mine = String(m.sender_id) === meId();
      const peer = S.chat.peer || {};
      const who = mine ? { full_name: '我', avatar: (state.user && state.user.avatar) || '' } : peer;
      html.push(`<div class="msg-line ${mine ? 'mine' : ''}">
        ${avatarHtml(who, 'chat')}
        <div class="msg-bubble-wrap">
          <div class="msg-bubble">${esc(m.body).replace(/\n/g, '<br>')}${linkCard(m)}</div>
          <div class="msg-time">${esc(fmtClock(m.created_at))}${mine && m.read_at ? ' · 已读' : ''}</div>
        </div>
      </div>`);
    }
    host.innerHTML = html.length ? html.join('') : '<div class="msg-empty small"><b>还没有消息</b><span>在下方输入框里发出第一条消息。</span></div>';
    paintComposer();
    bindLinks();
    host.scrollTop = host.scrollHeight;
  }

  function bindLinks() {
    rootEl?.querySelectorAll('.msg-approval-card').forEach((b) => b.addEventListener('click', () => {
      const type = b.dataset.linkType;
      const id = b.dataset.linkId;
      if (type && id && typeof window.openApprovalDetail === 'function') window.openApprovalDetail(type, id);
      else tip('审批详情入口不可用', 'err');
    }));
  }

  function paintComposer() {
    const host = rootEl?.querySelector('#msgComposer');
    if (!host) return;
    if (!S.chat || S.chat.kind === 'system') {
      host.innerHTML = `<div class="msg-composer-note">系统通知只用于接收系统提醒，无需回复。</div>`;
      return;
    }
    if (!canSend()) {
      host.innerHTML = `<div class="msg-composer-note">当前账号仅有查看权限，无法发送消息。</div>`;
      return;
    }
    host.innerHTML = `<div class="msg-compose-box">
      <textarea id="msgInput" rows="2" placeholder="发消息给 ${esc(S.chat.peer?.full_name || '')}…"></textarea>
      <div class="msg-compose-foot"><span>Enter 发送 · Shift + Enter 换行</span><button class="btn" id="msgSendBtn" type="button">发送</button></div>
    </div>`;
    const input = host.querySelector('#msgInput');
    const btn = host.querySelector('#msgSendBtn');
    const send = async () => {
      const body = input.value.trim();
      if (!body) { input.focus(); return; }
      btn.disabled = true;
      try {
        await api('/messages/send', { method: 'POST', body: { recipient_ids: [S.chat.peer.id], body } });
        input.value = '';
        await fetchConversations();
        await openView(String(S.chat.peer.id), { silent: true });
      } catch (e) {
        tip(e.message, 'err');
        btn.disabled = false;
      }
    };
    btn.addEventListener('click', send);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    input.focus();
  }

  async function fetchConversations() {
    const r = await api('/messages/conversations');
    S.conv = r.data;
    paintSide();
    return S.conv;
  }

  async function openView(view, { silent = false } = {}) {
    if (!view) return;
    S.view = String(view);
    const seq = ++S.seq;
    paintSide();
    const host = rootEl?.querySelector('#msgThread');
    if (host && !silent) host.innerHTML = '<div class="empty">加载中…</div>';
    try {
      if (S.view === 'system') {
        const r = await api('/messages/system');
        if (seq !== S.seq) return;
        S.chat = { kind: 'system', messages: r.data.messages || [] };
        if (S.conv?.system) S.conv.system.unread = 0;
      } else {
        const r = await api('/messages/chat/' + encodeURIComponent(S.view));
        if (seq !== S.seq) return;
        S.chat = { kind: 'person', peer: r.data.peer, messages: r.data.messages || [] };
        const row = (S.conv?.people || []).find((u) => String(u.id) === S.view);
        if (row) row.unread = 0;
      }
      paintHead();
      paintThread();
      paintSide();
    } catch (e) {
      if (host) host.innerHTML = `<div class="msg-empty small"><b>加载失败</b><span>${esc(e.message)}</span></div>`;
    }
  }

  async function ensureRecipients() {
    if (S.recipients) return S.recipients;
    const r = await api('/messages/recipients');
    S.recipients = r.data || [];
    return S.recipients;
  }

  function pickerHtml(users, selected) {
    return `<div class="msg-picker" data-picker>
      <button type="button" class="msg-picker-toggle" data-picker-toggle>
        <span class="msg-picker-label" data-picker-label>选择接收人</span>
        <span class="msg-picker-arrow">▾</span>
      </button>
      <div class="msg-picker-pop" data-picker-pop hidden>
        <div class="msg-picker-search"><input type="search" data-picker-search placeholder="搜索姓名 / 账号" /></div>
        <div class="msg-picker-tools"><button type="button" class="msg-link-btn" data-picker-all>全选</button><button type="button" class="msg-link-btn" data-picker-none>清空</button></div>
        <div class="msg-picker-list" data-picker-list>
          ${users.length ? users.map((u) => `<label class="msg-picker-item" data-search="${esc(`${u.full_name} ${u.username} ${roleLabel(u.role)}`.toLowerCase())}">
            <input type="checkbox" value="${esc(u.id)}" ${selected.has(String(u.id)) ? 'checked' : ''} />
            ${avatarHtml(u, 'tiny')}
            <span class="msg-picker-name"><b>${esc(u.full_name || u.username)}</b><em>${esc(roleLabel(u.role))}${u.username ? ` · ${esc(u.username)}` : ''}</em></span>
          </label>`).join('') : '<div class="msg-picker-empty">暂无可选账号</div>'}
        </div>
      </div>
    </div>
    <div class="msg-picked" data-picked></div>`;
  }

  function wirePicker(m, selected) {
    const picker = m.q('[data-picker]');
    const pop = m.q('[data-picker-pop]');
    const label = m.q('[data-picker-label]');
    const picked = m.q('[data-picked]');
    const users = S.recipients || [];
    const userById = new Map(users.map((u) => [String(u.id), u]));
    const paint = () => {
      const list = [...selected].map((id) => userById.get(String(id))).filter(Boolean);
      label.textContent = list.length ? `已选择 ${list.length} 人` : '选择接收人';
      picked.innerHTML = list.map((u) => `<span class="msg-picked-chip">${esc(u.full_name || u.username)}<button type="button" data-picked-remove="${esc(u.id)}" aria-label="移除">✕</button></span>`).join('');
      picked.querySelectorAll('[data-picked-remove]').forEach((b) => {
        if (window.paintInlineAction) window.paintInlineAction(b, 'delete', 'global', '移除');
        b.addEventListener('click', () => {
          selected.delete(String(b.dataset.pickedRemove));
          const cb = m.mask.querySelector(`[data-picker-list] input[value="${CSS.escape(String(b.dataset.pickedRemove))}"]`);
          if (cb) cb.checked = false;
          paint();
        });
      });
    };
    m.q('[data-picker-toggle]').addEventListener('click', (e) => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
      if (!pop.hidden) {
        m.q('[data-picker-search]')?.focus();
        requestAnimationFrame(() => pop.scrollIntoView({ block: 'nearest' }));
      }
    });
    m.mask.addEventListener('click', (e) => {
      if (!pop.hidden && !picker.contains(e.target)) pop.hidden = true;
    });
    m.q('[data-picker-search]').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      m.qa('[data-picker-list] .msg-picker-item').forEach((el) => { el.hidden = Boolean(q) && !String(el.dataset.search || '').includes(q); });
    });
    m.qa('[data-picker-list] input[type=checkbox]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) selected.add(String(cb.value)); else selected.delete(String(cb.value));
      paint();
    }));
    m.q('[data-picker-all]').addEventListener('click', () => {
      m.qa('[data-picker-list] .msg-picker-item').forEach((el) => {
        if (el.hidden) return;
        const cb = el.querySelector('input');
        if (cb) { cb.checked = true; selected.add(String(cb.value)); }
      });
      paint();
    });
    m.q('[data-picker-none]').addEventListener('click', () => {
      selected.clear();
      m.qa('[data-picker-list] input[type=checkbox]').forEach((cb) => { cb.checked = false; });
      paint();
    });
    paint();
  }

  async function openCompose() {
    if (!canSend()) return tip('当前账号无发送消息权限', 'err');
    let users = [];
    try { users = await ensureRecipients(); } catch (e) { return tip(e.message, 'err'); }
    const selected = new Set();
    const m = modal(`<div class="modal-head"><h3>写消息</h3><button class="x" type="button" data-close>✕</button></div>
      <div class="modal-body msg-compose-modal">
        <label class="kb-lb">接收人</label>
        ${pickerHtml(users, selected)}
        <label class="kb-lb">正文</label>
        <textarea class="in" id="msgNewBody" rows="7" placeholder="输入消息正文…"></textarea>
        <div class="msg-form-hint">仅支持选择接收人和正文，不设主题、落款、抄送与附件。</div>
      </div>
      <div class="modal-foot"><button class="btn subtle" type="button" data-close>取消</button><button class="btn" type="button" id="msgNewSend">发送</button></div>`, 600);
    wirePicker(m, selected);
    const btn = m.q('#msgNewSend');
    btn.addEventListener('click', async () => {
      if (!selected.size) return tip('请选择至少一名接收人', 'err');
      const body = m.q('#msgNewBody').value.trim();
      if (!body) return tip('请填写消息正文', 'err');
      btn.disabled = true;
      try {
        await api('/messages/send', { method: 'POST', body: { recipient_ids: [...selected], body } });
        m.close();
        S.view = String([...selected][0]);
        await fetchConversations();
        await openView(S.view);
        tip(`已发送给 ${selected.size} 人`);
      } catch (e) { tip(e.message, 'err'); btn.disabled = false; }
    });
  }

  /* 审批列表的行操作调用：把审批卡片分享给一个或多个活跃账号 */
  async function openApprovalShareDialog(opts = {}) {
    if (!canSend()) return tip('当前账号无分享权限', 'err');
    const linkType = String(opts.link_type || opts.type || '').trim();
    const linkId = String(opts.link_id || opts.id || '').trim();
    const linkTitle = String(opts.link_title || opts.title || '审批详情').trim();
    if (!linkType || !linkId) return tip('审批信息不完整，无法分享', 'err');
    let users = [];
    try { users = await ensureRecipients(); } catch (e) { return tip(e.message, 'err'); }
    const selected = new Set();
    const m = modal(`<div class="modal-head"><h3>分享审批</h3><button class="x" type="button" data-close>✕</button></div>
      <div class="modal-body msg-compose-modal">
        <div class="msg-share-preview"><span class="mac-kicker">审批分享</span><b>${esc(linkTitle)}</b><span>接收人点击消息中的卡片即可查看审批详情</span></div>
        <label class="kb-lb">接收人</label>
        ${pickerHtml(users, selected)}
      </div>
      <div class="modal-foot"><button class="btn subtle" type="button" data-close>取消</button><button class="btn" type="button" id="msgShareSend">立即分享</button></div>`, 600);
    wirePicker(m, selected);
    const btn = m.q('#msgShareSend');
    btn.addEventListener('click', async () => {
      if (!selected.size) return tip('请选择至少一名接收人', 'err');
      btn.disabled = true;
      try {
        await api('/messages/share', {
          method: 'POST',
          body: { recipient_ids: [...selected], link_type: linkType, link_id: linkId, link_title: linkTitle },
        });
        m.close();
        tip(`已分享给 ${selected.size} 人`);
        if (rootEl && document.body.contains(rootEl)) {
          S.view = String([...selected][0]);
          await fetchConversations();
          await openView(S.view);
        }
      } catch (e) { tip(e.message, 'err'); btn.disabled = false; }
    });
  }

  window.openApprovalShareDialog = openApprovalShareDialog;

  window.renderMessagePage = async function renderMessagePage(root) {
    rootEl = root;
    S.chat = null;
    S.view = '';
    root.innerHTML = window.pageHead('消息中心', '') + `
      <div class="page-body msg-workspace">
        <aside class="msg-side">
          <div class="msg-side-head">
            <div class="msg-side-title">会话</div>
            <button class="msg-new-btn" id="msgNewChatBtn" type="button" title="发起会话">＋</button>
          </div>
          <div class="msg-search"><input id="msgSearch" type="search" placeholder="搜索联系人 / 消息" autocomplete="off" /></div>
          <div class="msg-conv-list" id="msgConvList"><div class="empty">加载中…</div></div>
        </aside>
        <section class="msg-main">
          <header class="msg-chat-head">
            <div id="msgChatTitle" class="msg-chat-title">消息中心</div>
            <div id="msgChatSub" class="msg-chat-sub">选择一个会话开始</div>
          </header>
          <div class="msg-thread" id="msgThread"><div class="empty">加载中…</div></div>
          <footer class="msg-composer" id="msgComposer"></footer>
        </section>
      </div>`;

    const newBtn = root.querySelector('#msgNewChatBtn');
    if (newBtn) newBtn.addEventListener('click', openCompose);
    root.querySelector('#msgSearch').addEventListener('input', (e) => { S.q = e.target.value; paintSide(); });

    try {
      await fetchConversations();
      await openView('system');
    } catch (e) {
      root.querySelector('#msgConvList').innerHTML = `<div class="msg-conv-empty">${esc(e.message)}</div>`;
      root.querySelector('#msgThread').innerHTML = `<div class="msg-empty small"><b>加载失败</b><span>${esc(e.message)}</span></div>`;
    }
  };
})();
