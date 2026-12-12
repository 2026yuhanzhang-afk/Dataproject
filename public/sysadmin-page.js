/* 系统 → 系统管理员
   左侧问题台账、中间对话、右侧记忆与迭代日志。
   Agent 跑的是 Harness（真 CLI），单轮 25–35s，所以发送后必须先给「诊断中」占位，
   否则用户会以为按钮坏了又点第二次。 */
(function () {
  'use strict';

  const esc = (v) => (window.esc ? window.esc(v == null ? '' : String(v)) : String(v == null ? '' : v));
  const q = (root, sel) => root.querySelector(sel);

  const STATUS_LABEL = { open: '待处理', triaged: '已诊断', fixed: '已解决', wontfix: '不处理' };
  const KIND_LABEL = { rule: '规则', fact: '事实', pitfall: '踩坑', preference: '偏好', decision: '决策' };
  const SEVERITY_LABEL = { low: '不急', normal: '一般', high: '紧急' };
  const PROP_LABEL = { pending: '待审', merged: '已合并', rejected: '已驳回', failed: '失败' };
  const RISK_LABEL = { low: '低风险', medium: '中风险', high: '高风险' };

  /* 助理里 `@系统管理员` 提单后的回执卡要能直接定位到那条问题。
     openIssue 是 pageSysadmin 里的闭包，外面改不到，所以留一个模块级入口：
       页面已经渲染过 → 直接调当前的 openIssue
       页面还没渲染   → 先记下 id，pageSysadmin 初始化完自己补开 */
  let liveOpenIssue = null;
  let pendingIssueId = '';
  window.SysadminOpenIssue = (id) => {
    const issueId = String(id || '').trim();
    if (!issueId) return false;
    if (typeof liveOpenIssue === 'function') return Boolean(liveOpenIssue(issueId));
    pendingIssueId = issueId;
    return true;
  };

  function tip(msg, kind) {
    if (typeof window.kbTip === 'function') { window.kbTip(msg, kind); return; }
    if (kind === 'err') console.warn('[sysadmin]', msg); else console.log('[sysadmin]', msg);
  }

  function relTime(v) {
    const t = new Date(v).getTime();
    if (!t) return '—';
    const d = Date.now() - t;
    if (d < 60000) return '刚刚';
    if (d < 3600000) return `${Math.floor(d / 60000)} 分钟前`;
    if (d < 86400000) return `${Math.floor(d / 3600000)} 小时前`;
    if (d < 86400000 * 7) return `${Math.floor(d / 86400000)} 天前`;
    const dt = new Date(t);
    return `${dt.getMonth() + 1}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function fmtClock(v) {
    const dt = new Date(v);
    if (Number.isNaN(dt.getTime())) return '—';
    return `${dt.getMonth() + 1}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
  }

  /* Agent 回复是 GFM Markdown（标题、表格、清单），直接 pre-wrap 会满屏井号和竖线。
     复用协同页那套渲染器：它已经把 html / image / link 三个出口都改写过，XSS 边界是现成的。 */
  function agentHtml(text) {
    if (typeof window.collabRenderContent === 'function') {
      try { return window.collabRenderContent(text, [], { isAgent: true }); } catch { /* 退回纯文本 */ }
    }
    return esc(text);
  }

  /* 用户自己打的字不解析结构，原样显示 */
  function userHtml(text) {
    return esc(text).replace(/`([^`\n]{1,160})`/g, '<code>$1</code>');
  }

  function pageSysadmin(root) {
    const S = {
      data: { issues: [], memory: [], iterations: [], isAdmin: false, agentReady: false },
      proposals: [],
      publishInfo: null,
      issueId: '',
      issue: null,
      messages: [],
      tab: 'memory',
      busy: false,
      proposing: false,
      loading: false,
    };

    root.innerHTML = `
      <div class="sa-page">
        <div class="sa-top">
          <div>
            <h2 class="sa-title">系统管理员</h2>
            <p class="sa-sub">用着不顺手、报错、说不通的地方，直接丢给他。他会真跑 CLI 去查系统状态再回答，不是猜；查出的结论会沉淀成记忆，等你点「采纳」才真正生效。该动代码时，他也能直接在源码仓库里改、出 diff，但得你点「批准」才会提交。</p>
          </div>
          <div class="sa-stats" id="saStats"></div>
        </div>
        <div class="sa-grid">
          <aside class="sa-col sa-list">
            <div class="sa-list-head">
              <b>问题台账</b>
              <button class="btn sm primary" id="saNew" type="button">提一个问题</button>
            </div>
            <div class="sa-new" id="saNewForm" hidden>
              <input id="saNewTitle" placeholder="一句话说清问题，例如「项目列表点进协同没反应」" maxlength="200" />
              <textarea id="saNewDetail" placeholder="复现步骤、报错原文、你期望的结果（可留空）" maxlength="4000"></textarea>
              <select id="saNewSeverity">
                <option value="normal">一般</option>
                <option value="high">紧急（影响正常使用）</option>
                <option value="low">不急（体验优化）</option>
              </select>
              <div class="sa-new-foot">
                <button class="btn sm subtle" id="saNewCancel" type="button">取消</button>
                <button class="btn sm primary" id="saNewSubmit" type="button">提交并诊断</button>
              </div>
            </div>
            <div class="sa-items" id="saItems"><div class="sa-side-empty">正在载入…</div></div>
          </aside>

          <section class="sa-col sa-chat">
            <div class="sa-chat-head" id="saChatHead">
              <div>
                <h3 class="sa-chat-title">还没有选中问题</h3>
                <p class="sa-chat-sub">从左边挑一条，或者先提一个。</p>
              </div>
              <div class="sa-chat-acts" id="saChatActs"></div>
            </div>
            <div class="sa-msgs" id="saMsgs"></div>
            <div class="sa-composer">
              <textarea id="saInput" placeholder="补充一句，或让他继续查。例如：报错只在手机端出现，桌面端正常" maxlength="4000"></textarea>
              <div class="sa-composer-foot">
                <span class="sa-composer-hint">Harness 真跑 CLI，一轮大约 25–35 秒，慢是正常的</span>
                <button class="btn primary" id="saSend" type="button" disabled>发送</button>
              </div>
            </div>
          </section>

          <aside class="sa-col sa-side">
            <div class="sa-tabs">
              <button type="button" data-tab="memory" class="on">记忆</button>
              <button type="button" data-tab="prop">提案</button>
              <button type="button" data-tab="iter">迭代日志</button>
            </div>
            <div class="sa-side-body" id="saSideBody"></div>
          </aside>
        </div>
      </div>`;

    const itemsEl = q(root, '#saItems');
    const msgsEl = q(root, '#saMsgs');
    const sendBtn = q(root, '#saSend');
    const inputEl = q(root, '#saInput');

    /* ---------------------------------------------------------------- 渲染 */

    function renderStats() {
      const d = S.data;
      const open = d.issues.filter((i) => i.status === 'open').length;
      const pending = d.memory.filter((m) => m.status === 'pending').length;
      const today = d.iterations.filter((i) => Date.now() - new Date(i.startedAt).getTime() < 86400000).length;
      const propPending = (S.proposals || []).filter((p) => p.status === 'pending').length;
      q(root, '#saStats').innerHTML = `
        <div class="sa-stat${open ? ' warn' : ''}"><b>${open}</b><span>待处理</span></div>
        <div class="sa-stat"><b>${d.issues.length}</b><span>问题总数</span></div>
        ${d.isAdmin ? `<div class="sa-stat${propPending ? ' warn' : ''}"><b>${propPending}</b><span>提案待审</span></div>` : ''}
        <div class="sa-stat${pending ? ' warn' : ''}"><b>${pending}</b><span>记忆待采纳</span></div>
        <div class="sa-stat"><b>${today}</b><span>今日迭代</span></div>`;
    }

    function renderList() {
      const list = S.data.issues;
      if (!list.length) {
        itemsEl.innerHTML = '<div class="sa-side-empty">还没有人提过问题。<br />右上角「提一个问题」开始。</div>';
        return;
      }
      itemsEl.innerHTML = list.map((it) => `
        <div class="sa-item${it.id === S.issueId ? ' on' : ''}" data-issue="${esc(it.id)}">
          <div class="sa-item-top">
            <span class="sa-item-title" title="${esc(it.title)}">${esc(it.title)}</span>
            <span class="sa-badge ${esc(it.status)}">${esc(STATUS_LABEL[it.status] || it.status)}</span>
          </div>
          <div class="sa-item-meta">
            <span>${esc(it.reporterName || '—')}</span>
            <span>·</span>
            <span>${relTime(it.updatedAt)}</span>
            ${it.severity === 'high' ? '<span class="sa-badge high">紧急</span>' : ''}
            ${it.messageCount ? `<span>· ${it.messageCount} 条</span>` : ''}
          </div>
        </div>`).join('');
      itemsEl.querySelectorAll('[data-issue]').forEach((el) => {
        el.addEventListener('click', () => openIssue(el.dataset.issue));
      });
    }

    /* 注意：这里整体重写 #saChatHead 的 innerHTML。
       之前是先取 #saChatActs 再写 head.innerHTML，结果动作按钮节点被写掉，
       下一次调用 querySelector 拿到 null，异常被 openIssue 的 catch 吞掉，
       表现就是「对话头有标题、消息区永远空白」。所以一定要连动作区一起生成。 */
    function renderChatHead() {
      const head = q(root, '#saChatHead');
      if (!S.issue) {
        head.innerHTML = `<div>
            <h3 class="sa-chat-title">还没有选中问题</h3>
            <p class="sa-chat-sub">从左边挑一条，或者先提一个。</p>
          </div><div class="sa-chat-acts" id="saChatActs"></div>`;
        return;
      }
      const it = S.issue;
      const acts = S.data.isAdmin
        ? `<button class="btn sm primary" data-act="proposal" type="button">让他改代码</button>
           <button class="btn sm subtle" data-act="status" data-status="fixed" type="button">标记已解决</button>
           ${it.status !== 'open' ? '<button class="btn sm subtle" data-act="status" data-status="open" type="button">重新打开</button>' : ''}
           <button class="btn sm subtle" data-act="del" type="button">删除</button>`
        : '';
      head.innerHTML = `
        <div>
          <h3 class="sa-chat-title">${esc(it.title)}</h3>
          <p class="sa-chat-sub">${esc(it.reporterName || '—')} · ${fmtClock(it.createdAt)}${it.page ? ` · 来自 ${esc(it.page)}` : ''} · ${esc(STATUS_LABEL[it.status] || it.status)}</p>
        </div>
        <div class="sa-chat-acts" id="saChatActs">${acts}</div>`;
      head.querySelectorAll('[data-act="status"]').forEach((b) => {
        b.addEventListener('click', () => changeStatus(b.dataset.status));
      });
      const del = head.querySelector('[data-act="del"]');
      if (del) del.addEventListener('click', () => removeIssue());
      const prop = head.querySelector('[data-act="proposal"]');
      if (prop) prop.addEventListener('click', () => createProposal(prop));
    }

    function renderMessages(pending) {
      if (!S.issue) { msgsEl.innerHTML = ''; return; }
      const parts = [];
      if (S.issue.detail) {
        parts.push(`<div class="sa-msg user">
          <div class="sa-msg-head"><span>问题描述</span></div>
          <div class="sa-bubble">${userHtml(S.issue.detail)}</div>
        </div>`);
      }
      S.messages.forEach((m) => {
        const mine = m.role === 'user';
        parts.push(`<div class="sa-msg ${mine ? 'user' : 'agent'}">
          <div class="sa-msg-head">
            <span>${esc(mine ? (m.author || '我') : '系统管理员')}</span>
            <span>${fmtClock(m.createdAt)}</span>
            ${!mine && m.engine ? `<span>· ${esc(m.engine)}${m.runtimeMs ? ` ${(m.runtimeMs / 1000).toFixed(0)}s` : ''}</span>` : ''}
          </div>
          <div class="sa-bubble">${mine ? userHtml(m.content) : agentHtml(m.content)}</div>
        </div>`);
      });
      if (!S.messages.length) {
        parts.push(`<div class="sa-empty">还没诊断过。<br />
          <button class="btn sm primary" id="saDiagnose" type="button" style="margin-top:10px">让系统管理员诊断</button></div>`);
      }
      if (pending) {
        parts.push(`<div class="sa-msg agent">
          <div class="sa-msg-head"><span>系统管理员</span></div>
          <div class="sa-bubble"><span class="sa-thinking"><i class="sa-dot"></i><i class="sa-dot"></i><i class="sa-dot"></i>${esc(S.busyText || '正在跑 CLI 查系统状态…')}</span></div>
        </div>`);
      }
      msgsEl.innerHTML = parts.join('');
      const diag = q(root, '#saDiagnose');
      if (diag) diag.addEventListener('click', () => send('', true));
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }

    function renderSide() {
      const body = q(root, '#saSideBody');
      if (S.tab === 'memory') {
        const list = S.data.memory || [];
        if (!list.length) {
          body.innerHTML = '<div class="sa-side-empty">还没有记忆。<br />他查出结论后会自己提候选，你点「采纳」才生效。</div>';
          return;
        }
        body.innerHTML = list.map((m) => `
          <div class="sa-mem${m.status === 'pending' ? ' pending' : ''}">
            <div class="sa-mem-top">
              <span class="sa-kind ${esc(m.kind)}">${esc(KIND_LABEL[m.kind] || m.kind)}</span>
              <span class="sa-badge ${m.status === 'active' ? 'fixed' : m.status === 'pending' ? 'open' : ''}">${m.status === 'active' ? '已生效' : m.status === 'pending' ? '待采纳' : '已归档'}</span>
            </div>
            <div class="sa-mem-body">${esc(m.content)}</div>
            <div class="sa-mem-meta"><span>置信 ${m.confidence}</span></div>
            ${S.data.isAdmin ? `<div class="sa-mem-acts">
              ${m.status !== 'active' ? `<button class="btn sm primary" data-mem="${esc(m.id)}" data-next="active" type="button">采纳</button>` : ''}
              ${m.status === 'active' ? `<button class="btn sm subtle" data-mem="${esc(m.id)}" data-next="archived" type="button">归档</button>` : ''}
              ${m.status === 'pending' ? `<button class="btn sm subtle" data-mem="${esc(m.id)}" data-next="archived" type="button">忽略</button>` : ''}
            </div>` : ''}
          </div>`).join('');
        if (S.data.isAdmin) {
          body.querySelectorAll('[data-mem]').forEach((b) => {
            b.addEventListener('click', () => setMemory(b.dataset.mem, b.dataset.next));
          });
        }
      } else if (S.tab === 'prop') {
        const list = S.proposals || [];
        const pi = S.publishInfo || {};
        const drift = (pi.serverDrift && pi.serverDrift.count) || 0;
        const bar = `<div class="sa-pub">
          <div class="sa-pub-top"><b>发布</b><span class="sa-pub-tag">夜间自动 03:40</span></div>
          <div class="sa-pub-rows">
            <div><span>nightly 待合并</span><b class="${pi.nightlyAhead ? 'warn' : ''}">${pi.nightlyAhead || 0} 个提交</b></div>
            <div><span>待发布到生产</span><b>${(pi.changedFiles || []).length} 个文件</b></div>
            <div><span>线上提交</span><b>${esc(String(pi.live || '—').slice(0, 7))}</b></div>
            <div><span>服务器本地改动</span><b class="${drift ? 'warn' : ''}">${drift}</b></div>
          </div>
          <div class="sa-pub-acts">
            <button class="btn sm subtle" type="button" id="saMerge" ${pi.nightlyAhead ? '' : 'disabled'}>合并 nightly → main</button>
            <button class="btn sm primary" type="button" id="saPublish">立即发布生产</button>
          </div>
          ${pi.state && pi.state.updatedAt ? `<div class="sa-pub-last">上次发布：${pi.state.running ? '进行中…' : (pi.state.ok ? (pi.state.skipped ? '跳过' : '成功') : '失败')} · ${fmtClock(pi.state.updatedAt)}</div>` : ''}
          <p class="sa-pub-hint">只发已合进 main 的代码；nightly 上的提案不会被自动带上线。</p>
        </div>`;
        const cards = list.length
          ? list.map((p) => {
            const files = Array.isArray(p.files) ? p.files : [];
            const add = files.reduce((a, f) => a + (Number(f.add) || 0), 0);
            const del = files.reduce((a, f) => a + (Number(f.del) || 0), 0);
            return `<div class="sa-prop">
              <div class="sa-prop-top">
                <span class="sa-badge ${p.status === 'merged' ? 'fixed' : p.status === 'pending' ? 'open' : p.status === 'failed' ? 'high' : ''}">${esc(PROP_LABEL[p.status] || p.status)}</span>
                <span class="sa-risk ${esc(p.risk)}">${esc(RISK_LABEL[p.risk] || p.risk)}</span>
                <span>· ${fmtClock(p.createdAt)}</span>
              </div>
              <div class="sa-prop-title">${esc(p.title)}</div>
              <div class="sa-prop-meta">
                <span>${files.length} 个文件</span>
                <span class="sa-add">+${add}</span>
                <span class="sa-del">−${del}</span>
                ${p.commit ? `<span>· ${esc(String(p.commit).slice(0, 7))}</span>` : ''}
              </div>
              <div class="sa-prop-acts">
                <button class="btn sm subtle" data-prop-view="${esc(p.id)}" type="button">看 diff</button>
                ${p.status === 'pending' ? `<button class="btn sm primary" data-prop-ok="${esc(p.id)}" type="button">批准合并</button>` : ''}
              </div>
            </div>`;
          }).join('')
          : '<div class="sa-side-empty">还没有提案。<br />选中问题后点「让他改代码」，他会在源码仓库里改出 diff，等你批准。</div>';
        body.innerHTML = bar + cards;
        body.querySelectorAll('[data-prop-view]').forEach((b) => {
          b.addEventListener('click', () => openProposal(b.dataset.propView));
        });
        body.querySelectorAll('[data-prop-ok]').forEach((b) => {
          b.addEventListener('click', () => approveProposal(b.dataset.propOk, b));
        });
        const pub = body.querySelector('#saPublish');
        if (pub) pub.addEventListener('click', () => publishNow(pub));
        const mg = body.querySelector('#saMerge');
        if (mg) mg.addEventListener('click', () => mergeNightly(mg));
      } else {
        const list = S.data.iterations || [];
        if (!list.length) {
          body.innerHTML = '<div class="sa-side-empty">还没有迭代记录。<br />每轮 Agent 诊断都会留一条；P3 的夜间发布会写在同一张表。</div>';
          return;
        }
        body.innerHTML = list.map((it) => `
          <div class="sa-iter">
            <div class="sa-iter-top">
              <span class="sa-badge ${it.status === 'ok' ? 'fixed' : it.status === 'failed' ? 'high' : ''}">${esc(it.status === 'ok' ? '成功' : it.status === 'failed' ? '失败' : it.status)}</span>
              <span>${esc(it.trigger === 'cron' ? '夜间发布' : '对话')}</span>
              <span>· ${fmtClock(it.startedAt)}</span>
            </div>
            <div class="sa-iter-sum">${esc(it.summary || '—')}</div>
            <div class="sa-mem-meta"><span>${esc(it.engine || '—')}${it.runtimeMs ? ` · ${(it.runtimeMs / 1000).toFixed(0)}s` : ''}${it.commit ? ` · ${esc(String(it.commit).slice(0, 7))}` : ''}</span></div>
          </div>`).join('');
      }
    }

    function renderAll() {
      renderStats();
      renderList();
      renderChatHead();
      renderMessages(S.busy);
      renderSide();
    }

    /* ---------------------------------------------------------------- 数据 */

    async function loadOverview() {
      const res = await window.api('/sysadmin/overview');
      S.data = res.data || S.data;
      if (S.data.isAdmin) { await loadProposals(); await loadPublishInfo(); }
      renderAll();
    }

    async function openIssue(id) {
      S.issueId = id;
      renderList();
      try {
        const res = await window.api(`/sysadmin/issues/${id}`);
        S.issue = res.data.issue;
        S.messages = res.data.messages || [];
        renderChatHead();
        renderMessages(false);
        sendBtn.disabled = !S.data.isAdmin;
      } catch (e) {
        tip(e.message, 'err');
      }
    }
    liveOpenIssue = openIssue;

    async function send(text, force) {
      if (!S.issue || S.busy) return;
      if (!S.data.isAdmin) { tip('只有系统管理员可以触发 Agent 诊断', 'err'); return; }
      const body = String(text || '').trim();
      if (!body && !force) return;
      S.busy = true;
      sendBtn.disabled = true;
      if (body) {
        S.messages.push({ role: 'user', content: body, author: '我', createdAt: new Date().toISOString() });
        inputEl.value = '';
      }
      renderMessages(true);
      try {
        const res = await window.api(`/sysadmin/issues/${S.issueId}/reply`, { method: 'POST', body: { text: body } });
        S.messages.push(res.data.message);
        if (res.data.memoriesAdded) tip(`系统管理员提了 ${res.data.memoriesAdded} 条记忆候选，去右侧点采纳`);
        S.busy = false;
        renderMessages(false);
        await loadOverview();
        if (S.issue) {
          S.issue.status = res.data.status || S.issue.status;
          renderChatHead();
        }
      } catch (e) {
        S.busy = false;
        renderMessages(false);
        tip(e.message, 'err');
      } finally {
        sendBtn.disabled = !S.data.isAdmin || !S.issue;
      }
    }

    async function changeStatus(status) {
      if (!S.issue) return;
      try {
        await window.api(`/sysadmin/issues/${S.issue.id}`, { method: 'PATCH', body: { status } });
        tip(status === 'fixed' ? '已标记为已解决' : '已重新打开');
        await loadOverview();
        await openIssue(S.issue.id);
      } catch (e) { tip(e.message, 'err'); }
    }

    async function removeIssue() {
      if (!S.issue) return;
      if (!window.confirm(`删除问题「${S.issue.title}」？对话记录会一起删掉。`)) return;
      try {
        await window.api(`/sysadmin/issues/${S.issue.id}`, { method: 'DELETE' });
        S.issue = null;
        S.issueId = '';
        S.messages = [];
        tip('已删除');
        await loadOverview();
        renderChatHead();
        renderMessages(false);
      } catch (e) { tip(e.message, 'err'); }
    }

    async function setMemory(id, next) {
      try {
        await window.api(`/sysadmin/memory/${id}`, { method: 'PATCH', body: { status: next } });
        tip(next === 'active' ? '已采纳，下一轮诊断就会带上它' : '已归档');
        await loadOverview();
      } catch (e) { tip(e.message, 'err'); }
    }

    /* ------------------------------------------------------------ 提案 */

    async function loadPublishInfo() {
      try {
        const res = await window.api('/sysadmin/publish/preview');
        S.publishInfo = res.data || null;
      } catch { S.publishInfo = null; }
    }

    /* 合并 nightly → main：就是「早上看完 diff 再合并」那一步。
       只合并、不发布 —— 发布是另一个按钮，这样合并出问题时线上不受影响。 */
    async function mergeNightly(btn) {
      const pi = S.publishInfo || {};
      const n = pi.nightlyAhead || 0;
      if (!n) { tip('nightly 上没有待合并的提交'); return; }
      const ok = window.confirm(
        `把 nightly 的 ${n} 个提交合并进 main？\n\n`
        + '合并后不会自动上线，还要再点「立即发布生产」（或等 3:40 的夜间发布）。\n'
        + '如果两个分支改到了同一处，会明确报冲突并回退，不会留下半个合并。');
      if (!ok) return;
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '合并中…';
      try {
        const res = await window.api('/sysadmin/merge-nightly', { method: 'POST' });
        const d = res.data || {};
        if (!d.merged) {
          tip(d.reason || '没有待合并的提交');
        } else {
          tip(`已合并 ${d.ahead} 个提交到 main：${String(d.sha || '').slice(0, 7)}${d.pushOk ? '' : '（push 失败，需手工推）'}`, d.pushOk ? undefined : 'err');
        }
        S.proposals = S.proposals; /* 提案列表状态不变，但预检要刷新 */
        await loadOverview();
        renderSide();
      } catch (e) {
        tip(e.message, 'err');
        btn.disabled = false;
        btn.textContent = old;
      }
    }

    /* 手动发布：只发 main。发布过程会做快照、rsync、pm2 reload、探活，探活失败自动回滚。
       注意：发布是异步的 —— 最后一步 pm2 reload 会把承载这个页面的进程一起重启，
       同步等待必然断在半路，所以这里改成「发起 + 轮询」，轮询失败就当服务在重启继续等。 */
    async function publishNow(btn) {
      const pi = S.publishInfo || {};
      const n = (pi.changedFiles || []).length;
      const drift = (pi.serverDrift && pi.serverDrift.count) || 0;
      const ok = window.confirm(
        `发布 main 到生产环境？\n\n`
        + `待变更文件：${n} 个\n`
        + `服务器本地改动：${drift} 个${drift ? '（不会被覆盖，但说明部署目录与 git 不一致）' : ''}\n\n`
        + '过程：快照 → rsync → pm2 reload（1–2 秒中断）→ 探活；探活失败自动回滚。\n'
        + '期间页面会短暂失联，属正常。');
      if (!ok) return;
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '发布中…';
      try {
        await window.api('/sysadmin/publish', { method: 'POST' });
        let done = null;
        for (let i = 0; i < 120; i += 1) {
          await new Promise((r) => setTimeout(r, 2000));
          let st = null;
          try {
            st = (await window.api('/sysadmin/publish/status')).data;
          } catch {
            /* 正在 reload，页面短暂连不上，继续等 */
            continue;
          }
          if (st && st.running === false && st.ok !== null) { done = st; break; }
        }
        if (!done) {
          tip('发布已发起但没等到结果，去「迭代日志」看最终状态', 'err');
        } else if (done.ok) {
          tip(`发布成功：${String(done.sha || '').slice(0, 7)}${done.skipped ? '（无新提交，跳过）' : ''}，耗时 ${Math.round((done.runtimeMs || 0) / 1000)}s`);
        } else {
          tip(`发布失败：${done.error}${done.rolledBack ? '（已自动回滚）' : ''}`, 'err');
        }
        await loadOverview();
      } catch (e) {
        tip(e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = old === '发布中…' ? '立即发布生产' : old;
      }
    }

    async function loadProposals() {
      try {
        const res = await window.api('/sysadmin/proposals');
        S.proposals = res.data || [];
      } catch { S.proposals = []; }
    }

    /* unified diff 逐行上色。别用 innerHTML 拼原始 diff —— 代码里到处是 < > & */
    function diffHtml(diff) {
      const lines = String(diff || '').split('\n');
      if (lines.length > 6000) {
        return `<span class="dl meta">${esc(`diff 共 ${lines.length} 行，太长不在这里渲染；批准前建议本地 git show 看全量`)}</span>`;
      }
      return lines.map((l) => {
        let cls = 'ctx';
        if (l.startsWith('diff ') || l.startsWith('index ') || l.startsWith('--- ') || l.startsWith('+++ ') || l.startsWith('new file') || l.startsWith('deleted file') || l.startsWith('similarity')) cls = 'meta';
        else if (l.startsWith('@@')) cls = 'hunk';
        else if (l.startsWith('+')) cls = 'add';
        else if (l.startsWith('-')) cls = 'del';
        return `<span class="dl ${cls}">${esc(l) || ' '}</span>`;
      }).join('');
    }

    function closeProposalModal() {
      const el = document.getElementById('saPropModal');
      if (el) el.remove();
    }

    async function openProposal(id) {
      let p;
      try {
        const res = await window.api(`/sysadmin/proposals/${id}`);
        p = res.data;
      } catch (e) { tip(e.message, 'err'); return; }
      closeProposalModal();
      const files = Array.isArray(p.files) ? p.files : [];
      const add = files.reduce((a, f) => a + (Number(f.add) || 0), 0);
      const del = files.reduce((a, f) => a + (Number(f.del) || 0), 0);
      const box = document.createElement('div');
      box.id = 'saPropModal';
      box.className = 'sa-modal';
      box.innerHTML = `<div class="sa-modal-box">
        <div class="sa-modal-head">
          <div>
            <h3>${esc(p.title)}</h3>
            <p>
              <span class="sa-risk ${esc(p.risk)}">${esc(RISK_LABEL[p.risk] || p.risk)}</span>
              <span>· 目标分支 ${esc(p.branch || 'nightly')}</span>
              <span>· ${files.length} 个文件</span>
              <span class="sa-add">+${add}</span><span class="sa-del">−${del}</span>
              ${p.baseCommit ? `<span>· 基于 ${esc(String(p.baseCommit).slice(0, 7))}</span>` : ''}
            </p>
          </div>
          <button class="sa-modal-x" type="button" data-close="1" aria-label="关闭">×</button>
        </div>
        ${p.rationale ? `<div class="sa-modal-note"><b>为什么这样改</b><div>${esc(p.rationale)}</div></div>` : ''}
        ${p.testNote ? `<div class="sa-modal-note"><b>自检</b><div>${esc(p.testNote)}</div></div>` : ''}
        <div class="sa-modal-files">${files.map((f) => `<code>${esc(f.path)}<em>+${f.add} −${f.del}</em></code>`).join('')}</div>
        <pre class="sa-diff">${diffHtml(p.diff)}</pre>
        ${p.error ? `<div class="sa-modal-err">${esc(p.error)}</div>` : ''}
        <div class="sa-modal-foot">
          <span class="sa-modal-hint">${p.status === 'pending' ? '批准后提交到 nightly 分支并 push 到 gitee，生产环境不受影响' : `已处理：${esc(PROP_LABEL[p.status] || p.status)}`}</span>
          <button class="btn sm subtle" type="button" data-close="1">关闭</button>
          ${p.status === 'pending' ? `<button class="btn sm subtle" type="button" data-reject="${esc(p.id)}">驳回</button>
          <button class="btn sm primary" type="button" data-approve="${esc(p.id)}">批准合并</button>` : ''}
        </div>
      </div>`;
      document.body.appendChild(box);
      box.addEventListener('click', (e) => {
        if (e.target === box || e.target.closest('[data-close]')) closeProposalModal();
      });
      const okBtn = box.querySelector('[data-approve]');
      if (okBtn) okBtn.addEventListener('click', () => approveProposal(p.id, okBtn));
      const noBtn = box.querySelector('[data-reject]');
      if (noBtn) noBtn.addEventListener('click', () => rejectProposal(p.id, noBtn));
    }

    async function createProposal(btn) {
      if (!S.issue || S.proposing) return;
      const ok = window.confirm('让系统管理员在源码仓库里改代码？\n\n'
        + '他改完不会直接生效：会生成一份 diff，你看过点「批准」才提交到 nightly 分支。\n'
        + '这一轮要跑 1–5 分钟，期间别关页面。');
      if (!ok) return;
      S.proposing = true;
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '正在改…';
      S.busyText = '正在源码仓库里改代码并采集 diff…';
      renderMessages(true);
      try {
        const res = await window.api(`/sysadmin/issues/${S.issueId}/proposal`, { method: 'POST' });
        tip(`提案已生成：${res.data.files.length} 个文件，看 diff 再决定`);
        S.tab = 'prop';
        root.querySelectorAll('.sa-tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === 'prop'));
        await loadProposals();
        renderSide();
        await openProposal(res.data.id);
      } catch (e) {
        tip(e.message, 'err');
      } finally {
        S.proposing = false;
        S.busyText = '';
        btn.disabled = false;
        btn.textContent = old;
        renderMessages(false);
      }
    }

    async function approveProposal(id, btn) {
      if (!window.confirm('批准后会把这份 diff 提交到 nightly 分支，并 push 到 gitee。\n\n'
        + '生产环境（aivestor.fdtennis.cn）不受这次操作影响。确认？')) return;
      const old = btn.textContent;
      btn.disabled = true;
      btn.textContent = '合并中…';
      try {
        const res = await window.api(`/sysadmin/proposals/${id}/approve`, { method: 'POST' });
        tip(`已合并到 ${res.data.branch}：${String(res.data.commit || '').slice(0, 7)}${res.data.pushOk ? '' : '（本地已提交，push 失败）'}`, res.data.pushOk ? undefined : 'err');
        closeProposalModal();
        await loadOverview();
        renderSide();
      } catch (e) {
        tip(e.message, 'err');
        btn.disabled = false;
        btn.textContent = old;
      }
    }

    async function rejectProposal(id, btn) {
      const reason = window.prompt('驳回理由（可留空）', '');
      if (reason === null) return;
      btn.disabled = true;
      try {
        await window.api(`/sysadmin/proposals/${id}/reject`, { method: 'POST', body: { reason } });
        tip('已驳回');
        closeProposalModal();
        await loadOverview();
        renderSide();
      } catch (e) {
        tip(e.message, 'err');
        btn.disabled = false;
      }
    }

    /* ---------------------------------------------------------------- 事件 */

    q(root, '#saNew').addEventListener('click', () => {
      const form = q(root, '#saNewForm');
      form.hidden = !form.hidden;
      if (!form.hidden) q(root, '#saNewTitle').focus();
    });
    q(root, '#saNewCancel').addEventListener('click', () => {
      q(root, '#saNewForm').hidden = true;
      q(root, '#saNewTitle').value = '';
      q(root, '#saNewDetail').value = '';
    });
    q(root, '#saNewSubmit').addEventListener('click', async () => {
      const title = q(root, '#saNewTitle').value.trim();
      if (title.length < 2) { tip('先写一句问题标题', 'err'); return; }
      const btn = q(root, '#saNewSubmit');
      btn.disabled = true;
      try {
        const res = await window.api('/sysadmin/issues', {
          method: 'POST',
          body: {
            title,
            detail: q(root, '#saNewDetail').value.trim(),
            severity: q(root, '#saNewSeverity').value,
            page: window.__aivestorPrevPage || '',
            context: { url: location.href, ua: navigator.userAgent.slice(0, 180), at: new Date().toISOString() },
          },
        });
        q(root, '#saNewForm').hidden = true;
        q(root, '#saNewTitle').value = '';
        q(root, '#saNewDetail').value = '';
        await loadOverview();
        await openIssue(res.data.id);
        if (S.data.isAdmin) send('', true); /* 系统管理员提交的，直接开诊 */
        else tip('已提交，等系统管理员处理');
      } catch (e) {
        tip(e.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    sendBtn.addEventListener('click', () => send(inputEl.value, false));
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(inputEl.value, false); }
    });

    root.querySelectorAll('.sa-tabs button').forEach((b) => {
      b.addEventListener('click', () => {
        S.tab = b.dataset.tab;
        root.querySelectorAll('.sa-tabs button').forEach((x) => x.classList.toggle('on', x === b));
        renderSide();
      });
    });

    loadOverview().catch((e) => {
      itemsEl.innerHTML = `<div class="sa-side-empty">${esc(e.message || '载入失败')}</div>`;
    }).then(() => {
      /* 从助理的提单回执点进来时，页面通常是这一下才渲染完的，
         目标问题 id 在这里补开；只生效一次，之后正常进入不受影响。 */
      if (pendingIssueId) {
        const target = pendingIssueId;
        pendingIssueId = '';
        openIssue(target);
      }
    });
  }

  window.renderSysadmin = pageSysadmin;
}());
