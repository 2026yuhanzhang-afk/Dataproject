/* 统一引用胶囊：个人助理、嵌入助理与协同输入框共用。
 * 胶囊为行内元素，可和普通文本、多个胶囊自然混排；支持右侧小叉、
 * Backspace / Delete 整体删除，以及限制最大宽度后的省略号。 */
(() => {
  const ZWSP = '\u200b';
  const TYPE_LABELS = {
    file: '文件',
    excel: 'Excel',
    'excel-cell': 'Excel',
    'excel-sheet': 'Excel',
    ppt: 'PPT',
    screenshot: '截图',
    content: '内容',
    selection: '选中',
  };

  const isChip = (node) => Boolean(node && node.nodeType === 1 && node.classList && node.classList.contains('ref-chip'));
  const isGap = (node) => Boolean(node && node.nodeType === 1 && node.classList && node.classList.contains('ref-chip-gap'));

  const stripHtml = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  function makeGap() {
    const gap = document.createElement('span');
    gap.className = 'ref-chip-gap';
    gap.setAttribute('data-ref-gap', '1');
    gap.setAttribute('contenteditable', 'false');
    gap.textContent = ZWSP;
    return gap;
  }

  function makeCaretText() {
    return document.createTextNode(ZWSP);
  }

  function chipText(chip) {
    if (!chip) return '';
    const type = chip.dataset.refTypeLabel || '引用';
    const label = chip.dataset.refLabel || '';
    return `【${type}】${label}`;
  }

  function text(editor, opts) {
    if (!editor) return '';
    const excludeChips = Boolean(opts && opts.excludeChips);
    let out = '';
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        out += String(node.nodeValue || '').replace(/\u200b/g, '').replace(/\u00a0/g, ' ');
        return;
      }
      if (node.nodeType !== 1) return;
      if (isGap(node)) return;
      if (isChip(node)) {
        if (!excludeChips) out += `${chipText(node)} `;
        return;
      }
      const tag = node.tagName;
      if (tag === 'BR') { out += '\n'; return; }
      const block = tag === 'DIV' || tag === 'P' || tag === 'LI';
      if (block && out && !out.endsWith('\n')) out += '\n';
      [...node.childNodes].forEach(walk);
      if (block && out && !out.endsWith('\n')) out += '\n';
    };
    [...editor.childNodes].forEach(walk);
    return out.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').replace(/[ \t]+$/, '');
  }

  function setCaret(node, offset) {
    try {
      const range = document.createRange();
      range.setStart(node, offset);
      range.collapse(true);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch { /* ignore */ }
  }

  function focusEnd(editor, silent) {
    if (!editor) return;
    if (!silent) editor.focus();
    try {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch { /* ignore */ }
  }

  function updateEmpty(editor) {
    if (!editor) return;
    editor.dataset.empty = text(editor, { excludeChips: true }).trim() ? 'false' : 'true';
  }

  function notifyInput(editor) {
    updateEmpty(editor);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function removeChip(chip, editor) {
    if (!chip) return;
    const prev = chip.previousSibling;
    chip.remove();
    let gap = chip.nextSibling;
    while (isGap(gap)) {
      const next = gap.nextSibling;
      gap.remove();
      gap = next;
    }
    if (editor) {
      if (prev && prev.nodeType === 3) setCaret(prev, prev.nodeValue.length);
      else if (prev) {
        try {
          const range = document.createRange();
          range.selectNodeContents(prev);
          range.collapse(false);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        } catch { /* ignore */ }
      } else {
        editor.focus();
        setCaret(editor, 0);
      }
      notifyInput(editor);
    }
    if (typeof chip._onRemove === 'function') chip._onRemove();
  }

  function create(opts) {
    const o = opts || {};
    const kind = o.kind || o.refKind || 'content';
    const variant = o.variant || (kind === 'file' ? 'file' : 'selection');
    const typeLabel = o.typeLabel || TYPE_LABELS[kind] || '引用';
    const label = String(o.label == null ? stripHtml(o.contentHtml) : o.label);
    const chip = document.createElement('span');
    chip.className = `ref-chip ${variant === 'file' ? 'is-file' : 'is-selection'} ${o.className || ''}`.trim();
    chip.dataset.refKind = kind;
    chip.dataset.refKey = o.key || '';
    chip.dataset.refTypeLabel = typeLabel;
    chip.dataset.refLabel = label;
    chip.dataset.refVariant = variant;
    if (o.slot) chip.dataset.refSlot = o.slot;
    chip.setAttribute('contenteditable', 'false');
    chip.title = o.title || `${typeLabel} · ${label}`;

    const tag = document.createElement('span');
    tag.className = 'ref-chip-kind';
    tag.textContent = typeLabel;

    const content = document.createElement('span');
    content.className = 'ref-chip-text';
    content.title = o.title || label;
    if (o.contentHtml) content.innerHTML = String(o.contentHtml);
    else content.textContent = label;

    chip.appendChild(tag);
    if (o.thumb) {
      const img = document.createElement('img');
      img.className = 'ref-chip-thumb';
      img.src = o.thumb;
      img.alt = '';
      chip.appendChild(img);
    }
    chip.appendChild(content);

    if (o.removable !== false) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = `ref-chip-del ${o.delClass || ''}`.trim();
      del.title = '删除引用';
      del.setAttribute('aria-label', '删除引用');
      if (window.paintInlineAction) window.paintInlineAction(del, 'delete', 'global', '删除引用');
      else del.textContent = '✕';
      del.addEventListener('mousedown', (e) => e.preventDefault());
      del.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        removeChip(chip, o.editor || chip.parentElement);
      });
      chip.appendChild(del);
    }
    if (typeof o.onRemove === 'function') chip._onRemove = o.onRemove;
    return chip;
  }

  function insert(editor, chip, opts) {
    if (!editor || !chip) return;
    editor.focus();
    const sel = window.getSelection();
    let range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!range || !editor.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
    }
    if (!range.collapsed) range.deleteContents();
    let anchor = range.startContainer;
    if (anchor && anchor.nodeType === 3) anchor = anchor.parentNode;
    const holder = anchor && anchor.closest ? anchor.closest('.ref-chip, .ref-chip-gap') : null;
    if (holder && editor.contains(holder)) {
      const after = document.createRange();
      after.setStartAfter(holder);
      after.collapse(true);
      range = after;
    }
    const gap = makeGap();
    const caretText = makeCaretText();
    const frag = document.createDocumentFragment();
    frag.appendChild(chip);
    frag.appendChild(gap);
    frag.appendChild(caretText);
    range.insertNode(frag);
    setCaret(caretText, 1);
    notifyInput(editor);
    if (!opts || opts.scroll !== false) {
      try { chip.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ignore */ }
    }
  }

  function clearText(editor) {
    if (!editor) return;
    [...editor.childNodes].forEach((node) => {
      if (isChip(node) || isGap(node)) return;
      node.remove();
    });
    const last = editor.lastChild;
    if (isChip(last)) editor.appendChild(makeGap());
    editor.appendChild(makeCaretText());
    focusEnd(editor);
    updateEmpty(editor);
  }

  function setUserText(editor, value) {
    if (!editor) return;
    clearText(editor);
    const raw = String(value == null ? '' : value);
    if (raw) editor.appendChild(document.createTextNode(raw));
    focusEnd(editor);
    notifyInput(editor);
  }

  function clear(editor) {
    if (!editor) return;
    editor.innerHTML = '';
    updateEmpty(editor);
  }

  function syncLeading(editor, chips, slot) {
    if (!editor) return;
    const nextChips = (chips || []).filter(Boolean);
    const keep = document.createDocumentFragment();
    const skip = new Set();
    [...editor.childNodes].forEach((node) => {
      if (isChip(node) && node.dataset.refSlot === slot) {
        skip.add(node);
        if (isGap(node.nextSibling)) {
          skip.add(node.nextSibling);
          const after = node.nextSibling.nextSibling;
          if (after && after.nodeType === 3 && !String(after.nodeValue || '').replace(/\u200b/g, '').trim()) skip.add(after);
        }
      }
    });
    [...editor.childNodes].forEach((node) => {
      if (!skip.has(node)) keep.appendChild(node);
    });
    while (keep.firstChild && (isGap(keep.firstChild) || (keep.firstChild.nodeType === 3 && !String(keep.firstChild.nodeValue || '').replace(/\u200b/g, '').trim()))) keep.removeChild(keep.firstChild);
    editor.innerHTML = '';
    nextChips.forEach((chip) => {
      chip.dataset.refSlot = slot;
      editor.appendChild(chip);
      editor.appendChild(makeGap());
      editor.appendChild(makeCaretText());
    });
    editor.appendChild(keep);
    if (!nextChips.length && !text(editor, { excludeChips: true }).trim() && !editor.childNodes.length) {
      editor.appendChild(makeGap());
      editor.appendChild(makeCaretText());
    }
    if (document.activeElement === editor) focusEnd(editor, true);
    updateEmpty(editor);
  }

  function previousChip(node) {
    let cur = node;
    if (cur && cur.nodeType === 3 && cur.parentElement && isGap(cur.parentElement)) cur = cur.parentElement;
    let prev = cur ? cur.previousSibling : null;
    while (prev) {
      if (isGap(prev)) { prev = prev.previousSibling; continue; }
      if (prev.nodeType === 3 && !String(prev.nodeValue || '').replace(/\u200b/g, '').trim()) {
        prev = prev.previousSibling;
        continue;
      }
      return isChip(prev) ? prev : null;
    }
    return null;
  }

  function nextChip(node) {
    let cur = node;
    if (cur && cur.nodeType === 3 && cur.parentElement && isGap(cur.parentElement)) cur = cur.parentElement;
    let next = cur ? cur.nextSibling : null;
    while (next) {
      if (isGap(next)) { next = next.nextSibling; continue; }
      if (next.nodeType === 3 && !String(next.nodeValue || '').replace(/\u200b/g, '').trim()) {
        next = next.nextSibling;
        continue;
      }
      return isChip(next) ? next : null;
    }
    return null;
  }

  function chipBeforeCaret(editor, node, offset) {
    if (!node) return null;
    if (node.nodeType === 3) {
      const before = String(node.nodeValue || '').slice(0, offset).replace(/\u200b/g, '').replace(/\s/g, '');
      if (before) return null;
      return previousChip(node);
    }
    if (node.nodeType === 1) {
      if (isChip(node)) return node.previousSibling ? previousChip(node) : null;
      if (isGap(node)) {
        const before = String(node.textContent || '').slice(0, offset).replace(/\u200b/g, '').replace(/\s/g, '');
        if (before) return null;
        return previousChip(node);
      }
      let prev = node.childNodes[offset - 1];
      while (prev) {
        if (isGap(prev) || (prev.nodeType === 3 && !String(prev.nodeValue || '').replace(/\u200b/g, '').trim())) {
          prev = prev.previousSibling;
          continue;
        }
        break;
      }
      return isChip(prev) ? prev : null;
    }
    return null;
  }

  function chipAfterCaret(node, offset) {
    if (!node) return null;
    if (node.nodeType === 3) {
      const after = String(node.nodeValue || '').slice(offset).replace(/\u200b/g, '').replace(/\s/g, '');
      if (after) return null;
      return nextChip(node);
    }
    if (node.nodeType === 1) {
      if (isChip(node)) return nextChip(node);
      if (isGap(node)) {
        const after = String(node.textContent || '').slice(offset).replace(/\u200b/g, '').replace(/\s/g, '');
        if (after) return null;
        return nextChip(node);
      }
      let next = node.childNodes[offset];
      while (next) {
        if (isGap(next) || (next.nodeType === 3 && !String(next.nodeValue || '').replace(/\u200b/g, '').trim())) {
          next = next.nextSibling;
          continue;
        }
        break;
      }
      return isChip(next) ? next : null;
    }
    return null;
  }

  function onKeyDown(e) {
    if (e.key !== 'Backspace' && e.key !== 'Delete') return;
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const editor = e.currentTarget;
    if (!editor) return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;

    if (!range.collapsed) {
      const chips = [...editor.querySelectorAll('.ref-chip')].filter((chip) => {
        try { return range.intersectsNode(chip); } catch { return false; }
      });
      if (chips.length) {
        e.preventDefault();
        chips.forEach((chip) => removeChip(chip, editor));
      }
      return;
    }

    const node = range.startContainer;
    const offset = range.startOffset;
    const chip = e.key === 'Backspace' ? chipBeforeCaret(editor, node, offset) : chipAfterCaret(node, offset);
    if (!chip) return;
    e.preventDefault();
    removeChip(chip, editor);
  }

  function bindEditor(editor) {
    if (!editor || editor.dataset.refChipBound === '1') return;
    editor.dataset.refChipBound = '1';
    editor.setAttribute('contenteditable', 'true');
    editor.addEventListener('keydown', onKeyDown);
    editor.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('.ref-chip-del') : null;
      if (!btn || !editor.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      removeChip(btn.closest('.ref-chip'), editor);
    });
    editor.addEventListener('input', () => updateEmpty(editor));
    editor.addEventListener('paste', (e) => {
      const textValue = (e.clipboardData || window.clipboardData)?.getData('text/plain');
      if (textValue == null) return;
      e.preventDefault();
      document.execCommand('insertText', false, textValue.replace(/\r\n/g, '\n'));
    });
    updateEmpty(editor);
  }

  function quoteButton(opts) {
    const o = opts || {};
    const escAttr = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const meta = typeof window.uiGlobalActionButtonMeta === 'function' ? window.uiGlobalActionButtonMeta('quote') : null;
    const icon = typeof window.uiGlobalActionIconSvg === 'function'
      ? window.uiGlobalActionIconSvg('quote')
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.3 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1M14.8 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
    const size = Math.max(20, Math.min(26, Number(o.size) || 24));
    const style = `${(meta && meta.style) || '--gact-color:#2f73e8;--gact-bg:#2f73e8;--gact-border:#2f73e8;--gact-fg:#fff;'};--gact-size:${size}px;--gact-radius:${Math.min(8, Math.round(size / 3))}px`;
    const label = o.title || '引用';
    return `<button type="button" class="chat-quote-btn gact-custom" data-gact="quote"
      data-gact-hover="${escAttr((meta && meta.hover) || 'darken')}" data-gact-click="${escAttr((meta && meta.click) || 'press')}"
      ${o.attrs || ''} style="${style}" title="${escAttr(label)}" aria-label="${escAttr(label)}">${icon}</button>`;
  }

  function insertQuote(editor, opts) {
    if (!editor || !window.RefChip) return '';
    bindEditor(editor);
    const key = String((opts && opts.key) || '');
    if (key && [...editor.querySelectorAll('.ref-chip')].some((chip) => chip.dataset.refKey === key)) return 'exists';
    const chip = create(Object.assign({}, opts || {}, { editor }));
    insert(editor, chip);
    return 'inserted';
  }

  window.RefChip = {
    ZWSP,
    TYPE_LABELS,
    create,
    insert,
    insertQuote,
    quoteButton,
    removeChip,
    text,
    clear,
    clearText,
    setUserText,
    syncLeading,
    focusEnd,
    bindEditor,
    updateEmpty,
    isChip,
  };
})();
