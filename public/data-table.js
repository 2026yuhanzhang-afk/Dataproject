/* 标准数据表格：统一表标题、列名、排序、筛选、搜索、统计、新建、翻页和行操作。
 * 页面只传列定义、筛选配置和行数据，不再各自拼 toolbar / table / pager。
 *
 * window.DataTable.mount(host, {
 *   title, subtitle, titleActions: [{ label, className, onClick }],
 *   columns: [{ key, label, sortable, sortKey, sortValue, render, width, align,
 *               headerClass, cellClass }],
 *   filters: [{ type:'select', key, allLabel, options, value, match },
 *             { type:'dateRange', key, fromKey, toKey, from, to },
 *             { type:'custom', key, value, html(ctx), match(row,value,state),
 *               bind(host,ctx), reset(ctx) }],
 *   search: { placeholder, keys, value, getText, match },
 *   rows, rowKey, rowClass, rowAttrs, onRowClick,
 *   actions: [{ label, title, className, visible(ctx), onClick(ctx, btn) }],
 *   rowActions: [{ key, icon: 'info|edit|delete|play|ban|...', title, danger,
 *                  visible(row,ctx), disabled(row,ctx), onClick(row,ctx,btn) }],
 *   pageSize, page, total, manual, sortKey, sortDir, countText(n,total,state),
 *   emptyText, reset, onReset(ctx), onQuery(state,ctx),
 *   onPageChange(page,state,ctx), afterRender(host,ctx,pageRows)
 * });
 *
 * manual=true 时用于服务端分页/筛选：rows 只放当前页，total 为总条数，
 * 搜索、筛选、排序、翻页通过 onQuery / onPageChange 回调重新取数。
 * 行操作图标会自动带 ic-* 语义类，使用 ui-standard.css 的彩色标准。
 */
