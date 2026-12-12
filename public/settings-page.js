/* 考勤设置 / 结算设置（报销主体 + 公对公结算） —— 列表 + 弹窗 */
(function () {
  const sEsc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = window.__settingsState || (window.__settingsState = { attFilter: 'all' });
  const roleLabel = (r) => (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[r]) || r;
  const roleKeys = () => (typeof ROLE_LABELS !== 'undefined' ? Object.keys(ROLE_LABELS) : ['super_admin', 'hr_admin', 'finance_cashier', 'partner', 'investment_manager', 'operation_manager', 'risk_manager', 'analyst', 'intern']);
  const num = (v) => Number(v || 0);
  const hhmm = (v) => String(v || '').slice(0, 5);
  const toMinutes = (hm) => {
    const parts = String(hm || '').split(':').map(Number);
    return Number.isFinite(parts[0]) ? parts[0] * 60 + (parts[1] || 0) : 0;
  };
  const round5 = (hm) => {
    if (!String(hm || '').trim()) return '';
    const total = Math.max(0, Math.min(1435, Math.floor(toMinutes(hm) / 5) * 5));
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  };
  const addHours = (hm, delta) => {
    if (!String(hm || '').trim()) return '';
    const total = (((toMinutes(hm) + Number(delta || 0) * 60) % 1440) + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  };
  const regionToken = (u) => {
    const p = (u && u.profile) || {};
    if (p.province && p.city) return `${p.province}|${p.city}`;
    return p.province || p.city || '';
  };
  const regionText = (token) => String(token || '').split('|').filter(Boolean).join(' · ');
  const activeRules = (rules, type) => rules.filter((r) => r.status === 'active' && (!type || r.punch_type === type));

  function tip(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    const el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:22px;transform:translateX(-50%);z-index:99999;padding:9px 14px;border-radius:8px;font-size:12px;color:' + (kind === 'err' ? '#fff' : '#153b22') + ';background:' + (kind === 'err' ? '#b3261e' : '#e4f7ea') + ';box-shadow:0 6px 22px rgba(0,0,0,.18)';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  function rerender() {
    if (typeof window.renderApp === 'function') window.renderApp();
    else if (typeof renderApp === 'function') renderApp();
  }
  function pageHeadSafe(title, desc, actions) {
    if (typeof pageHead === 'function') return pageHead(title, desc, actions || '');
    return `<div class="topbar"><div><h2 style="font-size:20px">${sEsc(title)}</h2><div class="desc">${sEsc(desc || '')}</div></div><div class="actions">${actions || ''}</div></div>`;
  }
  function apiSafe(path, opts) { return window.api(path, opts); }

  function regionsOf(users) {
    const map = new Map();
    users.forEach((u) => {
      const token = regionToken(u);
      if (!token) return;
      map.set(token, (map.get(token) || 0) + 1);
    });
    return [...map.entries()].map(([token, count]) => ({ token, count })).sort((a, b) => a.token.localeCompare(b.token, 'zh'));
  }
  function regionMatches(token, list) {
    if (!list.length) return true;
    const p = String(token || '').split('|');
    return list.some((x) => x === token || x === p[0] || x === p[1]);
  }
  function ruleMatchesUser(rule, u) {
    const roles = Array.isArray(rule.applicable_roles) ? rule.applicable_roles : [];
    const regs = Array.isArray(rule.applicable_regions) ? rule.applicable_regions : [];
    return (!roles.length || roles.includes(u.role)) && regionMatches(regionToken(u), regs);
  }
  function ruleMatchCount(rule, users) { return users.filter((u) => ruleMatchesUser(rule, u)).length; }

  /* ============================================================ 考勤设置 */
  const ruleMembers = (rule) => (Array.isArray(rule && rule.members) ? rule.members : []);
  const memberAvatar = (m) => `<span class="att-avatar">${m.avatar ? `<img src="${sEsc(m.avatar)}" alt="" />` : sEsc((m.full_name || '·').slice(0, 1))}</span>`;
  const ruleCenterName = (r) => r.center_name || `${num(r.center_lat).toFixed(5)}, ${num(r.center_lng).toFixed(5)}`;
  const ruleCenterAddress = (r) => r.center_address || `${num(r.center_lat).toFixed(5)}, ${num(r.center_lng).toFixed(5)}`;
  const ruleNormalText = (r) => {
    const normalStart = round5(r.punch_start_time) || (r.punch_type === 'check_in' ? '06:00' : '17:30');
    const normalEnd = round5(r.punch_end_time) || (r.punch_type === 'check_in' ? '09:00' : '23:55');
    return `${normalStart} — ${normalEnd}`;
  };
  const ruleExceptionText = (r) => {
    if (r.punch_type === 'check_in') {
      const lateEnd = round5(r.late_end_time);
      return lateEnd ? `迟到至 ${lateEnd}` : '';
    }
    const earlyStart = round5(r.early_start_time);
    return earlyStart ? `早退 ${earlyStart} 起` : '';
  };
  const ruleTimeText = (r) => {
    const normal = ruleNormalText(r);
    const exception = ruleExceptionText(r);
    return exception ? `${normal} · ${exception}` : normal;
  };
  const askConfirm = (opts) => (typeof window.confirmDialog === 'function'
    ? window.confirmDialog(opts)
    : Promise.resolve(window.confirm(String(opts.message || '').replace(/<[^>]+>/g, ''))));

  function memberPreview(rule) {
    const members = ruleMembers(rule);
    if (!members.length) return '<span class="settings-sub">未配置成员</span>';
    const names = members.slice(0, 3).map((m) => m.full_name).filter(Boolean).join('、');
    return `<div class="att-group-preview">
      <div class="att-group-avatars">${members.slice(0, 5).map(memberAvatar).join('')}</div>
      <div><div class="settings-name" style="font-size:11px">${members.length} 人</div><div class="settings-sub">${sEsc(names)}${members.length > 3 ? ' 等' : ''}</div></div>
    </div>`;
  }

  /* ============================================================ 考勤设置 */
  async function renderAttendanceSettings(root) {
    root.innerHTML = pageHeadSafe('考勤设置', '输入地址定位打卡中心 · 以打卡组管理成员');
    const body = document.createElement('div');
    body.className = 'page-body settings-page';
    root.appendChild(body);
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    let rules = [];
    let users = [];
    try {
      const [r, u] = await Promise.all([
        apiSafe('/attendance/rules'),
        apiSafe('/oa-users'),
      ]);
      rules = r.data || [];
      users = u.data || [];
    } catch (err) {
      body.innerHTML = `<div class="card"><div class="empty">${sEsc(err.message)}</div></div>`;
      return;
    }
    S.attUsers = users;
    S.attRules = rules;
    renderAttBody(body, rules, users);
  }

  function renderAttBody(body, rules, users) {
    const filterRows = rules.filter((r) => S.attFilter === 'all' || r.punch_type === S.attFilter);
    body.innerHTML = `
      <div id="attRulesHost"></div>`;

    const attHost = body.querySelector('#attRulesHost');
    if (attHost) {
      window.DataTable.mount(attHost, {
        title: '打卡组',
        subtitle: '组内成员通过搜索勾选；每个账号只能加入一个上班组和一个下班组',
        columns: [
          { key: 'name', label: '打卡组名称', sortable: true, width: '170px', render: (r) => `<div class="settings-name">${sEsc(r.name)}</div><div class="settings-sub">ID ${sEsc(String(r.id).slice(0, 8))}</div>` },
          { key: 'punch_type', label: '类型', width: '64px', render: (r) => `<span class="settings-badge ${r.punch_type === 'check_in' ? 'in' : 'out'}">${r.punch_type === 'check_in' ? '上班' : '下班'}</span>` },
          { key: 'center_name', label: '打卡中心', width: '230px', render: (r) => `<div>${sEsc(ruleCenterName(r))}</div><div class="settings-sub">${sEsc(ruleCenterAddress(r))}</div>` },
          { key: 'radius_meters', label: '半径', sortable: true, width: '84px', sortValue: (r) => num(r.radius_meters), render: (r) => `<div>${num(r.radius_meters)} 米</div><div class="settings-sub">圆形范围</div>` },
          { key: 'punch_start_time', label: '时间设置', width: '150px', render: (r) => `<div>${ruleNormalText(r)}</div><div class="settings-sub">${sEsc(ruleExceptionText(r) || (r.punch_type === 'check_in' ? '正常时段内可上班打卡' : '正常时段内可下班打卡'))}</div>` },
          { key: 'members', label: '组内成员', width: '150px', render: (r) => memberPreview(r) },
          { key: 'status', label: '状态', width: '64px', render: (r) => `<span class="settings-badge ${r.status === 'active' ? 'active' : 'inactive'}">${r.status === 'active' ? '启用' : '停用'}</span>` },
        ],
        filters: [{
          key: 'punch_type', allLabel: '全部类型',
          options: [{ value: 'check_in', label: '上班' }, { value: 'check_out', label: '下班' }],
          value: S.attFilter && S.attFilter !== 'all' ? S.attFilter : '',
        }],
        search: { placeholder: '搜索打卡组 / 地址 / 成员', keys: ['name', 'center_name', 'center_address'] },
        rows: rules,
        countText: (n) => `共 ${n} 个打卡组`,
        emptyText: '暂无打卡组，点击右上角新建',
        actions: [
          { label: '新建打卡组', onClick: () => openRuleModal(null, 'create') },
        ],
        rowActions: [
          { key: 'view', icon: 'info', title: '查看打卡组详情', onClick: (r) => openRuleModal(r, 'view') },
          {
            key: 'toggle', icon: (r) => (r.status === 'active' ? 'ban' : 'play'), title: (r) => (r.status === 'active' ? '停用打卡组' : '启用打卡组'),
            onClick: async (r) => {
              const ok = await askConfirm({
                title: r.status === 'active' ? '停用打卡组' : '启用打卡组',
                message: r.status === 'active'
                  ? `停用「${sEsc(r.name)}」将清空该组成员，组内人员可重新加入其他打卡组。确认停用？`
                  : `确认启用「${sEsc(r.name)}」？启用后请编辑该组并选择成员。`,
                okText: r.status === 'active' ? '确认停用' : '确认启用',
                danger: r.status === 'active',
              });
              if (!ok) return;
              try {
                if (r.status === 'active') await apiSafe('/attendance/rules/' + r.id, { method: 'DELETE' });
                else await apiSafe('/attendance/rules/' + r.id, { method: 'PATCH', body: { status: 'active' } });
                rerender();
              } catch (e) { tip(e.message, 'err'); }
            },
          },
        ],
        pageSize: 10,
        afterRender: (h, ctx) => {
          S.attFilter = ctx.state.filters.punch_type || 'all';
          if (window.applyTableColumnAlign) window.applyTableColumnAlign();
        },
        onReset: (ctx) => { S.attFilter = 'all'; ctx.state.filters.punch_type = ''; },
      });
    }

    body.querySelectorAll('[data-rule-view]').forEach((b) => b.onclick = () => openRuleModal(rules.find((r) => r.id === b.dataset.ruleView), 'view'));
    body.querySelectorAll('[data-rule-edit]').forEach((b) => b.onclick = () => openRuleModal(rules.find((r) => r.id === b.dataset.ruleEdit), 'edit'));    body.querySelectorAll('[data-rule-toggle]').forEach((b) => b.onclick = async () => {
      const r = rules.find((x) => x.id === b.dataset.ruleToggle);
      if (!r) return;
      const ok = await askConfirm({
        title: r.status === 'active' ? '停用打卡组' : '启用打卡组',
        message: r.status === 'active'
          ? `停用「${sEsc(r.name)}」将清空该组成员，组内人员可重新加入其他打卡组。确认停用？`
          : `确认启用「${sEsc(r.name)}」？启用后请编辑该组并选择成员。`,
        okText: r.status === 'active' ? '确认停用' : '确认启用',
        danger: r.status === 'active',
      });
      if (!ok) return;
      try {
        if (r.status === 'active') await apiSafe('/attendance/rules/' + r.id, { method: 'DELETE' });
        else await apiSafe('/attendance/rules/' + r.id, { method: 'PATCH', body: { status: 'active' } });
        rerender();
      } catch (e) { tip(e.message, 'err'); }
    });
  }

  /* 打卡组弹窗 */
  function openRuleModal(rule, mode, forcedType) {
    const users = S.attUsers || [];
    const allRules = S.attRules || [];
    const d = rule || {};
    const type = forcedType || d.punch_type || 'check_in';
    const isView = mode === 'view';
    const selectedIds = new Set(ruleMembers(d).map((m) => m.user_id));
    const roleOrder = roleKeys();
    const orderOf = (r) => { const i = roleOrder.indexOf(r); return i < 0 ? 99 : i; };
    const sortedUsers = [...users].sort((a, b) => orderOf(a.role) - orderOf(b.role) || String(a.full_name || '').localeCompare(String(b.full_name || ''), 'zh'));
    const typeLabel = type === 'check_in' ? '上班' : '下班';
    const rawLat = Number(d.center_lat ?? 31.170482), rawLng = Number(d.center_lng ?? 121.474359);
    const startCenter = {
      lat: Number.isFinite(rawLat) ? rawLat : 31.170482,
      lng: Number.isFinite(rawLng) ? rawLng : 121.474359,
      name: d.center_name || '',
      address: d.center_address || '',
    };
    const currentRadius = [100, 200, 500, 1000].includes(Number(d.radius_meters)) ? Number(d.radius_meters) : 500;
    const currentRuleId = d.id || '';
    const selectedMemberRows = sortedUsers.filter((u) => selectedIds.has(u.id));
    const chips = (list) => list.length
      ? list.map((m) => `<span class="att-member-chip">${memberAvatar({ avatar: (m.profile || {}).avatar || m.avatar, full_name: m.full_name })}<b>${sEsc(m.full_name)}</b></span>`).join('')
      : '<span class="placeholder">点击选择组内成员</span>';

    /* 可选成员：测试模式下停用账号不进入选择列表，超级管理员可加入打卡组 */
    const pickable = (u) => u.status === 'active';

    const memberGroupHtml = roleOrder.map((role) => {
      const rows = sortedUsers.filter((u) => u.role === role && pickable(u));
      if (!rows.length) return '';
      return `<div class="att-member-group" data-role="${sEsc(role)}">
        <div class="att-member-group-title"><span>${sEsc(roleLabel(role))}</span><span>${rows.length} 人</span></div>
        ${rows.map((u) => {
          const p = u.profile || {};
          const city = [p.province, p.city].filter(Boolean).join(' · ');
          const search = `${u.full_name || ''} ${u.username || ''} ${roleLabel(u.role)} ${city}`.toLowerCase();
          return `<label class="att-member-row" data-search="${sEsc(search)}">
            <input type="checkbox" class="srMember" value="${sEsc(u.id)}" ${selectedIds.has(u.id) ? 'checked' : ''} ${isView ? 'disabled' : ''} />
            ${memberAvatar({ avatar: p.avatar, full_name: u.full_name })}
            <span class="who"><b>${sEsc(u.full_name)}</b><small>@${sEsc(u.username || '')}</small></span>
            <span class="tags">${city ? `<span class="att-member-tag">${sEsc(city)}</span>` : ''}${u.status !== 'active' ? '<span class="att-member-tag off">停用</span>' : ''}</span>
          </label>`;
        }).join('')}
      </div>`;
    }).join('');

    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal settings-modal" style="max-width:780px!important">
      ${rule && mode !== 'create'
        ? window.DetailModalKit.titleRow('打卡组详情', { editLabel: '编辑打卡组' })
        : `<h3 class="dm-head"><span class="dm-title">新建打卡组</span><button type="button" class="dm-pen" id="srTitleSave" title="保存" aria-label="保存"></button></h3>`}
      <div class="settings-modal-head-note">输入打卡中心地址后确认定位，地图会自动移到该地点；半径内的位置才能打卡。组内成员通过搜索勾选，每个账号只能加入一个上班组和一个下班组，冲突时确认后自动迁移。</div>
      <div id="ruleFormBody">
        <div class="settings-section-title">基本信息</div>
        <div class="settings-grid three">
          <div class="settings-field full"><label>打卡组名称</label><input id="srName" value="${sEsc(d.name || `上海SK大厦 · ${typeLabel}打卡组`)}" ${isView ? 'disabled' : ''} /></div>
          <div class="settings-field"><label>打卡类型</label><select id="srType" ${isView || mode === 'edit' ? 'disabled' : ''}><option value="check_in" ${type === 'check_in' ? 'selected' : ''}>上班打卡</option><option value="check_out" ${type === 'check_out' ? 'selected' : ''}>下班打卡</option></select></div>
          <div class="settings-field"><label>状态</label><select id="srStatus" ${isView ? 'disabled' : ''}><option value="active" ${(d.status || 'active') === 'active' ? 'selected' : ''}>启用</option><option value="inactive" ${d.status === 'inactive' ? 'selected' : ''}>停用</option></select></div>
          <div class="settings-field"><label>&nbsp;</label><div class="hint" style="font-size:10.5px;color:#8b98ab;line-height:1.6">停用后清空成员，<br>可重新启用再配置</div></div>
        </div>

        <div class="settings-section-title">打卡中心与范围</div>
        <div class="settings-field full">
          <label>打卡中心地址</label>
          <div class="att-addr-row">
            <input id="srAddress" value="${sEsc(startCenter.address || startCenter.name)}" placeholder="输入地址或地点名称，如：上海市浦东新区友诚路149号" autocomplete="off" ${isView ? 'disabled' : ''} />
            <button type="button" class="btn subtle" id="srLocate" ${isView ? 'disabled' : ''}>确认定位</button>
          </div>
          <div class="att-addr-hint" id="srAddrHint">${isView ? '' : '输入地址后点「确认定位」，地图自动移动到该地点'}</div>
          <div class="att-addr-cands" id="srCands"></div>
        </div>
        <div class="att-rule-map" id="srMap"></div>
        <div class="att-map-hint"><span id="srCoordText">${startCenter.lat.toFixed(6)}, ${startCenter.lng.toFixed(6)}</span><span>浅色圆为可打卡范围</span></div>
        <div class="settings-grid" style="margin-top:10px">
          <div class="settings-field"><label>打卡半径</label><div class="att-radius-select" id="srRadiusGroup">
            ${[100, 200, 500, 1000].map((r) => `<label><input type="radio" name="srRadius" value="${r}" ${r === currentRadius ? 'checked' : ''} ${isView ? 'disabled' : ''} />${r} 米</label>`).join('')}
          </div></div>
          <div class="settings-field"><label>中心坐标</label><div class="settings-grid" style="grid-template-columns:1fr 1fr;gap:6px">
            <input id="srLat" value="${startCenter.lat.toFixed(6)}" readonly />
            <input id="srLng" value="${startCenter.lng.toFixed(6)}" readonly />
          </div></div>
        </div>
        <div class="att-center-summary" id="srCenterSummary"><b>${sEsc(startCenter.name || '未命名打卡中心')}</b><span>${sEsc(startCenter.address || '未解析地址')}</span><span class="badge">半径 ${currentRadius} 米</span></div>

        <div class="settings-section-title">时间设置</div>
        <div id="srTimeWrap"></div>

        <div class="settings-section-title">组内成员</div>
        <div class="att-member-picker" id="srMemberPicker">
          <div class="att-member-trigger" id="srMemberTrigger">${chips(selectedMemberRows.filter(pickable))}<span class="arrow">▾</span></div>
          <div class="att-member-panel" id="srMemberPanel">
            <div class="att-member-search"><input id="srMemberSearch" placeholder="搜索姓名、账号或身份…" autocomplete="off" /></div>
            <div class="att-member-list" id="srMemberList">${memberGroupHtml || '<div class="att-member-empty">暂无可选账号</div>'}</div>
            <div class="att-member-foot"><span id="srMemberFoot">已选 ${selectedMemberRows.filter(pickable).length} 人</span><span>可多选，按身份分组</span></div>
          </div>
        </div>
        <div class="settings-count-line"><span>组内成员</span><span><b id="srCount">${selectedMemberRows.filter(pickable).length}</b> 人</span></div>
      </div>
      <div class="err" id="srErr"></div>
      ${mode === 'create' ? `<div class="form-actions" style="margin-top:14px">
        <button class="btn subtle" id="srCancel">取消</button>
      </div>` : ''}
    </div>`;
    document.body.appendChild(mask);
    const q = (sel) => mask.querySelector(sel);
    const headEl = q('h3.dm-head');
    if (headEl) headEl.classList.add('dm-actions-near');
    const qa = (sel) => [...mask.querySelectorAll(sel)];
    const selectedCheckboxes = () => qa('.srMember').filter((c) => c.checked);
    const titleSaveBtn = q('#srTitleSave');
    if (titleSaveBtn) {
      if (window.decorateGlobalActionElement) window.decorateGlobalActionElement(titleSaveBtn, 'save', { mode: 'icon', label: '保存' });
      titleSaveBtn.onclick = () => saveRule();
    }

    const syncTime = () => {
      const t = q('#srType').value;
      const isIn = t === 'check_in';
      if (mode === 'create' && !d.name) {
        const nameEl = q('#srName');
        if (nameEl && !nameEl.dataset.touched) nameEl.value = `上海SK大厦 · ${isIn ? '上班' : '下班'}打卡组`;
      }
      const shift = (hm, delta) => {
        const total = Math.max(0, Math.min(1435, toMinutes(hm) + Number(delta || 0)));
        return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
      };
      const defStart = isIn
        ? (round5(d.punch_start_time) || (round5(d.work_deadline_time) ? round5(addHours(round5(d.work_deadline_time), -(d.work_start_before_hours || 3))) : '06:00'))
        : (round5(d.punch_start_time) || round5(d.off_work_start_time) || '17:30');
      const defEnd = isIn
        ? (round5(d.punch_end_time) || round5(d.work_deadline_time) || '09:00')
        : (round5(d.punch_end_time) || round5(d.off_work_end_time) || '23:55');
      const exceptionHtml = isIn
        ? `<div class="settings-field full" style="margin-top:2px">
            <label>迟到打卡时间范围</label>
            <div class="settings-grid" style="grid-template-columns:1fr 1fr">
              <input id="srLateStart" type="time" step="300" min="00:00" max="23:55" value="${round5(d.late_start_time) || defEnd}" readonly style="background:#f6f8fb;color:#6b7a90" ${isView ? 'disabled' : ''} />
              <input id="srLateEnd" type="time" step="300" min="00:00" max="23:55" value="${round5(d.late_end_time) || shift(defEnd, 180)}" ${isView ? 'disabled' : ''} />
            </div>
            <div class="hint" style="font-size:10.5px;color:#8b98ab;margin-top:5px">正常时段结束后进入迟到时段；超过迟到结束时间不可打卡。精确到 5 分钟。</div>
          </div>`
        : `<div class="settings-field full" style="margin-top:2px">
            <label>早退打卡时间范围</label>
            <div class="settings-grid" style="grid-template-columns:1fr 1fr">
              <input id="srEarlyStart" type="time" step="300" min="00:00" max="23:55" value="${round5(d.early_start_time) || shift(defStart, -180)}" ${isView ? 'disabled' : ''} />
              <input id="srEarlyEnd" type="time" step="300" min="00:00" max="23:55" value="${round5(d.early_end_time) || defStart}" readonly style="background:#f6f8fb;color:#6b7a90" ${isView ? 'disabled' : ''} />
            </div>
            <div class="hint" style="font-size:10.5px;color:#8b98ab;margin-top:5px">正常时段开始前进入早退时段；早于早退开始时间不可打卡。精确到 5 分钟。</div>
          </div>`;
      q('#srTimeWrap').innerHTML = `<div class="settings-grid" style="grid-template-columns:1fr 1fr">
        <div class="settings-field"><label>正常打卡开始时间</label><input id="srStart" type="time" step="300" min="00:00" max="23:55" value="${defStart}" ${isView ? 'disabled' : ''} /></div>
        <div class="settings-field"><label>正常打卡结束时间</label><input id="srEnd" type="time" step="300" min="00:00" max="23:55" value="${defEnd}" ${isView ? 'disabled' : ''} /></div>
        ${exceptionHtml}
      </div>`;
      const startEl = q('#srStart');
      const endEl = q('#srEnd');
      const syncExceptionEdges = () => {
        if (q('#srLateStart')) q('#srLateStart').value = round5(endEl.value);
        if (q('#srEarlyEnd')) q('#srEarlyEnd').value = round5(startEl.value);
      };
      startEl.addEventListener('change', syncExceptionEdges);
      endEl.addEventListener('change', syncExceptionEdges);
    };
    const nameInput = q('#srName');
    if (nameInput) nameInput.addEventListener('input', () => { nameInput.dataset.touched = '1'; });
    syncTime();
    q('#srType').addEventListener('change', syncTime);

    let centerName = startCenter.name || '';
    let centerAddress = startCenter.address || '';
    let candidates = [];
    let located = Boolean(d.id) || Boolean(startCenter.address);
    const updateSummary = () => {
      const radius = Number((mask.querySelector('input[name="srRadius"]:checked') || {}).value || 500);
      q('#srCoordText').textContent = `${q('#srLat').value}, ${q('#srLng').value}`;
      q('#srCenterSummary').innerHTML = `<b>${sEsc(centerName || '未命名打卡中心')}</b><span>${sEsc(centerAddress || '未解析地址')}</span><span class="badge">半径 ${radius} 米</span>`;
    };
    const renderCandidates = () => {
      const box = q('#srCands');
      if (!box) return;
      if (candidates.length < 2) { box.innerHTML = ''; box.classList.remove('open'); return; }
      box.classList.add('open');
      box.innerHTML = candidates.map((c, i) => `<button type="button" class="att-cand" data-cand="${i}"><b>${sEsc(c.name)}</b><span>${sEsc(c.address || '')}</span></button>`).join('');
      [...box.querySelectorAll('[data-cand]')].forEach((b) => { b.onclick = () => applyCandidate(Number(b.dataset.cand)); });
    };
    const markCandidate = (idx) => {
      qa('[data-cand]').forEach((b) => b.classList.toggle('active', Number(b.dataset.cand) === idx));
    };
    let mapCtx = null;
    const applyCandidate = (idx) => {
      const c = candidates[idx];
      if (!c) return;
      centerName = c.name || centerName;
      centerAddress = c.address || centerAddress;
      q('#srLat').value = Number(c.lat).toFixed(6);
      q('#srLng').value = Number(c.lng).toFixed(6);
      if (mapCtx) mapCtx.setCenter({ lat: Number(c.lat), lng: Number(c.lng), name: centerName, address: centerAddress });
      located = true;
      markCandidate(idx);
      updateSummary();
    };
    if (window.AttendanceMap) {
      mapCtx = window.AttendanceMap.createRuleMap(q('#srMap'), {
        center: startCenter, radius: currentRadius, editable: true,
        onChange: (p) => {
          q('#srLat').value = Number(p.lat).toFixed(6);
          q('#srLng').value = Number(p.lng).toFixed(6);
          located = true;
          if (!viewMode) q('#srAddrHint').textContent = '已在地图上手动调整中心点，保存后按该坐标打卡';
          updateSummary();
        },
      });
    } else {
      q('#srMap').innerHTML = '<div class="att-map-fallback"><b>地图组件未加载</b><span>请刷新页面后重试</span></div>';
    }
    updateSummary();
    qa('input[name="srRadius"]').forEach((r) => r.addEventListener('change', () => { if (mapCtx) mapCtx.setRadius(Number(r.value)); updateSummary(); }));
    let viewMode = isView;
    {
      const locateByAddress = async () => {
        if (viewMode) return;
        const kw = q('#srAddress').value.trim();
        const hint = q('#srAddrHint');
        const btn = q('#srLocate');
        if (!kw) { hint.textContent = '请先输入地址或地点名称'; return; }
        hint.textContent = '定位中…';
        btn.disabled = true;
        try {
          const r = await apiSafe('/attendance/geocode?q=' + encodeURIComponent(kw));
          const list = (r && r.data) || [];
          if (!list.length) {
            candidates = [];
            renderCandidates();
            hint.textContent = '未找到该地址，请换更具体的名称（如“上海SK大厦”“广州市海珠区阅江中路688号”）';
            return;
          }
          candidates = list;
          renderCandidates();
          applyCandidate(0);
          hint.textContent = list.length > 1
            ? `已定位到「${list[0].name}」，共 ${list.length} 个匹配，可点选其他结果`
            : `已定位到「${list[0].name}」`;
        } catch (e) {
          hint.textContent = e.message || '地址解析失败，请稍后重试';
        } finally {
          btn.disabled = viewMode;
        }
      };
      q('#srLocate').onclick = locateByAddress;
      q('#srAddress').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); locateByAddress(); } });
      q('#srAddress').addEventListener('input', () => {
        if (candidates.length) { candidates = []; renderCandidates(); }
      });
    }

    /* 组内成员选择器 */
    {
      const picker = q('#srMemberPicker');
      const trigger = q('#srMemberTrigger');
      const panel = q('#srMemberPanel');
      const search = q('#srMemberSearch');
      const foot = q('#srMemberFoot');
      const countEl = q('#srCount');
      const checks = () => qa('.srMember');
      const userOf = (id) => sortedUsers.find((u) => u.id === id) || ruleMembers(d).find((m) => m.user_id === id) || { full_name: id };
      const refresh = () => {
        const ids = selectedCheckboxes();
        trigger.innerHTML = ids.length
          ? ids.map((c) => { const u = userOf(c.value); return `<span class="att-member-chip">${memberAvatar({ avatar: (u.profile || {}).avatar || u.avatar, full_name: u.full_name })}<b>${sEsc(u.full_name)}</b></span>`; }).join('') + '<span class="arrow">▾</span>'
          : '<span class="placeholder">点击选择组内成员</span><span class="arrow">▾</span>';
        foot.textContent = `已选 ${ids.length} 人`;
        countEl.textContent = ids.length;
        checks().forEach((c) => {
          const row = c.closest('.att-member-row');
          if (row) row.classList.toggle('picked', c.checked);
        });
      };
      let docHandler = null;
      const closePanel = () => {
        picker.classList.remove('open');
        if (docHandler) { document.removeEventListener('click', docHandler); docHandler = null; }
      };
      const placePanel = () => {
        const r = trigger.getBoundingClientRect();
        const width = Math.min(Math.max(r.width, 320), window.innerWidth - 24);
        panel.style.position = 'fixed';
        panel.style.width = width + 'px';
        panel.style.left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12)) + 'px';
        const below = window.innerHeight - r.bottom;
        if (below < 260 && r.top > 300) { panel.style.top = 'auto'; panel.style.bottom = (window.innerHeight - r.top + 5) + 'px'; }
        else { panel.style.top = (r.bottom + 5) + 'px'; panel.style.bottom = 'auto'; }
        panel.style.maxHeight = Math.min(360, window.innerHeight - 30) + 'px';
      };
      const openPanel = () => {
        picker.classList.add('open');
        placePanel();
        search.focus();
        docHandler = (e) => { if (!picker.contains(e.target)) closePanel(); };
        setTimeout(() => document.addEventListener('click', docHandler), 0);
      };
      trigger.onclick = (e) => { e.stopPropagation(); if (viewMode) return; if (picker.classList.contains('open')) closePanel(); else openPanel(); };
      const onScroll = (e) => {
        if (!picker.classList.contains('open')) return;
        const t = e.target;
        // 下拉自身（列表 / 面板内部）的滚动、拖拽滚动条不关闭面板
        if (t && t.nodeType === 1 && (panel === t || panel.contains(t))) return;
        // 面板是 fixed 定位，页面或弹窗滚动时只需重新贴靠触发器
        placePanel();
      };
      window.addEventListener('scroll', onScroll, true);
      mask.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });
      search.oninput = () => {
        const kw = search.value.trim().toLowerCase();
        qa('.att-member-group').forEach((g) => {
          let visible = 0;
          g.querySelectorAll('.att-member-row').forEach((row) => {
            const hit = !kw || (row.dataset.search || '').includes(kw);
            row.style.display = hit ? '' : 'none';
            if (hit) visible += 1;
          });
          g.style.display = visible ? '' : 'none';
        });
      };
      const conflictFor = (uid) => allRules.find((r) => r.id !== currentRuleId && r.punch_type === q('#srType').value && r.status === 'active' && ruleMembers(r).some((m) => m.user_id === uid));
      checks().forEach((cb) => cb.addEventListener('change', async () => {
        if (!cb.checked) { refresh(); return; }
        const oldRule = conflictFor(cb.value);
        if (!oldRule) { refresh(); return; }
        const u = userOf(cb.value);
        cb.disabled = true;
        const ok = await askConfirm({
          title: '迁移打卡组',
          message: `<b>${sEsc(u.full_name)}</b>已在「${sEsc(oldRule.name)}」（${sEsc(ruleTimeText(oldRule))}，${sEsc(ruleCenterName(oldRule) + (oldRule.center_address ? ' · ' + oldRule.center_address : ''))}），是否迁移到当前打卡组「${sEsc(q('#srName').value.trim() || '当前打卡组')}」？`,
          okText: '确认迁移',
          cancelText: '取消',
        });
        cb.disabled = false;
        if (!ok) { cb.checked = false; refresh(); return; }
        oldRule.members = ruleMembers(oldRule).filter((m) => m.user_id !== cb.value);
        oldRule.member_count = oldRule.members.length;
        refresh();
      }));
      refresh();
    }

    const close = () => { if (mapCtx) mapCtx.destroy(); mask.remove(); };
    if (q('#srCancel')) q('#srCancel').onclick = close;

    const applyView = (ro) => {
      viewMode = ro;
      mask.querySelectorAll('input, select, textarea').forEach((el) => {
        if (el.id === 'srLat' || el.id === 'srLng') return;
        el.disabled = ro;
      });
      const typeSel = q('#srType');
      if (typeSel && !ro) typeSel.disabled = Boolean(d.id);
      const locate = q('#srLocate');
      if (locate) locate.disabled = ro;
      const modalEl = mask.querySelector('.modal');
      if (modalEl) modalEl.classList.toggle('att-view', ro);
      if (ro) {
        const picker = q('#srMemberPicker');
        if (picker) picker.classList.remove('open');
        const hint = q('#srAddrHint');
        if (hint) hint.textContent = '';
      } else {
        const hint = q('#srAddrHint');
        if (hint) hint.textContent = '输入地址后点「确认定位」，地图自动移动到该地点';
      }
    };

    const saveRule = async () => {
      const err = q('#srErr');
      err.textContent = '';
      const name = q('#srName').value.trim();
      if (!name) { err.textContent = '请填写打卡组名称'; return false; }
      const lat = Number(q('#srLat').value), lng = Number(q('#srLng').value);
      const addrText = q('#srAddress').value.trim();
      if (!located) { err.textContent = '请先输入打卡中心地址并点「确认定位」'; return false; }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) { err.textContent = '请先输入地址并确认定位打卡中心'; return false; }
      if (!centerAddress && !addrText) { err.textContent = '请先输入打卡中心地址并确认定位'; return false; }
      const t = q('#srType').value;
      const members = selectedCheckboxes().map((c) => c.value);
      if (!members.length && q('#srStatus').value === 'active') { err.textContent = '请至少选择一名组内成员，或将该组设为停用'; return false; }
      const radius = Number((mask.querySelector('input[name="srRadius"]:checked') || {}).value || 500);
      const windowStart = round5(q('#srStart').value) || (t === 'check_in' ? '06:00' : '17:30');
      const windowEnd = round5(q('#srEnd').value) || (t === 'check_in' ? '09:00' : '23:55');
      if (windowStart >= windowEnd) { err.textContent = '正常打卡结束时间需晚于开始时间'; return false; }
      let lateStart = null, lateEnd = null, earlyStart = null, earlyEnd = null;
      if (t === 'check_in') {
        lateStart = windowEnd;
        lateEnd = round5(q('#srLateEnd').value) || '';
        if (!lateEnd) { err.textContent = '请设置迟到打卡结束时间'; return false; }
        if (lateEnd <= lateStart) { err.textContent = '迟到打卡结束时间需晚于开始时间'; return false; }
      } else {
        earlyStart = round5(q('#srEarlyStart').value) || '';
        earlyEnd = windowStart;
        if (!earlyStart) { err.textContent = '请设置早退打卡开始时间'; return false; }
        if (earlyStart >= earlyEnd) { err.textContent = '早退打卡结束时间需晚于开始时间'; return false; }
      }
      const payload = {
        name,
        punch_type: t,
        center_lat: lat,
        center_lng: lng,
        center_name: centerName || addrText || null,
        center_address: centerAddress || addrText || null,
        radius_meters: radius,
        member_ids: members,
        status: q('#srStatus').value,
        punch_start_time: windowStart,
        punch_end_time: windowEnd,
        late_start_time: t === 'check_in' ? lateStart : null,
        late_end_time: t === 'check_in' ? lateEnd : null,
        early_start_time: t === 'check_out' ? earlyStart : null,
        early_end_time: t === 'check_out' ? earlyEnd : null,
        work_deadline_time: t === 'check_in' ? windowEnd : null,
        work_start_before_hours: t === 'check_in' ? Math.max(0, Math.round((toMinutes(windowEnd) - toMinutes(windowStart)) / 60)) : null,
        off_work_start_time: t === 'check_out' ? windowStart : null,
        off_work_end_time: t === 'check_out' ? windowEnd : null,
      };
      try {
        if (rule) await apiSafe('/attendance/rules/' + rule.id, { method: 'PATCH', body: payload });
        else await apiSafe('/attendance/rules', { method: 'POST', body: payload });
        if (!rule) { close(); tip('打卡组已保存'); rerender(); return true; }
        if (rule) {
          rule.name = name;
          rule.center_lat = lat;
          rule.center_lng = lng;
          rule.radius_meters = radius;
          rule.member_count = members.length;
        }
        tip('打卡组已保存');
        rerender();
        return true;
      } catch (e) { err.textContent = e.message; return false; }
    };

    if (q('#srSave')) q('#srSave').onclick = saveRule;

    if (rule && mode !== 'create') {
      window.DetailModalKit.bind(mask, {
        viewTitle: '打卡组详情',
        editTitle: '编辑打卡组',
        editLabel: '编辑打卡组',
        saveMode: 'icon',
        startEditing: mode === 'edit',
        onMode: (editing) => applyView(!editing),
        onSave: saveRule,
        onClose: close,
      });
    } else {
      applyView(false);
    }
  }

  /* ============================================================ 结算设置 */
  async function renderExpenseSettings(root) {
    root.innerHTML = pageHeadSafe('结算设置', '');
    const role = state.user && state.user.role;
    const canEntity = role === 'super_admin' || role === 'hr_admin';
    const canSettlement = role === 'super_admin' || role === 'hr_admin' || role === 'finance_cashier'
      || Boolean(state.user && state.user.permissions && state.user.permissions['travel.settlement.view']);
    if (!canEntity && !canSettlement) {
      const box = document.createElement('div');
      box.className = 'page-body';
      box.innerHTML = '<div class="card"><div class="empty">无查看权限</div></div>';
      root.appendChild(box);
      return;
    }

    let active = state.expenseSettingsTab === 'settlement' ? 'settlement' : 'entity';
    if (active === 'entity' && !canEntity) active = 'settlement';
    if (active === 'settlement' && !canSettlement) active = 'entity';
    state.expenseSettingsTab = active;

    const tabBar = document.createElement('div');
    tabBar.className = 'page-tabs';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', '结算设置分类');
    tabBar.innerHTML = `
      ${canEntity ? `<button class="page-tab ${active === 'entity' ? 'active' : ''}" type="button" role="tab" aria-selected="${active === 'entity'}" data-exp-tab="entity">报销主体设置</button>` : ''}
      ${canSettlement ? `<button class="page-tab ${active === 'settlement' ? 'active' : ''}" type="button" role="tab" aria-selected="${active === 'settlement'}" data-exp-tab="settlement">公对公结算设置</button>` : ''}`;
    root.appendChild(tabBar);

    const body = document.createElement('div');
    body.className = 'page-body settings-page';
    root.appendChild(body);
    tabBar.querySelectorAll('[data-exp-tab]').forEach((btn) => btn.addEventListener('click', () => {
      state.expenseSettingsTab = btn.dataset.expTab;
      renderExpenseSettings(root);
    }));

    if (active === 'settlement') {
      if (typeof window.pageSettlement === 'function') {
        await window.pageSettlement(body, { embedded: true, refresh: () => renderExpenseSettings(root) });
      } else {
        body.innerHTML = '<div class="card"><div class="empty">结算设置正在加载，请刷新后重试。</div></div>';
      }
      return;
    }

    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    let entities = [];
    try {
      const d = await apiSafe('/company-entities?all=1');
      entities = d.data || [];
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${sEsc(e.message)}</div></div>`;
      return;
    }
    renderExpenseBody(body, entities, root);
  }

  function invoiceText(e) {
    const lines = [
      `公司名称：${e.name || ''}`,
      e.tax_no ? `纳税人识别号：${e.tax_no}` : '',
      e.invoice_address ? `地址：${e.invoice_address}` : '',
      e.invoice_phone ? `电话：${e.invoice_phone}` : '',
      e.bank_name ? `开户银行：${e.bank_name}` : '',
      e.bank_account ? `银行账号：${e.bank_account}` : '',
      e.invoice_type ? `发票类型：${e.invoice_type}` : '',
      e.invoice_email ? `接收邮箱：${e.invoice_email}` : '',
      e.invoice_note ? `备注：${e.invoice_note}` : '',
    ].filter(Boolean);
    return '【开票信息】\n' + lines.join('\n');
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  function renderExpenseBody(body, entities, root) {
    const activeCount = entities.filter((e) => e.status === 'active').length;
    body.innerHTML = `
      <div id="expEntitiesHost"></div>
      <div class="settings-foot-note">「复制开票信息」会按公司名称、税号、地址、电话、开户行、账号、发票类型和接收邮箱生成标准文本，可直接发给供应商或员工报销使用；员工报销时仅可选择启用主体。</div>`;
    const expHost = body.querySelector('#expEntitiesHost');
    if (expHost) {
      window.DataTable.mount(expHost, {
        title: '报销主体与开票信息',
        subtitle: `共 ${entities.length} 个 · 启用 ${activeCount} 个`,
        columns: [
          {
            key: 'name', label: '主体名称', sortable: true, width: '190px',
            render: (e) => `<div class="settings-name">${sEsc(e.name)}</div><div class="settings-sub" title="${sEsc((e.code ? '编码 ' + e.code + ' · ' : '') + (e.invoice_address || '未填写注册地址'))}">${e.code ? `编码 ${sEsc(e.code)} · ` : ''}${sEsc(e.invoice_address || '未填写注册地址')}</div>`,
          },
          {
            key: 'tax_no', label: '开票信息', width: '220px',
            render: (e) => `<div class="exp-tax ${e.tax_no ? '' : 'is-missing'}">${sEsc(e.tax_no || '税号待补充')}</div><div class="settings-sub" title="${sEsc((e.bank_name || '开户行未填写') + (e.bank_account ? ' · ' + e.bank_account : ''))}">${sEsc(e.bank_name || '开户行未填写')}${e.bank_account ? ` · ${sEsc(e.bank_account)}` : ''}</div>`,
          },
          { key: 'invoice_type', label: '发票类型', width: '88px', render: (e) => `<span class="settings-badge exp-type" title="${sEsc(e.invoice_type || '未设置')}">${sEsc(e.invoice_type === '增值税专用发票' ? '专用发票' : e.invoice_type === '增值税普通发票' ? '普通发票' : e.invoice_type === '电子普通发票' ? '电子普票' : (e.invoice_type || '未设置'))}</span>` },
          { key: 'status', label: '状态', width: '56px', render: (e) => `<span class="settings-badge ${e.status === 'active' ? 'active' : 'inactive'}">${e.status === 'active' ? '启用' : '停用'}</span>` },
        ],
        filters: [{ key: 'status', allLabel: '全部状态', options: [{ value: 'active', label: '启用' }, { value: 'inactive', label: '停用' }] }],
        search: { placeholder: '搜索主体 / 税号 / 开户行', keys: ['name', 'code', 'tax_no', 'invoice_address', 'bank_name', 'bank_account'] },
        rows: entities,
        countText: (n) => `共 ${n} 个报销主体`,
        emptyText: '暂无报销主体，点击右上角新建',
        actions: [{ label: '新建主体', onClick: () => openEntityModal(null, 'create') }],
        rowActions: [
          {
            key: 'copy', icon: 'copy', title: '复制开票信息',
            onClick: async (e) => {
              const ok = await copyText(invoiceText(e));
              if (ok) tip(e.tax_no ? '开票信息已复制' : '已复制，但税号尚未填写，请补充完整', e.tax_no ? '' : 'err');
              else tip('复制失败，请打开详情手动复制', 'err');
            },
          },
          { key: 'view', icon: 'info', title: '查看报销主体详情', onClick: (e) => openEntityModal(e, 'view') },
          {
            key: 'toggle', icon: (e) => (e.status === 'active' ? 'ban' : 'play'), title: (e) => (e.status === 'active' ? '停用报销主体' : '启用报销主体'),
            onClick: async (e) => {
              if (e.status === 'active' && !confirm(`确认停用「${e.name}」？停用后将不再出现在员工报销的主体选择中。`)) return;
              try { await apiSafe('/company-entities/' + e.id, { method: 'PATCH', body: { status: e.status === 'active' ? 'inactive' : 'active' } }); rerender(); } catch (err) { tip(err.message, 'err'); }
            },
          },
        ],
        pageSize: 10,
        afterRender: () => { if (window.applyTableColumnAlign) window.applyTableColumnAlign(); },
      });
    }
  }

  function openEntityModal(entity, mode) {
    const d = entity || {};
    const isView = mode === 'view';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal settings-modal invoice">
      ${mode === 'create' ? '<h3>新建报销主体</h3>' : window.DetailModalKit.titleRow('报销主体详情', { editLabel: '编辑报销主体' })}
      <div class="settings-modal-head-note">税号、地址、电话、开户行与账号将用于员工报销和供应商开票。保存后可在列表中一键复制完整开票信息。</div>
      <div class="settings-section-title">主体信息</div>
      <div class="settings-grid">
        <div class="settings-field"><label>主体名称（发票抬头）</label><input id="seName" value="${sEsc(d.name || '')}" ${isView ? 'disabled' : ''} placeholder="例如：上海投行投资有限公司" /></div>
        <div class="settings-field"><label>主体编码</label><input id="seCode" value="${sEsc(d.code || '')}" ${isView ? 'disabled' : ''} placeholder="内部编码，可选" /></div>
        <div class="settings-field"><label>纳税人识别号（税号）</label><input id="seTax" value="${sEsc(d.tax_no || '')}" ${isView ? 'disabled' : ''} placeholder="18 位统一社会信用代码" /></div>
        <div class="settings-field"><label>发票类型</label><select id="seType" ${isView ? 'disabled' : ''}><option value="增值税专用发票" ${(d.invoice_type || '增值税专用发票') === '增值税专用发票' ? 'selected' : ''}>增值税专用发票</option><option value="增值税普通发票" ${d.invoice_type === '增值税普通发票' ? 'selected' : ''}>增值税普通发票</option><option value="电子普通发票" ${d.invoice_type === '电子普通发票' ? 'selected' : ''}>电子普通发票</option></select></div>
        <div class="settings-field full"><label>注册地址</label><input id="seAddr" value="${sEsc(d.invoice_address || '')}" ${isView ? 'disabled' : ''} placeholder="营业执照注册地址" /></div>
        <div class="settings-field"><label>开票电话</label><input id="sePhone" value="${sEsc(d.invoice_phone || '')}" ${isView ? 'disabled' : ''} placeholder="区号-电话" /></div>
        <div class="settings-field"><label>接收邮箱</label><input id="seEmail" value="${sEsc(d.invoice_email || '')}" ${isView ? 'disabled' : ''} placeholder="finance@example.com" /></div>
        <div class="settings-field"><label>开户银行</label><input id="seBank" value="${sEsc(d.bank_name || '')}" ${isView ? 'disabled' : ''} placeholder="例如：招商银行上海分行" /></div>
        <div class="settings-field"><label>银行账号</label><input id="seAccount" value="${sEsc(d.bank_account || '')}" ${isView ? 'disabled' : ''} placeholder="对公账户" /></div>
        <div class="settings-field full"><label>开票备注</label><textarea id="seNote" ${isView ? 'disabled' : ''} placeholder="例如：开票前请联系财务确认">${sEsc(d.invoice_note || '')}</textarea></div>
        <div class="settings-field"><label>状态</label><select id="seStatus" ${isView ? 'disabled' : ''}><option value="active" ${(d.status || 'active') === 'active' ? 'selected' : ''}>启用</option><option value="inactive" ${d.status === 'inactive' ? 'selected' : ''}>停用</option></select></div>
      </div>
      <div class="invoice-preview">
        <div class="invoice-preview-head"><b>开票信息预览</b><button type="button" class="copy-btn" id="seCopy">一键复制</button></div>
        <pre id="sePreview"></pre>
      </div>
      <div class="err" id="seErr"></div>
      ${mode === 'create' ? `<div class="form-actions" style="margin-top:14px">
        <button class="btn subtle" id="seCancel">取消</button>
        <button class="btn" id="seSave">保存主体</button>
      </div>` : ''}
    </div>`;
    document.body.appendChild(mask);
    const q = (s) => mask.querySelector(s);
    if (window.decorateGlobalActionElement) window.decorateGlobalActionElement(q('#seCopy'), 'copy', { mode: 'text', label: '一键复制' });
    const current = () => ({
      name: q('#seName').value.trim(), code: q('#seCode').value.trim(), tax_no: q('#seTax').value.trim(),
      invoice_type: q('#seType').value, invoice_address: q('#seAddr').value.trim(), invoice_phone: q('#sePhone').value.trim(),
      invoice_email: q('#seEmail').value.trim(), bank_name: q('#seBank').value.trim(), bank_account: q('#seAccount').value.trim(),
      invoice_note: q('#seNote').value.trim(), status: q('#seStatus').value,
    });
    const refreshPreview = () => { q('#sePreview').textContent = invoiceText(current()); };
    ['#seName', '#seCode', '#seTax', '#seType', '#seAddr', '#sePhone', '#seEmail', '#seBank', '#seAccount', '#seNote', '#seStatus'].forEach((sel) => {
      const el = q(sel);
      if (el) el.addEventListener('input', refreshPreview);
      if (el) el.addEventListener('change', refreshPreview);
    });
    refreshPreview();
    const close = () => mask.remove();
    if (q('#seCancel')) q('#seCancel').onclick = close;
    q('#seCopy').onclick = async () => {
      const ok = await copyText(current() && invoiceText(current()));
      if (ok) tip('开票信息已复制'); else q('#seErr').textContent = '复制失败，请手动选择预览文本';
    };

    const applyView = (ro) => {
      mask.querySelectorAll('input, select, textarea').forEach((el) => { el.disabled = ro; });
    };

    const saveEntity = async () => {
      const err = q('#seErr');
      err.textContent = '';
      const b = current();
      if (!b.name) { err.textContent = '请填写主体名称'; return false; }
      if (!b.tax_no) { err.textContent = '请填写纳税人识别号（税号）'; return false; }
      if (b.tax_no && !/^[0-9A-Z]{15,20}$/.test(b.tax_no)) { err.textContent = '税号应为 15–20 位数字或大写字母'; return false; }
      if (b.invoice_email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.invoice_email)) { err.textContent = '接收邮箱格式不正确'; return false; }
      try {
        if (entity) await apiSafe('/company-entities/' + entity.id, { method: 'PATCH', body: b });
        else await apiSafe('/company-entities', { method: 'POST', body: b });
        tip('报销主体已保存');
        rerender();
        if (!entity) { close(); }
        return true;
      } catch (e) { err.textContent = e.message; return false; }
    };

    if (q('#seSave')) q('#seSave').onclick = saveEntity;

    if (entity) {
      window.DetailModalKit.bind(mask, {
        viewTitle: '报销主体详情',
        editTitle: '编辑报销主体',
        editLabel: '编辑报销主体',
        startEditing: mode === 'edit',
        onMode: (editing) => applyView(!editing),
        onSave: saveEntity,
        onClose: close,
      });
    } else {
      applyView(false);
    }
  }

  window.renderAttendanceSettings = renderAttendanceSettings;
  window.renderExpenseSettings = renderExpenseSettings;
})();
