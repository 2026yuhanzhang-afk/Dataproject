/* 相关记忆：四类页面共用的渲染与交互。
   - 个人助理、项目协同、基金协同、运营协同都调用同一套 HTML / 事件。
   - 创建者或管理员才显示编辑、删除；成员可新增和提取。 */
(function () {
  const icon = (key, fallback) => {
    try {
      if (typeof window.globalIconSvg === 'function') return window.globalIconSvg(key);
    } catch {}
    return fallback || '';
  };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const shortDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toTimeString().slice(0, 5);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  const html = ({ items = [], viewer = {}, pool }) => {
    const canCreate = Boolean(viewer.can_create);
    const canManage = Boolean(viewer.can_manage);
    const list = items.length
      ? items.map((m) => `
        <div class="rel-mem-item" data-memory-id="${esc(m.id)}">
          <p class="rel-mem-text">${esc(m.content)}</p>
          <div class="rel-mem-meta">
            <span>${esc(m.created_by_name || '')}${m.created_at ? ' · ' + shortDate(m.created_at) : ''}</span>
            ${canManage ? `<span class="rel-mem-item-acts">
              <button type="button" data-mem-edit title="修改" aria-label="修改">${icon('edit', '✎')}</button>
              <button type="button" data-mem-del title="删除" aria-label="删除">${icon('delete', '×')}</button>
            </span>` : ''}
          </div>
        </div>`).join('')
      : '<div class="rel-mem-empty">暂无记忆</div>';
    return `
      <section class="rel-mem" data-rel-mem data-pool="${esc(pool)}">
        <div class="rel-mem-head">
          <div class="rel-mem-title"><b>相关记忆</b><em>${items.length}</em></div>
          <div class="rel-mem-tools">
            ${canCreate ? `<button type="button" data-mem-capture title="提取本对话中的铁律与必须要求" aria-label="提取本对话中的铁律与必须要求">${icon('search', '⌕')}</button>` : ''}
            ${canCreate ? `<button type="button" data-mem-add title="新增相关记忆" aria-label="新增相关记忆">${icon('add', '+')}</button>` : ''}
          </div>
        </div>
        <div class="rel-mem-list">${list}</div>
      </section>`;
  };

  const editorHtml = (value = '') => `
    <div class="rel-mem-editor">
      <textarea maxlength="2000" placeholder="请输入">${esc(value)}</textarea>
      <div class="rel-mem-editor-acts">
        <button type="button" data-mem-save>${icon('save', '')}<span>保存</span></button>
        <button type="button" data-mem-cancel>${icon('cancel', '')}<span>取消</span></button>
      </div>
    </div>`;

  function mount(el, opts) {
    if (!el) return;
    const { apiPath, pool, items = [], viewer = {} } = opts;
    let current = items.slice();
    let editingId = '';

    const paint = () => {
      el.innerHTML = html({ items: current.filter((m) => m.pool === pool), viewer, pool });
      wire();
    };

    const reload = async () => {
      const res = await api(apiPath);
      current = (res.data && res.data.memories) || [];
      paint();
    };

    const closeEditor = () => {
      editingId = '';
      paint();
    };

    const openCreate = () => {
      if (el.querySelector('.rel-mem-editor')) return;
      const list = el.querySelector('.rel-mem-list');
      if (!list) return;
      list.insertAdjacentHTML('afterbegin', editorHtml(''));
      const box = list.querySelector('.rel-mem-editor');
      const input = box.querySelector('textarea');
      input.focus();
      box.querySelector('[data-mem-save]').addEventListener('click', async () => {
        const content = input.value.trim();
        if (!content) return input.focus();
        try {
          const res = await api(apiPath, { method: 'POST', body: { pool, content } });
          current = (res.data && res.data.memories) || current;
          paint();
          if (window.kbTip) window.kbTip('已新增');
        } catch (e) { if (window.kbTip) window.kbTip(e.message, 'err'); }
      });
      box.querySelector('[data-mem-cancel]').addEventListener('click', closeEditor);
    };

    const openEdit = (id) => {
      const mem = current.find((m) => m.id === id);
      if (!mem) return;
      editingId = id;
      const item = el.querySelector(`[data-memory-id="${id}"]`);
      if (!item) return;
      item.innerHTML = editorHtml(mem.content);
      const input = item.querySelector('textarea');
      input.focus();
      item.querySelector('[data-mem-save]').addEventListener('click', async () => {
        const content = input.value.trim();
        if (!content) return input.focus();
        try {
          const res = await api(`${apiPath}/${id}`, { method: 'PUT', body: { content } });
          current = (res.data && res.data.memories) || current;
          paint();
          if (window.kbTip) window.kbTip('已保存');
        } catch (e) { if (window.kbTip) window.kbTip(e.message, 'err'); }
      });
      item.querySelector('[data-mem-cancel]').addEventListener('click', closeEditor);
    };

    const capture = async () => {
      try {
        const res = await api(`${apiPath}/capture`, { method: 'POST', body: { pool } });
        const n = Number((res.data && res.data.inserted) || 0);
        current = (res.data && res.data.memories) || current;
        paint();
        if (window.kbTip) window.kbTip(n ? `已提取 ${n} 条` : '没有提取到新的记忆');
      } catch (e) { if (window.kbTip) window.kbTip(e.message, 'err'); }
    };

    function wire() {
      el.querySelector('[data-mem-add]')?.addEventListener('click', openCreate);
      el.querySelector('[data-mem-capture]')?.addEventListener('click', capture);
      el.querySelectorAll('[data-memory-id]').forEach((item) => {
        item.querySelector('[data-mem-edit]')?.addEventListener('click', () => openEdit(item.dataset.memoryId));
        item.querySelector('[data-mem-del]')?.addEventListener('click', async () => {
          if (!window.confirm('删除这条相关记忆？')) return;
          try {
            const res = await api(`${apiPath}/${item.dataset.memoryId}`, { method: 'DELETE' });
            current = (res.data && res.data.memories) || current.filter((m) => m.id !== item.dataset.memoryId);
            paint();
            if (window.kbTip) window.kbTip('已删除');
          } catch (e) { if (window.kbTip) window.kbTip(e.message, 'err'); }
        });
      });
    }

    paint();
    return { reload };
  }

  window.RelatedMemories = { html, mount };
})();
