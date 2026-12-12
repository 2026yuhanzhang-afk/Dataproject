/* 个人助理输入框里的 `@` 提及：目前只有一个目标 —— 系统管理员。
 * ---------------------------------------------------------------
 * 为什么不是「再开一个表单」：
 *   用户发现系统有问题时正在用助理，让他切到「系统管理员」页面重新填一遍标题和描述，
 *   等于把已经说清楚的话再说一次。这里让他把话原样打出来，加个 @ 目标就行。
 *
 * 交互：
 *   输入 `@` → 光标下方弹出候选（可继续输入过滤）→ 回车/点击选中 → 落成一个 chip。
 *   有 chip 的消息在发送时不走普通问答，而是提单到 sys_issues（见 lib/assistant.js）。
 *
 * 为什么复用 RefChip：chip 的插入、退格整块删除、复制粘贴、空态占位都已经在
 *   ref-chip.js 里处理干净了，这里再写一套 contenteditable 的 caret 逻辑只会多一处 bug。
 * --------------------------------------------------------------- */
(() => {
  const TARGETS = [
    {
      key: 'sysadmin',
      title: '系统管理员',
      desc: '把这个问题提交到系统管理的问题台账',
      /* chip 文案：RefChip 的 chipText 是 `【type】label`，后端会按这个串剥离提及 */
      typeLabel: '提交给',
      label: '系统管理员',
    },
  ];

  /* 允许的「上一个字符」：行首、空白、零宽空格（\u200b），或者任何不属于邮箱用户名的字符。
     两条实测约束：
       1) 空输入框里 RefChip 会先塞一个 ZWSP 占位，它不属于 JS 的 \s，
          不显式列出来，刚打开输入框就敲 @ 会一点反应都没有；
       2) 中文里没人会在 @ 前面打空格（「这个按钮@系统管理员」才是常态），
          所以不能要求前面必须是空白；但邮箱 a@b.com 又不能误触发 ——
          于是改成「前一个字符不是邮箱用户名字符」才算提及。 */
  const MARK = /(^|[^A-Za-z0-9._%+@-])@([^@\s\u200b\ufeff\u00a0\u3000]{0,20})$/;

  let pop = null;          // 当前打开的候选浮层
  let popEditor = null;    // 浮层属于哪个输入框
  let activeIdx = 0;
  let items = [];
  let mentionRange = null; // 待替换的 `@frag` 范围

  const chipOf = (kind) => `.ref-chip[data-ref-kind="${kind}"]`;

  function editorOf(node) {
    if (!node) return null;
    const el = node.nodeType === 1 ? node : node.parentElement;
    return el && el.closest ? el.closest('[contenteditable="true"]') : null;
  }

  /* 取光标前正在输入的 `@片段`。只在「光标已折叠 + 就在文本节点里」时成立，
     选区和 DOM 一变就返回 null，避免把旧的 range 拿来乱改内容。 */
  function caretMention(editor) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) return null;
    if (!editor.contains(range.commonAncestorContainer)) return null;
    const node = range.startContainer;
    if (!node || node.nodeType !== 3) return null;
    /* 跨行不触发：先看这一行到光标为止的内容 */
    const upto = String(node.nodeValue || '').slice(0, range.startOffset);
    const m = upto.match(MARK);
    if (!m) return null;
    const frag = m[2] || '';
    const start = range.startOffset - frag.length - 1;
    if (start < 0) return null;
    const r = document.createRange();
    r.setStart(node, start);
    r.setEnd(node, range.startOffset);
    return { frag, start, end: range.startOffset, node, range: r };
  }

  function candidates(frag) {
    const kw = String(frag || '').toLowerCase();
    return TARGETS.filter((t) => !kw || t.title.toLowerCase().includes(kw) || t.key.includes(kw));
  }

  function ensurePop() {
    if (pop) return pop;
    pop = document.createElement('div');
    pop.className = 'asst-mention';
    pop.setAttribute('role', 'listbox');
    document.body.appendChild(pop);
    /* 用 mousedown + preventDefault：否则点候选时输入框先失焦，选区没了，插不进去 */
    pop.addEventListener('mousedown', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-mi]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      pick(Number(btn.dataset.mi));
    });
    return pop;
  }

  function placePop(range) {
    if (!pop) return;
    let rect = null;
    try { rect = range.getBoundingClientRect(); } catch { rect = null; }
    if (!rect || (!rect.width && !rect.height && !rect.top && !rect.left)) {
      const host = popEditor && popEditor.getBoundingClientRect();
      rect = host || { left: 40, bottom: 200, top: 180 };
    }
    const w = pop.offsetWidth || 260;
    const h = pop.offsetHeight || 56;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + w > window.innerWidth - 12) left = Math.max(12, window.innerWidth - w - 12);
    if (top + h > window.innerHeight - 12) top = Math.max(12, rect.top - h - 6);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function renderPop() {
    if (!pop) return;
    if (!items.length) { closePop(); return; }
    pop.innerHTML = `<div class="asst-mention-head">引用上下文 / 交给某个人</div>`
      + items.map((t, i) => `<button type="button" class="asst-mention-item${i === activeIdx ? ' is-active' : ''}" data-mi="${i}" role="option" aria-selected="${i === activeIdx}">
          <span class="asst-mention-ico">@</span>
          <span class="asst-mention-main"><b>${t.title}</b><small>${t.desc}</small></span>
        </button>`).join('');
  }

  function openPop(editor, m) {
    popEditor = editor;
    mentionRange = m;
    items = candidates(m.frag);
    activeIdx = 0;
    ensurePop();
    renderPop();
    if (!items.length) return;
    pop.classList.add('is-open');
    placePop(m.range);
  }

  function closePop() {
    if (!pop) return;
    pop.classList.remove('is-open');
    pop.innerHTML = '';
    popEditor = null;
    mentionRange = null;
    items = [];
    activeIdx = 0;
  }

  function pick(idx) {
    const target = items[idx];
    const editor = popEditor;
    const m = mentionRange;
    if (!target || !editor || !m) { closePop(); return; }
    /* 先把 `@片段` 删掉，再插 chip —— 顺序反了 chip 会被自己的删除范围带走 */
    try {
      const r = document.createRange();
      r.setStart(m.node, m.start);
      r.setEnd(m.node, m.end);
      r.deleteContents();
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch { closePop(); return; }
    closePop();
    if (window.RefChip) {
      const chip = window.RefChip.create({
        editor,
        kind: target.key,
        key: `mention|${target.key}`,
        typeLabel: target.typeLabel,
        label: target.label,
        title: `${target.typeLabel} ${target.label}`,
        className: 'asst-mention-chip',
        removable: true,
      });
      window.RefChip.insert(editor, chip);
    }
    if (typeof editor._asstMentionAfter === 'function') editor._asstMentionAfter(target);
    try { editor.focus({ preventScroll: true }); } catch { /* 忽略 */ }
  }

  /* ---------- 事件 ---------- */

  function onInput(e) {
    const editor = e.currentTarget;
    const m = caretMention(editor);
    if (!m) { if (popEditor === editor) closePop(); return; }
    openPop(editor, m);
  }

  function onKeyDown(e) {
    /* 浮层没开就完全不管，别影响宿主自己的 Enter/Backspace 逻辑 */
    if (!pop || !pop.classList.contains('is-open') || popEditor !== e.currentTarget) return;
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopImmediatePropagation();
      activeIdx = (activeIdx + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
      renderPop();
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      /* 必须 stopImmediatePropagation：宿主的 Enter=发送 是在本监听之后注册的，
         不拦下来就会出现「选完候选顺手把消息发出去」 */
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(activeIdx);
      return;
    }
    /* 只有一个候选时，空格也算确认 —— 否则「@系统管理员␣好好看看」会先把浮层关掉，
       留下一段光秃秃的文字，用户以为 @ 没生效 */
    if ((e.key === ' ' || e.key === 'Spacebar') && items.length === 1) {
      e.preventDefault();
      e.stopImmediatePropagation();
      pick(0);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closePop();
    }
  }

  function onDocDown(e) {
    if (!pop || !pop.classList.contains('is-open')) return;
    if (pop.contains(e.target)) return;
    if (popEditor && popEditor.contains(e.target)) return;
    closePop();
  }

  function attach(editor, opts) {
    if (!editor || editor.dataset.asstMentionBound === '1') return;
    editor.dataset.asstMentionBound = '1';
    if (window.RefChip) window.RefChip.bindEditor(editor);
    /* 用 capture 抢在宿主 keydown 之前，否则 Enter 已经被当成「发送」处理过了 */
    editor.addEventListener('keydown', onKeyDown, true);
    editor.addEventListener('input', onInput);
    editor.addEventListener('blur', () => {
      /* 点到候选上时 blur 会先来，但 mousedown 已经 preventDefault 过，这里不会被触发 */
      setTimeout(() => {
        if (!pop || !pop.classList.contains('is-open')) return;
        if (document.activeElement === editor) return;
        closePop();
      }, 120);
    });
    if (typeof opts === 'function') opts = { getPage: opts };
    const after = opts && opts.onPick;
    if (typeof after === 'function') editor._asstMentionAfter = after;
    if (!attach.bound) {
      attach.bound = true;
      document.addEventListener('mousedown', onDocDown, true);
      window.addEventListener('resize', closePop);
      window.addEventListener('scroll', closePop, true);
    }
  }

  /* 发送前取一次：是否 @ 了系统管理员 + 去掉提及标记后的正文 */
  function read(editor) {
    if (!editor) return { hit: false, text: '' };
    const hit = Boolean(editor.querySelector(chipOf('sysadmin')));
    const raw = window.RefChip
      ? window.RefChip.text(editor, { excludeChips: false })
      : String(editor.innerText || '');
    const text = raw
      .replace(/【提交给】\s*系统管理员/g, '')
      .split('\n').map((line) => line.replace(/[ \t]{2,}/g, ' ').trim()).join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return { hit, text, raw: raw.trim() };
  }

  /* 发送成功后清掉提及 chip，否则下一句还会被当成提单 */
  function clear(editor) {
    if (!editor) return;
    [...editor.querySelectorAll(chipOf('sysadmin'))].forEach((chip) => {
      if (window.RefChip) window.RefChip.removeChip(chip, editor);
      else chip.remove();
    });
  }

  /* ---------- 提单回执卡 ---------- */
  /* 助理工作台与全局浮窗共用一份，两处各写一遍 HTML 迟早样式对不上 */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* jsonb 列读回来可能是对象、也可能是一段 JSON 文本（历史上有一批行是双重编码的），
     判类型前先归一化，别让一张卡片因为存储细节整块消失。 */
  function normalizeCtx(v) {
    if (!v) return null;
    if (typeof v === 'object') return v;
    if (typeof v === 'string') {
      try { return JSON.parse(v); } catch { return null; }
    }
    return null;
  }

  function ticketCard(raw) {
    const ctx = normalizeCtx(raw);
    if (!ctx || ctx.kind !== 'sysadmin-ticket') return '';
    const id = String(ctx.issueId || '');
    const short = id.replace(/-/g, '').slice(0, 8);
    const state = ctx.diagnosed ? '已诊断' : '待处理';
    const from = ctx.page ? `提交自 ${esc(ctx.page)}` : '来自个人助理';
    return `<div class="asz-ticket" data-ticket="${esc(id)}">
      <span class="asz-ticket-badge">系统管理员</span>
      <div class="asz-ticket-main"><b>#${esc(short)} · ${esc(ctx.issueTitle || '')}</b><small>${esc(state)} · ${from}</small></div>
      ${id ? `<button class="asz-ticket-go" type="button" data-ticket-go="${esc(id)}">查看问题</button>` : ''}
    </div>`;
  }

  /* 卡片上的「查看问题」全局代理一次：两张列表都是整块 innerHTML 重绘，
     逐个按钮绑事件必然漏；走 document 代理就不怕重绘。 */
  if (!window.__asstTicketBound) {
    window.__asstTicketBound = true;
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-ticket-go]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.ticketGo;
      const nav = window.AivestorNav;
      if (nav && typeof nav.openSysadminIssue === 'function') { nav.openSysadminIssue(id); return; }
      if (nav && typeof nav.go === 'function') nav.go('sysadmin');
    });
  }

  window.AssistantMention = { attach, read, clear, close: closePop, ticketCard, normalizeCtx, targets: TARGETS };
})();
