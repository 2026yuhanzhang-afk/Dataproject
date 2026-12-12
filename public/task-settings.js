/* 系统设置 · 任务设置：任务列表、编辑弹窗、详情与运行日志 */
(function () {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = (path, opts) => window.api(path, opts);
  const toast = (msg, kind) => { if (typeof window.kbTip === 'function') window.kbTip(msg, kind); };
  const TS = window.__taskSettingsState || (window.__taskSettingsState = { view: 'list', taskId: null, tab: 'list' });
  const MINUTES = [0, 15, 30, 45];
  const WEEKDAYS = [['1', '周一'], ['2', '周二'], ['3', '周三'], ['4', '周四'], ['5', '周五'], ['6', '周六'], ['7', '周日']];
  const STATUS = {
    success: ['成功', 'ok'], failed: ['失败', 'danger'], running: ['运行中', 'running'],
    dispatched: ['已分派', 'info'],
  };  let cache = { agents: [], mcps: [], skills: [], personal_agent: null };
  let host = null;
  let scope = 'system';
  const apiBase = () => (scope === 'personal' ? '/personal/tasks' : '/system/tasks');
  const isPersonal = () => scope === 'personal';
  const scriptLabel = (lang) => (lang === 'python' ? 'Python' : 'Node.js');
  const scriptFile = (lang) => (lang === 'python' ? 'script.py' : 'script.mjs');

  const when = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  };
  const duration = (ms) => {
    const n = Number(ms || 0);
    if (!n) return '—';
    if (n < 1000) return `${n} ms`;
    if (n < 60000) return `${(n / 1000).toFixed(1)} s`;
    return `${Math.round(n / 60000)} min`;
  };
  const modeTag = (r) => `<span class="task-mode-tag ${r.mode === 'agent' ? 'agent' : 'program'}">${r.mode === 'agent' ? '智能体' : '程序'}</span>`;
  const statusTag = (status) => {
    if (!status) return '<span class="task-status muted">未执行</span>';
    const [label, kind] = STATUS[status] || [status, 'muted'];
    return `<span class="task-status ${kind}">${esc(label)}</span>`;
  };
  const triggerLabel = (type) => (type === 'manual' ? '手动执行' : (type === 'event' ? '条件触发' : '定时执行'));
  const scheduleOptions = (selected) => [
    ['day', '每天'], ['week', '每周'], ['month', '每月'], ['quarter', '每季'], ['year', '每年'], ['condition', '条件触发'],
  ].map(([v, l]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${l}</option>`).join('');
  const hourOptions = (selected) => Array.from({ length: 24 }, (_, i) => `<option value="${i}" ${Number(selected) === i ? 'selected' : ''}>${String(i).padStart(2, '0')}</option>`).join('');
  const minuteOptions = (selected) => MINUTES.map((i) => `<option value="${i}" ${Number(selected) === i ? 'selected' : ''}>${String(i).padStart(2, '0')}</option>`).join('');
  const timeOptions = (hour, minute) => Array.from({ length: 96 }, (_, i) => {
    const h = Math.floor(i / 4);
    const m = (i % 4) * 15;
    const value = `${h}:${m}`;
    const selected = Number(hour) === h && Number(minute) === m;
    return `<option value="${value}" ${selected ? 'selected' : ''}>${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}</option>`;
  }).join('');
  const weekdayOptions = (selected) => WEEKDAYS.map(([v, l]) => `<option value="${v}" ${String(selected) === v ? 'selected' : ''}>${l}</option>`).join('');
  const monthOptions = (selected) => Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${Number(selected) === i + 1 ? 'selected' : ''}>${i + 1} 月</option>`).join('');
  const daysInMonth = (month) => new Date(2025, Number(month || 1), 0).getDate();
  const dayOptions = (freq, selected, month) => {
    const max = freq === 'quarter' ? 46 : (freq === 'year' ? daysInMonth(month) : 16);
    return Array.from({ length: max }, (_, i) => `<option value="${i + 1}" ${Number(selected) === i + 1 ? 'selected' : ''}>${i + 1} 日</option>`).join('');
  };

  function taskSummaryText(r) {
    return r.schedule_text || '—';
  }

  function formSnapshot(mask) {
    return JSON.stringify(Array.from(mask.querySelectorAll('input,select,textarea')).map((el, i) => [
      el.id || el.name || el.dataset.f || i,
      el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value,
    ]));
  }

  function previewText(v) {
    if (v.frequency === 'condition') {
      return v.trigger_condition ? `条件触发 · ${v.trigger_condition}` : '条件触发 · 待填写触发条件';
    }
    const time = `${String(v.hour).padStart(2, '0')}:${String(v.minute).padStart(2, '0')}`;
    if (v.frequency === 'day') return `每天 ${time}`;
    if (v.frequency === 'week') return `每${WEEKDAYS.find((x) => x[0] === String(v.weekday))?.[1] || '周一'} ${time}`;
    if (v.frequency === 'month') return `每月${v.day_type === 'last' ? `倒数第 ${v.day} 日` : `第 ${v.day} 日`} ${time}`;
    if (v.frequency === 'quarter') return `每季${v.day_type === 'last' ? `倒数第 ${v.day} 日` : `第 ${v.day} 日`} ${time}`;
    if (v.frequency === 'year') return `每年 ${v.month || 1} 月 ${v.day || 1} 日 ${time}`;
    return `每年 ${v.month || 1} 月 ${v.day || 1} 日 ${time}`;
  }

  function renderScheduleFields(freq, t) {
    const f = freq || 'day';
    const timeField = `<label class="task-field"><span>执行时间</span><select id="taskTime">${timeOptions(t.hour ?? 9, t.minute ?? 0)}</select><small>精确到 15 分钟</small></label>`;
    if (f === 'condition') {
      return `<label class="task-field task-condition-field"><span>触发条件</span>
          <textarea id="taskCondition" rows="4" placeholder="例如：当新增投资记录或退出记录时，自动生成一份交易归档清单">${esc(t.trigger_condition || '')}</textarea>
          <small>保存后由 AI 根据这段描述生成监听脚本，通过系统工具箱的「事件监听器」自动触发。</small>
        </label>
        <div class="task-condition-note"><b>被动触发</b><span>不按固定时间运行；事件到达并命中条件时执行一次，运行记录会计入下方日志。</span></div>`;
    }
    if (f === 'week') {
      return `<label class="task-field"><span>星期</span><select id="taskWeekday">${weekdayOptions(t.weekday || 1)}</select></label>${timeField}`;
    }
    if (f === 'year') {
      const month = Number(t.month || 1);
      return `<label class="task-field"><span>月份</span><select id="taskMonth">${monthOptions(month)}</select></label>
        <label class="task-field"><span>日期</span><select id="taskDay">${dayOptions('year', t.day || 1, month)}</select></label>${timeField}`;
    }
    if (f === 'month' || f === 'quarter') {
      const unit = f === 'quarter' ? '每季' : '每月';
      return `<label class="task-field"><span>日期类型</span><select id="taskDayType">
          <option value="day" ${t.day_type !== 'last' ? 'selected' : ''}>${unit}正数</option>
          <option value="last" ${t.day_type === 'last' ? 'selected' : ''}>${unit}倒数</option>
        </select></label>
        <label class="task-field"><span>天数</span><select id="taskDay">${dayOptions(f, t.day || 1)}</select></label>${timeField}`;
    }
    return `<div class="task-day-only">每天执行，无需额外设置日期。</div>${timeField}`;
  }

  function readForm(mask) {
    const q = (s) => mask.querySelector(s);
    const mode = q('input[name="taskMode"]:checked')?.value || 'program';
    const timeValue = q('#taskTime')?.value || '';
    const [timeHour, timeMinute] = timeValue.split(':').map((x) => Number(x));
    const v = {
      name: q('#taskName')?.value.trim() || '',
      description: q('#taskDesc')?.value.trim() || '',
      mode,
      enabled: q('#taskEnabled')?.value === 'active',
      frequency: q('#taskFreq')?.value || 'day',
      hour: Number.isFinite(timeHour) ? timeHour : Number(q('#taskHour')?.value || 0),
      minute: Number.isFinite(timeMinute) ? timeMinute : Number(q('#taskMinute')?.value || 0),
      month: q('#taskMonth') ? Number(q('#taskMonth').value) : null,
      day: q('#taskDay') ? Number(q('#taskDay').value) : null,
      day_type: q('#taskDayType')?.value || 'day',
      weekday: q('#taskWeekday') ? Number(q('#taskWeekday').value) : null,
      trigger_condition: q('#taskCondition')?.value.trim() || '',
      agent_id: q('#taskAgent')?.value || null,
      mcp_ids: [...mask.querySelectorAll('input[name="taskMcp"]:checked')].map((x) => x.value),
      skill_ids: [...mask.querySelectorAll('input[name="taskSkill"]:checked')].map((x) => x.value),
      program_code: q('#taskCode')?.value || '',
      script_language: q('#taskLang')?.value || 'node',
    };
    if (v.frequency === 'condition') v.mode = 'program';
    return v;
  }

  function updatePreview(mask) {
    const el = mask.querySelector('#taskPreview');
    if (!el) return;
    const v = readForm(mask);
    el.textContent = previewText(v);
    const hint = mask.querySelector('#taskPreviewHint');
    if (hint) {
      hint.textContent = v.frequency === 'condition'
        ? '保存后由 AI 生成监听脚本，事件监听器命中时执行。'
        : '保存后按服务器时间计算下次执行。';
    }
  }

  function bindSchedule(mask, initial) {
    const freq = mask.querySelector('#taskFreq');
    const dateHost = mask.querySelector('#taskDateFields');
    const syncMode = () => {
      const condition = freq.value === 'condition';
      const agentRadio = mask.querySelector('input[name="taskMode"][value="agent"]');
      const programRadio = mask.querySelector('input[name="taskMode"][value="program"]');
      const agentLabel = agentRadio?.closest('label');
      if (agentRadio) agentRadio.disabled = condition;
      if (agentLabel) agentLabel.classList.toggle('disabled', condition);
      if (condition && programRadio) programRadio.checked = true;
      mask.querySelectorAll('.task-mode-switch label').forEach((label) => {
        label.classList.toggle('on', label.querySelector('input')?.checked);
      });
      const programPanel = mask.querySelector('#taskProgramPanel');
      const agentPanel = mask.querySelector('#taskAgentPanel');
      if (programPanel) programPanel.hidden = false;
      if (agentPanel) agentPanel.hidden = true;
      const lang = mask.querySelector('#taskLang');
      if (lang) {
        if (condition) lang.value = 'node';
        lang.disabled = condition;
      }
    };
    const rerender = () => {
      const f = freq.value;
      const current = readForm(mask);
      const seed = dateHost.childElementCount ? current : initial;
      dateHost.innerHTML = renderScheduleFields(f, seed);
      dateHost.querySelectorAll('select,input,textarea').forEach((x) => {
        x.addEventListener('input', () => updatePreview(mask));
        x.addEventListener('change', () => updatePreview(mask));
      });
      syncMode();
      updatePreview(mask);
    };
    dateHost.addEventListener('change', (e) => {
      if (e.target.id !== 'taskMonth') return;
      const dayEl = dateHost.querySelector('#taskDay');
      if (!dayEl) return;
      const max = daysInMonth(e.target.value);
      const next = Math.min(Number(dayEl.value) || 1, max);
      dayEl.innerHTML = dayOptions('year', next, e.target.value);
      updatePreview(mask);
    });
    freq.addEventListener('change', rerender);
    rerender();
  }

  function bindMode(mask) {
    const panels = { program: mask.querySelector('#taskProgramPanel'), agent: mask.querySelector('#taskAgentPanel') };
    const sync = () => {
      const mode = mask.querySelector('input[name="taskMode"]:checked')?.value || 'program';
      panels.program.hidden = mode !== 'program';
      panels.agent.hidden = mode !== 'agent';
      mask.querySelectorAll('.task-mode-switch label').forEach((label) => {
        label.classList.toggle('on', label.querySelector('input')?.value === mode);
      });
      updatePreview(mask);
    };
    mask.querySelectorAll('input[name="taskMode"]').forEach((x) => x.addEventListener('change', sync));
    sync();
  }

  function bindScriptLang(mask) {
    const sel = mask.querySelector('#taskLang');
    if (!sel) return;
    const sync = () => {
      const lang = sel.value;
      const file = mask.querySelector('#taskCodeFile');
      const runtime = mask.querySelector('#taskCodeRuntime');
      const hint = mask.querySelector('#taskCodeHint');
      if (file) file.textContent = scriptFile(lang);
      if (runtime) runtime.textContent = scriptLabel(lang);
      if (hint) {
        hint.innerHTML = lang === 'python'
          ? 'Python 脚本以 <code>python</code> 解释器执行，可使用标准库。可通过环境变量 <code>TASK_ID</code>、<code>TASK_NAME</code>、<code>TASK_RUN_AT</code>、<code>TASK_ACTION_URL</code>、<code>TASK_ACTION_SECRET</code> 读取任务上下文。脚本最长运行 5 分钟，输出会写入运行日志。'
          : '可用内置动作：<code>runAction(\'system_backup\')</code> 生成数据备份；<code>runAction(\'attendance_monthly\')</code> 生成上月度考勤汇总。脚本最长运行 5 分钟，输出会写入运行日志。';
      }
    };
    sel.addEventListener('change', sync);
    sync();
  }

  function openEditor(task, onSaved) {
    const t = task || {
      name: '', description: '', mode: 'program', enabled: true, frequency: 'day',
      hour: 9, minute: 0, day_type: 'day', day: 1, weekday: 1, month: 1, trigger_condition: '',
      agent_id: isPersonal() ? (cache.personal_agent?.id || '') : '', mcp_ids: [], skill_ids: [],
      program_code: '', script_language: 'node',
    };
    const editing = Boolean(task && task.id);
    const noun = isPersonal() ? '个人任务' : '任务';
    const saveLabel = editing ? '保存修改' : `创建${noun}`;
    const saveIcon = (window.uiGlobalActionIconSvg && window.uiGlobalActionIconSvg('save'))
      || (window.OA_LIST_ICONS && window.OA_LIST_ICONS.save)
      || '';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal task-modal" data-uf-guard-installed="1">
      <div class="modal-head task-modal-head">
        <h3>${editing ? `编辑${noun}` : `新建${noun}`}</h3>
        <button class="dm-pen gact-textbtn" data-gact="save" type="button" id="taskSave" title="${esc(saveLabel)}" aria-label="${esc(saveLabel)}"><span class="gact-inline-ico">${saveIcon}</span><span class="gact-inline-label">${esc(saveLabel)}</span></button>
        <button type="button" class="x" data-x-close title="关闭">✕</button>
      </div>
      <div class="task-modal-body">
        ${taskEditorLayoutHtml(t)}
      </div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    const form = mask.querySelector('.task-editor-form');
    const saveBtn = mask.querySelector('#taskSave');
    if (window.decorateGlobalActionElement) {
      window.decorateGlobalActionElement(saveBtn, 'save', { mode: 'text', label: saveLabel });
    }
    const saveBtnLabel = saveBtn.querySelector('.gact-inline-label');
    const xBtn = mask.querySelector('[data-x-close]');
    const err = mask.querySelector('#taskErr');
    let saving = false;
    let asking = false;
    bindTaskForm(form, t);
    bindTaskAssistant(mask, form, t);
    const baseState = formSnapshot(form);

    const save = async () => {
      if (saving) return false;
      err.textContent = '';
      const v = readForm(form);
      if (!v.name) { err.textContent = '请填写任务名称'; return false; }
      if (v.frequency === 'condition' && !v.trigger_condition) { err.textContent = '条件触发任务需要填写触发条件'; return false; }
      if (v.mode === 'program' && v.frequency !== 'condition' && !v.program_code.trim()) { err.textContent = '程序任务需要填写脚本代码'; return false; }
      if (v.mode === 'agent' && !v.agent_id) { err.textContent = isPersonal() ? '个人助理 Agent 未配置，暂时无法创建智能体任务' : '请选择执行任务的智能体'; return false; }
      if (v.mode === 'agent' && !v.description) { err.textContent = '智能体任务需要填写任务描述'; return false; }
      if (v.frequency === 'year' && v.month === 2 && v.day === 29) { err.textContent = '年度任务不能设置在 2 月 29 日'; return false; }
      saving = true;
      saveBtn.disabled = true;
      xBtn.disabled = true;
      saveBtn.title = '保存中…';
      saveBtn.setAttribute('aria-label', '保存中…');
      if (saveBtnLabel) saveBtnLabel.textContent = '保存中…';
      try {
        const r = await api(editing ? `${apiBase()}/${task.id}` : apiBase(), {
          method: editing ? 'PATCH' : 'POST', body: v,
        });
        close();
        toast(v.frequency === 'condition'
          ? (editing ? '条件任务已更新，监听脚本已重新生成' : '条件任务已创建，AI 已生成监听脚本')
          : (editing ? `${noun}已更新` : `${noun}已创建`));
        if (typeof onSaved === 'function') await onSaved(r.data);
        else if (TS.view === 'detail' && TS.taskId) await renderDetail(host, TS.taskId);
        else await renderList(host);
        return true;
      } catch (e) {
        err.textContent = e.message || '保存失败';
        return false;
      } finally {
        if (mask.isConnected) {
          saving = false;
          saveBtn.disabled = false;
          xBtn.disabled = false;
          saveBtn.title = saveLabel;
          saveBtn.setAttribute('aria-label', saveLabel);
          if (saveBtnLabel) saveBtnLabel.textContent = saveLabel;
        }
      }
    };
    saveBtn.addEventListener('click', save);

    const requestClose = async () => {
      if (saving || asking) return;
      if (formSnapshot(form) === baseState) { close(); return; }
      asking = true;
      const choice = await DetailModalKit.askExitSave();
      asking = false;
      if (choice === 'save') await save();
      else if (choice === 'discard') close();
    };
    xBtn.addEventListener('click', requestClose);
    mask.addEventListener('click', (e) => { if (e.target === mask) requestClose(); });
  }

  async function confirmDelete(task, onDone) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal" style="max-width:430px">
      <div class="modal-head"><h3>删除${isPersonal() ? '个人任务' : '任务'}</h3><button class="x" data-close>✕</button></div>
      <div class="modal-body"><div class="task-delete-note">确定删除「<b>${esc(task.name)}</b>」及其全部运行日志？删除后不可恢复。</div><div class="task-error" id="taskDelErr"></div></div>
      <div class="modal-foot"><button class="btn subtle" data-close>取消</button><button class="btn" id="taskDelOk" style="background:#b42318;border-color:#b42318">确认删除</button></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
    mask.querySelector('#taskDelOk').addEventListener('click', async () => {
      try {
        await api(`${apiBase()}/${task.id}`, { method: 'DELETE' });
        close();
        toast('任务已删除');
        if (typeof onDone === 'function') await onDone();
      } catch (e) { mask.querySelector('#taskDelErr').textContent = e.message; }
    });
  }

  async function runTask(task, onDone) {
    try {
      const r = await api(`${apiBase()}/${task.id}/run`, { method: 'POST' });
      const status = r.data?.status;
      toast(status === 'dispatched' ? '任务已分派给智能体' : '任务执行完成');
      if (typeof onDone === 'function') await onDone(r.data);
    } catch (e) {
      toast(e.message || '任务执行失败', 'err');
      if (typeof onDone === 'function') await onDone(null);
    }
  }

  async function toggleTaskEnabled(task, onDone) {
    const enabled = !task.enabled;
    try {
      await api(`${apiBase()}/${task.id}/enabled`, { method: 'PATCH', body: { enabled } });
      toast(enabled ? '任务已启用' : '任务已停用');
      if (typeof onDone === 'function') await onDone();
    } catch (e) {
      toast(e.message || '状态切换失败', 'err');
      if (typeof onDone === 'function') await onDone(null);
    }
  }

  function taskDraftError(v) {
    if (!v.name) return '请填写任务名称';
    if (v.frequency === 'condition' && !v.trigger_condition) return '条件触发任务需要填写触发条件';
    if (v.mode === 'program' && v.frequency !== 'condition' && !String(v.program_code || '').trim()) return '程序任务需要填写脚本代码';
    if (v.mode === 'agent' && !v.agent_id) return isPersonal() ? '个人助理 Agent 未配置，暂时无法创建智能体任务' : '请选择执行任务的智能体';
    if (v.mode === 'agent' && !v.description) return '智能体任务需要填写任务描述';
    if (v.frequency === 'year' && v.month === 2 && v.day === 29) return '年度任务不能设置在 2 月 29 日';
    return '';
  }

  function editorFieldsHtml(t) {
    const mcpHtml = cache.mcps.map((m) => `<label class="task-check"><input type="checkbox" name="taskMcp" value="${esc(m.id)}" ${t.mcp_ids?.includes(m.id) ? 'checked' : ''} /><span>${esc(m.name)}</span><small>${esc(m.transport || '')}</small></label>`).join('') || '<div class="task-empty-pick">暂无可用 MCP</div>';
    const skillHtml = cache.skills.map((s) => `<label class="task-check"><input type="checkbox" name="taskSkill" value="${esc(s.id)}" ${t.skill_ids?.includes(s.id) ? 'checked' : ''} /><span>${esc(s.name)}</span><small>${esc(s.category || '')}</small></label>`).join('') || '<div class="task-empty-pick">暂无可用 Skill</div>';
    const agentHtml = cache.agents.map((a) => `<option value="${esc(a.id)}" ${a.id === t.agent_id ? 'selected' : ''}>${esc(a.name)} · ${esc(a.role || '')}</option>`).join('');
    const personalName = cache.personal_agent?.name || '个人助理';
    const agentPicker = isPersonal()
      ? `<label class="task-field"><span>执行 Agent</span><div class="task-fixed-agent"><b>${esc(personalName)}</b><small>个人任务固定由个人助理执行</small></div><input type="hidden" id="taskAgent" value="${esc(cache.personal_agent?.id || '')}" /></label>`
      : `<label class="task-field"><span>选择智能体</span><select id="taskAgent"><option value="">请选择智能体</option>${agentHtml}</select></label>`;
    return `<div class="task-error" id="taskErr"></div>
      <div class="task-section">
        <div class="task-section-title">基本信息</div>
        <div class="task-grid two">
          <label class="task-field"><span>任务名称</span><input id="taskName" maxlength="80" value="${esc(t.name)}" placeholder="例如：前沿跟踪" /></label>
          <label class="task-field"><span>状态</span><select id="taskEnabled" ${t.system_locked ? 'disabled title="系统任务不可停用"' : ''}><option value="active" ${t.enabled !== false ? 'selected' : ''}>启用</option>${t.system_locked ? '' : `<option value="inactive" ${t.enabled === false ? 'selected' : ''}>停用</option>`}</select>${t.system_locked ? '<small>系统任务固定启用，不可停用</small>' : ''}</label>
        </div>
        <label class="task-field"><span>任务描述</span><textarea id="taskDesc" rows="3" placeholder="请描述这个任务的用途">${esc(t.description || '')}</textarea><small>说明用途、处理对象和期望输出；智能体任务会作为任务提示词。</small></label>
      </div>

      <div class="task-section">
        <div class="task-section-title">运行时机</div>
        <div class="task-grid schedule">
          <label class="task-field"><span>运行时机</span><select id="taskFreq">${scheduleOptions(t.frequency || 'day')}</select></label>
          <div id="taskDateFields" class="task-date-fields"></div>
        </div>
        <div class="task-preview">当前设置：<b id="taskPreview"></b><span id="taskPreviewHint">保存后按服务器时间计算下次执行。</span></div>
      </div>

      <div class="task-section">
        <div class="task-section-title">执行方式</div>
        <div class="task-mode-switch">
          <label class="${t.mode !== 'agent' ? 'on' : ''}"><input type="radio" name="taskMode" value="program" ${t.mode !== 'agent' ? 'checked' : ''} /><b>程序</b><small>运行 Node.js / Python 脚本</small></label>
          <label class="${t.mode === 'agent' ? 'on' : ''}"><input type="radio" name="taskMode" value="agent" ${t.mode === 'agent' ? 'checked' : ''} /><b>智能体</b><small>交给 Agent 执行</small></label>
        </div>
        <div id="taskProgramPanel" class="task-mode-panel">
          <label class="task-field task-lang-field"><span>脚本语言</span><select id="taskLang">
            <option value="node" ${t.script_language !== 'python' ? 'selected' : ''}>Node.js（ESM）</option>
            <option value="python" ${t.script_language === 'python' ? 'selected' : ''}>Python 3</option>
          </select></label>
          <div class="task-code-wrap">
            <div class="task-code-head"><span id="taskCodeFile">${scriptFile(t.script_language)}</span><span id="taskCodeRuntime">${scriptLabel(t.script_language)}</span></div>
            <textarea id="taskCode" spellcheck="false" placeholder="在这里编写任务脚本…">${esc(t.program_code || '')}</textarea>
          </div>
          <div class="task-hint" id="taskCodeHint">可用内置动作：<code>runAction('system_backup')</code> 生成数据备份；<code>runAction('attendance_monthly')</code> 生成上月度考勤汇总。脚本最长运行 5 分钟，输出会写入运行日志。</div>
        </div>
        <div id="taskAgentPanel" class="task-mode-panel" hidden>
          ${agentPicker}
          <div class="task-pick-block"><div class="task-pick-title">MCP <em>可选</em></div><div class="task-pick-list">${mcpHtml}</div></div>
          <div class="task-pick-block"><div class="task-pick-title">Skill <em>可选</em></div><div class="task-pick-list">${skillHtml}</div></div>
        </div>
      </div>`;
  }

  function bindTaskForm(mask, t, onDirty) {
    bindMode(mask);
    bindScriptLang(mask);
    bindSchedule(mask, t);
    const growTextareas = () => {
      mask.querySelectorAll('textarea').forEach((el) => {
        if (!el.offsetParent) return;
        el.style.height = 'auto';
        const min = el.id === 'taskCode' ? 210 : 70;
        el.style.height = `${Math.max(el.scrollHeight + 2, min)}px`;
      });
    };
    growTextareas();
    mask.querySelectorAll('textarea').forEach((el) => el.addEventListener('input', growTextareas));
    mask.querySelectorAll('input[name="taskMode"]').forEach((el) => el.addEventListener('change', () => setTimeout(growTextareas, 0)));
    if (typeof onDirty === 'function') {
      mask.addEventListener('input', onDirty);
      mask.addEventListener('change', onDirty);
    }
    return { growTextareas };
  }

  function taskAssistantPanelHtml() {
    const personal = isPersonal();
    const label = personal ? '个人助理' : '系统任务助理';
    const intro = personal
      ? '描述你想交给个人助理的任务。我会先按个人任务权限表校验是否越权，再生成任务描述、执行方式和 Skill 草案。'
      : '描述这个系统任务。我会校验是否会删除程序、配置、数据、知识库或项目文件，再生成安全的任务草案。';
    const chips = personal
      ? ['每天汇总未读邮件，标记重要邮件并生成摘要', '每周整理我的日程，发现冲突时提醒我', '每月统计发票并归档，然后发起报销']
      : ['每月清理超过 180 天的历史对话并生成报告', '每周检查系统任务运行状态并汇总失败原因'];
    return `<aside class="task-assistant-panel" data-task-assistant>
      <div class="task-assistant-head">
        <span class="task-assistant-avatar">AI</span>
        <div class="task-assistant-id"><b>${label}</b><small>${personal ? '权限校验 · 任务草案 · 程序 / Skill 建议' : '安全边界校验 · 程序 / Skill 建议'}</small></div>
        <span class="task-assistant-badge">权限已就绪</span>
      </div>
      <div class="task-assistant-feed" data-assistant-feed>
        <div class="task-assistant-msg assistant"><div class="task-assistant-bubble">${esc(intro)}</div></div>
      </div>
      <div class="task-assistant-chips">${chips.map((x) => `<button type="button" data-assistant-chip="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <div class="task-assistant-composer">
        <textarea data-assistant-input rows="3" placeholder="${personal ? '描述你的任务，例如：每天汇总未读邮件并提醒我处理…' : '描述这个系统任务…'}"></textarea>
        <button type="button" class="task-assistant-send" data-assistant-send title="发送" aria-label="发送">${globalIconSvg('send')}</button>
      </div>
    </aside>`;
  }

  function taskEditorLayoutHtml(t) {
    return `<div class="task-editor-layout">
      <div class="task-editor-form">${editorFieldsHtml(t)}</div>
      ${taskAssistantPanelHtml()}
    </div>`;
  }

  function assistantTextHtml(text) {
    return esc(text).replace(/\n/g, '<br>');
  }

  function appendAssistantMessage(feed, role, text) {
    const row = document.createElement('div');
    row.className = `task-assistant-msg ${role}`;
    const bubble = document.createElement('div');
    bubble.className = 'task-assistant-bubble';
    bubble.innerHTML = assistantTextHtml(text);
    row.appendChild(bubble);
    feed.appendChild(row);
    feed.scrollTop = feed.scrollHeight;
    return bubble;
  }

  function applyAssistantSuggestion(form, suggestion) {
    const nameEl = form.querySelector('#taskName');
    const descEl = form.querySelector('#taskDesc');
    if (suggestion.name && nameEl && !nameEl.value.trim()) nameEl.value = suggestion.name;
    if (descEl) descEl.value = suggestion.description || '';
    const modeEl = form.querySelector(`input[name="taskMode"][value="${suggestion.mode}"]`);
    if (modeEl && !modeEl.checked) {
      modeEl.checked = true;
      modeEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const codeEl = form.querySelector('#taskCode');
    if (suggestion.program_code && codeEl) {
      codeEl.value = suggestion.program_code;
      codeEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const agentEl = form.querySelector('#taskAgent');
    if (agentEl && !agentEl.value) {
      const hay = `${suggestion.name || ''} ${suggestion.description || ''}`;
      const hints = [
        ['归档', ['归档', '清理历史', '历史对话']],
        ['前沿', ['前沿', '资讯', '跟踪']],
        ['科学家', ['科学家', '学者']],
        ['审批', ['审批', '用印']],
        ['投研', ['投研', '行业研究', '立项']],
      ];
      const hit = hints.find(([, words]) => words.some((w) => hay.includes(w)));
      const opt = hit && Array.from(agentEl.options).find((o) => o.value && o.textContent.includes(hit[0]));
      if (opt) {
        agentEl.value = opt.value;
        agentEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    [nameEl, descEl].filter(Boolean).forEach((el) => el.dispatchEvent(new Event('input', { bubbles: true })));
    toast('已填入左侧表单，请检查后保存');
  }

  function addAssistantActions(bubble, suggestion) {
    const actions = document.createElement('div');
    actions.className = 'task-assistant-actions';
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.className = 'task-assistant-action primary';
    apply.textContent = '填入左侧表单';
    apply.addEventListener('click', () => {
      const form = bubble.closest('[data-task-editor]')?.querySelector('.task-editor-form')
        || bubble.closest('.task-editor-layout')?.querySelector('.task-editor-form');
      const target = form || bubble.closest('.task-editor-layout')?.parentElement;
      if (target) applyAssistantSuggestion(target, suggestion);
    });
    actions.appendChild(apply);
    if (suggestion.program_code) {
      const copyCode = document.createElement('button');
      copyCode.type = 'button';
      copyCode.className = 'task-assistant-action';
      copyCode.textContent = '复制程序脚本';
      copyCode.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(suggestion.program_code); toast('程序脚本已复制'); } catch { toast('复制失败', 'err'); }
      });
      actions.appendChild(copyCode);
    }
    if (suggestion.skill_draft) {
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.className = 'task-assistant-action';
      copy.textContent = '复制 Skill 草案';
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(suggestion.skill_draft); toast('Skill 草案已复制'); } catch { toast('复制失败', 'err'); }
      });
      actions.appendChild(copy);
    }
    bubble.appendChild(actions);
  }

  function bindTaskAssistant(mask, form, task) {
    const panel = mask.querySelector('[data-task-assistant]');
    if (!panel) return;
    const feed = panel.querySelector('[data-assistant-feed]');
    const input = panel.querySelector('[data-assistant-input]');
    const sendBtn = panel.querySelector('[data-assistant-send]');
    if (sendBtn && window.decorateGlobalActionElement) window.decorateGlobalActionElement(sendBtn, 'send', { mode: 'icon', label: '发送' });
    let busy = false;
    const setBusy = (v) => {
      busy = v;
      sendBtn.disabled = v;
      input.disabled = v;
      sendBtn.classList.toggle('is-busy', v);
    };
    const send = async (raw) => {
      if (busy) return;
      const content = String(raw == null ? input.value : raw).trim();
      if (!content) { input.focus(); return; }
      appendAssistantMessage(feed, 'user', content);
      input.value = '';
      setBusy(true);
      const typing = appendAssistantMessage(feed, 'assistant', '正在校验权限并生成任务草案…');
      typing.closest('.task-assistant-msg')?.classList.add('typing');
      try {
        const r = await api('/task-assistant/analyze', {
          method: 'POST',
          body: { scope: isPersonal() ? 'personal' : 'system', content, task_id: task?.id || null },
        });
        typing.closest('.task-assistant-msg')?.remove();
        const d = r.data || {};
        const bubble = appendAssistantMessage(feed, 'assistant', d.reply || '已完成分析');
        if (d.suggestion) addAssistantActions(bubble, d.suggestion);
      } catch (e) {
        typing.closest('.task-assistant-msg')?.remove();
        appendAssistantMessage(feed, 'assistant', `分析失败：${e.message || '请稍后重试'}`);
      } finally {
        setBusy(false);
        input.focus();
      }
    };
    sendBtn.addEventListener('click', () => send());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    panel.querySelectorAll('[data-assistant-chip]').forEach((chip) => {
      chip.addEventListener('click', () => send(chip.dataset.assistantChip || chip.textContent));
    });
  }

  async function openTaskPermissions() {
    const icon = (window.uiTableActionIconSvg && window.uiTableActionIconSvg('info'))
      || '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.3"/><path d="M8 7.2v4"/><path d="M8 4.8h.01"/></svg>';
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal task-perm-modal">
      <div class="modal-head">
        <h3>个人任务权限说明</h3>
        <button type="button" class="x" title="关闭">✕</button>
      </div>
      <div class="task-perm-body"><div class="task-perm-loading">正在加载权限表…</div></div>
    </div>`;
    document.body.appendChild(mask);
    const close = () => mask.remove();
    mask.querySelector('.modal-head .x').addEventListener('click', close);
    mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
    const body = mask.querySelector('.task-perm-body');
    try {
      const r = await api('/personal/task-permissions');
      const d = r.data || {};
      const icons = `<span class="task-perm-ico">${icon}</span>`;
      body.innerHTML = `<div class="task-perm-lead">个人任务仅允许操作当前登录用户本人的数据。Agent 创建或执行任务时会按这张表校验；程序任务在保存和执行前也会拒绝删除文件、破坏性数据库语句等危险操作。</div>
        <section class="task-perm-section">
          <h4>允许的权限</h4>
          <div class="task-perm-list allow">${(d.permissions || []).map((p) => `<div class="task-perm-item">${icons}<div><b>${esc(p.label)}</b><p>${esc(p.detail)}</p></div></div>`).join('')}</div>
        </section>
        <section class="task-perm-section">
          <h4>禁止事项</h4>
          <div class="task-perm-list deny">${(d.denied || []).map((x) => `<div class="task-perm-item"><span class="task-perm-ico">✕</span><div><p>${esc(x)}</p></div></div>`).join('')}</div>
        </section>
        <div class="task-perm-note"><b>差旅与支付</b><span>可接入携程商旅 MCP 查询和预订差旅，但不接入支付。付款环节必须由用户接管，例如以弹窗形式跳出支付码。</span></div>`;
    } catch (e) {
      body.innerHTML = `<div class="task-perm-loading">权限表加载失败：${esc(e.message || '请稍后重试')}</div>`;
    }
  }

  function detailSummaryHtml(t) {
    const freqText = t.frequency === 'condition' ? '条件触发' : esc(t.schedule_text || previewText(t));
    const nextText = t.frequency === 'condition' ? '监听中' : (t.next_run_at ? when(t.next_run_at) : '保存后按服务器时间计算');
    return `<div class="task-sim-summary">
      <div class="task-sim-summary-kicker">原始详情</div>
      <div class="task-sim-summary-title">${esc(t.name || '未命名任务')}</div>
      <div class="task-sim-summary-desc">${esc(t.description || '暂无任务描述')}</div>
      <div class="task-sim-facts">
        <div><span>执行方式</span><b>${t.mode === 'agent' ? '智能体任务' : '程序任务'}</b></div>
        <div><span>启动频率</span><b>${freqText}</b></div>
        <div><span>下次执行</span><b>${esc(nextText)}</b></div>
        <div><span>任务状态</span><b>${t.enabled === false ? '已停用' : '已启用'}</b></div>
      </div>
      ${t.frequency === 'condition' ? `<div class="task-sim-condition"><span>触发条件</span><p>${esc(t.trigger_condition || '未填写')}</p></div>` : ''}
    </div>`;
  }

  function detailInnerHtml(t, runs) {
    const config = t.mode === 'program'
      ? `<div class="task-config-code"><div class="task-config-code-head"><span>${scriptFile(t.script_language)} · ${scriptLabel(t.script_language)}</span><button class="btn tiny" id="taskCopyCode">复制</button></div><pre>${esc(t.program_code || '')}</pre></div>`
      : `<div class="task-config-list">
          <div><span>智能体</span><b>${esc(t.agent_name || '—')}</b></div>
          <div><span>MCP</span><b>${esc((t.mcp_names || []).join('、') || '未选择')}</b></div>
          <div><span>Skill</span><b>${esc((t.skill_names || []).join('、') || '未选择')}</b></div>
          <div class="wide"><span>任务描述</span><p>${esc(t.description || '—')}</p></div>
        </div>`;
    const runRows = runs.length ? runs.map((r) => `<tr data-run-id="${esc(r.id)}">
        <td><div class="task-run-time">${esc(when(r.started_at))}</div><div class="settings-sub">${esc(String(r.id).slice(0, 8))}</div></td>
        <td>${esc(triggerLabel(r.trigger_type))}</td>
        <td>${statusTag(r.status)}</td>
        <td>${esc(duration(r.duration_ms))}</td>
        <td><div class="task-run-output">${esc((r.error || r.output || '—').slice(0, 180))}</div></td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty">暂无运行日志，点击「立即执行」生成第一条记录</td></tr>';
    return `<div class="task-detail task-detail-in-modal">
      <div class="task-detail-title"><div><h2>${esc(t.name)}</h2><div class="task-detail-sub">${esc(t.description || '暂无任务描述')}</div></div>${modeTag(t)}</div>
      <div class="task-detail-grid">
        <div class="task-info-card"><div class="task-info-label">启动频率</div><div class="task-info-value">${t.frequency === 'condition' ? '条件触发' : esc(taskSummaryText(t))}</div><div class="task-info-meta">${t.frequency === 'condition' ? esc(t.trigger_condition || '未填写触发条件') : (t.enabled ? '已启用' : '已停用')}</div></div>
        <div class="task-info-card"><div class="task-info-label">下次执行</div><div class="task-info-value">${t.frequency === 'condition' ? '监听中' : esc(when(t.next_run_at))}</div><div class="task-info-meta">${t.frequency === 'condition' ? '事件监听器自动触发' : `按服务器时间 ${esc(t.enabled ? '自动调度' : '不会执行')}`}</div></div>
        <div class="task-info-card"><div class="task-info-label">上次执行</div><div class="task-info-value">${esc(when(t.last_run_at))}</div><div class="task-info-meta">${statusTag(t.last_status)}</div></div>
        <div class="task-info-card"><div class="task-info-label">执行方式</div><div class="task-info-value">${t.mode === 'program' ? '程序任务' : '智能体任务'}</div><div class="task-info-meta">${t.mode === 'program' ? `${scriptLabel(t.script_language)} 脚本` : 'Agent 调度'}</div></div>
      </div>
      <div class="task-detail-section"><div class="task-detail-section-head"><h3>执行配置</h3><span>${t.mode === 'program' ? '脚本运行时自动注入任务上下文' : '任务描述会作为 Agent 提示词'}</span></div>${config}</div>
      <div class="task-detail-section"><div class="task-detail-section-head"><h3>运行日志</h3><span>最近 ${runs.length} 条 · 点击行查看完整输出</span></div>
        <div class="task-run-wrap"><table class="task-run-table"><thead><tr><th>开始时间</th><th>触发方式</th><th>状态</th><th>耗时</th><th>输出摘要</th></tr></thead><tbody>${runRows}</tbody></table></div>
      </div>
    </div>`;
  }

  async function openTaskDetailModal(id, onChanged) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal task-modal task-detail-modal" data-uf-guard-installed="1" role="dialog" aria-modal="true" aria-labelledby="taskDetailTitle">
      <div class="modal-head uf-modal-head uf-head-actions">
        <div class="uf-title-line"><h3 class="dm-title" id="taskDetailTitle">任务详情</h3></div>
        <button type="button" class="x" data-task-close title="关闭" aria-label="关闭">✕</button>
      </div>
      <div class="task-detail-modal-body" id="taskDetailBody"><div class="card system-tool-loading">正在加载任务详情与运行日志…</div></div>
    </div>`;
    document.body.appendChild(mask);
    const modal = mask.querySelector('.task-detail-modal');
    const body = mask.querySelector('#taskDetailBody');
    const titleLine = modal.querySelector('.uf-title-line');
    const activateHeadAction = (e) => {
      const btn = e.target.closest && e.target.closest('[data-task-act]');
      if (!btn || !titleLine.contains(btn) || typeof btn.__taskActivate !== 'function') return;
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (btn.__lastActivate && now - btn.__lastActivate < 400) return;
      btn.__lastActivate = now;
      btn.__taskActivate();
    };
    titleLine.addEventListener('pointerup', activateHeadAction, true);
    titleLine.addEventListener('click', activateHeadAction, true);
    const state = { mode: 'detail', draft: null, dirty: false, base: '', changed: false, saving: false, running: false };
    let editForm = null;

    let res;
    try { res = await api(`${apiBase()}/${id}`); } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${esc(e.message || '任务详情加载失败')}</div></div>`;
      return;
    }
    let task = res.data;
    let runs = res.runs || [];

    const setBtnLabel = (btn, label) => {
      const lab = btn.querySelector('.gact-inline-label') || btn.querySelector('.dm-act-label');
      if (lab) lab.textContent = label; else btn.textContent = label;
      btn.title = label;
      btn.setAttribute('aria-label', label);
    };

    const headButton = (act, kind, label, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dm-pen';
      btn.dataset.taskAct = act;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      if (window.decorateGlobalActionElement) window.decorateGlobalActionElement(btn, kind, { mode: 'text', label });
      else btn.textContent = label;
      btn.__taskActivate = onClick;
      titleLine.appendChild(btn);
      return btn;
    };

    let editBtn = null;
    let saveBtn = null;
    let simBtn = null;

    const paintHead = () => {
      titleLine.querySelectorAll('[data-task-act]').forEach((el) => el.remove());
      editBtn = null; saveBtn = null; simBtn = null;
      if (state.mode === 'detail') {
        modal.querySelector('#taskDetailTitle').textContent = '任务详情';
        editBtn = headButton('edit', 'edit', '编辑', () => setMode('edit'));
        return;
      }
      modal.querySelector('#taskDetailTitle').textContent = state.mode === 'simulate' ? '模拟运行' : '编辑任务';
      saveBtn = headButton('save', 'save', '保存修改', () => saveCurrent());
      simBtn = headButton('simulate', 'simulate', '模拟运行', () => startSimulation());
      if (state.running) { simBtn.disabled = true; setBtnLabel(simBtn, '模拟中…'); }
    };

    const markDirty = () => {
      if (state.mode !== 'edit') return;
      state.dirty = DetailModalKit.snapshot(editForm || modal) !== state.base;
    };

    const setMode = (mode, draft) => {
      state.mode = mode;
      if (draft) state.draft = draft;
      if (mode === 'detail') {
        modal.classList.remove('sim-open', 'edit-open');
        body.innerHTML = detailInnerHtml(task, runs);
        state.dirty = false;
        paintHead();
        bindDetailBody();
        return;
      }
      if (mode === 'edit') {
        modal.classList.remove('sim-open');
        modal.classList.remove('sim-open');
        modal.classList.add('edit-open');
        body.innerHTML = taskEditorLayoutHtml(task);
        editForm = body.querySelector('.task-editor-form');
        bindTaskForm(editForm, task, markDirty);
        bindTaskAssistant(modal, editForm, task);
        state.base = DetailModalKit.snapshot(editForm);
        state.dirty = false;
        state.draft = null;
        paintHead();
        return;
      }
      modal.classList.add('sim-open');
      modal.classList.remove('edit-open');
      body.innerHTML = `<div class="task-sim-layout">
        <aside class="task-sim-left" id="taskSimLeft">${detailSummaryHtml(state.draft || task)}</aside>
        <section class="task-sim-right">
          <div class="task-sim-right-head"><div><h4>模拟运行结果</h4><span>仅预演执行过程，不写入运行日志，不改变任务状态与业务数据</span></div><span class="task-sim-badge">SIMULATION</span></div>
          <div id="taskSimResult"><div class="task-sim-loading"><span class="task-sim-spinner"></span>正在模拟运行…</div></div>
        </section>
      </div>`;
      paintHead();
    };

    const bindDetailBody = () => {
      body.querySelector('#taskCopyCode')?.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(task.program_code || ''); toast('代码已复制'); } catch { toast('复制失败', 'err'); }
      });
      body.querySelectorAll('[data-run-id]').forEach((tr) => {
        const run = runs.find((r) => String(r.id) === tr.dataset.runId);
        if (run) tr.addEventListener('click', () => openRun(run, task));
      });
    };

    const saveCurrent = async () => {
      if (state.saving) return false;
      const draft = state.mode === 'edit' ? readForm(editForm || body) : state.draft;
      if (!draft) return false;
      const err = body.querySelector('#taskErr');
      const message = taskDraftError(draft);
      if (message) {
        if (err) err.textContent = message; else toast(message, 'err');
        return false;
      }
      state.saving = true;
      if (err) err.textContent = '';
      if (saveBtn) { saveBtn.disabled = true; setBtnLabel(saveBtn, '保存中…'); }
      try {
        const r = await api(`${apiBase()}/${task.id}`, { method: 'PATCH', body: draft });
        task = r.data;
        state.changed = true;
        toast('任务已更新');
        setMode('detail');
        if (typeof onChanged === 'function') onChanged();
        return true;
      } catch (e) {
        const msg = e.message || '保存失败';
        if (err) err.textContent = msg; else toast(msg, 'err');
        return false;
      } finally {
        state.saving = false;
        if (saveBtn && saveBtn.isConnected) { saveBtn.disabled = false; setBtnLabel(saveBtn, '保存修改'); }
      }
    };

    const startSimulation = async () => {
      if (state.running) return;
      let draft = state.draft;
      if (state.mode === 'edit') {
        draft = readForm(editForm || body);
        const message = taskDraftError(draft);
        if (message) {
          const err = body.querySelector('#taskErr');
          if (err) err.textContent = message; else toast(message, 'err');
          return;
        }
        state.dirty = DetailModalKit.snapshot(editForm || modal) !== state.base;
      }
      if (!draft) draft = task;
      state.draft = draft;
      state.running = true;
      setMode('simulate');
      const resultHost = body.querySelector('#taskSimResult');
      try {
        const r = await api(`${apiBase()}/${task.id}/simulate`, { method: 'POST', body: draft });
        const d = r.data || {};
        const failed = d.status === 'failed';
        resultHost.innerHTML = `<div class="task-sim-result ${failed ? 'failed' : 'success'}">
          <div class="task-sim-result-meta">${statusTag(d.status)}<span>耗时 ${esc(duration(d.duration_ms))}</span><span>${esc(when(d.started_at))}</span></div>
          ${d.error ? `<div class="task-run-error">${esc(d.error)}</div>` : ''}
          <pre class="task-run-pre">${esc(d.output || d.error || '无输出')}</pre>
          <div class="task-sim-note">本次模拟未写入运行日志，也未改变任务配置、任务状态或任何业务数据。</div>
        </div>`;
      } catch (e) {
        resultHost.innerHTML = `<div class="task-sim-result failed"><div class="task-run-error">${esc(e.message || '模拟运行失败')}</div><div class="task-sim-note">模拟请求失败，系统数据未发生改变。</div></div>`;
      } finally {
        state.running = false;
        if (simBtn && simBtn.isConnected) { simBtn.disabled = false; setBtnLabel(simBtn, '模拟运行'); }
      }
    };

    const close = () => {
      mask.remove();
      if (state.changed && typeof onChanged === 'function') onChanged();
    };

    const requestClose = async () => {
      if (state.saving) return;
      const hasUnsaved = state.mode === 'edit' ? (DetailModalKit.snapshot(editForm || modal) !== state.base) : (state.mode === 'simulate' && state.dirty);
      if (!hasUnsaved) { close(); return; }
      const choice = await DetailModalKit.askExitSave();
      if (choice === 'cancel') return;
      if (choice === 'discard') { close(); return; }
      if (await saveCurrent()) close();
    };

    mask.querySelector('[data-task-close]').addEventListener('click', requestClose);
    modal.__dmGuard = requestClose;
    mask.addEventListener('click', (e) => { if (e.target === mask) requestClose(); });
    setMode('detail');
  }

  async function renderDetail(target, id) {
    host = target;
    TS.view = 'detail';
    TS.taskId = id;
    target.innerHTML = '<div class="card system-tool-loading">正在加载任务详情与运行日志…</div>';
    let res;
    try { res = await api(`${apiBase()}/${id}`); } catch (e) {
      target.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
      return;
    }
    const t = res.data;
    const runs = res.runs || [];
    const config = t.mode === 'program'
      ? `<div class="task-config-code"><div class="task-config-code-head"><span>${scriptFile(t.script_language)} · ${scriptLabel(t.script_language)}</span><button class="btn tiny" id="taskCopyCode">复制</button></div><pre>${esc(t.program_code || '')}</pre></div>`
      : `<div class="task-config-list">
          <div><span>智能体</span><b>${esc(t.agent_name || '—')}</b></div>
          <div><span>MCP</span><b>${esc((t.mcp_names || []).join('、') || '未选择')}</b></div>
          <div><span>Skill</span><b>${esc((t.skill_names || []).join('、') || '未选择')}</b></div>
          <div class="wide"><span>任务描述</span><p>${esc(t.description || '—')}</p></div>
        </div>`;
    const runRows = runs.length ? runs.map((r) => `<tr data-run-id="${esc(r.id)}">
        <td><div class="task-run-time">${esc(when(r.started_at))}</div><div class="settings-sub">${esc(r.id.slice(0, 8))}</div></td>
        <td>${esc(triggerLabel(r.trigger_type))}</td>
        <td>${statusTag(r.status)}</td>
        <td>${esc(duration(r.duration_ms))}</td>
        <td><div class="task-run-output">${esc((r.error || r.output || '—').slice(0, 180))}</div></td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty">暂无运行日志，点击「立即执行」生成第一条记录</td></tr>';
    target.innerHTML = `<div class="task-detail">
      <div class="task-detail-head">
        <div class="task-detail-back"><button class="task-back-btn" id="taskBack">← 返回${isPersonal() ? '我的任务' : '任务列表'}</button><span class="task-detail-kicker">${isPersonal() ? '我的任务' : '任务设置'} / 任务详情</span></div>
        <div class="task-detail-actions">${t.frequency === 'condition' ? '<button class="btn subtle" id="taskTestEvent">模拟触发</button>' : ''}<button class="btn subtle" id="taskRun">立即执行</button><button class="btn" id="taskEdit">编辑任务</button></div>
      </div>
      <div class="task-detail-title"><div><h2>${esc(t.name)}</h2><div class="task-detail-sub">${esc(t.description || '暂无任务描述')}</div></div>${modeTag(t)}</div>
      <div class="task-detail-grid">
        <div class="task-info-card"><div class="task-info-label">启动频率</div><div class="task-info-value">${t.frequency === 'condition' ? '条件触发' : esc(taskSummaryText(t))}</div><div class="task-info-meta">${t.frequency === 'condition' ? esc(t.trigger_condition || '未填写触发条件') : (t.enabled ? '已启用' : '已停用')}</div></div>
        <div class="task-info-card"><div class="task-info-label">下次执行</div><div class="task-info-value">${t.frequency === 'condition' ? '监听中' : esc(when(t.next_run_at))}</div><div class="task-info-meta">${t.frequency === 'condition' ? '事件监听器自动触发' : `按服务器时间 ${esc(t.enabled ? '自动调度' : '不会执行')}`}</div></div>
        <div class="task-info-card"><div class="task-info-label">上次执行</div><div class="task-info-value">${esc(when(t.last_run_at))}</div><div class="task-info-meta">${statusTag(t.last_status)}</div></div>
        <div class="task-info-card"><div class="task-info-label">执行方式</div><div class="task-info-value">${t.mode === 'program' ? '程序任务' : '智能体任务'}</div><div class="task-info-meta">${t.mode === 'program' ? `${scriptLabel(t.script_language)} 脚本` : 'Agent 调度'}</div></div>
      </div>
      <div class="task-detail-section"><div class="task-detail-section-head"><h3>执行配置</h3><span>${t.mode === 'program' ? '脚本运行时自动注入任务上下文' : '任务描述会作为 Agent 提示词'}</span></div>${config}</div>
      <div class="task-detail-section"><div class="task-detail-section-head"><h3>运行日志</h3><span>最近 ${runs.length} 条 · 点击行查看完整输出</span></div>
        <div class="task-run-wrap"><table class="task-run-table"><thead><tr><th>开始时间</th><th>触发方式</th><th>状态</th><th>耗时</th><th>输出摘要</th></tr></thead><tbody>${runRows}</tbody></table></div>
      </div>
    </div>`;
    target.querySelector('#taskBack')?.addEventListener('click', () => { TS.view = 'list'; TS.taskId = null; renderList(target); });
    target.querySelector('#taskEdit')?.addEventListener('click', () => openEditor(t, async () => renderDetail(target, id)));
    target.querySelector('#taskRun')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      const setRunLabel = (text) => {
        const lab = b.querySelector('.gact-inline-label');
        if (lab) lab.textContent = text; else b.textContent = text;
      };
      b.disabled = true;
      setRunLabel('执行中…');
      await runTask(t, async () => { await renderDetail(target, id); });
      b.disabled = false;
      setRunLabel('立即执行');
    });
    target.querySelector('#taskTestEvent')?.addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      b.textContent = '触发中…';
      try {
        await api('/system/event-listener/test', {
          method: 'POST',
          body: {
            type: t.trigger_event || 'custom',
            payload: { task: t.name, condition: t.trigger_condition, test: true },
          },
        });
        toast('测试事件已发送，事件监听器已执行');
        await renderDetail(target, id);
      } catch (err) {
        toast(err.message || '测试触发失败', 'err');
        b.disabled = false;
        b.textContent = '模拟触发';
      }
    });
    target.querySelector('#taskCopyCode')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(t.program_code || ''); toast('代码已复制'); } catch { toast('复制失败', 'err'); }
    });
    target.querySelectorAll('[data-run-id]').forEach((tr) => {
      const run = runs.find((r) => String(r.id) === tr.dataset.runId);
      if (run) tr.addEventListener('click', () => openRun(run, t));
    });
  }

  function openRun(run, task) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal task-run-modal">
      <div class="modal-head"><div><h3>运行日志</h3><div class="task-run-modal-sub">${esc(task.name)} · ${esc(when(run.started_at))}</div></div><button class="x" data-close>✕</button></div>
      <div class="modal-body">
        <div class="task-run-meta"><span>${statusTag(run.status)}</span><span>${esc(triggerLabel(run.trigger_type))}</span><span>耗时 ${esc(duration(run.duration_ms))}</span></div>
        ${run.error ? `<div class="task-run-error">${esc(run.error)}</div>` : ''}
        <pre class="task-run-pre">${esc(run.output || run.error || '无输出')}</pre>
      </div>
      <div class="modal-foot"><button class="btn subtle" data-close>关闭</button></div>
    </div>`;
    document.body.appendChild(mask);
    mask.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => mask.remove()));
    mask.addEventListener('click', (e) => { if (e.target === mask) mask.remove(); });
  }

  async function renderRunLogs(target) {
    host = target;
    target.classList.remove('task-settings-list');
    target.innerHTML = '<div class="card system-tool-loading">正在加载任务运行日志…</div>';
    let res;
    try { res = await api(isPersonal() ? '/personal/task-runs?limit=300' : '/system/task-runs?limit=300'); } catch (e) {
      target.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
      return;
    }
    const rows = res.data || [];
    window.DataTable.mount(target, {
      title: '任务运行日志',
      subtitle: '汇总全部系统任务的定时、手动与条件触发记录，点击行查看完整输出',
      actions: [{ label: '刷新日志', icon: 'refresh', iconMode: 'text', className: 'btn subtle', onClick: () => renderRunLogs(target) }],
      columns: [
        { key: 'task_name', label: '任务名称', sortable: true, width: '24%', render: (r) => `<div class="task-name">${esc(r.task_name || '—')}</div><div class="settings-sub">${r.task_mode === 'agent' ? '智能体任务' : '程序任务'}</div>` },
        { key: 'trigger_type', label: '触发方式', width: '11%', render: (r) => esc(triggerLabel(r.trigger_type)) },
        { key: 'status', label: '状态', sortable: true, width: '9%', render: (r) => statusTag(r.status) },
        { key: 'started_at', label: '开始时间', sortable: true, sortValue: (r) => r.started_at || '', width: '18%', render: (r) => `<div>${esc(when(r.started_at))}</div><div class="settings-sub">${esc(String(r.id || '').slice(0, 8))}</div>` },
        { key: 'duration_ms', label: '耗时', width: '9%', sortable: true, render: (r) => esc(duration(r.duration_ms)) },
        { key: 'output', label: '输出摘要', width: '29%', render: (r) => `<div class="task-run-output">${esc((r.error || r.output || '—').slice(0, 220))}</div>` },
      ],
      filters: [
        { key: 'status', allLabel: '全部状态', options: [{ value: 'success', label: '成功' }, { value: 'failed', label: '失败' }, { value: 'dispatched', label: '已分派' }] },
        { key: 'task_mode', allLabel: '全部执行方式', options: [{ value: 'program', label: '程序' }, { value: 'agent', label: '智能体' }] },
      ],
      search: { placeholder: '搜索任务名称 / 输出内容', keys: ['task_name', 'output', 'error'] },
      rows,
      rowKey: 'id',
      onRowClick: (r) => openRun(r, { name: r.task_name || '任务' }),
      pageSize: 20,
      emptyText: '暂无任务运行日志',
      countText: (n) => `共 ${n} 条运行记录`,
    });
  }

  async function renderList(target) {
    host = target;
    TS.view = 'list';
    TS.taskId = null;
    target.classList.add('task-settings-list');
    target.innerHTML = `<div class="card system-tool-loading">正在加载${isPersonal() ? '我的任务' : '任务设置'}…</div>`;
    let res;
    try { res = await api(apiBase()); } catch (e) {
      target.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
      return;
    }
    cache = { agents: res.agents || [], mcps: res.mcps || [], skills: res.skills || [], personal_agent: res.personal_agent || null };
    const rows = res.data || [];
    window.DataTable.mount(target, {
      title: '任务列表',
      subtitle: isPersonal()
        ? '仅本人可见的个人自动化任务；点击右侧详情键查看配置与运行日志，进入详情后再编辑'
        : '集中管理程序任务与智能体任务；点击右侧详情键查看配置与运行日志，进入详情后再编辑',
      actions: [{ label: isPersonal() ? '新建个人任务' : '新建任务', className: 'btn btn-new', onClick: () => openEditor(null) }],
      columns: [
        { key: 'name', label: '任务名称', sortable: true, width: '24%', render: (r) => `<div class="task-name">${esc(r.name)}${r.system_task ? '<span class="task-system-tag">系统任务</span>' : ''}</div><div class="settings-sub task-clip">${esc(r.description || '暂无描述')}</div>` },
        { key: 'mode', label: '执行方式', sortable: true, width: '8%', render: (r) => modeTag(r) },
        { key: 'content', label: '执行内容', width: '13%', render: (r) => r.frequency === 'condition'
          ? `<div class="task-content-main">事件监听脚本</div><div class="settings-sub">${esc(r.trigger_event_label || '自定义事件')}</div>`
          : (r.mode === 'program' ? `<div class="task-content-main">${r.script_language === 'python' ? 'Python 脚本' : 'Node 脚本'}</div><div class="settings-sub">自定义程序</div>` : `<div class="task-content-main">${esc(r.agent_name || '—')}</div><div class="settings-sub">${esc((r.skill_names || []).length ? `Skill ${r.skill_names.length} 个` : '未选 Skill')}${(r.mcp_names || []).length ? ` · MCP ${r.mcp_names.length} 个` : ''}</div>`) },
        { key: 'schedule_text', label: '启动频率', sortable: true, width: '14%', render: (r) => r.frequency === 'condition'
          ? `<div class="task-schedule condition"><span class="task-condition-tag">条件触发</span></div><div class="settings-sub task-condition-text" title="${esc(r.trigger_condition || '')}">${esc(r.trigger_condition || '未填写触发条件')}</div>`
          : `<div class="task-schedule">${esc(taskSummaryText(r))}</div><div class="settings-sub">下次 ${esc(when(r.next_run_at))}</div>` },
        { key: 'last_run_at', label: '上次执行', sortable: true, sortValue: (r) => r.last_run_at || '', width: '14%', render: (r) => `<div>${esc(when(r.last_run_at))}</div><div class="settings-sub">${statusTag(r.last_status)}</div>` },
        { key: 'enabled', label: '状态', sortable: true, width: '8%', render: (r) => `<span class="task-status ${r.enabled ? 'ok' : 'muted'}">${r.enabled ? '启用' : '停用'}</span>` },
      ],
      filters: [
        { key: 'mode', allLabel: '全部执行方式', options: [{ value: 'program', label: '程序' }, { value: 'agent', label: '智能体' }] },
        { key: 'enabled', allLabel: '全部状态', options: [{ value: 'active', label: '启用' }, { value: 'inactive', label: '停用' }], match: (r, value) => !value || (value === 'active' ? Boolean(r.enabled) : !r.enabled) },
      ],
      search: { placeholder: '搜索任务名称 / 描述 / 智能体', keys: ['name', 'description', 'agent_name'] },
      rows,
      rowKey: 'id',
      onRowClick: null,
      rowActions: [
        { key: 'detail', icon: 'info', title: '任务详情', onClick: (r) => openTaskDetailModal(r.id, () => renderList(target)) },
        { key: 'run', icon: 'run', title: '立即执行', onClick: (r) => runTask(r, () => renderList(target)) },
        {
          key: 'toggle', icon: (r) => (r.enabled ? 'disable' : 'enable'),
          title: (r) => (r.system_locked ? '系统任务不可停用' : (r.enabled ? '停用任务' : '启用任务')),
          disabled: (r) => Boolean(r.system_locked),
          onClick: (r) => toggleTaskEnabled(r, () => renderList(target)),
        },
        { key: 'delete', icon: 'delete', title: (r) => (r.system_task ? '系统任务不可删除' : '删除任务'), danger: true, disabled: (r) => Boolean(r.system_task), onClick: (r) => confirmDelete(r, () => renderList(target)) },
      ],
      pageSize: 10,
      actionWidth: '19%',
      afterRender: (hostEl) => {
        if (!isPersonal()) return;
        const box = hostEl.querySelector('[data-dt-actions]');
        if (!box || box.querySelector('[data-task-perm]')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'task-perm-btn';
        btn.dataset.taskPerm = '1';
        btn.title = '查看个人任务权限表';
        btn.textContent = '权限说明';
        if (window.decorateGlobalActionElement) window.decorateGlobalActionElement(btn, 'preview', { mode: 'text', label: '权限说明' });
        btn.addEventListener('click', openTaskPermissions);
        box.appendChild(btn);
      },
      emptyText: isPersonal() ? '还没有个人任务，点击右上角「新建个人任务」创建第一条' : '暂无任务，点击右上角「新建任务」创建第一条',
      countText: (n) => (isPersonal() ? `共 ${n} 个个人任务` : `共 ${n} 个任务`),
    });
  }

  async function mountTaskPage(target, nextScope) {
    if (!target) return;
    if (scope !== nextScope) {
      scope = nextScope;
      TS.view = 'list';
      TS.taskId = null;
      TS.tab = 'list';
    }
    host = target;
    target.innerHTML = `<div class="page-tabs task-settings-tabs" role="tablist">
      <button type="button" class="page-tab ${TS.tab === 'logs' ? '' : 'active'}" data-task-tab="list" role="tab" aria-selected="${TS.tab === 'logs' ? 'false' : 'true'}">任务列表</button>
      <button type="button" class="page-tab ${TS.tab === 'logs' ? 'active' : ''}" data-task-tab="logs" role="tab" aria-selected="${TS.tab === 'logs' ? 'true' : 'false'}">任务运行日志</button>
    </div>
    <div class="task-tab-panel" id="taskTabPanel"></div>`;
    const panel = target.querySelector('#taskTabPanel');
    const activate = async (tab) => {
      TS.tab = tab === 'logs' ? 'logs' : 'list';
      target.querySelectorAll('[data-task-tab]').forEach((btn) => {
        const on = btn.dataset.taskTab === TS.tab;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      if (TS.tab === 'logs') await renderRunLogs(panel);
      else await renderList(panel);
    };
    target.querySelectorAll('[data-task-tab]').forEach((btn) => {
      btn.addEventListener('click', () => { if (btn.dataset.taskTab !== TS.tab) activate(btn.dataset.taskTab); });
    });
    await activate(TS.tab || 'list');
  }

  window.renderTaskSettings = async function (target) {
    await mountTaskPage(target, 'system');
  };

  window.renderMyTasks = async function (target) {
    await mountTaskPage(target, 'personal');
  };
})();
