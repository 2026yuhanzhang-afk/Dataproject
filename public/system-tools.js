(function () {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (path, opts) => window.api(path, opts);
  const toast = (msg, kind) => { if (typeof window.kbTip === 'function') window.kbTip(msg, kind); };
  const EXTRA = window.__systemExtraState || (window.__systemExtraState = { auditPage: 1, auditQ: '', auditActor: '', backupQ: '', backupTrigger: '' });
  const dt = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  };
  const gb = (bytes) => (Number(bytes || 0) / 1073741824).toFixed(2);
  const cfgText = (config) => `每 ${Number(config?.cycle_days || 7)} 天自动备份 · 最多保留 ${Number(config?.max_packages || 3)} 个数据包`;

  function openAutoSettings(container, config) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal" style="max-width:460px">
      <div class="modal-head"><h3>自动备份设置</h3><button type="button" class="x" data-close>✕</button></div>
      <div class="modal-body">
        <div class="form-grid">
          <div><label class="hint">备份周期（天）</label><input id="bkCycle" type="number" min="1" max="365" value="${Number(config?.cycle_days || 7)}" /></div>
          <div><label class="hint">最多保留（个）</label><input id="bkMax" type="number" min="1" max="365" value="${Number(config?.max_packages || 3)}" /></div>
        </div>
        <div class="system-backup-note">自动备份会按周期生成完整数据包；超过保留数量的旧包会自动清理。默认每 7 天备份一次、保留 3 个。</div>
        <div class="err" id="bkErr"></div>
      </div>
      <div class="modal-foot"><button class="btn subtle" type="button" data-close>取消</button><button class="btn" type="button" id="bkSave">保存设置</button></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelectorAll('[data-close]').forEach((b) => b.onclick = close);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelector('#bkSave').onclick = async () => {
      const btn = mask.querySelector('#bkSave');
      const err = mask.querySelector('#bkErr');
      err.textContent = '';
      const cycle = Number(mask.querySelector('#bkCycle').value || 0);
      const max = Number(mask.querySelector('#bkMax').value || 0);
      if (cycle < 1 || max < 1) { err.textContent = '周期和保留数量都需大于 0'; return; }
      btn.disabled = true;
      try {
        await api('/system/backups/config', { method: 'PATCH', body: { cycle_days: cycle, max_packages: max } });
        close();
        toast('自动备份设置已保存');
        renderBackupPanel(container);
      } catch (e) { btn.disabled = false; err.textContent = e.message; }
    };
  }

  function openAdminConfirm({ title, message, okText, onConfirm }) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal" style="max-width:480px">
      <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="x" data-close>✕</button></div>
      <div class="modal-body">
        <div class="system-backup-warn">${message}</div>
        <div class="form-grid">
          <div><label class="hint">管理员账号</label><input id="admUser" autocomplete="username" placeholder="请输入超级管理员账号" value="${esc((window.state && window.state.user && window.state.user.username) || '')}" /></div>
          <div><label class="hint">管理员密码</label><input id="admPwd" type="password" autocomplete="current-password" placeholder="请输入密码" /></div>
        </div>
        <div class="err" id="admErr"></div>
      </div>
      <div class="modal-foot"><button class="btn subtle" type="button" data-close>取消</button><button class="btn" type="button" id="admOk">${esc(okText || '确认')}</button></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelectorAll('[data-close]').forEach((b) => b.onclick = close);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    const submit = async () => {
      const err = mask.querySelector('#admErr');
      const btn = mask.querySelector('#admOk');
      err.textContent = '';
      const username = mask.querySelector('#admUser').value.trim();
      const password = mask.querySelector('#admPwd').value;
      if (!username || !password) { err.textContent = '请输入管理员账号和密码'; return; }
      btn.disabled = true;
      try {
        await onConfirm(username, password);
        close();
      } catch (e) {
        btn.disabled = false;
        err.textContent = e.message;
        mask.querySelector('#admPwd').focus();
      }
    };
    mask.querySelector('#admOk').onclick = submit;
    mask.querySelector('#admPwd').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  async function renderBackupPanel(container) {
    container.innerHTML = '<div class="card system-tool-loading">正在加载数据备份…</div>';
    let res;
    try { res = await api('/system/backups'); } catch (e) {
      container.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
      return;
    }
    const backups = res.data || [];
    const config = res.config || {};
    container.innerHTML = '';
    const host = document.createElement('div');
    container.appendChild(host);
    window.DataTable.mount(host, {
      title: '备份记录',
      subtitle: `自动备份会按周期生成完整数据包；${cfgText(config)}`,
      columns: [
        { key: 'created_at', label: '备份时间', sortable: true, width: '170px', sortValue: (b) => new Date(b.created_at || 0).getTime(), render: (b) => `<div class="system-backup-time">${esc(dt(b.created_at))}</div><div class="settings-sub">${esc(b.id)}</div>` },
        { key: 'size_bytes', label: '数据量（GB）', sortable: true, width: '100px', sortValue: (b) => Number(b.size_bytes || 0), render: (b) => `<b>${gb(b.size_bytes)}</b><div class="settings-sub">${Number(b.table_count || 0)} 张数据表</div>` },
        { key: 'system_version', label: '系统版本', width: '90px', render: (b) => esc(b.system_version || '—') },
        { key: 'trigger', label: '触发方式', width: '90px', render: (b) => `<span class="tag ${b.trigger === 'auto' ? 'info' : 'muted'}">${b.trigger === 'auto' ? '自动备份' : '手动备份'}</span>` },
        { key: 'contents', label: '内容', width: '250px', render: (b) => `<div class="system-backup-contents" title="${esc((b.contents || []).join('、'))}">${esc((b.contents || []).slice(0, 3).join('、') || '完整数据包')}</div>` },
      ],
      filters: [{ key: 'trigger', allLabel: '全部触发方式', options: [{ value: 'auto', label: '自动备份' }, { value: 'manual', label: '手动备份' }] }],
      search: { placeholder: '搜索备份 / 内容', keys: ['id', 'system_version', 'contents'] },
      rows: backups,
      countText: (n) => `共 ${n} 个数据包`,
      emptyText: '暂无备份数据包，点击右上角「立即备份」生成第一个完整备份',
      pageSize: 10,
      actions: [
        { label: '自动备份设置', icon: 'settings', iconMode: 'text', className: 'btn subtle', onClick: () => openAutoSettings(container, config) },
        {
          label: '立即备份',
          onClick: async (ctx, b) => {
            if (b.disabled) return;
            const setLabel = (text) => {
              const lab = b.querySelector('.gact-inline-label');
              if (lab) lab.textContent = text; else b.textContent = text;
            };
            b.disabled = true;
            const old = b.textContent;
            setLabel('备份中…');
            try {
              const r = await api('/system/backups', { method: 'POST' });
              toast(`备份完成：${gb(r.data?.size_bytes)} GB`);
              renderBackupPanel(container);
            } catch (e) {
              b.disabled = false;
              setLabel(old);
              if (!b.querySelector('svg') && window.decorateGlobalActionElement) {
                window.decorateGlobalActionElement(b, 'run', { mode: 'text', label: old });
              }
              toast(e.message, 'err');
            }
          },
        },
      ],
      rowActions: [
        {
          key: 'rollback', icon: 'undo', className: 'ic-resubmit', title: '回滚到该备份',
          onClick: (b) => {
            openAdminConfirm({
              title: '回滚数据备份',
              message: '<b>回滚会覆盖当前全部业务数据和上传文件，并自动重启服务。</b><br>为防误操作，请输入超级管理员账号和密码确认。',
              okText: '确认回滚',
              onConfirm: async (username, password) => {
                const r = await api(`/system/backups/${encodeURIComponent(b.id)}/rollback`, { method: 'POST', body: { username, password } });
                toast('回滚任务已启动，服务将在数秒后重启，请稍后刷新页面');
                setTimeout(() => { try { location.reload(); } catch {} }, 15000);
                return r;
              },
            });
          },
        },
        {
          key: 'delete', icon: 'delete', title: '删除该备份', danger: true,
          onClick: (b) => {
            openAdminConfirm({
              title: '删除数据备份',
              message: '删除后该备份包将从服务器移除，且不可恢复。请输入超级管理员账号和密码确认。',
              okText: '确认删除',
              onConfirm: async (username, password) => {
                await api(`/system/backups/${encodeURIComponent(b.id)}`, { method: 'DELETE', body: { username, password } });
                toast('备份包已删除');
                renderBackupPanel(container);
              },
            });
          },
        },
      ],
      afterRender: () => { if (window.applyTableColumnAlign) window.applyTableColumnAlign(); },
    });
  }

  async function renderAuditPanel(container) {
    container.innerHTML = '<div class="card system-tool-loading">正在加载操作日志…</div>';
    const params = new URLSearchParams({ page: String(EXTRA.auditPage), size: '30' });
    if (EXTRA.auditQ) params.set('q', EXTRA.auditQ);
    if (EXTRA.auditActor) params.set('actor', EXTRA.auditActor);
    let res;
    try { res = await api('/operation-logs?' + params.toString()); } catch (e) {
      container.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
      return;
    }
    const rows = res.data || [];
    const total = Number(res.total || 0);
    container.innerHTML = '';
    const host = document.createElement('div');
    container.appendChild(host);
    window.DataTable.mount(host, {
      title: '操作记录',
      subtitle: `记录用户与 Agent 的关键操作；日志保留 ${res.retention_days || 90} 天`,
      columns: [
        { key: 'created_at', label: '时间', width: '150px', render: (r) => esc(dt(r.created_at)) },
        { key: 'actor_name', label: '操作者', width: '150px', render: (r) => `<div class="system-audit-actor">${esc(r.actor_name || r.username || '—')}</div><div class="settings-sub">${r.username ? '@' + esc(r.username) : '—'}</div>` },
        { key: 'actor_type', label: '类型', width: '76px', render: (r) => `<span class="tag ${r.actor_type === 'agent' ? 'info' : 'muted'}">${r.actor_type === 'agent' ? 'Agent' : '用户'}</span>` },
        { key: 'action', label: '操作内容', width: '260px', render: (r) => `<div class="system-audit-action">${esc(r.action || '—')}</div><div class="settings-sub">${esc(r.detail || '')}</div>` },
        { key: 'resource', label: '关联接口', width: '190px', render: (r) => `<span class="system-audit-resource">${esc(r.resource || '—')}</span>` },
        { key: 'status_code', label: '状态', width: '70px', render: (r) => `<span class="tag ${Number(r.status_code) >= 400 ? 'danger' : 'ok'}">${esc(r.status_code || '—')}</span>` },
        { key: 'ip', label: 'IP', width: '110px', render: (r) => `<span class="settings-sub">${esc(r.ip || '—')}</span>` },
      ],
      filters: [{
        key: 'actor', allLabel: '全部操作者',
        options: [{ value: 'user', label: '用户' }, { value: 'agent', label: 'Agent' }],
        value: EXTRA.auditActor || '',
      }],
      search: { placeholder: '搜索操作 / 接口', value: EXTRA.auditQ || '' },
      rows,
      pageSize: 30,
      page: Math.max(1, Number(res.page || EXTRA.auditPage || 1)),
      total,
      manual: true,
      countText: (n, all) => `共 ${all} 条 · 保留 ${res.retention_days || 90} 天`,
      emptyText: '暂无操作日志',
      actions: [{ label: '刷新日志', icon: 'refresh', iconMode: 'text', className: 'btn subtle', onClick: () => renderAuditPanel(container) }],
      onQuery: (st) => {
        EXTRA.auditQ = String(st.q || '').trim();
        EXTRA.auditActor = st.filters.actor || '';
        EXTRA.auditPage = 1;
        renderAuditPanel(container);
      },
      onPageChange: (page) => { EXTRA.auditPage = page; renderAuditPanel(container); },
      afterRender: () => { if (window.applyTableColumnAlign) window.applyTableColumnAlign(); },
    });
  }

  window.renderBackupPanel = renderBackupPanel;
  window.renderAuditPanel = renderAuditPanel;
})();
