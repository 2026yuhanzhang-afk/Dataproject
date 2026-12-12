(function () {
  const PS = {
    loaded: false,
    config: {},
    blocks: [],
    roles: [],
    editable: false,
    updatedAt: '',
    updatedBy: '',
    error: '',
    dirty: false,
    saving: false,
    activeGroup: 'nav',
  };

  const NAV_GROUPS = [
    { key: 'nav', label: '导航栏', blocks: ['nav'] },
    { key: 'assistant', label: '个人助理', blocks: ['assistant'] },
    { key: 'mail', label: '邮箱', blocks: ['mail'] },
    { key: 'messages', label: '消息中心', blocks: ['messages'] },
    { key: 'calendar', label: '日程表', blocks: ['calendar'] },
    { key: 'task', label: '任务', blocks: ['task'] },
    { key: 'weekly', label: '我的周报', blocks: ['weekly'] },
    {
      key: 'collab_project', label: '项目协同',
      blocks: ['collab_project', 'collab_project_chat', 'collab_project_upload', 'collab_project_artifact', 'collab_project_doc', 'collab_project_kb_doc'],
    },
    { key: 'collab_fund', label: '基金协同', blocks: ['collab_fund', 'collab_fund_chat', 'collab_fund_upload', 'collab_fund_artifact', 'collab_fund_doc', 'collab_fund_kb_doc'] },
    { key: 'collab_ops', label: '运营协同', blocks: ['collab_ops', 'collab_ops_chat', 'collab_ops_upload', 'collab_ops_artifact', 'collab_ops_doc', 'collab_ops_kb_doc'] },
    { key: 'poll', label: '投票中心', blocks: ['poll'] },
    { key: 'meeting', label: '周会', blocks: ['meeting'] },
    { key: 'video_meeting', label: '视频会议', blocks: ['video_meeting'] },
    { key: 'approval', label: '审批流', blocks: ['approval'] },
    { key: 'travel', label: '差旅与结算', blocks: ['travel'] },
    { key: 'project', label: '项目管理', blocks: ['project'] },
    { key: 'company', label: '公司管理', blocks: ['company'] },
    { key: 'fund', label: '基金管理', blocks: ['fund'] },
    { key: 'investor', label: '投资人管理', blocks: ['investor'] },
    { key: 'knowledge', label: '知识库', blocks: ['knowledge'] },
  ];

  const PAGE_NAV = {
    home: 'nav.home',
    'mobile-discover': 'nav.discover', 'mobile-team': 'nav.team', 'mobile-pipeline': 'nav.pipeline', 'mobile-process': 'nav.process',
    funds: 'nav.discover', frontier: 'nav.discover', scientists: 'nav.discover',
    assistant: 'nav.personal', mail: 'nav.personal', calendar: 'nav.personal', tasks: 'nav.personal',
    weekly: 'nav.personal', me: 'nav.personal', messages: 'nav.personal',
    'collab-project': 'nav.team', 'collab-fund': 'nav.team', 'collab-ops': 'nav.team',
    'collab-poll': 'nav.team', meeting: 'nav.team', 'collab-meeting': 'nav.team',
    projects: 'nav.pipeline', 'project-detail': 'nav.pipeline', companies: 'nav.pipeline',
    'fund-management': 'nav.pipeline', 'investor-management': 'nav.pipeline',
    knowledge: 'nav.knowledge',
    attendance: 'nav.process', makeup: 'nav.process', leave: 'nav.process', outside: 'nav.process',
    trip: 'nav.process', expense: 'nav.process', seal: 'nav.process', approvals: 'nav.process',
    rules: 'nav.process', 'attendance-settings': 'nav.process', 'expense-settings': 'nav.process',
    'ai-models': 'nav.intelligent', 'ai-mcp': 'nav.intelligent', 'ai-skills': 'nav.intelligent',
    'ai-agents': 'nav.intelligent', 'ai-toolbox': 'nav.intelligent', 'ai-tool-detail': 'nav.intelligent',
    'ai-tokens': 'nav.intelligent', 'ai-config': 'nav.intelligent',
    industry: 'nav.system', 'collab-engine': 'nav.system', users: 'nav.system', flows: 'nav.system', 'task-settings': 'nav.system',
    appearance: 'nav.system', 'operation-log': 'nav.system', backup: 'nav.system',
    'output-settings': 'nav.system', settlement: 'nav.system',
  };

  const PAGE_MODULE = {
    assistant: 'assistant.use',
    mail: 'mail.view',
    messages: 'messages.view',
    calendar: 'calendar.view',
    tasks: 'task.view',
    weekly: 'weekly.own',
    'collab-project': 'collab_project.view',
    'collab-fund': 'collab_fund.view',
    'collab-ops': 'collab_ops.view',
    'collab-poll': 'poll.view',
    meeting: 'meeting.view',
    'collab-meeting': 'meeting.view',
    projects: 'project.view',
    'project-detail': 'project.view',
    companies: 'company.view',
    funds: 'fund.view',
    'fund-management': 'fund.view',
    'investor-management': 'investor.view',
    knowledge: 'kb.view',
    trip: 'travel.view',
    settlement: 'travel.settlement.view',
  };

  function currentRole() {
    try {
      return (typeof state !== 'undefined' && state && state.user && state.user.role) || '';
    } catch {
      return '';
    }
  }

  function isSuper() {
    return currentRole() === 'super_admin';
  }

  function roleCan(role, key) {
    if (role === 'super_admin') return true;
    const cfg = PS.config && PS.config[role];
    if (!cfg || cfg[key] === undefined) return true;
    return cfg[key] === true;
  }

  function can(key) {
    return roleCan(currentRole(), key);
  }

  function canAccessPage(page) {
    const navKey = PAGE_NAV[page];
    if (navKey && !can(navKey)) return false;
    const moduleKey = PAGE_MODULE[page];
    if (moduleKey && !can(moduleKey)) return false;
    return true;
  }

  async function load(force) {
    if (PS.loaded && !force) return PS;
    try {
      const res = await api('/permission-settings');
      const data = (res && res.data) || {};
      PS.config = data.config || {};
      PS.blocks = Array.isArray(data.blocks) ? data.blocks : [];
      PS.roles = Array.isArray(data.roles) ? data.roles : [];
      PS.editable = Boolean(data.editable);
      PS.updatedAt = data.updated_at || '';
      PS.updatedBy = data.updated_by || '';
      PS.error = '';
      PS.dirty = false;
    } catch (e) {
      PS.error = e && e.message ? e.message : '权限设置加载失败';
    }
    PS.loaded = true;
    return PS;
  }

  function fmtTime(value) {
    if (!value) return '尚未保存';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(new Date(value));
    } catch {
      return value;
    }
  }

  function mark(on) {
    return on
      ? '<span class="perm-mark perm-mark-on" aria-hidden="true">✓</span>'
      : '<span class="perm-mark perm-mark-off" aria-hidden="true">✕</span>';
  }

  function blockHtml(block, displayLabel) {
    const perms = Array.isArray(block.perms) ? block.perms : [];
    const head = PS.roles.map((r) => `<th scope="col"><span>${esc(r.label)}</span></th>`).join('');
    const rows = perms.map((perm) => {
      const cells = PS.roles.map((r) => {
        const locked = r.key === 'super_admin' || !PS.editable || PS.saving;
        const on = roleCan(r.key, perm.key);
        return `<td class="perm-cell"><button type="button" class="perm-toggle ${on ? 'is-on' : 'is-off'} ${locked ? 'is-locked' : ''}" data-perm-toggle data-role="${esc(r.key)}" data-perm="${esc(perm.key)}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${esc(`${r.label} · ${perm.label}：${on ? '开放' : '关闭'}`)}" title="${locked && r.key === 'super_admin' ? '超级管理员默认全部开放，不可取消' : (!PS.editable ? '仅超级管理员可修改' : '点击切换')}" ${locked ? 'disabled' : ''}>${mark(on)}</button></td>`;
      }).join('');
      return `<tr><th scope="row" class="perm-name"><span class="perm-name-text">${esc(perm.label)}</span></th>${cells}</tr>`;
    }).join('');
    return `<section class="perm-block" data-block="${esc(block.key)}">
      <div class="perm-block-head">
        <div><h3>${esc(displayLabel || block.label)}</h3></div>
        <span class="perm-block-count">${perms.length} 项权限</span>
      </div>
      <div class="perm-table-wrap">
        <table class="perm-table">
          <thead><tr><th scope="col" class="perm-name-col">权限项</th>${head}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
  }

  function activeGroupDef() {
    return NAV_GROUPS.find((g) => g.key === PS.activeGroup) || NAV_GROUPS[0];
  }

  function groupBlocks(group) {
    const byKey = new Map(PS.blocks.map((b) => [b.key, b]));
    return group.blocks.map((key) => byKey.get(key)).filter(Boolean);
  }

  function groupCount(group) {
    return groupBlocks(group).reduce((n, b) => n + (Array.isArray(b.perms) ? b.perms.length : 0), 0);
  }

  function navHtml() {
    return NAV_GROUPS.map((g) => `<button type="button" class="perm-nav-item ${g.key === PS.activeGroup ? 'is-active' : ''}" data-perm-group="${esc(g.key)}" ${g.key === PS.activeGroup ? 'aria-current="page"' : ''}><span>${esc(g.label)}</span><em>${groupCount(g)}</em></button>`).join('');
  }

  function groupContentHtml() {
    const group = activeGroupDef();
    const blocks = groupBlocks(group);
    if (!blocks.length) return '<div class="perm-empty">暂无权限项</div>';
    const single = group.blocks.length === 1;
    return blocks.map((block) => blockHtml(block, single ? group.label : '')).join('');
  }

  function shellHtml() {
    const status = PS.error
      ? `<span class="perm-status is-error">${esc(PS.error)}</span>`
      : `<span class="perm-status">最后更新 ${esc(fmtTime(PS.updatedAt))}${PS.updatedBy ? ` · ${esc(PS.updatedBy)}` : ''}</span>`;
    return `<div class="perm-toolbar">
      <div class="perm-toolbar-main">
        <div><h2>权限设置</h2><p>勾选＝开放，叉号＝关闭。超级管理员默认全部开放，不可取消。</p></div>
        ${status}
      </div>
      <div class="perm-toolbar-actions">
        ${PS.editable ? `<span class="perm-dirty ${PS.dirty ? 'is-show' : ''}" data-perm-dirty>有未保存的修改</span><button type="button" class="btn btn-primary" data-perm-save ${PS.dirty && !PS.saving ? '' : 'disabled'}>${PS.saving ? '保存中…' : '保存修改'}</button>` : '<span class="perm-readonly">当前角色仅可查看，修改权限需超级管理员</span>'}
      </div>
    </div>
    ${PS.error ? `<div class="perm-empty">${esc(PS.error)}</div>` : (PS.blocks.length
      ? `<div class="perm-layout">
          <aside class="perm-nav" aria-label="权限设置导航">${navHtml()}</aside>
          <div class="perm-blocks" data-perm-content>${groupContentHtml()}</div>
        </div>`
      : '<div class="perm-empty">暂无权限项</div>')}`;
  }

  function decorateSaveButton(host, label) {
    const save = host.querySelector('[data-perm-save]');
    if (!save || typeof window.decorateGlobalActionElement !== 'function') return;
    window.decorateGlobalActionElement(save, 'save', { mode: 'textbtn', label: label || '保存修改' });
  }

  function bind(host) {
    host.querySelectorAll('[data-perm-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.permGroup;
        if (!key || key === PS.activeGroup) return;
        PS.activeGroup = key;
        render(host);
        const layout = host.querySelector('.perm-layout');
        if (layout) {
          const top = layout.getBoundingClientRect().top + window.scrollY - 76;
          window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }
      });
    });
    host.querySelectorAll('[data-perm-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!PS.editable || PS.saving) return;
        const role = btn.dataset.role;
        const key = btn.dataset.perm;
        if (role === 'super_admin' || !PS.config[role]) return;
        const next = !(PS.config[role][key] === true);
        PS.config[role][key] = next;
        PS.dirty = true;
        btn.classList.toggle('is-on', next);
        btn.classList.toggle('is-off', !next);
        btn.setAttribute('aria-pressed', next ? 'true' : 'false');
        btn.innerHTML = mark(next);
        const dirty = host.querySelector('[data-perm-dirty]');
        if (dirty) dirty.classList.add('is-show');
        const save = host.querySelector('[data-perm-save]');
        if (save) save.disabled = false;
      });
    });
    const save = host.querySelector('[data-perm-save]');
    if (save) save.addEventListener('click', async () => {
      if (!PS.editable || !PS.dirty || PS.saving) return;
      PS.saving = true;
      save.disabled = true;
      save.textContent = '保存中…';
      decorateSaveButton(host, '保存中…');
      try {
        const res = await api('/permission-settings', { method: 'PUT', body: { config: PS.config } });
        const data = (res && res.data) || {};
        PS.config = data.config || PS.config;
        PS.updatedAt = data.updated_at || '';
        PS.updatedBy = data.updated_by || '';
        PS.dirty = false;
        PS.saving = false;
        render(host);
        if (window.kbTip) window.kbTip('权限设置已保存');
      } catch (e) {
        PS.saving = false;
        save.disabled = false;
        save.textContent = '保存修改';
        decorateSaveButton(host);
        if (window.kbTip) window.kbTip(e.message || '保存失败', 'err');
      }
    });
  }

  function render(host) {
    if (!host) return;
    if (!PS.loaded) {
      host.innerHTML = '<div class="perm-empty">权限设置加载中…</div>';
      load().then(() => render(host));
      return;
    }
    host.innerHTML = shellHtml();
    decorateSaveButton(host);
    bind(host);
  }

  window.PermissionSettings = {
    load,
    render,
    can,
    roleCan,
    canAccessPage,
    isSuper,
    hasChanges: () => PS.dirty,
    state: PS,
  };

  window.addEventListener('beforeunload', (e) => {
    if (!PS.dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });
})();
