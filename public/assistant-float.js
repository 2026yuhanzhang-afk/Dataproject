/* 全局个人助理浮窗（AssistantDock）
 * ---------------------------------------------------------------
 * PC：悬浮在界面之上的独立窗口，默认右贴边；可拖拽；贴边即自动隐藏成窄条，
 *     不贴边则不隐藏；每客户端记住位置；可勾选「不隐藏」与「固定最上层」。
 * 手机：右侧滑出的抽屉，不可拖拽、不可固定，靠返回键回到原界面。
 *
 * 两条硬约束：
 *   1) 不阻断主界面 —— 没有全屏遮罩，点击窗口以外照常操作主界面；
 *   2) 不被弹窗阻断 —— z-index 1500 高于所有 modal(60)，
 *      固定最上层时升到 2300，仍让右键菜单(2600)与 toast(2400+)盖在上面。
 * --------------------------------------------------------------- */
(() => {
  const LS_KEY = 'aivestor.assistant.dock.v1';
  const SNAP = 28;               // 距视口边缘多少像素算「贴边」
  const DEFAULTS = { x: null, y: 96, w: 380, h: 560, edge: 'right', autohide: true, pinned: false, open: false };

  const isPhone = () => window.innerWidth <= 900;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return { ...DEFAULTS };
      const o = JSON.parse(raw);
      return { ...DEFAULTS, ...o };
    } catch { return { ...DEFAULTS }; }
  }
  function saveState() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        x: st.x, y: st.y, w: st.w, h: st.h,
        edge: st.edge, autohide: st.autohide, pinned: st.pinned, open: st.open,
      }));
    } catch { /* 隐私模式写不进去，不影响使用 */ }
  }

  let st = loadState();
  let panel = null;     // 浮窗根
  let bodyEl = null;
  let railEl = null;
  let ballEl = null;
  let badgeEl = null;
  let inst = null;
  let dragging = false;
  let dragOff = { x: 0, y: 0 };
  let collapseTimer = 0;
  let mounted = false;
  let booted = false;

  /* ---------- 贴边计算 ---------- */

  function edgeOf(x, w) {
    if (x + w >= window.innerWidth - SNAP) return 'right';
    if (x <= SNAP) return 'left';
    return 'none';
  }

  function clampPos(x, y, w, h) {
    const maxX = Math.max(0, window.innerWidth - w);
    const maxY = Math.max(0, window.innerHeight - h);
    return { x: Math.max(0, Math.min(maxX, x)), y: Math.max(0, Math.min(maxY, y)) };
  }

  /* 首次使用没有记录位置：右贴边、竖直居中偏上 */
  function initialRect() {
    const w = st.w;
    const h = Math.min(st.h, Math.max(360, window.innerHeight - 80));
    if (isPhone()) return { x: Math.max(0, window.innerWidth - w), y: 0, w, h };
    if (st.x == null) return { x: Math.max(0, window.innerWidth - w - 20), y: Math.min(st.y, Math.max(12, window.innerHeight - h - 60)), w, h };
    const p = clampPos(st.x, st.y, w, h);
    return { x: p.x, y: p.y, w, h };
  }

  function applyLayout() {
    if (!panel) return;
    const phone = isPhone();
    panel.dataset.mode = phone ? 'sheet' : 'float';
    if (phone) {
      /* 手机端固定右侧整高，不吃记住的位置 */
      panel.style.left = '';
      panel.style.top = '';
      panel.style.width = '';
      panel.style.height = '';
      panel.dataset.edge = 'right';
      panel.classList.remove('is-collapsed');
      return;
    }
    const r = initialRect();
    panel.style.left = `${r.x}px`;
    panel.style.top = `${r.y}px`;
    panel.style.width = `${r.w}px`;
    panel.style.height = `${r.h}px`;
    st.x = r.x; st.y = r.y; st.w = r.w;
    panel.dataset.edge = st.edge || edgeOf(r.x, r.w);
    panel.classList.toggle('is-pinned', Boolean(st.pinned));
    if (!st.autohide || st.edge === 'none') panel.classList.remove('is-collapsed');
  }

  /* ---------- DOM ---------- */

  /* app.js 里有多处 document.body.innerHTML = ...（登录页、应用外壳都这么渲染），
     整块 body 被重写时会把浮窗和浮球一起抹掉。节点一旦脱离文档，后续所有
     open()/quote() 都打在一个不可见的节点上——表现为「点了没反应、球也不见了」。
     所以这里做两件事：挂载前先自检，再用 MutationObserver 兜住任何一次重渲染。 */
  function ensureAttached() {
    if (panel && !panel.isConnected) document.body.appendChild(panel);
    if (ballEl && !ballEl.isConnected) document.body.appendChild(ballEl);
  }

  function watchDetach() {
    if (typeof MutationObserver !== 'function' || !document.body) return;
    const mo = new MutationObserver(() => {
      /* 只在真的脱离时才补，补完 isConnected 为 true，下一轮就是空操作，不会自激 */
      if (panel && !panel.isConnected) document.body.appendChild(panel);
      if (ballEl && !ballEl.isConnected) document.body.appendChild(ballEl);
    });
    mo.observe(document.body, { childList: true });
  }

  function ensureDom() {
    if (panel) return;
    panel = document.createElement('div');
    panel.className = 'asst-float';
    panel.innerHTML = `
      <div class="asst-float-panel" role="dialog" aria-label="个人助理">
        <header class="asst-float-bar" data-drag>
          <span class="asst-float-grip" aria-hidden="true">⠿</span>
          <b>个人助理</b>
          <span class="asst-float-badge" data-badge hidden>0</span>
          <span class="asst-float-sp"></span>
          <button type="button" class="asst-float-btn" data-act="pin" title="固定在最上层" aria-label="固定在最上层">📌</button>
          <button type="button" class="asst-float-btn" data-act="autohide" title="贴边时自动隐藏" aria-label="贴边时自动隐藏">◧</button>
          <button type="button" class="asst-float-btn" data-act="close" title="关闭（回到悬浮球）" aria-label="关闭">✕</button>
        </header>
        <div class="asst-float-body"></div>
      </div>
      <button type="button" class="asst-float-rail" data-rail title="展开个人助理" aria-label="展开个人助理">✧</button>`;
    document.body.appendChild(panel);

    bodyEl = panel.querySelector('.asst-float-body');
    railEl = panel.querySelector('[data-rail]');
    badgeEl = panel.querySelector('[data-badge]');

    ballEl = document.createElement('button');
    ballEl.type = 'button';
    ballEl.className = 'asst-ball';
    ballEl.title = '个人助理（右键任意内容可直接引用）';
    ballEl.innerHTML = '<span>✧</span><i class="asst-ball-badge" data-ball-badge hidden></i>';
    document.body.appendChild(ballEl);

    panel.querySelector('[data-act="close"]').addEventListener('click', close);
    panel.querySelector('[data-act="pin"]').addEventListener('click', () => {
      st.pinned = !st.pinned;
      saveState();
      applyLayout();
      if (st.pinned) { panel.classList.remove('is-collapsed'); }
      syncButtons();
    });
    panel.querySelector('[data-act="autohide"]').addEventListener('click', () => {
      st.autohide = !st.autohide;
      saveState();
      applyLayout();
      syncButtons();
    });
    ballEl.addEventListener('click', () => open());
    railEl.addEventListener('click', () => { uncollapse(); });
    railEl.addEventListener('mouseenter', () => { uncollapse(); });

    bindDrag();
    bindAutoCollapse();
    syncButtons();
    watchDetach();
  }

  function syncButtons() {
    if (!panel) return;
    const pin = panel.querySelector('[data-act="pin"]');
    const auto = panel.querySelector('[data-act="autohide"]');
    pin.classList.toggle('is-on', st.pinned);
    pin.title = st.pinned ? '已固定在最上层（点击取消）' : '固定在最上层';
    auto.classList.toggle('is-on', st.autohide);
    auto.title = st.autohide ? '贴边时自动隐藏（点击关闭）' : '贴边时保持展开';
  }

  function uncollapse() {
    if (!panel) return;
    if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = 0; }
    panel.classList.remove('is-collapsed');
  }

  function collapseAfterDelay() {
    if (!panel) return;
    if (st.pinned || !st.autohide) return;
    if (isPhone()) return;
    if (st.edge === 'none') return;
    if (collapseTimer) clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      collapseTimer = 0;
      if (dragging) return;
      panel.classList.add('is-collapsed');
    }, 420);
  }

  function bindAutoCollapse() {
    panel.addEventListener('mouseenter', uncollapse);
    panel.addEventListener('mouseleave', () => { if (!dragging) collapseAfterDelay(); });
    /* 输入时不要把窗口收走 */
    panel.addEventListener('focusin', () => {
      if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = 0; }
      panel.classList.remove('is-collapsed');
    });
  }

  /* ---------- 拖拽（仅 PC） ---------- */

  function bindDrag() {
    const bar = panel.querySelector('[data-drag]');
    bar.addEventListener('pointerdown', (e) => {
      if (isPhone()) return;
      if (e.button !== 0) return;
      if (e.target.closest('button')) return;
      const r = panel.getBoundingClientRect();
      dragging = true;
      dragOff = { x: e.clientX - r.left, y: e.clientY - r.top };
      panel.classList.add('is-dragging');
      try { bar.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
      e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const w = panel.offsetWidth;
      const h = panel.offsetHeight;
      const p = clampPos(e.clientX - dragOff.x, e.clientY - dragOff.y, w, h);
      panel.style.left = `${p.x}px`;
      panel.style.top = `${p.y}px`;
      panel.dataset.edge = edgeOf(p.x, w);
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      panel.classList.remove('is-dragging');
      const r = panel.getBoundingClientRect();
      st.x = r.left; st.y = r.top; st.w = r.width; st.h = r.height;
      st.edge = edgeOf(r.left, r.width);
      saveState();
      applyLayout();
      if (st.edge === 'none' || !st.autohide) panel.classList.remove('is-collapsed');
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }

  /* ---------- 实例 ---------- */

  function mountInstance() {
    if (mounted || !bodyEl) return inst;
    if (typeof window.mountEmbeddedAssistant !== 'function') return null;
    inst = window.mountEmbeddedAssistant({
      el: bodyEl,
      type: 'workspace',
      title: '个人助理',
      subtitle: '右键或长按界面内容引用后提问；输入 @ 可以把问题交给系统管理员',
      placeholder: '问引用的内容，或 @系统管理员 提一个问题…',
      clearContextOnSend: true,
    });
    mounted = true;
    return inst;
  }

  function updateBadge() {
    const n = inst && inst.parts ? inst.parts.length : 0;
    if (badgeEl) {
      badgeEl.hidden = !n;
      badgeEl.textContent = String(n);
    }
    const bb = ballEl && ballEl.querySelector('[data-ball-badge]');
    if (bb) {
      bb.hidden = !n;
      bb.textContent = String(n);
    }
  }

  /* ---------- 对外 ---------- */

  function open(opts) {
    ensureDom();
    ensureAttached();
    /* 组件没挂上就别开一个空壳：既不该藏球，也不该让用户以为打开了 */
    const mountedOk = mountInstance();
    if (!mountedOk) {
      if (ballEl && ballEl.isConnected) ballEl.classList.remove('is-hidden');
      if (window.kbTip) window.kbTip('助理组件未加载，请刷新页面重试', 'err');
      return;
    }
    panel.dataset.open = '1';
    panel.classList.add('is-open');
    if (ballEl) ballEl.classList.add('is-hidden');
    panel.classList.remove('is-collapsed');
    st.open = true;
    saveState();
    applyLayout();
    updateBadge();
    if (!opts || opts.focus !== false) {
      try { inst && inst.focus(); } catch { /* 忽略 */ }
    }
  }

  function close() {
    if (!panel) return;
    panel.classList.remove('is-open');
    panel.dataset.open = '0';
    st.open = false;
    saveState();
    if (ballEl) ballEl.classList.remove('is-hidden');
  }

  function toggle() {
    if (!panel) return open();
    if (panel.classList.contains('is-open')) close();
    else open();
  }

  /* 引用：ref-menu 的唯一入口。追加而非替换，所以可以连续引用多个 */
  function quote(list) {
    ensureDom();
    ensureAttached();
    if (!inst) mountInstance();
    if (!inst) {
      if (window.kbTip) window.kbTip('助理未加载，请刷新页面重试', 'err');
      return { added: 0, total: 0 };
    }
    const res = inst.addRefs(list) || { added: 0, total: 0 };
    open({ focus: true });
    updateBadge();
    if (res.added) {
      const msg = res.added > 1 ? `已引用 ${res.added} 项` : '已引用 1 项';
      if (window.kbTip) window.kbTip(msg);
    }
    return res;
  }

  function boot() {
    if (booted) return;
    booted = true;
    ensureDom();
    ensureAttached();
    applyLayout();
    if (st.open) open({ focus: false });
    else if (ballEl) ballEl.classList.remove('is-hidden');
    window.addEventListener('resize', () => {
      if (!panel) return;
      applyLayout();
      if (isPhone()) panel.classList.remove('is-collapsed');
    });
    /* 切到别的页面时不丢引用，也不强关窗口；只同步一次布局 */
    window.addEventListener('hashchange', () => { if (panel) setTimeout(applyLayout, 60); });
  }

  window.AssistantDock = {
    boot,
    open,
    close,
    toggle,
    quote,
    get instance() { return inst; },
    get parts() { return (inst && inst.parts) || []; },
    get state() { return { ...st }; },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
