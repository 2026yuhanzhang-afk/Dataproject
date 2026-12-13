/* 运营协同 —— 不挂接项目/基金的多人 + Agent 对话空间 */
(function () {
  const OPS_AGENTS = [
    { key: 'kb', name: '知识库管理 Agent', role: '制度检索与归档', color: '#2f7cf6', icon: '◈', avatar: '/uploads/avatars/agent-kb.jpg', desc: '查找制度、模板、历史材料，整理引用与归档建议' },
    { key: 'ops', name: '运营协同 Agent', role: '流程与事项推进', color: '#7c5cff', icon: '◇', avatar: '/uploads/avatars/agent-ops.jpg', desc: '把运营事项拆成责任人、截止时间与验收标准' },
    { key: 'finance', name: '财务核对 Agent', role: '费用与单据核对', color: '#16a085', icon: '▤', avatar: '/uploads/avatars/agent-finance.jpg', desc: '核对报销、采购、付款单据与预算口径' },
    { key: 'legal', name: '法务合规 Agent', role: '合同与合规', color: '#e08c2b', icon: '§', avatar: '/uploads/avatars/agent-legal.jpg', desc: '提示合同、用印、资质与合规风险' },
  ];
  window.OPS_COLLAB_AGENTS = OPS_AGENTS;
  const ROLE_LABELS = {
    super_admin: '系统管理员', management: '管理层', pm: '项目经理', consultant: '实施顾问', admin_staff: '行政', sales: '销售', expert: '专家', hr_admin: '人力资源', finance_cashier: '财务出纳', partner: '合伙人',
    investment_manager: '投资经理', operation_manager: '运营经理', risk_manager: '风控经理',
    analyst: '分析师', intern: '实习生',
  };
  const HUMAN_COLORS = ['#2f80ed', '#8a5cf6', '#0f9f8f', '#d97706', '#c2418f', '#456b8a', '#9a6b3f', '#4b7bec'];
  const TABS = [['active', '当前协同', '正在协作的群'], ['archived', '已归档', '已结束 / 留档']];
  const esc2 = (v) => esc(v == null ? '' : String(v));
  const initial = (name) => String(name || '·').slice(0, 1);
  const colorOf = (name) => {
    let h = 0;
    for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    return HUMAN_COLORS[h % HUMAN_COLORS.length];
  };
  const agentOf = (key) => OPS_AGENTS.find((a) => a.key === key) || null;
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
  function pageOps(root) {
    if (window.__opsCollabPoll) { clearInterval(window.__opsCollabPoll); window.__opsCollabPoll = null; }
    const P = {
      projects: [],
      tab: ['active', 'archived'].includes(state.opsTab) ? state.opsTab : 'active',
      activeId: state.opsProjectId || '',
      detail: null, messages: [], resources: [], perms: { can_upload: false },
      pollTick: 0, busy: false, waitingAgent: false,
    };
    const q = (s) => root.querySelector(s);
    let mentionOpen = false;

    root.innerHTML = `
      <div class="collab-page ops-collab-page">
        <div class="collab-shell">
          <aside class="collab-left">
            <div class="collab-left-head">
              <div class="collab-logo">◇</div>
              <div class="ops-left-head-main">
                <div class="ops-head-title-row">
                  <b>运营协同</b>
                  <button class="collab-new-icon" id="opsNew" type="button" title="发起协同" aria-label="发起协同">${CollabDocTools.newCollabIcon()}</button>
                </div>
              </div>
            </div>
            <div class="collab-tabs collab-select-wrap">
              <label class="collab-select-label" for="collabTabSelect">协同状态</label>
              <select id="collabTabSelect" class="collab-tab-select">
                ${TABS.map(([key, label, desc]) => `<option value="${key}" ${P.tab === key ? 'selected' : ''}>${label} · ${desc}</option>`).join('')}
              </select>
            </div>
            <div class="collab-search"><input id="opsSearch" placeholder="搜索协同主题" autocomplete="off" /></div>
            <div class="collab-projects" id="opsProjects"><div class="collab-empty-mini">正在载入协同项目…</div></div>
            <div class="collab-left-foot"><span>我的协同</span><b id="opsMineCount">—</b></div>
          </aside>

          <section class="collab-center" id="opsCenter">
            <div class="collab-empty"><span>◇</span><b>发起或选择一个协同项目</b><p>每个协同项目就是一个多人对话，拉上相关同事和 Agent 就能开始。</p></div>
          </section>

          <aside class="collab-right" id="opsRight">
            <div class="collab-res-head"><div><h3>资源池</h3><p>知识库、归档、上传与 Agent 产物</p></div><span>0</span></div>
            <div class="collab-empty-mini">选择协同项目后展示资源</div>
          </aside>
        </div>
      </div>`;

    const filteredProjects = () => {
      const kw = String((q('#opsSearch') || {}).value || '').trim().toLowerCase();
      return P.projects.filter((p) => p.status === P.tab).filter((p) => !kw
        || String(p.name || '').toLowerCase().includes(kw));
    };

    function renderList() {
      if (!q('#opsProjects')) return;
      const counts = {};
      TABS.forEach(([key]) => { counts[key] = P.projects.filter((p) => p.status === key).length; });
      const tabSel = q('#collabTabSelect');
      if (tabSel) {
        TABS.forEach(([key, label]) => {
          const opt = tabSel.querySelector(`option[value="${key}"]`);
          if (opt) opt.textContent = `${label}（${counts[key]}）`;
        });
        tabSel.value = P.tab;
      }
      q('#opsMineCount').textContent = P.projects.length;
      const list = filteredProjects();
      if (!list.length) {
        q('#opsProjects').innerHTML = `<div class="collab-empty-mini">${P.projects.length ? '该标签下暂无协同项目' : '还没有协同项目'}<br />点击上方协同图标拉人建群</div>`;
        return;
      }
      q('#opsProjects').innerHTML = list.map((p) => {
        const ms = (p.members || []).slice(0, 4);
        const last = String(p.last_message || '').replace(/\s+/g, ' ').trim();
        return `<div class="collab-proj ops-proj ${p.id === P.activeId ? 'active' : ''}" data-proj="${esc2(p.id)}">
          <div class="collab-proj-top"><b title="${esc2(p.name)}">${esc2(p.name)}</b></div>
          <div class="collab-proj-bottom">
            <div class="collab-mini-avatars">${ms.map((m) => `<i style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</i>`).join('')}${ms.length ? '' : '<i class="ghost">·</i>'}</div>
            <small>${relTime(p.last_active_at)}</small>
          </div>
          <div class="collab-proj-last">${last ? `${esc2(p.last_sender || '')}${p.last_sender ? '：' : ''}${esc2(last.slice(0, 40))}` : '暂无发言'}</div>
        </div>`;
      }).join('');
      q('#opsProjects').querySelectorAll('[data-proj]').forEach((el) => el.addEventListener('click', () => {
        openProject(el.dataset.proj);
      }));
    }

    async function loadProjects(preferredId) {
      try {
        const d = await api('/ops-collab/projects');
        P.projects = d.data || [];
        const list = P.projects.filter((p) => p.status === P.tab);
        let id = preferredId || P.activeId;
        if (!list.some((p) => p.id === id)) id = (list[0] || {}).id;
        renderList();
        if (id) await openProject(id);
        else renderCenterEmpty();
      } catch (e) {
        q('#opsProjects').innerHTML = `<div class="collab-empty-mini">${esc2(e.message)}</div>`;
      }
    }

    function renderCenterEmpty() {
      P.activeId = '';
      P.detail = null;
      P.messages = [];
      P.resources = [];
      state.opsProjectId = '';
      renderList();
      q('#opsCenter').innerHTML = `<div class="collab-empty"><span>◇</span><b>发起或选择一个协同项目</b><p>每个协同项目就是一个多人对话，拉上相关同事和 Agent 就能开始。</p></div>`;
      q('#opsRight').innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>知识库、归档、上传与 Agent 产物</p></div><span>0</span></div><div class="collab-empty-mini">选择协同项目后展示资源</div>`;
    }

    async function openProject(id) {
      if (!id) return;
      P.activeId = id;
      state.opsProjectId = id;
      renderList();
      q('#opsCenter').innerHTML = '<div class="collab-loading"><i></i>正在载入群聊…</div>';
      q('#opsRight').innerHTML = '<div class="collab-res-head"><div><h3>资源池</h3><p>知识库、归档、上传与 Agent 产物</p></div></div><div class="collab-empty-mini">加载中…</div>';
      try {
        const d = await api('/ops-collab/projects/' + id);
        if (P.activeId !== id) return;
        P.detail = d.data;
        P.messages = d.data.messages || [];
        P.resources = d.data.resources || [];
        P.perms = { can_upload: Boolean(d.data.viewer && d.data.viewer.can_upload) };
        if (['active', 'archived'].includes(d.data.status)) {
          P.tab = d.data.status;
          state.opsTab = P.tab;
        }
        renderList();
        renderCenter();
        renderResources();
        startPolling();
      } catch (e) {
        q('#opsCenter').innerHTML = `<div class="collab-empty"><span>!</span><b>无法打开协同项目</b><p>${esc2(e.message)}</p></div>`;
      }
    }

    function renderCenter() {
      const d = P.detail;
      const members = d.members || [];
      const agents = d.agents || [];
      const sub = d.created_by_name ? `发起人 ${d.created_by_name}` : '';
      const archived = d.status === 'archived';
      const archiveBtn = window.iconAction(
        archived ? 'unarchive' : 'archive',
        'id="opsArchiveBtn"',
        archived ? '恢复到当前协同' : '归档',
        false,
        'ops-head-archive'
      );
      q('#opsCenter').innerHTML = `
        <header class="collab-chat-head collab-chat-head-v2">
          <div class="collab-chat-title">
            <div class="ops-chat-title-main">
              <div class="ops-chat-title-row"><h2>${esc2(d.name)}</h2>${archiveBtn}</div>
              ${sub ? `<div class="collab-muted">${esc2(sub)}</div>` : ''}
            </div>
          </div>
          <div class="collab-head-stats">
            <button class="collab-stat-pill" id="opsMembersBtn" type="button" title="查看成员列表">
              <span class="collab-stat-ico people">${window.uiNavIcon ? window.uiNavIcon('◉', 'secondary', { size: 12 }) : '◉'}</span>
              <span>成员</span><b>${members.length}</b>
            </button>
            <button class="collab-stat-pill agent" id="opsAgentsBtn" type="button" title="查看 Agent 列表">
              <span class="collab-stat-ico">${window.uiNavIcon ? window.uiNavIcon('☺', 'secondary', { size: 12 }) : '✦'}</span>
              <span>Agent</span><b>${agents.length}</b>
            </button>
          </div>
        </header>
        <div class="collab-msgs" id="opsMsgs"></div>
        ${archived ? `<div class="ops-archived-bar"><span>该协同项目已归档，聊天记录仅供查阅。</span><button id="opsRestoreBtn">恢复到当前协同</button></div>` : `
        <div class="collab-composer">
          <div class="collab-quick" id="opsQuick"></div>
          <div class="collab-compose-box">
            <div class="collab-input" id="opsInput" contenteditable="true" role="textbox" aria-label="群消息"
              data-placeholder="发消息给协同群，输入 @ 提及成员或 Agent"></div>
            <div class="collab-compose-bar">
              <button class="collab-tool" id="opsUploadBtn" title="上传文件到资源池" ${P.perms.can_upload ? '' : 'disabled'}>＋</button>
              <span class="collab-compose-hint">Enter 发送 · Shift + Enter 换行</span>
              <button class="collab-send" id="opsSendBtn" title="发送">发送</button>
            </div>
            <div class="collab-mention-pop" id="opsMentionPop" style="display:none">
              <input id="opsMentionSearch" placeholder="搜索成员或 Agent" autocomplete="off" />
              <div class="collab-mention-list" id="opsMentionList"></div>
            </div>
          </div>
          <input type="file" id="opsFileInput" multiple style="display:none" />
        </div>`}`;
      renderMessages();
      if (!archived) {
        renderQuick();
        bindComposer();
        bindHeader();
      } else {
        bindHeader();
        q('#opsRestoreBtn')?.addEventListener('click', () => archiveProject(d.id, 'unarchive'));
      }
    }

    function bindHeader() {
      q('#opsMembersBtn')?.addEventListener('click', () => showMembers('member'));
      q('#opsAgentsBtn')?.addEventListener('click', () => showMembers('agent'));
      q('#opsArchiveBtn')?.addEventListener('click', () => {
        if (!P.detail) return;
        archiveProject(P.detail.id, P.detail.status === 'archived' ? 'unarchive' : 'archive');
      });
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
      const box = q('#opsMsgs');
      if (!box) return;
      if (box.classList.contains('doc-viewing')) return;
      if (!P.messages.length) {
        box.innerHTML = '<div class="collab-chat-empty"><span>◇</span><b>群聊还没开始</b><p>发一条消息，或点击下方头像 @ 同事 / Agent。</p></div>';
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
            <div class="collab-bubble" style="--sender:#2f7cf6">正在核对运营台账并思考，通常 30–70 秒，请稍候…</div>
          </div>
        </div>`;
      }
      box.scrollTop = box.scrollHeight;
    }

    function renderQuick() {
      const strip = q('#opsQuick');
      if (!strip || !P.detail) return;
      const people = (P.detail.members || []).map((m) => ({
        kind: 'user', id: m.user_id, name: m.full_name, role: m.role, avatar: m.avatar,
        color: colorOf(m.full_name), self: m.user_id === state.user.id,
      }));
      const agents = (P.detail.agents || []).map((a) => ({
        kind: 'agent', id: a.agent_key, name: a.name, role: a.role, color: a.color, icon: a.icon, avatar: a.avatar,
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
      const input = q('#opsInput');
      const sel = window.getSelection();
      return Boolean(input && sel && sel.rangeCount && input.contains(sel.anchorNode));
    }

    function insertMention(item) {
      const input = q('#opsInput');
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
      const input = q('#opsInput');
      const sendBtn = q('#opsSendBtn');
      const pop = q('#opsMentionPop');
      const search = q('#opsMentionSearch');
      const list = q('#opsMentionList');
      const fileInput = q('#opsFileInput');
      if (!input || !sendBtn) return;

      const renderMentionList = () => {
        const kw = String(search.value || '').trim().toLowerCase();
        const people = ((P.detail && P.detail.members) || []).map((m) => ({
          type: 'user', id: m.user_id, name: m.full_name, role: m.role, avatar: m.avatar, color: colorOf(m.full_name), self: m.user_id === state.user.id,
        }));
        const agents = ((P.detail && P.detail.agents) || []).map((a) => ({
          type: 'agent', id: a.agent_key, name: a.name, role: a.role, color: a.color, icon: a.icon, avatar: a.avatar, self: false,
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
      window.__opsCloseMention = closeMentionPop;
      window.__opsInsertMention = insertMention;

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
      q('#opsUploadBtn')?.addEventListener('click', () => { if (P.perms.can_upload) fileInput.click(); });
      fileInput.addEventListener('change', async () => {
        const files = [...fileInput.files];
        fileInput.value = '';
        if (!files.length || !P.detail) return;
        let n = 0;
        try {
          for (const f of files) {
            const up = await uploadFile(f);
            await api('/ops-collab/projects/' + P.detail.id + '/resources', { method: 'POST', body: {
              file_name: up.file_name, file_url: up.file_url, file_size: f.size, title: f.name,
            } });
            n += 1;
          }
          kbTip(`${n} 个文件已上传到资源池`);
          await refreshResources();
          await refreshProjects(true);
        } catch (err) { kbTip(err.message, 'err'); }
      });
      document.addEventListener('click', function onDocClick(e) {
        if (!mentionOpen) return;
        if (!e.target.closest('#opsMentionPop') && !e.target.closest('#opsQuick')) closeMentionPop();
      });
    }

    function chipMentions() {
      const input = q('#opsInput');
      if (!input) return [];
      return [...input.querySelectorAll('.collab-mention-chip')].map((c) => ({ type: c.dataset.kind, id: c.dataset.mid, name: c.dataset.name }));
    }

    async function sendMessage() {
      if (P.busy || !P.detail) return;
      const input = q('#opsInput');
      const text = window.RefChip
        ? String(window.RefChip.text(input, { excludeChips: false }) || '').replace(/\u00A0/g, ' ').trim()
        : String(input.innerText || '').replace(/\u00A0/g, ' ').trim();
      const mentions = chipMentions();
      if (!text && !mentions.length) return;
      P.busy = true;
      const btn = q('#opsSendBtn');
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
        if (window.__opsCloseMention) window.__opsCloseMention();
      }
      try {
        const d = await api('/ops-collab/projects/' + P.detail.id + '/messages', { method: 'POST', body: { content: text, mentions } });
        const incoming = d.data.messages || [];
        P.messages = P.messages.filter((m) => !String(m.id).startsWith('tmp-'));
        const known = new Set(P.messages.map((m) => m.id));
        P.messages.push(...incoming.filter((m) => !known.has(m.id)));
        if (window.RefChip) window.RefChip.clear(input); else input.innerHTML = '';
        if (window.__opsCloseMention) window.__opsCloseMention();
        renderMessages();
        if (d.data.artifact) await refreshResources();
        await refreshProjects(true);
      } catch (e) { kbTip(e.message, 'err'); }
      finally {
        P.busy = false;
        P.waitingAgent = false;
        btn.disabled = false;
        btn.textContent = '发送';
        input.focus();
      }
    }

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
      if (window.__opsCollabPoll) clearInterval(window.__opsCollabPoll);
      window.__opsCollabPoll = null;
      if (!P.detail || P.detail.status === 'archived') return;
      window.__opsCollabPoll = setInterval(async () => {
        if (!P.detail || P.detail.status === 'archived') return;
        const id = P.detail.id;
        P.pollTick += 1;
        try {
          const last = P.messages[P.messages.length - 1];
          const qs = last ? '?after=' + encodeURIComponent(last.created_at) : '';
          const d = await api('/ops-collab/projects/' + id + '/messages' + qs);
          if (!P.detail || P.detail.id !== id) return;
          const known = new Set(P.messages.map((m) => m.id));
          const incoming = (d.data || []).filter((m) => !known.has(m.id));
          if (incoming.length) {
            P.messages.push(...incoming);
            P.messages = dropEchoedTemps(P.messages);
            renderMessages();
          }
          if (P.pollTick % 5 === 0) await refreshProjects(true);
        } catch (e) { /* 静默，下一轮重试 */ }
      }, 6000);
    }

    async function refreshProjects(silent) {
      try {
        const d = await api('/ops-collab/projects');
        P.projects = d.data || [];
        renderList();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    async function refreshResources(silent) {
      if (!P.detail) return;
      try {
        const d = await api('/ops-collab/projects/' + P.detail.id + '/resources');
        P.resources = d.data || [];
        P.perms = d.permissions || P.perms;
        renderResources();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    function renderResources() {
      const right = q('#opsRight');
      if (!right || !P.detail) return;
      const plusIcon = globalIconSvg('attach');
      const eye = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 8s2.5-4.2 6.2-4.2S14.2 8 14.2 8s-2.5 4.2-6.2 4.2S1.8 8 1.8 8Z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';
      const layerOf = (r) => {
        const l = String(r.layer || '');
        if (l === 'kb') return 'kb';
        if (l === 'project' || l === 'archive') return 'archive';
        if (l === 'artifact') return 'artifact';
        return 'upload';
      };
      const groups = [
        { key: 'kb', title: '知识库文档', desc: '知识库引用与归档资料', color: '#2f7cf6', icon: '◈', items: P.resources.filter((r) => layerOf(r) === 'kb') },
        { key: 'archive', title: '归档文档', desc: '已归档留存的资料', color: '#6b7788', icon: '▥', items: P.resources.filter((r) => layerOf(r) === 'archive') },
        { key: 'upload', title: '上传文档', desc: '成员上传', color: '#16a085', icon: '▤', items: P.resources.filter((r) => layerOf(r) === 'upload') },
        { key: 'artifact', title: '产物文件', desc: 'Agent 生成', color: '#7c5cff', icon: '✦', items: P.resources.filter((r) => layerOf(r) === 'artifact') },
      ];
      const resHeadBtn = q('#opsResBtn');
      if (resHeadBtn) resHeadBtn.textContent = `资源 ${P.resources.length}`;
      const memories = P.detail.related_memories || [];
      const memoryViewer = P.detail.memory_viewer || {};
      const memoryHtml = (pool) => window.RelatedMemories.html({
        items: memories.filter((m) => m.pool === pool),
        viewer: memoryViewer,
        pool,
      });
      right.innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>知识库、归档、上传与 Agent 产物</p></div><span>${P.resources.length}</span></div>
        <div class="collab-res-scroll">
          ${groups.map((g) => `<section class="collab-res-group">
            <div class="collab-res-group-head"><span style="background:${g.color}"></span><b>${g.title}</b><em>${g.items.length}</em>
              ${g.key === 'upload' && P.perms.can_upload ? `<button class="collab-res-group-btn" data-gact="attach" type="button" data-batch-upload title="选择一个或多个文件上传">${plusIcon}批量上传</button>` : ''}
            </div>
            <div class="collab-res-group-desc">${g.desc}</div>
            ${g.items.length ? g.items.map((r) => `<div class="collab-res-row">
              ${CollabDocTools.resourceIcon(r)}
              <div class="collab-res-main"><b title="${esc2(r.title || r.file_name || '')}">${esc2(CollabDocTools.resourceDisplayName(r))}</b></div>
              <div class="collab-res-row-actions">
                <button class="view" type="button" data-doc-act="view" data-ops-view="${r.id}" title="查看文档" aria-label="查看文档">${typeof window.uiDocActionSvgForKey === 'function' ? window.uiDocActionSvgForKey('view') : eye}</button>
                <button class="more" type="button" data-doc-act="more" data-ops-more="${r.id}" title="文档操作" aria-label="文档操作" aria-haspopup="menu">${typeof window.uiDocActionSvgForKey === 'function' ? window.uiDocActionSvgForKey('more') : '•••'}</button>
              </div>
            </div>`).join('') : '<div class="collab-res-empty">暂无文件</div>'}
            ${memoryHtml(g.key)}
          </section>`).join('')}
        </div>`;
      right.querySelectorAll('[data-rel-mem]').forEach((el) => window.RelatedMemories.mount(el, {
        apiPath: '/ops-collab/projects/' + P.detail.id + '/memories',
        pool: el.dataset.pool,
        items: memories,
        viewer: memoryViewer,
      }));
      right.querySelectorAll('[data-batch-upload]').forEach((b) => b.addEventListener('click', () => q('#opsFileInput')?.click()));
      right.querySelectorAll('[data-ops-view]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = P.resources.find((x) => x.id === b.dataset.opsView);
        if (r) openResourceViewer(r, groups.find((g) => g.items.some((x) => x.id === r.id)) || {});
      }));
      right.querySelectorAll('[data-ops-more]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = P.resources.find((x) => x.id === b.dataset.opsMore);
        if (r) openResourceMenu(b, r);
      }));
    }

    function openResourceViewer(r, group, extra) {
      const host = q('#opsMsgs');
      if (!host) return;
      const rawLayer = String(r.layer || '');
      const permKey = rawLayer === 'project' || rawLayer === 'archive' ? 'project' : (rawLayer || group.key);
      const perms = (P.detail?.viewer?.resource_perms || {})[permKey] || {};
      CollabDocTools.openViewer({
        host,
        title: r.title || r.file_name || '文档',
        subtitle: (group.title || '资源池') + ' · 可选中文本、表格或图片后引用',
        resource: r,
        fileUrl: r.file_url || '',
        sourceRef: r.file_url || '',
        agents: (P.detail.agents || []),
        insertMention: window.__opsInsertMention,
        inputSelector: '#opsInput',
        showDownload: Boolean(r.file_url) && Boolean(perms.download),
        showPrint: Boolean(r.file_url) && Boolean(perms.print),
        autoPrint: Boolean(extra && extra.autoPrint),
        onDownload: () => downloadResource(r),
        onClose: renderMessages,
        load: async () => {
          const d = await api('/ops-collab/resources/' + r.id + '/preview');
          return d.data;
        },
      });
    }

    function downloadResource(r) {
      const url = String(r.file_url || '');
      if (!url) { kbTip('暂无可下载的原件', 'err'); return; }
      const a = document.createElement('a');
      a.href = url;
      a.download = r.file_name || r.title || 'download';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    function openResourceMenu(anchor, r) {
      const layerKey = String(r.layer || '') === 'artifact' ? 'artifact' : String(r.layer || '') === 'upload' ? 'upload' : String(r.layer || '') === 'kb' ? 'kb' : 'project';
      const perms = (P.detail?.viewer?.resource_perms || {})[layerKey] || {};
      const items = [{ icon: '◫', label: '查看文档', action: () => openResourceViewer(r, { title: '资源池' }) }];
      if (r.file_url) items.push({ icon: '↗', label: '打开原件', action: () => window.open(r.file_url, '_blank', 'noopener') });
      if (r.file_url && perms.download) items.push({ label: '下载', action: () => downloadResource(r) });
      if (r.file_url && perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, { title: '资源池' }, { autoPrint: true }) });
      CollabDocTools.openActionMenu(anchor, items);
    }

    async function archiveProject(id, action) {
      try {
        await api('/ops-collab/projects/' + id + '/' + action, { method: 'POST' });
        kbTip(action === 'archive' ? '已归档，可在「已归档」中查看' : '已恢复协同');
        if (action === 'unarchive') {
          P.tab = 'active';
          state.opsTab = 'active';
        }
        if (P.activeId === id) {
          P.activeId = '';
          P.detail = null;
          state.opsProjectId = '';
        }
        await loadProjects(action === 'unarchive' ? id : '');
      } catch (e) { kbTip(e.message, 'err'); }
    }

    function showMembers(kind) {
      const d = P.detail;
      if (!d) return;
      const showPeople = kind !== 'agent';
      const showAgents = kind !== 'member';
      const title = kind === 'agent' ? '群 Agent 列表' : kind === 'member' ? '群成员列表' : '群成员与 Agent';
      document.querySelectorAll('.ops-member-mask').forEach((m) => m.remove());
      const mask = document.createElement('div');
      mask.className = 'modal-mask ops-member-mask';
      mask.innerHTML = `<div class="modal" style="max-width:540px">
        <h3>${title}</h3>
        <div class="collab-member-modal">
          ${showPeople ? `<div class="ops-member-section-title">成员 <span>${(d.members || []).length} 人</span></div>
          ${(d.members || []).map((m) => `<div class="collab-member-row"><span class="collab-member-avatar" style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</span><div><b>${esc2(m.full_name)}</b><small>${esc2(m.role)} · 成员</small></div></div>`).join('') || '<div class="ops-empty-inline">暂无成员</div>'}` : ''}
          ${showAgents ? `<div class="ops-member-section-title">Agent <span>${(d.agents || []).length} 个</span></div>
          ${(d.agents || []).map((a) => `<div class="collab-member-row"><span class="collab-member-avatar agent" style="background:${esc2(a.color)}">${CollabDocTools.avatarInner(a.name, a.avatar)}</span><div><b>${esc2(a.name)}</b><small>${esc2(a.role)} · Agent</small></div></div>`).join('') || '<div class="ops-empty-inline">暂无 Agent</div>'}` : ''}
        </div>
        ${d.viewer && d.viewer.can_manage && d.status !== 'archived' ? `<div class="form-actions" style="margin-top:14px;justify-content:flex-end"><button class="btn" id="opsInviteBtn">＋ 邀请成员 / Agent</button></div>` : ''}
      </div>`;
      document.body.appendChild(mask);
      mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
      mask.querySelector('#opsInviteBtn')?.addEventListener('click', () => openInviteModal(mask, kind));
    }

    async function openInviteModal(memberMask, kind) {
      try {
        const users = await loadOrgUsers();
        const current = new Set((P.detail.members || []).map((m) => m.user_id));
        const currentAgents = new Set((P.detail.agents || []).map((a) => a.agent_key));
        const candidates = users.filter((u) => !current.has(u.id));
        const agentCandidates = OPS_AGENTS.filter((a) => !currentAgents.has(a.key));
        document.querySelectorAll('.ops-invite-mask').forEach((m) => m.remove());
        const mask = document.createElement('div');
        mask.className = 'modal-mask ops-invite-mask';
        mask.innerHTML = `<div class="modal" style="max-width:620px">
          <h3>邀请成员与 Agent</h3>
          <div class="ops-member-section-title">同事 <span>可多选</span></div>
          ${candidates.length ? `<div class="ops-person-pick">${candidates.map((u) => `<label class="ops-person-option">
            <input type="checkbox" class="opsInviteUser" value="${esc2(u.id)}" />
            <i style="background:${colorOf(u.full_name)}">${esc2(initial(u.full_name))}</i>
            <div><b>${esc2(u.full_name)}</b><small>${esc2(ROLE_LABELS[u.role] || u.role || '成员')}</small></div>
          </label>`).join('')}</div>` : '<div class="ops-empty-inline">所有同事都已在群内。</div>'}
          <div class="ops-member-section-title">Agent <span>可多选</span></div>
          ${agentCandidates.length ? `<div class="collab-agent-pick">${agentCandidates.map((a) => `<label class="collab-agent-option">
            <input type="checkbox" class="opsInviteAgent" value="${esc2(a.key)}" />
            <div><b>${esc2(a.name)}</b><small>${esc2(a.desc || a.role)}</small></div>
          </label>`).join('')}</div>` : '<div class="ops-empty-inline">所有 Agent 都已在群内。</div>'}
          <div class="err" id="opsInviteErr" style="margin-top:10px"></div>
          <div class="form-actions" style="margin-top:14px"><button class="btn subtle" id="opsInviteCancel">取消</button><button class="btn" id="opsInviteSave">确认邀请</button></div>
        </div>`;
        document.body.appendChild(mask);
        mask.querySelector('#opsInviteCancel').addEventListener('click', () => mask.remove());
        mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
        mask.querySelector('#opsInviteSave').addEventListener('click', async () => {
          const user_ids = [...mask.querySelectorAll('.opsInviteUser:checked')].map((x) => x.value);
          const agent_keys = [...mask.querySelectorAll('.opsInviteAgent:checked')].map((x) => x.value);
          if (!user_ids.length && !agent_keys.length) {
            mask.querySelector('#opsInviteErr').textContent = '请至少选择一位同事或一个 Agent';
            return;
          }
          try {
            await api('/ops-collab/projects/' + P.detail.id + '/invite', { method: 'POST', body: { user_ids, agent_keys } });
            mask.remove();
            memberMask.remove();
            kbTip('已邀请进群');
            await openProject(P.detail.id);
            showMembers(kind);
          } catch (e) { mask.querySelector('#opsInviteErr').textContent = e.message; }
        });
      } catch (e) { kbTip(e.message, 'err'); }
    }

    async function openNewModal() {
      try {
        const users = await loadOrgUsers();
        document.querySelectorAll('.ops-new-mask').forEach((m) => m.remove());
        const mask = document.createElement('div');
        mask.className = 'modal-mask ops-new-mask';
        mask.innerHTML = `<div class="modal" style="max-width:680px">
          <h3>发起运营协同</h3>
          <div class="form-grid">
            <div class="full"><label class="hint">协同主题</label><input id="opsNewName" maxlength="80" placeholder="例如：Q4 采购与供应商续约" /></div>
            <div class="full"><label class="hint">补充说明（可选）</label><input id="opsNewDesc" maxlength="500" placeholder="一句话说明这次要协同解决什么" /></div>
          </div>
          <div class="ops-member-section-title">拉相关同事入群 <span>发起人自动入群，可多选</span></div>
          <div class="ops-person-pick">${users.filter((u) => u.id !== state.user.id).map((u) => `<label class="ops-person-option">
            <input type="checkbox" class="opsNewUser" value="${esc2(u.id)}" />
            <i style="background:${colorOf(u.full_name)}">${esc2(initial(u.full_name))}</i>
            <div><b>${esc2(u.full_name)}</b><small>${esc2(ROLE_LABELS[u.role] || u.role || '成员')}</small></div>
          </label>`).join('')}</div>
          <div class="ops-member-section-title">拉 Agent 入群 <span>默认加入知识库管理与运营协同 Agent</span></div>
          <div class="collab-agent-pick">${OPS_AGENTS.map((a) => `<label class="collab-agent-option">
            <input type="checkbox" class="opsNewAgent" value="${esc2(a.key)}" ${a.key === 'kb' || a.key === 'ops' ? 'checked' : ''} />
            <div><b>${esc2(a.name)}</b><small>${esc2(a.desc || a.role)}</small></div>
          </label>`).join('')}</div>
          <div class="err" id="opsNewErr" style="margin-top:10px"></div>
          <div class="form-actions" style="margin-top:14px"><button class="btn subtle" id="opsNewCancel">取消</button><button class="btn" id="opsNewSave">发起协同</button></div>
        </div>`;
        document.body.appendChild(mask);
        mask.querySelector('#opsNewCancel').addEventListener('click', () => mask.remove());
        mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
        mask.querySelector('#opsNewSave').addEventListener('click', async () => {
          const name = String(mask.querySelector('#opsNewName').value || '').trim();
          if (!name) { mask.querySelector('#opsNewErr').textContent = '请填写协同主题'; return; }
          const user_ids = [...mask.querySelectorAll('.opsNewUser:checked')].map((x) => x.value);
          const agent_keys = [...mask.querySelectorAll('.opsNewAgent:checked')].map((x) => x.value);
          try {
            const d = await api('/ops-collab/projects', { method: 'POST', body: {
              name, description: mask.querySelector('#opsNewDesc').value, user_ids, agent_keys,
            } });
            mask.remove();
            P.tab = 'active';
            state.opsTab = 'active';
            kbTip('协同项目已创建');
            await loadProjects(d.data.id);
          } catch (e) { mask.querySelector('#opsNewErr').textContent = e.message; }
        });
      } catch (e) { kbTip(e.message, 'err'); }
    }

    q('#opsNew')?.addEventListener('click', openNewModal);
    q('#opsSearch')?.addEventListener('input', renderList);
    q('#collabTabSelect')?.addEventListener('change', (e) => {
      P.tab = ['active', 'archived'].includes(e.target.value) ? e.target.value : 'active';
      state.opsTab = P.tab;
      renderList();
      const list = filteredProjects();
      if (list.length && !list.some((p) => p.id === P.activeId)) openProject(list[0].id);
      else if (!list.length) renderCenterEmpty();
    });

    loadProjects(P.activeId);
  }

  window.renderOpsCollab = pageOps;
})();
