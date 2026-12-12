/* 内嵌个人助理：邮箱 / 日程右侧对话窗，复用知识库对话视觉 */
(() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* 用户自己输入的话保持纯文本：他写的就是他想说的，不该被当成格式 */
  const fmt = (text) => esc(text || '')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^&gt;\s?(.*)$/gm, '<span class="kb-chat-quote">$1</span>')
    .replace(/\n/g, '<br />');
  /* 助理回复走完整 Markdown（GFM 表格/列表/代码块 + KaTeX 公式）。
     复用协同页那份 collab-md.js（window.collabRenderContent），它已带好 XSS 边界：
     html 转义、图片降级文字、链接白名单。拿不到就退回纯文本，绝不裸用 marked.parse。 */
  const fmtAi = (text) => {
    const raw = String(text == null ? '' : text);
    if (!raw.trim()) return '';
    if (typeof window.collabRenderContent === 'function') {
      try {
        return window.collabRenderContent(raw, [], { isAgent: true, names: () => [] });
      } catch (e) {
        /* 渲染失败退回纯文本，宁可少点样式也不要空白 */
      }
    }
    return fmt(raw);
  };
  const timeText = (v) => {
    if (!v) return '';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  };
  const middleEllipsis = (value, max = 20) => {
    const chars = Array.from(String(value == null ? '' : value).replace(/\s+/g, ' ').trim());
    if (chars.length <= max) return chars.join('');
    const keep = Math.max(1, max - 3);
    const head = Math.ceil(keep / 2);
    const tail = keep - head;
    return chars.slice(0, head).join('') + '...' + chars.slice(chars.length - tail).join('');
  };

  function mount(opts) {
    const el = opts && opts.el;
    if (!el) return null;
    const type = ['mail', 'calendar', 'attachment', 'workspace'].includes(opts.type) ? opts.type : 'mail';
    const isMail = type === 'mail';
    const isCalendar = type === 'calendar';
    const isWorkspace = type === 'workspace';
    const sessionKey = String(opts.sessionKey || '');
    const title = opts.title || (isMail ? '个人助理 · 邮箱' : (isCalendar ? '个人助理 · 日程' : (isWorkspace ? '个人助理' : '个人助理 · 审批流附件')));
    const subtitle = opts.subtitle || (isMail
      ? '引用邮件提问，或让我总结、起草回复'
      : (isCalendar ? '结合当前日程视图提问' : (isWorkspace
        ? '右键或长按界面任意内容，引用后提问'
        : '围绕当前审批附件提问，可引用框选内容或截图')));
    const placeholder = opts.placeholder || (isMail
      ? '问这封邮件，或让我起草回复…'
      : (isCalendar ? '问日程安排，或让我整理待办…' : (isWorkspace
        ? '问引用的内容，或直接提问…'
        : '问当前审批附件，或让我解释框选内容…')));
    const suggestions = Array.isArray(opts.suggestions) ? opts.suggestions : (isMail
      ? ['总结这封邮件的要点', '列出需要我处理的事项', '起草一封回复']
      : (isCalendar ? ['今天有什么安排', '本周有哪些会议', '把明天整理成待办'] : (isWorkspace
        ? ['总结引用的内容', '这些数据有什么问题', '按要点整理成清单']
        : ['这份审批附件主要讲了什么', '提炼关键条款和风险', '解释我框选的内容'])));

    el.classList.add('embed-assistant');
    el.innerHTML = `<div class="kb-chat-head">
        <div><b>${esc(title)}</b><span>${esc(subtitle)}</span></div>
        <button class="kb-chat-open" type="button" data-open>打开完整助理 ↗</button>
      </div>
      <div class="kb-chat-list" data-list><div class="kb-chat-loading">正在连接个人助理…</div></div>
      <div class="kb-chat-compose">
        <div class="kb-chat-sugs" data-sugs>${suggestions.map((s) => `<button type="button" data-sug="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <div class="kb-chat-inputbox">
          <div class="kb-chat-editor ref-editor" data-input contenteditable="true" role="textbox" data-placeholder="${esc(placeholder)}"></div>
        </div>
        <div class="kb-chat-bar"><span>Enter 发送 · Shift+Enter 换行</span><button class="btn" type="button" data-send>发送</button></div>
      </div>`;

    const q = (s) => el.querySelector(s);
    const listEl = q('[data-list]');
    const inputEl = q('[data-input]');
    const sendBtn = q('[data-send]');
    if (window.decorateGlobalActionElement) window.decorateGlobalActionElement(sendBtn, 'send', { mode: 'pill', label: '发送' });
    let topicId = '';
    let messages = [];
    /* 统一用 parts 存引用：workspace 每个元素是一个标准引用对象（可连续加多个）；
       旧类型（mail/calendar/attachment）只有 1 项，原始上下文挂在 __payload 上 */
    let parts = [];
    let sending = false;

    if (window.RefChip && inputEl) window.RefChip.bindEditor(inputEl);
    /* `@系统管理员`：选中后发送时不走普通问答，直接提单到 sys_issues。
       必须紧跟在 bindEditor 之后、发送/回车监听之前注册，否则后注册的
       「Enter 即发送」会先命中，选候选时顺手把消息发出去。 */
    if (window.AssistantMention && inputEl) window.AssistantMention.attach(inputEl);

    /* chip 上只显示两段：类型（文档 / 选中文本 / 项目 / 统计卡 …）+ 具体名字。
       类型名统一由 RefCore.typeLabelOf 决定，避免各页各写一套文案。 */
    function chipTypeLabel(p) {
      if (isWorkspace) {
        if (window.RefCore && window.RefCore.typeLabelOf) return window.RefCore.typeLabelOf(p);
        return (window.RefCore && window.RefCore.KINDS[p.kind]) || p.kind || '引用';
      }
      if (isMail) return '引用邮件';
      if (isCalendar) return '当前视图';
      if (type === 'attachment') return '引用附件';
      return '引用';
    }

    function chipKind(p) {
      if (isWorkspace) return 'content';
      if (isMail) return 'file';
      return (p && p.__payload && p.__payload.selection) ? 'selection' : 'file';
    }

    function renderCtx() {
      if (!inputEl || !window.RefChip) return;
      const chips = parts.map((p, idx) => window.RefChip.create({
        kind: chipKind(p),
        key: `${type}|${idx}|${p.label || ''}`,
        typeLabel: chipTypeLabel(p),
        label: String(p.label || '引用'),
        title: String(p.label || ''),
        className: 'kb-chat-chip',
        slot: 'embed-context',
        removable: true,
        onRemove: () => { parts.splice(idx, 1); renderCtx(); },
      }));
      window.RefChip.syncLeading(inputEl, chips, 'embed-context');
    }

    /* 连续引用多个：按指纹去重，同一对象反复引用只保留一个 chip */
    function addRefs(list) {
      const arr = Array.isArray(list) ? list : [list];
      let added = 0;
      for (const raw of arr) {
        if (!raw) continue;
        if (!isWorkspace) {
          parts.push({ label: String(raw.__label || raw.label || ''), __payload: raw.__payload || raw });
          added += 1;
          continue;
        }
        const fp = window.RefCore ? window.RefCore.fingerprint(raw) : `${raw.kind}|${raw.label}`;
        if (parts.some((p) => p.__fp === fp)) continue;
        parts.push({
          kind: raw.kind,
          label: raw.label,
          ref: raw.ref,
          digest: raw.digest,
          /* type/noun 只用于 chip 上显示「项目 / 对话 / 选中文本」这类类型名，不发后端 */
          type: raw.type || raw.noun || '',
          __fp: fp,
        });
        added += 1;
      }
      if (added) renderCtx();
      return { added, total: parts.length };
    }

    function removeRef(key) {
      const i = parts.findIndex((p) => p.__fp === key || `${p.kind}|${p.label}` === key);
      if (i >= 0) { parts.splice(i, 1); renderCtx(); }
    }

    /* 旧接口：整体替换为单个上下文（mail / calendar / attachment 仍在用）。
       session_key 继续合并进去，后端按它区分不同附件的会话。 */
    function setContext(value, label) {
      parts = [];
      if (value) parts.push({ label: String(label || ''), __payload: { ...value, session_key: sessionKey } });
      renderCtx();
    }

    function clearContext() { parts = []; renderCtx(); }

    /* 组装发往后端的 context：workspace 传数组，其余保持原有的单对象结构 */
    function buildPayload() {
      if (isWorkspace) {
        if (!parts.length) return null;
        return {
          kind: 'workspace',
          parts: parts.map((p) => ({ kind: p.kind, label: p.label, ref: p.ref || null, digest: p.digest || null })),
        };
      }
      return parts.length ? (parts[0].__payload || null) : null;
    }

    function renderMessages() {
      if (!listEl) return;
      if (!messages.length) {
        const emptyTitle = isMail ? '把邮件带进来问' : (isCalendar ? '结合日程问助理' : (isWorkspace ? '引用任何内容来提问' : '把附件带进来问'));
        const emptyText = isMail
          ? '点每封邮件右侧的「引用」，再输入问题；也可以先让我总结当前视图。'
          : (isCalendar
            ? '我会读取当前月份和选中日期的日程，回答今天、明天、本周的安排。'
            : (isWorkspace
              ? '在任意表格行、统计卡、图表、导航、流程节点或文档上右键（手机长按），选「问我的助理」；可以连续引用多个对象后一起提问。'
              : '当前审批附件会自动带入；在中间预览里框选文字或点「截图」，也能一起作为提问上下文。'));
        listEl.innerHTML = `<div class="kb-chat-empty"><span>✧</span><b>${emptyTitle}</b>
          <p>${emptyText}</p></div>`;
        return;
      }
      listEl.innerHTML = messages.map((m) => {
        const ctx = window.AssistantMention
          ? window.AssistantMention.normalizeCtx(m.context)
          : (m.context || null);
        let cite = '';
        if (m.role === 'user' && isMail && ctx && ctx.kind === 'mail') {
          cite = `<div class="kb-chat-cite">引用邮件 · ${esc(String(ctx.subject || '（无主题）').slice(0, 70))}</div>`;
        } else if (m.role === 'user' && isCalendar && ctx && ctx.kind === 'calendar') {
          cite = `<div class="kb-chat-cite">当前日程 · ${esc(String(ctx.month || ctx.selected || '').slice(0, 40))}</div>`;
        } else if (m.role === 'user' && type === 'attachment' && ctx && ctx.kind === 'attachment') {
          const sel = ctx.selection;
          const extra = sel ? ` · ${sel.screenshot ? '框选截图' : (sel.type === 'image' ? '选中图片' : '选中文本')}` : '';
          cite = `<div class="kb-chat-cite">引用附件 · ${esc(String(ctx.file_name || ctx.title || '当前附件').slice(0, 70))}${esc(extra)}</div>`;
        } else if (m.role === 'user' && ctx && ctx.kind === 'sysadmin') {
          cite = '<div class="kb-chat-cite">提交给 · 系统管理员</div>';
        }
        const ticket = (m.role === 'assistant' && window.AssistantMention)
          ? window.AssistantMention.ticketCard(ctx)
          : '';
        return `<div class="kb-chat-msg ${m.role === 'user' ? 'me' : 'ai'}">
          ${m.role === 'assistant' ? '<div class="kb-chat-avatar">✧</div>' : ''}
          <div class="kb-chat-bubble-wrap">${cite}<div class="kb-chat-bubble">${m.role === 'assistant' ? fmtAi(m.content) : fmt(m.content)}</div>${ticket}</div>
        </div>`;
      }).join('');
      listEl.scrollTop = listEl.scrollHeight;
    }

    async function load() {
      try {
        const r = await api('/assistant/embed/session', {
          method: 'POST',
          body: { type, key: opts.sessionKey || '', title: opts.topicTitle || '' },
        });
        topicId = r.data.topic.id;
        messages = (r.data.messages || []).filter((m) => {
          if (type !== 'attachment' || !sessionKey) return true;
          return !!(m.context && m.context.session_key === sessionKey);
        });
        renderMessages();
      } catch (e) {
        listEl.innerHTML = `<div class="kb-chat-error">${esc(e.message || '个人助理加载失败')}</div>`;
      }
    }

    async function send() {
      if (sending) return;
      /* 先问提及组件：有 chip 就是提单，正文要按「去掉提及标记」的那份算 */
      const mention = window.AssistantMention ? window.AssistantMention.read(inputEl) : null;
      const isTicket = Boolean(mention && mention.hit);
      const content = isTicket
        ? String(mention.text || '').trim()
        : String((window.RefChip ? window.RefChip.text(inputEl, { excludeChips: true }) : inputEl.innerText) || '').trim();
      if (!content) { inputEl.focus(); return; }
      if (!topicId) return;
      sending = true;
      sendBtn.disabled = true;
      const payload = buildPayload();
      const optimistic = { id: 'tmp-' + Date.now(), role: 'user', content, context: isTicket ? { kind: 'sysadmin' } : payload };
      messages.push(optimistic);
      if (window.RefChip) window.RefChip.clearText(inputEl);
      renderMessages();
      try {
        const body = isTicket
          ? {
            content,
            target: 'sysadmin',
            page: (window.AivestorNav && window.AivestorNav.page) || String(location.hash || '').replace(/^#/, ''),
            context: payload,
          }
          : { content, context: payload };
        const r = await api('/assistant/embed/topics/' + topicId + '/messages', { method: 'POST', body });
        messages.pop();
        messages.push(...(r.data.messages || []));
        renderMessages();
        /* 提单成功后把提及 chip 也清掉，否则下一句还会被当成提单 */
        if (isTicket && window.AssistantMention) window.AssistantMention.clear(inputEl);
        /* 全局助理发完即清引用，避免下一问带着上一问的对象；其余类型沿用原设置 */
        if (isWorkspace ? opts.clearContextOnSend !== false : opts.clearContextOnSend) clearContext();
      } catch (e) {
        messages = messages.filter((m) => m !== optimistic);
        renderMessages();
        if (window.RefChip) window.RefChip.setUserText(inputEl, content);
        else inputEl.innerText = content;
        if (window.kbTip) window.kbTip(e.message || '发送失败', 'err');
        else alert(e.message || '发送失败');
      } finally {
        sending = false;
        sendBtn.disabled = false;
        inputEl.focus();
      }
    }

    sendBtn.addEventListener('click', send);
    q('[data-sugs]')?.querySelectorAll('[data-sug]').forEach((b) => b.addEventListener('click', () => {
      if (window.RefChip) window.RefChip.setUserText(inputEl, b.dataset.sug);
      else inputEl.innerText = b.dataset.sug;
      inputEl.focus();
    }));
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    q('[data-open]').addEventListener('click', () => {
      try {
        if (typeof state !== 'undefined') {
          state.assistantTopic = topicId;
          state.page = 'assistant';
        }
        location.hash = '#assistant';
        if (typeof renderApp === 'function') renderApp();
      } catch {
        location.hash = '#assistant';
      }
    });

    renderCtx();
    load();

    return {
      el,
      type,
      setContext,
      clearContext,
      addRefs,
      removeRef,
      reload: load,
      /* preventScroll：单击日历格子时不要把页面滚下去，位置由调用方决定 */
      focus: () => inputEl.focus({ preventScroll: true }),
      get topicId() { return topicId; },
      get context() { return buildPayload(); },
      get parts() { return parts.slice(); },
    };
  }

  /* 全局统一引用入口：各业务页只传语义，不各自拼 chip 文案、不各自写 toast。
     日程、邮箱、审批附件都应走这里；协同输入框内的「引用这条消息」是另一种语义，
     继续用 RefChip.insertQuote，不并入本函数。 */
  function quoteToAssistant(opts) {
    const o = opts || {};
    const target = o.instance || (o.instanceKey ? window[o.instanceKey] : null) || null;
    if (!target || typeof target.setContext !== 'function') {
      if (window.kbTip) window.kbTip('个人助理未加载，请刷新页面', 'err');
      else if (typeof toast === 'function') toast('个人助理未加载，请刷新页面', 'err');
      return false;
    }
    /* payload 省略 = 上下文已由视图同步（如日历 paint），此处只负责聚焦与提示 */
    if (o.payload !== undefined && o.payload !== null) target.setContext(o.payload, o.label || '');
    if (o.focus !== false) target.focus();
    if (o.silent !== true) {
      const msg = o.toastText || (o.label ? `已引用 ${o.label} 到个人助理` : '已引用到个人助理');
      if (window.kbTip) window.kbTip(msg);
      else if (typeof toast === 'function') toast(msg);
    }
    return true;
  }

  window.quoteToAssistant = quoteToAssistant;
  window.mountEmbeddedAssistant = mount;
})();
