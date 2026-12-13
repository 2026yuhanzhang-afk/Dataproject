/* 项目团队协同 —— 三栏协作窗口 */
(function () {
  // 兜底列表（正常从 /api/collab/agents 取，定义见 lib/qy/agents.js）
  const BASE_AGENT_CATALOG = [
    { key: 'kb', name: '知识管家', role: '文档检索、知识卡与方法论', color: '#2f7cf6', icon: '◈', avatar: '', desc: '从知识库推荐资料、提炼知识卡、沉淀项目铁律与口径' },
    { key: 'general', name: '通用助手', role: '项目通用问答', color: '#5b7cfa', icon: '✦', avatar: '', desc: '回答项目里的一般问题，整理纪要、周报与待办' },
  ];
  let AGENT_CATALOG = [...BASE_AGENT_CATALOG];
  window.COLLAB_AGENTS = AGENT_CATALOG;
  const loadAgentCatalog = async () => {
    try {
      const { data } = await api('/collab/agents');
      AGENT_CATALOG = Array.isArray(data) && data.length ? data : [...BASE_AGENT_CATALOG];
      window.COLLAB_AGENTS = AGENT_CATALOG;
    } catch {
      AGENT_CATALOG = [...BASE_AGENT_CATALOG];
      window.COLLAB_AGENTS = AGENT_CATALOG;
    }
  };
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
  const fmtSize = (n) => {
    const v = Number(n || 0);
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / 1024 / 1024).toFixed(1) + ' MB';
  };
  const colorOf = (name) => {
    let h = 0;
    for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    return HUMAN_COLORS[h % HUMAN_COLORS.length];
  };
  const agentOf = (key) => AGENT_CATALOG.find((a) => a.key === key) || null;
  const ACCOUNT_GROUPS = [
    ['super_admin', '系统管理员'],
    ['management', '管理层'],
    ['pm', '项目经理'],
    ['consultant', '实施顾问'],
    ['sales', '销售'],
    ['expert', '专家'],
    ['hr_admin', '人力资源'],
    ['admin_staff', '行政'],
    ['finance', '财务'],
    ['partner', '合伙人'],
    ['investment_manager', '投资经理'],
    ['risk_manager', '风控经理'],
    ['operation_manager', '运营经理'],
    ['analyst', '分析师'],
    ['intern', '实习生'],
    ['finance_cashier', '财务出纳'],
  ];
  const ACCOUNT_MEMBER_ROLE = {
    super_admin: '项目负责人',
    management: '项目负责人',
    pm: '项目经理',
    consultant: '实施顾问',
    sales: '实施顾问',
    expert: '实施顾问',
    hr_admin: '实施顾问',
    admin_staff: '实施顾问',
    finance: '实施顾问',
    partner: '合伙人',
    investment_manager: '投资经理',
    risk_manager: '风控经理',
    operation_manager: '运营经理',
    finance_cashier: '运营经理',
    analyst: '分析师',
    intern: '分析师',
  };
  const initial = (name) => String(name || '·').slice(0, 1);
  // 数据治理项目阶段：合同前 / 进行中 / 已完成 / 已终结（收款完全自动转已终结）
  const TABS = [
    ['pre_contract', '合同前', '商机 · 未签合同'],
    ['active', '进行中', '已签合同 · 交付中'],
    ['done', '已完成', '交付完成 · 待收款'],
    ['closed', '已终结', '收款完全 / 终止'],
  ];
  const TAB_KEYS = TABS.map(([k]) => k);
  const DEFAULT_TAB = 'active';
  const QY_FLOW = {
    合同前: { next: '进行中', desc: '确认合同已签订，项目进入交付。登记合同后系统也会自动转入进行中。' },
    进行中: { next: '已完成', desc: '交付工作全部完成，进度记为 100%。收款完全后系统会自动转为已终结。' },
  };
  const TAB_META = Object.fromEntries(TABS.map(([key, label, desc]) => [key, { label, desc }]));
  const ROUND_RE = /(种子轮|天使轮|Pre[-\s]*A\+?\s*轮|Pre[-\s]*A|A\+?\s*轮|B\+?\s*轮|C\+?\s*轮|D\+?\s*轮|战略轮|战略融资)/i;
  const cleanRound = (v) => String(v || '').replace(/\s+/g, '').trim();
  const roundOf = (d) => {
    if (d && d.round) return cleanRound(d.round);
    const hit = String((d && d.name) || '').match(ROUND_RE);
    return hit ? cleanRound(hit[0]) : '';
  };
  const shortNameOf = (d) => {
    const raw = String((d && d.name) || '').trim();
    const stripped = raw.replace(/\s*(种子轮|天使轮|Pre[-\s]*A\+?\s*轮|Pre[-\s]*A|A\+?\s*轮|B\+?\s*轮|C\+?\s*轮|D\+?\s*轮|战略轮|战略融资)\s*$/i, '').trim();
    return stripped || raw || '未命名项目';
  };
  const fmtInfoDate = (v) => {
    if (!v) return '—';
    const s = String(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return s.slice(0, 16);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const fmtAmount = (v) => {
    if (v == null || v === '') return '未填写';
    const n = Number(v);
    if (!Number.isFinite(n)) return '未填写';
    if (n >= 1e8) return `¥${(n / 1e8).toFixed(2).replace(/\.?0+$/, '')} 亿元`;
    if (n >= 1e4) return `¥${(n / 1e4).toFixed(2).replace(/\.?0+$/, '')} 万元`;
    return `¥${n.toLocaleString('zh-CN')}`;
  };
  const timelineOf = (d) => {
    const raw = (d && d.stage_timeline) || {};
    if (typeof raw === 'string') {
      try { return JSON.parse(raw); } catch { return {}; }
    }
    return raw;
  };
  const trackTextOf = (d) => [d && d.track1_name, d && d.track2_name, d && d.track3_name].filter(Boolean).join(' / ') || '未录入';


  function pageCollabPub(root) {
    if (window.__collabPoll) { clearInterval(window.__collabPoll); window.__collabPoll = null; }
    /* 「项目管理」列表点「进入协同」带过来的目标项目：只生效一次，进页就清掉。
       否则这个 id 会一直挂在 state 上，以后任何一次正常进入都会被它带偏。 */
    const jumpId = String(state.collabJumpId || '');
    if (jumpId) state.collabJumpId = '';
    const P = {
      projects: [], tab: TAB_KEYS.includes(state.collabTab) ? state.collabTab : DEFAULT_TAB,
      activeId: jumpId || state.collabProjectId || '',
      detail: null, messages: [], resources: [], perms: { can_upload: false, can_approve: false }, canCreate: false,
      pollTick: 0, busy: false,
    };
    const q = (s) => root.querySelector(s);
    let mentionOpen = false;

    root.innerHTML = `
      <div class="collab-page">
        <div class="collab-shell">
          <aside class="collab-left">
            <div class="collab-left-head">
              <div class="collab-logo">◈</div>
              <div class="ops-left-head-main">
                <div class="ops-head-title-row">
                  <b>项目协同</b>
                  <button class="collab-new-icon" id="collabNew" type="button" title="发起协同" aria-label="发起协同">${CollabDocTools.newCollabIcon()}</button>
                </div>
              </div>
            </div>
            <div class="collab-tabs collab-select-wrap">
              <label class="collab-select-label" for="collabTabSelect">项目分类</label>
              <select id="collabTabSelect" class="collab-tab-select">
                ${TABS.map(([key, label, desc]) => `<option value="${key}" ${P.tab === key ? 'selected' : ''}>${label} · ${desc}</option>`).join('')}
              </select>
            </div>
            <div class="collab-search"><input id="collabSearch" placeholder="搜索项目 / 客户 / 负责人" autocomplete="off" /></div>
            <div class="collab-projects" id="collabProjects"><div class="collab-empty-mini">正在载入项目…</div></div>
            <div class="collab-left-foot"><span>我的项目</span><b id="collabMineCount">—</b></div>
          </aside>

          <section class="collab-center" id="collabCenter">
            <div class="collab-empty"><span>◈</span><b>选择一个项目开始协同</b><p>左侧按合同前、进行中、已完成、已终结分类展示。</p></div>
          </section>

          <aside class="collab-right" id="collabRight">
            <div class="collab-res-head"><div><h3>资源池</h3><p>项目资料与 Agent 产物</p></div><span id="collabResCount">0</span></div>
            <div class="collab-res-scroll" id="collabResScroll"><div class="collab-empty-mini">选择项目后展示资源</div></div>
          </aside>
        </div>
      </div>`;

    const setTab = (tab) => {
      P.tab = TAB_KEYS.includes(tab) ? tab : DEFAULT_TAB;
      state.collabTab = P.tab;
      renderList();
      const list = filteredProjects();
      if (list.length && !list.some((p) => p.id === P.activeId)) openProject(list[0].id);
      else if (!list.length) renderCenterEmpty();
    };
    const filteredProjects = () => {
      const kw = String((q('#collabSearch') || {}).value || '').trim().toLowerCase();
      return P.projects.filter((p) => p.tab === P.tab).filter((p) => !kw
        || String(p.name || '').toLowerCase().includes(kw)
        || String(p.company_name || '').toLowerCase().includes(kw)
        || String(p.pm_name || '').toLowerCase().includes(kw)
        || String(p.fund_name || '').toLowerCase().includes(kw)
        || String(p.fund_short || '').toLowerCase().includes(kw));
    };

    function renderList() {
      if (!q('#collabProjects')) return;
      const counts = {};
      TABS.forEach(([key]) => { counts[key] = P.projects.filter((p) => p.tab === key).length; });
      const tabSel = q('#collabTabSelect');
      if (tabSel) {
        TABS.forEach(([key, label]) => {
          const opt = tabSel.querySelector(`option[value="${key}"]`);
          if (opt) opt.textContent = `${label}（${counts[key]}）`;
        });
        tabSel.value = P.tab;
      }
      q('#collabMineCount').textContent = P.projects.length;
      const list = filteredProjects();
      if (!list.length) {
        q('#collabProjects').innerHTML = `<div class="collab-empty-mini">${P.projects.length ? '该分类下暂无项目' : '还没有加入任何项目'}<br />${P.canCreate ? '可点击上方协同图标发起' : '请联系项目负责人邀请你加入'}</div>`;
        return;
      }
      q('#collabProjects').innerHTML = list.map((p) => {
        const ms = (p.members || []).slice(0, 4);
        return `<div class="collab-proj ${p.id === P.activeId ? 'active' : ''}" data-proj="${p.id}">
          <div class="collab-proj-top"><b title="${esc2(p.name)}">${esc2(p.name)}</b><em class="${p.stage_substate ? 'pending' : ''}">${esc2(p.stage_label || p.stage || '—')}</em></div>
          <div class="collab-proj-company">${esc2(p.company_short || p.company_name || '—')}${p.pm_name ? ' · ' + esc2(p.pm_name) : ''}</div>
          <div class="collab-proj-bottom">
            <div class="collab-mini-avatars">${ms.map((m) => `<i style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</i>`).join('')}${ms.length ? '' : '<i class="ghost">·</i>'}</div>
            <small>${relTime(p.last_active_at)}</small>
          </div>
          ${p.last_message ? `<div class="collab-proj-last">${esc2(p.last_sender || '')}：${esc2(String(p.last_message).replace(/\s+/g, ' ').slice(0, 34))}</div>` : ''}
        </div>`;
      }).join('');
      q('#collabProjects').querySelectorAll('[data-proj]').forEach((el) => el.addEventListener('click', () => openProject(el.dataset.proj)));
    }

    async function loadProjects(preferredId, strict) {
      try {
        const d = await api('/collab/projects');
        P.projects = d.data || [];
        P.canCreate = Boolean(d.can_create);
        q('#collabNew').style.display = P.canCreate ? '' : 'none';
        /* 带目标项目进来时（strict）：
           ① 它可能不在当前分类下 —— 先全局找出来、切到它所属分类，
              否则下面会回退成当前分类的第一个项目，点谁进谁都一样；
           ② 它压根不在列表里（没被拉进这个项目的协同）—— 明说，
              不要悄悄打开另一个项目假装成功。 */
        if (preferredId) {
          const target = P.projects.find((p) => p.id === preferredId);
          if (!target && strict) {
            renderCenterEmpty(); /* 它内部会重画一次左侧列表，提示文案必须放在它之后 */
            q('#collabProjects').innerHTML = '<div class="collab-empty-mini">你还没有加入该项目的协同<br />请联系项目经理邀请</div>';
            return;
          }
          if (target && target.tab !== P.tab) {
            P.tab = target.tab;
            state.collabTab = P.tab;
            const sel = q('#collabTabSelect');
            if (sel) sel.value = P.tab;
          }
        }
        const list = P.projects.filter((p) => p.tab === P.tab);
        let id = preferredId || P.activeId;
        if (!list.some((p) => p.id === id)) id = (list[0] || {}).id;
        renderList();
        if (id) await openProject(id);
        else renderCenterEmpty();
      } catch (e) {
        q('#collabProjects').innerHTML = `<div class="collab-empty-mini">${esc2(e.message)}</div>`;
      }
    }

    function renderCenterEmpty() {
      P.activeId = '';
      P.detail = null;
      P.messages = [];
      P.resources = [];
      state.collabProjectId = '';
      renderList();
      q('#collabCenter').innerHTML = `<div class="collab-empty"><span>◈</span><b>选择一个项目开始协同</b><p>项目对话、成员与 Agent 都在这里汇聚。</p></div>`;
      q('#collabRight').innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>项目资料与 Agent 产物</p></div><span>0</span></div><div class="collab-empty-mini">选择项目后展示资源</div>`;
    }

    async function openProject(id) {
      if (!id) return;
      P.activeId = id;
      state.collabProjectId = id;
      renderList();
      q('#collabCenter').innerHTML = '<div class="collab-loading"><i></i>正在载入项目对话…</div>';
      q('#collabRight').innerHTML = '<div class="collab-res-head"><div><h3>资源池</h3><p>项目资料与 Agent 产物</p></div></div><div class="collab-empty-mini">加载中…</div>';
      try {
        const d = await api('/collab/projects/' + id);
        if (P.activeId !== id) return;
        P.detail = d.data;
        P.messages = d.data.messages || [];
        P.resources = d.data.resources || [];
        P.folders = d.data.folders || [];
        P.docFolder = null;
        P.perms = { ...(d.data.viewer || {}) };
        P.tab = TAB_KEYS.includes(d.data.tab) ? d.data.tab : P.tab;
        state.collabTab = P.tab;
        renderList();
        renderCenter();
        renderResources();
        startPolling();
      } catch (e) {
        q('#collabCenter').innerHTML = `<div class="collab-empty"><span>!</span><b>无法打开项目</b><p>${esc2(e.message)}</p></div>`;
      }
    }

    function renderCenter() {
      const d = P.detail;
      const agentCount = (d.agents || []).length;
      const memberCount = (d.members || []).length;
      const round = roundOf(d);
      const shortName = shortNameOf(d);
      const companyName = d.company_short || d.company_name || '未关联公司';
      const stage = d.stage || '—';
      const stageLabel = d.stage_label || stage;
      const flowVisible = d.tab !== 'closed';
      const canAdvance = flowVisible && Boolean(QY_FLOW[stage]) && Boolean(d.viewer && d.viewer.can_advance);
      const canTerminate = flowVisible && Boolean(d.viewer && d.viewer.can_terminate);
      const canEdit = Boolean(d.viewer && d.viewer.can_edit_project);
      const logo = d.company_logo
        ? `<img src="${esc2(d.company_logo)}" alt="${esc2(companyName)}" onerror="this.style.display='none';this.parentElement.querySelector('.collab-company-initial').style.display='grid'" /><span class="collab-company-initial" style="display:none">${esc2(initial(companyName))}</span>`
        : `<span class="collab-company-initial">${esc2(initial(companyName))}</span>`;
      q('#collabCenter').innerHTML = `
        <header class="collab-chat-head collab-chat-head-v2">
          <div class="collab-chat-title">
            <button class="collab-company-logo" id="collabCompanyLogo" type="button" title="查看公司信息">${logo}</button>
            <div class="collab-title-main">
              <div class="collab-title-line">
                <button class="collab-project-name" id="collabProjectName" type="button" title="查看公司信息">${esc2(shortName)}</button>
                <button class="collab-stage-chip ${d.stage_substate ? 'pending' : ''}" id="collabStageBtn" type="button" title="查看阶段时间节点"><span>${esc2(stageLabel)}</span></button>
                ${flowVisible ? `<div class="collab-flow-actions">
                  <button class="collab-flow-btn edit" id="collabEditProject" type="button" ${canEdit ? '' : 'disabled'} title="${canEdit ? '编辑项目情况' : '当前账号无编辑项目信息权限'}" aria-label="编辑项目情况"></button>
                  <button class="collab-flow-btn advance" id="collabAdvance" type="button" ${canAdvance ? '' : 'disabled'} title="${canAdvance ? '推进到下一阶段' : (stage === '已完成' ? '项目已完成，收款完全后自动转为已终结' : '当前账号无推进权限')}" aria-label="推进到下一阶段">
                    ${window.uiGlobalActionIconSvg ? window.uiGlobalActionIconSvg('progress') : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2c1.2 1.8 1.8 4.1 1.8 6.5v2.5l1.8 1.9v1.2l-2.6-.4-.9 2.1H7.9l-.9-2.1-2.6.4v-1.2l1.8-1.9V7.7c0-2.4.6-4.7 1.8-6.5Z" fill="currentColor"/><path d="M6.9 13.4h2.2L8 15.5l-1.1-2.1Z" fill="currentColor"/><circle cx="8" cy="6.1" r="1.1" fill="#2f7cf6"/></svg>'}
                  </button>
                  <button class="collab-flow-btn stop" id="collabTerminate" type="button" ${canTerminate ? '' : 'disabled'} title="${canTerminate ? '终止项目' : '当前账号无终止权限'}" aria-label="终止项目">
                    ${window.uiGlobalActionIconSvg ? window.uiGlobalActionIconSvg('terminate') : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 2.3h5v1.1h2.2v1.5H3.3V3.4h2.2V2.3Z" fill="currentColor"/><path d="M4.2 5.5h7.6l-.5 8.5H4.7L4.2 5.5Z" fill="currentColor"/><path d="M6.2 7.1v4.9M8 7.1v4.9M9.8 7.1v4.9" stroke="#d84c61" stroke-width="1" fill="none"/></svg>'}
                  </button>
                </div>` : ''}
              </div>
              <div class="collab-title-sub">${esc2(companyName)}${d.pm_name ? ' · 负责人 ' + esc2(d.pm_name) : ''}${d.region ? ' · ' + esc2(d.region) : ''} · 项目协同</div>
            </div>
          </div>
          <div class="collab-head-stats">
            <button class="collab-stat-pill" data-stat="members" type="button" title="查看成员列表">
              <span class="collab-stat-ico people">${window.uiNavIcon ? window.uiNavIcon('◉', 'secondary', { size: 12 }) : '◉'}</span>
              <span>成员</span><b>${memberCount}</b>
            </button>
            <button class="collab-stat-pill agent" data-stat="agents" type="button" title="查看 Agent 列表">
              <span class="collab-stat-ico">${window.uiNavIcon ? window.uiNavIcon('☺', 'secondary', { size: 12 }) : '✦'}</span>
              <span>Agent</span><b>${agentCount}</b>
            </button>
          </div>
        </header>
        <div class="collab-msgs" id="collabMsgs"></div>
        <div class="collab-composer">
          <div class="collab-quick" id="collabQuick"></div>
          <div class="collab-compose-box">
            <div class="collab-input" id="collabInput" contenteditable="${d.viewer && d.viewer.can_send_chat ? 'true' : 'false'}" role="textbox" aria-label="项目消息"
              data-placeholder="${d.viewer && d.viewer.can_send_chat ? '发消息给项目组，输入 @ 提及成员或 Agent' : '当前账号无发言权限'}"></div>
            <div class="collab-attach-chips" id="collabAttachChips"></div>
            <div class="collab-compose-bar">
              <button class="collab-tool" id="collabUploadBtn" title="添加附件，随消息发到对话里；@Agent 时会解析附件内容" ${d.viewer && d.viewer.can_send_chat ? '' : 'disabled'}>＋</button>
              <span class="collab-compose-hint">Enter 发送 · Shift + Enter 换行</span>
              <button class="collab-send" id="collabSendBtn" title="发送" ${d.viewer && d.viewer.can_send_chat ? '' : 'disabled'}>发送</button>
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
      q('#collabCompanyLogo')?.addEventListener('click', (e) => openInfoPop('company', e.currentTarget));
      q('#collabProjectName')?.addEventListener('click', (e) => openInfoPop('company', e.currentTarget));
      q('#collabRoundBtn')?.addEventListener('click', (e) => openInfoPop('round', e.currentTarget));
      q('#collabStageBtn')?.addEventListener('click', (e) => openInfoPop('stage', e.currentTarget));
      const editProjectBtn = q('#collabEditProject');
      if (editProjectBtn && window.decorateGlobalActionElement) {
        window.decorateGlobalActionElement(editProjectBtn, 'edit', { mode: 'icon', label: '编辑项目' });
      }
      editProjectBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!P.detail?.viewer?.can_edit_project) return;
        openProjectInfoEditor();
      });
      q('#collabAdvance')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!P.detail?.viewer?.can_advance) return;
        openProjectFlowModal('advance');
      });
      q('#collabTerminate')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!P.detail?.viewer?.can_terminate) return;
        openProjectFlowModal('terminate');
      });
      q('#collabCenter').querySelectorAll('[data-stat]').forEach((btn) => {
        btn.addEventListener('click', () => showMembers(btn.dataset.stat));
      });
    }

    let infoPop = null;
    let infoDocHandler = null;
    function closeInfoPop() {
      if (infoPop) { infoPop.remove(); infoPop = null; }
      if (infoDocHandler) {
        document.removeEventListener('click', infoDocHandler, true);
        infoDocHandler = null;
      }
    }

    function infoPopHTML(kind) {
      const d = P.detail;
      if (!d) return '';
      const companyName = d.company_short || d.company_name || '—';
      const logo = d.company_logo
        ? `<img src="${esc2(d.company_logo)}" alt="${esc2(companyName)}" onerror="this.style.display='none';this.parentElement.querySelector('span').style.display='grid'" /><span style="display:none">${esc2(initial(companyName))}</span>`
        : `<span>${esc2(initial(companyName))}</span>`;
      if (kind === 'company') {
        return `
          <div class="collab-info-head">
            <div class="collab-info-logo">${logo}</div>
            <div class="collab-info-title"><b>${esc2(d.company_name || companyName)}</b><span>${esc2(companyName)} · 公司档案</span></div>
            <button class="collab-info-x" type="button" data-info-close aria-label="关闭">✕</button>
          </div>
          <div class="collab-info-grid">
            <div><span>行业赛道</span><b>${esc2(trackTextOf(d))}</b></div>
            <div><span>成立时间</span><b>${d.company_founded_at ? fmtInfoDate(d.company_founded_at).slice(0, 10) : '未录入'}</b></div>
            <div><span>注册资本</span><b>${fmtAmount(d.company_registered_capital)}</b></div>
            <div><span>所在地</span><b>${esc2(d.company_location || '未录入')}</b></div>
          </div>
          <div class="collab-info-block"><span>主营业务</span><p>${esc2(d.company_business || '未录入，可在「公司管理」的公司档案中补充')}</p></div>
          <div class="collab-info-foot">公司全称、赛道与工商信息均取自公司档案</div>`;
      }
      if (kind === 'round') {
        const round = roundOf(d) || '轮次未填写';
        const pre = d.pre_money_valuation;
        const fin = d.financing_amount;
        const post = Number(pre || 0) && Number(fin || 0) ? Number(pre) + Number(fin) : null;
        return `
          <div class="collab-info-head">
            <div class="collab-round-mark">R</div>
            <div class="collab-info-title"><b>${esc2(round)}</b><span>本轮融资信息</span></div>
            <button class="collab-info-x" type="button" data-info-close aria-label="关闭">✕</button>
          </div>
          <div class="collab-round-grid">
            <div><span>本轮投前估值</span><strong>${fmtAmount(pre)}</strong></div>
            <div><span>本轮融资金额</span><strong>${fmtAmount(fin)}</strong></div>
          </div>
          ${post ? `<div class="collab-round-post"><span>按投前 + 融资测算的投后估值</span><b>${fmtAmount(post)}</b></div>` : ''}
          <div class="collab-info-foot">估值与融资金额均为选填，可在新建或编辑项目时补充</div>`;
      }
      const t = timelineOf(d);
      const stage = d.stage || '—';
      const stageSub = d.stage_substate || '';
      const stageIdx = { 合同前: 0, 进行中: 1, 已完成: 2, 已终结: 3 }[stage];
      const node = (label, desc, value, level) => {
        const done = stageIdx == null ? Boolean(value) : stageIdx >= level;
        const current = stageIdx === level;
        return `<div class="collab-time-node ${done ? 'done' : ''} ${current ? 'current' : ''}">
          <i></i><b>${label}</b><span>${desc}</span><em>${value ? fmtInfoDate(value) : (done ? '时间未记录' : '待推进')}</em>
        </div>`;
      };
      const reserve = t['合同前'] || t.reserve_at || d.entry_at || d.created_at;
      return `
        <div class="collab-info-head">
          <div class="collab-stage-mark">${esc2(stage.slice(0, 1))}</div>
          <div class="collab-info-title"><b>项目阶段</b><span>当前处于「${esc2(stage)}」阶段${stageSub ? `，${esc2(stageSub)}` : ''}</span></div>
          <button class="collab-info-x" type="button" data-info-close aria-label="关闭">✕</button>
        </div>
        <div class="collab-time-line">
          ${node('合同前', '商机跟进，合同未签', reserve, 0)}
          ${node('进行中', '合同已签，交付中', t['进行中'] || d.planned_start, 1)}
          ${node('已完成', '交付完成，等待收款', t['已完成'] || d.actual_end_date, 2)}
          ${node('已终结', '收款完全或项目终止', t['已终结'], 3)}
        </div>
        <div class="collab-info-foot">登记合同后自动进入「进行中」；合同已回款达到合同额时自动转为「已终结」</div>`;
    }

    function openInfoPop(kind, anchor) {
      closeInfoPop();
      const d = P.detail;
      if (!d || !anchor) return;
      const pop = document.createElement('div');
      pop.className = 'collab-info-pop';
      pop.innerHTML = infoPopHTML(kind);
      document.body.appendChild(pop);
      const width = Math.min(kind === 'stage' ? 430 : (kind === 'company' ? 380 : 360), window.innerWidth - 20);
      pop.style.width = width + 'px';
      const r = anchor.getBoundingClientRect();
      pop.style.left = Math.max(10, Math.min(r.left, window.innerWidth - width - 10)) + 'px';
      const h = pop.offsetHeight;
      let top = r.bottom + 8;
      if (top + h > window.innerHeight - 10) top = Math.max(10, r.top - h - 8);
      pop.style.top = top + 'px';
      infoPop = pop;
      if (window.paintInlineAction) window.paintInlineAction(pop.querySelector('[data-info-close]'), 'close', 'global', '关闭');
      pop.querySelector('[data-info-close]')?.addEventListener('click', closeInfoPop);
      setTimeout(() => {
        infoDocHandler = (e) => {
          if (infoPop && !infoPop.contains(e.target) && !anchor.contains(e.target)) closeInfoPop();
        };
        document.addEventListener('click', infoDocHandler, true);
      }, 0);
    }

    function syncTeamHeader() {
      const d = P.detail;
      if (!d) return;
      const memberCount = (d.members || []).length;
      const agentCount = (d.agents || []).length;
      const mb = q('[data-stat="members"] b');
      const ab = q('[data-stat="agents"] b');
      if (mb) mb.textContent = memberCount;
      if (ab) ab.textContent = agentCount;
      renderQuick();
    }

    async function showMembers(kind) {
      const d = P.detail;
      if (!d) return;
      const isAgent = kind === 'agents';
      const canManage = Boolean(d.viewer && (isAgent ? d.viewer.can_manage_agents : d.viewer.can_manage_members));
      let users = [];
      let userLoadError = '';
      if (!isAgent && canManage) {
        try { users = ((await api('/org-users')).data || []); }
        catch (err) { userLoadError = err.message || '成员目录加载失败'; }
      }
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      document.body.appendChild(mask);
      const modal = document.createElement('div');
      modal.className = 'modal collab-member-modal-wrap';
      modal.style.maxWidth = '560px';
      mask.appendChild(modal);
      const close = () => {
        document.querySelectorAll('.collab-team-picker').forEach((p) => p.remove());
        mask.remove();
      };

      const paint = () => {
        const rows = isAgent ? (P.detail.agents || []) : (P.detail.members || []);
        const existingUsers = new Set((P.detail.members || []).map((m) => m.user_id));
        const availableUsers = users.filter((u) => !existingUsers.has(u.id));
        const existingAgents = new Set((P.detail.agents || []).map((a) => a.agent_key));
        const availableAgents = AGENT_CATALOG.filter((a) => !existingAgents.has(a.key));
        const memberRow = (m) => `<div class="collab-member-row">
          <span class="collab-member-avatar" style="background:${colorOf(m.full_name)}">${CollabDocTools.avatarInner(m.full_name, m.avatar)}</span>
          <div class="collab-member-info"><b>${esc2(m.full_name)}</b><small>${esc2(m.role || '成员')} · 成员</small></div>
          ${canManage ? tableIconAction('delete', `data-remove-member="${esc2(m.user_id)}"`, rows.length > 1 ? '移除成员' : '至少保留一名成员', rows.length <= 1, 'collab-member-remove') : ''}
        </div>`;
        const agentRow = (a) => `<div class="collab-member-row">
          <span class="collab-member-avatar agent" style="background:${esc2(a.color)}">${CollabDocTools.avatarInner(a.name, a.avatar)}</span>
          <div class="collab-member-info"><b>${esc2(a.name)}</b><small>${esc2(a.role || 'Agent')} · Agent</small></div>
          ${canManage ? tableIconAction('delete', `data-remove-agent="${esc2(a.agent_key)}"`, rows.length > 1 ? '移除 Agent' : '至少保留一个 Agent', rows.length <= 1, 'collab-member-remove') : ''}
        </div>`;
        const addRow = canManage ? `<button class="collab-member-row collab-member-add-row" type="button" id="collabTeamAdd">
          <span class="collab-member-avatar add">＋</span>
          <div class="collab-member-info"><b>添加${isAgent ? ' Agent' : '成员'}</b><small>${isAgent ? '从 Agent 目录中选择' : (userLoadError ? esc2(userLoadError) : '按账号类型选择')}</small></div>
        </button>` : '';

        const apply = (data) => {
          P.detail.members = data.members || [];
          P.detail.agents = data.agents || [];
          syncTeamHeader();
          paint();
        };

        const openTeamPicker = (anchor) => {
          document.querySelectorAll('.collab-team-picker').forEach((p) => p.remove());
          const picker = document.createElement('div');
          picker.className = 'collab-team-picker';
          const pickerHead = `<div class="collab-team-picker-head"><b>${isAgent ? '选择 Agent' : '选择成员'}</b><span>${isAgent ? '点击即加入项目' : '按账号类型分组'}</span></div>`;
          let pickerBody = '';
          if (isAgent) {
            pickerBody = availableAgents.length
              ? availableAgents.map((a) => `<button class="collab-pick-item agent" type="button" data-pick-agent="${esc2(a.key)}">
                  <span class="collab-pick-avatar agent" style="background:${esc2(a.color || colorOf(a.name))}">${CollabDocTools.avatarInner(a.name, a.avatar)}</span>
                  <div class="collab-pick-main"><b>${esc2(a.name)}</b><small>${esc2(a.desc || a.role || 'Agent')}</small></div>
                </button>`).join('')
              : '<div class="collab-team-picker-empty">暂无未加入的 Agent</div>';
          } else if (userLoadError) {
            pickerBody = `<div class="collab-team-picker-empty">${esc2(userLoadError)}</div>`;
          } else {
            const knownRoles = new Set(ACCOUNT_GROUPS.map(([key]) => key));
            const groups = ACCOUNT_GROUPS.map(([role, label]) => {
              const list = availableUsers.filter((u) => u.role === role);
              if (!list.length) return '';
              return `<div class="collab-pick-group">
                <div class="collab-pick-group-head"><span>${esc2(label)}</span><em>${list.length}</em></div>
                ${list.map((u) => `<button class="collab-pick-item" type="button" data-pick-user="${esc2(u.id)}">
                  <span class="collab-pick-avatar" style="background:${colorOf(u.full_name)}">${CollabDocTools.avatarInner(u.full_name, u.avatar)}</span>
                  <b>${esc2(u.full_name)}</b>
                </button>`).join('')}
              </div>`;
            }).join('');
            const others = availableUsers.filter((u) => !knownRoles.has(u.role));
            pickerBody = `${groups}${others.length ? `<div class="collab-pick-group">
              <div class="collab-pick-group-head"><span>其他账号</span><em>${others.length}</em></div>
              ${others.map((u) => `<button class="collab-pick-item" type="button" data-pick-user="${esc2(u.id)}">
                <span class="collab-pick-avatar" style="background:${colorOf(u.full_name)}">${CollabDocTools.avatarInner(u.full_name, u.avatar)}</span>
                <b>${esc2(u.full_name)}</b>
              </button>`).join('')}
            </div>` : ''}` || '<div class="collab-team-picker-empty">暂无可添加成员</div>';
          }
          picker.innerHTML = `${pickerHead}${pickerBody}`;
          document.body.appendChild(picker);

          const rect = anchor.getBoundingClientRect();
          const width = Math.min(320, window.innerWidth - 20);
          const height = picker.offsetHeight;
          picker.style.width = `${width}px`;
          picker.style.left = `${Math.max(10, Math.min(rect.left, window.innerWidth - width - 10))}px`;
          let top = rect.bottom + 6;
          if (top + height > window.innerHeight - 10 && rect.top - height - 6 > 10) top = rect.top - height - 6;
          picker.style.top = `${Math.max(10, Math.min(top, window.innerHeight - height - 10))}px`;
          anchor.classList.add('is-open');

          let closed = false;
          const closePicker = () => {
            if (closed) return;
            closed = true;
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('keydown', onKey);
            picker.remove();
            anchor.classList.remove('is-open');
          };
          const onOutside = (ev) => {
            if (!picker.contains(ev.target) && !anchor.contains(ev.target)) closePicker();
          };
          const onKey = (ev) => { if (ev.key === 'Escape') closePicker(); };
          setTimeout(() => {
            document.addEventListener('mousedown', onOutside, true);
            document.addEventListener('keydown', onKey);
          }, 0);

          picker.querySelectorAll('[data-pick-user]').forEach((b) => b.addEventListener('click', async () => {
            const u = availableUsers.find((x) => x.id === b.dataset.pickUser);
            if (!u) return;
            b.disabled = true;
            try {
              const res = await api(`/collab/projects/${P.activeId}/members`, {
                method: 'POST',
                body: { user_id: u.id, role: ACCOUNT_MEMBER_ROLE[u.role] || '实施顾问' },
              });
              closePicker();
              apply(res.data);
              kbTip('成员已加入项目组');
            } catch (err) {
              b.disabled = false;
              kbTip(err.message, 'err');
            }
          }));
          picker.querySelectorAll('[data-pick-agent]').forEach((b) => b.addEventListener('click', async () => {
            const a = availableAgents.find((x) => x.key === b.dataset.pickAgent);
            if (!a) return;
            b.disabled = true;
            try {
              const res = await api(`/collab/projects/${P.activeId}/agents`, { method: 'POST', body: { agent_key: a.key } });
              closePicker();
              apply(res.data);
              kbTip('Agent 已加入项目');
            } catch (err) {
              b.disabled = false;
              kbTip(err.message, 'err');
            }
          }));
        };

        modal.innerHTML = `
          <div class="collab-member-head">
            <div><h3>${isAgent ? '项目 Agent' : '项目成员'}</h3><p>${isAgent ? 'Agent 可被 @ 调用，参与项目研究与材料整理' : '项目组成员与角色分工'}</p></div>
            <button class="uf-modal-x" type="button" data-team-close title="关闭" aria-label="关闭">✕</button>
          </div>
          <div class="collab-member-modal">
            ${rows.length ? rows.map(isAgent ? agentRow : memberRow).join('') : `<div class="collab-empty-mini">暂无${isAgent ? ' Agent' : '成员'}</div>`}
            ${addRow}
          </div>`;

        modal.querySelectorAll('[data-team-close]').forEach((b) => b.addEventListener('click', close));
        const addButton = modal.querySelector('#collabTeamAdd');
        if (addButton) addButton.addEventListener('click', (e) => { e.stopPropagation(); openTeamPicker(addButton); });
        modal.querySelectorAll('[data-remove-member]').forEach((b) => b.addEventListener('click', async () => {
          const m = (P.detail.members || []).find((x) => x.user_id === b.dataset.removeMember);
          if (!m) return;
          const ok = await confirmDialog({ title: '移除项目成员', message: `确定将 <b>${esc2(m.full_name)}</b> 移出项目组？移出后该成员将无法继续访问此项目协同。`, okText: '移除', danger: true });
          if (!ok) return;
          b.disabled = true;
          try {
            const res = await api(`/collab/projects/${P.activeId}/members/${encodeURIComponent(m.user_id)}`, { method: 'DELETE' });
            apply(res.data);
            kbTip('成员已移出项目组');
          } catch (err) {
            b.disabled = false;
            kbTip(err.message, 'err');
          }
        }));
        modal.querySelectorAll('[data-remove-agent]').forEach((b) => b.addEventListener('click', async () => {
          const a = (P.detail.agents || []).find((x) => x.agent_key === b.dataset.removeAgent);
          if (!a) return;
          const ok = await confirmDialog({ title: '移除项目 Agent', message: `确定将 <b>${esc2(a.name)}</b> 从项目中移除？`, okText: '移除', danger: true });
          if (!ok) return;
          b.disabled = true;
          try {
            const res = await api(`/collab/projects/${P.activeId}/agents/${encodeURIComponent(a.agent_key)}`, { method: 'DELETE' });
            apply(res.data);
            kbTip('Agent 已从项目中移除');
          } catch (err) {
            b.disabled = false;
            kbTip(err.message, 'err');
          }
        }));
      };
      paint();
      mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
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

    function quoteCollabMessage(id) {
      const msg = P.messages.find((x) => String(x.id) === String(id));
      const input = q('#collabInput');
      if (!msg || !input || !window.RefChip) return;
      const text = String(msg.content || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      const isMe = msg.sender_type === 'user' && msg.sender_user_id === state.user.id;
      const who = isMe ? '我' : (msg.sender_name || (msg.sender_type === 'agent' ? 'Agent' : '成员'));
      const snippet = text.length > 72 ? text.slice(0, 72) + '…' : text;
      const result = window.RefChip.insertQuote(input, {
        kind: 'content',
        key: `collab-message|${P.detail ? P.detail.id : ''}|${msg.id}`,
        typeLabel: '对话',
        label: `${who}：${snippet}`,
        title: `${who}：${text.slice(0, 300)}`,
      });
      if (result === 'exists') kbTip('这条对话已在输入框中引用');
      else if (result === 'inserted') kbTip('已引用对话');
    }

    /* 显示层兜底：同一个人 5 秒内发了两条一模一样的消息，只渲染一条。
       5 秒足够覆盖「Enter 连按 / 乐观回显+轮询各来一条」，又不会误伤正常的重复提问。 */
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
      const canQuote = Boolean(P.detail && P.detail.viewer && P.detail.viewer.can_send_chat);
      if (!P.messages.length) {
        box.innerHTML = '<div class="collab-chat-empty"><span>◈</span><b>项目对话还没开始</b><p>发一条消息，或点击下方头像 @ 项目成员 / Agent。</p></div>';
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
            <div class="collab-bubble-line">
              <div class="collab-bubble" style="--sender:${color}">${formatContent(m.content, m.mentions, m.sender_type === 'agent')}${attachmentCards(m)}</div>
              ${canQuote && String(m.content || '').trim() && window.RefChip ? window.RefChip.quoteButton({ attrs: `data-quote-msg="${esc2(m.id)}"`, title: '引用这条对话' }) : ''}
            </div>
          </div>
        </div>`;
      }).join('');
      if (P.waitingAgent) {
        box.innerHTML += `<div class="collab-msg agent">
          <div class="collab-msg-avatar" style="background:#2f7cf6">◈</div>
          <div class="collab-msg-body">
            <div class="collab-msg-who"><b>Agent</b><em>Agent</em><small>处理中</small></div>
            <div class="collab-bubble-line">
              <div class="collab-bubble" style="--sender:#2f7cf6">正在读项目台账和附件并思考，通常 30–90 秒，请稍候…</div>
            </div>
          </div>
        </div>`;
      }
      box.scrollTop = box.scrollHeight;
      box.querySelectorAll('[data-save-attach]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        b.disabled = true;
        try {
          await api('/collab/messages/' + b.dataset.saveAttach + '/attachments/save', { method: 'POST', body: { file_url: b.dataset.url, folder_id: P.docFolder || null } });
          kbTip(`已存入「${folderPathText(P.docFolder)}」，待核准`);
          b.textContent = '已存入';
          await refreshResources();
        } catch (err) { b.disabled = false; kbTip(err.message, 'err'); }
      }));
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

    /* ---------- 聊天附件（v113） ---------- */
    function pendingAttachments() {
      window.__collabPending = window.__collabPending || {};
      const id = P.detail ? P.detail.id : '';
      window.__collabPending[id] = window.__collabPending[id] || [];
      return window.__collabPending[id];
    }
    const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
    function renderAttachChips() {
      const box = q('#collabAttachChips');
      if (!box) return;
      const list = pendingAttachments();
      box.innerHTML = list.map((a, i) => `<span class="collab-attach-chip ${a.uploading ? 'loading' : ''}" title="${esc2(a.file_name)}">
          <i>${esc2((a.file_name.split('.').pop() || '').toUpperCase().slice(0, 4))}</i><b>${esc2(a.file_name)}</b><small>${a.uploading ? '上传中…' : sizeText(a.file_size)}</small>
          ${a.uploading ? '' : `<button data-attach-del="${i}" title="移除">×</button>`}</span>`).join('');
      box.querySelectorAll('[data-attach-del]').forEach((b) => b.addEventListener('click', () => {
        list.splice(Number(b.dataset.attachDel), 1);
        renderAttachChips();
      }));
    }
    function attachmentCards(m) {
      const list = Array.isArray(m.attachments) ? m.attachments : [];
      if (!list.length) return '';
      const canSave = Boolean(P.perms && P.perms.can_upload) && !String(m.id).startsWith('tmp-');
      return `<div class="collab-msg-files">${list.map((a) => `<div class="collab-msg-file">
          <i>${esc2((a.file_name.split('.').pop() || '').toUpperCase().slice(0, 4))}</i>
          <a href="${esc2(a.file_url)}" target="_blank" rel="noopener" title="打开 ${esc2(a.file_name)}">${esc2(a.file_name)}</a>
          <small>${sizeText(a.file_size)}</small>
          ${canSave ? `<button data-save-attach="${esc2(m.id)}" data-url="${esc2(a.file_url)}" title="存入项目文档（当前目录：${esc2(folderPathText(P.docFolder))}）">存入项目文档</button>` : ''}
        </div>`).join('')}</div>`;
    }

    function bindComposer() {
      const input = q('#collabInput');
      const sendBtn = q('#collabSendBtn');
      const pop = q('#collabMentionPop');
      const search = q('#collabMentionSearch');
      const list = q('#collabMentionList');
      const fileInput = q('#collabFileInput');
      if (input && input.getAttribute('contenteditable') === 'true' && window.RefChip) {
        window.RefChip.bindEditor(input);
      }
      q('#collabMsgs')?.addEventListener('click', (e) => {
        const btn = e.target.closest && e.target.closest('[data-quote-msg]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        quoteCollabMessage(btn.dataset.quoteMsg);
      });

      const renderMentionList = () => {
        const kw = String(search.value || '').trim().toLowerCase();
        const people = ((P.detail && P.detail.members) || []).map((m) => ({
          type: 'user', id: m.user_id, name: m.full_name, role: m.role, avatar: m.avatar, color: colorOf(m.full_name), self: m.user_id === state.user.id,
        }));
        const agents = P.detail?.viewer?.can_mention_agent ? ((P.detail && P.detail.agents) || []).map((a) => ({
          type: 'agent', id: a.agent_key, name: a.name, role: a.role, color: a.color, avatar: a.avatar, self: false,
        })) : [];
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
      window.__collabCloseMention = closeMentionPop;
      window.__collabInsertMention = insertMention;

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
      // 输入框的附件：先上传成聊天附件，发送时随消息一起发（不进项目文档）；资源池的“上传”按钮才进项目文档
      q('#collabUploadBtn')?.addEventListener('click', () => { P.uploadTarget = 'chat'; fileInput.click(); });
      renderAttachChips();
      fileInput.addEventListener('change', async () => {
        const files = [...fileInput.files];
        fileInput.value = '';
        const target = P.uploadTarget || 'docs';
        P.uploadTarget = '';
        if (!files.length || !P.detail) return;
        let n = 0;
        try {
          if (target === 'chat') {
            const list = pendingAttachments();
            for (const f of files) {
              if (f.size > 50 * 1024 * 1024) { kbTip(`${f.name} 超过 50MB，未添加`, 'err'); continue; }
              list.push({ file_name: f.name, file_url: '', file_size: f.size, uploading: true });
              renderAttachChips();
              const up = await uploadFile(f);
              const item = list.find((x) => x.uploading && x.file_name === f.name);
              Object.assign(item, { file_url: up.file_url, uploading: false });
              renderAttachChips();
            }
            q('#collabInput')?.focus();
            return;
          }
          for (const f of files) {
            const up = await uploadFile(f);
            await api('/collab/projects/' + P.detail.id + '/resources', { method: 'POST', body: {
              file_name: up.file_name, file_url: up.file_url, file_size: f.size, title: f.name, folder_id: P.docFolder || null,
            } });
            n += 1;
          }
          kbTip(`${n} 份资料已上传到「${folderPathText(P.docFolder)}」，等待项目负责人核准`);
          await refreshResources();
          await refreshProjects();
        } catch (err) {
          if (target === 'chat') { const list = pendingAttachments(); for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].uploading) list.splice(i, 1); renderAttachChips(); }
          kbTip(err.message, 'err');
        }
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
      if (P.busy || !P.detail || !P.detail.viewer?.can_send_chat) return;
      /* 页面重渲染会重建 P，busy 随之归零，而上一条请求还在飞；
         用窗口级锁挡住这种「同一句话发两遍」（Agent 要跑 30–70 秒，窗口期很长） */
      const lockKey = '__collabSending_' + P.detail.id;
      if (window[lockKey]) return;
      const input = q('#collabInput');
      const text = window.RefChip
        ? String(window.RefChip.text(input, { excludeChips: false }) || '').replace(/\u00A0/g, ' ').trim()
        : String(input.innerText || '').replace(/\u00A0/g, ' ').trim();
      const mentions = chipMentions();
      const pending = pendingAttachments();
      if (pending.some((a) => a.uploading)) { kbTip('附件还在上传，请稍候', 'err'); return; }
      const attachments = pending.filter((a) => a.file_url).map((a) => ({ file_name: a.file_name, file_url: a.file_url, file_size: a.file_size }));
      if (!text && !mentions.length && !attachments.length) return;
      P.busy = true;
      const btn = q('#collabSendBtn');
      btn.disabled = true;
      const askAgent = mentions.some((m) => m.type === 'agent');
      btn.textContent = askAgent ? 'Agent 思考中…' : '发送中';
      /* Agent 要跑模型 + 查台账，可能要 30–70 秒：先把用户这句话本地回显，再挂一个思考中占位 */
      if (text || attachments.length) {
        P.messages.push({
          id: 'tmp-' + Date.now(),
          sender_type: 'user',
          sender_user_id: state.user.id,
          sender_name: state.user.full_name || '我',
          content: text || `发送了 ${attachments.length} 个附件`,
          mentions,
          attachments,
          created_at: new Date().toISOString(),
        });
        P.waitingAgent = askAgent;
        renderMessages();
        if (window.RefChip) window.RefChip.clear(input); else input.innerHTML = '';
        closeMentionPopSafe();
      }
      try {
        pending.splice(0, pending.length);
        renderAttachChips();
        const d = await api('/collab/projects/' + P.detail.id + '/messages', { method: 'POST', body: { content: text, mentions, attachments } });
        const incoming = d.data.messages || [];
        P.messages = P.messages.filter((m) => !String(m.id).startsWith('tmp-'));
        const known = new Set(P.messages.map((m) => m.id));
        P.messages.push(...incoming.filter((m) => !known.has(m.id)));
        if (window.RefChip) window.RefChip.clear(input); else input.innerHTML = '';
        closeMentionPopSafe();
        renderMessages();
        if (d.data.artifact) await refreshResources();
        await refreshProjects();
      } catch (e) {
        if (attachments.length && !pending.length) { pending.push(...attachments); renderAttachChips(); }
        kbTip(e.message, 'err');
      }
      finally {
        window[lockKey] = false;
        P.busy = false;
        P.waitingAgent = false;
        btn.disabled = false;
        btn.textContent = '发送';
        input.focus();
        renderMessages();
      }
    }

    const closeMentionPopSafe = () => { if (window.__collabCloseMention) window.__collabCloseMention(); };

    /* 乐观回显的临时气泡一旦从服务端回来就撤掉它：
       服务端插入用户消息后要等 Agent 30–70 秒才返回，这期间 6 秒一轮的轮询已经把
       「真身」拉回来了；只按 id 去重的话，同一句话会同时显示成两条（实测差 2 秒）。 */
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
      if (window.__collabPoll) clearInterval(window.__collabPoll);
      window.__collabPoll = setInterval(async () => {
        if (!P.detail) return;
        const id = P.detail.id;
        P.pollTick += 1;
        try {
          const last = P.messages[P.messages.length - 1];
          const qs = last ? '?after=' + encodeURIComponent(last.created_at) : '';
          const d = await api('/collab/projects/' + id + '/messages' + qs);
          if (!P.detail || P.detail.id !== id) return;
          const known = new Set(P.messages.map((m) => m.id));
          const incoming = (d.data || []).filter((m) => !known.has(m.id));
          if (incoming.length) {
            P.messages.push(...incoming);
            P.messages = dropEchoedTemps(P.messages);
            renderMessages();
          }
          if (P.pollTick % 3 === 0) await refreshResources(true);
          if (P.pollTick % 5 === 0) await refreshProjects(true);
        } catch (e) { /* 轮询失败时静默，下一轮重试 */ }
      }, 6000);
    }

    async function refreshProjects(silent) {
      try {
        const d = await api('/collab/projects');
        P.projects = d.data || [];
        renderList();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    async function refreshResources(silent) {
      if (!P.detail) return;
      try {
        const d = await api('/collab/projects/' + P.detail.id + '/resources');
        P.resources = d.data || [];
        if (Array.isArray(d.folders)) P.folders = d.folders;
        P.perms = { ...P.perms, ...(d.permissions || {}) };
        renderResources();
      } catch (e) { if (!silent) kbTip(e.message, 'err'); }
    }

    async function openProjectInfoEditor() {
      const d = P.detail;
      if (!d || !d.viewer || !d.viewer.can_edit_project) {
        kbTip('当前账号无编辑项目信息权限', 'err');
        return;
      }
      let tracks;
      try { tracks = await loadTracks(); } catch (e) { kbTip(e.message, 'err'); return; }
      const money = (v) => (v == null || v === '' ? '' : String(Number(v) / 10000));
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" style="max-width:720px">
        <h3>编辑项目情况</h3>
        <div class="hint" style="margin-bottom:12px">${esc2(d.company_short || d.company_name || '未关联客户')}${d.pm_name ? ' · 负责人 ' + esc2(d.pm_name) : ''}</div>
        <div class="form-grid">
          <div class="full"><label class="hint">项目名称</label><input id="cpeName" maxlength="60" value="${esc2(shortNameOf(d))}" placeholder="例如：2027 某集团主数据治理项目" /></div>
          <div style="display:none"><label class="hint">轮次</label><input id="cpeRound" list="cpeRoundOptions" value="${esc2(d.round || '')}" placeholder="例如：Pre-A轮" />
            <datalist id="cpeRoundOptions">${['种子轮', '天使轮', 'Pre-A轮', 'A轮', 'A+轮', 'B轮', 'B+轮', 'C轮', '战略轮'].map((x) => `<option value="${x}"></option>`).join('')}</datalist></div>
          <div style="display:none"><label class="hint">本轮投前估值（万元）</label><input id="cpePreMoney" type="number" min="0" step="0.01" value="${esc2(money(d.pre_money_valuation))}" /></div>
          <div style="display:none"><label class="hint">本轮融资金额（万元）</label><input id="cpeFinancing" type="number" min="0" step="0.01" value="${esc2(money(d.financing_amount))}" /></div>
          <div class="full"><label class="hint">行业赛道（三级）</label>${trackSelects('cpe', { l1: d.track_l1, l2: d.track_l2, l3: d.track_l3 }, tracks, mask)}</div>
        </div>
        <div class="err" id="cpeErr"></div>
        <div class="form-actions">
          <button class="btn subtle" id="cpeCancel" type="button">取消</button>
          <button class="btn" id="cpeSave" type="button">保存</button>
        </div>
      </div>`;
      document.body.appendChild(mask);
      bindTrackChain(mask, 'cpe');
      const close = () => mask.remove();
      mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
      mask.querySelector('#cpeCancel').addEventListener('click', close);
      mask.querySelector('#cpeSave').addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const err = mask.querySelector('#cpeErr');
        err.textContent = '';
        const name = mask.querySelector('#cpeName').value.trim();
        if (!name) { err.textContent = '项目名称必填'; return; }
        const round = mask.querySelector('#cpeRound').value.trim();
        const fullName = round && !name.endsWith(' ' + round) ? `${name} ${round}` : name;
        btn.disabled = true;
        btn.textContent = '保存中…';
        try {
          await api('/collab/projects/' + d.id, {
            method: 'PATCH',
            body: {
              name: fullName,
              round: round || null,
              pre_money_valuation: mask.querySelector('#cpePreMoney').value ? Math.round(Number(mask.querySelector('#cpePreMoney').value) * 10000) : null,
              financing_amount: mask.querySelector('#cpeFinancing').value ? Math.round(Number(mask.querySelector('#cpeFinancing').value) * 10000) : null,
              track_l1: mask.querySelector('.cpe-l1').value || null,
              track_l2: mask.querySelector('.cpe-l2').value || null,
              track_l3: mask.querySelector('.cpe-l3').value || null,
            },
          });
          close();
          kbTip('项目情况已更新');
          await openProject(d.id);
        } catch (saveErr) {
          btn.disabled = false;
          btn.textContent = '保存';
          err.textContent = saveErr.message;
        }
      });
    }

    function openProjectFlowModal(action) {
      const d = P.detail;
      if (!d) return;
      const stage = d.stage || '合同前';
      const isPost = !QY_FLOW[stage];
      const flows = {
        ...QY_FLOW,
        '储备': { next: '尽调', vote: '立项投票', weekly: '立项', sub: '待立项', desc: '先向基金投委发起立项投票；投票通过后才进入尽调，未通过则停留在「待立项」。' },
        '尽调': { next: '协议', vote: '投决投票', weekly: '投决', sub: '待投决', desc: '先向基金投委发起投决投票；投票通过后才进入协议，未通过则停留在「待投决」。' },
        '协议': { next: '投后', vote: '', weekly: '投后汇报', desc: '协议项目将进入投后阶段，并自动撰写一条下次周会汇报内容。' },
      };
      const flow = isPost ? null : flows[stage];
      const gateVote = flow && flow.vote && d.stage_vote && d.stage_vote.vote_type === flow.vote ? d.stage_vote : null;
      const gateBlocked = Boolean(gateVote && ['pending', 'rejected'].includes(gateVote.status));
      const gateMessage = gateVote
        ? (gateVote.status === 'pending' ? `「${flow.vote}」已发起，正在等待投委表决，不能重复提交。` : `上一轮「${flow.vote}」未通过，项目停留在「${flow.sub}」；请先在投票页关闭该投票后再重新发起。`)
        : '';
      const isTerminate = action === 'terminate';
      const owner = d.entry_by_name || d.created_by_name || '项目发起人';
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal pt-flow-modal">
        <h3>${isTerminate ? '终止项目' : '推进项目'}</h3>
        <div class="pt-flow-project"><b>${esc2(d.name)}</b><span>${esc2(d.company_name || '')} · 当前阶段 ${esc2(stage)}</span></div>
        ${isTerminate ? `
          <div class="pt-flow-tip">终止后项目移入「已终结」，项目历史资料全部保留。</div>
          <label class="hint">终止原因（可选）</label>
          <textarea id="ptTerminateReason" class="pt-flow-reason" placeholder="例如：客户需求取消 / 合同终止"></textarea>
        ` : flow ? `
          <div class="pt-flow-stage"><span>${esc2(stage)}${d.stage_substate ? ` · ${esc2(d.stage_substate)}` : ''}</span><i>→</i><b>${esc2(flow.vote ? `${flow.next}（${flow.vote}通过后）` : flow.next)}</b></div>
          <div class="pt-flow-tip">${esc2(gateMessage || flow.desc)}</div>
          <div class="pt-flow-list">
            <div><span>预期阶段</span><b>${esc2(flow.vote ? `${flow.next}（投票通过后）` : flow.next)}</b></div>
            ${flow.weekly ? `<div><span>自动动作</span><b>${flow.vote ? `创建${esc2(flow.vote)} · 加入${esc2(flow.weekly)}周会` : `加入${esc2(flow.weekly)}周会`}</b></div>
            <div><span>周会归属</span><b>${esc2(owner)}</b></div>` : ''}
          </div>` : `
          <div class="pt-flow-tip">项目已完成，收款完全后系统会自动转为「已终结」。如需提前结束，可使用「终止」。</div>
          <div class="pt-flow-list"><div><span>当前阶段</span><b>${esc2(stage)}</b></div></div>`}
        <div class="err" id="ptFlowErr"></div>
        <div class="form-actions">
          <button class="btn subtle" id="ptFlowCancel">${flow || isTerminate ? '取消' : '关闭'}</button>
          ${gateBlocked ? `<button class="btn subtle" id="ptFlowVote">前往投票页</button>` : ''}
          ${flow || isTerminate ? `<button class="btn ${isTerminate ? 'danger' : ''}" id="ptFlowConfirm" ${gateBlocked ? 'disabled' : ''}>${isTerminate ? '确认终止' : (flow.vote ? `发起${esc2(flow.vote)}` : '确认推进')}</button>` : ''}
        </div>
      </div>`;
      document.body.appendChild(mask);
      const close = () => mask.remove();
      mask.querySelector('#ptFlowCancel').addEventListener('click', close);
      mask.querySelector('#ptFlowVote')?.addEventListener('click', () => {
        close();
        state.page = 'collab-poll';
        history.replaceState(null, '', '#collab-poll');
        renderApp();
      });
      mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
      mask.querySelector('#ptFlowConfirm')?.addEventListener('click', async () => {
        const btn = mask.querySelector('#ptFlowConfirm');
        const err = mask.querySelector('#ptFlowErr');
        err.textContent = '';
        btn.disabled = true;
        btn.textContent = '处理中…';
        try {
          const body = isTerminate ? { reason: mask.querySelector('#ptTerminateReason').value } : {};
          const res = await api('/collab/projects/' + d.id + '/' + (isTerminate ? 'terminate' : 'advance'), {
            method: 'POST', body,
          });
          close();
          P.tab = res.data.tab;
          state.collabTab = P.tab;
          if (isTerminate) kbTip('项目已终止，已移入「已终结」');
          else if (res.data.vote) kbTip(`${res.data.vote.vote_type}已发起并推送投委，项目保持在「${res.data.stage}${res.data.stage_substate ? ' · ' + res.data.stage_substate : ''}」；投票通过后自动进入「${flow.next}」`);
          else kbTip(`项目已推进至「${res.data.stage}」`);
          await loadProjects(res.data.id);
        } catch (e) {
          btn.disabled = false;
          btn.textContent = isTerminate ? '确认终止' : (flow && flow.vote ? `发起${flow.vote}` : '确认推进');
          err.textContent = e.message;
        }
      });
    }

    function renderResources() {
      const right = q('#collabRight');
      if (!right || !P.detail) return;
      const project = P.detail;
      const canManageKb = Boolean(P.detail.viewer && P.detail.viewer.can_manual_match);
      const plusIcon = globalIconSvg('attach');
      const matchIcon = globalIconSvg('search');
      /* 重新匹配用环形箭头，走 inline SVG（OA_LIST_ICONS 里没有 refresh） */
      const rematchIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.2 10a6.2 6.2 0 1 1-1.9-4.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M16.4 3.6v3.9h-3.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const groups = [
        { key: 'kb', title: '知识库文档', desc: '知识管家自动推荐', color: '#2f7cf6', icon: '◈', items: P.resources.filter((r) => r.layer === 'kb') },
        { key: 'docs', title: '项目文档', desc: '按目录管理；新上传的文件标“待核准”，核准后才作为 Agent 回答依据', color: '#16a085', icon: '▤', items: P.resources.filter((r) => r.layer === 'upload' || (r.layer === 'project' && r.status === 'approved')) },
        { key: 'artifact', title: '产物文件', desc: '本项目 Agent 生产', color: '#7c5cff', icon: '✦', items: P.resources.filter((r) => r.layer === 'artifact') },
      ];
      const resHead = right.querySelector('.collab-res-head');
      if (resHead && resHead.querySelector('span')) resHead.querySelector('span').textContent = P.resources.length;
      const memories = P.detail.related_memories || [];
      const memoryViewer = P.detail.memory_viewer || {};
      const memoryHtml = (pool) => window.RelatedMemories.html({
        items: memories.filter((m) => m.pool === pool),
        viewer: memoryViewer,
        pool,
      });
      right.innerHTML = `<div class="collab-res-head"><div><h3>资源池</h3><p>项目资料与 Agent 产物</p></div><span>${P.resources.length}</span></div>
        <div class="collab-res-scroll">
          ${groups.map((g) => `<section class="collab-res-group">
            <div class="collab-res-group-head"><span style="background:${g.color}"></span><b>${g.title}</b><em>${g.items.length}</em>
              ${g.key === 'kb' && canManageKb ? `<button class="collab-res-group-btn match" data-gact="search" type="button" id="collabKbMatch" title="手动匹配知识库文档">${matchIcon}手动匹配</button>` : ''}
              ${g.key === 'kb' && canManageKb ? `<button class="collab-res-group-btn" data-gact="search" type="button" id="collabKbRematch" title="按当前行业与赛道重新算一遍推荐，手动匹配的条目会保留">${rematchIcon}重新匹配</button>` : ''}
              ${g.key === 'docs' && P.perms.can_upload ? `<button class="collab-res-group-btn" type="button" data-new-folder title="在当前目录下新建文件夹">＋文件夹</button>` : ''}
              ${g.key === 'docs' && P.perms.can_upload ? `<button class="collab-res-group-btn" data-gact="attach" type="button" data-batch-upload title="上传到当前目录">${plusIcon}上传</button>` : ''}
            </div>
            <div class="collab-res-group-desc">${g.desc}</div>
            ${g.key === 'docs' ? docsBrowser(g, project) : (g.items.length ? g.items.map((r) => resourceRow(r, g, project)).join('') : '<div class="collab-res-empty">暂无文件</div>')}
            ${memoryHtml(g.key === 'docs' ? 'project' : g.key)}
          </section>`).join('')}
        </div>`;
      right.querySelectorAll('[data-rel-mem]').forEach((el) => window.RelatedMemories.mount(el, {
        apiPath: '/collab/projects/' + project.id + '/memories',
        pool: el.dataset.pool,
        items: memories,
        viewer: memoryViewer,
      }));
      right.querySelectorAll('[data-res-approve]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api('/collab/resources/' + b.dataset.resApprove + '/approve', { method: 'POST' });
          kbTip('已核准，Agent 回答时会引用这份资料');
          await refreshResources();
          await refreshProjects();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      right.querySelectorAll('[data-res-reject]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        try {
          await api('/collab/resources/' + b.dataset.resReject + '/reject', { method: 'POST' });
          kbTip('已驳回');
          await refreshResources();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      right.querySelectorAll('[data-res-more]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = P.resources.find((x) => x.id === b.dataset.resMore);
        const g = groups.find((x) => x.items.some((y) => y.id === b.dataset.resMore));
        if (r) openResourceMenu(b, r, g || {});
      }));
      if (window.FileStandard) {
        window.FileStandard.bind(right, {
          onOpen: (id) => {
            const r = P.resources.find((x) => x.id === id);
            if (r) openResourceViewer(r, groups.find((g) => g.items.some((x) => x.id === r.id)) || {});
          },
          onAction: (act, id) => {
            if (act === 'quote') quoteCollabFile(id);
          },
        });
      }
      right.querySelectorAll('[data-batch-upload]').forEach((b) => b.addEventListener('click', () => { P.uploadTarget = 'docs'; q('#collabFileInput')?.click(); }));
      right.querySelectorAll('[data-folder-open]').forEach((b) => b.addEventListener('click', (e) => {
        if (e.target.closest('[data-folder-act]')) return;
        P.docFolder = b.dataset.folderOpen || null;
        renderResources();
      }));
      right.querySelectorAll('[data-folder-act]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const f = (P.folders || []).find((x) => x.id === b.dataset.fid);
        if (!f) return;
        try {
          if (b.dataset.folderAct === 'rename') {
            const name = prompt('文件夹新名称', f.name);
            if (!name || name.trim() === f.name) return;
            await api('/collab/folders/' + f.id, { method: 'PATCH', body: { name: name.trim() } });
          } else if (b.dataset.folderAct === 'delete') {
            if (!confirm(`删除文件夹「${f.name}」？只能删除空文件夹。`)) return;
            await api('/collab/folders/' + f.id, { method: 'DELETE' });
          }
          await refreshResources();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      right.querySelector('[data-new-folder]')?.addEventListener('click', async () => {
        const name = prompt(`在「${folderPathText(P.docFolder)}」下新建文件夹，名称：`, '');
        if (!name || !name.trim()) return;
        try {
          const r = await api('/collab/projects/' + P.detail.id + '/folders', { method: 'POST', body: { name: name.trim(), parent_id: P.docFolder || null } });
          kbTip('已新建文件夹');
          P.docFolder = (r.data && r.data.id) || P.docFolder;
          await refreshResources();
        } catch (err) { kbTip(err.message, 'err'); }
      });
      right.querySelectorAll('[data-res-move]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        openMoveMenu(b, b.dataset.resMove);
      }));
      right.querySelector('#collabKbMatch')?.addEventListener('click', () => {
        CollabDocTools.openKbMatch({
          listUrl: '/collab/projects/' + P.detail.id + '/kb-docs',
          saveUrl: '/collab/projects/' + P.detail.id + '/kb-docs',
          onSaved: async () => { await refreshResources(); await refreshProjects(); },
        });
      });
      /* 重新匹配：只清「自动推荐」的行，手动匹配的保留 —— 机器不能覆盖人做过的判断 */
      right.querySelector('#collabKbRematch')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        const original = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = '匹配中…';
        try {
          const res = await api('/collab/projects/' + P.detail.id + '/kb-docs/rematch', { method: 'POST' });
          const d = (res && res.data) || res || {};
          if (!d.added) {
            kbTip('已重新匹配：当前行业暂无达标的知识库文档，建议用「手动匹配」补', 'err');
          } else {
            kbTip(`已重新匹配：新增 ${d.added} 篇，移除 ${d.removed || 0} 篇`);
          }
          await refreshResources();
          await refreshProjects();
        } catch (err) {
          kbTip(err.message, 'err');
          btn.innerHTML = original;
          btn.disabled = false;
        }
      });

    }

    function openResourceViewer(r, group, extra) {
      const host = q('#collabMsgs');
      if (!host) return;
      const isKb = Boolean(r.kb_path);
      const canDownload = Boolean(((P.detail?.viewer?.resources || {})[group.key] || {}).download);
      const canPrint = Boolean(((P.detail?.viewer?.resources || {})[group.key] || {}).print);
      window.FileStandard.preview({
        host,
        title: r.title || r.file_name || '文档',
        subtitle: (group.title || '资源池') + (r.kb_path ? ' · 公共知识库' : ' · 可选中文本、表格或图片后引用'),
        resource: r,
        fileUrl: r.file_url || (r.kb_path ? '/api/kb/file?path=' + encodeURIComponent(r.kb_path) : ''),
        sourceRef: r.kb_path ? '知识库：' + r.kb_path : (r.file_url || ''),
        agents: (P.detail.agents || []),
        insertMention: window.__collabInsertMention,
        inputSelector: '#collabInput',
        quoteEnabled: true,
        showShot: true,
        showFocus: true,
        showDownload: canDownload,
        showPrint: canPrint,
        autoPrint: Boolean(extra && extra.autoPrint),
        onDownload: () => downloadResource(r),
        onClose: renderMessages,
        load: async () => {
          const d = isKb
            ? await api('/kb/preview?path=' + encodeURIComponent(r.kb_path))
            : await api('/collab/resources/' + r.id + '/preview');
          return d.data;
        },
      });
    }

    async function downloadResource(r) {
      try {
        const res = await fetch('/api/collab/resources/' + encodeURIComponent(r.id) + '/download', {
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
        await api('/collab/resources/' + encodeURIComponent(r.id), { method: 'DELETE' });
        kbTip(isKb ? '已从资源池移除，知识库源文档未改动' : '文档已删除');
        await refreshResources();
        await refreshProjects();
      } catch (err) { kbTip(err.message, 'err'); }
    }

    async function archiveResource(r, target) {
      try {
        await api('/collab/resources/' + encodeURIComponent(r.id) + (target === 'kb' ? '/archive-kb' : '/archive-project'), { method: 'POST' });
        kbTip(target === 'kb' ? '已归档到知识库' : '已归档到项目文档');
        await refreshResources();
        await refreshProjects();
      } catch (err) { kbTip(err.message, 'err'); }
    }

    function openResourceMenu(anchor, r, group) {
      const perms = (P.detail?.viewer?.resources || {})[group.key] || {};
      const items = [];
      if (group.key === 'kb') {
        if (perms.view_in_kb) items.push({ icon: '◈', label: '在知识库查看', action: () => openKnowledge(r.kb_path) });
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.unmatch) items.push({ icon: '⊖', label: '解除匹配', danger: true, hint: '从资源池移除，知识库源文档保留', action: () => deleteResource(r, group) });
      } else if (group.key === 'project') {
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.delete) items.push({ icon: '×', label: '删除', danger: true, action: () => deleteResource(r, group) });
      } else {
        if (perms.download) items.push({ icon: '↓', label: '下载', action: () => downloadResource(r) });
        if (perms.print) items.push({ label: '打印', action: () => openResourceViewer(r, group, { autoPrint: true }) });
        if (perms.archive_project) items.push({ icon: '⇥', label: '归档到项目', action: () => archiveResource(r, 'project') });
        if (perms.archive_kb) items.push({ icon: '◈', label: '归档到知识库', action: () => archiveResource(r, 'kb') });
        if (perms.delete) items.push({ icon: '×', label: '删除', danger: true, action: () => deleteResource(r, group) });
      }
      CollabDocTools.openActionMenu(anchor, items);
    }

    function quoteCollabFile(id) {
      const r = P.resources.find((x) => String(x.id) === String(id));
      const input = q('#collabInput');
      if (!r || !input || !window.RefChip) return;
      const name = CollabDocTools.resourceDisplayName(r);
      const result = window.RefChip.insertQuote(input, {
        kind: 'file',
        key: 'collab-resource|' + r.id,
        typeLabel: '文件',
        label: `《${name}》`,
        title: r.title || r.file_name || name,
      });
      if (result === 'exists') kbTip('这个文件已在输入框中引用');
      else if (result === 'inserted') kbTip('已引用文件：' + name);
    }

    /* ---------- 项目文档目录浏览（v112） ---------- */
    function folderChain(id) {
      const byId = Object.fromEntries((P.folders || []).map((f) => [f.id, f]));
      const chain = [];
      let cur = id ? byId[id] : null;
      while (cur && chain.length < 20) { chain.unshift(cur); cur = cur.parent_id ? byId[cur.parent_id] : null; }
      return chain;
    }
    function folderPathText(id) {
      return ['项目文档', ...folderChain(id).map((f) => f.name)].join(' / ');
    }
    function docsBrowser(g, project) {
      const folders = P.folders || [];
      if (P.docFolder && !folders.some((f) => f.id === P.docFolder)) P.docFolder = null;
      const cur = P.docFolder || null;
      const children = folders.filter((f) => (f.parent_id || null) === cur).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, 'zh-CN'));
      const files = g.items.filter((r) => (r.folder_id || null) === cur);
      // 子目录里（含下级）的文件数
      const kids = {};
      folders.forEach((f) => { (kids[f.parent_id || ''] = kids[f.parent_id || ''] || []).push(f.id); });
      const countIn = (id) => g.items.filter((r) => r.folder_id === id).length + (kids[id] || []).reduce((n, k) => n + countIn(k), 0);
      const chain = folderChain(cur);
      const crumbs = [`<a data-folder-open="">项目文档</a>`, ...chain.map((f, i) => (i === chain.length - 1 ? `<b>${esc2(f.name)}</b>` : `<a data-folder-open="${esc2(f.id)}">${esc2(f.name)}</a>`))].join('<i>›</i>');
      const folderIcon = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5a1.5 1.5 0 0 1 1.5-1.5h3.6l1.6 1.8h6.8a1.5 1.5 0 0 1 1.5 1.5v7.7a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5z" fill="#5b9cf6"/></svg>';
      const canEdit = Boolean(P.perms.can_upload);
      return `<div class="collab-docs">
        <div class="collab-docs-crumb">${cur ? `<a data-folder-open="${esc2(chain.length > 1 ? chain[chain.length - 2].id : '')}" class="collab-docs-back" title="返回上一级">‹</a>` : ''}${crumbs}</div>
        ${children.map((f) => `<div class="collab-folder-row" data-folder-open="${esc2(f.id)}" title="${esc2(f.name)}">
            <span class="collab-folder-ico">${folderIcon}</span><span class="collab-folder-name">${esc2(f.name)}</span>
            <em>${countIn(f.id) || ''}</em>
            ${canEdit && !f.is_default ? `<button class="collab-folder-act" data-folder-act="rename" data-fid="${esc2(f.id)}" title="重命名">✎</button><button class="collab-folder-act" data-folder-act="delete" data-fid="${esc2(f.id)}" title="删除空文件夹">×</button>` : ''}
          </div>`).join('')}
        ${files.map((r) => docRow(r, project)).join('')}
        ${!children.length && !files.length ? `<div class="collab-res-empty">空文件夹${canEdit ? '，可点上方“上传”或“＋文件夹”' : ''}</div>` : ''}
      </div>`;
    }
    function docRow(r, project) {
      const group = { key: r.layer === 'project' ? 'project' : 'upload', title: '项目文档' };
      const html = resourceRow(r, group, project);
      const tag = r.layer === 'upload' ? `<span class="collab-doc-tag ${r.status === 'rejected' ? 'bad' : ''}">${r.status === 'rejected' ? '已驳回' : '待核准'}</span>` : '';
      const move = P.perms.can_upload ? `<button class="collab-folder-act" data-res-move="${esc2(r.id)}" title="移动到其他目录">⇄</button>` : '';
      return `<div class="collab-doc-wrap">${html}${tag}${move}</div>`;
    }
    function openMoveMenu(anchor, resId) {
      document.querySelectorAll('.collab-move-pop').forEach((x) => x.remove());
      const pop = document.createElement('div');
      pop.className = 'collab-move-pop';
      const rows = [{ id: '', label: '项目文档（根目录）', depth: 0 }];
      const walk = (pid, depth) => (P.folders || []).filter((f) => (f.parent_id || null) === pid)
        .sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, 'zh-CN'))
        .forEach((f) => { rows.push({ id: f.id, label: f.name, depth }); walk(f.id, depth + 1); });
      walk(null, 1);
      pop.innerHTML = `<div class="collab-move-title">移动到</div>${rows.map((r) => `<button data-to="${esc2(r.id)}" style="padding-left:${10 + r.depth * 14}px">${esc2(r.label)}</button>`).join('')}`;
      document.body.appendChild(pop);
      const rect = anchor.getBoundingClientRect();
      pop.style.top = Math.min(rect.bottom + 4, window.innerHeight - 320) + 'px';
      pop.style.left = Math.max(8, rect.right - 240) + 'px';
      pop.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', async () => {
        pop.remove();
        try {
          await api('/collab/resources/' + resId + '/folder', { method: 'PATCH', body: { folder_id: b.dataset.to || null } });
          kbTip('已移动');
          await refreshResources();
        } catch (err) { kbTip(err.message, 'err'); }
      }));
      setTimeout(() => document.addEventListener('click', function close(e) {
        if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener('click', close); }
      }), 0);
    }

    function resourceRow(r, group, project) {
      const name = CollabDocTools.resourceDisplayName(r);
      const perms = (P.detail?.viewer?.resources || {})[group.key] || {};
      const hasMenu = group.key === 'kb'
        ? Boolean(perms.view_in_kb || perms.download || perms.unmatch)
        : Boolean(perms.download || perms.delete || perms.archive_project || perms.archive_kb);
      const actions = [];
      if (P.detail && P.detail.viewer && P.detail.viewer.can_send_chat) {
        actions.push({ key: 'quote', title: '引用到对话' });
      }
      if (hasMenu) actions.push({ key: 'more', title: '更多操作', attrs: `data-res-more="${esc2(r.id)}"` });
      return window.FileStandard.row({
        id: r.id,
        name,
        title: r.title || r.file_name || name,
        iconName: r.file_name || r.file_url || r.kb_path || r.title,
        actions,
      });
    }

    function openKnowledge(pathStr) {
      if (!pathStr) return;
      state.kb = state.kb || {};
      state.kb.deepPath = pathStr;
      state.page = 'knowledge';
      history.replaceState(null, '', '#knowledge');
      renderApp();
    }

    q('#collabNew')?.addEventListener('click', () => {
      openProjectModal(null, null, {
        collab: true,
        onCreated: async (p) => {
          P.tab = TAB_KEYS.includes(p.tab) ? p.tab : DEFAULT_TAB;
          state.collabTab = P.tab;
          await loadProjects(p.id);
        },
      });
    });
    q('#collabSearch')?.addEventListener('input', renderList);
    q('#collabTabSelect')?.addEventListener('change', (e) => setTab(e.target.value));

    loadAgentCatalog();
    loadProjects(P.activeId, Boolean(jumpId));
  }

  window.renderCollabProject = pageCollabPub;
})();
