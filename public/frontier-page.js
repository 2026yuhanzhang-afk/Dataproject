(function () {
  const CATS = [
    { key: 'startup', label: '新创业项目', icon: '◇', desc: '新公司、新团队与早期项目', tone: 'violet', color: '#7b61ff' },
    { key: 'funding', label: '融资事件', icon: '↗', desc: '融资轮次与资本动向', tone: 'green', color: '#148a5b' },
    { key: 'ipo', label: 'IPO / 上市', icon: '◎', desc: '上市、过会与退出', tone: 'amber', color: '#c9780c' },
    { key: 'breakthrough', label: '前沿突破', icon: '✦', desc: '技术突破与产品进展', tone: 'blue', color: '#1a5fb4' },
    { key: 'policy', label: '政策与行业', icon: '▤', desc: '政策、监管与产业风向', tone: 'slate', color: '#65748b' },
  ];
  const TYPE_LABELS = { website: '网站', rss: 'RSS', wechat: '公众号' };
  const TRIGGER_LABELS = { manual: '手动扫描', schedule: '每日任务', startup: '启动补扫' };
  const F = window.__frontierState || (window.__frontierState = { q: '', field: '', days: 14, expanded: {} });
  const FS = window.__frontierSettingsState || (window.__frontierSettingsState = { tab: 'follow', srcQ: '', srcType: '', logQ: '', logStatus: '' });

  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const api = (path, opts) => window.api(path, opts);
  const head = (title, desc, actions) => (typeof window.pageHead === 'function' ? window.pageHead(title, desc, actions || '') : `<div class="topbar"><div><h2>${esc(title)}</h2><div class="desc">${esc(desc)}</div></div><div class="actions">${actions || ''}</div></div>`);
  const go = (page) => {
    if (typeof window.renderApp !== 'function') return;
    const st = window.state || null;
    if (st) st.page = page;
    try { history.replaceState(null, '', '#' + page); } catch (_) {}
    window.renderApp();
  };

  function toast(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    const el = document.createElement('div');
    el.className = 'fr-toast ' + (kind === 'err' ? 'err' : 'ok');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function dt(v, short) {
    if (!v) return '—';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return '—';
    const base = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return short ? base.slice(0, 5) : base;
  }
  function nextScanText() {
    const now = new Date();
    const t = new Date(now);
    t.setHours(5, 0, 0, 0);
    if (now >= t) t.setDate(t.getDate() + 1);
    return `${pad(t.getMonth() + 1)}-${pad(t.getDate())} 05:00`;
  }
  function fmtDuration(start, end) {
    if (!start || !end) return '—';
    const ms = new Date(end).getTime() - new Date(start).getTime();
    if (!Number.isFinite(ms) || ms < 0) return '—';
    if (ms < 1000) return '<1s';
    if (ms < 60000) return `${Math.round(ms / 1000)}s`;
    return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
  }
  function statusTag(status) {
    const map = {
      success: ['正常', 'ok'],
      failed: ['失败', 'danger'],
      running: ['扫描中', 'warn'],
    };
    const x = map[status] || ['待执行', 'muted'];
    return `<span class="tag ${x[1]}">${x[0]}</span>`;
  }
  function statusText(status) {
    return ({ success: '正常', failed: '失败', running: '扫描中' })[status] || '待执行';
  }
  function sourceStatus(s) {
    if (!s.enabled) return '<span class="tag muted">已停用</span>';
    if (s.last_status === 'ok') return '<span class="tag ok">正常</span>';
    if (s.last_status === 'pending_auth') return '<span class="tag warn">待授权</span>';
    if (s.last_status === 'error') return `<span class="tag danger" title="${esc(s.last_error || '')}">异常</span>`;
    return '<span class="tag muted">未扫描</span>';
  }
  function safeUrl(url) {
    return /^https?:\/\/\S+/i.test(String(url || '')) ? String(url) : '#';
  }

  function fieldOptions(data) {
    const base = ['人工智能', '量子科技', '光电半导体', '新能源', '生物医药', '新材料', '航空航天', '脑机接口', '资本市场', '创业项目', '政策与行业'];
    return [...new Set([...base, ...((data && data.fields) || [])])];
  }

  /* ============================================================ 前沿跟踪页 */
  async function renderFrontierPage(root) {
    root.innerHTML = head('前沿跟踪', '一级市场动态雷达 · 每日 05:00 由前沿追踪 Agent 自动扫描',
      '<button class="btn ghost sm" id="frRefresh">刷新</button>');
    const body = document.createElement('div');
    body.className = 'page-body frontier-page';
    root.appendChild(body);
    let current = null;

    const load = async () => {
      body.innerHTML = '<div class="card fr-loading"><span class="fr-spin"></span>前沿追踪 Agent 正在整理情报…</div>';
      try {
        const params = new URLSearchParams({ days: String(F.days || 14), q: F.q || '', field: F.field || '' });
        const res = await api('/frontier/overview?' + params.toString());
        current = res.data || {};
        paint(current);
      } catch (err) {
        body.innerHTML = `<div class="card"><div class="empty">${esc(err.message)}</div></div>`;
      }
    };

    const paint = (data) => {
      const stats = data.stats || {};
      const items = data.items || [];
      const groups = data.groups || {};
      const last = data.last_run || null;
      const fields = data.fields || [];
      const lastText = last ? `最近扫描 ${dt(last.finished_at || last.started_at)} · 新增 ${last.new_count || 0} 条` : '尚未执行首次扫描';
      const fieldChips = [
        `<button class="fr-chip ${!F.field ? 'active' : ''}" data-fr-field="">全部领域</button>`,
        ...fields.map((f) => `<button class="fr-chip ${F.field === f ? 'active' : ''}" data-fr-field="${esc(f)}">${esc(f)}</button>`),
      ].join('');
      const catCards = CATS.map((c) => {
        const list = groups[c.key] || [];
        const expanded = Boolean(F.expanded[c.key]);
        const visible = expanded ? list : list.slice(0, 6);
        const more = list.length > visible.length;
        const lines = visible.length
          ? visible.map((item) => `
              <a class="fr-line" href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer" title="${esc(item.title)}">
                <span class="fr-line-dot"></span>
                <span class="fr-line-title">${esc(item.title)}</span>
                <span class="fr-line-meta">${esc(item.source_name || '未知来源')}<i>·</i>${dt(item.published_at, true)}</span>
              </a>`).join('')
          : '<div class="fr-empty">本轮暂无新增，等待下一次扫描</div>';
        return `
          <section class="fr-sec fr-sec--${c.key}" style="--tone:${c.color}">
            <div class="fr-sec-head">
              <div class="fr-sec-title">
                <span class="fr-sec-icon">${window.uiNavIcon ? window.uiNavIcon(c.icon, 'secondary', { size: 18 }) : c.icon}</span>
                <div><h3>${c.label}</h3><p>${c.desc}</p></div>
              </div>
              <span class="fr-sec-count">${list.length}</span>
            </div>
            <div class="fr-lines">${lines}</div>
            ${more ? `<button class="fr-more" data-fr-expand="${c.key}">${expanded ? '收起' : `展开全部 ${list.length} 条`}</button>` : ''}
          </section>`;
      }).join('');

      body.innerHTML = `
        <section class="fr-hero">
          <div class="fr-hero-main">
            <div class="fr-hero-title">今日情报雷达</div>
            <div class="fr-hero-number">${stats.today || 0}<span>条今日新增</span></div>
            <div class="fr-hero-note">${esc(lastText)} · 下次自动扫描 ${nextScanText()}</div>
            <div class="fr-orbit"><i></i><i></i><i></i></div>
          </div>
          <div class="fr-hero-side">
            <div class="fr-agent-line"><span class="fr-agent-dot"></span> 前沿追踪Agent 运行中 <b>每日 05:00</b></div>
            <div class="fr-stat-grid">
              <div><span>累计收录</span><strong>${stats.total || 0}</strong></div>
              <div><span>当前视图</span><strong>${items.length}</strong></div>
              <div><span>启用扫描源</span><strong>${stats.active_sources || 0}<small>/${stats.sources || 0}</small></strong></div>
              <div><span>关注关键词</span><strong>${stats.keywords || 0}</strong></div>
            </div>
          </div>
        </section>

        <div class="fr-toolbar">
          <div class="fr-field-filter"><span class="fr-filter-label">关注领域</span>${fieldChips}</div>
          <div class="fr-toolbar-right">
            <div class="ui-search fr-query">
              <input id="frSearch" value="${esc(F.q || '')}" placeholder="搜索标题或关键词" />
              <span class="ui-search-sep" aria-hidden="true"></span>
              <button class="ui-search-btn" type="button" id="frSearchBtn" data-ui-search title="搜索" aria-label="搜索"></button>
            </div>
            <select id="frDays" class="fr-days" title="时间范围">
              ${[7, 14, 30].map((d) => `<option value="${d}" ${F.days === d ? 'selected' : ''}>近 ${d} 天</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="fr-viewnote">当前视图 <b>${items.length}</b> 条 · 近 ${F.days} 天</div>
        ${items.length ? `<div class="fr-board">${catCards}</div>` : '<div class="card fr-no-result"><div class="fr-no-icon">⌁</div><h3>没有匹配的资讯</h3><p>换个关键词或领域试试，或等待下一次 05:00 自动扫描。</p></div>'}
      `;
      bind();
    };

    const bind = () => {
      const refresh = root.querySelector('#frRefresh');
      if (refresh) refresh.onclick = () => load();
      body.querySelectorAll('[data-fr-field]').forEach((b) => {
        b.onclick = () => { F.field = b.dataset.frField || ''; load(); };
      });
      const searchBtn = body.querySelector('#frSearchBtn');
      const search = body.querySelector('#frSearch');
      if (searchBtn && search) {
        const doSearch = () => { F.q = search.value.trim(); load(); };
        searchBtn.onclick = doSearch;
        search.onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };
      }
      const days = body.querySelector('#frDays');
      if (days) days.onchange = () => { F.days = Number(days.value || 14); load(); };
      body.querySelectorAll('[data-fr-expand]').forEach((b) => {
        b.onclick = () => {
          const key = b.dataset.frExpand;
          F.expanded[key] = !F.expanded[key];
          if (current) paint(current);
        };
      });
    };

    await load();
  }

  /* ============================================================ 系统设置 · 关注设置 */
  async function renderFrontierSettings(root) {
    root.innerHTML = head('系统设置', '');
    const body = document.createElement('div');
    body.className = 'page-body frontier-settings-page';
    root.appendChild(body);
    body.innerHTML = '<div class="card fr-loading"><span class="fr-spin"></span>正在加载关注设置…</div>';

    let current = null;
    const load = async () => {
      try {
        const res = await api('/frontier/settings');
        current = res.data || {};
        draw();
      } catch (err) {
        body.innerHTML = `<div class="card"><div class="empty">${esc(err.message)}</div></div>`;
      }
    };

    const nav = (data) => {
      const item = (key, icon, label) => `
        <button class="sys-nav-item ${FS.tab === key ? 'active' : ''}" data-sys-tab="${key}">
          <span class="sys-nav-icon">${icon}</span>
          <span class="sys-nav-text"><b>${label}</b></span>
        </button>`;
      return `
        <aside class="sys-nav">
          ${item('follow', '✦', '关注设置')}
          ${item('appearance', '◧', '外观设置')}
          ${item('logs', '▤', '扫描日志')}
          ${item('operation-log', '≡', '操作日志')}
          ${item('backup', '▣', '数据备份')}
        </aside>`;
    };

    const sourceRows = (sources) => {
      if (!sources.length) return '<tr><td colspan="6"><div class="empty">尚未配置扫描源</div></td></tr>';
      return sources.map((s) => {
        const addr = s.type === 'wechat'
          ? `公众号 · ${esc(s.account_name || '未填写')}${s.url ? ' · 已配置链接' : ''}`
          : esc(s.url || '未配置地址');
        return `
          <tr data-src-row data-src-type="${esc(s.type)}" data-src-text="${esc([s.name, s.note, addr, TYPE_LABELS[s.type] || s.type].join(' ').toLowerCase())}">
            <td><div class="fr-source-name">${esc(s.name)}</div><div class="fr-source-note">${esc(s.note || '')}</div></td>
            <td><span class="tag ${s.type === 'wechat' ? 'warn' : s.type === 'rss' ? 'info' : 'muted'}">${TYPE_LABELS[s.type] || s.type}</span></td>
            <td><div class="fr-addr" title="${esc(s.url || s.account_name || '')}">${addr}</div></td>
            <td><span class="fr-priority">${s.priority}</span></td>
            <td>${sourceStatus(s)}<div class="fr-lastscan">${dt(s.last_scan_at)}</div></td>
            <td class="fr-row-actions col-act">
              ${window.iconAction('edit', 'data-fr-src-edit="' + s.id + '"', '编辑扫描源')}
              ${s.enabled ? window.iconAction('ban', 'data-fr-src-toggle="' + s.id + '"', '停用扫描源') : window.iconAction('play', 'data-fr-src-toggle="' + s.id + '"', '启用扫描源')}
              ${window.iconAction('delete', 'data-fr-src-del="' + s.id + '"', '删除扫描源')}
            </td>
          </tr>`;
      }).join('');
    };

    const keywordGroups = (keywords) => {
      if (!keywords.length) return '<div class="empty">尚未配置关键词</div>';
      const groups = {};
      keywords.forEach((k) => { (groups[k.field] = groups[k.field] || []).push(k); });
      return Object.entries(groups).map(([field, list]) => `
        <div class="fr-kw-group">
          <div class="fr-kw-head"><span>${esc(field)}</span><b>${list.length}</b></div>
          <div class="fr-kw-list">
            ${list.map((k) => `<span class="fr-kw-chip" title="权重 ${k.weight}">
              ${esc(k.keyword)}<em>${k.weight}</em>
              ${tableIconAction('delete', 'data-fr-kw-del="' + k.id + '"', '删除关键词', false, 'fr-kw-del')}
            </span>`).join('')}
          </div>
        </div>`).join('');
    };

    const followView = (data) => {
      const sources = data.sources || [];
      const keywords = data.keywords || [];
      const runs = data.runs || [];
      const last = runs[0];
      const agent = data.agent || {};
      return `
        <section class="fr-agent-card">
          <div class="fr-agent-mark">✦</div>
          <div class="fr-agent-copy">
            <div class="fr-agent-title">${esc(agent.name || '前沿追踪Agent')} <span class="tag ok">${agent.status === 'active' ? '运行中' : '已停用'}</span></div>
            <p>每日 <b>05:00</b> 自动启动，扫描关注源并按关键词归类；只入库一句话标题与原文链接，重要线索进入「前沿跟踪」。</p>
            <div class="fr-agent-tags"><span>模型 ${esc(agent.model || 'DeepSeek V4.1 Flash')}</span><span>${esc(agent.skills || 'RSS / 网页抓取 / 关键词分类')}</span></div>
          </div>
          <div class="fr-agent-run">
            <span>最近扫描</span><b>${last ? dt(last.started_at) : '尚未开始'}</b>
            <small>${last ? `新增 ${last.new_count || 0} 条 · ${fmtDuration(last.started_at, last.finished_at)}` : '等待首次任务'}</small>
          </div>
        </section>

        <div id="frSrcHost"></div>

        <section class="card fr-config-card">
          <div class="fr-config-head">
            <div><h3>关注领域关键词</h3></div>
            <span class="fr-count-pill">${keywords.length} 个关键词</span>
          </div>
          <div class="fr-kw-form">
            <input id="frKwField" list="frFieldList" placeholder="领域，如 量子科技" />
            <datalist id="frFieldList">${fieldOptions(data).map((f) => `<option value="${esc(f)}"></option>`).join('')}</datalist>
            <input id="frKwText" placeholder="关键词，如 固态电池" />
            <select id="frKwWeight" title="权重">${[3,5,8,10].map((w) => `<option value="${w}" ${w === 5 ? 'selected' : ''}>权重 ${w}</option>`).join('')}</select>
            <button class="btn sm" id="frAddKw">＋ 添加</button>
          </div>
          <div class="fr-kw-board">${keywordGroups(keywords)}</div>
        </section>`;
    };

    const logsView = (data) => {
      const runs = data.runs || [];
      const rows = runs.length ? runs.map((r) => `
        <tr data-log-row data-log-status="${esc(r.status || '')}" data-log-text="${esc([r.started_at, TRIGGER_LABELS[r.trigger_type] || r.trigger_type, statusText(r.status), r.error].join(' ').toLowerCase())}">
          <td><div class="fr-log-time">${dt(r.started_at)}</div><div class="fr-source-note">${fmtDuration(r.started_at, r.finished_at)}</div></td>
          <td><span class="tag ${r.trigger_type === 'schedule' ? 'info' : 'muted'}">${TRIGGER_LABELS[r.trigger_type] || r.trigger_type}</span></td>
          <td>${statusTag(r.status)}</td>
          <td>${r.source_count || 0}</td>
          <td>${r.fetched_count || 0}</td>
          <td><b class="fr-new-count">${r.new_count || 0}</b></td>
          <td>${r.skipped_count || 0}</td>
          <td><div class="fr-log-error" title="${esc(r.error || '')}">${esc(r.error || '—')}</div></td>
        </tr>`).join('') : '<tr><td colspan="8"><div class="empty">尚无扫描记录</div></td></tr>';
      return `
        <div id="frLogHost"></div>
        <div class="fr-log-meta"><span class="fr-schedule-badge">⏱ 每日 05:00 自动执行</span><span>下一次 ${nextScanText()}</span></div>`;
    };

    const mountSources = (host, sources) => {
      if (!host) return;
      window.DataTable.mount(host, {
        title: '优先扫描名单',
        subtitle: '网站、RSS 或公众号都可以加入优先扫描名单',
        columns: [
          { key: 'name', label: '来源', sortable: true, width: '150px', render: (s) => `<div class="fr-source-name">${esc(s.name)}</div><div class="fr-source-note">${esc(s.note || '')}</div>` },
          { key: 'type', label: '类型', width: '70px', render: (s) => `<span class="tag ${s.type === 'wechat' ? 'warn' : s.type === 'rss' ? 'info' : 'muted'}">${TYPE_LABELS[s.type] || s.type}</span>` },
          {
            key: 'url', label: '地址 / 账号', width: '200px',
            render: (s) => {
              const addr = s.type === 'wechat'
                ? `公众号 · ${esc(s.account_name || '未填写')}${s.url ? ' · 已配置链接' : ''}`
                : esc(s.url || '未配置地址');
              return `<div class="fr-addr" title="${esc(s.url || s.account_name || '')}">${addr}</div>`;
            },
          },
          { key: 'priority', label: '优先级', sortable: true, width: '70px', sortValue: (s) => Number(s.priority || 0), render: (s) => `<span class="fr-priority">${s.priority}</span>` },
          { key: 'status', label: '状态', width: '100px', render: (s) => `${sourceStatus(s)}<div class="fr-lastscan">${dt(s.last_scan_at)}</div>` },
        ],
        filters: [{
          key: 'type', allLabel: '全部类型',
          options: [{ value: 'website', label: '网站' }, { value: 'rss', label: 'RSS' }, { value: 'wechat', label: '公众号' }],
          value: FS.srcType || '',
        }],
        search: { placeholder: '搜索来源 / 地址', value: FS.srcQ || '' },
        rows: sources,
        countText: (n) => `共 ${n} 个来源`,
        emptyText: '尚未配置扫描源',
        pageSize: 10,
        actions: [
          { label: '立即扫描', className: 'btn subtle', onClick: (ctx, btn) => doScan(btn) },
          { label: '新建来源', onClick: () => openSourceModal(null) },
        ],
        rowActions: [
          { key: 'edit', icon: 'edit', title: '编辑扫描源', onClick: (s) => openSourceModal(s) },
          {
            key: 'toggle', icon: (s) => (s.enabled ? 'ban' : 'play'), title: (s) => (s.enabled ? '停用扫描源' : '启用扫描源'),
            onClick: async (s) => {
              try {
                await api('/frontier/sources/' + s.id, { method: 'PATCH', body: withSourceBody(s, { enabled: !s.enabled }) });
                toast(s.enabled ? '已停用扫描源' : '已启用扫描源');
                await load();
              } catch (e) { toast(e.message, 'err'); }
            },
          },
          {
            key: 'delete', icon: 'delete', title: '删除扫描源', danger: true,
            onClick: async (s) => {
              if (!window.confirm('删除后该来源不再参与扫描，确定删除？')) return;
              try {
                await api('/frontier/sources/' + s.id, { method: 'DELETE' });
                toast('已删除扫描源');
                await load();
              } catch (e) { toast(e.message, 'err'); }
            },
          },
        ],
        afterRender: (h, ctx) => {
          FS.srcType = ctx.state.filters.type || '';
          FS.srcQ = ctx.state.q || '';
          if (window.applyTableColumnAlign) window.applyTableColumnAlign();
        },
      });
    };

    const mountLogs = (host, runs) => {
      if (!host) return;
      window.DataTable.mount(host, {
        title: '扫描日志',
        subtitle: '每日 05:00 自动执行；可查看触发方式、抓取与新增数量',
        columns: [
          { key: 'started_at', label: '开始时间', sortable: true, width: '160px', sortValue: (r) => new Date(r.started_at || 0).getTime(), render: (r) => `<div class="fr-log-time">${dt(r.started_at)}</div><div class="fr-source-note">${fmtDuration(r.started_at, r.finished_at)}</div>` },
          { key: 'trigger_type', label: '触发方式', width: '96px', render: (r) => `<span class="tag ${r.trigger_type === 'schedule' ? 'info' : 'muted'}">${TRIGGER_LABELS[r.trigger_type] || r.trigger_type}</span>` },
          { key: 'status', label: '状态', width: '80px', render: (r) => statusTag(r.status) },
          { key: 'source_count', label: '扫描源', width: '80px', render: (r) => r.source_count || 0 },
          { key: 'fetched_count', label: '抓取候选', width: '90px', render: (r) => r.fetched_count || 0 },
          { key: 'new_count', label: '新增', width: '70px', render: (r) => `<b class="fr-new-count">${r.new_count || 0}</b>` },
          { key: 'skipped_count', label: '跳过', width: '70px', render: (r) => r.skipped_count || 0 },
          { key: 'error', label: '异常', width: '220px', render: (r) => `<div class="fr-log-error" title="${esc(r.error || '')}">${esc(r.error || '—')}</div>` },
        ],
        filters: [{
          key: 'status', allLabel: '全部状态',
          options: [{ value: 'success', label: '正常' }, { value: 'failed', label: '失败' }, { value: 'running', label: '扫描中' }],
          value: FS.logStatus || '',
        }],
        search: { placeholder: '搜索日志', value: FS.logQ || '' },
        rows: runs,
        countText: (n) => `共 ${n} 条`,
        emptyText: '尚无扫描记录',
        pageSize: 10,
        actions: [{ label: '立即扫描', onClick: (ctx, btn) => doScan(btn) }],
        afterRender: (h, ctx) => {
          FS.logStatus = ctx.state.filters.status || '';
          FS.logQ = ctx.state.q || '';
          if (window.applyTableColumnAlign) window.applyTableColumnAlign();
        },
      });
    };

    const draw = () => {
      if (!current) return;
      if (FS.tab === 'backup' || FS.tab === 'operation-log' || FS.tab === 'appearance') {
        body.innerHTML = `<div class="sys-layout">${nav(current)}<main class="sys-content" id="sysExtraContent"><div class="card system-tool-loading">正在加载…</div></main></div>`;
        bind();
        const extra = body.querySelector('#sysExtraContent');
        if (FS.tab === 'backup' && typeof window.renderBackupPanel === 'function') window.renderBackupPanel(extra);
        if (FS.tab === 'operation-log' && typeof window.renderAuditPanel === 'function') window.renderAuditPanel(extra);
        if (FS.tab === 'appearance') {
          if (typeof window.renderAppearancePanel === 'function') window.renderAppearancePanel(extra);
          else extra.innerHTML = '<div class="card"><div class="empty">外观设置正在加载，请刷新页面后重试。</div></div>';
        }
        return;
      }
      const content = FS.tab === 'logs' ? logsView(current) : followView(current);
      body.innerHTML = `<div class="sys-layout">${nav(current)}<main class="sys-content">${content}</main></div>`;
      bind();
      if (FS.tab === 'logs') mountLogs(body.querySelector('#frLogHost'), current.runs || []);
      else mountSources(body.querySelector('#frSrcHost'), current.sources || []);
    };

    const bind = () => {
      body.querySelectorAll('[data-sys-tab]').forEach((b) => {
        b.onclick = () => { FS.tab = b.dataset.sysTab; draw(); };
      });
      const scan = body.querySelector('#frScanBtn');
      if (scan) scan.onclick = () => doScan(scan);
      const addSource = body.querySelector('#frAddSource');
      if (addSource) addSource.onclick = () => openSourceModal(null);
      body.querySelectorAll('[data-fr-src-edit]').forEach((b) => {
        b.onclick = () => {
          const src = (current.sources || []).find((x) => x.id === b.dataset.frSrcEdit);
          if (src) openSourceModal(src);
        };
      });
      body.querySelectorAll('[data-fr-src-toggle]').forEach((b) => {
        b.onclick = async () => {
          const src = (current.sources || []).find((x) => x.id === b.dataset.frSrcToggle);
          if (!src) return;
          try {
            await api('/frontier/sources/' + src.id, { method: 'PATCH', body: withSourceBody(src, { enabled: !src.enabled }) });
            toast(src.enabled ? '已停用扫描源' : '已启用扫描源');
            await load();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
      body.querySelectorAll('[data-fr-src-del]').forEach((b) => {
        b.onclick = async () => {
          if (!window.confirm('删除后该来源不再参与扫描，确定删除？')) return;
          try {
            await api('/frontier/sources/' + b.dataset.frSrcDel, { method: 'DELETE' });
            toast('已删除扫描源');
            await load();
          } catch (e) { toast(e.message, 'err'); }
        };
      });
      const addKw = body.querySelector('#frAddKw');
      if (addKw) addKw.onclick = async () => {
        const field = body.querySelector('#frKwField').value.trim();
        const keyword = body.querySelector('#frKwText').value.trim();
        const weight = Number(body.querySelector('#frKwWeight').value || 5);
        if (!field || !keyword) return toast('请填写领域和关键词', 'err');
        try {
          await api('/frontier/keywords', { method: 'POST', body: { field, keyword, weight } });
          toast('已添加关键词');
          await load();
        } catch (e) { toast(e.message, 'err'); }
      };
      body.querySelectorAll('[data-fr-kw-del]').forEach((b) => {
        b.onclick = async () => {
          if (!window.confirm('删除这个关键词？后续扫描将不再用它匹配。')) return;
          try {
            await api('/frontier/keywords/' + b.dataset.frKwDel, { method: 'DELETE' });
            toast('已删除关键词');
            await load();
          } catch (e) { toast(e.message, 'err'); }
        };
      });

      const srcSearch = body.querySelector('#frSrcSearch');
      const srcType = body.querySelector('#frSrcType');
      const applySrcFilter = () => {
        const q = String(FS.srcQ || '').trim().toLowerCase();
        const type = FS.srcType || '';
        let count = 0;
        body.querySelectorAll('[data-src-row]').forEach((tr) => {
          const show = (!type || tr.dataset.srcType === type) && (!q || String(tr.dataset.srcText || '').includes(q));
          tr.style.display = show ? '' : 'none';
          if (show) count += 1;
        });
        const el = body.querySelector('#frSrcCount');
        if (el) el.textContent = `共 ${count} 个来源`;
        const empty = body.querySelector('[data-src-empty]');
        if (empty) empty.style.display = count ? 'none' : '';
      };
      if (srcSearch) srcSearch.addEventListener('input', () => { FS.srcQ = srcSearch.value; applySrcFilter(); });
      if (srcType) srcType.addEventListener('change', () => { FS.srcType = srcType.value; applySrcFilter(); });
      if (srcSearch || srcType) applySrcFilter();

      const logSearch = body.querySelector('#frLogSearch');
      const logStatus = body.querySelector('#frLogStatus');
      const applyLogFilter = () => {
        const q = String(FS.logQ || '').trim().toLowerCase();
        const status = FS.logStatus || '';
        let count = 0;
        body.querySelectorAll('[data-log-row]').forEach((tr) => {
          const show = (!status || tr.dataset.logStatus === status) && (!q || String(tr.dataset.logText || '').includes(q));
          tr.style.display = show ? '' : 'none';
          if (show) count += 1;
        });
        const el = body.querySelector('#frLogCount');
        if (el) el.textContent = `共 ${count} 条`;
        const empty = body.querySelector('[data-log-empty]');
        if (empty) empty.style.display = count ? 'none' : '';
      };
      if (logSearch) logSearch.addEventListener('input', () => { FS.logQ = logSearch.value; applyLogFilter(); });
      if (logStatus) logStatus.addEventListener('change', () => { FS.logStatus = logStatus.value; applyLogFilter(); });
      if (logSearch || logStatus) applyLogFilter();
    };

    const withSourceBody = (src, extra) => ({
      name: src.name,
      type: src.type,
      url: src.url,
      account_name: src.account_name,
      priority: src.priority,
      enabled: src.enabled,
      note: src.note,
      ...(extra || {}),
    });

    const openSourceModal = (src) => {
      const editing = Boolean(src);
      const mask = document.createElement('div');
      mask.className = 'fr-modal-mask';
      mask.innerHTML = `
        <div class="fr-modal">
          <div class="fr-modal-head"><div><h3>${editing ? '编辑扫描来源' : '添加扫描来源'}</h3><p>网站、RSS 或微信公众号都可以加入优先扫描名单。</p></div><button class="fr-modal-x" data-fr-close>×</button></div>
          <div class="fr-form-grid">
            <label>来源名称<input id="frSrcName" value="${esc(src?.name || '')}" placeholder="例如：36氪、机器之心" /></label>
            <label>来源类型<select id="frSrcType">${Object.entries(TYPE_LABELS).map(([k, v]) => `<option value="${k}" ${src?.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
            <label class="full" id="frSrcUrlLabel">抓取地址<input id="frSrcUrl" value="${esc(src?.url || '')}" placeholder="https://... 或 RSS 地址" /></label>
            <label id="frSrcAccountLabel">公众号名称<input id="frSrcAccount" value="${esc(src?.account_name || '')}" placeholder="例如：机器之心" /></label>
            <label>优先级<input id="frSrcPriority" type="number" min="1" max="100" value="${esc(src?.priority || 80)}" /></label>
            <label>启用状态<select id="frSrcEnabled"><option value="1" ${src?.enabled !== false ? 'selected' : ''}>启用</option><option value="0" ${src?.enabled === false ? 'selected' : ''}>停用</option></select></label>
            <label class="full">备注<input id="frSrcNote" value="${esc(src?.note || '')}" placeholder="例如：创投与科技商业资讯" /></label>
          </div>
          <div class="fr-modal-actions"><button class="btn ghost" data-fr-close>取消</button><button class="btn" id="frSrcSave">${editing ? '保存修改' : '添加来源'}</button></div>
        </div>`;
      document.body.appendChild(mask);
      const type = mask.querySelector('#frSrcType');
      const accountLabel = mask.querySelector('#frSrcAccountLabel');
      const urlInput = mask.querySelector('#frSrcUrl');
      const urlLabel = mask.querySelector('#frSrcUrlLabel');
      const syncType = () => {
        const isWx = type.value === 'wechat';
        accountLabel.style.display = isWx ? '' : 'none';
        urlLabel.classList.toggle('optional', isWx);
        urlLabel.querySelector('span')?.remove();
        if (isWx) urlLabel.insertAdjacentHTML('beforeend', '<span class="fr-optional">可选：授权后的文章链接</span>');
        urlInput.placeholder = isWx ? '选填，授权后可自动抓取' : 'https://... 或 RSS 地址';
      };
      type.onchange = syncType;
      syncType();
      mask.querySelectorAll('[data-fr-close]').forEach((b) => { b.onclick = () => mask.remove(); });
      mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
      mask.querySelector('#frSrcSave').onclick = async () => {
        const name = mask.querySelector('#frSrcName').value.trim();
        const srcType = type.value;
        const url = urlInput.value.trim();
        const account = mask.querySelector('#frSrcAccount').value.trim();
        const priority = Number(mask.querySelector('#frSrcPriority').value || 50);
        const enabled = mask.querySelector('#frSrcEnabled').value === '1';
        const note = mask.querySelector('#frSrcNote').value.trim();
        if (!name) return toast('请填写来源名称', 'err');
        if (srcType !== 'wechat' && !url) return toast('请填写抓取地址', 'err');
        if (srcType === 'wechat' && !account && !url) return toast('公众号来源至少填写公众号名称或链接', 'err');
        const payload = { name, type: srcType, url, account_name: account || null, priority, enabled, note: note || null };
        const btn = mask.querySelector('#frSrcSave');
        btn.disabled = true;
        btn.textContent = '保存中…';
        try {
          if (editing) await api('/frontier/sources/' + src.id, { method: 'PATCH', body: payload });
          else await api('/frontier/sources', { method: 'POST', body: payload });
          mask.remove();
          toast(editing ? '已保存来源' : '已添加来源');
          await load();
        } catch (e) {
          toast(e.message, 'err');
          btn.disabled = false;
          btn.textContent = editing ? '保存修改' : '添加来源';
        }
      };
    };

    const doScan = async (btn) => {
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '扫描中…';
      toast('前沿追踪 Agent 已开始扫描，请稍候');
      try {
        const res = await api('/frontier/scan', { method: 'POST' });
        toast(`扫描完成：新增 ${res.data.new_count} 条，抓取候选 ${res.data.fetched_count} 条`);
        await load();
      } catch (e) {
        toast(e.message, 'err');
        btn.disabled = false;
        btn.textContent = old;
      }
    };

    await load();
  }

  window.renderFrontierPage = renderFrontierPage;
  window.renderFrontierSettings = renderFrontierSettings;
})();
