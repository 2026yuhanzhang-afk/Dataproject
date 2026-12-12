/* 全局引用菜单（RefMenu）
 * ---------------------------------------------------------------
 * PC   ：在任意可引用元素上右键 →「问我的助理」→ 每个可引用对象一行
 * 手机 ：长按 500ms → 同样出菜单
 *
 * 菜单只做一件事：把「右键点到的东西」变成引用。文案统一是「引用 + 名词」：
 *   表格 → 引用表 / 引用列（字段）/ 引用行（数据）/ 引用单元格
 *   文档 → 引用全文 / 引用选中内容（点后者会自动先带文档，再带这段内容）
 *   对话 → 引用对话；统计卡 → 引用统计卡；图表 → 引用图表
 *
 * 三条不破坏现有功能的约束：
 *   1) 保留输入区原生菜单：input / textarea / contenteditable 上不接管；
 *   2) 尊重已有的局部右键：目标自己处理过 contextmenu 就不抢（defaultPrevented 直接返回）；
 *   3) 多候选时用菜单本身消歧：一行一个对象，点哪行就引用哪个，不弹二次确认。
 * --------------------------------------------------------------- */
(() => {
  const HOLD_MS = 500;        // 长按阈值
  const MOVE_TOLERANCE = 12;  // 长按期间手指抖动容忍（px）
  const EDGE_PAD = 8;         // 菜单离视口边的距离

  let menuEl = null;
  let menuCtx = null;         // { candidates, x, y }
  let holdTimer = 0;
  let holdStart = null;
  let holdEl = null;
  let swallowClick = false;

  const isEditable = (el) => {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], .ref-editor, .kb-chat-editor'));
  };
  const inOwnUi = (el) => Boolean(el && el.closest && el.closest('.ref-menu, .asst-float, .asst-sheet'));

  function close() {
    if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    menuEl = null;
    menuCtx = null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  const nounOf = (c) => (window.RefCore && window.RefCore.nounOf ? window.RefCore.nounOf(c) : (c.kind || '内容'));

  /* 点「引用选中内容」时先带文档：助理要知道这句话出自哪份文件 */
  function expand(c) {
    const list = [];
    if (c && c.kind === 'doc-selection' && c.__parent) list.push(c.__parent);
    if (c) list.push(c);
    return list;
  }

  function render(candidates, x, y) {
    close();
    const multi = candidates.length > 1;

    menuEl = document.createElement('div');
    menuEl.className = 'ref-menu';
    if (multi) menuEl.classList.add('is-multi');
    menuEl.setAttribute('role', 'menu');
    const items = candidates.map((c, i) => `<button type="button" class="ref-menu-item" role="menuitem" data-ref-idx="${i}">
          <span class="ref-menu-ico" aria-hidden="true">⧉</span>
          <span class="ref-menu-label">引用${esc(nounOf(c))}</span>
        </button>`).join('');
    /* 元素自带的管理动作（如知识库文件行的改名 / 删除）追加在引用项后面 */
    const extras = [];
    candidates.forEach((c) => {
      (c.__extra || []).forEach((x) => { if (x && x.label && !extras.some((e) => e.label === x.label)) extras.push(x); });
    });
    const extraHtml = extras.map((x, i) => `<button type="button" class="ref-menu-item ref-menu-plain" role="menuitem" data-ref-extra="${i}">
        <span class="ref-menu-label">${esc(x.label)}</span>
      </button>`).join('');

    /* 纯文字/选中内容才给「复制文字」：表格行那种复制意义不大，菜单也保持干净 */
    const copyable = candidates.length === 1 && ['text', 'doc-selection'].includes(candidates[0].kind);
    menuEl.innerHTML = `
      <div class="ref-menu-head">问我的助理</div>
      ${items}
      ${extraHtml ? `<div class="ref-menu-sep"></div>${extraHtml}` : ''}
      ${copyable ? `<div class="ref-menu-sep"></div>
      <button type="button" class="ref-menu-item ref-menu-plain" role="menuitem" data-ref-action="copy">
        <span class="ref-menu-label">复制文字</span>
      </button>` : ''}`;
    document.body.appendChild(menuEl);

    /* 先放在 0,0 量尺寸，再按视口翻转，避免闪一下 */
    menuEl.style.left = '0px';
    menuEl.style.top = '0px';
    const box = menuEl.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + box.width + EDGE_PAD > window.innerWidth) left = Math.max(EDGE_PAD, x - box.width);
    if (top + box.height + EDGE_PAD > window.innerHeight) top = Math.max(EDGE_PAD, y - box.height);
    menuEl.style.left = `${Math.round(left)}px`;
    menuEl.style.top = `${Math.round(top)}px`;

    menuEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-ref-idx], [data-ref-action], [data-ref-extra]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const ctx = menuCtx;
      const extraList = ctx ? ctx.extras : [];
      close();
      if (!ctx) return;
      if (btn.dataset.refExtra != null) {
        const x = extraList[Number(btn.dataset.refExtra)];
        if (x && typeof x.run === 'function') x.run();
      } else if (btn.dataset.refIdx != null) {
        ask(expand(ctx.candidates[Number(btn.dataset.refIdx)]));
      } else if (btn.dataset.refAction === 'copy') {
        const text = pickText(ctx.candidates[0]);
        if (text && navigator.clipboard) {
          navigator.clipboard.writeText(text).then(
            () => tip('已复制'),
            () => tip('复制失败', 'err'),
          );
        }
      }
    });

    menuCtx = { candidates, x, y, extras };
  }

  function pickText(c) {
    if (!c) return '';
    let d = c.digest;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    if (d && typeof d === 'object') {
      if (d.内容) return String(d.内容);
      if (d.text) return String(d.text);
      if (d.内容 && typeof d.内容 === 'object') return Object.entries(d.内容).map(([k, v]) => `${k}：${v}`).join('\n');
      if (d.cells) return Object.entries(d.cells).map(([k, v]) => `${k}：${v}`).join('\n');
    }
    return c.label || '';
  }

  function tip(msg, level) {
    if (window.kbTip) return window.kbTip(msg, level);
    if (typeof toast === 'function') return toast(msg, level);
  }

  /* 引用 → 浮窗。统一走 AssistantDock（全局个人助理浮窗） */
  function ask(objs) {
    const list = (objs || []).filter(Boolean);
    if (!list.length) return;
    if (window.AssistantDock && typeof window.AssistantDock.quote === 'function') {
      window.AssistantDock.quote(list);
      return;
    }
    if (typeof window.quoteToAssistant === 'function') {
      const one = list[list.length - 1];
      window.quoteToAssistant({
        instanceKey: '__dockedAsst',
        payload: { kind: 'workspace', parts: [one] },
        label: one.label,
      });
      return;
    }
    tip('助理未加载，请刷新页面', 'err');
  }

  /* ---------- PC：右键 ---------- */

  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;          // 目标自己处理了右键
    if (isEditable(e.target) || inOwnUi(e.target)) return;  // 输入区保留原生
    if (!window.RefCore) return;
    const candidates = window.RefCore.resolve(e.target);
    if (!candidates.length) return;          // 没有可引用对象，放行原生菜单
    e.preventDefault();
    render(candidates, e.clientX, e.clientY);
  });

  /* ---------- 手机：长按 ---------- */

  function clearHold() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
    holdStart = null;
    holdEl = null;
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;   // 鼠标交给右键
    if (e.button !== 0) return;
    if (isEditable(e.target) || inOwnUi(e.target)) return;
    if (!window.RefCore) return;
    clearHold();
    holdStart = { x: e.clientX, y: e.clientY };
    holdEl = e.target;
    holdTimer = setTimeout(() => {
      holdTimer = 0;
      const candidates = window.RefCore.resolve(holdEl);
      if (!candidates.length) return;
      swallowClick = true;
      if (navigator.vibrate) { try { navigator.vibrate(12); } catch { /* 忽略 */ } }
      render(candidates, holdStart.x, holdStart.y);
    }, HOLD_MS);
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (!holdStart) return;
    if (Math.abs(e.clientX - holdStart.x) > MOVE_TOLERANCE || Math.abs(e.clientY - holdStart.y) > MOVE_TOLERANCE) clearHold();
  }, { passive: true });

  document.addEventListener('pointerup', clearHold, { passive: true });
  document.addEventListener('pointercancel', clearHold, { passive: true });

  /* 长按已弹出菜单时，吞掉紧随其后的 click，避免同时打开详情 */
  document.addEventListener('click', (e) => {
    if (!swallowClick) return;
    if (e.target.closest && e.target.closest('.ref-menu')) { swallowClick = false; return; }
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  /* ---------- 关闭条件 ---------- */

  document.addEventListener('pointerdown', (e) => {
    if (!menuEl) return;
    if (e.target.closest && e.target.closest('.ref-menu')) return;
    close();
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });

  window.addEventListener('resize', close);
  window.addEventListener('scroll', close, true);

  window.RefMenu = {
    open: (el, x, y) => {
      if (!window.RefCore) return [];
      const c = window.RefCore.resolve(el);
      if (c.length) render(c, x, y);
      return c;
    },
    close,
    /* 供其他模块直接按对象引用（不经过 DOM） */
    ask,
  };
})();
