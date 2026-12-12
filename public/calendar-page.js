/* 日程表 + 线上会议 独立页面脚本 */
(function () {
  const calEsc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const canMeet = (key) => !window.PermissionSettings || window.PermissionSettings.can(key);
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dateKeyOf = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : dayKey(d); };
  const fmtTime = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtDateTime = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}月${d.getDate()}日 ${fmtTime(v)}`; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const todayStr = () => dayKey(new Date());
  const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  /* '2026-12-09' → '12月9日 周三'；解析失败时原样返回，不抛错 */
  const dayDesc = (key) => {
    const p = String(key || '').split('-').map(Number);
    if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return String(key || '');
    const d = new Date(p[0], p[1] - 1, p[2]);
    return Number.isNaN(d.getTime()) ? String(key || '') : `${p[1]}月${p[2]}日 ${WEEK_CN[d.getDay()]}`;
  };
  const typeMeta = {
    schedule: { label: '日程', color: '#2f6fed' },
    meeting: { label: '线上会议', color: '#7c5cff' },
    leave: { label: '请假', color: '#e08c2b' },
    outside: { label: '外出', color: '#16a085' },
    trip: { label: '出差', color: '#d0a100' },
  };
  const statusText = { pending: '待审批', approved: '已通过', rejected: '已驳回', canceled: '已撤销' };
  const providerText = { tencent: '腾讯会议', feishu: '飞书会议', other: '其他会议', jitsi: '网页会议' };

  const S = window.__calendarState || (window.__calendarState = {
    cursor: new Date(),
    selected: todayStr(),
    events: [],
    monthKey: '',
    detailOpen: false,
    attendance: {},
    attendanceMonth: '',
  });

  function apiSafe(path, opts) {
    if (typeof window.api === 'function') return window.api(path, opts);
    return fetch('/api' + path, {
      method: (opts && opts.method) || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
    }).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || '请求失败');
      return j;
    });
  }

  function toast(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    const el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:24px;transform:translateX(-50%);z-index:9999;padding:9px 14px;border-radius:8px;font-size:12px;color:' + (kind === 'err' ? '#fff' : '#173b22') + ';background:' + (kind === 'err' ? '#b3261e' : '#e5f7eb') + ';box-shadow:0 5px 20px rgba(0,0,0,.15)';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function eventOverlapsDay(ev, day) {
    const s = new Date(ev.start_at);
    const e = new Date(ev.end_at);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return false;
    const ds = startOfDay(day).getTime();
    const de = addDays(startOfDay(day), 1).getTime();
    return s.getTime() < de && e.getTime() > ds;
  }

  function eventsOn(day) {
    return S.events.filter((ev) => eventOverlapsDay(ev, day)).sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
  }

  async function loadEvents() {
    const first = new Date(S.cursor.getFullYear(), S.cursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const gridStart = addDays(first, -offset - 1);
    const gridEnd = addDays(gridStart, 44);
    const d = await apiSafe(`/calendar/events?from=${encodeURIComponent(gridStart.toISOString())}&to=${encodeURIComponent(gridEnd.toISOString())}`);
    S.events = d.data || [];
  }

  async function loadAttendance() {
    const monthKey = `${S.cursor.getFullYear()}-${pad(S.cursor.getMonth() + 1)}`;
    S.attendance = {};
    S.attendanceMonth = monthKey;
    try {
      const d = await apiSafe(`/attendance/ledger?month=${monthKey}&mine=1`);
      (d.data || []).forEach((r) => {
        const key = String(r.punch_date || '').slice(0, 10) || dateKeyOf(r.punch_date);
        if (!key) return;
        const day = S.attendance[key] || (S.attendance[key] = {});
        day[r.punch_type === 'check_in' ? 'in' : 'out'] = r;
      });
    } catch {
      S.attendance = {};
    }
  }

  const attTimeText = (r) => {
    if (!r) return '';
    if (r.punch_time) return String(r.punch_time).slice(0, 5);
    return r.period_text || '';
  };
  const attStatusKey = (r) => {
    if (!r) return '';
    if (r.makeup_status === 'pending') return 'pending';
    if (r.status === 'late') return 'late';
    if (r.status === 'early_leave') return 'early';
    if (r.status === 'missing') return 'missing';
    return r.punch_type === 'check_in' ? 'in' : 'out';
  };
  function attDotTitle(r) {
    if (!r) return '';
    const side = r.punch_type === 'check_in' ? '上班' : '下班';
    const time = attTimeText(r);
    if (r.makeup_status === 'pending') {
      return `${side}${time ? ` ${time}` : ''}${r.status === 'missing' ? '缺卡' : ''} · 补卡审批中`;
    }
    if (r.status === 'late') {
      const mins = Number(r.late_minutes || 0);
      return `${side} ${time}${mins ? `（迟到 ${mins} 分钟）` : '（迟到）'} · 点击申请补卡`;
    }
    if (r.status === 'early_leave') {
      const mins = Number(r.early_leave_minutes || 0);
      return `${side} ${time}${mins ? `（早退 ${mins} 分钟）` : '（早退）'} · 点击申请补卡`;
    }
    if (r.status === 'missing') {
      return `${side}缺卡 · 点击申请补卡`;
    }
    return `${side} ${time}${r.status === 'makeup' ? '（补卡）' : ''}`;
  }

  function renderCalendarPage(root) {
    const monthPrefix = `${S.cursor.getFullYear()}-${pad(S.cursor.getMonth() + 1)}`;
    if (!String(S.selected || '').startsWith(monthPrefix)) {
      const now = new Date();
      S.selected = now.getFullYear() === S.cursor.getFullYear() && now.getMonth() === S.cursor.getMonth()
        ? todayStr() : `${monthPrefix}-01`;
    }
    root.innerHTML = `
      <div class="cal-page" id="calPage">
        <section class="cal-main">
          <header class="cal-head">
            <div class="cal-title"><h2 id="calMonthTitle"></h2><small id="calMonthSub"></small></div>
            <div class="cal-nav">
              <button class="cal-icon-btn" id="calPrev" data-gact="back" title="上个月" aria-label="上个月">${window.globalIconSvg ? window.globalIconSvg('back') : '‹'}</button>
              <button class="cal-today-btn" id="calToday">今天</button>
              <button class="cal-icon-btn" id="calNext" data-gact="back" title="下个月" aria-label="下个月">${window.globalIconSvg ? window.globalIconSvg('back') : '›'}</button>
              <button class="cal-new-btn btn-new" id="calNew">新建日程</button>
            </div>
          </header>
          <div class="cal-week"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
          <div class="cal-grid" id="calGrid"></div>
        </section>
        <aside class="cal-aside">
          <div class="cal-panel"><h3>近期日程 <em>未来 30 天</em></h3><div id="calUpcoming"></div></div>
          <div class="cal-panel"><h3>待审批 <em id="calPendingCount"></em></h3><div id="calPending"></div></div>
          <div class="cal-panel"><h3>日程类型</h3><div class="cal-legend">
            <span><i style="background:#2f6fed"></i>日程</span><span><i style="background:#7c5cff"></i>线上会议</span>
            <span><i style="background:#e08c2b"></i>请假</span><span><i style="background:#16a085"></i>外出</span>
            <span><i style="background:#d0a100"></i>出差</span><span><i class="cal-att-dot in"></i>上班打卡</span>
            <span><i class="cal-att-dot out"></i>下班打卡</span><span><i class="cal-att-dot late"></i>迟到</span>
            <span><i class="cal-att-dot early"></i>早退</span><span><i class="cal-att-dot missing"></i>缺卡</span>
            <span><i class="cal-att-dot pending"></i>补卡审批中</span>
          </div></div>
        </aside>
      </div>`;

    /* 个人助理已统一为全局浮窗（assistant-float.js），本页不再内嵌对话窗 */
    const rerender = async (keepScroll) => {
      try { await Promise.all([loadEvents(), loadAttendance()]); } catch (e) { toast(e.message, 'err'); }
      paint(root);
    };
    root.querySelector('#calPrev').onclick = () => { S.cursor = new Date(S.cursor.getFullYear(), S.cursor.getMonth() - 1, 1); S.selected = dayKey(S.cursor); rerender(); };
    root.querySelector('#calNext').onclick = () => { S.cursor = new Date(S.cursor.getFullYear(), S.cursor.getMonth() + 1, 1); S.selected = dayKey(S.cursor); rerender(); };
    root.querySelector('#calToday').onclick = () => { S.cursor = new Date(); S.selected = todayStr(); rerender(); };
    root.querySelector('#calNew').onclick = () => openCalendarEventModal(null, { date: S.selected || todayStr() });
    if (!window.__calChangedBound) {
      window.__calChangedBound = true;
      window.addEventListener('calendar:changed', () => {
        const page = document.querySelector('#calPage');
        if (!page) return;
        Promise.all([loadEvents(), loadAttendance()]).then(() => paint(document)).catch(() => {});
      });
    }
    paint(root);
    Promise.all([loadEvents(), loadAttendance()]).then(() => paint(root)).catch((e) => toast(e.message, 'err'));
  }

  function paint(root) {
    const scope = root.querySelector ? root.querySelector('#calPage') : null;
    if (!scope) return;
    const monthTitle = root.querySelector('#calMonthTitle');
    if (!monthTitle) return;
    monthTitle.textContent = `${S.cursor.getFullYear()} 年 ${S.cursor.getMonth() + 1} 月`;
    const daysInMonth = new Date(S.cursor.getFullYear(), S.cursor.getMonth() + 1, 0).getDate();
    root.querySelector('#calMonthSub').textContent = `${daysInMonth} 天 · ${S.events.length} 项安排`;
    const grid = root.querySelector('#calGrid');
    const first = new Date(S.cursor.getFullYear(), S.cursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const start = addDays(first, -offset);
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const day = addDays(start, i);
      const key = dayKey(day);
      const list = eventsOn(day);
      const outside = day.getMonth() !== S.cursor.getMonth();
      const isToday = sameDay(day, new Date());
      const isSelected = key === S.selected;
      const chips = list.slice(0, 3).map((ev) => `<button class="cal-event ${ev.event_type}" data-ev="${ev.id}"><span class="cal-ev-time">${ev.all_day ? '全天' : fmtTime(ev.start_at)}</span>${calEsc(ev.title)}</button>`).join('');
      const more = list.length > 3 ? `<button class="cal-more" data-more="${key}">+${list.length - 3} 项</button>` : '';
      const att = S.attendance[key] || {};
      const attDot = (r, side) => {
        if (!r) return '';
        const kind = attStatusKey(r);
        const title = calEsc(attDotTitle(r));
        if (['late', 'early', 'missing', 'pending'].includes(kind)) {
          return `<button type="button" class="cal-att-dot ${kind}" data-att-key="${key}" data-att-type="${side}" title="${title}" aria-label="${title}"></button>`;
        }
        return `<i class="cal-att-dot ${kind}" title="${title}"></i>`;
      };
      const dotList = [attDot(att.in, 'in'), attDot(att.out, 'out')].filter(Boolean).join('');
      const attDots = dotList ? `<span class="cal-att-dots">${dotList}</span>` : '';
      cells.push(`<div class="cal-cell ${outside ? 'out' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-date="${key}">
        <div class="cal-cell-head"><span class="cal-daynum">${day.getDate()}</span><span class="cal-cell-meta">${attDots}<span class="cal-lunar">${i % 7 === 5 || i % 7 === 6 ? '休' : ''}</span></span></div>
        ${chips}${more}
      </div>`);
    }
    grid.innerHTML = cells.join('');
    /* 单击 = 选中并把「那一天」引用到右侧个人助理；双击 = 新建。
       手机端不触发 dblclick，新建走头部 #calNew（手机上已占满整行）。
       用 e.detail 判掉双击的第 2 段，不引入定时器，避免触屏点击迟滞。 */
    const isEventNode = (t) => !!(t && t.closest && (t.closest('.cal-event') || t.closest('.cal-more') || t.closest('.cal-att-dot')));
    grid.querySelectorAll('.cal-cell').forEach((cell) => {
      cell.addEventListener('click', (e) => {
        if (e.detail > 1) return;
        if (isEventNode(e.target)) return;
        S.selected = cell.dataset.date;
        grid.querySelectorAll('.cal-cell').forEach((c) => c.classList.toggle('selected', c === cell));
        paint(root);
        quoteDay(S.selected);
      });
      cell.addEventListener('dblclick', (e) => {
        /* .cal-event 的 click 有 stopPropagation()，但拦不住 dblclick；
           不排除的话，双击已有日程会同时打开详情又弹出新建 */
        if (isEventNode(e.target)) return;
        S.selected = cell.dataset.date;
        openCalendarEventModal(null, { date: S.selected });
      });
    });
    grid.querySelectorAll('.cal-att-dot[data-att-key]').forEach((dot) => dot.addEventListener('click', (e) => {
      e.stopPropagation();
      const row = S.attendance[dot.dataset.attKey] && S.attendance[dot.dataset.attKey][dot.dataset.attType];
      if (!row) return;
      if (row.makeup_status === 'pending') {
        toast('补卡审批中，请等待审批结果');
        return;
      }
      if (typeof window.openMakeupForRecord !== 'function') {
        toast('补卡表单暂未加载，请刷新页面后重试', 'err');
        return;
      }
      window.openMakeupForRecord(row, () => {
        row.makeup_status = 'pending';
        const nextTitle = attDotTitle(row);
        dot.className = 'cal-att-dot pending';
        dot.title = nextTitle;
        dot.setAttribute('aria-label', nextTitle);
      });
    }));
    grid.querySelectorAll('[data-ev]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const ev = S.events.find((x) => x.id === b.dataset.ev);
      if (ev) openCalendarEventModal(ev);
    }));
    grid.querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      S.selected = b.dataset.more;
      paint(root);
    }));
    renderAside(root);
  }

  /* 单击某天 = 把那一天引用到全局助理浮窗（assistant-float.js）。
     本页已不再内嵌对话窗，引用统一走 AssistantDock.quote，可与其他对象累加。 */
  function quoteDay(key) {
    const dayEvents = S.events.filter((e) => dateKeyOf(e.start_at) === key);
    const obj = {
      kind: 'generic',
      label: `${dayDesc(key)} · ${dayEvents.length} 项安排`,
      ref: { date: key },
      digest: {
        date: key,
        events: dayEvents.slice(0, 40).map((e) => ({
          title: e.title,
          start_at: e.start_at,
          end_at: e.end_at,
          event_type: e.event_type,
          all_day: e.all_day,
          location: e.location,
          request_status: e.request_status,
        })),
      },
    };
    if (window.AssistantDock && typeof window.AssistantDock.quote === 'function') {
      window.AssistantDock.quote([obj]);
      return;
    }
    if (typeof toast === 'function') toast('助理未加载，请刷新页面', 'err');
  }

  function renderAside(root) {
    const now = new Date();
    const upcoming = S.events.filter((e) => new Date(e.end_at) >= now).sort((a, b) => new Date(a.start_at) - new Date(b.start_at)).slice(0, 7);
    const up = root.querySelector('#calUpcoming');
    if (up) {
      up.innerHTML = upcoming.length ? upcoming.map((ev) => `<div class="cal-mini-item" data-mini="${ev.id}"><span class="cal-mini-bar ${ev.event_type}"></span><div class="cal-mini-body"><b>${calEsc(ev.title)}</b><small>${fmtDateTime(ev.start_at)} · ${ev.source === 'weekly_meeting' ? '公司周会' : (typeMeta[ev.event_type] ? typeMeta[ev.event_type].label : '日程')}${ev.location ? ' · ' + calEsc(ev.location) : ''}</small></div></div>`).join('') : '<div class="cal-empty-mini">未来 30 天暂无安排</div>';
      up.querySelectorAll('[data-mini]').forEach((el) => el.addEventListener('click', () => {
        const ev = S.events.find((x) => x.id === el.dataset.mini);
        if (ev) openCalendarEventModal(ev);
      }));
    }
    const pending = S.events.filter((e) => e.request_status === 'pending');
    const pc = root.querySelector('#calPendingCount');
    if (pc) pc.textContent = pending.length ? `${pending.length} 项` : '';
    const pe = root.querySelector('#calPending');
    if (pe) {
      pe.innerHTML = pending.length ? pending.map((ev) => `<div class="cal-mini-item" data-pending="${ev.id}"><span class="cal-mini-bar ${ev.event_type}"></span><div class="cal-mini-body"><b>${calEsc(ev.title)}</b><small>${fmtDateTime(ev.start_at)} · <span class="cal-status pending">待审批</span></small></div></div>`).join('') : '<div class="cal-empty-mini">没有待审批的申请</div>';
      pe.querySelectorAll('[data-pending]').forEach((el) => el.addEventListener('click', () => {
        const ev = S.events.find((x) => x.id === el.dataset.pending);
        if (ev) openCalendarEventModal(ev);
      }));
    }
  }

  function makeField(label, html) { return `<div class="cal-field"><label>${label}</label>${html}</div>`; }
  function dtLocalValue(d) { return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }

  async function openCalendarEventModal(event, opts) {
    opts = opts || {};
    let projects = [];
    let leaveTypes = [];
    let quota = [];
    try { projects = (await apiSafe('/collab/projects')).data || []; } catch (e) {}
    try { leaveTypes = (await apiSafe('/leave/types')).data || []; quota = (await apiSafe('/leave/quota')).data || []; } catch (e) {}
    const isEdit = Boolean(event);
    const weekly = Boolean(event && event.source === 'weekly_meeting');
    const locked = Boolean(event && (event.request_type || weekly));
    let evType = event ? event.event_type : (opts.type || 'schedule');
    const baseDate = opts.date || (event ? dayKey(new Date(event.start_at)) : todayStr());
    const startDateDef = event ? dayKey(new Date(event.start_at)) : baseDate;
    const endDateDef = event ? dayKey(new Date(event.end_at)) : baseDate;
    const startTimeDef = event ? fmtTime(event.start_at) : '09:00';
    const endTimeDef = event ? fmtTime(event.end_at) : '10:00';
    const reminderDef = event && event.reminder_minutes != null ? Number(event.reminder_minutes) : 15;
    const defaultTitle = () => typeMeta[evType] ? typeMeta[evType].label : '日程';

    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal cal-modal">
      <h3>${isEdit ? '日程详情' : '新建日程'}${weekly ? ' · 公司周会' : locked ? ' · 已关联 OA 审批' : ''}</h3>
      ${weekly ? `<div class="cal-detail-note">公司周会由行政人事经理统一维护，全体成员自动同步且只读。${event.editable ? '你可以在下方调整会议时间。' : '如需调整，请联系行政人事经理。'}</div>` : isEdit && locked ? `<div class="cal-detail-note">该日程由 OA 审批同步生成，审批状态：<span class="cal-status ${event.request_status || 'pending'}">${statusText[event.request_status] || '待审批'}</span>。审批单请在「审批中心」查看；此处可单独删除日程，不撤销审批。</div>` : ''}
      <div class="cal-type-tabs">
        ${Object.entries(typeMeta).map(([k, v]) => `<button class="cal-type-tab ${k === evType ? 'on' : ''}" data-type="${k}" ${locked ? 'disabled' : ''}>${v.label}</button>`).join('')}
      </div>
      <div data-group="schedule meeting leave outside trip">
        ${makeField('标题', `<input id="calTitle" value="${calEsc(event ? event.title : '')}" placeholder="例如：项目周会 / 客户拜访 / 年假" />`)}
      </div>
      <div data-group="schedule meeting">
        <div class="cal-form-row">
          ${makeField('开始日期', `<input id="calStartDate" type="date" value="${startDateDef}" />`)}
          ${makeField('结束日期', `<input id="calEndDate" type="date" value="${endDateDef}" />`)}
        </div>
        <div class="cal-form-row">
          ${makeField('开始时间', `<input id="calStartTime" type="time" value="${startTimeDef}" />`)}
          ${makeField('结束时间', `<input id="calEndTime" type="time" value="${endTimeDef}" />`)}
        </div>
        <div class="cal-form-row">
          ${makeField('提醒时间', `<select id="calReminder" ${locked ? 'disabled' : ''}>
            <option value="0" ${reminderDef === 0 ? 'selected' : ''}>不提醒</option>
            <option value="5" ${reminderDef === 5 ? 'selected' : ''}>提前 5 分钟</option>
            <option value="10" ${reminderDef === 10 ? 'selected' : ''}>提前 10 分钟</option>
            <option value="15" ${reminderDef === 15 ? 'selected' : ''}>提前 15 分钟</option>
            <option value="30" ${reminderDef === 30 ? 'selected' : ''}>提前 30 分钟</option>
            <option value="60" ${reminderDef === 60 ? 'selected' : ''}>提前 1 小时</option>
          </select>`)}
          <div class="cal-field"><label>&nbsp;</label><div class="cal-detail-note" style="margin:0;padding:8px 10px">到点后在右下角弹出提醒</div></div>
        </div>
      </div>
      <div data-group="leave">
        <div class="cal-form-row">
          ${makeField('请假类型', `<select id="calLeaveType">${leaveTypes.map((t) => `<option value="${t.id}">${calEsc(t.name)}</option>`).join('') || '<option value="">暂无可用假种</option>'}</select>`)}
          ${makeField('时长', `<select id="calLeaveDuration"><option value="full">全天</option><option value="am">上午半天</option><option value="pm">下午半天</option></select>`)}
        </div>
        ${leaveTypes.length ? '' : '<div class="cal-detail-note">当前账号未开通 OA 请假权限。请让 HR 在权限矩阵中开通，或确认已配置可用的假期类型。</div>'}
        <div class="cal-form-row">
          ${makeField('开始日期', `<input id="calLeaveStart" type="date" value="${startDateDef}" />`)}
          ${makeField('结束日期', `<input id="calLeaveEnd" type="date" value="${endDateDef}" />`)}
        </div>
      </div>
      <div data-group="outside">
        <div class="cal-form-row">
          ${makeField('申请类型', `<select id="calOutsideMode"><option value="outside">外出</option><option value="home">居家办公</option></select>`)}
          ${makeField('时长', `<select id="calOutsideDuration"><option value="full">全天</option><option value="am">上午半天</option><option value="pm">下午半天</option></select>`)}
        </div>
        <div class="cal-form-row">
          ${makeField('开始日期', `<input id="calOutsideStart" type="date" value="${startDateDef}" />`)}
          ${makeField('结束日期', `<input id="calOutsideEnd" type="date" value="${endDateDef}" />`)}
        </div>
        ${makeField('地点', `<input id="calOutsideLocation" placeholder="例如：张江客户现场 / 家中" />`)}
      </div>
      <div data-group="trip">
        ${makeField('目的地', `<input id="calTripDest" placeholder="例如：北京-朝阳 / 深圳" />`)}
        <div class="cal-form-row">
          ${makeField('开始日期', `<input id="calTripStart" type="date" value="${startDateDef}" />`)}
          ${makeField('结束日期', `<input id="calTripEnd" type="date" value="${endDateDef}" />`)}
        </div>
        ${makeField('时长', `<select id="calTripDuration"><option value="full">全天</option><option value="am">上午半天</option><option value="pm">下午半天</option></select>`)}
      </div>
      <div data-group="schedule meeting leave outside trip">
        ${makeField('关联项目（可选）', `<select id="calProject"><option value="">不关联项目</option>${projects.map((p) => `<option value="${p.id}" ${event && event.project_id === p.id ? 'selected' : ''}>${calEsc(p.name)}</option>`).join('')}</select>`)}
      </div>
      <div data-group="schedule meeting">
        ${makeField('地点（可选）', `<input id="calLocation" value="${calEsc(event ? event.location || '' : '')}" placeholder="会议室 / 线上" />`)}
      </div>
      <div data-group="meeting">
        <div class="cal-form-row">
          ${makeField('会议平台', `<select id="calProvider"><option value="tencent">腾讯会议</option><option value="feishu">飞书会议</option><option value="other">其他 / 网页会议</option></select>`)}
          ${makeField('会议链接', `<input id="calMeetingUrl" value="${event ? calEsc(event.meeting_url || '') : ''}" placeholder="https://..." />`)}
        </div>
      </div>
      <div data-group="leave outside trip">
        ${makeField('事由', `<textarea id="calReason" placeholder="请填写请假 / 外出 / 出差事由">${event ? calEsc(event.note || '') : ''}</textarea>`)}
      </div>
      <div data-group="schedule meeting">
        ${makeField('备注（可选）', `<textarea id="calNote" placeholder="补充说明、参会人、准备事项">${event && event.event_type !== 'leave' && event.event_type !== 'outside' && event.event_type !== 'trip' ? calEsc(event.note || '') : ''}</textarea>`)}
      </div>
      <div data-group="leave outside trip" id="calSyncWrap" style="display:none">
        <label class="cal-sync-line"><input type="checkbox" id="calSync" checked /> 同步提交 OA 审批，审批通过后保留在日程中</label>
      </div>
      <div class="err" id="calErr"></div>
      <div class="form-actions" style="margin-top:14px">
        ${isEdit && !weekly ? window.iconAction('delete', 'id="calDelete"', '删除日程') : ''}
        ${weekly && event.editable ? '<button class="btn" id="calEditWeekly">调整周会时间</button>' : ''}
        <button class="btn subtle" id="calCancel">取消</button>
        ${locked ? '' : `<button class="btn" id="calSave">${isEdit ? '保存' : '创建日程'}</button>`}
      </div>
    </div>`;
    document.body.appendChild(mask);

    if (event) {
      const provider = mask.querySelector('#calProvider');
      if (provider && event.meeting_provider) provider.value = event.meeting_provider;
      if (event.event_type === 'outside' && event.note && event.note.includes('居家')) mask.querySelector('#calOutsideMode').value = 'home';
    }
    if (opts.type && !event) {
      evType = opts.type;
    }
    const syncGroup = () => {
      mask.querySelectorAll('[data-group]').forEach((el) => {
        const groups = el.dataset.group.split(' ');
        el.style.display = groups.includes(evType) ? '' : 'none';
      });
      mask.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('on', b.dataset.type === evType));
      const sw = mask.querySelector('#calSyncWrap');
      if (sw) sw.style.display = ['leave', 'outside', 'trip'].includes(evType) && !locked ? '' : 'none';
      const t = mask.querySelector('#calTitle');
      if (t) t.placeholder = `例如：${typeMeta[evType] ? typeMeta[evType].label : '日程'}`;
    };
    syncGroup();
    mask.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
      if (locked) return;
      evType = b.dataset.type;
      syncGroup();
      const t = mask.querySelector('#calTitle');
      if (t && (!t.value || Object.values(typeMeta).some((m) => m.label === t.value))) t.value = typeMeta[evType] ? typeMeta[evType].label : '';
    }));
    mask.querySelector('#calCancel').addEventListener('click', () => mask.remove());

    if (weekly) {
      mask.querySelectorAll('input,select,textarea,button[data-type]').forEach((el) => { el.disabled = true; });
      const editWeekly = mask.querySelector('#calEditWeekly');
      if (editWeekly) editWeekly.addEventListener('click', () => {
        mask.remove();
        if (typeof window.openMeetingModal === 'function') window.openMeetingModal(event.weekly_meeting);
        else { location.hash = '#meeting'; window.location.reload(); }
      });
      return;
    }

    if (event && mask.querySelector('#calDelete')) {
      mask.querySelector('#calDelete').addEventListener('click', async () => {
        if (!confirm('确认删除这条日程？')) return;
        try {
          await apiSafe('/calendar/events/' + event.id, { method: 'DELETE' });
          mask.remove();
          window.dispatchEvent(new Event('calendar:changed'));
          toast('日程已删除');
        } catch (e) { toast(e.message, 'err'); }
      });
    }
    if (locked) return;

    const save = async () => {
      const err = mask.querySelector('#calErr');
      err.textContent = '';
      const title = mask.querySelector('#calTitle').value.trim();
      if (!title) { err.textContent = '请填写标题'; return; }
      let start;
      let end;
      let requestType = null;
      let requestId = null;
      let note = '';
      let location = mask.querySelector('#calLocation') ? mask.querySelector('#calLocation').value.trim() : '';
      let meetingProvider = null;
      let meetingUrl = null;
      const projectId = mask.querySelector('#calProject') ? mask.querySelector('#calProject').value || null : null;
      const sync = mask.querySelector('#calSync') ? mask.querySelector('#calSync').checked : false;
      const at = (dateStr, timeStr) => {
        const [y, m, d] = dateStr.split('-').map(Number);
        const [hh, mm] = (timeStr || '09:00').split(':').map(Number);
        return new Date(y, m - 1, d, hh, mm, 0);
      };
      const dateDiffDays = (s, e) => {
        const a = new Date(s + 'T00:00:00');
        const b = new Date(e + 'T00:00:00');
        return Math.floor((b - a) / 86400000) + 1;
      };
      try {
        if (evType === 'schedule' || evType === 'meeting') {
          const sd = mask.querySelector('#calStartDate').value;
          const ed = mask.querySelector('#calEndDate').value;
          const st = mask.querySelector('#calStartTime').value;
          const et = mask.querySelector('#calEndTime').value;
          if (!sd || !ed || !st || !et) throw new Error('请完整填写日期与时间');
          start = at(sd, st); end = at(ed, et);
          if (end < start) throw new Error('结束时间不能早于开始时间');
          note = mask.querySelector('#calNote').value.trim();
          if (evType === 'meeting') {
            meetingProvider = mask.querySelector('#calProvider').value;
            meetingUrl = mask.querySelector('#calMeetingUrl').value.trim();
            if (meetingUrl && !/^https?:\/\//i.test(meetingUrl)) throw new Error('会议链接需以 http:// 或 https:// 开头');
            if (!meetingUrl) throw new Error('请填写会议链接；腾讯会议 / 飞书会议可直接粘贴邀请链接');
          }
        } else if (evType === 'leave') {
          const typeId = mask.querySelector('#calLeaveType').value;
          if (!typeId) throw new Error('暂无可用假种，请联系 HR 配置');
          const dur = mask.querySelector('#calLeaveDuration').value;
          const sd = mask.querySelector('#calLeaveStart').value;
          const ed = mask.querySelector('#calLeaveEnd').value;
          if (!sd || !ed) throw new Error('请填写起止日期');
          if (dur !== 'full' && sd !== ed) throw new Error('半天请假只能选择同一天');
          const days = dur === 'full' ? dateDiffDays(sd, ed) : 0.5;
          const q = quota.find((x) => x.id === typeId);
          if (q && days > Number(q.remaining)) throw new Error(`该假种剩余 ${q.remaining} 天，额度不足`);
          note = mask.querySelector('#calReason').value.trim();
          if (!note) throw new Error('请填写请假事由');
          const ps = dur === 'pm' ? 'pm' : 'am';
          const pe = dur === 'am' ? 'am' : 'pm';
          start = at(sd, ps === 'pm' ? '13:30' : '09:00');
          end = at(ed, pe === 'am' ? '12:00' : '18:30');
          if (sync) {
            const r = await apiSafe('/leave/requests', { method: 'POST', body: { leave_type_id: typeId, start_date: sd, end_date: ed, days, period_start: ps, period_end: pe, reason: note, attachments: [] } });
            requestId = r.data.id; requestType = 'leave';
          }
        } else if (evType === 'outside') {
          const mode = mask.querySelector('#calOutsideMode').value;
          const dur = mask.querySelector('#calOutsideDuration').value;
          const sd = mask.querySelector('#calOutsideStart').value;
          const ed = mask.querySelector('#calOutsideEnd').value;
          const outsideLoc = mask.querySelector('#calOutsideLocation').value.trim();
          if (outsideLoc) location = outsideLoc;
          if (!sd || !ed) throw new Error('请填写起止日期');
          if (dur !== 'full' && sd !== ed) throw new Error('半天外出只能选择同一天');
          note = mask.querySelector('#calReason').value.trim();
          if (!note) throw new Error('请填写外出事由');
          const ps = dur === 'pm' ? 'pm' : 'am';
          const pe = dur === 'am' ? 'am' : 'pm';
          start = at(sd, ps === 'pm' ? '13:30' : '09:00');
          end = at(ed, pe === 'am' ? '12:00' : '18:30');
          if (!location) location = mode === 'home' ? '居家办公' : '';
          if (sync) {
            const reason = (location ? `地点：${location}；` : '') + note;
            const r = await apiSafe('/outside', { method: 'POST', body: { start_time: start.toISOString(), end_time: end.toISOString(), reason, mode, period_start: ps, period_end: pe, attachments: [] } });
            requestId = r.data.id; requestType = 'outside';
          }
        } else if (evType === 'trip') {
          const dest = mask.querySelector('#calTripDest').value.trim();
          const dur = mask.querySelector('#calTripDuration').value;
          const sd = mask.querySelector('#calTripStart').value;
          const ed = mask.querySelector('#calTripEnd').value;
          if (!dest) throw new Error('请填写出差目的地');
          if (!sd || !ed) throw new Error('请填写起止日期');
          if (dur !== 'full' && sd !== ed) throw new Error('半天出差只能选择同一天');
          note = mask.querySelector('#calReason').value.trim();
          if (!note) throw new Error('请填写出差事由');
          const ps = dur === 'pm' ? 'pm' : 'am';
          const pe = dur === 'am' ? 'am' : 'pm';
          start = at(sd, ps === 'pm' ? '13:30' : '09:00');
          end = at(ed, pe === 'am' ? '12:00' : '18:30');
          location = dest;
          if (sync) {
            const r = await apiSafe('/business-trips', { method: 'POST', body: { start_date: sd, end_date: ed, period_start: ps, period_end: pe, destination: dest, destinations: [{ city: dest }], reason: note, attachments: [] } });
            requestId = r.data.id; requestType = 'trip';
          }
        }
        const payload = { title, event_type: evType, start_at: start.toISOString(), end_at: end.toISOString(), all_day: false, location: location || null, project_id: projectId, note: note || null, meeting_provider: meetingProvider, meeting_url: meetingUrl, request_type: requestType, request_id: requestId, reminder_minutes: Number(mask.querySelector('#calReminder').value || 15) };
        if (isEdit && !requestId) await apiSafe('/calendar/events/' + event.id, { method: 'PATCH', body: payload });
        else await apiSafe('/calendar/events', { method: 'POST', body: payload });
        mask.remove();
        window.dispatchEvent(new Event('calendar:changed'));
        toast(requestId ? '日程已创建，审批已发起' : '日程已创建');
        if (typeof opts.onCreated === 'function') opts.onCreated();
      } catch (e) {
        err.textContent = e.message;
      }
    };
    mask.querySelector('#calSave').addEventListener('click', save);
    const titleInput = mask.querySelector('#calTitle');
    if (!event && !titleInput.value) titleInput.value = typeMeta[evType] ? typeMeta[evType].label : '';
    if (event && event.request_type === 'leave' && !titleInput.value.includes('假')) titleInput.value = event.title;
    if (!event) setTimeout(() => titleInput.focus(), 50);
  }

  /* ------------------------------ 线上会议 ------------------------------ */
  const M = window.__meetingState || (window.__meetingState = {
    projects: [], projectId: '', meetings: [], upcoming: [], history: [], current: null,
    scope: 'upcoming', status: null, bridge: null, minutes: null,
  });

  const LOCAL_BRIDGE = window.__AIVESTOR_LOCAL_BRIDGE__ || 'http://127.0.0.1:17890';

  async function bridgeFetch(path, options = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(LOCAL_BRIDGE + path, {
        ...options,
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && data.error) || `本地连接器返回 ${res.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function meetingLinkOpen(url) {
    if (!url) return;
    window.open(url, '_blank', 'noopener');
  }

  function providerBadge(p) {
    const map = { tencent: ['腾讯会议', '#2f6fed'], feishu: ['飞书会议', '#3370ff'], other: ['其他', '#6b7b91'] };
    const x = map[p] || map.other;
    return `<span class="mtg-provider" style="background:${x[1]}18;color:${x[1]}">● ${x[0]}</span>`;
  }

  const REC = window.__meetingRecorderState || (window.__meetingRecorderState = {
    mode: null, recorder: null, stream: null, chunks: [], startedAt: 0, timer: null, blob: null, url: '', mime: '', savedPath: '',
  });

  const TM = window.__tencentMeetingState || (window.__tencentMeetingState = {
    status: null, loading: false, minutes: null, minutesFor: null,
  });

  function tencentCode(m) {
    const direct = String(m && m.meeting_code || '').replace(/\s|-/g, '');
    if (/^\d{9,12}$/.test(direct)) return direct;
    const text = String(m && m.meeting_url || '');
    const hit = text.match(/(?:meeting_code=|\/dm\/|meeting\/)(\d{9,12})/i) || text.match(/\b(\d{9,12})\b/);
    return hit ? hit[1] : '';
  }

  function prettyCode(code) {
    return String(code || '').replace(/^(\d{3})(\d{3})(\d{3,4})$/, '$1 $2 $3');
  }

  function extractTencentUser(authText) {
    const hit = String(authText || '').match(/UserName:\s*([^\s]+)/i);
    return hit ? hit[1] : '';
  }

  async function loadTencentStatus(root) {
    const el = root.querySelector('#mtgCloudStatus');
    if (!el || TM.loading) return;
    TM.loading = true;
    el.className = 'mtg-pill checking';
    el.innerHTML = '<i></i>云端 CLI 检查中';
    try {
      const d = (await apiSafe('/calendar/meetings/tencent/status')).data || {};
      TM.status = d;
      M.status = d;
      const user = extractTencentUser(d.auth);
      if (d.authorized) {
        el.className = 'mtg-pill ok';
        el.innerHTML = `<i></i>云端 CLI · 已授权${user ? ` · ${calEsc(user)}` : ''}`;
      } else {
        el.className = 'mtg-pill warn';
        el.innerHTML = '<i></i>云端 CLI 未授权';
      }
    } catch (e) {
      el.className = 'mtg-pill warn';
      el.innerHTML = `<i></i>云端 CLI 不可用：${calEsc(e.message || e)}`;
    } finally {
      TM.loading = false;
      checkLocalBridge(root);
    }
  }

  async function checkLocalBridge(root) {
    const el = root.querySelector('#mtgLocalStatus');
    if (!el) return;
    el.className = 'mtg-pill checking';
    el.innerHTML = '<i></i>本地连接器检查中';
    try {
      const d = await bridgeFetch('/health');
      M.bridge = d;
      const running = d && d.client && d.client.running;
      el.className = `mtg-pill ${d && d.ok ? 'ok' : 'warn'}`;
      el.innerHTML = `<i></i>本地连接器${d && d.ok ? ' · 已连接' : ' · 客户端未就绪'}${running ? ' · 腾讯会议运行中' : ''}`;
      const closeBtn = root.querySelector('#mtgCloseClient');
      if (closeBtn) closeBtn.disabled = !running;
    } catch (e) {
      M.bridge = null;
      el.className = 'mtg-pill warn';
      el.innerHTML = '<i></i>本地连接器未运行';
      const closeBtn = root.querySelector('#mtgCloseClient');
      if (closeBtn) closeBtn.disabled = true;
    }
  }

  function decorateMeetingAction(el, kind, label, mode = 'text') {
    if (!el || typeof window.decorateGlobalActionElement !== 'function') return;
    if (label) el.title = label;
    window.decorateGlobalActionElement(el, kind, { mode, label: label || '' });
  }

  function decorateMeetingActions(root) {
    const map = [
      ['#mtgTencentNew', 'add', '预约会议', 'text'],
      ['#mtgCalendar', 'history', '查看日程表', 'text'],
      ['#mtgRefresh', 'refresh', '刷新会议', 'icon'],
      ['#mtgJoin', 'run', '本地入会', 'text'],
      ['#mtgOpen', 'preview', '打开会议链接', 'text'],
      ['#mtgCopy', 'copy', '复制会议号', 'text'],
      ['#mtgCopy2', 'copy', '复制会议号', 'icon'],
      ['#mtgOpen2', 'preview', '打开会议链接', 'icon'],
      ['#mtgRefreshInfo', 'refresh', '刷新会议信息', 'text'],
      ['#mtgCloseClient', 'exit', '关闭本地客户端', 'icon'],
      ['#mtgBookNow', 'add', '立即预约', 'icon'],
      ['#mtgRecAudio', 'run', '开始录音', 'text'],
      ['#mtgRecScreen', 'shot', '开始录屏', 'text'],
      ['#mtgRecStop', 'terminate', '停止录制', 'text'],
      ['#mtgRecDownload', 'save', '保存录制文件', 'text'],
      ['#mtgMinutesRefresh', 'refresh', '重新拉取纪要', 'icon'],
    ];
    map.forEach(([selector, kind, label, mode]) => decorateMeetingAction(root.querySelector(selector), kind, label, mode));
  }

  async function openTencentScheduleModal(root) {
    if (!canMeet('video_meeting.book')) { toast('当前角色没有预约会议权限', 'err'); return; }
    const now = new Date();
    now.setMinutes(Math.ceil(now.getMinutes() / 30) * 30, 0, 0);
    const end = new Date(now.getTime() + 60 * 60000);
    const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal mtg-book-modal">
      <header class="uf-modal-head uf-head-actions">
        <div>
          <div class="uf-title-line">
            <h3>预约腾讯会议</h3>
            <button type="button" class="dm-pen gact-textbtn" id="tmtSave" data-gact="save" data-uf-title-save="1">保存并预约</button>
          </div>
          <p class="mtg-book-hint">云端通过已授权的腾讯会议 CLI 创建会议，成功后自动写入会议号与入会链接。</p>
        </div>
        <button type="button" class="uf-modal-x" id="tmtCancel" aria-label="关闭">✕</button>
      </header>
      <div class="mtg-book-grid">
        <label class="full">会议主题<input id="tmtTitle" maxlength="200" placeholder="例如：项目周会" /></label>
        <label>开始时间<input id="tmtStart" type="datetime-local" value="${local(now)}" /></label>
        <label>结束时间<input id="tmtEnd" type="datetime-local" value="${local(end)}" /></label>
        <label>会议密码<input id="tmtPassword" maxlength="6" inputmode="numeric" placeholder="4-6 位数字，可留空" /></label>
        <label>自动录制<select id="tmtRecord"><option value="none">不自动录制</option><option value="cloud">自动云录制</option></select></label>
        <label class="full">备注<textarea id="tmtNote" placeholder="参会人、议程或准备事项"></textarea></label>
        <label class="mtg-check"><input id="tmtWaiting" type="checkbox" /> 开启等候室</label>
      </div>
      <div class="err" id="tmtErr"></div>
    </div>`;
    document.body.appendChild(mask);
    const q = (s) => mask.querySelector(s);
    const saveBtn = q('#tmtSave');
    decorateMeetingAction(saveBtn, 'save', '保存并预约', 'text');
    decorateMeetingAction(q('#tmtCancel'), 'close', '关闭', 'icon');
    if (window.decorateModalActions) window.decorateModalActions();
    q('#tmtCancel').addEventListener('click', () => mask.remove());
    q('#tmtTitle').focus();
    saveBtn.addEventListener('click', async () => {
      const err = q('#tmtErr');
      err.textContent = '';
      const title = q('#tmtTitle').value.trim();
      const startValue = q('#tmtStart').value;
      const endValue = q('#tmtEnd').value;
      if (!title) { err.textContent = '请填写会议主题'; return; }
      if (!startValue || !endValue) { err.textContent = '请选择开始和结束时间'; return; }
      const startIso = new Date(`${startValue}:00+08:00`).toISOString();
      const endIso = new Date(`${endValue}:00+08:00`).toISOString();
      if (new Date(endIso) <= new Date(startIso)) { err.textContent = '结束时间必须晚于开始时间'; return; }
      const btn = saveBtn;
      btn.disabled = true;
      btn.dataset.gactDecorated = '';
      btn.innerHTML = '<span class="gact-inline-label">正在预约…</span>';
      try {
        const res = await apiSafe('/calendar/meetings/tencent', { method: 'POST', body: {
          title, start_at: startIso, end_at: endIso, project_id: null,
          password: q('#tmtPassword').value.trim(), waiting_room: q('#tmtWaiting').checked,
          auto_record_type: q('#tmtRecord').value, note: q('#tmtNote').value.trim(),
        } });
        mask.remove();
        const event = res.data && res.data.event;
        M.current = event || null;
        M.projectId = '';
        toast(`腾讯会议已预约，会议号 ${prettyCode(tencentCode(event))}`);
        await loadMeetings(root);
        if (M.current) paintMeeting(root);
        loadTencentStatus(root);
      } catch (e) {
        err.textContent = e.message || '预约失败';
        btn.disabled = false;
        btn.dataset.gactDecorated = '';
        decorateMeetingAction(btn, 'save', '保存并预约', 'text');
      }
    });
  }

  function transcriptText(value, depth = 0) {
    if (!value || depth > 8) return '';
    if (typeof value === 'string') return value.length > 20 ? value : '';
    if (Array.isArray(value)) {
      return value.map((v) => {
        if (v && Array.isArray(v.words)) return v.words.map((w) => w.text || '').join('');
        return transcriptText(v, depth + 1);
      }).join('');
    }
    if (typeof value !== 'object') return '';
    if (typeof value.minute === 'string' && value.minute.length > 20) return value.minute;
    if (Array.isArray(value.sentences)) return value.sentences.map((s) => (s.words || []).map((w) => w.text || '').join('')).join('');
    for (const key of ['meeting_minute', 'minutes', 'transcript', 'paragraphs', 'summary', 'content', 'text', 'data', 'result']) {
      if (value[key]) {
        const text = transcriptText(value[key], depth + 1);
        if (text) return text;
      }
    }
    return '';
  }

  function recSupported() {
    return Boolean(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function recElapsed() {
    if (!REC.startedAt) return '00:00';
    const s = Math.max(0, Math.floor((Date.now() - REC.startedAt) / 1000));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function recFileName() {
    const m = M.current;
    const base = (m?.title || '线上会议').replace(/[\\/:*?"<>|]/g, '_');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    return `${base}-${REC.mode === 'screen' ? '录屏' : '录音'}-${stamp}.webm`;
  }

  function clearRecPreview(root) {
    root.querySelector('#mtgRecPreview')?.remove();
  }

  function mountRecPreview(root) {
    const host = root.querySelector('#mtgRecPreviewHost');
    if (!host || !REC.stream || REC.mode !== 'screen') return;
    clearRecPreview(root);
    const box = document.createElement('div');
    box.className = 'mtgv2-rec-preview';
    box.id = 'mtgRecPreview';
    const video = document.createElement('video');
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = REC.stream;
    const tag = document.createElement('span');
    tag.textContent = '录屏预览';
    box.append(video, tag);
    host.appendChild(box);
  }

  function syncRecUI(root) {
    const q = (s) => root.querySelector(s);
    const dot = q('#mtgRecDot');
    const status = q('#mtgRecStatus');
    const audio = q('#mtgRecAudio');
    const screen = q('#mtgRecScreen');
    const stop = q('#mtgRecStop');
    const download = q('#mtgRecDownload');
    if (!audio) return;
    const active = Boolean(REC.recorder && REC.recorder.state === 'recording');
    const pending = Boolean(REC.pending) && !active;
    const hasMeeting = Boolean(M.current);
    const ended = !M.current || meetingPhase(M.current) === 'ended';
    audio.disabled = active || pending || !hasMeeting || ended || !recSupported();
    screen.disabled = active || pending || !hasMeeting || ended || !recSupported() || !navigator.mediaDevices.getDisplayMedia;
    stop.disabled = !active;
    download.disabled = !REC.blob;
    dot?.classList.toggle('on', active);
    if (active) status.textContent = `${REC.mode === 'screen' ? '录屏中' : '录音中'} · ${recElapsed()}`;
    else if (pending) status.textContent = `${REC.pending === 'screen' ? '录屏' : '录音'}等待授权…请在浏览器提示中允许`;
    else if (REC.blob) status.textContent = REC.savedPath ? `已保存到 ${REC.savedPath}` : `已生成${REC.mode === 'screen' ? '录屏' : '录音'}文件 · 可保存到本地`;
    else status.textContent = '未开始录制';
    if (active && REC.mode === 'screen') mountRecPreview(root);
    else clearRecPreview(root);
  }

  async function startRecording(root, mode) {
    if (!canMeet('video_meeting.record')) { toast('当前角色没有录制会议权限', 'err'); return; }
    if (!recSupported()) { toast('当前浏览器不支持录音 / 录屏', 'err'); return; }
    if (REC.recorder) { toast('已有录制正在进行', 'err'); return; }
    if (!M.current) { toast('请先选择一场会议', 'err'); return; }
    if (meetingPhase(M.current) === 'ended') { toast('会议已结束，不能开始录制', 'err'); return; }
    if (REC.pending) return;
    REC.pending = mode;
    syncRecUI(root);
    let stream;
    try {
      stream = mode === 'screen'
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        : await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      REC.pending = '';
      syncRecUI(root);
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'AbortError');
      toast(denied ? '已取消或未授权录音 / 录屏权限' : '无法开始录制：' + (e.message || e), 'err');
      return;
    }
    REC.pending = '';
    const candidates = mode === 'screen'
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['audio/webm;codecs=opus', 'audio/webm'];
    const mime = candidates.find((x) => window.MediaRecorder.isTypeSupported(x)) || '';
    let recorder;
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      toast('无法创建录制器：' + (e.message || e), 'err');
      return;
    }
    REC.mode = mode;
    REC.stream = stream;
    REC.recorder = recorder;
    REC.chunks = [];
    REC.startedAt = Date.now();
    REC.blob = null;
    REC.savedPath = '';
    if (REC.url) { URL.revokeObjectURL(REC.url); REC.url = ''; }
    REC.mime = recorder.mimeType || mime || 'video/webm';
    recorder.addEventListener('dataavailable', (e) => { if (e.data && e.data.size) REC.chunks.push(e.data); });
    recorder.addEventListener('stop', () => {
      const blob = new Blob(REC.chunks, { type: REC.mime.split(';')[0] || 'video/webm' });
      REC.blob = blob;
      REC.url = URL.createObjectURL(blob);
      REC.recorder = null;
      REC.stream?.getTracks().forEach((t) => t.stop());
      REC.stream = null;
      REC.startedAt = 0;
      if (REC.timer) { clearInterval(REC.timer); REC.timer = null; }
      toast(`${REC.mode === 'screen' ? '录屏' : '录音'}完成，可下载文件`);
      syncRecUI(root);
    });
    stream.getVideoTracks?.()?.forEach((track) => track.addEventListener('ended', () => {
      if (REC.recorder && REC.recorder.state === 'recording') REC.recorder.stop();
    }));
    recorder.start(1000);
    REC.timer = setInterval(() => syncRecUI(root), 1000);
    syncRecUI(root);
    toast(mode === 'screen' ? '开始录屏；请在共享窗口勾选“分享音频”以录入会议声音' : '开始录音');
  }

  function stopRecording() {
    if (REC.recorder && REC.recorder.state === 'recording') REC.recorder.stop();
  }

  function downloadRecording() {
    if (!REC.blob || !REC.url) return;
    const a = document.createElement('a');
    a.href = REC.url;
    a.download = recFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function saveRecording(root) {
    if (!REC.blob) return;
    const name = recFileName();
    const status = root.querySelector('#mtgRecStatus');
    const button = root.querySelector('#mtgRecDownload');
    const previous = button?.innerHTML || '保存录制';
    if (button) { button.disabled = true; button.textContent = '保存中…'; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300000);
    try {
      const res = await fetch(`${LOCAL_BRIDGE}/recording?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: REC.blob,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
      REC.savedPath = data.path || '';
      if (status) status.textContent = `已保存到 ${REC.savedPath}`;
      toast(`录制文件已保存到 ${REC.savedPath}`);
    } catch (error) {
      REC.savedPath = '';
      downloadRecording();
      toast(`本地连接器保存失败，已改为浏览器下载：${error.message || error}`, 'err');
    } finally {
      clearTimeout(timer);
      if (button) button.innerHTML = previous;
      syncRecUI(root);
    }
  }

  function bindRecording(root) {
    root.querySelector('#mtgRecAudio').onclick = () => startRecording(root, 'audio');
    root.querySelector('#mtgRecScreen').onclick = () => startRecording(root, 'screen');
    root.querySelector('#mtgRecStop').onclick = stopRecording;
    root.querySelector('#mtgRecDownload').onclick = () => saveRecording(root);
    syncRecUI(root);
  }

  function meetingPhase(m) {
    if (!m) return 'none';
    const now = Date.now();
    const start = new Date(m.start_at).getTime();
    const end = new Date(m.end_at).getTime();
    if (end < now) return 'ended';
    if (start <= now && end >= now) return 'live';
    return 'upcoming';
  }

  function phaseText(phase) {
    return phase === 'ended' ? '已结束' : phase === 'live' ? '进行中' : '待开始';
  }

  function paintStats(root) {
    const q = (s) => root.querySelector(s);
    const upcoming = M.upcoming || [];
    const history = M.history || [];
    const now = Date.now();
    const weekEnd = now + 7 * 86400000;
    const thisWeek = upcoming.filter((m) => new Date(m.start_at).getTime() < weekEnd).length;
    const archived = history.filter((m) => m.minutes_ready || m.minutes_status === 'ok').length;
    if (q('#mtgStatUpcoming')) q('#mtgStatUpcoming').textContent = String(upcoming.length);
    if (q('#mtgStatWeek')) q('#mtgStatWeek').textContent = String(thisWeek);
    if (q('#mtgStatHistory')) q('#mtgStatHistory').textContent = String(history.length);
    if (q('#mtgStatMinutes')) q('#mtgStatMinutes').textContent = String(archived);
  }

  function paintMeetingList(root) {
    const list = root.querySelector('#mtgList');
    if (!list) return;
    const rows = M.meetings || [];
    if (!rows.length) {
      list.innerHTML = `<div class="mtgv2-empty-list"><b>${M.scope === 'history' ? '暂无历史会议' : '暂无近期会议'}</b><span>${M.scope === 'history' ? '会议结束后会自动归档到这里。' : '预约一场腾讯会议，会议号与入会链接会自动保存。'}</span>${canMeet('video_meeting.book') ? '<button class="btn btn-new sm" id="mtgEmptyNew">＋ 预约会议</button>' : ''}</div>`;
      const btn = list.querySelector('#mtgEmptyNew');
      if (btn) {
        btn.onclick = () => openTencentScheduleModal(root);
        decorateMeetingAction(btn, 'add', '预约会议', 'text');
      }
      return;
    }
    list.innerHTML = rows.map((m) => {
      const phase = meetingPhase(m);
      const d = new Date(m.start_at);
      const hasMinutes = m.minutes_ready || m.minutes_status === 'ok';
      return `<button type="button" class="mtgv2-item ${M.current && M.current.id === m.id ? 'on' : ''}" data-mtg="${m.id}">
        <span class="mtgv2-date"><b>${String(d.getDate()).padStart(2, '0')}</b><em>${d.getMonth() + 1}月</em></span>
        <span class="mtgv2-item-main"><b>${calEsc(m.title)}</b><small>${fmtDateTime(m.start_at)} · ${calEsc(m.owner_name || '')}</small>
          <span class="mtgv2-item-tags"><i class="mtgv2-phase ${phase}">${phaseText(phase)}</i>${hasMinutes ? '<i class="mtgv2-min-tag">纪要已归档</i>' : ''}</span>
        </span>
        <span class="mtgv2-item-time">${new Date(m.start_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      </button>`;
    }).join('');
    list.querySelectorAll('[data-mtg]').forEach((el) => {
      el.onclick = () => {
        M.current = rows.find((x) => x.id === el.dataset.mtg) || null;
        paintMeetingList(root);
        paintMeeting(root);
      };
    });
  }

  async function renderCollabMeetingPage(root) {
    let projectId = M.projectId;
    try {
      const d = await apiSafe('/collab/projects');
      M.projects = d.data || [];
      if (projectId === null || projectId === undefined) projectId = '';
      if (projectId && !M.projects.some((p) => p.id === projectId)) projectId = '';
    } catch (e) {}
    M.projectId = projectId;
    root.innerHTML = `<div class="mtgv2">
      <header class="mtgv2-head">
        <div class="mtgv2-title">
          <h2>线上会议</h2>
          <div class="mtgv2-statusline">
            <span class="mtg-pill checking" id="mtgCloudStatus"><i></i>云端 CLI 检查中</span>
            <span class="mtg-pill checking" id="mtgLocalStatus"><i></i>本地连接器检查中</span>
          </div>
        </div>
      </header>
      <section class="mtgv2-stats">
        <article><span>近期会议</span><b id="mtgStatUpcoming">0</b><small>未来 60 天</small></article>
        <article><span>未来 7 天</span><b id="mtgStatWeek">0</b><small>需要入会</small></article>
        <article><span>历史会议</span><b id="mtgStatHistory">0</b><small>近 180 天</small></article>
        <article class="accent"><span>已归档纪要</span><b id="mtgStatMinutes">0</b><small>云端自动拉取</small></article>
      </section>
      <div class="mtgv2-body">
        <aside class="mtgv2-list-panel">
          <div class="mtgv2-panel-head"><div><b>会议列表</b><small>${M.projects.length} 个关联项目</small></div><button class="mtgv2-icon-btn" id="mtgRefresh" title="刷新" data-gact="refresh">↻</button></div>
          <select id="mtgProject" class="mtgv2-project"><option value="" ${projectId ? '' : 'selected'}>全部项目（我的会议）</option>${M.projects.map((p) => `<option value="${p.id}" ${p.id === projectId ? 'selected' : ''}>${calEsc(p.name)}</option>`).join('')}</select>
          <div class="mtgv2-tabs">
            <button type="button" data-scope="upcoming" class="${M.scope === 'upcoming' ? 'on' : ''}" id="mtgTabUpcoming">近期</button>
            <button type="button" data-scope="history" class="${M.scope === 'history' ? 'on' : ''}" id="mtgTabHistory">历史</button>
          </div>
          <div class="mtgv2-list" id="mtgList"></div>
        </aside>
        <main class="mtgv2-detail" id="mtgDetail"></main>
      </div>
    </div>`;
    const q = (s) => root.querySelector(s);
    q('#mtgProject').onchange = async () => {
      M.projectId = q('#mtgProject').value;
      M.current = null;
      await loadMeetings(root);
    };
    q('#mtgRefresh').onclick = () => { loadMeetings(root); loadTencentStatus(root); };
    root.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.onclick = () => {
        M.scope = btn.dataset.scope;
        M.current = null;
        root.querySelectorAll('[data-scope]').forEach((x) => x.classList.toggle('on', x === btn));
        loadMeetings(root);
      };
    });
    loadTencentStatus(root);
    await loadMeetings(root);
    decorateMeetingActions(root);
  }

  async function loadMeetings(root) {
    if (!root.querySelector('#mtgList')) return;
    root.querySelector('#mtgList').innerHTML = '<div class="mtgv2-loading"><i></i>加载会议…</div>';
    const base = '/calendar/meetings?project_id=' + encodeURIComponent(M.projectId);
    try {
      const [up, hist] = await Promise.all([
        apiSafe(base + '&scope=upcoming'),
        apiSafe(base + '&scope=history'),
      ]);
      M.upcoming = (up && up.data) || [];
      M.history = (hist && hist.data) || [];
    } catch (e) {
      M.upcoming = [];
      M.history = [];
      toast(e.message || '加载会议失败', 'err');
    }
    M.meetings = M.scope === 'history' ? M.history : M.upcoming;
    if (M.current && !M.meetings.some((m) => m.id === M.current.id)) M.current = null;
    if (!M.current && M.meetings.length) M.current = M.meetings[0];
    paintStats(root);
    paintMeetingList(root);
    paintMeeting(root);
  }

  function downloadMinutes(row, m) {
    const parts = [];
    const title = (m && m.title) || '会议纪要';
    parts.push(`# ${title}`, '', `时间：${m ? `${fmtDateTime(m.start_at)} – ${fmtDateTime(m.end_at)}` : '—'}`, '');
    if (row && row.minutes_text) parts.push('## 智能纪要', '', String(row.minutes_text).trim(), '');
    if (row && row.transcript_text) parts.push('## 逐字稿', '', String(row.transcript_text).trim(), '');
    const blob = new Blob([parts.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${title}-会议纪要.md`.replace(/[\\/:*?"<>|]/g, '_');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function renderMinutesRow(panel, row, m) {
    if (!panel) return;
    const text = String((row && row.minutes_text) || '').trim();
    const transcript = String((row && row.transcript_text) || '').trim();
    const status = (row && row.status) || 'empty';
    const fetched = row && row.fetched_at ? `检查于 ${fmtDateTime(row.fetched_at)}` : '尚未检查';
    const blocks = [];
    if (text) blocks.push(`<article><h4>智能纪要</h4><pre>${calEsc(text)}</pre></article>`);
    if (transcript) blocks.push(`<article><h4>逐字稿</h4><pre>${calEsc(transcript)}</pre></article>`);
    const empty = status === 'error'
      ? `拉取失败：${calEsc((row && row.error) || '未知原因')}`
      : `腾讯会议暂无可用纪要。若会议没有开启云录制，或纪要尚未生成，可在会后稍后重新拉取。`;
    const statusLabel = status === 'ok' ? '已归档' : status === 'error' ? '拉取失败' : '暂无纪要';
    const canDownload = canMeet('video_meeting.minutes_download') && Boolean(text || transcript);
    panel.innerHTML = `<div class="mtgv2-minutes-meta"><span class="mtgv2-min-tag ${status === 'ok' ? 'ok' : ''}">${statusLabel}</span><span>${calEsc(fetched)}</span>${row && row.access_url ? `<a href="${calEsc(row.access_url)}" target="_blank" rel="noopener">打开回顾</a>` : ''}${canDownload ? '<button class="mtgv2-link-btn" id="mtgMinutesDownload">下载纪要</button>' : ''}</div>
      <div class="mtgv2-minutes-body">${blocks.length ? blocks.join('') : `<div class="mtgv2-minutes-empty">${empty}</div>`}</div>`;
    const downloadBtn = panel.querySelector('#mtgMinutesDownload');
    if (downloadBtn) downloadBtn.onclick = () => downloadMinutes(row, m);
  }

  async function loadMinutes(root, m) {
    const panel = root.querySelector('#mtgMinutesPanel');
    if (!panel || !m) return;
    const phase = meetingPhase(m);
    if (phase === 'upcoming' || phase === 'live') {
      panel.innerHTML = `<div class="mtgv2-minutes-empty">${phase === 'live' ? '会议进行中。结束后，云端会自动从腾讯会议拉取智能纪要并归档到这里。' : '会议结束后，云端会自动从腾讯会议拉取智能纪要并归档到这里。'}</div>`;
      return;
    }
    panel.innerHTML = '<div class="mtgv2-minutes-empty loading"><i></i>正在读取云端归档…</div>';
    try {
      const cached = (await apiSafe(`/calendar/meetings/${m.id}/minutes`)).data;
      if (cached) { renderMinutesRow(panel, cached, m); return; }
      if (M.minutesLoadingFor === m.id) return;
      panel.innerHTML = '<div class="mtgv2-minutes-empty loading"><i></i>云端正在拉取腾讯会议纪要，首次可能需要 1–2 分钟…</div>';
      M.minutesLoadingFor = m.id;
      await fetchTencentMinutes(root, true);
      M.minutesLoadingFor = '';
    } catch (e) {
      panel.innerHTML = `<div class="mtgv2-minutes-empty">读取纪要失败：${calEsc(e.message || e)}</div>`;
    }
  }

  async function fetchTencentMinutes(root, silent = false) {
    const m = M.current;
    const panel = root.querySelector('#mtgMinutesPanel');
    if (!m || !panel) return;
    if (M.minutesBusy) return;
    M.minutesBusy = true;
    panel.innerHTML = '<div class="mtgv2-minutes-empty loading"><i></i>正在从腾讯会议拉取纪要…</div>';
    try {
      const res = await apiSafe(`/calendar/meetings/${m.id}/tencent/minutes`, { method: 'POST', body: {} });
      const row = res && res.data && res.data.cached;
      if (row) renderMinutesRow(panel, row, m);
      else await loadMinutes(root, m);
      m.minutes_status = row && row.status;
      m.minutes_ready = Boolean(row && row.minutes_text);
      paintMeetingList(root);
      paintStats(root);
      if (!silent) toast('会议纪要已更新');
    } catch (e) {
      const msg = e.message || '获取会议纪要失败';
      panel.innerHTML = `<div class="mtgv2-minutes-empty">拉取失败：${calEsc(msg)}<div style="margin-top:8px"><button type="button" class="btn sm subtle" id="mtgMinutesRetry">重试</button></div></div>`;
      const retry = panel.querySelector('#mtgMinutesRetry');
      if (retry) retry.onclick = () => fetchTencentMinutes(root, false);
      if (!silent) toast(msg, 'err');
    } finally {
      M.minutesBusy = false;
    }
  }

  function paintMeeting(root) {
    const detail = root.querySelector('#mtgDetail');
    if (!detail) return;
    const m = M.current;
    if (!m) {
      detail.innerHTML = `<div class="mtgv2-detail-empty"><div class="mtgv2-orb"></div><h3>选择一场会议</h3><p>左侧切换“近期 / 历史”。近期会议可本地入会与录制，历史会议可查看云端归档纪要。</p>${canMeet('video_meeting.book') ? '<button class="btn primary" id="mtgEmptyCreate">＋ 预约会议</button>' : ''}</div>`;
      const btn = detail.querySelector('#mtgEmptyCreate');
      if (btn) {
        btn.onclick = () => openTencentScheduleModal(root);
        decorateMeetingAction(btn, 'add', '预约会议', 'text');
      }
      return;
    }
    const phase = meetingPhase(m);
    const code = tencentCode(m);
    const project = (M.projects || []).find((p) => p.id === m.project_id);
    const canJoin = canMeet('video_meeting.join') && phase !== 'ended' && Boolean(code);
    const canOpenLink = canMeet('video_meeting.join') && Boolean(m.meeting_url);
    const bridgeRunning = Boolean(M.bridge && M.bridge.ok);
    detail.innerHTML = `<div class="mtgv2-detail-card">
      <header class="mtgv2-detail-head">
        <div class="mtgv2-detail-title">
          <div class="mtgv2-detail-tags"><span class="mtgv2-phase ${phase}">${phaseText(phase)}</span>${m.meeting_provider === 'tencent' ? '<span class="mtgv2-provider">腾讯会议</span>' : ''}${m.minutes_ready || m.minutes_status === 'ok' ? '<span class="mtgv2-min-tag ok">纪要已归档</span>' : ''}</div>
          <h3>${calEsc(m.title)}</h3>
          <p>${fmtDateTime(m.start_at)} – ${fmtDateTime(m.end_at)}${project ? ` · ${calEsc(project.name)}` : ''}${m.owner_name ? ` · ${calEsc(m.owner_name)}` : ''}</p>
        </div>
        <div class="mtgv2-detail-actions">
          ${canJoin ? '<button class="btn primary sm" id="mtgJoin">本地入会</button>' : (canOpenLink ? '<button class="btn primary sm" id="mtgOpen">打开会议链接</button>' : '')}
          <button class="btn subtle sm" id="mtgCopy" ${code || m.meeting_url ? '' : 'disabled'}>复制会议号</button>
          <button class="btn subtle sm" id="mtgRefreshInfo">刷新会议信息</button>
        </div>
      </header>
      <section class="mtgv2-code-card">
        <div><span class="mtgv2-code-label">会议号</span><b>${code ? prettyCode(code) : '未绑定'}</b>${m.meeting_password ? `<small>密码 ${calEsc(m.meeting_password)}</small>` : ''}</div>
        <div class="mtgv2-code-actions">
          ${code ? '<button class="mtgv2-link-btn" id="mtgCopy2">复制</button>' : ''}
          ${m.meeting_url && canOpenLink ? '<button class="mtgv2-link-btn" id="mtgOpen2">打开链接</button>' : ''}
          ${phase !== 'ended' ? `<button class="mtgv2-link-btn danger" id="mtgCloseClient" ${bridgeRunning ? '' : 'disabled'}>关闭本地客户端</button>` : ''}
        </div>
        ${!code ? `<div class="mtgv2-code-missing"><span>这场会议还没有腾讯会议号</span>${canMeet('video_meeting.book') ? '<button class="mtgv2-link-btn" id="mtgBookNow">立即预约</button>' : ''}</div>` : ''}
      </section>
      <div class="mtgv2-columns">
        <section class="mtgv2-card" ${canMeet('video_meeting.record') ? '' : 'hidden'}>
          <div class="mtgv2-card-head"><div><h4>本地录制</h4><small>在浏览器本地采集，保存到本地目录，不上传云端</small></div><span class="mtgv2-rec-status" id="mtgRecStatus">未开始录制</span></div>
          <p class="mtgv2-card-note">录音采集麦克风；录屏请选择腾讯会议窗口并勾选“分享音频”。结束后由本地连接器保存到“我的”中设置的录制目录。</p>
          <div class="mtgv2-rec-actions">
            <button class="btn subtle sm" id="mtgRecAudio" ${phase === 'ended' ? 'disabled' : ''}>开始录音</button>
            <button class="btn subtle sm" id="mtgRecScreen" ${phase === 'ended' ? 'disabled' : ''}>开始录屏</button>
            <button class="btn sm" id="mtgRecStop" disabled>停止</button>
            <button class="btn subtle sm" id="mtgRecDownload" disabled>保存录制</button>
          </div>
          <div class="mtgv2-rec-preview-host" id="mtgRecPreviewHost"></div>
        </section>
        <section class="mtgv2-card">
          <div class="mtgv2-card-head"><div><h4>会议纪要</h4><small>云端归档 · 智能纪要与逐字稿</small></div><button class="mtgv2-link-btn" id="mtgMinutesRefresh">重新拉取</button></div>
          <div class="mtgv2-minutes-panel" id="mtgMinutesPanel"><div class="mtgv2-minutes-empty loading"><i></i>读取归档…</div></div>
        </section>
      </div>
      <div class="mtgv2-note">本地入会与关闭客户端由本地连接器执行；云端只负责预约、查询和纪要归档，不会在云主机上唤起腾讯会议。</div>
    </div>`;
    const q = (s) => detail.querySelector(s);
    if (q('#mtgJoin')) q('#mtgJoin').onclick = () => joinMeeting(root);
    const openBtn = q('#mtgOpen') || q('#mtgOpen2');
    if (openBtn) openBtn.onclick = () => meetingLinkOpen(m.meeting_url);
    if (q('#mtgOpen2')) q('#mtgOpen2').onclick = () => meetingLinkOpen(m.meeting_url);
    const copy = async () => {
      if (!code) return;
      try { await navigator.clipboard.writeText(code); toast(`会议号 ${prettyCode(code)} 已复制`); }
      catch (e) { toast('复制失败，请手动选择', 'err'); }
    };
    if (q('#mtgCopy')) q('#mtgCopy').onclick = copy;
    if (q('#mtgCopy2')) q('#mtgCopy2').onclick = copy;
    if (q('#mtgRefreshInfo')) q('#mtgRefreshInfo').onclick = async () => {
      try {
        await apiSafe(`/calendar/meetings/${m.id}/tencent/refresh`, { method: 'POST', body: {} });
        toast('会议信息已刷新');
        await loadMeetings(root);
      } catch (e) { toast(e.message || '刷新会议信息失败', 'err'); }
    };
    if (q('#mtgBookNow')) q('#mtgBookNow').onclick = () => openTencentScheduleModal(root);
    if (q('#mtgCloseClient')) q('#mtgCloseClient').onclick = () => closeLocalClient(root, m);
    if (q('#mtgMinutesRefresh')) q('#mtgMinutesRefresh').onclick = () => fetchTencentMinutes(root, false);
    bindRecording(root);
    decorateMeetingActions(detail);
    loadMinutes(root, m);
  }

  async function joinMeeting(root) {
    if (!canMeet('video_meeting.join')) { toast('当前角色没有加入会议权限', 'err'); return; }
    const m = M.current;
    if (!m) return;
    const code = tencentCode(m);
    if (!code) { toast('这场会议没有腾讯会议号', 'err'); return; }
    const btn = root.querySelector('#mtgJoin');
    if (btn) btn.disabled = true;
    try {
      try {
        await bridgeFetch('/join', { method: 'POST', body: JSON.stringify({ code }) });
        toast('正在唤起本地腾讯会议客户端…');
        setTimeout(() => checkLocalBridge(root), 1200);
      } catch (bridgeError) {
        if (TM.status && TM.status.deployment === 'cloud') {
          throw new Error('本地连接器未运行，请重启客户端或运行“启动本地连接器”');
        }
        await apiSafe(`/calendar/meetings/${m.id}/tencent/join`, { method: 'POST', body: {} });
        toast('正在唤起本地腾讯会议客户端…');
        setTimeout(() => loadTencentStatus(root), 1200);
      }
    } catch (e) {
      toast(e.message || '唤起腾讯会议失败', 'err');
      if (btn) btn.disabled = false;
    }
  }

  async function closeLocalClient(root, m) {
    if (!confirm('关闭本机腾讯会议客户端？正在进行的会议会中断。')) return;
    const btn = root.querySelector('#mtgCloseClient');
    if (btn) btn.disabled = true;
    try {
      try {
        await bridgeFetch('/close', { method: 'POST', body: '{}' });
      } catch (bridgeError) {
        if (TM.status && TM.status.deployment === 'cloud') throw new Error('本地连接器未运行，请重启客户端或运行“启动本地连接器”');
        await apiSafe(`/calendar/meetings/${m.id}/tencent/close`, { method: 'POST', body: {} });
      }
      toast('本地腾讯会议客户端已关闭');
      setTimeout(() => checkLocalBridge(root), 600);
    } catch (e) {
      toast(e.message || '关闭客户端失败', 'err');
      if (btn) btn.disabled = false;
    }
  }

  window.renderCalendarPage = renderCalendarPage;
  window.refreshCalendarPage = () => {
    const page = document.querySelector('#calPage');
    if (!page) return Promise.resolve();
    return Promise.all([loadEvents(), loadAttendance()]).then(() => paint(document)).catch(() => {});
  };
  window.renderCollabMeetingPage = renderCollabMeetingPage;
  window.openCalendarEventModal = openCalendarEventModal;
})();
