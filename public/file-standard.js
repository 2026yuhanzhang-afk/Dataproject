/* 标准文件模块：统一的文件列表行与内嵌预览入口。
 * 项目协同资源池与个人助理云文档共用，避免两套文件列表和预览交互分叉。 */
(function () {
  const esc = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const TYPES = {
    word: { label: 'Word', glyph: 'W' },
    ppt: { label: 'PowerPoint', glyph: 'P' },
    excel: { label: 'Excel', glyph: 'X' },
    pdf: { label: 'PDF', glyph: 'PDF' },
    md: { label: 'Markdown', glyph: 'M' },
    image: { label: '图片', glyph: 'IMG' },
    video: { label: '视频', glyph: '▶' },
    audio: { label: '音频', glyph: '♫' },
    text: { label: '文本', glyph: 'TXT' },
    other: { label: '文件', glyph: '▤' },
  };

  function metaOf(item) {
    const source = String(item.iconName || item.fileName || item.file_url || item.name || item.title || '');
    const ext = (source.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const e = ext.toLowerCase();
    let kind = 'other';
    if (['doc', 'docx'].includes(e)) kind = 'word';
    else if (['ppt', 'pptx', 'pps', 'ppsx'].includes(e)) kind = 'ppt';
    else if (['xls', 'xlsx', 'xlsm', 'csv', 'tsv'].includes(e)) kind = 'excel';
    else if (e === 'pdf') kind = 'pdf';
    else if (['md', 'markdown'].includes(e)) kind = 'md';
    else if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(e)) kind = 'image';
    else if (['mp4', 'm4v', 'mov', 'avi', 'webm', 'mkv', 'wmv', 'flv'].includes(e)) kind = 'video';
    else if (['mp3', 'm4a', 'wav', 'aac', 'ogg'].includes(e)) kind = 'audio';
    else if (['txt', 'log', 'json', 'xml', 'yaml', 'yml'].includes(e)) kind = 'text';
    return { kind, ext, ...TYPES[kind] };
  }

  function displayName(item) {
    const raw = String((item && (item.name || item.title || item.file_name || item.fileName)) || '文档').trim();
    return raw.replace(/\.(docx?|pptx?|xlsx?|xlsm|csv|tsv|pdf|md|markdown|png|jpe?g|gif|webp|bmp|svg|txt|log|json|xml|ya?ml|mp4|m4v|mov|avi|webm|mkv|wmv|flv|mp3|m4a|wav|aac|ogg)$/i, '').trim() || raw || '文档';
  }

  function fileIcon(item) {
    const m = metaOf(item);
    const raw = String(item.iconName || item.fileName || item.file_url || item.name || item.title || '');
    if (typeof window.uiDocIcon === 'function' && raw) {
      return `<span class="file-std-ico file-${m.kind} docs-ico" title="${esc(m.label)}">${window.uiDocIcon(raw)}</span>`;
    }
    return `<span class="file-std-ico file-${m.kind}" title="${esc(m.label)}">${esc(m.glyph)}</span>`;
  }

  const ICONS = {
    eye: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.8 8s2.5-4.2 6.2-4.2S14.2 8 14.2 8s-2.5 4.2-6.2 4.2S1.8 8 1.8 8Z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
    more: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.4" cy="8" r="1.15" fill="currentColor"/><circle cx="8" cy="8" r="1.15" fill="currentColor"/><circle cx="12.6" cy="8" r="1.15" fill="currentColor"/></svg>',
    quote: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.3 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1M14.8 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    download: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5v8.2M6.5 8.8 10 12.3l3.5-3.5M4.2 16h11.6"/></svg>',
    trash: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 6h11.2M8 3.7h4M6 6l.6 10.3h6.8L14 6M8.2 9v4.3M11.8 9v4.3"/></svg>',
  };

  function actionButton(action, id) {
    const key = String(action.key || 'more');
    const label = action.title || action.label || key;
    const docIcon = typeof window.uiDocActionSvgForKey === 'function' ? window.uiDocActionSvgForKey(key) : '';
    return `<button class="file-std-btn file-std-${esc(key)}${key === 'quote' ? ' quote' : ''}${action.danger ? ' danger' : ''}" type="button"
      data-file-act="${esc(key)}" data-file-id="${esc(id)}" ${action.attrs || ''}
      title="${esc(label)}" aria-label="${esc(label)}">${action.html || docIcon || ICONS[key] || ICONS.more}</button>`;
  }

  function row(item, opts) {
    const o = opts || {};
    const id = item.id == null ? '' : String(item.id);
    const name = item.name || displayName(item);
    const meta = item.meta ? `<small>${esc(item.meta)}</small>` : '';
    const actions = (item.actions || o.actions || []).map((a) => actionButton(a, id)).join('');
    return `<div class="file-std-row${o.className ? ' ' + o.className : ''}" data-file-id="${esc(id)}" ${o.rowAttrs || ''} title="双击查看文档">
      ${fileIcon(item)}
      <div class="file-std-main"><b title="${esc(item.title || item.name || name)}">${esc(name)}</b>${meta}</div>
      ${actions ? `<div class="file-std-actions">${actions}</div>` : ''}
    </div>`;
  }

  function list(items, opts) {
    const o = opts || {};
    const rowOpts = Object.assign({}, o, { className: '' });
    const rows = (items || []).map((item) => row(item, rowOpts)).join('');
    return `<div class="file-std-list${o.className ? ' ' + o.className : ''}">${rows}</div>`;
  }

  function bind(root, handlers) {
    if (!root) return;
    const h = handlers || {};
    root.querySelectorAll('[data-file-act]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof h.onAction === 'function') h.onAction(btn.dataset.fileAct, btn.dataset.fileId, btn);
      });
    });
    root.querySelectorAll('.file-std-row').forEach((el) => {
      el.addEventListener('dblclick', (e) => {
        if (e.target.closest('[data-file-act], button, a')) return;
        if (typeof h.onOpen === 'function') h.onOpen(el.dataset.fileId, el);
      });
    });
  }

  function preview(opts) {
    if (!opts || !opts.host || !window.CollabDocTools || typeof window.CollabDocTools.openViewer !== 'function') return null;
    const next = Object.assign({}, opts);
    if (next.quoteEnabled == null) next.quoteEnabled = false;
    if (next.showShot == null) next.showShot = true;
    if (next.showFocus == null) next.showFocus = true;
    if (next.showDownload == null) next.showDownload = true;
    if (next.showPrint == null) next.showPrint = true;
    return window.CollabDocTools.openViewer(next);
  }

  window.FileStandard = {
    esc,
    metaOf,
    displayName,
    fileIcon,
    row,
    list,
    bind,
    preview,
  };
})();
