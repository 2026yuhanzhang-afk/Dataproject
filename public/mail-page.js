/* 邮箱模块前端：收件箱 / 发件 / 发票中心 / 待办 / 账户配置 */
(() => {
  const S = { view: 'inbox', folder: 'INBOX', account: '', q: '', accounts: [], claims: [], selected: new Set() };
  let mailAsst = null;
  const money = (n) => '¥' + Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) : '');
  const fullTime = (iso) => (iso ? new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const tip = (m, t) => (window.kbTip ? window.kbTip(m, t) : console.log(m));

  function modal(html, width = 560) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal" style="max-width:${width}px">${html}</div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    return { mask, close, q: (s) => mask.querySelector(s) };
  }

  async function download(id, name) {
    const res = await fetch('/api/mail/attachments/' + id, { headers: state.token ? { authorization: 'Bearer ' + state.token } : {} });
    if (!res.ok) return tip('附件下载失败', 'err');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ------------------------------------------------------------ 页面骨架 */
  window.renderMailPage = async function renderMailPage(root) {
    root.innerHTML = window.pageHead('邮箱', 'IMAP / POP3 收件 · SMTP 发件 · 发票与资料包智能归集',
      '<button class="btn" id="mailCompose">写邮件</button>') + `
      <div class="page-body mail-workspace is-full">
        <div class="mail-wrap">
          <div class="mail-top">
            <div class="mail-tabs">
              <a data-view="inbox" class="mail-tab">收件箱</a>
              <a data-view="sent" class="mail-tab">已发送</a>
              <a data-view="invoice" class="mail-tab">发票中心</a>
              <a data-view="tasks" class="mail-tab">待办<span id="mailTaskDot" class="mail-dot" hidden></span></a>
              <a data-view="account" class="mail-tab">账户</a>
            </div>
            <div class="mail-tools">
              <select id="mailAccSel" class="in"></select>
              <button class="btn subtle" id="mailSyncBtn">同步</button>
              <button class="btn subtle" id="mailScanBtn">扫描归集</button>
            </div>
          </div>
          <div id="mailMain" class="mail-main"><div class="empty">加载中…</div></div>
        </div>
      </div>`;

    /* 个人助理已统一为全局浮窗（assistant-float.js），邮箱页不再内嵌对话窗 */
    mailAsst = null;

    root.querySelector('#mailCompose').addEventListener('click', () => compose());
    root.querySelector('#mailSyncBtn').addEventListener('click', () => syncAll(root));
    root.querySelector('#mailScanBtn').addEventListener('click', () => scan(root));
    root.querySelectorAll('.mail-tab').forEach((t) => t.addEventListener('click', () => { S.view = t.dataset.view; S.folder = S.view === 'sent' ? 'SENT' : 'INBOX'; S.selected.clear(); paintTabs(); renderMain(); }));

    await loadAccounts();
    await refreshBadges();
    paintTabs();
    renderMain();
  };

  function paintTabs() {
    document.querySelectorAll('.mail-tab').forEach((t) => t.classList.toggle('active', t.dataset.view === S.view));
  }

  async function loadAccounts() {
    try {
      S.accounts = (await api('/mail/accounts')).data;
    } catch { S.accounts = []; }
    const sel = document.querySelector('#mailAccSel');
    if (!sel) return;
    sel.innerHTML = '<option value="">全部账户</option>' + S.accounts.map((a) => `<option value="${a.id}">${esc(a.email)}${a.is_demo ? '（演示）' : ''}</option>`).join('');
    sel.value = S.account;
    sel.onchange = () => { S.account = sel.value; S.selected.clear(); renderMain(); };
  }

  async function refreshBadges() {
    try {
      const o = (await api('/mail/overview')).data;
      S.overview = o;
      const dot = document.querySelector('#mailTaskDot');
      if (dot) { dot.hidden = !o.tasks.length; dot.textContent = o.tasks.length; }
      const tabs = document.querySelectorAll('.mail-tab');
      const invTab = [...tabs].find((t) => t.dataset.view === 'invoice');
      if (invTab && o.invoices) invTab.innerHTML = `发票中心<span class="mail-dot">${o.invoices}</span>`;
    } catch {}
  }

  async function renderMain() {
    const box = document.querySelector('#mailMain');
    if (!box) return;
    if (S.view === 'invoice') return renderInvoices(box);
    if (S.view === 'tasks') return renderTasks(box);
    if (S.view === 'account') return renderAccounts(box);
    return renderList(box);
  }

  /* ------------------------------------------------------------ 邮件列表 */
  async function renderList(box) {
    const sent = S.view === 'sent';
    S.selected.clear();
    box.innerHTML = `<div class="ui-search mail-query">
        <input class="in" id="mailQ" placeholder="搜索主题、发件人、正文" value="${esc(S.q)}" />
        <span class="ui-search-sep" aria-hidden="true"></span>
        <button class="ui-search-btn" type="button" id="mailQBtn" data-ui-search title="搜索" aria-label="搜索"></button>
      </div>
      <div class="mail-bulk" id="mailBulk">
        <label class="mail-check"><input type="checkbox" id="mailSelAll" /> <span>全选</span></label>
        <span class="mail-sel-count" id="mailSelCount">未选择</span>
        <span class="mail-bulk-sep"></span>
        <button class="btn subtle sm" type="button" data-bulk="read">标记已读</button>
        <button class="btn subtle sm" type="button" data-bulk="unread">标记未读</button>
        <button class="btn subtle sm danger" type="button" data-bulk="delete">删除</button>
        <span class="mail-bulk-hint">未勾选时作用于当前列表全部</span>
      </div>
      <div id="mailRows" class="mail-list"><div class="empty">加载中…</div></div>`;
    const go = () => { S.q = box.querySelector('#mailQ').value.trim(); S.selected.clear(); renderList(box); };
    box.querySelector('#mailQBtn').addEventListener('click', go);
    box.querySelector('#mailQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    try {
      const rows = (await api(`/mail/messages?folder=${sent ? 'SENT' : 'INBOX'}&account=${S.account}&q=${encodeURIComponent(S.q)}`)).data;
      const host = box.querySelector('#mailRows');
      if (!rows.length) {
        host.innerHTML = `<div class="empty">${S.accounts.length ? (sent ? '暂无已发送邮件' : '收件箱为空，点「同步」拉取邮件') : '还没有绑定邮箱，先去「账户」添加一个 IMAP / POP3 账户'}</div>`;
        const bulk = box.querySelector('#mailBulk');
        if (bulk) bulk.style.display = 'none';
        return;
      }
      host.innerHTML = rows.map((m) => `<div class="mail-row ${m.unread ? 'unread' : ''}" data-id="${m.id}">
        <label class="mail-check mail-row-check" data-stop><input type="checkbox" data-sel="${m.id}" aria-label="选择邮件" /></label>
        <div class="mr-ico">${sent ? '↗' : (m.unread ? '●' : '○')}</div>
        <div class="mr-main">
          <div class="mr-line1"><span class="mr-from">${esc(sent ? (m.to_addrs || '') : (m.from_name || m.from_addr || ''))}</span><span class="mr-time">${fullTime(m.sent_at)}</span></div>
          <div class="mr-subj">${esc(m.subject || '(无主题)')} ${m.has_attach ? '<span class="mr-att">📎</span>' : ''}</div>
          <div class="mr-snip">${esc(m.snippet || '')}</div>
          <div class="mr-tags">${(m.labels || []).map((l) => `<span class="tag ${l === '发票' ? 'warn' : (l === '已归档' ? 'ok' : '')}">${esc(l)}</span>`).join('')}</div>
        </div>
        <div class="mail-row-acts" data-stop>
          ${window.iconAction('quote', `data-quote="${m.id}"`, '引用这封邮件提问')}
          ${window.iconAction('mail-delete', `data-del="${m.id}"`, '删除这封邮件')}
        </div>
      </div>`).join('');
      const selAll = box.querySelector('#mailSelAll');
      const selCount = box.querySelector('#mailSelCount');
      const bulkButtons = [...box.querySelectorAll('[data-bulk]')];
      const updateBulk = () => {
        const n = S.selected.size;
        selCount.textContent = n ? `已选 ${n} 封` : `未选择 · 当前 ${rows.length} 封`;
        if (selAll) {
          selAll.checked = n > 0 && n === rows.length;
          selAll.indeterminate = n > 0 && n < rows.length;
        }
        bulkButtons.forEach((b) => {
          const act = b.dataset.bulk;
          b.textContent = n ? (act === 'read' ? '标记已读' : act === 'unread' ? '标记未读' : '删除') : (act === 'read' ? '全部标记已读' : act === 'unread' ? '全部标记未读' : '删除全部');
        });
      };
      host.querySelectorAll('[data-sel]').forEach((cb) => cb.addEventListener('change', () => {
        if (cb.checked) S.selected.add(cb.dataset.sel);
        else S.selected.delete(cb.dataset.sel);
        updateBulk();
      }));
      if (selAll) selAll.addEventListener('change', () => {
        S.selected.clear();
        if (selAll.checked) rows.forEach((m) => S.selected.add(m.id));
        host.querySelectorAll('[data-sel]').forEach((cb) => { cb.checked = selAll.checked; });
        updateBulk();
      });
      host.querySelectorAll('.mail-row').forEach((r) => r.addEventListener('click', (e) => {
        if (e.target.closest('[data-stop]')) return;
        openMessage(r.dataset.id);
      }));
      host.querySelectorAll('[data-quote]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        quoteMail(b.dataset.quote);
      }));
      host.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm('确定删除这封邮件？附件也会一并删除。')) return;
        try {
          await api('/mail/messages/' + b.dataset.del, { method: 'DELETE' });
          tip('邮件已删除');
          S.selected.delete(b.dataset.del);
          refreshBadges();
          renderMain();
        } catch (err) { tip(err.message, 'err'); }
      }));
      bulkButtons.forEach((b) => b.addEventListener('click', async () => {
        const action = b.dataset.bulk;
        const ids = [...S.selected];
        const isAll = !ids.length;
        const count = isAll ? rows.length : ids.length;
        if (action === 'delete' && !confirm(`确定删除${isAll ? '当前列表全部' : '已选'} ${count} 封邮件？附件也会一并删除。`)) return;
        b.disabled = true;
        try {
          const r = await api('/mail/messages/bulk', {
            method: 'POST',
            body: { action, ids, all: isAll, folder: sent ? 'SENT' : 'INBOX', account: S.account, q: S.q },
          });
          const verb = action === 'read' ? '标记已读' : action === 'unread' ? '标记未读' : '删除';
          tip(`已${verb} ${r.count || count} 封`);
          S.selected.clear();
          refreshBadges();
          renderMain();
        } catch (err) {
          tip(err.message, 'err');
        } finally {
          b.disabled = false;
        }
      }));
      updateBulk();
    } catch (e) { box.querySelector('#mailRows').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  function mailContext(d) {
    return {
      kind: 'mail',
      id: d.id,
      subject: d.subject || '(无主题)',
      from_name: d.from_name || '',
      from_addr: d.from_addr || '',
      sent_at: d.sent_at || '',
      snippet: d.snippet || '',
      body: d.body_text || String(d.body_html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      has_attach: Boolean(d.has_attach || (d.attachments && d.attachments.length)),
      labels: d.labels || [],
    };
  }

  /* 引用一封邮件到全局助理浮窗。原先这里是右侧内嵌对话窗，现统一走 AssistantDock，
     这样才能和其他页面的引用累加在一起。 */
  function quoteMailData(d) {
    const ctx = mailContext(d);
    const obj = {
      kind: 'generic',
      label: `邮件 · ${ctx.subject || '(无主题)'}`,
      ref: { mail_id: d.id, from: ctx.from_addr || '' },
      digest: {
        subject: ctx.subject,
        from: ctx.from_name ? `${ctx.from_name} <${ctx.from_addr}>` : ctx.from_addr,
        sent_at: ctx.sent_at,
        has_attach: ctx.has_attach,
        body: String(ctx.body || ctx.snippet || '').slice(0, 900),
      },
    };
    if (window.AssistantDock && typeof window.AssistantDock.quote === 'function') {
      window.AssistantDock.quote([obj]);
      return;
    }
    tip('助理未加载，请刷新页面', 'err');
  }

  async function quoteMail(id) {
    try {
      const d = (await api('/mail/messages/' + id)).data;
      quoteMailData(d);
      const row = document.querySelector(`.mail-row[data-id="${id}"]`);
      if (row) {
        row.classList.remove('unread');
        const ico = row.querySelector('.mr-ico');
        if (ico) ico.textContent = '○';
      }
      refreshBadges();
    } catch (e) { tip(e.message, 'err'); }
  }

  async function openMessage(id) {
    let d;
    try { d = (await api('/mail/messages/' + id)).data; } catch (e) { return tip(e.message, 'err'); }
    const mask = document.createElement('div');
    mask.className = 'mail-reader-mask';
    mask.innerHTML = `<div class="mail-reader">
      <div class="mr-head">
        <div>
          <div class="mrr-subj">${esc(d.subject || '(无主题)')}</div>
          <div class="mrr-meta">${esc(d.from_name || '')} &lt;${esc(d.from_addr || '')}&gt; · ${fullTime(d.sent_at)}</div>
          <div class="mrr-meta">收件人：${esc(d.to_addrs || '')}${d.cc_addrs ? ' · 抄送：' + esc(d.cc_addrs) : ''}</div>
        </div>
        <button class="modal-x" data-close>✕</button>
      </div>
      <div class="mrr-body">${d.body_html ? `<div class="mrr-html">${d.body_html}</div>` : `<pre class="mrr-text">${esc(d.body_text || '')}</pre>`}</div>
      ${d.attachments && d.attachments.length ? `<div class="mrr-atts"><div class="mrr-att-title">附件 ${d.attachments.length}</div>
        ${d.attachments.map((a) => `<div class="mrr-att" data-att="${a.id}" data-name="${esc(a.filename)}"><span class="mr-att-ico">${a.kind === 'invoice' ? '🧾' : '📎'}</span><span class="mr-att-name">${esc(a.filename)}</span><span class="mr-att-size">${a.size ? (a.size / 1024).toFixed(0) + ' KB' : ''}</span><span class="mr-att-dl">下载</span></div>`).join('')}
      </div>` : ''}
      <div class="mrr-actions">
        <button class="btn" id="mReply">回复</button>
        <button class="btn subtle" id="mForward">转发</button>
        <button class="btn subtle" id="mQuote">引用提问</button>
        ${(d.labels || []).includes('BP') ? '<button class="btn subtle" id="mArchive">归档到项目</button>' : ''}
        <button class="btn subtle danger" id="mDelete">删除</button>
        <button class="btn subtle" data-close>关闭</button>
      </div></div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    mask.querySelectorAll('.mrr-att').forEach((a) => a.addEventListener('click', () => download(a.dataset.att, a.dataset.name)));
    mask.querySelector('#mReply').addEventListener('click', () => { close(); compose({ reply: d }); });
    mask.querySelector('#mForward').addEventListener('click', () => { close(); compose({ forward: d }); });
    mask.querySelector('#mQuote').addEventListener('click', () => { close(); quoteMailData(d); });
    mask.querySelector('#mDelete').addEventListener('click', async () => {
      if (!confirm('确定删除这封邮件？附件也会一并删除。')) return;
      try {
        await api('/mail/messages/' + d.id, { method: 'DELETE' });
        close();
        tip('邮件已删除');
        refreshBadges();
        renderMain();
      } catch (e) { tip(e.message, 'err'); }
    });
    const arch = mask.querySelector('#mArchive');
    if (arch) arch.addEventListener('click', () => { close(); archiveDialog(d); });
    refreshBadges();
    if (S.view === 'inbox') renderMain();
  }

  /* ------------------------------------------------------------ 写信 / 回复 / 转发 */
  async function compose({ reply, forward } = {}) {
    if (!S.accounts.length) return tip('请先在「账户」中绑定邮箱', 'err');
    const acc = S.accounts.find((a) => a.id === S.account) || S.accounts[0];
    const subject = reply ? `回复：${String(reply.subject || '').replace(/^(回复|转发)：/, '')}` : (forward ? `转发：${String(forward.subject || '')}` : '');
    const to = reply ? (reply.from_addr || '') : '';
    const quote = reply || forward ? `\n\n-------- 原邮件 --------\n发件人：${(reply || forward).from_name || ''} <${(reply || forward).from_addr || ''}>\n时间：${fullTime((reply || forward).sent_at)}\n主题：${(reply || forward).subject || ''}\n\n${(reply || forward).body_text || ''}` : '';
    const m = modal(`<div class="modal-head"><h3>${reply ? '回复邮件' : (forward ? '转发邮件' : '写邮件')}</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body">
        <label class="kb-lb">发件账户</label>
        <select class="in" id="cAcc">${S.accounts.map((a) => `<option value="${a.id}" ${a.id === acc.id ? 'selected' : ''}>${esc(a.email)}</option>`).join('')}</select>
        <label class="kb-lb">收件人</label><input class="in" id="cTo" value="${esc(to)}" placeholder="多个用逗号分隔" />
        <label class="kb-lb">抄送</label><input class="in" id="cCc" value="" placeholder="可选" />
        <label class="kb-lb">主题</label><input class="in" id="cSubj" value="${esc(subject)}" />
        <label class="kb-lb">正文</label><textarea class="in" id="cBody" rows="9">${esc(quote)}</textarea>
        <label class="kb-lb">附件</label>
        <div class="mail-attach-pick">
          <input type="file" id="cAttach" multiple hidden />
          <button class="btn subtle sm" type="button" id="cAttachBtn">添加附件</button>
          <span class="hint" id="cAttachHint">可多选，单个文件不超过 20MB</span>
        </div>
        <div id="cAttachList" class="mail-attach-list"></div>
        ${forward && forward.attachments && forward.attachments.length ? `<label class="kb-lb">原邮件附件</label><div class="hint">${forward.attachments.map((a) => esc(a.filename)).join('、')}（转发时需重新添加，已保留在知识库/项目附件中）</div>` : ''}
      </div>
      <div class="modal-foot"><button class="btn subtle" data-close>取消</button><button class="btn" id="cSend">发送</button></div>`, 620);
    const picked = [];
    const paintAttach = () => {
      const list = m.q('#cAttachList');
      if (!list) return;
      list.innerHTML = picked.length ? picked.map((f, i) => `<div class="mail-attach-row"><span class="mail-attach-ico">${window.uiDocIcon ? window.uiDocIcon(f.name) : '◫'}</span><span class="mail-attach-name" title="${esc(f.name)}">${esc(f.name)}</span><span class="mail-attach-size">${f.size < 1024 ? `${f.size} B` : f.size < 1024 * 1024 ? `${(f.size / 1024).toFixed(0)} KB` : `${(f.size / 1024 / 1024).toFixed(2)} MB`}</span><button class="mail-attach-del" type="button" data-att-remove="${i}" aria-label="移除附件">✕</button></div>`).join('') : '';
      list.querySelectorAll('[data-att-remove]').forEach((b) => {
        if (window.paintInlineAction) window.paintInlineAction(b, 'delete', 'global', '移除附件');
        b.addEventListener('click', () => { picked.splice(Number(b.dataset.attRemove), 1); paintAttach(); });
      });
    };
    m.q('#cAttachBtn').addEventListener('click', () => m.q('#cAttach').click());
    m.q('#cAttach').addEventListener('change', (e) => {
      for (const f of Array.from(e.target.files || [])) {
        if (f.size > 20 * 1024 * 1024) { tip(`附件「${f.name}」超过 20MB`, 'err'); continue; }
        picked.push(f);
      }
      e.target.value = '';
      paintAttach();
    });
    m.q('#cSend').addEventListener('click', async () => {
      const b = { account_id: m.q('#cAcc').value, to: m.q('#cTo').value.trim(), cc: m.q('#cCc').value.trim(), subject: m.q('#cSubj').value.trim(), text: m.q('#cBody').value };
      if (!b.to) return tip('请填写收件人', 'err');
      m.q('#cSend').disabled = true;
      try {
        if (picked.length) {
          m.q('#cSend').textContent = '上传附件…';
          b.attachments = [];
          for (const f of picked) b.attachments.push(await uploadFile(f));
          m.q('#cSend').textContent = '发送中…';
        }
        await api('/mail/send', { method: 'POST', body: b });
        m.close();
        tip('已发送');
        if (S.view === 'sent') renderMain();
      } catch (e) { tip(e.message, 'err'); m.q('#cSend').disabled = false; m.q('#cSend').textContent = '发送'; }
    });
  }

  async function archiveDialog(msg) {
    let projects = [];
    try { projects = (await api('/projects')).data; } catch {}
    if (!projects.length) { tip('还没有项目，请先去「项目列表」创建', 'err'); return; }
    const m = modal(`<div class="modal-head"><h3>归档到项目</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body"><div class="hint">邮件「${esc(msg.subject || '')}」的附件将归档到所选项目的 BP 附件中。</div>
      <label class="kb-lb">项目</label><select class="in" id="aProj">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
      <div class="modal-foot"><button class="btn subtle" data-close>取消</button><button class="btn" id="aGo">归档</button></div>`, 520);
    m.q('#aGo').addEventListener('click', async () => {
      try { const r = await api('/mail/bp/archive', { method: 'POST', body: { message_id: msg.id, project_id: m.q('#aProj').value } }); m.close(); tip('已归档 ' + r.archived + ' 个附件'); refreshBadges(); renderMain(); }
      catch (e) { tip(e.message, 'err'); }
    });
  }

  /* ------------------------------------------------------------ 发票中心 */
  async function renderInvoices(box) {
    box.innerHTML = '<div class="empty">加载中…</div>';
    try {
      const [tripsR, invR] = await Promise.all([api('/mail/trips'), api('/mail/invoices')]);
      const trips = tripsR.data;
      const all = invR.data;
      const used = new Set(trips.flatMap((t) => t.invoices.map((i) => i.id)));
      const loose = all.filter((i) => !used.has(i.id));
      if (!trips.length && !all.length) {
        box.innerHTML = '<div class="empty">还没有归集到发票。点右上「扫描归集」，助理会把收件箱里的发票按出差行程归集起来。</div>';
        return;
      }
      box.innerHTML = `<div class="mail-inv-head"><div><b>发票归集</b><span class="hint">按出差行程自动分组，判断发票是否齐备</span></div></div>
        ${trips.map((t) => {
          const c = t.checklist;
          return `<div class="inv-card" data-trip="${t.id}">
            <div class="inv-card-head">
              <div><div class="inv-title">${esc(t.title)} <span class="tag ${t.status === 'submitted' ? 'ok' : (c.complete ? 'ok' : 'warn')}">${t.status === 'submitted' ? '报销审批中' : (c.complete ? '发票齐备' : '待补票')}</span></div>
                <div class="inv-meta">${t.invoices.length} 张发票 · 合计 ${money(c.total)} · ${esc((t.cities || []).join(' / ') || '城市待识别')}${t.status === 'submitted' ? ' · 已发起报销' : ''}</div></div>
              <div class="inv-card-acts">${t.status !== 'submitted' ? `<button class="btn sm subtle" data-add="${t.id}">补录发票</button>
                <button class="btn sm" data-exp="${t.id}">发起报销</button>` : '<span class="tag ok">已提交审批</span>'}</div>
            </div>
            <div class="inv-check">
              ${c.items.map((i) => `<div class="inv-chk ${i.ok ? 'ok' : (i.required ? 'bad' : 'opt')}">
                <span class="chi">${i.ok ? '✓' : (i.required ? '✕' : '○')}</span>
                <span class="chl">${esc(i.label)}</span>
                <span class="chn">${i.have}/${i.need}</span>
                <span class="chh">${esc(i.hint || '')}</span></div>`).join('')}
            </div>
            <div class="inv-list">
              ${t.invoices.map((i) => `<div class="inv-row"><span class="ir-cat">${esc(i.category || '其他')}</span>
                <span class="ir-mer">${esc(i.merchant || i.filename || '')}</span>
                <span class="ir-date">${esc((i.invoice_date || '').slice(0, 10))}</span>
                <span class="ir-amt">${i.amount != null ? money(i.amount) : '<em>金额待补</em>'}</span>
                <span class="ir-st">${i.status === 'used' ? '已报销' : (i.status === 'collected' ? '已补录' : '待报销')}</span></div>`).join('') || '<div class="hint">暂无发票</div>'}
            </div>
            ${c.missing.length ? `<div class="inv-miss">还缺：${esc(c.missing.join('；'))} —— 可以等发票邮件补齐，也可以点「补录发票」手动登记。</div>` : ''}
          </div>`;
        }).join('')}
        ${loose.length ? `<div class="inv-card"><div class="inv-card-head"><div><div class="inv-title">未归入行程的发票 <span class="tag muted">${loose.length}</span></div><div class="inv-meta">可能是市内费用或跨月票据，可在对应行程里手动归集</div></div></div>
          <div class="inv-list">${loose.map((i) => `<div class="inv-row"><span class="ir-cat">${esc(i.category || '其他')}</span><span class="ir-mer">${esc(i.merchant || i.filename || '')}</span><span class="ir-date">${esc(i.invoice_date || '')}</span><span class="ir-amt">${i.amount != null ? money(i.amount) : '<em>金额待补</em>'}</span><span class="ir-st">未归集</span></div>`).join('')}</div></div>` : ''}`;
      box.querySelectorAll('[data-exp]').forEach((b) => b.addEventListener('click', () => submitExpense(b.dataset.exp)));
      box.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => addInvoiceDialog(b.dataset.add)));
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  async function addInvoiceDialog(tripId) {
    const m = modal(`<div class="modal-head"><h3>补录发票</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body">
        <label class="kb-lb">类别</label><select class="in" id="iCat"><option>住宿</option><option>餐饮</option><option>机票</option><option>高铁</option><option>打车</option><option>其他</option></select>
        <label class="kb-lb">金额</label><input class="in" id="iAmt" type="number" step="0.01" placeholder="如 860" />
        <label class="kb-lb">日期</label><input class="in" id="iDate" type="date" />
        <label class="kb-lb">商户 / 说明</label><input class="in" id="iMer" placeholder="如 北京国贸大酒店" />
      </div>
      <div class="modal-foot"><button class="btn subtle" data-close>取消</button><button class="btn" id="iGo">保存</button></div>`, 480);
    m.q('#iGo').addEventListener('click', async () => {
      const amt = Number(m.q('#iAmt').value);
      if (!amt) return tip('请填写金额', 'err');
      try {
        await api('/mail/invoices', { method: 'POST', body: { trip_id: tripId, category: m.q('#iCat').value, amount: amt, invoice_date: m.q('#iDate').value || null, merchant: m.q('#iMer').value.trim() } });
        m.close(); tip('已补录'); renderMain();
      } catch (e) { tip(e.message, 'err'); }
    });
  }

  async function submitExpense(tripId) {
    const ok = await confirmDialog({ title: '发起差旅报销', message: '将按该行程已归集的发票生成差旅报销单并发起审批，金额以发票识别结果为准。', okText: '发起报销' });
    if (!ok) return;
    try {
      const r = await api(`/mail/trips/${tripId}/expense`, { method: 'POST', body: {} });
      tip(`报销单已提交，合计 ${money(r.total)}，审批已发起（${r.approval_steps || 1} 级）`);
      refreshBadges(); renderMain();
    } catch (e) { tip(e.message, 'err'); }
  }

  /* ------------------------------------------------------------ 待办 */
  async function renderTasks(box) {
    box.innerHTML = '<div class="empty">加载中…</div>';
    try {
      const rows = (await api('/mail/tasks?status=open')).data;
      if (!rows.length) { box.innerHTML = '<div class="empty">暂无待办。邮件里的发票缺口、BP 归档都会出现在这里。</div>'; return; }
      box.innerHTML = `<div class="mail-task-list">${rows.map((t) => `<div class="mail-task ${esc(t.type)}">
        <div class="mt-ico">${t.type === 'invoice_link' ? '🧾' : '📁'}</div>
        <div class="mt-main"><div class="mt-title">${esc(t.title)}</div>
          <div class="mt-meta">${esc(t.type === 'invoice_link' ? '发票在邮件链接里，需要下载后补录' : '邮件含 BP / 资料包，尚未匹配到项目')} · ${shortDate(t.created_at)}</div>
          <div class="mt-acts">
            ${t.type === 'invoice_link' ? `<button class="btn sm" data-open="${t.related_id}">打开邮件</button>` : `<button class="btn sm" data-bp="${t.related_id}" data-title="${esc(t.title)}">归档到项目</button>
            <a class="btn sm subtle" href="#projects" data-page="projects">去建项目</a>`}
            <button class="btn sm subtle" data-done="${t.id}">标记已处理</button>
          </div></div></div>`).join('')}</div>`;
      box.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openMessage(b.dataset.open)));
      box.querySelectorAll('[data-done]').forEach((b) => b.addEventListener('click', async () => {
        try { await api(`/mail/tasks/${b.dataset.done}/done`, { method: 'POST' }); renderMain(); refreshBadges(); } catch (e) { tip(e.message, 'err'); }
      }));
      box.querySelectorAll('[data-bp]').forEach((b) => b.addEventListener('click', async () => {
        let projects = [];
        try { projects = (await api('/projects')).data; } catch {}
        if (!projects.length) return tip('还没有项目，请先在「项目列表」创建', 'err');
        const m = modal(`<div class="modal-head"><h3>归档到项目</h3><button class="x" data-close>✕</button></div>
          <div class="modal-body"><label class="kb-lb">项目</label><select class="in" id="bpSel">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
          <div class="modal-foot"><button class="btn subtle" data-close>取消</button><button class="btn" id="bpGo">归档</button></div>`, 480);
        m.q('#bpGo').addEventListener('click', async () => {
          try { const r = await api('/mail/bp/archive', { method: 'POST', body: { message_id: b.dataset.bp, project_id: m.q('#bpSel').value } }); m.close(); tip('已归档 ' + r.archived + ' 个附件'); renderMain(); refreshBadges(); }
          catch (e) { tip(e.message, 'err'); }
        });
      }));
    } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  /* ------------------------------------------------------------ 账户配置 */
  async function renderAccounts(box) {
    await loadAccounts();
    box.innerHTML = `<div class="mail-acc-head"><div><b>邮箱账户</b><span class="hint">每个账号可添加多个邮箱，支持 IMAP / POP3 收件与 SMTP 发件，服务端每 15 分钟自动同步</span></div>
      <button class="btn" id="accAdd">添加邮箱</button></div>
      <div class="mail-acc-list">${S.accounts.map((a) => `<div class="acc-card">
        <div class="acc-main"><div class="acc-mail">${esc(a.email)} ${a.is_demo ? '<span class="tag muted">演示</span>' : ''}</div>
          <div class="acc-meta">${esc(a.protocol.toUpperCase())} · ${esc(a.in_host)}:${a.in_port} → ${esc(a.out_host)}:${a.out_port} · ${a.auto_sync ? a.sync_interval_min + ' 分钟自动同步' : '手动同步'}</div>
          <div class="acc-meta">最近同步：${a.last_sync_at ? fullTime(a.last_sync_at) : '从未'} ${a.last_error ? '· <span style="color:#b23a3a">' + esc(a.last_error) + '</span>' : ''}</div></div>
        <div class="acc-acts">${window.iconAction('edit', `data-edit="${a.id}"`, '编辑邮箱账户')}
          <button class="btn sm subtle" data-test="${a.id}">测试连接</button>
          <button class="btn sm subtle" data-syncone="${a.id}">立即同步</button>
          ${window.iconAction('delete', `data-del="${a.id}"`, '删除邮箱账户')}</div></div>`).join('') || '<div class="empty">还没有邮箱账户</div>'}</div>
      <div class="mail-note">提示：QQ / 163 / 阿里云邮箱需先在邮箱设置里开启 IMAP 并使用「授权码」而非登录密码；Outlook / 365 使用应用密码。</div>`;
    box.querySelector('#accAdd').addEventListener('click', () => accountForm());
    box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const acc = S.accounts.find((x) => x.id === b.dataset.edit);
      if (acc) accountForm(acc);
    }));
    box.querySelectorAll('[data-test]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = '测试中…';
      try { const r = (await api(`/mail/accounts/${b.dataset.test}/test`, { method: 'POST' })).data; tip(`收件 ${r.incoming ? '✓' : '✕'} · 发件 ${r.outgoing ? '✓' : '✕'}${r.errors.length ? '：' + r.errors.join('；') : ''}`, r.errors.length ? 'err' : undefined); }
      catch (e) { tip(e.message, 'err'); }
      b.disabled = false; b.textContent = '测试连接'; renderMain();
    }));
    box.querySelectorAll('[data-syncone]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true; b.textContent = '同步中…';
      try { const r = await api(`/mail/accounts/${b.dataset.syncone}/sync`, { method: 'POST' }); tip(`同步完成，新增 ${r.saved} 封`); }
      catch (e) { tip(e.message, 'err'); }
      renderMain();
    }));
    box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: '删除邮箱账户', message: '删除后该账户的邮件与发票记录保留，但不再自动同步。', okText: '删除', danger: true });
      if (!ok) return;
      try { await api(`/mail/accounts/${b.dataset.del}`, { method: 'DELETE' }); renderMain(); } catch (e) { tip(e.message, 'err'); }
    }));
  }

  async function accountForm(acc) {
    const editing = Boolean(acc);
    const v = (x) => esc(x == null ? '' : String(x));
    const m = modal(`<div class="modal-head"><h3>${editing ? '编辑邮箱账户' : '添加邮箱账户'}</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body">
        <div class="acc-form-grid">
          <label class="kb-lb">邮箱地址</label><input class="in" id="fMail" placeholder="name@company.com" value="${v(acc && acc.email)}" />
          <label class="kb-lb">显示名称</label><input class="in" id="fName" placeholder="如 蓝天（工作）" value="${v(acc && acc.name)}" />
          <label class="kb-lb">收件协议</label><select class="in" id="fProto"><option value="imap" ${!acc || acc.protocol === 'imap' ? 'selected' : ''}>IMAP（推荐）</option><option value="pop3" ${acc && acc.protocol === 'pop3' ? 'selected' : ''}>POP3</option></select>
          <label class="kb-lb">收件服务器 / 端口</label><div class="row2"><input class="in" id="fInHost" placeholder="imap.qq.com" value="${v(acc && acc.in_host)}" /><input class="in" id="fInPort" type="number" placeholder="993" value="${v(acc && acc.in_port)}" /></div>
          <label class="kb-lb">收件账号 / 授权码</label><div class="row2"><input class="in" id="fInUser" placeholder="默认同邮箱" value="${v(acc && acc.in_user)}" /><input class="in" id="fInPass" type="password" placeholder="${editing ? '已保存，留空不修改' : '授权码 / 应用密码'}" value="${editing ? '••••••' : ''}" /></div>
          <label class="kb-lb">发件服务器 / 端口</label><div class="row2"><input class="in" id="fOutHost" placeholder="smtp.qq.com" value="${v(acc && acc.out_host)}" /><input class="in" id="fOutPort" type="number" placeholder="465" value="${v(acc && acc.out_port)}" /></div>
          <label class="kb-lb">发件账号 / 密码</label><div class="row2"><input class="in" id="fOutUser" placeholder="默认同邮箱" value="${v(acc && acc.out_user)}" /><input class="in" id="fOutPass" type="password" placeholder="${editing ? '已保存，留空不修改' : '与收件一致可留空'}" value="${editing ? '••••••' : ''}" /></div>
          <label class="kb-lb">选项</label><div class="row2"><label class="chk"><input type="checkbox" id="fAuto" ${!acc || acc.auto_sync ? 'checked' : ''} /> 自动同步</label><label class="chk"><input type="checkbox" id="fSslIn" ${!acc || acc.in_ssl !== false ? 'checked' : ''} /> 收件 SSL</label><label class="chk"><input type="checkbox" id="fSslOut" ${!acc || acc.out_ssl !== false ? 'checked' : ''} /> 发件 SSL</label></div>
        </div>
        <div class="hint" id="fHint">${editing ? '修改后保存即生效；授权码 / 密码留空表示沿用原值。' : '输入常用邮箱（qq / 163 / aliyun / outlook / gmail）会自动填充服务器。'}</div>
      </div>
      <div class="modal-foot"><button class="btn subtle" id="fTest">测试连接</button><button class="btn subtle" data-close>取消</button><button class="btn" id="fSave">${editing ? '保存修改' : '保存'}</button></div>`, 640);
    const q = (s) => m.q(s);
    q('#fMail').addEventListener('blur', async () => {
      const email = q('#fMail').value.trim();
      if (editing || !email.includes('@')) return;
      try {
        const pre = (await api('/mail/preset?email=' + encodeURIComponent(email))).data || {};
        if (pre.in_host) {
          q('#fInHost').value = pre.in_host; q('#fInPort').value = pre.in_port || 993; q('#fOutHost').value = pre.out_host || ''; q('#fOutPort').value = pre.out_port || 465;
          if (pre.out_ssl === false) q('#fSslOut').checked = false;
          q('#fHint').textContent = '已按邮箱域名自动填充服务器，请确认端口与 SSL。';
        }
      } catch {}
    });
    q('#fSave').addEventListener('click', async () => {
      const body = {
        email: q('#fMail').value.trim(), name: q('#fName').value.trim() || q('#fMail').value.trim(),
        protocol: q('#fProto').value, in_host: q('#fInHost').value.trim(), in_port: Number(q('#fInPort').value || 993), in_ssl: q('#fSslIn').checked,
        in_user: q('#fInUser').value.trim(), in_pass: q('#fInPass').value,
        out_host: q('#fOutHost').value.trim(), out_port: Number(q('#fOutPort').value || 465), out_ssl: q('#fSslOut').checked,
        out_user: q('#fOutUser').value.trim(), out_pass: q('#fOutPass').value,
        auto_sync: q('#fAuto').checked,
      };
      if (!body.email.includes('@')) return tip('邮箱格式不正确', 'err');
      if (!body.in_host || !body.out_host) return tip('请填写服务器地址', 'err');
      try {
        if (editing) {
          await api('/mail/accounts/' + acc.id, { method: 'PATCH', body });
          m.close(); tip('账户配置已更新'); renderMain();
        } else {
          await api('/mail/accounts', { method: 'POST', body });
          m.close(); tip('账户已添加，点「立即同步」拉取邮件'); S.view = 'account'; paintTabs(); renderMain();
        }
      } catch (e) { tip(e.message, 'err'); }
    });
    q('#fTest').addEventListener('click', async () => {
      if (editing) {
        q('#fHint').textContent = '先点「保存修改」，再在账户列表点「测试连接」。';
      } else {
        q('#fHint').textContent = '测试需先保存账户，保存后在账户页点「测试连接」。';
      }
    });
  }

  /* ------------------------------------------------------------ 同步 / 扫描 */
  async function syncAll(root) {
    const btn = document.querySelector('#mailSyncBtn');
    if (!S.accounts.length) return tip('请先添加邮箱账户', 'err');
    btn.disabled = true; btn.textContent = '同步中…';
    let saved = 0;
    for (const a of (S.account ? [S.accounts.find((x) => x.id === S.account)] : S.accounts)) {
      if (!a) continue;
      try { const r = await api(`/mail/accounts/${a.id}/sync`, { method: 'POST' }); saved += r.saved || 0; } catch (e) { tip(e.message, 'err'); }
    }
    btn.disabled = false; btn.textContent = '同步';
    tip(`同步完成，新增 ${saved} 封邮件`);
    await refreshBadges();
    renderMain();
  }

  async function scan(root) {
    const btn = document.querySelector('#mailScanBtn');
    btn.disabled = true; btn.textContent = '扫描中…';
    try {
      const r = (await api('/mail/analyze', { method: 'POST' })).data;
      tip(`扫描完成：归集 ${r.invoices} 张发票 / ${r.trips} 个行程，${r.tasks} 条待办`);
      await refreshBadges();
      renderMain();
    } catch (e) { tip(e.message, 'err'); }
    btn.disabled = false; btn.textContent = '扫描归集';
  }
})();
