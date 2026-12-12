(function () {
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const api = (path, opts) => window.api(path, opts);
  const toast = (msg, kind) => {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    console.log(msg);
  };
  const S = window.__scientistView || (window.__scientistView = {
    track: '', q: '', high: false, data: null,
  });
  let pageRootEl = null;
  const PALETTE = ['#2f6fed', '#7b61d8', '#118a63', '#c67b16', '#0b7f96', '#b14d7b', '#4d6c94', '#9a6a2e'];
  const TYPE_LABELS = { university: '高校', research: '研究所', company: '企业', hospital: '医院', government: '政府', unknown: '其他' };

  const fmt = (n) => {
    const v = Number(n || 0);
    if (v >= 10000) return (v / 10000).toFixed(v >= 100000 ? 1 : 2).replace(/\.0+$/, '') + '万';
    return v.toLocaleString('zh-CN');
  };
  const fmtDate = (v, withTime) => {
    if (!v) return '待运行';
    const d = new Date(v);
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
    }).format(d).replace(/\//g, '月').replace(',', '日');
  };
  const scoreColor = (score) => Number(score) >= 85 ? '#118a63' : Number(score) >= 70 ? '#2f6fed' : Number(score) >= 55 ? '#c67b16' : '#7b8798';
  const initials = (name) => {
    const s = String(name || '·').trim();
    return /^[a-zA-Z]/.test(s) ? s[0].toUpperCase() : s.slice(0, 1);
  };

  function donut(score, cls, label) {
    const color = scoreColor(score);
    return `<div class="sc-donut ${cls || ''}" style="--score:${Number(score)}%;--ring:${color}">
      <div class="sc-donut-hole"><b>${Number(score)}</b><small>${label || '%'}</small></div>
    </div>`;
  }

  function heroHtml(data) {
    const st = data.stats;
    const last = data.last_run;
    const lastText = last ? `${last.trigger_type === 'schedule' ? '周任务' : '手动'} · ${fmtDate(last.finished_at, true)}` : '尚未运行';
    return `<section class="sc-hero">
      <div class="sc-hero-grid">
        <div class="sc-hero-copy">
          <h1>科学家画像</h1>
          <div class="sc-agent-strip">
            <span class="sc-agent-dot"></span>
            <div><b>${esc(data.agent?.name || '科学家画像Agent')}</b><small>${esc(data.agent?.role || '高被引学者追踪 · 技术转化评估')}</small></div>
            <span class="sc-agent-sep"></span>
            <em>下次追踪 <b>${fmtDate(data.next_run_at, true)}</b></em>
          </div>
        </div>
        <div class="sc-hero-radar" aria-hidden="true">
          <span class="sc-radar-ring r1"></span><span class="sc-radar-ring r2"></span><span class="sc-radar-ring r3"></span>
          <span class="sc-radar-sweep"></span>
          <i class="sc-radar-dot d1"></i><i class="sc-radar-dot d2"></i><i class="sc-radar-dot d3"></i><i class="sc-radar-dot d4"></i><i class="sc-radar-dot d5"></i><i class="sc-radar-dot d6"></i><i class="sc-radar-dot d7"></i><i class="sc-radar-dot d8"></i>
          <div class="sc-radar-core"><b>${st.scholar_count}</b><small>位学者</small></div>
        </div>
      </div>
      <div class="sc-hero-bottom">
        <span>本周追踪 · ${esc(fmtDate(data.week_start, false))}</span>
        <span>OpenAlex 公开学术数据</span>
        <span>最近同步 ${lastText}</span>
        <div class="sc-hero-actions">
          <button type="button" class="sc-btn ghost" id="scManage">关注赛道</button>
          <button type="button" class="sc-btn primary" id="scScan">立即追踪</button>
        </div>
      </div>
    </section>
    <section class="sc-kpis">
      <div class="sc-kpi"><span class="sc-kpi-ico blue">${window.uiNavIcon ? window.uiNavIcon('◉', 'secondary', { size: 16 }) : '◉'}</span><div><b>${st.scholar_count}</b><span>在库学者</span></div><em>本周画像</em></div>
      <div class="sc-kpi"><span class="sc-kpi-ico violet">${window.uiNavIcon ? window.uiNavIcon('▥', 'secondary', { size: 16 }) : '⌁'}</span><div><b>${st.track_count}</b><span>关注赛道</span></div><em>持续追踪</em></div>
      <div class="sc-kpi"><span class="sc-kpi-ico green">${window.uiNavIcon ? window.uiNavIcon('↗', 'secondary', { size: 16 }) : '↗'}</span><div><b>${st.high_potential}</b><span>70%+ 转化潜力</span></div><em>优先约见</em></div>
      <div class="sc-kpi"><span class="sc-kpi-ico amber">％</span><div><b>${st.avg_score}<small>%</small></b><span>平均潜力评分</span></div><em>模型估算</em></div>
    </section>`;
  }

  function toolbarHtml(data) {
    const tracks = data.tracks.filter((t) => t.enabled);
    const total = data.profiles.length;
    return `<section class="sc-toolbar">
      <div class="sc-track-tabs" id="scTracks">
        <button type="button" data-track="" class="active">全部<em>${total}</em></button>
        ${tracks.map((t) => `<button type="button" data-track="${esc(t.track_id)}">${esc(t.name)}<em>${t.count}</em></button>`).join('')}
      </div>
      <div class="sc-filters">
        <label class="sc-search"><input id="scSearch" placeholder="搜索姓名、机构或研究方向" value="${esc(S.q)}" /></label>
        <button type="button" class="sc-high-toggle" id="scHigh">≥70% 高潜</button>
      </div>
    </section>`;
  }

  function profileCard(p, idx) {
    const color = PALETTE[idx % PALETTE.length];
    const focus = String(p.research_focus || '').split('、').filter(Boolean);
    const tags = (focus.length ? focus : (Array.isArray(p.interests) ? p.interests : [])).slice(0, 3);
    const delta = p.citation_delta == null
      ? '首次追踪 · 本周建档'
      : p.citation_delta > 0 ? `本周被引 +${fmt(p.citation_delta)}` : p.citation_delta < 0 ? `本周被引 ${fmt(p.citation_delta)}` : '本周被引持平';
    return `<article class="sc-card" data-id="${esc(p.id)}" data-detail="${esc(p.id)}" style="--tone:${color}">
      <div class="sc-card-top">
        <div class="sc-avatar">${esc(initials(p.name))}</div>
        <div class="sc-person">
          <h3 title="${esc(p.name)}">${esc(p.name)}</h3>
          <div class="sc-inst" title="${esc(p.institution || '')}">${esc(p.institution || '机构待核实')}</div>
          <div class="sc-chips"><span class="type">${esc(TYPE_LABELS[p.institution_type] || '其他')}</span><span class="track">${esc(p.track_name)}</span></div>
        </div>
        <div class="sc-score" title="技术转化 / 创业可能性">${donut(p.score, 'small', '潜力')}</div>
      </div>
      <div class="sc-metrics">
        <div><strong>${fmt(p.cited_by_count)}</strong><span>总被引</span></div>
        <div><strong>${p.h_index || 0}</strong><span>h-index</span></div>
        <div><strong>${fmt(p.works_count)}</strong><span>论文</span></div>
      </div>
      <div class="sc-focus"><span>研究兴趣</span><div>${tags.map((t) => `<em>${esc(t)}</em>`).join('') || '<em>待补充</em>'}</div></div>
      <p class="sc-why">${esc(p.rationale || '')}</p>
      <div class="sc-card-foot">
        <span class="sc-delta ${p.citation_delta > 0 ? 'up' : ''}">${delta}</span>
        <button type="button" class="sc-link" data-detail="${esc(p.id)}">查看画像 <i>${window.uiGlobalActionIconSvg ? window.uiGlobalActionIconSvg('preview') : '→'}</i></button>
      </div>
    </article>`;
  }

  function visibleProfiles() {
    if (!S.data) return [];
    let list = S.data.profiles;
    if (S.track) list = list.filter((p) => String(p.track_id) === S.track);
    if (S.high) list = list.filter((p) => Number(p.score) >= 70);
    if (S.q) {
      const q = S.q.toLowerCase();
      list = list.filter((p) => [p.name, p.institution, p.research_focus, p.track_name].some((v) => String(v || '').toLowerCase().includes(q)));
    }
    return list;
  }

  function renderGrid() {
    const el = document.getElementById('scGrid');
    if (!el) return;
    const list = visibleProfiles();
    const countEl = document.getElementById('scResultCount');
    if (countEl) countEl.textContent = `${list.length} 位`;
    if (!list.length) {
      el.innerHTML = `<div class="sc-empty"><span>⌕</span><b>没有匹配的学者画像</b><p>调整赛道、关键词或关闭“高潜”筛选。</p></div>`;
      return;
    }
    el.innerHTML = list.map(profileCard).join('');
  }

  function updateTrackActive() {
    document.querySelectorAll('#scTracks [data-track]').forEach((b) => b.classList.toggle('active', b.dataset.track === S.track));
    const btn = document.getElementById('scHigh');
    if (btn) btn.classList.toggle('active', S.high);
  }

  function openDetail(id) {
    document.querySelectorAll('.sc-modal-mask').forEach((x) => x.remove());
    const mask = document.createElement('div');
    mask.className = 'sc-modal-mask';
    mask.innerHTML = `<div class="sc-modal sc-detail"><div class="sc-loading"><span></span>正在读取画像…</div></div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    api('/scientists/profiles/' + encodeURIComponent(id)).then((r) => {
      const p = r.data;
      const b = p.score_breakdown || {};
      const rows = [
        ['学术影响力', b.impact || 0, 30, '#2f6fed'],
        ['机构转化环境', b.environment || 0, 20, '#7b61d8'],
        ['应用研究倾向', b.applied || 0, 30, '#118a63'],
        ['研究活跃度', b.activity || 0, 20, '#c67b16'],
      ];
      const focus = (Array.isArray(p.interests) && p.interests.length)
        ? p.interests : String(p.research_focus || '').split('、').filter(Boolean);
      const delta = p.citation_delta == null
        ? '首次建立画像'
        : `${p.citation_delta >= 0 ? '+' : ''}${fmt(p.citation_delta)} 被引 · ${p.score_delta >= 0 ? '+' : ''}${p.score_delta || 0} 评分`;
      mask.querySelector('.sc-detail').innerHTML = `
        <button type="button" class="sc-modal-close" data-close>×</button>
        <div class="sc-detail-head">
          <div class="sc-avatar big" style="--tone:${scoreColor(p.score)}">${esc(initials(p.name))}</div>
          <div class="sc-detail-id">
            <div class="sc-chips"><span class="type">${esc(TYPE_LABELS[p.institution_type] || '其他')}</span><span class="track">${esc(p.track_name)}</span></div>
            <h2>${esc(p.name)}</h2>
            <p>${esc(p.institution || '机构待核实')}${p.country_code ? ` · ${esc(p.country_code)}` : ''}</p>
            <small>${esc(p.research_focus || '')}</small>
          </div>
          <div class="sc-detail-score">${donut(p.score, 'large', '潜力')}<span>技术转化 / 创业可能性</span></div>
        </div>
        <div class="sc-detail-metrics">
          <div><b>${fmt(p.cited_by_count)}</b><span>总被引</span></div>
          <div><b>${p.h_index || 0}</b><span>h-index</span></div>
          <div><b>${fmt(p.works_count)}</b><span>累计论文</span></div>
          <div><b class="${p.citation_delta > 0 ? 'up' : ''}">${delta}</b><span>本周变化</span></div>
        </div>
        <div class="sc-detail-body">
          <section class="sc-detail-block">
            <div class="sc-block-head"><h4>评分构成</h4><span>满分 100</span></div>
            <div class="sc-bars">${rows.map(([label, val, max, color]) => `<div class="sc-bar-row"><span>${label}</span><div><i style="width:${Math.min(100, Math.round(Number(val) / max * 100))}%;background:${color}"></i></div><b>${val}</b></div>`).join('')}</div>
          </section>
          <section class="sc-detail-block">
            <div class="sc-block-head"><h4>研究兴趣</h4><span>${focus.length} 个方向</span></div>
            <div class="sc-interest-cloud">${focus.map((t) => `<em>${esc(t)}</em>`).join('')}</div>
          </section>
        </div>
        <section class="sc-agent-note">
          <div class="sc-agent-note-head"><span>✦</span><div><b>科学家画像Agent 判断</b><small>基于公开学术指标与机构信号</small></div></div>
          <p>${esc(p.rationale || '')}</p>
        </section>
        <div class="sc-detail-foot">
          <small>评分用于线索筛选与内部讨论，不构成对个人或项目的投资判断。</small>
          <div>${p.source_url ? `<a href="${esc(p.source_url)}" target="_blank" rel="noopener">OpenAlex 原始档案 ↗</a>` : ''}<button type="button" class="sc-btn subtle" data-close>关闭</button></div>
        </div>`;
      mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    }).catch((e) => {
      mask.querySelector('.sc-detail').innerHTML = `<div class="sc-empty"><b>画像读取失败</b><p>${esc(e.message)}</p><button class="sc-btn subtle" data-close>关闭</button></div>`;
      mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    });
  }

  function openSettings() {
    if (!S.data?.can_manage) return;
    document.querySelectorAll('.sc-modal-mask').forEach((x) => x.remove());
    const mask = document.createElement('div');
    mask.className = 'sc-modal-mask';
    mask.innerHTML = `<div class="sc-modal sc-settings">
      <button type="button" class="sc-modal-close" data-close>×</button>
      <div class="sc-modal-kicker">WEEKLY FOCUS</div>
      <h3>关注赛道</h3>
      <p class="sc-modal-desc">科学家画像Agent 每周一 ${esc((S.data.config?.schedule_time || '06:30'))} 按勾选赛道更新高被引学者。关闭赛道后，该赛道画像将从看板隐藏。</p>
      <div class="sc-setting-list">${S.data.tracks.map((t) => `<label class="sc-setting-row">
        <div><b>${esc(t.name)}</b><small>${esc(t.query)}</small></div>
        <span class="sc-switch"><input type="checkbox" data-track-toggle="${esc(t.id)}" ${t.enabled ? 'checked' : ''}><i></i></span>
      </label>`).join('')}</div>
      <div class="sc-setting-note"><span>✦</span><p>Agent 记录：${esc(S.data.agent?.model || 'DeepSeek V4 Pro（推理）')} · ${esc(S.data.agent?.status === 'active' ? '运行中' : '未启用')}。画像评分基于公开学术指标估算。</p></div>
      <div class="sc-modal-actions"><button type="button" class="sc-btn subtle" data-close>取消</button><button type="button" class="sc-btn primary" id="scSaveTracks">保存关注赛道</button></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    mask.querySelector('#scSaveTracks').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true; btn.textContent = '保存中…';
      try {
        const toggles = [...mask.querySelectorAll('[data-track-toggle]')];
        await Promise.all(toggles.map((t) => {
          const track = S.data.tracks.find((x) => x.id === t.dataset.trackToggle);
          if (!track || Boolean(track.enabled) === t.checked) return Promise.resolve();
          return api('/scientists/tracks/' + encodeURIComponent(track.id), { method: 'PATCH', body: { enabled: t.checked } });
        }));
        close();
        toast('关注赛道已更新');
        await reload();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false; btn.textContent = '保存关注赛道';
      }
    });
  }

  async function runScan() {
    const btn = document.getElementById('scScan');
    if (!btn) return;
    const old = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="sc-spin"></span>追踪中…';
    try {
      const r = await api('/scientists/scan', { method: 'POST' });
      toast(`追踪完成：${r.data.profile_count} 位学者，新增 ${r.data.new_count} 位`);
      await reload();
    } catch (e) {
      toast(e.message, 'err');
      btn.disabled = false; btn.innerHTML = old;
    }
  }

  async function reload() {
    const root = pageRootEl;
    if (!root) return;
    try {
      const r = await api('/scientists/overview');
      S.data = r.data;
      renderPage(root);
    } catch (e) {
      root.innerHTML = `<div class="sc-error"><b>科学家画像加载失败</b><p>${esc(e.message)}</p></div>`;
    }
  }

  function bindPage(root) {
    if (!S.data?.can_manage) {
      root.querySelector('#scManage')?.remove();
      root.querySelector('#scScan')?.remove();
    }
    if (root.dataset.scBound) return;
    root.dataset.scBound = '1';
    root.addEventListener('click', (e) => {
      if (e.target.closest('#scManage')) return openSettings();
      if (e.target.closest('#scScan')) return runScan();
      const trackBtn = e.target.closest('#scTracks [data-track]');
      if (trackBtn) {
        S.track = trackBtn.dataset.track;
        updateTrackActive();
        renderGrid();
        return;
      }
      if (e.target.closest('#scHigh')) {
        S.high = !S.high;
        updateTrackActive();
        renderGrid();
        return;
      }
      const detailBtn = e.target.closest('[data-detail]');
      if (detailBtn) openDetail(detailBtn.dataset.detail);
    });
    let timer;
    root.addEventListener('input', (e) => {
      if (!e.target.closest('#scSearch')) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        S.q = e.target.value.trim();
        renderGrid();
      }, 140);
    });
    if (S.data?.last_run?.status === 'running') {
      const btn = root.querySelector('#scScan');
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="sc-spin"></span>追踪中…'; }
    }
    if (S.high) root.querySelector('#scHigh')?.classList.add('active');
  }

  function renderPage(root) {
    const d = S.data;
    if (S.track && !d.tracks.some((t) => t.enabled && String(t.track_id) === S.track)) S.track = '';
    root.innerHTML = `<div class="sc-page" id="scRoot">
      ${heroHtml(d)}
      ${toolbarHtml(d)}
      <div class="sc-section-head"><div><h2>本周画像</h2><span>按转化潜力排序，点击卡片查看完整判断</span></div><b id="scResultCount">${d.profiles.length} 位</b></div>
      <section class="sc-grid" id="scGrid"></section>
    </div>`;
    bindPage(root);
    updateTrackActive();
    renderGrid();
  }

  window.renderScientistsPage = function (root) {
    pageRootEl = root;
    S.q = S.q || '';
    reloadFrom(root);
  };

  async function reloadFrom(root) {
    root.innerHTML = `<div class="sc-page"><div class="sc-loading-page"><div class="sc-loader-ring"></div><b>正在加载科学家画像</b><span>读取关注赛道与本周追踪结果…</span></div></div>`;
    try {
      const r = await api('/scientists/overview');
      S.data = r.data;
      renderPage(root);
    } catch (e) {
      root.innerHTML = `<div class="sc-error"><b>科学家画像加载失败</b><p>${esc(e.message)}</p></div>`;
    }
  }
})();
