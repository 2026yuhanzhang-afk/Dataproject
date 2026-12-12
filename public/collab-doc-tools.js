/* 协同文档工具：内嵌查看、引用批阅、知识库手动匹配、资源操作菜单 */
(function () {
  const esc3 = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toast = (msg, type) => {
    if (typeof kbTip === 'function') kbTip(msg, type);
    else if (type === 'err') console.warn(msg);
  };
  let newCollabIconSeq = 0;
  function newCollabIcon() {
    const id = `collab-new-mask-${++newCollabIconSeq}`;
    return `<svg class="collab-new-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><circle cx="19" cy="19" r="4.4" fill="#000"/></mask></defs>
      <path d="M5.2 4h13.6A3.2 3.2 0 0 1 22 7.2v6.8a3.2 3.2 0 0 1-3.2 3.2H9.4L5.2 20v-3H5.2A3.2 3.2 0 0 1 2 13.8V7.2A3.2 3.2 0 0 1 5.2 4Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" mask="url(#${id})"/>
      <circle cx="8.2" cy="10.8" r="1.15" fill="currentColor"/>
      <circle cx="12" cy="10.8" r="1.15" fill="currentColor"/>
      <circle cx="15.8" cy="10.8" r="1.15" fill="currentColor"/>
      <path d="M19 16.6v4.8M16.6 19h4.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    </svg>`;
  }

  const FILE_TYPES = {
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
  function fileKindSvg(kind) {
    if (kind === 'video') {
      return '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.4" y="3.4" width="9.4" height="9.2" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.25"/><path d="M11 6.3 14.2 4.7v6.6l-3.2-1.6Z" fill="currentColor"/><path d="M4.4 5.5 8.5 8 4.4 10.5Z" fill="currentColor"/></svg>';
    }
    if (kind === 'audio') {
      return '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2.8 6.4v3.2M5.4 4.4v7.2M8 2.8v10.4M10.6 5.2v5.6M13.2 6.8v2.4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>';
    }
    return '';
  }
  function fileMetaFor(r) {
    const raw = String((r && (r.file_name || r.file_url || r.kb_path || r.title || r.name)) || '');
    const ext = (raw.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i) || [])[1] || '';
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
    return { kind, ext, ...FILE_TYPES[kind] };
  }
  function resourceIcon(r) {
    const meta = fileMetaFor(r);
    const raw = String((r && (r.file_name || r.file_url || r.kb_path || r.title || r.name)) || '');
    if (typeof window.uiDocIcon === 'function') {
      return `<span class="collab-file-ico file-${meta.kind} docs-ico" title="${esc3(meta.label)}">${window.uiDocIcon(raw)}</span>`;
    }
    if (meta.kind === 'image') {
      return `<span class="collab-file-ico file-image" title="图片"><svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1.25" y="1.25" width="13.5" height="13.5" rx="1.6" fill="#ffffff" stroke="#9fb3c8" stroke-width="1"/><circle cx="10.9" cy="5.1" r="1.55" fill="#f7c948"/><path d="M2.45 12.45 6.15 7.35 8.95 11.15 10.95 8.15 13.55 12.45Z" fill="#75a7c9"/><path d="M2.45 12.45 5.55 8.15 8.85 12.45Z" fill="#4f7fa5"/><path d="M2.6 13.2h10.8" stroke="#607f99" stroke-width=".7" opacity=".55"/></svg></span>`;
    }
    if (meta.kind === 'video' || meta.kind === 'audio') {
      return `<span class="collab-file-ico file-${meta.kind}" title="${esc3(meta.label)}">${fileKindSvg(meta.kind)}</span>`;
    }
    return `<span class="collab-file-ico file-${meta.kind}" title="${esc3(meta.label)}">${esc3(meta.glyph)}</span>`;
  }
  function withFileToken(url) {
    const raw = String(url || '');
    if (!/^\/(?:api\/kb\/file\b|api\/assistant\/files\/[^/]+\/(?:raw\b|pages\/[^/]+\b))/.test(raw)) return raw;
    if (/[?&]token=/.test(raw)) return raw;
    let token = '';
    try { token = localStorage.getItem('oa_token') || ''; } catch { /* ignore */ }
    if (!token) return raw;
    return raw + (raw.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token);
  }
  function resourceDisplayName(r) {
    const raw = String((r && (r.title || r.file_name || r.name)) || '文档').trim();
    return raw.replace(/\.(docx?|pptx?|xlsx?|xlsm|csv|tsv|pdf|md|markdown|png|jpe?g|gif|webp|bmp|svg|txt|log|json|xml|ya?ml|mp4|m4v|mov|avi|webm|mkv|wmv|flv|mp3|m4a|wav|aac|ogg)$/i, '').trim() || raw || '文档';
  }
  function avatarInner(name, avatar) {
    const initial = String(name || '·').trim().slice(0, 1) || '·';
    const src = String(avatar || '').trim();
    if (!src) return esc3(initial);
    return `<span class="collab-avatar-fb">${esc3(initial)}</span><img class="collab-avatar-img" src="${esc3(src)}" alt="" loading="lazy" onerror="this.style.display='none'" />`;
  }

  function placeCaret(el, atStart) {
    if (!el) return;
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(Boolean(atStart));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch { /* ignore */ }
  }

  function clearInputRefs(input) {
    if (!input) return;
    input.querySelectorAll('.collab-input-ref').forEach((el) => {
      let gap = el.nextSibling;
      while (gap && gap.nodeType === 1 && gap.classList && gap.classList.contains('ref-chip-gap')) {
        const next = gap.nextSibling;
        gap.remove();
        gap = next;
      }
      el.remove();
    });
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function refBoundaryEmpty(tail, atStart, anchorNode, anchorOffset) {
    try {
      const range = document.createRange();
      range.selectNodeContents(tail);
      if (atStart) range.setEnd(anchorNode, anchorOffset);
      else range.setStart(anchorNode, anchorOffset);
      return !String(range.toString() || '').replace(/\u200b/g, '').trim();
    } catch {
      return false;
    }
  }

  function onRefKeydown(e) {
    if (e.key !== 'Backspace' && e.key !== 'Delete') return;
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const input = e.currentTarget;
    const sel = window.getSelection();
    if (!input || !sel || !sel.rangeCount || !sel.isCollapsed) return;
    const anchor = sel.anchorNode;
    if (!anchor || !input.contains(anchor)) return;
    const anchorEl = anchor.nodeType === 1 ? anchor : anchor.parentElement;
    const tail = anchorEl && anchorEl.closest('[data-ref-tail]');
    if (!tail || !input.contains(tail)) return;
    const tailText = String(tail.innerText || '').replace(/\u200b/g, '').trim();
    const block = e.key === 'Backspace' ? tail.previousElementSibling : tail.nextElementSibling;
    if (!block || !block.classList.contains('collab-input-ref')) return;
    if (tailText && !refBoundaryEmpty(tail, e.key === 'Backspace', anchor, sel.anchorOffset)) return;
    e.preventDefault();
    block.remove();
    placeCaret(tail, e.key === 'Backspace');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    toast('已删除该条引用');
  }

  function bindInputRefKeys(input) {
    if (!input) return;
    if (window.RefChip) window.RefChip.bindEditor(input);
  }

  let openMenuEl = null;
  let openMenuHandler = null;
  let lastViewerTitle = null;
  function closeActionMenu() {
    if (openMenuEl) openMenuEl.remove();
    openMenuEl = null;
    if (openMenuHandler) document.removeEventListener('click', openMenuHandler, true);
    openMenuHandler = null;
  }

  function openActionMenu(anchor, items) {
    closeActionMenu();
    if (!anchor || !items || !items.length) return;
    const menu = document.createElement('div');
    menu.className = 'collab-action-menu';
    menu.innerHTML = items.map((it, i) => {
      const docIcon = typeof window.uiDocActionSvgByLabel === 'function' ? window.uiDocActionSvgByLabel(it.label) : '';
      const iconHtml = docIcon || it.icon || '';
      return `<button type="button" data-idx="${i}" class="${it.danger ? 'danger' : ''}">
        ${iconHtml ? `<span>${iconHtml}</span>` : ''}<b>${esc3(it.label)}</b>${it.hint ? `<small>${esc3(it.hint)}</small>` : ''}
      </button>`;
    }).join('');
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px';
    menu.style.top = Math.min(r.bottom + 6, window.innerHeight - h - 8) + 'px';
    openMenuEl = menu;
    menu.querySelectorAll('[data-idx]').forEach((b) => b.addEventListener('click', () => {
      const item = items[Number(b.dataset.idx)];
      closeActionMenu();
      if (item && typeof item.action === 'function') item.action();
    }));
    setTimeout(() => {
      openMenuHandler = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeActionMenu(); };
      document.addEventListener('click', openMenuHandler, true);
    }, 0);
  }

  /* ------------------------------------------------------------ 知识库手动匹配 */
  async function openKbMatch(opts) {
    const listUrl = opts.listUrl;
    const saveUrl = opts.saveUrl;
    let docs = [];
    try {
      const d = await api(listUrl);
      docs = Array.isArray(d.data) ? d.data : [];
    } catch (err) {
      toast(err.message, 'err');
      return;
    }
    const selected = new Set(docs.filter((d) => d.selected).map((d) => d.path));
    const opened = new Set(selected);
    let showHidden = false;
    let query = '';
    let saving = false;

    const mask = document.createElement('div');
    mask.className = 'modal-mask kb-match-mask';
    mask.innerHTML = `<div class="modal kb-match-modal">
      <div class="kb-match-head">
        <div><h3>手动匹配知识库文档</h3><p>勾选后显示在资源池，取消勾选即隐藏；可随时恢复。</p></div>
        <button class="uf-modal-x" type="button" data-kb-close aria-label="关闭">✕</button>
      </div>
      <div class="kb-match-toolbar">
        <label class="kb-match-search"><input id="kbMatchSearch" type="search" placeholder="搜索文档标题、路径或标签" autocomplete="off" /></label>
        <button class="kb-match-toggle" type="button" id="kbMatchToggle">显示隐藏文档</button>
      </div>
      <div class="kb-match-summary"><span id="kbMatchCount"></span><em>已匹配的文档会出现在右侧「知识库文档」中</em></div>
      <div class="kb-match-list" id="kbMatchList"></div>
      <div class="kb-match-foot">
        <span>取消勾选并保存后，文档将从资源池隐藏，不会被删除。</span>
        <div><button class="btn subtle" type="button" data-kb-close>取消</button><button class="btn" type="button" id="kbMatchSave">保存匹配</button></div>
      </div>
    </div>`;
    document.body.appendChild(mask);

    const close = () => mask.remove();
    const visibleDocs = () => {
      const kw = query.trim().toLowerCase();
      const source = kw ? docs : (showHidden ? docs : docs.filter((d) => opened.has(d.path)));
      if (!kw) return source;
      return source.filter((d) => [d.title, d.path, d.doc_type, d.category, ...(Array.isArray(d.tags) ? d.tags : [])]
        .join(' ').toLowerCase().includes(kw));
    };
    const paint = () => {
      const toggle = mask.querySelector('#kbMatchToggle');
      toggle.classList.toggle('on', showHidden);
      toggle.setAttribute('aria-pressed', showHidden ? 'true' : 'false');
      toggle.textContent = showHidden ? '隐藏未匹配文档' : '显示隐藏文档';
      mask.querySelector('#kbMatchCount').innerHTML = `已选 <b>${selected.size}</b> 篇 · 当前显示 <b>${visibleDocs().length}</b> 篇`;
      const list = visibleDocs();
      const box = mask.querySelector('#kbMatchList');
      if (!list.length) {
        box.innerHTML = `<div class="kb-match-empty">${query ? '没有匹配的文档，可调整搜索词' : (showHidden ? '知识库暂无可用文档' : '当前没有已匹配文档，点击「显示隐藏文档」开始选择')}</div>`;
      } else {
        box.innerHTML = list.map((d) => {
          const isSelected = selected.has(d.path);
          return `<label class="kb-match-row ${isSelected ? 'selected' : ''}">
            <input type="checkbox" value="${esc3(d.path)}" ${isSelected ? 'checked' : ''} />
            <span class="kb-match-ico">${esc3((d.doc_type || 'md').toUpperCase())}</span>
            <span class="kb-match-main"><b>${esc3(d.title || d.path)}</b><small>${esc3(d.path)}${Array.isArray(d.tags) && d.tags.length ? ' · ' + esc3(d.tags.join(' / ')) : ''}</small></span>
            <em class="${isSelected ? 'on' : ''}">${isSelected ? '已匹配' : '隐藏'}</em>
          </label>`;
        }).join('');
      }
      box.querySelectorAll('input[type=checkbox]').forEach((cb) => cb.addEventListener('change', () => {
        if (cb.checked) selected.add(cb.value); else selected.delete(cb.value);
        paint();
      }));
    };
    mask.querySelector('#kbMatchSearch').addEventListener('input', (e) => { query = e.target.value; paint(); });
    mask.querySelector('#kbMatchToggle').addEventListener('click', () => { showHidden = !showHidden; paint(); });
    mask.querySelectorAll('[data-kb-close]').forEach((b) => b.addEventListener('click', close));
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelector('#kbMatchSave').addEventListener('click', async (e) => {
      if (saving) return;
      saving = true;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '保存中…';
      try {
        const res = await api(saveUrl, { method: 'PUT', body: { paths: [...selected] } });
        toast(`知识库匹配已保存，共显示 ${(res.data && res.data.selected) || selected.size} 篇`);
        close();
        if (typeof opts.onSaved === 'function') opts.onSaved();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = '保存匹配';
        saving = false;
      }
    });
    paint();
  }

  /* ------------------------------------------------------------ 文档内嵌查看与批阅 */
  /* ------------------------------------------------------------ Office 风格预览 */
  const OFFICE_TABS = {
    word: ['文件', '开始', '插入', '绘制', '设计', '布局', '引用', '审阅', '视图'],
    ppt: ['文件', '开始', '插入', '设计', '切换', '动画', '幻灯片放映', '审阅', '视图'],
    excel: ['文件', '开始', '插入', '页面布局', '公式', '数据', '审阅', '视图'],
  };
  const colName = (i) => {
    let n = Number(i) + 1;
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  };
  const officeTabs = (kind) => {
    const tabs = OFFICE_TABS[kind] || [];
    return `<div class="office-tabs"><span class="office-tab office-file">文件</span>${tabs.slice(1).map((t, i) => `<span class="office-tab ${i === 0 ? 'active' : ''}">${esc3(t)}</span>`).join('')}<span class="office-tabs-right">自动保存</span></div>`;
  };
  const officeGroup = (label, html) => `<div class="office-rg"><div class="office-rg-body">${html}</div><em>${esc3(label)}</em></div>`;
  const officeRibbon = (kind) => {
    if (kind === 'word') {
      return `<div class="office-ribbon">
        ${officeGroup('剪贴板', '<span class="office-big-tool">▣</span><span class="office-tool-label">粘贴</span>')}
        ${officeGroup('字体', '<div class="office-rline"><span class="office-fontbox">等线</span><span class="office-fontbox">11</span></div><div class="office-rline"><span class="office-mini b">B</span><span class="office-mini i">I</span><span class="office-mini u">U</span><span class="office-mini">A</span></div>')}
        ${officeGroup('段落', '<div class="office-rline"><span class="office-mini">≡</span><span class="office-mini">☰</span><span class="office-mini">¶</span></div><div class="office-rline"><span class="office-mini">左</span><span class="office-mini">中</span><span class="office-mini">右</span></div>')}
        ${officeGroup('样式', '<span class="office-style-chip"><b>Aa</b><i>AaBbCc</i></span><span class="office-style-chip alt">标题 1</span>')}
        ${officeGroup('编辑', '<span class="office-mini">⌕</span><span class="office-tool-label">查找</span>')}
      </div>`;
    }
    if (kind === 'ppt') {
      return `<div class="office-ribbon">
        ${officeGroup('幻灯片', '<div class="office-rline"><span class="office-mini p">＋</span><span class="office-mini">▤</span><span class="office-mini">↺</span></div><span class="office-tool-label">新建 · 版式 · 重设</span>')}
        ${officeGroup('字体', '<div class="office-rline"><span class="office-fontbox">等线</span><span class="office-fontbox">18</span></div><div class="office-rline"><span class="office-mini b">B</span><span class="office-mini i">I</span><span class="office-mini u">U</span></div>')}
        ${officeGroup('段落', '<div class="office-rline"><span class="office-mini">≡</span><span class="office-mini">☰</span><span class="office-mini">↔</span></div><span class="office-tool-label">对齐 · 项目符号</span>')}
        ${officeGroup('绘图', '<span class="office-shape-tools"><i></i><i></i><i></i></span><span class="office-tool-label">形状 · 排列</span>')}
        ${officeGroup('编辑', '<span class="office-mini">⌕</span><span class="office-tool-label">查找</span>')}
      </div>`;
    }
    return `<div class="office-ribbon">
      ${officeGroup('剪贴板', '<span class="office-big-tool green">▣</span><span class="office-tool-label">粘贴</span>')}
      ${officeGroup('字体', '<div class="office-rline"><span class="office-fontbox">等线</span><span class="office-fontbox">11</span></div><div class="office-rline"><span class="office-mini b">B</span><span class="office-mini i">I</span><span class="office-mini u">U</span></div>')}
      ${officeGroup('对齐', '<div class="office-rline"><span class="office-mini">左</span><span class="office-mini">中</span><span class="office-mini">右</span></div><span class="office-tool-label">自动换行</span>')}
      ${officeGroup('数字', '<div class="office-rline"><span class="office-mini">¥</span><span class="office-mini">%</span><span class="office-mini">.0</span></div><span class="office-tool-label">常规 · 货币</span>')}
      ${officeGroup('样式', '<span class="office-style-chip"><b>单元格</b><i>条件格式</i></span>')}
      ${officeGroup('单元格', '<span class="office-mini">Σ</span><span class="office-tool-label">插入 · 删除</span>')}
    </div>`;
  };

  function wordBlockHtml(block, index, seenTitle) {
    if (block.type === 'table') {
      const rows = block.rows || [];
      return `<div class="office-word-table-wrap"><table class="office-word-table"><tbody>${rows.map((r, ri) => `<tr class="${ri === 0 ? 'head' : ''}">${(r || []).map((c) => `<td>${esc3(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    const style = String(block.style || '');
    const isTitle = style === 'title' || (!seenTitle && index === 0 && (Number(block.size || 0) >= 14 || String(block.text || '').length <= 48));
    const isSubtitle = style === 'subtitle' || (isTitle === false && seenTitle && Number(block.size || 0) > 0 && Number(block.size || 0) <= 10 && block.align === 'center');
    const cls = isTitle ? 'office-word-title' : (isSubtitle ? 'office-word-subtitle' : (style === 'h1' ? 'office-word-h1' : (style === 'h2' ? 'office-word-h2' : (style === 'h3' ? 'office-word-h3' : (block.bullet ? 'office-word-li' : 'office-word-p')))));
    const runs = Array.isArray(block.runs) && block.runs.length ? block.runs : [{ text: block.text || '' }];
    const inline = runs.map((r) => {
      const css = [];
      if (r.bold) css.push('font-weight:700');
      if (r.italic) css.push('font-style:italic');
      if (r.color) css.push(`color:${r.color}`);
      if (r.size) css.push(`font-size:${Math.max(8, Math.min(32, Number(r.size)))}pt`);
      return `<span${css.length ? ` style="${css.join(';')}"` : ''}>${esc3(r.text || '')}</span>`;
    }).join('') || esc3(block.text || '');
    const align = block.align === 'center' || block.align === 'right' ? ` style="text-align:${block.align}"` : '';
    return `<p class="${cls}"${align}>${block.bullet ? '<span class="office-word-bullet">•</span>' : ''}${inline}</p>`;
  }

  function renderOfficeWord(data) {
    let blocks = Array.isArray(data.blocks) && data.blocks.length ? data.blocks : null;
    if (!blocks) {
      blocks = String(data.text || '').split('\n').filter((l) => l.trim()).map((line, i) => ({
        type: 'paragraph', text: line, style: i === 0 ? 'title' : (/^[一二三四五六七八九十]+、/.test(line) ? 'h1' : (/^[•·]/.test(line) ? 'bullet' : 'normal')),
        bullet: /^[•·]/.test(line), align: i === 0 ? 'center' : '', runs: [],
      }));
    }
    let seenTitle = false;
    const html = blocks.map((b, i) => {
      const before = seenTitle;
      const blockHtml = wordBlockHtml(b, i, before);
      if (b.type === 'paragraph' && !seenTitle && (b.style === 'title' || i === 0)) seenTitle = true;
      return blockHtml;
    }).join('');
    const text = blocks.filter((b) => b.type === 'paragraph').map((b) => b.text || '').join(' ');
    const chars = text.replace(/\s/g, '').length;
    return `<div class="office-shell office-word">
      ${officeTabs('word')}${officeRibbon('word')}
      <div class="office-work office-word-work">
        <div class="office-ruler"><span></span></div>
        <div class="office-word-page"><div class="office-word-doc">${html}</div><div class="office-word-footer">第 1 页，共 1 页</div></div>
      </div>
      <div class="office-status"><span>页面 1 / 1</span><span>${chars} 个字</span><span class="office-zoom">100%</span></div>
    </div>`;
  }

  function pptShapeHtml(shape, idx) {
    const p = shape || {};
    const css = [`left:${Number(p.x || 0).toFixed(3)}%`, `top:${Number(p.y || 0).toFixed(3)}%`, `width:${Number(p.w || 100).toFixed(3)}%`, `height:${Number(p.h || 10).toFixed(3)}%`];
    if (p.fill) css.push(`background:${p.fill}`);
    const paragraphs = Array.isArray(p.paragraphs) ? p.paragraphs : [];
    const text = paragraphs.map((para) => {
      const fs = para.size ? (Number(para.size) / 960 * 100 * 1.6) : 2.4;
      const st = [`font-size:${Math.max(1.4, Math.min(6.8, fs)).toFixed(3)}cqw`];
      if (para.bold) st.push('font-weight:700');
      if (para.color) st.push(`color:${para.color}`);
      if (para.align === 'ctr' || para.align === 'center') st.push('text-align:center');
      else if (para.align === 'r' || para.align === 'right') st.push('text-align:right');
      return `<p style="${st.join(';')}">${esc3(para.text || '')}</p>`;
    }).join('');
    return `<div class="office-ppt-shape ${p.fill && !text ? 'fill' : ''}" style="${css.join(';')}" data-shape="${idx}">${text}</div>`;
  }

  function renderOfficePpt(data) {
    let slides = Array.isArray(data.slides) ? data.slides : [];
    if (!slides.length) return '<div class="office-empty">幻灯片无内容</div>';
    const sw = Number(data.width) || 12192000;
    const sh = Number(data.height) || 6858000;
    const ratio = `${sw} / ${sh}`;
    const thumbs = slides.map((s, i) => {
      const head = (s.shapes || []).flatMap((x) => (x.paragraphs || []).map((p) => p.text)).filter(Boolean).slice(0, 3);
      return `<button type="button" class="office-ppt-thumb ${i === 0 ? 'active' : ''}" data-office-slide-target="${i}" title="第 ${i + 1} 页">
        <span>${i + 1}</span><div class="office-ppt-thumb-canvas" style="background:${s.background || '#fff'}">${head.map((t) => `<em>${esc3(String(t).slice(0, 28))}</em>`).join('')}</div>
      </button>`;
    }).join('');
    const canvases = slides.map((s, i) => `<div class="office-ppt-slide ${i === 0 ? 'active' : ''}" data-office-slide="${i}">
      <div class="office-slide-canvas" style="aspect-ratio:${ratio};background:${s.background || '#fff'}">
        ${(s.shapes || []).map(pptShapeHtml).join('')}
      </div></div>`).join('');
    return `<div class="office-shell office-ppt">
      ${officeTabs('ppt')}${officeRibbon('ppt')}
      <div class="office-work office-ppt-work">
        <aside class="office-ppt-rail">${thumbs}</aside>
        <div class="office-ppt-main">
          <div class="office-ppt-bar"><b data-office-slide-label>幻灯片 1 / ${slides.length}</b><div class="office-ppt-nav"><button type="button" data-gact="back" data-office-ppt-prev title="上一页">${window.globalIconSvg ? window.globalIconSvg('back') : '‹'}</button><button type="button" data-gact="back" data-office-ppt-next title="下一页">${window.globalIconSvg ? window.globalIconSvg('back') : '›'}</button></div></div>
          <div class="office-ppt-stage">${canvases}</div>
        </div>
      </div>
      <div class="office-status"><span>幻灯片 <b data-office-slide-status>1</b> / ${slides.length}</span><span>版式 16:9</span><span class="office-zoom">适应窗口</span></div>
    </div>`;
  }

  function renderOfficeExcel(data) {
    const sheets = Array.isArray(data.sheets) ? data.sheets : [];
    if (!sheets.length) return '<div class="office-empty">表格无内容</div>';
    const tabs = sheets.map((s, i) => `<button type="button" class="office-xl-tab ${i === 0 ? 'active' : ''}" data-office-sheet-target="${i}">${esc3(s.name || `Sheet${i + 1}`)}</button>`).join('');
    const panes = sheets.map((sheet, si) => {
      const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
      const cols = Math.min(18, Math.max(Number(sheet.max_col) || 1, rows.reduce((m, r) => Math.max(m, (r || []).length), 1), 6));
      const rowCount = Math.min(40, Math.max(18, rows.length + 2));
      let body = '';
      for (let ri = 0; ri < rowCount; ri += 1) {
        const row = rows[ri] || [];
        body += `<tr><th class="office-xl-rowno">${ri + 1}</th>${Array.from({ length: cols }, (_, ci) => {
          const val = row[ci] == null ? '' : row[ci];
          const ref = `${colName(ci)}${ri + 1}`;
          return `<td class="office-xl-cell ${ri === 0 && ci === 0 ? 'is-active' : ''}" data-ref="${ref}" title="${esc3(String(val))}">${esc3(String(val))}</td>`;
        }).join('')}</tr>`;
      }
      const firstCell = rows[0] && rows[0][0] != null ? String(rows[0][0]) : '';
      return `<section class="office-xl-sheet ${si === 0 ? 'active' : ''}" data-office-sheet="${si}">
        <div class="office-xl-grid-wrap"><table class="office-xl-grid"><thead><tr><th class="office-xl-corner"></th>${Array.from({ length: cols }, (_, ci) => `<th>${colName(ci)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
      </section>`;
    }).join('');
    return `<div class="office-shell office-excel">
      ${officeTabs('excel')}${officeRibbon('excel')}
      <div class="office-xl-bar"><span class="office-xl-name" data-office-xl-name>A1</span><span class="office-xl-fx">fx</span><span class="office-xl-formula" data-office-xl-formula>${esc3(String((sheets[0].rows && sheets[0].rows[0] && sheets[0].rows[0][0]) || ''))}</span></div>
      <div class="office-work office-xl-work">${panes}</div>
      <div class="office-xl-tabs"><div class="office-xl-tab-list">${tabs}<span class="office-xl-add" title="新建工作表">＋</span></div><span class="office-xl-ready">就绪</span></div>
      <div class="office-status"><span>工作表 1 / ${sheets.length}</span><span>${esc3(sheets[0].name || '')}</span><span class="office-zoom">100%</span></div>
    </div>`;
  }

  function wireOfficePreview(body) {
    let slide = 0;
    const setSlide = (i) => {
      const slides = body.querySelectorAll('.office-ppt-slide');
      if (!slides.length) return;
      slide = Math.max(0, Math.min(slides.length - 1, i));
      slides.forEach((el, idx) => el.classList.toggle('active', idx === slide));
      body.querySelectorAll('.office-ppt-thumb').forEach((el, idx) => el.classList.toggle('active', idx === slide));
      const label = body.querySelector('[data-office-slide-label]');
      const status = body.querySelector('[data-office-slide-status]');
      if (label) label.textContent = `幻灯片 ${slide + 1} / ${slides.length}`;
      if (status) status.textContent = String(slide + 1);
    };
    body.addEventListener('click', (e) => {
      const thumb = e.target.closest('[data-office-slide-target]');
      if (thumb) { setSlide(Number(thumb.dataset.officeSlideTarget)); return; }
      if (e.target.closest('[data-office-ppt-prev]')) { setSlide(slide - 1); return; }
      if (e.target.closest('[data-office-ppt-next]')) { setSlide(slide + 1); return; }
      const sheetTarget = e.target.closest('[data-office-sheet-target]');
      if (sheetTarget) {
        const idx = Number(sheetTarget.dataset.officeSheetTarget);
        body.querySelectorAll('.office-xl-sheet').forEach((el, i) => el.classList.toggle('active', i === idx));
        body.querySelectorAll('.office-xl-tab').forEach((el, i) => el.classList.toggle('active', i === idx));
        const name = body.querySelector('[data-office-xl-name]');
        const formula = body.querySelector('[data-office-xl-formula]');
        if (name) name.textContent = 'A1';
        if (formula) formula.textContent = (body.querySelector('.office-xl-sheet.active .office-xl-cell')?.innerText || '');
        return;
      }
      const cell = e.target.closest('.office-xl-cell');
      if (cell) {
        body.querySelectorAll('.office-xl-cell.is-active').forEach((el) => el.classList.remove('is-active'));
        cell.classList.add('is-active');
        const name = body.querySelector('[data-office-xl-name]');
        const formula = body.querySelector('[data-office-xl-formula]');
        if (name) name.textContent = cell.dataset.ref || '';
        if (formula) formula.textContent = cell.innerText || '';
      }
    });
  }

  function renderDocBody(data, resource, baseFileUrl) {
    const kind = data.kind || 'other';
    const fileUrl = withFileToken(data.url || baseFileUrl || resource.file_url || '');
    const mediaName = resourceDisplayName({ name: data.name, file_name: resource.file_name, title: resource.title });
    const extSource = [data.url, baseFileUrl, resource.file_url, resource.file_name, resource.kb_path, data.path].filter(Boolean).join(' ');
    if (kind === 'md') {
      if (typeof renderMd === 'function') return `<div class="collab-doc-md md-body">${renderMd(data.text || '', resource.kb_path || resource.file_name || '')}</div>`;
      return `<pre class="collab-doc-text">${esc3(data.text || '')}</pre>`;
    }
    if (kind === 'text') return `<pre class="collab-doc-text">${esc3(data.text || '')}</pre>`;
    if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx') {
      if (window.CollabOfficePreview) return window.CollabOfficePreview.shell(kind);
      return `<div class="office-render-error"><b>Office 渲染组件未加载</b><p>请刷新页面后重试。</p></div>`;
    }
    if (kind === 'image' || (/\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/i.test(extSource) && fileUrl)) {
      return `<figure class="collab-doc-figure"><img src="${esc3(fileUrl)}" alt="${esc3(resource.title || '')}" /><figcaption>点击图片即可引用</figcaption></figure>`;
    }
    if ((kind === 'video' || /\.(mp4|m4v|mov|avi|webm|mkv|wmv|flv)(\?|#|$)/i.test(extSource)) && fileUrl) {
      const aviNote = /\.avi(\?|#|$)/i.test(data.ext || extSource)
        ? `<div class="collab-doc-media-warn">浏览器可能无法解码 AVI 容器，可<a href="${esc3(fileUrl + (fileUrl.includes('?') ? '&' : '?') + 'download=1')}" target="_blank" rel="noopener">下载原件</a>播放。</div>`
        : '';
      return `<div class="collab-doc-media"><video controls preload="metadata" src="${esc3(fileUrl)}"></video><div class="collab-doc-media-tip">${esc3(data.ext || '视频')} · ${esc3(mediaName)}</div>${aviNote}</div>`;
    }
    if ((kind === 'audio' || /\.(mp3|m4a|wav|aac|ogg)(\?|#|$)/i.test(extSource)) && fileUrl) {
      return `<div class="collab-doc-media collab-doc-media-audio"><div class="collab-doc-media-name">${esc3(mediaName)}</div><audio controls preload="metadata" src="${esc3(fileUrl)}"></audio><div class="collab-doc-media-tip">${esc3(data.ext || '音频')} · 支持拖动进度</div></div>`;
    }
    if (kind === 'pdf') {
      const pages = Array.isArray(data.pages) ? data.pages : [];
      if (pages.length) {
        return `<div class="collab-doc-pdf-text">${pages.map((p) => {
          const pw = Number(p.width) || 595;
          const ph = Number(p.height) || 842;
          return `<section class="collab-pdf-page" style="aspect-ratio:${pw}/${ph}">
            <img src="${esc3(withFileToken(p.image || ''))}" alt="PDF 第 ${esc3(p.page || '')} 页" draggable="false" />
            <div class="collab-pdf-lines">${(p.lines || []).map((l) => `<span class="collab-pdf-line" style="left:${(Number(l.x) / pw * 100).toFixed(3)}%;top:${(Number(l.y) / ph * 100).toFixed(3)}%;width:${(Number(l.w) / pw * 100).toFixed(3)}%;height:${(Number(l.h) / ph * 100).toFixed(3)}%;font-size:${Math.max(1, Number(l.size) || 1)}px;font-size:${(Math.max(1, Number(l.size) || 1) / pw * 100).toFixed(3)}cqw">${esc3(l.text)}</span>`).join('')}</div>
          </section>`;
        }).join('')}</div>`;
      }
      return `<div class="collab-doc-pdf-wrap"><iframe class="collab-doc-pdf" src="${esc3(fileUrl)}#toolbar=1&amp;navpanes=0" title="${esc3(resource.title || 'PDF')}"></iframe><p class="collab-doc-note">PDF 使用浏览器原生阅读器打开；如需引用段落，建议下载原件或上传可解析的文本版本。</p></div>`;
    }
    return `<div class="collab-doc-fallback">
      <div class="collab-doc-fallback-ico">▫</div>
      <b>${esc3(data.error || '该类型暂不支持在线解析')}</b>
      <p>可在新窗口打开原件查看，或上传 Markdown / Word / Excel / PPT / 文本文件。</p>
      ${fileUrl ? `<a class="btn sm" href="${esc3(fileUrl)}" target="_blank" rel="noopener">打开原件</a>` : ''}
    </div>`;
  }

  function printViewer(wrap, body, title) {
    if (!wrap || !body || !body.isConnected) {
      toast('文档尚未加载完成，请稍后再试', 'err');
      return;
    }
    if (document.body.classList.contains('doc-printing')) return;
    const parent = wrap.parentNode;
    const next = wrap.nextSibling;
    const oldTitle = document.title;
    const landscape = Boolean(body.querySelector('.office-ppt, .office-excel'));
    document.body.classList.add('doc-printing');
    document.body.classList.toggle('doc-print-landscape', landscape);
    wrap.classList.add('doc-print-standalone');
    document.body.appendChild(wrap);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('doc-printing', 'doc-print-landscape');
      wrap.classList.remove('doc-print-standalone');
      document.title = oldTitle;
      if (parent && wrap.parentNode === document.body) {
        if (next && next.parentNode === parent) parent.insertBefore(wrap, next);
        else parent.appendChild(wrap);
      }
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(() => {
      try {
        document.title = `${title || '文档'} - 打印`;
        window.print();
      } catch (err) {
        toast('浏览器未允许打印', 'err');
        cleanup();
      }
      setTimeout(cleanup, 800);
    }, 80);
  }

  function openViewer(opts) {
    const host = opts.host;
    if (!host) return;
    host.querySelectorAll('.kb-loading').forEach((el) => el.remove());
    const title = String(opts.title || '文档');
    const quoteEnabled = opts.quoteEnabled !== false;
    const showShot = opts.showShot !== false;
    const showFocus = opts.showFocus !== false;
    const showDownload = opts.showDownload !== false;
    const showPrint = opts.showPrint !== false;
    const readOnly = Boolean(opts.readOnly);
    const notifySelection = (sel) => {
      try { if (typeof opts.onSelection === 'function') opts.onSelection(sel); } catch { /* ignore */ }
    };
    const notifySelectionClear = () => {
      try { if (typeof opts.onSelectionClear === 'function') opts.onSelectionClear(); } catch { /* ignore */ }
    };
    const input = opts.inputSelector ? document.querySelector(opts.inputSelector) : null;
    bindInputRefKeys(input);
    /* 新预览打开前清掉遗留的引用气泡/右键菜单，避免多个预览各留一个气泡 */
    document.querySelectorAll('.collab-doc-quote-bubble, .collab-doc-ctxmenu').forEach((el) => {
      el.classList.remove('show');
      el.remove();
    });
    const old = host.querySelector('.collab-doc-viewer');
    const switching = (lastViewerTitle && lastViewerTitle !== title) || (old && old.dataset.docTitle !== title);
    if (switching) clearInputRefs(input);
    lastViewerTitle = title;
    if (old) old.remove();
    const prevScroll = host.scrollTop;
    host.classList.add('doc-viewing');
    host.scrollTop = 0;
    const headMeta = fileMetaFor(opts.resource || { title });
    const headRaw = String((opts.resource && (opts.resource.file_name || opts.resource.file_url || opts.resource.kb_path || opts.resource.title || opts.resource.name)) || title || '');
    const headIconSvg = typeof window.uiDocIcon === 'function' ? window.uiDocIcon(headRaw) : '';
    const wrap = document.createElement('div');
    wrap.className = 'collab-doc-viewer';
    wrap.dataset.docTitle = title;
    /* 让全局右键引用认得出「这是一份文档」：预览区里任意位置右键可引用全文，
       选中文字后右键可「引用选中内容」（会先带文档、再带这段文字）。 */
    const docRefId = String((opts.resource && (opts.resource.kb_path || opts.resource.file_url
      || opts.resource.file_name || opts.resource.title || opts.resource.name)) || title || '');
    wrap.dataset.refKind = 'doc-full';
    wrap.dataset.refDoc = docRefId;
    wrap.dataset.refLabel = title;
    const gico = (kind, fallback) => (typeof window.uiGlobalActionIconSvg === 'function' ? window.uiGlobalActionIconSvg(kind) : fallback);
    wrap.innerHTML = `<div class="collab-doc-viewer-head">
      <div class="collab-doc-head-ico file-head-${headMeta.kind}${headIconSvg ? ' has-doc-svg' : ''}" title="${esc3(headMeta.label)}">${headIconSvg || fileKindSvg(headMeta.kind) || esc3(headMeta.glyph)}</div>
      <div class="collab-doc-head-title"><b>${esc3(title)}</b></div>
      ${showShot ? `<button class="collab-doc-shot-icon" type="button" data-doc-shot title="截图引用" aria-label="截图引用">
        ${gico('shot', '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="7" y="8" width="10" height="8" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>')}
      </button>` : ''}
      ${showFocus ? `<button class="collab-doc-focus-icon" type="button" data-doc-focus title="专注模式" aria-label="专注模式">${gico('focus', '⤢')}</button>` : ''}
      ${showDownload ? `<button class="collab-doc-download-icon" type="button" data-doc-download title="下载原件" aria-label="下载原件">
        ${gico('download', '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5v8M6.6 8.2 10 11.6l3.4-3.4M4.2 16h11.6"/></svg>')}
      </button>` : ''}
      <button class="collab-doc-ask-icon" type="button" data-doc-ask title="引用这份文档，问我的助理" aria-label="问我的助理">
        ${gico('assistant', '✧')}
      </button>
      ${showPrint ? `<button class="collab-doc-print-icon" type="button" data-doc-print title="打印" aria-label="打印">
        ${gico('print', '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 7V4h8v3M4 7h12a1.5 1.5 0 0 1 1.5 1.5v6H15v2H5v-2H2.5v-6A1.5 1.5 0 0 1 4 7Z"/><path d="M6 12h8v4H6zM14.8 9.6h.8"/></svg>')}
      </button>` : ''}
      <button class="collab-doc-close-icon" type="button" data-doc-close title="关闭预览" aria-label="关闭预览">${gico('close', '✕')}</button>
    </div>
    <div class="collab-doc-body"><div class="collab-doc-loading">正在读取文档…</div></div>`;
    host.appendChild(wrap);
    wrap.querySelectorAll('[data-doc-shot], [data-doc-focus], [data-doc-download], [data-doc-print], [data-doc-ask]').forEach((b) => {
      if (typeof window.decorateGlobalActionElement !== 'function') return;
      const key = b.hasAttribute('data-doc-shot') ? 'shot'
        : b.hasAttribute('data-doc-focus') ? 'focus'
          : b.hasAttribute('data-doc-download') ? 'download'
            : b.hasAttribute('data-doc-ask') ? 'assistant' : 'print';
      window.decorateGlobalActionElement(b, key, { mode: 'icon' });
    });
    wrap.querySelector('[data-doc-ask]')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cands = (window.RefCore && window.RefCore.resolve(wrap)) || [];
      const docCand = cands.find((c) => c.kind === 'doc-full');
      if (docCand && window.AssistantDock && typeof window.AssistantDock.quote === 'function') {
        window.AssistantDock.quote([docCand]);
        return;
      }
      if (window.kbTip) window.kbTip('助理未加载，请刷新页面', 'err');
    });

    const docClose = wrap.querySelector('[data-doc-close]');
    if (docClose && typeof window.decorateGlobalActionElement === 'function') window.decorateGlobalActionElement(docClose, 'close', { mode: 'icon', label: '关闭预览' });

    const body = wrap.querySelector('.collab-doc-body');
    let pending = null;
    let bubble = null;
    let destroyed = false;
    let selLayer = null;
    let customRange = null;
    let selState = null;
    let excelSel = null;
    let ignoreNextClick = false;
    let ctxMenu = null;
    let ctxDismiss = null;
    let bubbleDismiss = null;
    let shotLayer = null;
    let shotState = null;
    let shotKeyHandler = null;
    const focusShell = host.closest('.collab-shell');
    const focusKb = host.closest('.kb-wrap');
    const focusTarget = opts.focusTarget || focusShell || focusKb;
    let kbFocusSnapshot = null;
    const setKbFocusChat = (on) => {
      if (!focusKb) return;
      const info = focusKb.querySelector('#kbInfo');
      if (!info) return;
      if (on) {
        const activeTab = info.querySelector('.kb-info-tab.active');
        /* 知识库已取消内嵌助理，标签只剩「文献信息」；没有标签时就用 info */
        kbFocusSnapshot = {
          wasOpen: info.classList.contains('show'),
          tab: activeTab ? activeTab.dataset.kbtab || 'info' : 'info',
        };
        info.classList.add('show');
        const focusTab = info.querySelector(`[data-kbtab="${kbFocusSnapshot.tab}"]`);
        if (focusTab) focusTab.click();
      } else if (kbFocusSnapshot) {
        info.classList.toggle('show', Boolean(kbFocusSnapshot.wasOpen));
        const restoreTab = info.querySelector(`[data-kbtab="${kbFocusSnapshot.tab}"]`);
        if (restoreTab) restoreTab.click();
        kbFocusSnapshot = null;
      }
    };

    const close = () => {
      if (destroyed) return;
      destroyed = true;
      notifySelectionClear();
      if (bubble) bubble.remove();
      if (bubbleDismiss) document.removeEventListener('pointerdown', bubbleDismiss, true);
      if (ctxDismiss) document.removeEventListener('mousedown', ctxDismiss);
      if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
      if (shotLayer) stopShotLayer();
      wrap.remove();
      if (focusKb) focusKb.querySelectorAll('.kb-focus-entry').forEach((el) => el.remove());
      host.classList.remove('doc-viewing');
      if (focusShell) focusShell.classList.remove('doc-focus');
      if (focusKb) {
        const wasFocus = focusKb.classList.contains('doc-focus');
        focusKb.classList.remove('doc-focus');
        if (wasFocus) setKbFocusChat(false);
      }
      if (focusTarget && focusTarget !== focusShell && focusTarget !== focusKb) focusTarget.classList.remove('doc-focus');
      host.scrollTop = prevScroll;
      if (typeof opts.onClose === 'function') opts.onClose();
    };
    wrap.querySelectorAll('[data-doc-close]').forEach((b) => b.addEventListener('click', close));
    const focusBtn = wrap.querySelector('[data-doc-focus]');
    if (focusBtn && focusKb) {
      const kbTabs = focusKb.querySelector('.kb-tabs');
      if (kbTabs) {
        focusBtn.classList.add('kb-focus-entry');
        kbTabs.insertBefore(focusBtn, kbTabs.firstChild);
      }
    }
    if (focusBtn) focusBtn.addEventListener('click', () => {
      if (!focusTarget) return;
      const on = !focusTarget.classList.contains('doc-focus');
      if (focusKb) setKbFocusChat(on);
      focusTarget.classList.toggle('doc-focus', on);
      focusBtn.classList.toggle('on', on);
      focusBtn.title = on ? '退出专注模式' : '专注模式';
      focusBtn.setAttribute('aria-label', on ? '退出专注模式' : '专注模式');
    });
    if (focusBtn && focusTarget && focusTarget.classList.contains('doc-focus')) {
      focusBtn.classList.add('on');
      focusBtn.title = '退出专注模式';
    }

    const downloadBtn = wrap.querySelector('[data-doc-download]');
    if (downloadBtn) downloadBtn.addEventListener('click', () => {
      if (typeof opts.onDownload === 'function') {
        opts.onDownload();
        return;
      }
      const href = String(opts.fileUrl || '');
      if (!href) { toast('暂无可下载的原件', 'err'); return; }
      const a = document.createElement('a');
      a.href = withFileToken(href);
      a.download = String(opts.resource?.file_name || opts.resource?.name || title || 'download');
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
    const printBtn = wrap.querySelector('[data-doc-print]');
    if (printBtn) printBtn.addEventListener('click', () => printViewer(wrap, body, title));

    const clearExcelHighlight = () => {
      body.querySelectorAll('.office-excel-cell.is-range, .office-excel-cell.is-range-start, .office-excel-colhead.is-range, .office-excel-rowno.is-range').forEach((el) => {
        el.classList.remove('is-range', 'is-range-start');
      });
    };
    const clearSelectionVisual = () => {
      customRange = null;
      if (selLayer && selLayer.parentNode) selLayer.parentNode.removeChild(selLayer);
      selLayer = null;
    };
    const ensureSelLayer = () => {
      if (!selLayer || !body.contains(selLayer)) {
        selLayer = document.createElement('div');
        selLayer.className = 'collab-doc-sel-layer';
        body.appendChild(selLayer);
      }
      return selLayer;
    };
    const drawCustomSelection = (range) => {
      const layer = ensureSelLayer();
      const bodyRect = body.getBoundingClientRect();
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
      layer.style.height = Math.max(body.scrollHeight, body.clientHeight) + 'px';
      layer.innerHTML = rects.map((r) => `<i style="left:${(r.left - bodyRect.left + body.scrollLeft).toFixed(1)}px;top:${(r.top - bodyRect.top + body.scrollTop).toFixed(1)}px;width:${r.width.toFixed(1)}px;height:${r.height.toFixed(1)}px"></i>`).join('');
      layer.style.display = rects.length ? 'block' : 'none';
    };
    const caretAtPoint = (x, y) => {
      let range = null;
      try {
        if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
        else if (document.caretPositionFromPoint) {
          const pos = document.caretPositionFromPoint(x, y);
          if (pos) {
            range = document.createRange();
            range.setStart(pos.offsetNode, pos.offset);
            range.collapse(true);
          }
        }
      } catch { /* ignore */ }
      return range && body.contains(range.startContainer) ? range : null;
    };
    const rangeText = (range) => String(range.toString() || '').replace(/\s+/g, ' ').trim();

    const hideBubble = () => {
      const had = Boolean(pending);
      if (bubble) bubble.classList.remove('show');
      pending = null;
      if (had) notifySelectionClear();
    };
    /* 文档正文禁用了浏览器原生选区（用自绘选区层 + 气泡），所以
       window.getSelection() 里永远拿不到文字。这里把「刚划中的内容」登记到全局，
       供 ref-core 的「引用选中内容」使用；带时间戳，过期自动失效。 */
    const publishDocSelection = (type, text, meta) => {
      if (!text) return;
      const pageEl = meta && meta.el ? meta.el.closest('[data-ref-kind="doc-page"], .collab-pdf-page') : null;
      const pages = pageEl ? Array.from(body.querySelectorAll('[data-ref-kind="doc-page"], .collab-pdf-page')) : [];
      window.__refDocSelection = {
        text: String(text).slice(0, 2000),
        type: type === 'image' ? 'image' : 'text',
        page: pageEl ? (pageEl.dataset.refPage || String(pages.indexOf(pageEl) + 1)) : null,
        docId: docRefId,
        title,
        at: Date.now(),
      };
    };

    const showBubble = (range, type, text, meta) => {
      if (!text) { hideBubble(); return; }
      hideCtxMenu();
      publishDocSelection(type, text, meta);
      if (!quoteEnabled) {
        const pageEl = meta && meta.el ? meta.el.closest('.collab-pdf-page') : null;
        const pages = pageEl ? Array.from(body.querySelectorAll('.collab-pdf-page')) : [];
        const page = pageEl ? pages.indexOf(pageEl) + 1 : null;
        pending = Object.assign({ type, text, el: null }, meta || {});
        notifySelection({
          type: type === 'image' ? 'image' : 'text',
          text,
          key: (meta && meta.src) || '',
          src: (meta && meta.src) || '',
          page,
          el: (meta && meta.el) || null,
          label: type === 'image'
            ? `《${title}》${page ? `第 ${page} 页 ` : ''}图片`
            : `《${title}》选中文本`,
        });
        return;
      }
      if (!bubble) {
        bubble = document.createElement('button');
        bubble.type = 'button';
        bubble.className = 'collab-doc-quote-bubble';
        bubble.addEventListener('mousedown', (e) => e.preventDefault());
        bubble.addEventListener('click', () => {
          if (!pending) return;
          appendReference(pending);
          clearSelectionVisual();
          clearExcelHighlight();
          hideBubble();
        });
        document.body.appendChild(bubble);
        if (!bubbleDismiss) {
          bubbleDismiss = (e) => {
            if (!bubble || !bubble.classList.contains('show')) return;
            if (bubble.contains(e.target)) return;
            hideBubble();
          };
          document.addEventListener('pointerdown', bubbleDismiss, true);
        }
      }
      const quoteMeta = typeof window.uiGlobalActionButtonMeta === 'function' ? window.uiGlobalActionButtonMeta('quote') : null;
      const quoteIcon = typeof window.uiGlobalActionIconSvg === 'function'
        ? window.uiGlobalActionIconSvg('quote')
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
      const iconStyle = `${(quoteMeta && quoteMeta.style) || '--gact-color:#2f73e8;--gact-bg:#2f73e8;--gact-border:#2f73e8;--gact-fg:#fff;'};--gact-size:18px;--gact-radius:5px`;
      if (quoteMeta) bubble.style.setProperty('--gact-color', quoteMeta.color);
      bubble.innerHTML = `<span class="collab-doc-quote-ico gact-custom" data-gact="quote" data-gact-hover="${(quoteMeta && quoteMeta.hover) || 'darken'}" data-gact-click="${(quoteMeta && quoteMeta.click) || 'press'}" style="${iconStyle}">${quoteIcon}</span><span>${type === 'excel' ? '引用此区域' : '引用此段'}</span>`;
      const rect = (meta && meta.anchorRect) ? meta.anchorRect : range.getBoundingClientRect();
      const maxLeft = meta && meta.bubbleMaxRight ? meta.bubbleMaxRight - 96 : window.innerWidth - 104;
      bubble.style.left = Math.max(12, Math.min(rect.left + rect.width / 2 - 46, maxLeft)) + 'px';
      bubble.style.top = Math.max(12, Math.min(meta && meta.bubbleBelow ? rect.bottom + 6 : rect.top - 42, window.innerHeight - 42)) + 'px';
      bubble.classList.add('show');
      pending = Object.assign({ type, text, el: null }, meta || {});
    };

    const excelCellPos = (cell) => {
      const row = Number(cell && cell.dataset.row);
      const col = Number(cell && cell.dataset.col);
      if (row > 0 && col > 0) return { row, col };
      const m = String((cell && cell.dataset.ref) || '').toUpperCase().match(/([A-Z]+)(\d+)/);
      if (!m) return null;
      let c = 0;
      for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
      return { row: Number(m[2]), col: c };
    };
    const excelSheetRef = (sheet) => {
      const name = String((sheet && sheet.dataset.excelSheetName) || 'Sheet1').trim() || 'Sheet1';
      return /^[A-Za-z0-9_\u4e00-\u9fa5.]+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
    };
    const excelBounds = (state) => ({
      r1: Math.min(state.start.row, state.current.row),
      c1: Math.min(state.start.col, state.current.col),
      r2: Math.max(state.start.row, state.current.row),
      c2: Math.max(state.start.col, state.current.col),
    });
    const excelCellsInRange = (state) => {
      const b = excelBounds(state);
      return Array.from(state.sheet.querySelectorAll('.office-excel-cell')).filter((cell) => {
        const p = excelCellPos(cell);
        return p && p.row >= b.r1 && p.row <= b.r2 && p.col >= b.c1 && p.col <= b.c2;
      }).sort((a, z) => {
        const pa = excelCellPos(a); const pz = excelCellPos(z);
        return pa.row === pz.row ? pa.col - pz.col : pa.row - pz.row;
      });
    };
    const paintExcelRange = (state) => {
      if (!state || !state.sheet) return;
      const b = excelBounds(state);
      clearExcelHighlight();
      state.sheet.querySelectorAll('.office-excel-cell').forEach((cell) => {
        const p = excelCellPos(cell);
        if (!p) return;
        const inRange = p.row >= b.r1 && p.row <= b.r2 && p.col >= b.c1 && p.col <= b.c2;
        cell.classList.toggle('is-range', inRange);
        cell.classList.toggle('is-range-start', inRange && p.row === state.start.row && p.col === state.start.col);
      });
      state.sheet.querySelectorAll('.office-excel-colhead').forEach((th) => {
        const c = Number(th.dataset.col);
        th.classList.toggle('is-range', c >= b.c1 && c <= b.c2);
      });
      state.sheet.querySelectorAll('.office-excel-rowno').forEach((th) => {
        const r = Number(th.dataset.row);
        th.classList.toggle('is-range', r >= b.r1 && r <= b.r2);
      });
    };
    const excelRangeInfo = (state) => {
      const b = excelBounds(state);
      const start = `${colName(b.c1 - 1)}${b.r1}`;
      const end = `${colName(b.c2 - 1)}${b.r2}`;
      const address = start === end ? start : `${start}:${end}`;
      const sheetName = excelSheetRef(state.sheet);
      const cells = excelCellsInRange(state);
      const sample = cells.map((cell) => {
        const text = String(cell.innerText || '').replace(/\s+/g, ' ').trim();
        return `${cell.dataset.ref || ''}=${text}`;
      }).filter((x) => !x.endsWith('=')).slice(0, 8).join('；');
      return { sheetName, address, text: `${sheetName}!${address}`, count: cells.length, sample: sample.slice(0, 240), cells };
    };
    const paintExcelToolbar = (state) => {
      const info = excelRangeInfo(state);
      const refEl = body.querySelector('[data-excel-ref]');
      const fxEl = body.querySelector('[data-excel-formula]');
      if (refEl) {
        refEl.textContent = info.text;
        refEl.title = info.text;
      }
      if (fxEl) fxEl.textContent = info.count > 1 ? `${info.count} 个单元格 · ${info.sample}` : (state.startCell.dataset.formula || state.startCell.textContent || '');
    };
    const startExcelSelection = (cell, e) => {
      const sheet = cell && cell.closest('[data-excel-sheet]');
      const pos = excelCellPos(cell);
      if (!sheet || !pos || !body.contains(sheet)) return false;
      clearSelectionVisual();
      clearExcelHighlight();
      hideBubble();
      body.querySelectorAll('.office-excel-cell.is-active').forEach((el) => el.classList.remove('is-active'));
      cell.classList.add('is-active');
      excelSel = { sheet, startCell: cell, start: pos, current: pos, moved: false, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
      paintExcelRange(excelSel);
      paintExcelToolbar(excelSel);
      try { body.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      return true;
    };
    const extendExcelSelection = (e) => {
      if (!excelSel || e.pointerId !== excelSel.pointerId) return;
      if (!excelSel.moved && Math.hypot(e.clientX - excelSel.x, e.clientY - excelSel.y) < 4) return;
      excelSel.moved = true;
      e.preventDefault();
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const cell = hit && hit.closest ? hit.closest('.office-excel-cell') : null;
      if (!cell || cell.closest('[data-excel-sheet]') !== excelSel.sheet) {
        paintExcelRange(excelSel);
        paintExcelToolbar(excelSel);
        return;
      }
      const pos = excelCellPos(cell);
      if (!pos) return;
      excelSel.current = pos;
      paintExcelRange(excelSel);
      paintExcelToolbar(excelSel);
      if (bubble) bubble.classList.remove('show');
      pending = null;
    };
    const finishExcelSelection = () => {
      const state = excelSel;
      if (!state) return;
      excelSel = null;
      try { body.releasePointerCapture(state.pointerId); } catch { /* ignore */ }
      paintExcelRange(state);
      paintExcelToolbar(state);
      if (!state.moved) {
        const pane = state.sheet.closest('.office-excel-panes');
        if (pane) pane.dataset.rangeLock = '1';
        setTimeout(() => { if (pane) pane.dataset.rangeLock = '0'; }, 0);
        return;
      }
      const info = excelRangeInfo(state);
      const cells = info.cells;
      if (!cells.length) return;
      const boxes = cells.map((cell) => cell.getBoundingClientRect()).filter((r) => r.width > 1 && r.height > 1);
      const anchorRect = boxes.length ? {
        left: Math.min(...boxes.map((r) => r.left)),
        top: Math.min(...boxes.map((r) => r.top)),
        right: Math.max(...boxes.map((r) => r.right)),
        bottom: Math.max(...boxes.map((r) => r.bottom)),
        width: Math.max(...boxes.map((r) => r.right)) - Math.min(...boxes.map((r) => r.left)),
        height: Math.max(...boxes.map((r) => r.bottom)) - Math.min(...boxes.map((r) => r.top)),
      } : null;
      const range = document.createRange();
      range.setStartBefore(cells[0]);
      range.setEndAfter(cells[cells.length - 1]);
      const pane = state.sheet.closest('.office-excel-panes');
      const paneRect = pane ? pane.getBoundingClientRect() : null;
      showBubble(range, 'excel', info.text, { sheetName: info.sheetName, address: info.address, count: info.count, values: info.sample, anchorRect, bubbleBelow: true, bubbleMaxRight: paneRect ? paneRect.right - 4 : null });
      if (pane) pane.dataset.rangeLock = '1';
      setTimeout(() => { if (pane) pane.dataset.rangeLock = '0'; }, 0);
    };

    const appendInputRef = (kind, key, html, silent) => {
      const input = opts.inputSelector ? document.querySelector(opts.inputSelector) : null;
      if (!input) {
        if (!silent) toast('当前会话为只读状态，无法写入引用', 'err');
        return;
      }
      const exists = Array.from(input.querySelectorAll('.collab-input-ref')).some((el) => el.dataset.refKind === kind && el.dataset.refKey === key);
      if (exists) {
        if (!silent) toast(kind === 'file' ? '该文件已引用到输入框' : '该内容已引用到输入框');
        return;
      }
      if (!window.RefChip) {
        if (!silent) toast('引用组件未加载，请刷新页面重试', 'err');
        return;
      }
      const rawHtml = String(html || '');
      const contentHtml = rawHtml.replace(/^\s*<b[^>]*>[\s\S]*?<\/b>/, '');
      const label = contentHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const typeLabel = window.RefChip.TYPE_LABELS[kind] || '引用';
      const chip = window.RefChip.create({
        kind,
        key,
        typeLabel,
        label,
        contentHtml,
        title: label,
        className: 'collab-input-ref',
        variant: kind === 'file' ? 'file' : 'selection',
        editor: input,
        onRemove: () => toast('已删除该条引用'),
      });
      input.focus();
      window.RefChip.insert(input, chip);
      if (!silent) toast('已引用到下方输入框');
    };
    const addFileReference = () => {
      const title = `《${opts.title || '文档'}》`;
      const sourceTip = opts.sourceRef ? ` title="来源：${esc3(String(opts.sourceRef).slice(0, 200))}"` : '';
      appendInputRef('file', `file|${title}|${opts.sourceRef || ''}`, `<b${sourceTip}>【文件】</b>${esc3(title)}`, true);
    };
    const appendReference = (q) => {
      let content = q.text;
      if (q.type === 'image' && q.src) content = `[图片] ${q.text}（${q.src}）`;
      if (q.type === 'table') content = `[表格] ${q.text}`;
      if (q.type === 'excel') {
        const tip = q.values ? ` title="选区内容：${esc3(q.values)}"` : '';
        appendInputRef('excel', `excel|${q.sheetName}|${q.address}`, `<b${tip}>【Excel】</b>${esc3(content)}`, false);
        return;
      }
      if (q.type === 'slide') {
        appendInputRef('ppt', `ppt|${q.slide}|${opts.title || ''}`, `<b title="${esc3(q.text || '')}">【PPT】</b>第 ${q.slide} 页`, false);
        return;
      }
      if (q.type === 'excel-cell') {
        const tip = q.text ? ` title="${esc3(String(q.text).slice(0, 200))}"` : '';
        appendInputRef('excel-cell', `excel-cell|${q.sheetName}|${q.address}`, `<b${tip}>【Excel】</b>${esc3(q.sheetName)}!${esc3(q.address)}`, false);
        return;
      }
      if (q.type === 'excel-sheet') {
        appendInputRef('excel-sheet', `excel-sheet|${q.sheetName}`, `<b>【Excel】</b>工作表 ${esc3(q.sheetName)}`, false);
        return;
      }
      if (q.type === 'screenshot') {
        const thumb = q.src ? `<img class="collab-input-ref-thumb" src="${esc3(q.src)}" alt="截图" />` : '';
        appendInputRef('screenshot', q.key || `screenshot|${Date.now()}`, `<b>【截图】</b>${thumb}`, false);
        return;
      }
      appendInputRef('content', `${q.type}|${q.text}|${q.src || ''}`, `<b>【内容】</b>${esc3(content)}`, false);
    };

    /* 右键快捷引用：PPT 页、Excel 单元格/工作表 */
    const hideCtxMenu = () => {
      if (ctxMenu) ctxMenu.classList.remove('show');
    };
    const showCtxMenu = (x, y, items) => {
      hideBubble();
      hideCtxMenu();
      if (!ctxMenu) {
        ctxMenu = document.createElement('div');
        ctxMenu.className = 'collab-doc-ctxmenu';
        document.body.appendChild(ctxMenu);
      }
      const ctxQuoteIcon = typeof window.uiGlobalActionIconSvg === 'function' ? window.uiGlobalActionIconSvg('quote') : '';
      const ctxQuoteColor = typeof window.uiGlobalActionButtonMeta === 'function' ? window.uiGlobalActionButtonMeta('quote').color : '#2f73e8';
      ctxMenu.innerHTML = items.map((it, i) => `<button type="button" data-ctx="${i}">${it.quote && ctxQuoteIcon ? `<span class="collab-ctx-quote-ico" style="color:${ctxQuoteColor}">${ctxQuoteIcon}</span>` : ''}${esc3(it.label)}${it.hint ? `<small>${esc3(it.hint)}</small>` : ''}</button>`).join('');
      ctxMenu.querySelectorAll('[data-ctx]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const it = items[Number(btn.dataset.ctx)];
          hideCtxMenu();
          if (it && typeof it.action === 'function') it.action();
        });
      });
      ctxMenu.classList.add('show');
      const rect = ctxMenu.getBoundingClientRect();
      ctxMenu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + 'px';
      ctxMenu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + 'px';
    };
    ctxDismiss = (e) => {
      if (ctxMenu && !ctxMenu.contains(e.target)) hideCtxMenu();
    };
    document.addEventListener('mousedown', ctxDismiss);

    const emitReference = (q) => {
      if (input) {
        appendReference(q);
        toast('已引用到下方输入框');
      } else {
        notifySelection(q.type === 'screenshot'
          ? { ...q, type: 'image', screenshot: true, kind: 'screenshot' }
          : q);
        toast('已引用到对话框');
      }
    };
    const referenceSlide = (idx) => {
      const slides = Array.from(body.querySelectorAll('.pptx-preview-slide-wrapper, .office-ppt-slide'));
      if (!slides.length) return;
      const i = Math.max(0, Math.min(slides.length - 1, idx));
      const no = i + 1;
      const raw = String(slides[i].textContent || '').replace(/\s+/g, ' ').trim();
      emitReference({
        type: 'slide', kind: 'slide', slide: no, text: raw.slice(0, 2000),
        label: `《${title}》第 ${no} 页（幻灯片 ${no}）`,
        key: `slide|${no}|${title}`,
      });
    };
    const referenceExcelCell = (cell) => {
      if (!cell) return;
      const ref = String(cell.dataset.ref || '').toUpperCase();
      const sheetEl = cell.closest('.office-excel-sheet, .office-xl-sheet');
      const sheetIndex = Number(sheetEl && (sheetEl.dataset.officeSheet ?? sheetEl.dataset.excelSheet ?? 0));
      const sheetTab = body.querySelectorAll('.office-excel-tab, .office-xl-tab')[sheetIndex];
      const sheetName = String((sheetTab && sheetTab.textContent) || `Sheet${sheetIndex + 1}`).trim();
      const value = String(cell.textContent || '').replace(/\s+/g, ' ').trim();
      emitReference({
        type: 'excel-cell', kind: 'excel-cell', sheetName, address: ref,
        text: `${sheetName}!${ref}${value ? ` = ${value}` : ''}`,
        label: `《${title}》${sheetName}!${ref}`,
        key: `excel-cell|${sheetName}|${ref}`,
      });
    };
    const referenceExcelSheet = (tab) => {
      if (!tab) return;
      const idx = Number(tab.dataset.excelTab ?? tab.dataset.officeSheetTarget ?? 0);
      const name = String(tab.textContent || '').trim() || `Sheet${idx + 1}`;
      const sheet = body.querySelectorAll('.office-excel-sheet, .office-xl-sheet')[idx];
      const text = sheet ? String(sheet.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 2000) : '';
      emitReference({
        type: 'excel-sheet', kind: 'excel-sheet', sheetName: name,
        text: `工作表：${name}${text ? `\n${text}` : ''}`,
        label: `《${title}》工作表：${name}`,
        key: `excel-sheet|${name}`,
      });
    };
    const stopShotLayer = () => {
      if (!shotLayer) return;
      if (shotState) {
        try { shotLayer.releasePointerCapture(shotState.pointerId); } catch { /* ignore */ }
      }
      if (shotKeyHandler) {
        document.removeEventListener('keydown', shotKeyHandler, true);
        shotKeyHandler = null;
      }
      shotState = null;
      shotLayer.remove();
      shotLayer = null;
    };
    const shotCanvas = async (sx, sy, sw, sh) => {
      if (typeof window.html2canvas !== 'function') throw new Error('截图组件未加载，请刷新页面');
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const bg = getComputedStyle(body).backgroundColor || '#fff';
      const clone = body.cloneNode(true);
      clone.querySelectorAll('.collab-doc-sel-layer, .collab-doc-ctxmenu, .collab-doc-shot-layer').forEach((x) => x.remove());
      clone.style.position = 'relative';
      clone.style.margin = '0';
      clone.style.width = `${body.scrollWidth}px`;
      clone.style.height = `${body.scrollHeight}px`;
      clone.style.overflow = 'visible';
      clone.style.maxWidth = 'none';
      const host = document.createElement('div');
      host.style.cssText = `position:fixed;left:-100000px;top:0;width:${sw}px;height:${sh}px;overflow:hidden;background:${bg};z-index:-1;`;
      const shift = document.createElement('div');
      shift.style.cssText = `position:absolute;left:${-sx}px;top:${-sy}px;width:${body.scrollWidth}px;height:${body.scrollHeight}px;`;
      shift.appendChild(clone);
      host.appendChild(shift);
      document.body.appendChild(host);
      try {
        const canvas = await window.html2canvas(host, {
          backgroundColor: bg,
          scale,
          width: sw,
          height: sh,
          useCORS: true,
          allowTaint: false,
          logging: false,
          scrollX: 0,
          scrollY: 0,
        });
        return canvas.toDataURL('image/jpeg', 0.88);
      } finally {
        host.remove();
      }
    };
    const startShot = async (rect) => {
      try {
        const dataUrl = await shotCanvas(rect.x, rect.y, rect.w, rect.h);
        const label = `《${title}》截图`;
        emitReference({
          type: 'screenshot', kind: 'screenshot', text: '截图', label,
          src: dataUrl, key: `screenshot|${Date.now()}`,
        });
      } catch (e) {
        toast(e.message || '截图失败', 'err');
      }
    };
    const enterShotMode = () => {
      if (shotLayer) { stopShotLayer(); return; }
      hideCtxMenu();
      const head = wrap.querySelector('.collab-doc-viewer-head');
      const layer = document.createElement('div');
      layer.className = 'collab-doc-shot-layer';
      layer.style.top = `${head ? head.offsetHeight : 49}px`;
      layer.innerHTML = '<div class="collab-doc-shot-tip">拖拽框选预览区域，Esc 取消</div><div class="collab-doc-shot-box"></div>';
      wrap.appendChild(layer);
      shotLayer = layer;
      const box = layer.querySelector('.collab-doc-shot-box');
      let down = null;
      const onMove = (e) => {
        if (!shotState) return;
        const r = layer.getBoundingClientRect();
        const x1 = Math.max(0, Math.min(shotState.x, e.clientX) - r.left);
        const y1 = Math.max(0, Math.min(shotState.y, e.clientY) - r.top);
        const x2 = Math.min(r.width, Math.max(shotState.x, e.clientX) - r.left);
        const y2 = Math.min(r.height, Math.max(shotState.y, e.clientY) - r.top);
        box.style.display = 'block';
        box.style.left = `${x1}px`;
        box.style.top = `${y1}px`;
        box.style.width = `${Math.max(1, x2 - x1)}px`;
        box.style.height = `${Math.max(1, y2 - y1)}px`;
      };
      const onUp = (e) => {
        if (!shotState) return;
        const r = layer.getBoundingClientRect();
        const br = body.getBoundingClientRect();
        const x1 = Math.max(0, Math.min(shotState.x, e.clientX) - r.left);
        const y1 = Math.max(0, Math.min(shotState.y, e.clientY) - r.top);
        const x2 = Math.min(r.width, Math.max(shotState.x, e.clientX) - r.left);
        const y2 = Math.min(r.height, Math.max(shotState.y, e.clientY) - r.top);
        const w = x2 - x1;
        const h = y2 - y1;
        stopShotLayer();
        if (w < 5 || h < 5) { toast('请拖拽选择截图区域', 'err'); return; }
        startShot({
          x: x1 + (br.left - r.left) + body.scrollLeft,
          y: y1 + (br.top - r.top) + body.scrollTop,
          w, h,
        });
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          stopShotLayer();
        }
      };
      if (!shotKeyHandler) {
        shotKeyHandler = onKey;
        document.addEventListener('keydown', onKey, true);
      }
      layer.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const r = layer.getBoundingClientRect();
        shotState = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        box.style.display = 'none';
        try { layer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        layer.addEventListener('pointermove', onMove);
        layer.addEventListener('pointerup', onUp, { once: true });
        if (!shotKeyHandler) {
          shotKeyHandler = onKey;
          document.addEventListener('keydown', onKey, true);
        }
      });
      layer.addEventListener('pointercancel', stopShotLayer);
    };
    const shotBtn = wrap.querySelector('[data-doc-shot]');
    if (shotBtn) shotBtn.addEventListener('click', enterShotMode);

    const endSelection = (e) => {
      if (excelSel) { finishExcelSelection(); return; }
      if (!selState) return;
      const state = selState;
      selState = null;
      try { body.releasePointerCapture(state.pointerId); } catch { /* ignore */ }
      if (!state.moved) {
        if (state.target && state.target.closest('img,table,textarea,input,button,select,a,.collab-doc-pdf-wrap')) return;
        const node = state.start.startContainer;
        const el = node.nodeType === 1 ? node : node.parentElement;
        const block = el && el.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,pre');
        if (!block || !body.contains(block)) return;
        const range = document.createRange();
        range.selectNodeContents(block);
        const text = rangeText(range);
        if (!text) return;
        customRange = range;
        drawCustomSelection(range);
        showBubble(range, 'text', text.slice(0, 1200));
        return;
      }
      if (!customRange) return;
      ignoreNextClick = true;
      setTimeout(() => { ignoreNextClick = false; }, 300);
      const text = rangeText(customRange);
      if (!text) { clearSelectionVisual(); hideBubble(); return; }
      const startEl = customRange.startContainer.nodeType === 1 ? customRange.startContainer : customRange.startContainer.parentElement;
      const endEl = customRange.endContainer.nodeType === 1 ? customRange.endContainer : customRange.endContainer.parentElement;
      const type = (startEl && startEl.closest('table')) || (endEl && endEl.closest('table')) ? 'table' : 'text';
      drawCustomSelection(customRange);
      showBubble(customRange, type, text.slice(0, 1200));
    };

    body.addEventListener('selectstart', (e) => e.preventDefault());
    body.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const excelCell = e.target.closest('.office-excel-cell');
      if (excelCell && body.contains(excelCell)) {
        e.preventDefault();
        startExcelSelection(excelCell, e);
        return;
      }
      if (e.target.closest('img,textarea,input,button,select,a,.collab-doc-pdf-wrap')) return;
      const caret = caretAtPoint(e.clientX, e.clientY);
      if (!caret) return;
      clearSelectionVisual();
      hideBubble();
      selState = { start: caret, x: e.clientX, y: e.clientY, moved: false, pointerId: e.pointerId, target: e.target };
      try { body.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    body.addEventListener('pointermove', (e) => {
      if (excelSel) { extendExcelSelection(e); return; }
      if (!selState || e.pointerId !== selState.pointerId) return;
      if (!selState.moved && Math.hypot(e.clientX - selState.x, e.clientY - selState.y) < 4) return;
      selState.moved = true;
      e.preventDefault();
      const caret = caretAtPoint(e.clientX, e.clientY);
      if (!caret) return;
      const range = document.createRange();
      try {
        if (selState.start.compareBoundaryPoints(Range.START_TO_START, caret) <= 0) {
          range.setStart(selState.start.startContainer, selState.start.startOffset);
          range.setEnd(caret.endContainer, caret.endOffset);
        } else {
          range.setStart(caret.startContainer, caret.startOffset);
          range.setEnd(selState.start.endContainer, selState.start.endOffset);
        }
      } catch { return; }
      customRange = range;
      if (rangeText(range)) {
        drawCustomSelection(range);
        if (bubble) bubble.classList.remove('show');
        pending = null;
      } else {
        clearSelectionVisual();
      }
    });
    body.addEventListener('pointerup', endSelection);
    body.addEventListener('pointercancel', () => { selState = null; excelSel = null; clearExcelHighlight(); clearSelectionVisual(); hideBubble(); });
    body.addEventListener('scroll', () => { hideBubble(); hideCtxMenu(); clearSelectionVisual(); }, true);
    body.addEventListener('dragstart', (e) => { if (!e.target.closest('a,img')) e.preventDefault(); });
    body.addEventListener('copy', (e) => {
      if (readOnly) {
        e.preventDefault();
        toast('文档仅支持预览，不允许复制');
        return;
      }
      if (!pending || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', pending.text);
      e.preventDefault();
    });
    body.addEventListener('cut', (e) => {
      if (!readOnly) return;
      /* 只读文档也不该把右键吞掉：交给全局引用菜单（引用全文 / 引用本页 / 引用选中内容） */
      if (window.RefMenu && typeof window.RefMenu.open === 'function') {
        const list = window.RefMenu.open(e.target, e.clientX, e.clientY);
        if (list && list.length) { e.preventDefault(); return; }
      }
      e.preventDefault();
      toast('文档仅支持预览，不允许复制');
    });
    body.addEventListener('contextmenu', (e) => {
      const slideEl = e.target.closest('.pptx-preview-slide-wrapper, .office-ppt-slide');
      const thumbEl = e.target.closest('.office-ppt-thumb');
      if (slideEl || thumbEl) {
        e.preventDefault();
        const slides = Array.from(body.querySelectorAll('.pptx-preview-slide-wrapper, .office-ppt-slide'));
        const idx = slideEl ? slides.indexOf(slideEl) : Number(thumbEl && thumbEl.dataset.officeSlideTarget);
        const no = idx + 1;
        if (idx >= 0) {
          showCtxMenu(e.clientX, e.clientY, [{
            label: '引用此页',
            hint: `幻灯片 ${no} · 第 ${no} 页`,
            quote: true,
            action: () => referenceSlide(idx),
          }]);
        }
        return;
      }
      const cell = e.target.closest('.office-excel-cell, .office-xl-cell');
      if (cell && body.contains(cell)) {
        e.preventDefault();
        const ref = String(cell.dataset.ref || '').toUpperCase();
        showCtxMenu(e.clientX, e.clientY, [{
          label: `引用单元格 ${ref}`,
          hint: String(cell.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
          quote: true,
          action: () => referenceExcelCell(cell),
        }]);
        return;
      }
      const sheetTab = e.target.closest('.office-excel-tab, .office-xl-tab');
      if (sheetTab && body.contains(sheetTab)) {
        e.preventDefault();
        const name = String(sheetTab.textContent || '').trim();
        showCtxMenu(e.clientX, e.clientY, [{
          label: `引用工作表「${name}」`,
          hint: '整张 sheet 作为上下文',
          quote: true,
          action: () => referenceExcelSheet(sheetTab),
        }]);
        return;
      }
      if (!readOnly) return;
      /* 只读文档也不该把右键吞掉：交给全局引用菜单（引用全文 / 引用本页 / 引用选中内容） */
      if (window.RefMenu && typeof window.RefMenu.open === 'function') {
        const list = window.RefMenu.open(e.target, e.clientX, e.clientY);
        if (list && list.length) { e.preventDefault(); return; }
      }
      e.preventDefault();
      toast('文档仅支持预览，不允许复制');
    });

    body.addEventListener('click', (e) => {
      if (e.target.closest('[data-excel-tab]')) {
        excelSel = null;
        clearExcelHighlight();
        hideBubble();
        return;
      }
      if (ignoreNextClick) { ignoreNextClick = false; return; }
      const img = e.target.closest('img');
      if (img && body.contains(img)) {
        const src = img.getAttribute('src') || '';
        const range = document.createRange();
        range.selectNode(img);
        clearSelectionVisual();
        hideBubble();
        showBubble(range, 'image', img.getAttribute('alt') || '图片', { src: new URL(src, location.href).href, el: img });
        return;
      }
      const table = e.target.closest('table');
      if (table && body.contains(table) && !table.closest('.office-excel')) {
        const range = document.createRange();
        range.selectNode(table);
        const text = String(table.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
        clearSelectionVisual();
        hideBubble();
        showBubble(range, 'table', text || '表格内容', { el: table });
      }
    });

    addFileReference();

    (async () => {
      try {
        const data = await opts.load();
        if (destroyed) return;
        if (!data) throw new Error('未读取到文档内容');
        body.innerHTML = renderDocBody(data, opts.resource || {}, opts.fileUrl || '');
        /* 分页标记：右键某一页可「引用本页」。PDF 走浏览器 iframe，拿不到内部页，
           那种情况用头部「问助理」按钮直接引用全文。 */
        body.querySelectorAll('.collab-pdf-page, .pptx-preview-slide-wrapper, .office-ppt-slide').forEach((pg, i) => {
          pg.dataset.refKind = 'doc-page';
          pg.dataset.refDoc = docRefId;
          pg.dataset.refPage = String(i + 1);
          pg.dataset.refLabel = `第 ${i + 1} 页`;
        });
        wireOfficePreview(body);
        if (window.CollabOfficePreview && ['docx', 'xlsx', 'pptx'].includes(data.kind)) {
          await window.CollabOfficePreview.hydrate(body, data, opts.resource || {}, withFileToken(opts.fileUrl || ''));
        }
        if (opts.autoPrint) setTimeout(() => printViewer(wrap, body, title), 60);
      } catch (err) {
        if (destroyed) return;
        body.innerHTML = `<div class="collab-doc-fallback"><div class="collab-doc-fallback-ico">!</div><b>文档读取失败</b><p>${esc3(err.message || '请稍后重试')}</p></div>`;
      }
    })();

    return { close };
  }

  window.CollabDocTools = { openActionMenu, openKbMatch, openViewer, resourceIcon, resourceDisplayName, avatarInner, fileMetaFor, newCollabIcon };
})();
