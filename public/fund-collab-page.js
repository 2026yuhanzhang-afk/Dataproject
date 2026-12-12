/* 基金协同 —— 与项目协同同构的三栏协作窗口 */
(function () {
  const AGENT_CATALOG = [
    { key: 'kb', name: '知识库管理 Agent', role: '文档检索与归档', color: '#2f7cf6', icon: '◈', avatar: '/uploads/avatars/agent-kb.jpg', desc: '从公共知识库推荐资料，整理引用与归档建议' },
    { key: 'research', name: '投研分析 Agent', role: '行业与公司研究', color: '#7c5cff', icon: '✦', avatar: '/uploads/avatars/agent-research.jpg', desc: '提炼基金投向、项目组合与退出路径' },
    { key: 'finance', name: '财务尽调 Agent', role: '财务与模型分析', color: '#16a085', icon: '▤', avatar: '/uploads/avatars/agent-finance.jpg', desc: '核对 DPI、TVPI、IRR 与分配测算' },
    { key: 'legal', name: '法务合规 Agent', role: '协议与合规', color: '#e08c2b', icon: '§', avatar: '/uploads/avatars/agent-legal.jpg', desc: '提示 LPA、侧 letter 与合规材料清单' },
  ];
  const FUND_TABS = [
    ['prep', '筹备期', '尚未设立 / 备案'],
    ['raising', '募集期', 'LP 募集与备案'],
    ['invest', '投资期', '项目投资与投后'],
    ['exit', '退出期', '退出与分配'],
    ['liquidated', '已清算', '清算完成'],
  ];
  const TAB_META = Object.fromEntries(FUND_TABS.map(([key, label, desc]) => [key, { label, desc }]));
  const HUMAN_COLORS = ['#2f80ed', '#8a5cf6', '#0f9f8f', '#d97706', '#c2418f', '#456b8a', '#9a6b3f', '#4b7bec'];
  const esc2 = (v) => esc(v == null ? '' : String(v));
  const shortTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toTimeString().slice(0, 5);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const relTime = (iso) => {
    if (!iso) return '刚刚';
    const t = new Date(iso).getTime();
    const diff = Date.now() - t;
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 3600 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 24 * 3600 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 7 * 24 * 3600 * 1000) return Math.floor(diff / 86400000) + ' 天前';
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };
  const money = (n) => {
    const v = Number(n || 0);
    if (!v) return '—';
    if (v >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, '') + ' 亿';
    if (v >= 1e4) return (v / 1e4).toFixed(0) + ' 万';
    return v.toLocaleString();
  };
  const colorOf = (name) => {
    let h = 0;
    for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    return HUMAN_COLORS[h % HUMAN_COLORS.length];
  };
  const agentOf = (key) => AGENT_CATALOG.find((a) => a.key === key) || null;
  const initial = (name) => String(name || '·').slice(0, 1);

  function pageFundCollab(root) {
    if (window.__fundCollabPoll) { clearInterval(window.__fundCollabPoll); window.__fundCollabPoll = null; }
    /* 「基金详情」点「进入基金协同」带过来的目标基金：只生效一次，进页就清掉。
       否则这个 id 会长期挂在 state 上，以后每次正常进入都会被它带偏。 */
    const jumpId = String(state.fundCollabJumpId || '');
    if (jumpId) state.fundCollabJumpId = '';
    const P = {
      funds: [], tab: FUND_TABS.some(([k]) => k === state.fundCollabTab) ? state.fundCollabTab : 'invest',
      activeId: jumpId || state.fundCollabId || '',
      detail: null, messages: [], resources: [], perms: { can_upload: false, can_approve: false },
      pollTick: 0, busy: false, waitingAgent: false,
    };
    const q = (s) => root.querySelector(s);
    const canStartFundCollab = () => Boolean(state.user && ['super_admin', 'partner', 'investment_manager', 'operation_manager'].includes(state.user.role));
    let mentionOpen = false;

    root.innerHTML = `
      <div class="collab-page">
        <div class="collab-shell">
          <aside class="collab-left">
            <div class="collab-left-head">
              <div class="collab-logo fund">◎</div>
              <div class="ops-left-head-main">
                <div class="ops-head-title-row">
                  <b>基金协同</b>
                  <button class="collab-new-icon" id="fundNew" type="button" title="发起协同" aria-label="发起协同">${CollabDocTools.newCollabIcon()}</button>
                </div>
              </div>
            </div>
            <div class="collab-tabs collab-select-wrap">
              <label class="collab-select-label" for="collabTabSelect">基金阶段</label>
              <select id="collabTabSelect" class="collab-tab-select">
                ${FUND_TABS.map(([key, label, desc]) => `<option value="${key}" ${P.tab === key ? 'selected' : ''}>${label} · ${desc}</option>`).join('')}
              </select>
            </div>
            <div class="collab-search"><input id="collabSearch" placeholder="搜索基金名称 / 简称" autocomplete="off" /></div>
            <div class="collab-projects" id="collabFunds"><div class="collab-empty-mini">正在载入基金…</div></div>
            <div class="collab-left-foot"><span>我的基金</span><b id="collabMineCount">—</b></div>
          </aside>

          <section class="collab-center" id="collabCenter">
            <div class="collab-empty"><span>◎</span><b>选择一只基金开始协同</b><p>左侧按筹备、募集、投资、退出、已清算五个阶段展示基金。</p></div>
          </section>

          <aside class="collab-right" id="collabRight">
            <div class="collab-res-head"><div><h3>资源池</h3><p>基金资料与 Agent 产物</p></div><span id="collabResCount">0</span></div>
            <div class="collab-res-scroll" id="collabResScroll"><div class="collab-empty-mini">选择基金后展示资源</div></div>
          </aside>
        </div>
      </div>`;

    const setTab = (tab) => {
      P.tab = FUND_TABS.some(([k]) => k === tab) ? tab : 'invest';
      state.fundCollabTab = P.tab;
      renderList();
      const list = filteredFunds();
      if (list.length && !list.some((f) => f.id === P.activeId)) openFund(list[0].id);
      else if (!list.length) renderCenterEmpty();
    };
    const filteredFunds = () => {
      const kw = String((q('#collabSearch') || {}).value || '').trim().toLowerCase();
      return P.funds.filter((f) => f.tab === P.tab).filter((f) => !kw
        || String(f.name || '').toLowerCase().includes(kw)
        || String(f.short_name || '').toLowerCase().includes(kw)
        || String(f.manager_name || '').toLowerCase().includes(kw));
    };

    function renderList() {
      if (!q('#collabFunds')) return;
      const counts = {};
      FUND_TABS.forEach(([key]) => { counts[key] = P.funds.filter((f) => f.tab === key).length; });
      const tabSel = q('#collabTabSelect');
      if (tabSel) {
        FUND_TABS.forEach(([key, label]) => {
          const opt = tabSel.querySelector(`option[value="${key}"]`);
          if (opt) opt.textContent = `${label}（${counts[key]}）`;
        });
        tabSel.value = P.tab;
      }
      q('#collabMineCount').textContent = P.funds.length;
      const list = filteredFunds();
      if (!list.length) {
        q('#collabFunds').innerHTML = `<div class="collab-empty-mini">${P.funds.length ? '该阶段暂无基金' : (canStartFundCollab() ? '还没有可协同的基金，请先在基金管理中创建基金' : '还没有可协同的基金')}<br />${canStartFundCollab() ? '可点击上方协同图标选择基金发起' : '基金团队成员会自动加入对应基金空间'}</div>`;
        return;
      }
      q('#collabFunds').innerHTML = list.map((f) => {
        const ms = (f.members || []).slice(0, 4);
        return `<div class="collab-proj ${f.id === P.activeId ? 'active' : ''}" data-fund="${f.id}">
          <div class="collab-proj-top"><b title="${esc2(f.short_name || f.name)}">${esc2(f.short_name || f.name)}</b><em>${esc2(f.lifecycle_stage || '—')}</em></div>
          <div class="collab-proj-company">${esc2(f.manager_name || f.fund_type || '—')} · 规模 ${money(f.committed_size)}</div>
          <div class="collab-proj-bottom">
            <div class="collab-mini-avatars">${ms.map((m) => `<i style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</i>`).join('')}${ms.length ? '' : '<i class="ghost">·</i>'}</div>
            <small>${relTime(f.last_active_at)}</small>
          </div>
          ${f.last_message ? `<div class="collab-proj-last">${esc2(f.last_sender || '')}：${esc2(String(f.last_message).replace(/\s+/g, ' ').slice(0, 34))}</div>` : ''}
        </div>`;
      }).join('');
      q('#collabFunds').querySelectorAll('[data-fund]').forEach((el) => el.addEventListener('click', () => openFund(el.dataset.fund)));
    }

    async function loadFunds(preferredId, strict) {
      try {
        const d = await api('/fund-collab/funds');
        P.funds = d.data || [];
        const newBtn = q('#fundNew');
        if (newBtn) newBtn.style.display = (d.can_create !== false && canStartFundCollab()) ? '' : 'none';
        /* 带目标基金进来时：
           ① 它可能不在当前阶段标签下 —— 先全局找出来、切到它所属的阶段，
              否则下面会回退成当前阶段的第一个基金，点哪只进哪只都是错的；
           ② 从「基金详情」跳过来但列表里没有（没被加入该基金协同）—— 明说，
              不要悄悄打开另一只基金假装成功。 */
        if (preferredId) {
          const target = P.funds.find((f) => f.id === preferredId);
          if (!target && strict) {
            renderCenterEmpty(); /* 它内部会重画左侧列表，提示文案必须放在它之后 */
            q('#collabFunds').innerHTML = '<div class="collab-empty-mini">暂无法进入该基金的协同<br />可能尚未加入，或基金已停用</div>';
            return;
          }
          if (target && target.tab !== P.tab) {
            P.tab = target.tab;
            state.fundCollabTab = P.tab;
            const sel = q('#collabTabSelect');
            if (sel) sel.value = P.tab;
          }
        }
        const list = P.funds.filter((f) => f.tab === P.tab);
        let id = preferredId || P.activeId;
        if (!list.some((f) => f.id === id)) id = (list[0] || {}).id;
        renderList();
        if (id) await openFund(id);
        else renderCenterEmpty();
      } catch (e) {
        q('#collabFunds').innerHTML = `<div class="collab-empty-mini">${esc2(e.message)}</div>`;
      }
    }

    function renderCenterEmpty() {
      P.activeId = '';
      P.detail = null;
      P.messages = [];
      P.resources = [];
      state.fundCollabId = '';
      renderList();
      q('#collabCenter').innerHTML = `<div class="collab-empty"><span>◎</span><b>选择一只基金开始协同</b><p>基金对话、成员与 Agent 都在这里汇聚。</p></div>`;
      q('#collabRight').innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>基金资料与 Agent 产物</p></div><span>0</span></div><div class="collab-empty-mini">选择基金后展示资源</div>`;
    }

    async function openFund(id) {
      if (!id) return;
      P.activeId = id;
      state.fundCollabId = id;
      renderList();
      q('#collabCenter').innerHTML = '<div class="collab-loading"><i></i>正在载入基金对话…</div>';
      q('#collabRight').innerHTML = '<div class="collab-res-head"><div><h3>资源池</h3><p>基金资料与 Agent 产物</p></div></div><div class="collab-empty-mini">加载中…</div>';
      try {
        const d = await api('/fund-collab/funds/' + id);
        if (P.activeId !== id) return;
        P.detail = d.data;
        P.messages = d.data.messages || [];
        P.resources = d.data.resources || [];
        P.perms = {
          can_upload: Boolean(d.data.viewer && d.data.viewer.can_upload !== false),
          can_approve: Boolean(d.data.viewer && d.data.viewer.can_approve),
        };
        if (FUND_TABS.some(([k]) => k === d.data.tab)) {
          P.tab = d.data.tab;
          state.fundCollabTab = P.tab;
        }
        renderList();
        renderCenter();
        renderResources();
        startPolling();
      } catch (e) {
        q('#collabCenter').innerHTML = `<div class="collab-empty"><span>!</span><b>无法打开基金</b><p>${esc2(e.message)}</p></div>`;
      }
    }

    function renderCenter() {
      const d = P.detail;
      const agentCount = (d.agents || []).length;
      const memberCount = (d.members || []).length;
      const meta = TAB_META[d.tab] || TAB_META.invest;
      const sub = [d.lifecycle_stage, d.fund_type, `${money(d.committed_size)} 规模`].filter(Boolean).join(' · ');
      q('#collabCenter').innerHTML = `
        <header class="collab-chat-head collab-chat-head-v2">
          <div class="collab-chat-title">
            <span class="collab-pipe ${esc2(d.tab)}">${esc2(meta.label)}</span>
            <div><h2>${esc2(d.short_name || d.name)}</h2>
            <div class="collab-muted">${esc2(sub)} · ${memberCount} 人 + ${agentCount} Agent</div></div>
          </div>
          <div class="collab-head-stats">
            <button class="collab-stat-pill" id="collabMembersBtn" type="button" title="查看成员列表">
              <span class="collab-stat-ico people">${window.uiNavIcon ? window.uiNavIcon('◉', 'secondary', { size: 12 }) : '◉'}</span>
              <span>成员</span><b>${memberCount}</b>
            </button>
            <button class="collab-stat-pill agent" id="collabAgentsBtn" type="button" title="查看 Agent 列表">
              <span class="collab-stat-ico">${window.uiNavIcon ? window.uiNavIcon('☺', 'secondary', { size: 12 }) : '✦'}</span>
              <span>Agent</span><b>${agentCount}</b>
            </button>
          </div>
        </header>
        <div class="collab-msgs" id="collabMsgs"></div>
        <div class="collab-composer">
          <div class="collab-quick" id="collabQuick"></div>
          <div class="collab-compose-box">
            <div class="collab-input" id="collabInput" contenteditable="true" role="textbox" aria-label="基金消息"
              data-placeholder="发消息给基金组，输入 @ 提及成员或 Agent"></div>
            <div class="collab-compose-bar">
              <button class="collab-tool" id="collabUploadBtn" title="上传资料到资源池" ${P.perms.can_upload ? '' : 'disabled'}>＋</button>
              <span class="collab-compose-hint">Enter 发送 · Shift + Enter 换行</span>
              <button class="collab-send" id="collabSendBtn" title="发送">发送</button>
            </div>
            <div class="collab-mention-pop" id="collabMentionPop" style="display:none">
              <input id="collabMentionSearch" placeholder="搜索成员或 Agent" autocomplete="off" />
              <div class="collab-mention-list" id="collabMentionList"></div>
            </div>
          </div>
          <input type="file" id="collabFileInput" multiple style="display:none" />
        </div>`;
      renderMessages();
      renderQuick();
      bindComposer();
      bindHeader();
    }

    function bindHeader() {
      q('#collabMembersBtn')?.addEventListener('click', () => showMembers('member'));
      q('#collabAgentsBtn')?.addEventListener('click', () => showMembers('agent'));
    }

    function showMembers(kind = 'member') {
      const d = P.detail;
      const showAgents = kind !== 'member';
      const showPeople = kind !== 'agent';
      const title = kind === 'agent' ? '基金 Agent 列表' : '基金成员列表';
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" style="max-width:520px">
        <h3>${title}</h3>
        <div class="collab-member-modal">
          ${showPeople ? `<div class="ops-member-section-title">成员 <span>${(d.members || []).length} 人</span></div>
          ${(d.members || []).map((m) => `<div class="collab-member-row"><span class="collab-member-avatar" style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</span><div><b>${esc2(m.full_name)}</b><small>${esc2(m.role)} · 成员</small></div></div>`).join('') || '<div class="ops-empty-inline">暂无成员</div>'}` : ''}
          ${showAgents ? `<div class="ops-member-section-title">Agent <span>${(d.agents || []).length} 个</span></div>
          ${(d.agents || []).map((a) => `<div class="collab-member-row"><span class="collab-member-avatar agent" style="background:${esc2(a.color)}">${CollabDocTools.avatarInner(a.name, a.avatar)}</span><div><b>${esc2(a.name)}</b><small>${esc2(a.role)} · Agent</small></div></div>`).join('') || '<div class="ops-empty-inline">暂无 Agent</div>'}` : ''}
        </div>
      </div>`;
      document.body.appendChild(mask);
    }

    function knownNames() {
      return [
        ...((P.detail && P.detail.members) || []).map((m) => ({ name: m.full_name, color: colorOf(m.full_name), agent: false })),
        ...((P.detail && P.detail.agents) || []).map((a) => ({ name: a.name, color: a.color, agent: true })),
      ];
    }

    function formatContent(text, mentions, isAgent) {
      /* Agent 回复走 Markdown（表格/列表/标题），成员发言保持纯文本 */
      if (window.collabRenderContent) {
        return window.collabRenderContent(text, mentions, {
          isAgent: Boolean(isAgent),
          names: () => knownNames().map((n) => n.name),
        });
      }
      let out = esc2(text);
      const names = (mentions || []).map((m) => m.name).filter(Boolean);
      const all = [...new Set([...names, ...knownNames().map((n) => n.name)])];
      for (const name of all) {
        if (!name) continue;
        out = out.split('@' + esc2(name)).join(`<span class="collab-inline-mention">@${esc2(name)}</span>`);
        out = out.split('@' + name).join(`<span class="collab-inline-mention">@${esc2(name)}</span>`);
      }
      return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br />');
    }

    /* 显示层兜底：同一个人 5 秒内两条一模一样的话只渲染一条 */
    function dedupeNearIdentical(list) {
      const out = [];
      for (const m of list) {
        const twin = out.find((x) => x.sender_type === m.sender_type
          && String(x.content || '') === String(m.content || '')
          && Math.abs(new Date(x.created_at).getTime() - new Date(m.created_at).getTime()) < 5000);
        if (!twin) out.push(m);
      }
      return out;
    }

    function renderMessages() {
      const box = q('#collabMsgs');
      if (!box) return;
      if (box.classList.contains('doc-viewing')) return;
      if (!P.messages.length) {
        box.innerHTML = '<div class="collab-chat-empty"><span>◎</span><b>基金对话还没开始</b><p>发一条消息，或点击下方头像 @ 基金成员 / Agent。</p></div>';
        return;
      }
      box.innerHTML = dedupeNearIdentical(P.messages).map((m) => {
        const isMe = m.sender_type === 'user' && m.sender_user_id === state.user.id;
        const isAgent = m.sender_type === 'agent';
        const agent = isAgent ? agentOf(m.agent_key) : null;
        const sender = isAgent ? null : (P.detail.members || []).find((x) => x.user_id === m.sender_user_id);
        const color = isAgent ? (agent ? agent.color : '#2f7cf6') : (isMe ? '#e8532f' : colorOf(m.sender_name));
        return `<div class="collab-msg ${isMe ? 'me' : ''} ${isAgent ? 'agent' : ''}">
          ${isMe ? '' : `<div class="collab-msg-avatar" style="background:${color}">${isAgent ? CollabDocTools.avatarInner(agent ? agent.name : m.sender_name, agent && agent.avatar) : CollabDocTools.avatarInner(m.sender_name, sender && sender.avatar)}</div>`}
          <div class="collab-msg-body">
            <div class="collab-msg-who"><b>${esc2(isMe ? '我' : m.sender_name)}</b>${isAgent ? '<em>Agent</em>' : ''}<small>${shortTime(m.created_at)}</small></div>
            <div class="collab-bubble" style="--sender:${color}">${formatContent(m.content, m.mentions, m.sender_type === 'agent')}</div>
          </div>
        </div>`;
      }).join('');
      if (P.waitingAgent) {
        box.innerHTML += `<div class="collab-msg agent">
          <div class="collab-msg-avatar" style="background:#2f7cf6">◈</div>
          <div class="collab-msg-body">
            <div class="collab-msg-who"><b>Agent</b><em>Agent</em><small>处理中</small></div>
            <div class="collab-bubble" style="--sender:#2f7cf6">正在读基金台账并思考，通常 30–70 秒，请稍候…</div>
          </div>
        </div>`;
      }
      box.scrollTop = box.scrollHeight;
    }

    function renderQuick() {
      const strip = q('#collabQuick');
      if (!strip || !P.detail) return;
      const people = (P.detail.members || []).map((m) => ({
        kind: 'user', id: m.user_id, name: m.full_name, role: m.role, avatar: m.avatar,
        color: colorOf(m.full_name), self: m.user_id === state.user.id,
      }));
      const agents = (P.detail.agents || []).map((a) => ({
        kind: 'agent', id: a.agent_key, name: a.name, role: a.role, color: a.color, avatar: a.avatar, self: false,
      }));
      const all = [...people, ...agents];
      strip.innerHTML = `${all.map((x) => `
        <button class="collab-quick-person ${x.kind === 'agent' ? 'agent' : ''} ${x.self ? 'self' : ''}"
          data-kind="${x.kind}" data-mid="${esc2(x.id)}" data-name="${esc2(x.name)}" title="${esc2(x.name)} · ${esc2(x.role || (x.kind === 'agent' ? 'Agent' : '成员'))}">
          <i style="background:${x.color}">${CollabDocTools.avatarInner(x.name, x.avatar)}</i>
          <span>${esc2(x.self ? '我' : x.name.replace(' Agent', ''))}</span>
        </button>`).join('')}`;
      strip.querySelectorAll('[data-mid]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.kind === 'user' && b.dataset.mid === state.user.id) { kbTip('这是你自己，无需 @ 自己'); return; }
        insertMention({ type: b.dataset.kind, id: b.dataset.mid, name: b.dataset.name });
      }));
    }

    function currentCaretInInput() {
      const input = q('#collabInput');
      const sel = window.getSelection();
      return Boolean(input && sel && sel.rangeCount && input.contains(sel.anchorNode));
    }

    function insertMention(item) {
      const input = q('#collabInput');
      if (!input) return;
      const last = input.lastChild;
      if (last && last.nodeType === Node.TEXT_NODE && last.textContent.endsWith('@')) {
        last.textContent = last.textContent.slice(0, -1);
        if (!last.textContent) last.remove();
      }
      const chip = document.createElement('span');
      chip.className = 'collab-mention-chip';
      chip.contentEditable = 'false';
      chip.dataset.kind = item.type;
      chip.dataset.mid = item.id;
      chip.dataset.name = item.name;
      chip.textContent = '@' + item.name;
      chip.title = '点击移除';
      chip.addEventListener('click', (e) => { e.stopPropagation(); chip.remove(); input.focus(); });
      const sel = window.getSelection();
      let range = null;
      if (currentCaretInInput()) {
        range = sel.getRangeAt(0);
        range.deleteContents();
      } else {
        range = document.createRange();
        range.selectNodeContents(input);
        range.collapse(false);
      }
      range.insertNode(chip);
      const space = document.createTextNode('\u00A0');
      chip.parentNode.insertBefore(space, chip.nextSibling);
      range.setStart(space, 1);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      input.focus();
      closeMentionPop();
    }

    function bindComposer() {
      const input = q('#collabInput');
      const sendBtn = q('#collabSendBtn');
      const pop = q('#collabMentionPop');
      const search = q('#collabMentionSearch');
      const list = q('#collabMentionList');
      const fileInput = q('#collabFileInput');

      const renderMentionList = () => {
        const kw = String(search.value || '').trim().toLowerCase();
        const people = ((P.detail && P.detail.members) || []).map((m) => ({
          type: 'user', id: m.user_id, name: m.full_name, role: m.role, avatar: m.avatar, color: colorOf(m.full_name), self: m.user_id === state.user.id,
        }));
        const agents = ((P.detail && P.detail.agents) || []).map((a) => ({
          type: 'agent', id: a.agent_key, name: a.name, role: a.role, color: a.color, avatar: a.avatar, self: false,
        }));
        const all = [...people, ...agents].filter((x) => !kw || x.name.toLowerCase().includes(kw) || String(x.role).toLowerCase().includes(kw));
        list.innerHTML = all.length ? all.map((x) => `<button class="collab-mention-row" data-type="${x.type}" data-mid="${esc2(x.id)}" data-name="${esc2(x.name)}">
          <i class="${x.type === 'agent' ? 'agent' : ''}" style="background:${esc2(x.color)}">${CollabDocTools.avatarInner(x.name, x.avatar)}</i>
          <b>${esc2(x.name)}</b><em>${x.type === 'agent' ? 'Agent' : '成员'}</em><small>${esc2(x.role || '')}</small>
        </button>`).join('') : '<div class="collab-empty-mini">没有匹配的成员</div>';
        list.querySelectorAll('[data-mid]').forEach((b) => b.addEventListener('click', () => insertMention({
          type: b.dataset.type, id: b.dataset.mid, name: b.dataset.name,
        })));
      };

      const openMentionPop = () => {
        if (!pop) return;
        pop.style.display = 'block';
        mentionOpen = true;
        search.value = '';
        renderMentionList();
        setTimeout(() => search.focus(), 0);
      };
      const closeMentionPop = () => {
        if (!pop) return;
        pop.style.display = 'none';
        mentionOpen = false;
      };
      window.__fundCollabCloseMention = closeMentionPop;
      window.__fundCollabInsertMention = insertMention;

      search.addEventListener('input', renderMentionList);
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeMentionPop();
        if (e.key === 'Enter') {
          e.preventDefault();
          const first = list.querySelector('[data-mid]');
          if (first) first.click();
        }
      });
      input.addEventListener('input', () => {
        if (!mentionOpen) {
          const text = input.innerText || '';
          if (text.endsWith('@')) openMentionPop();
        }
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); return; }
        if (e.key === 'Backspace') {
          const sel = window.getSelection();
          if (sel && sel.isCollapsed) {
            const node = sel.anchorNode;
            const offset = sel.anchorOffset;
            let chip = null;
            if (node && node.nodeType === Node.TEXT_NODE && offset === 0 && node.previousSibling && node.previousSibling.classList && node.previousSibling.classList.contains('collab-mention-chip')) chip = node.previousSibling;
            if (!chip && node && node.nodeType === Node.ELEMENT_NODE) {
              const prev = node.childNodes[offset - 1];
              if (prev && prev.classList && prev.classList.contains('collab-mention-chip')) chip = prev;
            }
            if (chip) { e.preventDefault(); chip.remove(); return; }
          }
        }
      });
      sendBtn.addEventListener('click', sendMessage);
      q('#collabUploadBtn')?.addEventListener('click', () => { if (P.perms.can_upload) fileInput.click(); });
      fileInput.addEventListener('change', async () => {
        const files = [...fileInput.files];
        fileInput.value = '';
        if (!files.length || !P.detail) return;
        let n = 0;
        try {
          for (const f of files) {
            const up = await uploadFile(f);
            await api('/fund-collab/funds/' + P.detail.id + '/resources', { method: 'POST', body: {
              file_name: up.file_name, file_url: up.file_url, file_size: f.size, title: f.name,
            } });
            n += 1;
          }
          kbTip(`${n} 份资料已上传，等待基金合伙人 / 投资经理核准`);
          await refreshResources();
          await refreshFunds();
        } catch (err) { kbTip(err.message, 'err'); }
      });
      document.addEventListener('click', function onDocClick(e) {
        if (!mentionOpen) return;
        if (!e.target.closest('#collabMentionPop') && !e.target.closest('#collabQuick')) closeMentionPop();
      });
    }

    function chipMentions() {
      const input = q('#collabInput');
      return [...input.querySelectorAll('.collab-mention-chip')].map((c) => ({ type: c.dataset.kind, id: c.dataset.mid, name: c.dataset.name }));
    }

    async function sendMessage() {
      if (P.busy || !P.detail) return;
      const input = q('#collabInput');
      const text = window.RefChip
        ? String(window.RefChip.text(input, { excludeChips: false }) || '').replace(/\u00A0/g, ' ').trim()
        : String(input.innerText || '').replace(/\u00A0/g, ' ').trim();
      const mentions = chipMentions();
      if (!text && !mentions.length) return;
      P.busy = true;
      const btn = q('#collabSendBtn');
      btn.disabled = true;
      const askAgent = mentions.some((m) => m.type === 'agent');
      btn.textContent = askAgent ? 'Agent 思考中…' : '发送中';
      /* Agent 要跑模型 + 查台账，可能要 30–70 秒：先本地回显，再挂思考中占位 */
      if (text) {
        P.messages.push({
          id: 'tmp-' + Date.now(),
          sender_type: 'user',
          sender_user_id: state.user.id,
          sender_name: state.user.full_name || '我',
          content: text,
          mentions,
          created_at: new Date().toISOString(),
        });
        P.waitingAgent = askAgent;
        renderMessages();
        if (window.RefChip) window.RefChip.clear(input); else input.innerHTML = '';
        closeMentionPopSafe();
      }
      try {
        const d = await api('/fund-collab/funds/' + P.detail.id + '/messages', { method: 'POST', body: { content: text, mentions } });
        const incoming = d.data.messages || [];
        P.messages = P.messages.filter((m) => !String(m.id).startsWith('tmp-'));
        const known = new Set(P.messages.map((m) => m.id));
        P.messages.push(...incoming.filter((m) => !known.has(m.id)));
        if (window.RefChip) window.RefChip.clear(input); else input.innerHTML = '';
        closeMentionPopSafe();
        renderMessages();
        if (d.data.artifact) await refreshResources();
        await refreshFunds();
      } catch (e) { kbTip(e.message, 'err'); }
      finally {
        P.busy = false;
        P.waitingAgent = false;
        btn.disabled = false;
        btn.textContent = '发送';
        input.focus();
      }
    }

    const closeMentionPopSafe = () => { if (window.__fundCollabCloseMention) window.__fundCollabCloseMention(); };

    /* 与项目协同同一处理：乐观回显的临时气泡一旦从服务端回来就撤掉，
       否则同一句话会同时显示「本地临时」和「服务端真身」两条 */
    function dropEchoedTemps(list) {
      const flat = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
      const persisted = list.filter((m) => !String(m.id).startsWith('tmp-'));
      const drop = new Set();
      for (const t of list) {
        if (!String(t.id).startsWith('tmp-')) continue;
        const hit = persisted.some((p) => p.sender_type === 'user'
          && flat(p.content) === flat(t.content)
          && Math.abs(new Date(p.created_at).getTime() - new Date(t.created_at).getTime()) < 180000);
        if (hit) drop.add(t.id);
      }
      return drop.size ? list.filter((m) => !drop.has(m.id)) : list;
    }

    function startPolling() {
      if (window.__fundCollabPoll) clearInterval(window.__fundCollabPoll);
      window.__fundCollabPoll = setInterval(async () => {
        if (!P.detail) return;
        const id = P.detail.id;
        P.pollTick += 1;
        try {
          const last = P.messages[P.messages.length - 1];
          const qs = last ? '?after=' + encodeURIComponent(last.created_at) : '';
          const d = await api('/fund-collab/funds/' + id + '/messages' + qs);
          if (!P.detail || P.detail.id !== id) return;
          const known = new Set(P.messages.map((m) => m.id));
          const incoming = (d.data || []).filter((m) => !known.has(m.id));
          if (incoming.length) {
            P.messages.push(...incoming);
            P.messages = dropEchoedTemps(P.messages);
            renderMessages();
          }
          if (P.pollTick % 3 === 0) await refreshResources(true);
          if (P.pollTick % 5 === 0) await refreshFunds(true);
        } catch (e) { /* 轮询失败时静默，下一轮重试 */ }
      }, 6000);
    }

    async function refreshFunds(silent) {
      try {
        const d = await api('/fund-collab/funds');
        P.funds = d.data || [];
        renderList();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    async function refreshResources(silent) {
      if (!P.detail) return;
      try {
        const d = await api('/fund-collab/funds/' + P.detail.id + '/resources');
        P.resources = d.data || [];
        P.perms = d.permissions || P.perms;
        renderResources();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    function renderResources() {
      const right = q('#collabRight');
      if (!right || !P.detail) return;
      const canManageKb = Boolean(P.detail.viewer && (P.detail.viewer.is_admin || P.detail.viewer.can_upload));
      const plusIcon = globalIconSvg('attach');
      const matchIcon = globalIconSvg('search');
      const groups = [
        { key: 'kb', title: '知识库文档', desc: '知识库管理 Agent 自动推荐', color: '#2f7cf6', icon: '◈', items: P.resources.filter((r) => r.layer === 'kb') },
        { key: 'fund', title: '基金文档', desc: '已核准归档的资料', color: '#16a085', icon: '▤', items: P.resources.filter((r) => r.layer === 'fund' && r.status === 'approved') },
        { key: 'upload', title: '上传文档', desc: '待核准 / 未归档', color: '#e08c2b', icon: '⇧', items: P.resources.filter((r) => r.layer === 'upload') },
        { key: 'artifact', title: '产物文件', desc: '本基金 Agent 生产', color: '#7c5cff', icon: '✦', items: P.resources.filter((r) => r.layer === 'artifact') },
      ];
      const memories = P.detail.related_memories || [];
      const memoryViewer = P.detail.memory_viewer || {};
      const memoryHtml = (pool) => window.RelatedMemories.html({
        items: memories.filter((m) => m.pool === pool),
        viewer: memoryViewer,
        pool,
      });
      right.innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>基金资料与 Agent 产物</p></div><span>${P.resources.length}</span></div>
        <div class="collab-res-scroll">
          ${groups.map((g) => `<section class="collab-res-group">
            <div class="collab-res-group-head"><span style="background:${g.color}"></span><b>${g.title}</b><em>${g.items.length}</em>
              ${g.key === 'kb' && canManageKb ? `<button class="collab-res-group-btn match" data-gact="search" type="button" id="collabKbMatch" title="手动匹配知识库文档">${matchIcon}手动匹配</button>` : ''}
              ${g.key === 'upload' && P.perms.can_upload ? `<button class="collab-res-group-btn" data-gact="attach" type="button" data-batch-upload title="选择一个或多个文件上传">${plusIcon}批量上传</button>` : ''}
            </div>
            <div class="collab-res-group-desc">${g.desc}</div>
            ${g.items.length ? g.items.map((r) => resourceRow(r, g)).join('') : '<div class="collab-res-empty">暂无文件</div>'}
            ${memoryHtml(g.key)}
          </section>`).join('')}
        </div>`;
      right.querySelectorAll('[data-rel-mem]').forEach((el) => window.RelatedMemories.mount(el, {
        apiPath: '/fund-collab/funds/' + P.detail.id + '/memories',
        pool: el.dataset.pool,
        items: memories,
        viewer: memoryViewer,
      }));
      right.querySelectorAll('[data-res-approve]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api('/fund-collab/resources/' + b.dataset.resApprove + '/approve', { method: 'POST' });
          kbTip('已核准，资料进入「基金文档」');
          await refreshResources();
          await refreshFunds();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      right.querySelectorAll('[data-res-reject]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api('/fund-collab/resources/' + b.dataset.resReject + '/reject', { method: 'POST' });
          kbTip('已驳回，保留在「上传文档」');
          await refreshResources();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      right.querySelectorAll('[data-res-more]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = P.resources.find((x) => x.id === b.dataset.resMore);
        const g = groups.find((x) => x.items.some((y) => y.id === b.dataset.resMore));
        if (r) openResourceMenu(b, r, g || {});
      }));
      right.querySelectorAll('.collab-res-row').forEach((row) => row.addEventListener('dblclick', (e) => {
        if (e.target.closest('button, a')) return;
        const r = P.resources.find((x) => x.id === row.dataset.resId);
        if (r) openResourceViewer(r, groups.find((g) => g.items.some((x) => x.id === r.id)) || {});
      }));
      right.querySelectorAll('[data-batch-upload]').forEach((b) => b.addEventListener('click', () => q('#collabFileInput')?.click()));
      right.querySelector('#collabKbMatch')?.addEventListener('click', () => {
        CollabDocTools.openKbMatch({
          listUrl: '/fund-collab/funds/' + P.detail.id + '/kb-docs',
          saveUrl: '/fund-collab/funds/' + P.detail.id + '/kb-docs',
          onSaved: async () => { await refreshResources(); await refreshFunds(); },
        });
      });
    }

    function openResourceViewer(r, group, extra) {
      const host = q('#collabMsgs');
      if (!host) return;
      const isKb = Boolean(r.kb_path);
      const canDownload = Boolean(((P.detail?.viewer?.resource_perms || {})[group.key] || {}).download);
      const canPrint = Boolean(((P.detail?.viewer?.resource_perms || {})[group.key] || {}).print);
      CollabDocTools.openViewer({
        host,
        title: r.title || r.file_name || '文档',
        subtitle: (group.title || '资源池') + (r.kb_path ? ' · 公共知识库' : ' · 可选中文本、表格或图片后引用'),
        resource: r,
        fileUrl: r.file_url || (r.kb_path ? '/api/kb/file?path=' + encodeURIComponent(r.kb_path) : ''),
        sourceRef: r.kb_path ? '知识库：' + r.kb_path : (r.file_url || ''),
        agents: (P.detail.agents || []),
        insertMention: window.__fundCollabInsertMention,
        inputSelector: '#collabInput',
        showDownload: canDownload,
        showPrint: canPrint,
        autoPrint: Boolean(extra && extra.autoPrint),
        onDownload: () => downloadResource(r),
        onClose: renderMessages,
        load: async () => {
          const d = isKb
            ? await api('/kb/preview?path=' + encodeURIComponent(r.kb_path))
            : await api('/fund-collab/resources/' + r.id + '/preview');
          return d.data;
        },
      });
    }

    async function downloadResource(r) {
      try {
        const res = await fetch('/api/fund-collab/resources/' + encodeURIComponent(r.id) + '/download', {
          headers: state.token ? { authorization: 'Bearer ' + state.token } : {},
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || '下载失败');
        const blob = await res.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = r.file_name || r.title || 'download';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      } catch (err) { kbTip(err.message, 'err'); }
    }

    async function deleteResource(r, group) {
      const isKb = group.key === 'kb';
      const ok = await confirmDialog({
        title: isKb ? '解除匹配' : '删除文档',
        message: isKb
          ? `确定从资源池移除「${esc2(r.title || r.file_name || '该文档')}」？知识库中的源文档不会被删除。`
          : `确定删除「${esc2(r.title || r.file_name || '该文档')}」？`,
        okText: isKb ? '解除匹配' : '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await api('/fund-collab/resources/' + encodeURIComponent(r.id), { method: 'DELETE' });
        kbTip(isKb ? '已从资源池移除，知识库源文档未改动' : '文档已删除');
        await refreshResources();
        await refreshFunds();
      } catch (err) { kbTip(err.message, 'err'); }
    }

    async function archiveResource(r, target) {
      try {
        await api('/fund-collab/resources/' + encodeURIComponent(r.id) + (target === 'kb' ? '/archive-kb' : '/archive-project'), { method: 'POST' });
        kbTip(target === 'kb' ? '已归档到知识库' : '已归档到基金文档');
        await refreshResources();
        await refreshFunds();
      } catch (err) { kbTip(err.message, 'err'); }
    }

    function openResourceMenu(anchor, r, group) {
      const perms = (P.detail?.viewer?.resource_perms || {})[group.key] || {};
      const items = [];
      if (group.key === 'kb') {
        if (perms.view_in_kb) items.push({ icon: '◈', label: '在知识库查看', action: () => openKnowledge(r.kb_path) });
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.unmatch) items.push({ icon: '⊖', label: '解除匹配', danger: true, hint: '从资源池移除，知识库源文档保留', action: () => deleteResource(r, group) });
      } else if (group.key === 'fund') {
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.delete) items.push({ icon: '×', label: '删除', danger: true, action: () => deleteResource(r, group) });
      } else {
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.archive_project) items.push({ icon: '⇥', label: '归档到基金文档', action: () => archiveResource(r, 'project') });
        if (perms.archive_kb) items.push({ icon: '◈', label: '归档到知识库', action: () => archiveResource(r, 'kb') });
        if (perms.delete) items.push({ icon: '×', label: '删除', danger: true, action: () => deleteResource(r, group) });
      }
      CollabDocTools.openActionMenu(anchor, items);
    }

    function resourceRow(r, group) {
      const name = CollabDocTools.resourceDisplayName(r);
      const moreIcon = typeof window.uiDocActionSvgForKey === 'function' ? window.uiDocActionSvgForKey('more') : '•••';
      return `<div class="collab-res-row" data-res-id="${esc2(r.id)}" title="双击查看文档">
        ${CollabDocTools.resourceIcon(r)}
        <div class="collab-res-main"><b title="${esc2(r.title || r.file_name || name)}">${esc2(name)}</b></div>
        <div class="collab-res-row-actions">
          <button class="more" type="button" data-doc-act="more" data-res-more="${r.id}" title="文档操作" aria-label="文档操作" aria-haspopup="menu">${moreIcon}</button>
        </div>
      </div>`;
    }

    function openKnowledge(pathStr) {
      if (!pathStr) return;
      state.kb = state.kb || {};
      state.kb.deepPath = pathStr;
      state.page = 'knowledge';
      history.replaceState(null, '', '#knowledge');
      renderApp();
    }

    function openNewFundModal() {
      if (!canStartFundCollab()) { kbTip('当前账号无权发起基金协同', 'err'); return; }
      if (!P.funds.length) { kbTip('暂无可发起协同的基金，请先在基金管理中创建基金', 'err'); return; }
      document.querySelectorAll('.fund-new-mask').forEach((m) => m.remove());
      const current = P.funds.find((f) => f.id === P.activeId) || P.funds[0];
      const options = [...P.funds].sort((a, b) => String(a.short_name || a.name).localeCompare(String(b.short_name || b.name), 'zh-CN'));
      const mask = document.createElement('div');
      mask.className = 'modal-mask fund-new-mask';
      mask.innerHTML = `<div class="modal" style="max-width:560px">
        <h3>发起基金协同</h3>
        <div class="hint" style="margin-bottom:12px">基金协同空间与基金一一对应。选择一只基金进入协同，系统会自动初始化 Agent 与知识库资料。</div>
        <div class="form-grid">
          <div class="full"><label class="hint">选择基金</label><select id="fundNewPick">${options.map((f) => `<option value="${esc2(f.id)}" ${f.id === current.id ? 'selected' : ''}>${esc2(f.short_name || f.name)} · ${esc2(f.lifecycle_stage || '未设置阶段')}</option>`).join('')}</select></div>
        </div>
        <div class="err" id="fundNewErr" style="margin-top:10px"></div>
        <div class="form-actions" style="margin-top:14px"><button class="btn subtle" id="fundNewCancel">取消</button><button class="btn" id="fundNewSave">发起协同</button></div>
      </div>`;
      document.body.appendChild(mask);
      mask.querySelector('#fundNewCancel').addEventListener('click', () => mask.remove());
      mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
      mask.querySelector('#fundNewSave').addEventListener('click', async () => {
        const id = mask.querySelector('#fundNewPick').value;
        const fund = P.funds.find((f) => f.id === id);
        if (!fund) { mask.querySelector('#fundNewErr').textContent = '请选择基金'; return; }
        try {
          P.tab = fund.tab;
          state.fundCollabTab = P.tab;
          mask.remove();
          await loadFunds(id);
          kbTip('已进入基金协同');
        } catch (e) { kbTip(e.message, 'err'); }
      });
    }

    q('#fundNew')?.addEventListener('click', openNewFundModal);
    q('#collabSearch')?.addEventListener('input', renderList);
    q('#collabTabSelect')?.addEventListener('change', (e) => setTab(e.target.value));

    loadFunds(P.activeId, Boolean(jumpId));
  }

  window.renderFundCollab = pageFundCollab;
})();