(function () {
  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const PAGER_FALLBACK = {
    prev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m9.8 3.4-4.6 4.6 4.6 4.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6.2 3.4 4.6 4.6-4.6 4.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const pagerIcon = (dir) => {
    const kind = dir === 'next' ? 'next' : 'back';
    return (window.uiGlobalActionIconSvg && window.uiGlobalActionIconSvg(kind)) || PAGER_FALLBACK[dir] || PAGER_FALLBACK.prev;
  };

  function optionList(list) {
    return (list || []).map((o) => (o && typeof o === 'object')
      ? { value: String(o.value == null ? '' : o.value), label: String(o.label == null ? o.value : o.label) }
      : { value: String(o == null ? '' : o), label: String(o == null ? '' : o) });
  }

  function pagerHtml(page, total) {
    const t = Math.max(1, Number(total) || 1);
    const current = Math.min(t, Math.max(1, Number(page) || 1));
    const btn = (label, target, disabled, extra = '') => {
      const gact = extra === 'prev' || extra === 'next'
        ? ` data-gact="${extra === 'next' ? 'next' : 'back'}" aria-label="${extra === 'prev' ? '上一页' : '下一页'}"`
        : '';
      return `<button type="button" class="fund-page-btn ${extra}" data-dt-page="${target}"${gact} ${disabled ? 'disabled' : ''}>${label}</button>`;
    };
    const nums = [];
    const from = Math.max(1, current - 2);
    const to = Math.min(t, current + 2);
    if (from > 1) nums.push(1);
    if (from > 2) nums.push('gap');
    for (let n = from; n <= to; n += 1) nums.push(n);
    if (to < t - 1) nums.push('gap');
    if (to < t) nums.push(t);
    let numbers = '';
    let prev = 0;
    nums.forEach((n) => {
      if (n === 'gap') { numbers += '<span class="fund-page-gap">…</span>'; prev = 0; return; }
      if (prev && n - prev > 1) numbers += '<span class="fund-page-gap">…</span>';
      numbers += btn(String(n), n, false, n === current ? 'on' : '');
      prev = n;
    });
    return `<div class="fund-pager dt-pager">
      <span class="fund-page-total">第 ${current} / ${t} 页</span>
      <div class="fund-page-nav">
        ${btn(pagerIcon('prev'), current - 1, current <= 1, 'prev')}
        ${numbers}
        ${btn(pagerIcon('next'), current + 1, current >= t, 'next')}
      </div>
    </div>`;
  }

  function asNumber(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function compareValues(a, b, dir) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;
    if (b == null) return -1;
    if (typeof a === 'number' && typeof b === 'number') return (a - b) * dir;
    const at = Date.parse(a);
    const bt = Date.parse(b);
    if (Number.isFinite(at) && Number.isFinite(bt)) return (at - bt) * dir;
    return String(a).localeCompare(String(b), 'zh-CN') * dir;
  }

  function sortRows(rows, columns, key, dir) {
    const col = (columns || []).find((c) => (c.sortKey || c.key) === key);
    if (!col) return rows;
    const d = dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const av = col.sortValue ? col.sortValue(a) : a[col.key];
      const bv = col.sortValue ? col.sortValue(b) : b[col.key];
      const an = asNumber(av);
      const bn = asNumber(bv);
      if (an != null || bn != null) return compareValues(an, bn, d);
      return compareValues(av, bv, d);
    });
  }

  function cellHtml(row, col, ctx) {
    if (typeof col.render === 'function') return col.render(row, ctx);
    const value = row[col.key];
    return value == null || value === '' ? '—' : esc(value);
  }

  function actionButton(action, row, ctx, kind) {
    if (typeof action.visible === 'function' && !action.visible(row, ctx)) return '';
    const key = String(action.key || 'action');
    const label = typeof action.title === 'function' ? action.title(row, ctx) : (action.title || action.label || key);
    const icon = typeof action.icon === 'function' ? action.icon(row, ctx) : action.icon;
    const disabled = typeof action.disabled === 'function' ? action.disabled(row, ctx) : action.disabled;
    const cls = `dt-action-btn icon-action ${icon ? 'ic-' + icon : ''} ${action.danger ? 'is-danger' : ''} ${action.className || ''}`.trim();
    const meta = icon && window.uiActionButtonMeta ? window.uiActionButtonMeta(icon) : null;
    const metaAttrs = meta ? ` data-act-cat="${meta.cat}" data-act-hover="${esc(meta.hover || 'darken')}" data-act-click="${esc(meta.click || 'press')}" style="${meta.style || `--act-color:${meta.color}`}"` : '';
    const id = ctx.rowKey(row);
    const attrs = `data-dt-${kind}="${esc(key)}" data-dt-row="${esc(id)}" ${disabled ? 'disabled' : ''}${metaAttrs}`;
    let inner = action.html || '';
    if (!inner && icon && typeof window.uiTableActionIconSvg === 'function') {
      inner = window.uiTableActionIconSvg(icon);
    }
    if (!inner && icon && typeof window.iconAction === 'function') {
      inner = window.iconAction(icon, '', label);
      // iconAction 自带 button 外壳时只取内部图标，避免按钮嵌套
      const m = inner.match(/^<button[^>]*>([\s\S]*)<\/button>$/i);
      if (m) inner = m[1];
    }
    if (!inner) inner = esc(action.glyph || label);
    return `<button type="button" class="${cls}" ${attrs} title="${esc(label)}" aria-label="${esc(label)}">${inner}</button>`;
  }

  function renderFilters(filters, ctx) {
    return (filters || []).map((f) => {
      if (!f) return '';
      if (f.type === 'custom') return typeof f.html === 'function' ? f.html(ctx) : (f.html || '');
      if (f.type === 'dateRange') {
        const from = ctx.state.filters[f.fromKey] || f.from || '';
        const to = ctx.state.filters[f.toKey] || f.to || '';
        return `<label class="fund-date-slice inv-date-range" title="${esc(f.title || '日期范围')}">
          <input type="date" data-dt-filter="${esc(f.fromKey)}" aria-label="${esc(f.fromLabel || '开始日期')}" value="${esc(from)}" />
          <span>至</span>
          <input type="date" data-dt-filter="${esc(f.toKey)}" aria-label="${esc(f.toLabel || '结束日期')}" value="${esc(to)}" />
        </label>`;
      }
      const key = f.key || f.id;
      const value = ctx.state.filters[key] == null ? '' : ctx.state.filters[key];
      const opts = optionList(f.options);
      return `<select class="inv-filter-select dt-filter-select" data-dt-filter="${esc(key)}" aria-label="${esc(f.aria || f.allLabel || '筛选')}" title="${esc(f.title || f.allLabel || '筛选')}">
        <option value="">${esc(f.allLabel || '全部')}</option>
        ${opts.map((o) => `<option value="${esc(o.value)}" ${o.value === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
      </select>`;
    }).join('');
  }

  function mount(host, config) {
    if (!host) return null;
    const cfg = config || {};
    const columns = Array.isArray(cfg.columns) ? cfg.columns : [];
    const rowActions = Array.isArray(cfg.rowActions) ? cfg.rowActions : [];
    const pageSize = Math.max(1, Number(cfg.pageSize) || 10);
    const state = {
      page: Math.max(1, Number(cfg.page) || 1),
      q: cfg.search && cfg.search.value != null ? String(cfg.search.value) : '',
      sortKey: cfg.sortKey || '',
      sortDir: cfg.sortDir || 'desc',
      filters: {},
      total: Number(cfg.total || 0),
    };
    (cfg.filters || []).forEach((f) => {
      if (!f) return;
      if (f.type === 'custom') {
        if (f.key) state.filters[f.key] = f.value == null ? '' : String(f.value);
        return;
      }
      if (f.type === 'dateRange') {
        state.filters[f.fromKey] = f.from || '';
        state.filters[f.toKey] = f.to || '';
      } else {
        const key = f.key || f.id;
        if (key) state.filters[key] = f.value == null ? '' : String(f.value);
      }
    });

    let rows = Array.isArray(cfg.rows) ? cfg.rows : [];
    let destroyed = false;

    const ctx = {
      state,
      get rows() { return rows; },
      rowKey: (row) => (typeof cfg.rowKey === 'function' ? cfg.rowKey(row) : (cfg.rowKey ? row[cfg.rowKey] : row.id)),
      esc,
    };

    const filteredRows = () => {
      if (cfg.manual) return [...rows];
      let list = [...rows];
      (cfg.filters || []).forEach((f) => {
        if (!f) return;
        if (f.type === 'custom') {
          if (typeof f.match === 'function') list = list.filter((row) => f.match(row, state.filters[f.key], state));
          return;
        }
        if (typeof f.match === 'function') {
          const value = f.type === 'dateRange'
            ? { from: state.filters[f.fromKey], to: state.filters[f.toKey] }
            : state.filters[f.key || f.id];
          list = list.filter((row) => f.match(row, value, state));
        } else if (f.type === 'dateRange') {
          const from = state.filters[f.fromKey];
          const to = state.filters[f.toKey];
          const field = f.key;
          if (from) list = list.filter((row) => String(row[field] || '').slice(0, 10) >= from);
          if (to) list = list.filter((row) => String(row[field] || '').slice(0, 10) <= to);
        } else {
          const key = f.key || f.id;
          const value = state.filters[key];
          if (value) list = list.filter((row) => String(row[key] == null ? '' : row[key]) === String(value));
        }
      });
      const q = String(state.q || '').trim().toLowerCase();
      if (q) {
        const search = cfg.search || {};
        const keys = search.keys || [];
        const hay = typeof search.getText === 'function'
          ? rows.map(search.getText)
          : null;
        list = list.filter((row, idx) => {
          if (typeof search.match === 'function') return search.match(row, q);
          const text = hay ? hay[rows.indexOf(row)] : keys.map((k) => row[k]).filter(Boolean).join(' ');
          return String(text || '').toLowerCase().includes(q);
        });
      }
      if (state.sortKey) list = sortRows(list, columns, state.sortKey, state.sortDir);
      return list;
    };

    const render = () => {
      if (destroyed) return;
      const list = filteredRows();
      const totalCount = cfg.manual ? Math.max(0, Number(state.total || 0)) : list.length;
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      state.page = Math.min(totalPages, Math.max(1, state.page));
      const pageRows = cfg.manual ? list : list.slice((state.page - 1) * pageSize, state.page * pageSize);
      const allColumns = rowActions.length
        ? [...columns, { key: '__actions', label: cfg.actionLabel || '操作', className: 'dt-col-actions', headerClass: 'dt-col-actions', cellClass: 'dt-col-actions', width: cfg.actionWidth || '92px', align: 'center', render: (row) => rowActions.map((a) => actionButton(a, row, ctx, 'row-act')).join('') }]
        : columns;
      const colspan = allColumns.length;
      const tableHead = allColumns.map((col) => {
        const sortKey = col.sortKey || col.key;
        const sortable = col.sortable && sortKey;
        const active = sortable && state.sortKey === sortKey;
        const token = active ? (state.sortDir === 'asc' ? '↑' : '↓') : '↕';
        const style = col.width ? ` style="width:${esc(col.width)}"` : '';
        const cls = `${col.headerClass || ''} ${col.align ? 'ui-align-' + col.align : ''}`.trim();
        return `<th class="${cls}"${style}>${sortable
          ? `<button type="button" class="fund-sort-btn dt-sort-btn ${active ? 'active' : ''}" data-dt-sort="${esc(sortKey)}">${esc(col.label || '')}<span>${token}</span></button>`
          : esc(col.label || '')}</th>`;
      }).join('');
      const tableBody = pageRows.length ? pageRows.map((row) => {
        const id = ctx.rowKey(row);
        const trCls = typeof cfg.rowClass === 'function' ? cfg.rowClass(row, ctx) : (cfg.rowClass || '');
        const trAttrs = typeof cfg.rowAttrs === 'function' ? cfg.rowAttrs(row, ctx) : (cfg.rowAttrs || '');
        return `<tr class="${esc(trCls)}${cfg.onRowClick ? ' dt-row-clickable' : ''}" data-dt-row-id="${esc(id)}" ${trAttrs}>
          ${allColumns.map((col) => {
            const style = col.width ? ` style="width:${esc(col.width)}"` : '';
            const cls = `${col.cellClass || ''} ${col.align ? 'ui-align-' + col.align : ''}`.trim();
            return `<td class="${cls}"${style}>${cellHtml(row, col, ctx)}</td>`;
          }).join('')}
        </tr>`;
      }).join('') : `<tr><td colspan="${colspan}" class="empty">${esc(cfg.emptyText || '暂无符合条件的数据')}</td></tr>`;
      const countText = typeof cfg.countText === 'function' ? cfg.countText(list.length, totalCount, state) : `共 ${totalCount} 条`;
      const minTableWidth = allColumns.reduce((sum, col) => sum + (parseFloat(col.width) || 0), 0);
      const tableStyle = minTableWidth > 0 ? ` style="min-width:${Math.round(minTableWidth)}px"` : '';
      const title = cfg.title
        ? `<div class="dt-titlebar"><div class="dt-title-main"><h3>${esc(cfg.title)}</h3></div><div class="dt-title-actions" data-dt-title-actions></div></div>`
        : '';
      const resetMeta = window.uiActionButtonMeta ? window.uiActionButtonMeta('reset') : null;
      const resetIcon = (window.uiTableActionIconSvg && window.uiTableActionIconSvg('reset'))
        || '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.7"/><path d="M13.2 2.6v4h-4"/></svg>';
      const searchIcon = (window.uiGlobalActionIconSvg && window.uiGlobalActionIconSvg('search'))
        || '<svg class="inv-search-icon" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="5.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 15l5.2 5.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
      const resetAttrs = resetMeta
        ? ` data-act-cat="${resetMeta.cat}" data-act-hover="${esc(resetMeta.hover || 'darken')}" data-act-click="${esc(resetMeta.click || 'press')}" style="${resetMeta.style || `--act-color:${resetMeta.color}`}"`
        : '';
      host.classList.add('card', 'dt-card');
      host.innerHTML = `${title}
        <div class="dt-toolbar inv-toolbar">
          <div class="inv-toolbar-left">
            ${renderFilters(cfg.filters, ctx)}
            ${(cfg.filters || []).length && cfg.reset !== false ? `<button class="inv-reset-btn dt-reset" type="button" data-dt-reset title="重置筛选" aria-label="重置筛选"${resetAttrs}>${resetIcon}</button>` : ''}
          </div>
          <div class="inv-toolbar-right">
            ${cfg.search ? `<label class="inv-search"><input data-dt-search placeholder="${esc(cfg.search.placeholder || '搜索')}" autocomplete="off" value="${esc(state.q)}" />${cfg.searchIcon || searchIcon}</label>` : ''}
            <span class="inv-count dt-count">${esc(countText)}</span>
            <span class="dt-toolbar-actions" data-dt-actions></span>
          </div>
        </div>
        <div class="fund-table-wrap dt-table-wrap">
          <table class="fund-table dt-table"${tableStyle}>
            <thead><tr>${tableHead}</tr></thead>
            <tbody>${tableBody}</tbody>
          </table>
        </div>
        ${pagerHtml(state.page, totalPages)}`;

      // 标题栏操作
      const titleActions = host.querySelector('[data-dt-title-actions]');
      if (titleActions) {
        (cfg.titleActions || []).forEach((action) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = action.className || 'btn btn-ghost btn-sm';
          b.textContent = action.label || action.title || '';
          b.addEventListener('click', () => { if (typeof action.onClick === 'function') action.onClick(ctx, b); });
          titleActions.appendChild(b);
          if (action.kind && typeof window.decorateGlobalActionElement === 'function') {
            window.decorateGlobalActionElement(b, action.kind, {
              mode: action.mode || 'text',
              label: action.iconLabel || b.textContent,
            });
          }
        });
      }
      // 右上角主要操作（如新建）
      const actionsBox = host.querySelector('[data-dt-actions]');
      if (actionsBox) {
        (cfg.actions || []).forEach((action) => {
          if (typeof action.visible === 'function' && !action.visible(ctx)) return;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = action.className || 'btn btn-new';
          b.textContent = action.label || action.title || '新建';
          if (action.icon && typeof window.decorateGlobalActionElement === 'function') {
            window.decorateGlobalActionElement(b, action.icon, { mode: action.iconMode || 'textbtn', label: action.label || action.title || '新建' });
          }
          b.addEventListener('click', () => { if (typeof action.onClick === 'function') action.onClick(ctx, b); });
          actionsBox.appendChild(b);
        });
      }
      // 筛选
      host.querySelectorAll('[data-dt-filter]').forEach((el) => {
        el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'change', () => {
          state.filters[el.dataset.dtFilter] = el.value;
          state.page = 1;
          if (cfg.manual) { if (typeof cfg.onQuery === 'function') cfg.onQuery(state, ctx); return; }
          render();
        });
      });
      // 搜索
      const search = host.querySelector('[data-dt-search]');
      if (search) {
        let timer = null;
        search.addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            state.q = search.value;
            state.page = 1;
            if (cfg.manual) { if (typeof cfg.onQuery === 'function') cfg.onQuery(state, ctx); return; }
            render();
          }, 180);
        });
      }
      // 重置
      host.querySelector('[data-dt-reset]')?.addEventListener('click', () => {
        (cfg.filters || []).forEach((f) => {
          if (!f) return;
          if (f.type === 'custom') {
            if (f.key) state.filters[f.key] = f.value == null ? '' : String(f.value);
            if (typeof f.reset === 'function') f.reset(ctx);
            return;
          }
          if (f.type === 'dateRange') {
            state.filters[f.fromKey] = f.from || '';
            state.filters[f.toKey] = f.to || '';
          } else {
            state.filters[f.key || f.id] = f.value == null ? '' : String(f.value);
          }
        });
        state.q = '';
        state.page = 1;
        if (cfg.sortKey) { state.sortKey = cfg.sortKey; state.sortDir = cfg.sortDir || 'desc'; }
        if (typeof cfg.onReset === 'function') cfg.onReset(ctx);
        if (cfg.manual) { if (typeof cfg.onQuery === 'function') cfg.onQuery(state, ctx); return; }
        render();
      });
      // 排序
      host.querySelectorAll('[data-dt-sort]').forEach((b) => b.addEventListener('click', () => {
        const key = b.dataset.dtSort;
        if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else { state.sortKey = key; state.sortDir = 'desc'; }
        state.page = 1;
        if (cfg.manual) { if (typeof cfg.onQuery === 'function') cfg.onQuery(state, ctx); return; }
        render();
      }));
      // 翻页
      host.querySelectorAll('[data-dt-page]').forEach((b) => b.addEventListener('click', () => {
        const page = Number(b.dataset.dtPage || 0);
        if (page > 0 && page !== state.page) {
          state.page = page;
          if (cfg.manual) { if (typeof cfg.onPageChange === 'function') cfg.onPageChange(page, state, ctx); return; }
          render();
        }
      }));
      // 行操作
      host.querySelectorAll('[data-dt-row-act]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = rowActions.find((a) => String(a.key) === b.dataset.dtRowAct);
        const row = rows.find((r) => String(ctx.rowKey(r)) === b.dataset.dtRow);
        if (action && row && typeof action.onClick === 'function') action.onClick(row, ctx, b);
      }));
      // 行点击
      if (typeof cfg.onRowClick === 'function') {
        host.querySelectorAll('tr[data-dt-row-id]').forEach((tr) => {
          tr.addEventListener('click', (e) => {
            if (e.target.closest('button, a')) return;
            const row = rows.find((r) => String(ctx.rowKey(r)) === tr.dataset.dtRowId);
            if (row) cfg.onRowClick(row, ctx, tr);
          });
        });
      }
      // 自定义筛选/插槽绑定
      (cfg.filters || []).forEach((f) => {
        if (f && f.type === 'custom' && typeof f.bind === 'function') f.bind(host, ctx);
      });
      if (typeof cfg.afterRender === 'function') cfg.afterRender(host, ctx, pageRows);
    };
    ctx.refresh = render;

    const api = {
      render,
      refresh: render,
      getState: () => state,
      getRows: () => rows,
      setRows: (next) => { rows = Array.isArray(next) ? next : []; render(); },
      destroy: () => { destroyed = true; host.innerHTML = ''; },
      context: ctx,
    };
    render();
    return api;
  }

  window.DataTable = {
    mount,
    pagerHtml,
    esc,
    optionList,
    sortRows,
  };
})();
