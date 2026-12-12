/* 投资人管理：GP / LP / 员工跟投档案、基金认缴、出资与分配记录 */
const INV_TYPES = ['GP', '高净值个人', '家族办公室', '上市公司', '母基金', '政府引导基金', '产业资本', '私募基金', '校友基金', '员工跟投', '其他机构'];
const INV_TYPE_CLASS = {
  GP: 'gp',
  高净值个人: 'person',
  家族办公室: 'family',
  校友基金: 'family',
  上市公司: 'listed',
  母基金: 'fof',
  私募基金: 'fof',
  政府引导基金: 'guide',
  产业资本: 'industry',
  员工跟投: 'employee',
  其他机构: 'other',
};
const INV_WRITE_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin', 'finance_cashier'];
const INV_TYPE_LABELS = { GP: '基金管理人（GP）', 家族办公室: '家族办公室（家办）' };

function invCanWrite() {
  const role = (typeof state !== 'undefined' && state.user) ? state.user.role : '';
  return INV_WRITE_ROLES.includes(role);
}
function invTypeClass(t) {
  return INV_TYPE_CLASS[t] || 'other';
}
function invInitial(name) {
  const s = String(name || '').trim();
  if (!s) return '—';
  if (/家族|办公室/.test(s)) return '家';
  if (/员工/.test(s)) return '员';
  return s.slice(0, 1);
}
function invAvatarChars(name) {
  const s = String(name || '').replace(/\s+/g, '');
  if (!s) return ['—'];
  const chars = Array.from(s);
  return chars.length >= 4 ? chars.slice(0, 4) : [chars[0]];
}
function invAvatar(name, type, avatarUrl) {
  const cls = `inv-avatar ${invTypeClass(type)}`;
  if (avatarUrl) {
    return `<span class="${cls} has-img"><img src="${esc(avatarUrl)}" alt="${esc(name || '')}" /></span>`;
  }
  const chars = invAvatarChars(name);
  const grid = chars.length >= 4
    ? `<span class="inv-avatar-grid">${chars.map((c) => `<i>${esc(c)}</i>`).join('')}</span>`
    : `<span class="inv-avatar-single">${esc(chars[0])}</span>`;
  return `<span class="${cls}">${grid}</span>`;
}

const INV_LOGO_TONES = {
  gp: '#1f3c63', person: '#2f6fa8', family: '#7b5f99', listed: '#b07a2c',
  fof: '#2f8578', guide: '#5a7f3c', industry: '#a35f47', employee: '#3c7b8f', other: '#6d7b8d',
};
function invTableLogo(name, type, avatarUrl) {
  const text = String(name || '').trim();
  const chars = Array.from(text).slice(0, 2).join('') || '投';
  const tone = INV_LOGO_TONES[invTypeClass(type)] || INV_LOGO_TONES.other;
  const style = avatarUrl ? '' : ` style="color:${tone};border-color:${tone}33;background:linear-gradient(145deg,${tone}10,${tone}24)"`;
  return `<i class="table-logo inv-table-logo"${style}>${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="${esc(text)}" />` : `<b>${esc(chars)}</b>`}</i>`;
}
function invTypeTag(type) {
  if (type === 'GP') return '<span class="tag inv-gp-badge">GP</span>';
  return `<span class="tag muted inv-type-tag"><i class="inv-type-dot ${invTypeClass(type)}"></i>${esc(type || '其他机构')}</span>`;
}
function invGpBadge(type) {
  return type === 'GP' ? '<span class="inv-gp-badge inline">GP</span>' : '';
}
function invMoney(v) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return '—';
  const neg = Number(v) < 0;
  const parts = foShortAmount(Number(v)).split(' ');
  return `<span class="inv-amt-num${neg ? ' neg' : ''}">${esc(parts[0])}</span><span class="inv-amt-unit${neg ? ' neg' : ''}">${esc(parts.slice(1).join(' '))}</span>`;
}
function invSigned(v) {
  const n = Number(v || 0);
  return `${n < 0 ? '-' : ''}${foShortAmount(Math.abs(n))}`;
}
function invFlowLabel(type) {
  return type === 'distribution' ? '分配' : '出资';
}
function invDirection(type) {
  if (type === 'distribution') {
    return `<div class="inv-direction distribution"><b>基金</b><i>→</i><b>投资人</b></div>`;
  }
  return `<div class="inv-direction"><b>投资人</b><i>→</i><b>基金</b></div>`;
}
function invDate(v) {
  return v ? String(v).slice(0, 10) : '—';
}
function invRoleLabel(role) {
  return (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[role]) || role || '成员';
}
function invPct(v, digits = 1) {
  const n = Number(v || 0);
  return `${n.toFixed(digits).replace(/\.0+$/, '')}%`;
}
function invModalShell(className = '') {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  const modal = document.createElement('div');
  modal.className = `modal inv-modal ${className}`.trim();
  mask.appendChild(modal);
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  return { mask, modal, close };
}

async function openInvestorForm(investor, mode, onSaved, host = null) {
  let employees = [];
  try {
    const r = await api('/investor-employees');
    employees = r.data || [];
  } catch (e) {
    employees = [];
  }
  const { modal, close } = host ? { modal: host.modal, close: host.close || (() => {}) } : invModalShell();
  const target = host && host.container ? host.container : modal;
  const d = investor || {};
  const typeOpts = INV_TYPES.map((t) => `<option value="${esc(t)}" ${t === (d.investor_type || '其他机构') ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const aumWan = d.aum == null || d.aum === '' ? '' : (Number(d.aum) / 10000).toFixed(2).replace(/\.?0+$/, '');
  const empOpts = employees.map((u) => {
    const status = u.status === 'disabled' ? '已停用' : '在职';
    return `<option value="${esc(u.id)}" ${u.id === d.user_id ? 'selected' : ''}>${esc(u.full_name)}（${esc(invRoleLabel(u.role))} · ${status}）</option>`;
  }).join('');
  target.innerHTML = `
    ${host ? '' : `<h3>${mode === 'edit' ? '编辑投资人' : '新建投资人'}</h3>`}
    <div class="inv-form-hint" id="invFormHint">GP 为基金管理人，将在投资人列表中始终置顶；员工跟投只能从系统账号中选择，超级管理员除外，已停用员工也可选择。</div>
    <form class="inv-form" id="invForm">
      <div class="form-grid">
        <div class="full inv-avatar-field">
          <label class="hint">投资人图标</label>
          <div class="inv-avatar-edit">
            <span id="invAvatarPreview">${invAvatar(d.name || '', d.investor_type || '其他机构', d.avatar_url)}</span>
            <label class="btn sm subtle inv-avatar-upload">上传图标<input type="file" id="invAvatarFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden /></label>
            <button class="btn sm ghost" type="button" id="invAvatarClear"${d.avatar_url ? '' : ' style="display:none"'}>移除</button>
            <span class="hint">未上传时按名称文字生成默认图标</span>
          </div>
        </div>
        <div class="full" id="invNameWrap"><label class="hint">投资人名称 *</label><input id="invName" value="${esc(d.name || '')}" placeholder="例如：上海投行私募基金管理有限公司 / 云杉家族办公室 / 陈立" autocomplete="off" /></div>
        <div class="full" id="invEmployeeWrap" style="display:none">
          <label class="hint">账号员工 *</label>
          <select id="invEmployee"><option value="">请选择员工账号</option>${empOpts}</select>
          <div class="inv-employee-tip">超级管理员不在此列表；已停用员工仍可被选择，用于保留历史跟投关系。</div>
        </div>
        <div><label class="hint">投资人类型 *</label><select id="invType">${typeOpts}</select></div>
        <div><label class="hint">状态</label><select id="invStatus">
          <option value="active" ${(d.status || 'active') === 'active' ? 'selected' : ''}>在管</option>
          <option value="inactive" ${d.status === 'inactive' ? 'selected' : ''}>暂停</option>
        </select></div>
        <div><label class="hint">联系人</label><input id="invContact" value="${esc(d.contact_name || '')}" placeholder="对接人姓名" /></div>
        <div><label class="hint">联系电话</label><input id="invPhone" value="${esc(d.phone || '')}" placeholder="手机 / 座机" /></div>
        <div><label class="hint">邮箱</label><input id="invEmail" type="email" value="${esc(d.email || '')}" placeholder="name@example.com" /></div>
        <div><label class="hint">所在地区</label><input id="invRegion" value="${esc(d.region || '')}" placeholder="例如：上海 / 深圳 / 香港" /></div>
        <div><label class="hint">税务登记号 / 证件号</label><input id="invTax" value="${esc(d.tax_no || '')}" placeholder="机构统一社会信用代码或个人证件号" /></div>
        <div><label class="hint">可投资产（万元）</label><input id="invAum" type="number" min="0" step="1" value="${aumWan}" placeholder="例如：50000" /></div>
        <div class="full"><label class="hint">备注</label><textarea id="invNotes" rows="3" placeholder="偏好赛道、决策流程、过往出资记录等">${esc(d.notes || '')}</textarea></div>
      </div>
      <div class="form-actions"${host ? ' style="display:none"' : ''}>
        <button class="btn subtle" type="button" data-iclose>取消</button>
        <button class="btn btn-new" type="submit" id="invSave">${mode === 'edit' ? '保存修改' : '创建投资人'}</button>
      </div>
    </form>`;
  const typeSel = modal.querySelector('#invType');
  const nameWrap = modal.querySelector('#invNameWrap');
  const nameInput = modal.querySelector('#invName');
  const employeeWrap = modal.querySelector('#invEmployeeWrap');
  const employeeSel = modal.querySelector('#invEmployee');
  const applyType = () => {
    const isEmployee = typeSel.value === '员工跟投';
    const isGp = typeSel.value === 'GP';
    nameWrap.style.display = isEmployee ? 'none' : '';
    nameInput.disabled = isEmployee;
    employeeWrap.style.display = isEmployee ? '' : 'none';
    nameInput.placeholder = isGp ? '填写基金管理公司全称' : '例如：云杉家族办公室 / 陈立';
    modal.querySelector('#invFormHint').textContent = isGp
      ? 'GP 为基金管理人，作为投资人建档后始终置顶并标注 GP。'
      : isEmployee
        ? '员工跟投只能从系统账号中选择；超级管理员除外，已停用员工也可以选择。'
        : '高净值个人填姓名；家办、上市公司、母基金等填机构全称。可投资产用于 LP 画像与后续匹配，统一按万元录入。';
  };
  typeSel.addEventListener('change', applyType);
  applyType();
  let avatarUrl = d.avatar_url || '';
  const avatarPreview = modal.querySelector('#invAvatarPreview');
  const avatarClear = modal.querySelector('#invAvatarClear');
  const refreshAvatarPreview = () => {
    const previewName = typeSel.value === '员工跟投' && employeeSel.value
      ? (employees.find((u) => u.id === employeeSel.value) || {}).full_name || nameInput.value.trim()
      : nameInput.value.trim();
    avatarPreview.innerHTML = invAvatar(previewName || '', typeSel.value, avatarUrl);
    if (avatarClear) avatarClear.style.display = avatarUrl ? '' : 'none';
  };
  nameInput.addEventListener('input', refreshAvatarPreview);
  typeSel.addEventListener('change', refreshAvatarPreview);
  employeeSel.addEventListener('change', refreshAvatarPreview);
  modal.querySelector('#invAvatarFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return kbTip('图标大小不能超过 5MB', 'err');
    try {
      const up = await uploadFile(file);
      avatarUrl = up.file_url;
      refreshAvatarPreview();
      kbTip('图标已上传');
    } catch (err) {
      kbTip(err.message || '上传失败', 'err');
    } finally {
      e.target.value = '';
    }
  });
  avatarClear.addEventListener('click', () => { avatarUrl = ''; refreshAvatarPreview(); });
  refreshAvatarPreview();
  modal.querySelectorAll('[data-iclose]').forEach((b) => b.addEventListener('click', close));
  modal.querySelector('#invForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const type = typeSel.value;
    let body = {
      name: nameInput.value.trim(),
      investor_type: type,
      avatar_url: avatarUrl || null,
      status: modal.querySelector('#invStatus').value,
      contact_name: modal.querySelector('#invContact').value.trim(),
      phone: modal.querySelector('#invPhone').value.trim(),
      email: modal.querySelector('#invEmail').value.trim(),
      region: modal.querySelector('#invRegion').value.trim(),
      tax_no: modal.querySelector('#invTax').value.trim(),
      notes: modal.querySelector('#invNotes').value.trim(),
      aum: modal.querySelector('#invAum').value ? Number(modal.querySelector('#invAum').value) * 10000 : null,
    };
    if (type === '员工跟投') {
      if (!employeeSel.value) return kbTip('请选择员工账号', 'err');
      const emp = employees.find((u) => u.id === employeeSel.value);
      if (!emp) return kbTip('员工账号不存在', 'err');
      body.user_id = emp.id;
      body.name = emp.full_name;
    } else {
      body.user_id = null;
      if (!body.name) return kbTip('请填写投资人名称', 'err');
    }
    const btn = modal.querySelector('#invSave');
    if (btn) btn.disabled = true;
    try {
      await api(mode === 'edit' ? `/investors/${d.id}` : '/investors', { method: mode === 'edit' ? 'PATCH' : 'POST', body });
      if (host) {
        kbTip(mode === 'edit' ? '投资人信息已更新' : '投资人已创建');
        if (typeof host.onDone === 'function') await host.onDone(body);
        if (onSaved) onSaved();
        return;
      }
      close();
      kbTip(mode === 'edit' ? '投资人信息已更新' : '投资人已创建');
      if (onSaved) onSaved();
    } catch (err) {
      kbTip(err.message, 'err');
      if (btn) btn.disabled = false;
    }
  });
}

async function openInvestorDetail(investor, onSaved) {
  let detail;
  try {
    detail = await api(`/investors/${investor.id}`);
  } catch (e) {
    return kbTip(e.message, 'err');
  }
  const d = detail.data || investor;
  const funds = detail.funds || [];
  const flows = detail.flows || [];
  const s = detail.summary || {};
  const { modal, close } = invModalShell('wide');
  const fundRows = funds.length ? funds.map((f) => `<tr class="${f.role === 'GP' ? 'inv-gp-row' : ''}">
    <td><div class="inv-fund-cell"><b>${esc(f.fund_short || f.fund_name)}</b><small>${esc(f.fund_name || '')}</small></div></td>
    <td><span class="tag ${f.role === 'GP' ? 'inv-gp-badge' : 'muted'}">${f.role === 'GP' ? 'GP' : 'LP'} · ${invPct(f.share)}</span></td>
    <td><b class="inv-money">${invMoney(f.committed_amount)}</b></td>
    <td><b class="inv-money out">${invMoney(f.contributed_amount)}</b><small class="inv-cell-sub">${invPct(f.paid_rate)}</small></td>
    <td><b class="inv-money in">${invMoney(f.distributed_amount)}</b></td>
    <td><b class="inv-money">${invMoney(f.residual_value)}</b></td>
    <td><b class="inv-money">${invMoney(f.total_value)}</b></td>
    <td>${f.ok ? '<span class="inv-recon-ok">✓ 对平</span>' : '<span class="inv-recon-bad">待核</span>'}</td>
  </tr>`).join('') : '<tr><td colspan="8" class="empty">尚未维护基金认缴持仓</td></tr>';
  const flowRows = flows.map((f) => `<tr>
    <td>${invDate(f.trade_date)}</td>
    <td>${esc(f.fund_short || f.fund_name)}</td>
    <td><span class="tag ${f.flow_type === 'distribution' ? 'ok' : 'info'}">${esc(invFlowLabel(f.flow_type))}</span></td>
    <td><b class="inv-money ${f.flow_type === 'distribution' ? 'in' : ''}">${invMoney(f.amount)}</b></td>
    <td class="inv-note-cell">${esc(f.note || '—')}</td>
  </tr>`).join('') || '<tr><td colspan="5" class="empty">暂无出资 / 分配流水</td></tr>';
  const employeeInfo = d.investor_type === '员工跟投'
    ? `<div class="inv-info-item"><span>员工账号</span><b>${esc(d.employee_username || '—')} · ${d.employee_status === 'disabled' ? '已停用' : '在职'}</b></div>`
    : '';
  let activeTab = 'profile';
  const bodyHtml = (active = activeTab) => `
    <div class="inv-detail-head">
      ${invAvatar(d.name, d.investor_type, d.avatar_url)}
      <div>
        <div class="inv-detail-tags">${invTypeTag(d.investor_type)}<span class="tag ${d.status === 'active' ? 'ok' : 'muted'}">${d.status === 'active' ? '在管' : '暂停'}</span>${d.investor_type === 'GP' ? '<span class="tag muted">基金管理人</span>' : ''}</div>
        <h3>${esc(d.name)} ${invGpBadge(d.investor_type)}</h3>
        <p>${esc(d.region || '未填写地区')} · ${esc(d.contact_name || '未填写联系人')}${d.phone ? ` · ${esc(d.phone)}` : ''}</p>
      </div>
    </div>
    <div class="inv-detail-kpis">
      <div><span>关联基金</span><b>${funds.length} 只</b></div>
      <div><span>累计认缴</span><b>${invMoney(s.committed_amount)}</b><em>未缴 ${invMoney(s.unpaid_commitment)}</em></div>
      <div><span>累计实缴</span><b class="out">${invMoney(s.contributed_amount)}</b><em>实缴率 ${invPct(s.paid_rate)}</em></div>
      <div><span>累计分配</span><b class="in">${invMoney(s.distributed_amount)}</b></div>
      <div><span>持有净值</span><b>${invMoney(s.residual_value)}</b></div>
      <div><span>总价值 / MOIC</span><b>${invMoney(s.total_value)}</b><em>TVPI ${Number(s.tvpi || 0).toFixed(2)}x</em></div>
    </div>
    <div class="inv-dtabs" role="tablist">
      <button type="button" class="inv-dtab ${active === 'profile' ? 'on' : ''}" data-inv-tab="profile" role="tab">投资人档案</button>
      <button type="button" class="inv-dtab ${active === 'funds' ? 'on' : ''}" data-inv-tab="funds" role="tab">基金认缴与退出分配</button>
      <button type="button" class="inv-dtab ${active === 'flows' ? 'on' : ''}" data-inv-tab="flows" role="tab">最近资金流水</button>
    </div>
    <div class="inv-dpanel" id="invDetailPanel">
      <div class="inv-dpane" data-inv-pane="profile" ${active === 'profile' ? '' : 'hidden'}>
        <div class="inv-info-grid">
          <div class="inv-info-item"><span>投资人名称</span><b>${esc(d.name)}</b></div>
          <div class="inv-info-item"><span>投资人类型</span><b>${esc(d.investor_type || '—')}</b></div>
          ${employeeInfo}
          <div class="inv-info-item"><span>联系人</span><b>${esc(d.contact_name || '—')}</b></div>
          <div class="inv-info-item"><span>联系电话</span><b>${esc(d.phone || '—')}</b></div>
          <div class="inv-info-item"><span>邮箱</span><b>${esc(d.email || '—')}</b></div>
          <div class="inv-info-item"><span>所在地区</span><b>${esc(d.region || '—')}</b></div>
          <div class="inv-info-item"><span>税务登记号 / 证件号</span><b>${esc(d.tax_no || '—')}</b></div>
          <div class="inv-info-item"><span>可投资产</span><b>${d.aum == null ? '—' : `${invMoney(d.aum)}`}</b></div>
          <div class="inv-info-item full"><span>备注</span><b>${esc(d.notes || '—')}</b></div>
        </div>
      </div>
      <div class="inv-dpane" data-inv-pane="funds" ${active === 'funds' ? '' : 'hidden'}>
        <div class="fund-table-wrap">
          <table class="fund-table inv-fund-table">
            <thead><tr><th>基金</th><th>角色 / 份额</th><th>累计认缴</th><th>累计实缴</th><th>累计分配</th><th>持有净值</th><th>总价值</th><th>钩稽</th></tr></thead>
            <tbody>${fundRows}</tbody>
          </table>
        </div>
      </div>
      <div class="inv-dpane" data-inv-pane="flows" ${active === 'flows' ? '' : 'hidden'}>
        <div class="fund-table-wrap">
          <table class="fund-table inv-mini-table">
            <thead><tr><th>日期</th><th>基金</th><th>类型</th><th>金额</th><th>备注</th></tr></thead>
            <tbody>${flowRows}</tbody>
          </table>
        </div>
      </div>
    </div>`;
  modal.innerHTML = `${window.DetailModalKit ? window.DetailModalKit.titleRow('投资人详情', { editLabel: '编辑投资人', canEdit: invCanWrite() }) : '<h3>投资人详情</h3>'}
    <div id="invDetailBody"></div>`;
  const bodyEl = modal.querySelector('#invDetailBody');
  const bindTabs = () => {
    const panel = bodyEl.querySelector('#invDetailPanel');
    bodyEl.querySelectorAll('[data-inv-tab]').forEach((btn) => btn.addEventListener('click', () => {
      activeTab = btn.dataset.invTab;
      bodyEl.querySelectorAll('[data-inv-tab]').forEach((b) => b.classList.toggle('on', b === btn));
      bodyEl.querySelectorAll('[data-inv-pane]').forEach((p) => { p.hidden = p.dataset.invPane !== activeTab; });
      if (panel) panel.scrollTop = 0;
    }));
  };
  const renderBody = () => {
    bodyEl.innerHTML = bodyHtml();
    bindTabs();
  };
  renderBody();
  const titleEl = modal.querySelector('.dm-title');
  const pen = modal.querySelector('[data-dm-edit]');
  let editing = false;
  let base = '';
  const paint = () => {
    if (titleEl) titleEl.textContent = editing ? '编辑投资人' : '投资人详情';
    if (window.DetailModalKit && window.DetailModalKit.paintEditSaveButton) window.DetailModalKit.paintEditSaveButton(pen, editing, '编辑投资人');
  };
  const enterEdit = async () => {
    editing = true;
    paint();
    await openInvestorForm(d, 'edit', null, {
      modal,
      close,
      container: bodyEl,
      onDone: async (body) => {
        Object.assign(d, body || {});
        editing = false;
        renderBody();
        paint();
        if (typeof onSaved === 'function') onSaved();
      },
    });
    base = window.DetailModalKit ? window.DetailModalKit.snapshot(modal) : '';
  };
  if (pen) {
    pen.addEventListener('click', async () => {
      if (!editing) { await enterEdit(); return; }
      const form = modal.querySelector('#invForm');
      if (form) form.requestSubmit();
    });
  }
  modal.__dmGuard = async () => {
    if (!editing) { close(); return; }
    if (!window.DetailModalKit) { close(); return; }
    if (window.DetailModalKit.snapshot(modal) === base) { close(); return; }
    const act = await window.DetailModalKit.askExitSave();
    if (act === 'cancel') return;
    if (act === 'discard') { close(); return; }
    const form = modal.querySelector('#invForm');
    if (form) {
      form.requestSubmit();
      await new Promise((r) => setTimeout(r, 900));
      if (!editing) close();
    }
  };
}

const FLOW_DIST_TYPES = [
  ['本金返还', '基金本金返还'],
  ['门槛收益', '基金收益优先回报（通常年化 8%）'],
  ['追补分配', 'GP 追补 Catch-up'],
  ['业绩报酬', '管理人绩效奖 Carry（常见 20%）'],
  ['剩余收益分配', '超额收益按份额比例分配'],
  ['费用返还', '退回多收的管理费/费用'],
  ['其他', '无法归入以上环节'],
];

function flowFormHtml(flowType, d, funds, investors, compact = false) {
  const amtWan = d.amount == null ? '' : (Number(d.amount) / 10000).toFixed(2).replace(/\.?0+$/, '');
  const fundOpts = funds.map((f) => `<option value="${f.id}" ${f.id === d.fund_id ? 'selected' : ''}>${esc(f.short_name || f.name)}</option>`).join('');
  const invOpts = investors.map((i) => `<option value="${i.id}" ${i.id === d.investor_id ? 'selected' : ''}>${esc(i.name)}（${esc(i.investor_type || '其他机构')}）${i.investor_type === 'GP' ? ' · GP' : ''}</option>`).join('');
  const label = invFlowLabel(flowType);
  const distBlock = flowType === 'distribution' ? `<div class="full"><label class="hint">分配类型 *</label><select id="flowDistType">${FLOW_DIST_TYPES.map(([v, hint]) => `<option value="${esc(v)}" ${v === (d.distribution_type || '本金返还') ? 'selected' : ''}>${esc(v)} · ${esc(hint)}</option>`).join('')}</select></div>` : '';
  return `<form class="inv-form" id="flowForm">
      <div class="form-grid">
        <div class="full"><label class="hint">${flowType === 'distribution' ? '分配基金' : '出资基金'} *</label><select id="flowFund">${fundOpts}</select></div>
        <div class="full"><label class="hint">投资人 *</label><select id="flowInvestor">${invOpts}</select></div>
        ${distBlock}
        <div><label class="hint">${label}金额（万元） *</label><input id="flowAmount" type="number" min="0.01" step="0.01" value="${amtWan}" placeholder="例如：3000" /></div>
        <div><label class="hint">交易日期 *</label><input id="flowDate" type="date" value="${invDate(d.trade_date) !== '—' ? invDate(d.trade_date) : foToday()}" /></div>
        <div class="full"><label class="hint">备注</label><textarea id="flowNote" rows="3" placeholder="例如：二期实缴第三期 / 项目退出分配">${esc(d.note || '')}</textarea></div>
        <div class="full"><div class="inv-form-sign" id="flowSign"></div></div>
      </div>
      ${compact ? '' : `<div class="form-actions"><button class="btn subtle" type="button" data-iclose>取消</button><button class="btn btn-new" type="submit" id="flowSave">${d.id ? '保存修改' : `确认${label}`}</button></div>`}
    </form>`;
}

function bindFlowSign(scope, flowType, funds, investors) {
  const fundSel = scope.querySelector('#flowFund');
  const invSel = scope.querySelector('#flowInvestor');
  const sign = scope.querySelector('#flowSign');
  if (!fundSel || !invSel || !sign) return;
  const updateSign = () => {
    const f = funds.find((x) => x.id === fundSel.value);
    const i = investors.find((x) => x.id === invSel.value);
    sign.innerHTML = `<span class="${flowType === 'distribution' ? 'distribution' : ''}">${flowType === 'distribution' ? '<b>基金</b> → <b>投资人</b>' : '<b>投资人</b> → <b>基金</b>'}</span><span style="margin-left:auto">${esc(i ? i.name : '—')} · ${esc(f ? (f.short_name || f.name) : '—')}</span>`;
  };
  fundSel.addEventListener('change', updateSign);
  invSel.addEventListener('change', updateSign);
  updateSign();
}

function flowPayloadFrom(scope, flowType) {
  const amountWan = Number(scope.querySelector('#flowAmount').value);
  if (!Number.isFinite(amountWan) || amountWan <= 0) throw new Error('请输入大于 0 的金额');
  const tradeDate = scope.querySelector('#flowDate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tradeDate)) throw new Error('请选择交易日期');
  const body = {
    investor_id: scope.querySelector('#flowInvestor').value,
    fund_id: scope.querySelector('#flowFund').value,
    flow_type: flowType,
    amount: Math.round(amountWan * 10000 * 100) / 100,
    trade_date: tradeDate,
    note: scope.querySelector('#flowNote').value.trim(),
  };
  if (flowType === 'distribution') body.distribution_type = scope.querySelector('#flowDistType')?.value || '本金返还';
  return body;
}

async function openFlowForm(flowType, row, funds, investors, onSaved) {
  if (!investors.length) return kbTip('请先在「投资人信息」中创建投资人', 'err');
  if (!funds.length) return kbTip('当前没有可用基金', 'err');
  const { modal, close } = invModalShell('small');
  const isEdit = Boolean(row && row.id);
  const d = row || {};
  const label = invFlowLabel(flowType);
  modal.innerHTML = `
    <h3>${isEdit ? `编辑${label}` : `新增${label}`}</h3>
    <div class="inv-form-hint">一笔${label}对应一只基金与一位已有该基金认缴持仓的投资人；出资不得超过未缴认缴额，分配不得超过基金已实现项目退出回款。金额单位万元。</div>
    ${flowFormHtml(flowType, d, funds, investors)}`;
  bindFlowSign(modal, flowType, funds, investors);
  modal.querySelectorAll('[data-iclose]').forEach((b) => b.addEventListener('click', close));
  modal.querySelector('#flowForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    let payload;
    try { payload = flowPayloadFrom(modal, flowType); } catch (err) { return kbTip(err.message, 'err'); }
    const btn = modal.querySelector('#flowSave');
    btn.disabled = true;
    try {
      await api(isEdit ? `/investor-cashflows/${row.id}` : '/investor-cashflows', { method: isEdit ? 'PATCH' : 'POST', body: payload });
      close();
      kbTip(isEdit ? `${label}记录已更新` : `${label}记录已新增`);
      if (onSaved) onSaved();
    } catch (err) {
      kbTip(err.message, 'err');
      btn.disabled = false;
    }
  });
}

async function openFlowDetail(flowType, row, funds, investors, onSaved) {
  if (!row) return;
  const { modal, close } = invModalShell('small');
  const label = invFlowLabel(flowType);
  const d = { ...row };
  const viewHtml = () => {
    const fund = funds.find((f) => f.id === d.fund_id);
    const distItem = flowType === 'distribution' ? `<div class="inv-info-item"><span>分配类型</span><b>${esc(d.distribution_type || '—')}</b></div>` : '';
    return `<section class="inv-detail-section">
      <div class="inv-info-grid">
        <div class="inv-info-item"><span>交易日期</span><b>${invDate(d.trade_date)}</b></div>
        <div class="inv-info-item"><span>${flowType === 'distribution' ? '分配基金' : '出资基金'}</span><b>${esc(fund ? (fund.short_name || fund.name) : (d.fund_short || d.fund_name || '—'))}</b></div>
        <div class="inv-info-item"><span>投资人</span><b>${esc(d.investor_name || '—')}</b></div>
        <div class="inv-info-item"><span>投资人类型</span><b>${esc(d.investor_type || '—')}</b></div>
        ${distItem}
        <div class="inv-info-item"><span>${label}金额</span><b class="inv-money ${flowType === 'distribution' ? 'in' : ''}">${invMoney(d.amount)}</b></div>
        <div class="inv-info-item full"><span>备注</span><b>${esc(d.note || '—')}</b></div>
      </div>
    </section>`;
  };
  modal.innerHTML = `${window.DetailModalKit ? window.DetailModalKit.titleRow(`${label}详情`, { editLabel: `编辑${label}`, canEdit: invCanWrite() }) : `<h3>${label}详情</h3>`}
    <div id="flowDetailBody"></div>`;
  const bodyEl = modal.querySelector('#flowDetailBody');
  bodyEl.innerHTML = viewHtml();
  const titleEl = modal.querySelector('.dm-title');
  const pen = modal.querySelector('[data-dm-edit]');
  let editing = false;
  let base = '';
  const paint = () => {
    if (titleEl) titleEl.textContent = editing ? `编辑${label}` : `${label}详情`;
    if (window.DetailModalKit && window.DetailModalKit.paintEditSaveButton) window.DetailModalKit.paintEditSaveButton(pen, editing, `编辑${label}`);
  };
  const enterEdit = () => {
    editing = true;
    paint();
    bodyEl.innerHTML = flowFormHtml(flowType, d, funds, investors, true);
    bindFlowSign(bodyEl, flowType, funds, investors);
    base = window.DetailModalKit ? window.DetailModalKit.snapshot(modal) : '';
  };
  const doSave = async () => {
    let payload;
    try { payload = flowPayloadFrom(bodyEl, flowType); } catch (err) { kbTip(err.message, 'err'); return false; }
    if (pen) pen.disabled = true;
    try {
      const r = await api(`/investor-cashflows/${d.id}`, { method: 'PATCH', body: payload });
      Object.assign(d, r.data || {}, payload, { distribution_type: payload.distribution_type || null });
      editing = false;
      bodyEl.innerHTML = viewHtml();
      paint();
      kbTip(`${label}记录已更新`);
      if (typeof onSaved === 'function') onSaved();
      return true;
    } catch (err) {
      kbTip(err.message, 'err');
      return false;
    } finally {
      if (pen) pen.disabled = false;
    }
  };
  if (pen) {
    pen.addEventListener('click', async () => {
      if (!editing) { enterEdit(); return; }
      await doSave();
    });
  }
  modal.__dmGuard = async () => {
    if (!editing) { close(); return; }
    if (!window.DetailModalKit || window.DetailModalKit.snapshot(modal) === base) { close(); return; }
    const act = await window.DetailModalKit.askExitSave();
    if (act === 'cancel') return;
    if (act === 'discard') { close(); return; }
    if (await doSave()) close();
  };
}
async function renderInvestorManagement(root) {
  root.innerHTML = pageHead('投资人管理', '', '');
  const summaryHost = document.createElement('div');
  summaryHost.className = 'stat-cards-host';
  root.appendChild(summaryHost);
  const tabBar = document.createElement('div');
  tabBar.className = 'page-tabs';
  tabBar.innerHTML = `
    <button class="page-tab active" data-inv-tab="info">投资人信息</button>
    <button class="page-tab" data-inv-tab="contribution">出资记录</button>
    <button class="page-tab" data-inv-tab="distribution">分配记录</button>`;
  root.appendChild(tabBar);
  const body = document.createElement('div');
  body.className = 'page-body';
  root.appendChild(body);
  body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';

  const infoState = { page: 1, q: '', type: '', status: '', sortKey: 'name', sortDir: 'asc' };
  const flowStates = {
    contribution: { page: 1, q: '', from: '', to: '', investor: '', invType: '', sortKey: 'trade_date', sortDir: 'desc' },
    distribution: { page: 1, q: '', from: '', to: '', investor: '', invType: '', sortKey: 'trade_date', sortDir: 'desc' },
  };
  let active = 'info';
  let funds = [];
  let investors = [];
  let summary = { total: 0, active: 0, gp: 0, employee: 0, committed: 0, contributed: 0, distributed: 0, residual: 0, total_value: 0, net: 0 };
  let reconciliation = { fund_count: 0, ok_count: 0, all_ok: false, items: [] };

  const renderSummary = () => {
    const cards = [
      {
        tone: 'navy',
        title: '投资人总数',
        icon: 'users',
        value: `<b>${summary.total}</b><em>位</em>`,
        note: `在管 <b>${summary.active}</b> 位 <i>·</i> GP <b>${summary.gp}</b> <i>·</i> 员工 <b>${summary.employee}</b>`,
      },
      {
        tone: 'blue',
        title: '累计认缴',
        icon: 'wallet',
        value: invMoney(summary.committed),
        note: '基金认缴规模合计',
      },
      {
        tone: 'amber',
        title: '累计实缴',
        icon: 'down',
        value: invMoney(summary.contributed),
        note: `实缴率 <b>${invPct(summary.paid_rate)}</b> <i>·</i> 未缴 ${invMoney(summary.unpaid_commitment)}`,
      },
      {
        tone: 'green',
        title: '累计分配',
        icon: 'up',
        value: invMoney(summary.distributed),
        note: `持有净值 ${invMoney(summary.residual)} <i>·</i> 总价值 ${invMoney(summary.total_value)}`,
      },
    ];
    window.StatCards.render(summaryHost, { className: 'stat-cards--investor', cards });
  };

  function openFundReconciliation() {
    const items = reconciliation.items || [];
    const totals = reconciliation.totals || {};
    const { modal, close } = invModalShell('wide');
    const moneyCell = (v) => `<td><b class="inv-money">${invMoney(v)}</b></td>`;
    const rows = items.map((f) => `<tr>
      <td><div class="inv-recon-fund"><b>${esc(f.fund_short || f.fund_name)}</b><small>${esc(f.gp_name || f.manager_name || '—')}</small></div></td>
      ${moneyCell(f.committed_amount)}
      ${moneyCell(f.paid_in_amount)}
      ${moneyCell(f.project_cost)}
      ${moneyCell(f.exit_proceeds)}
      ${moneyCell(f.cash_balance)}
      ${moneyCell(f.holdings_value)}
      ${moneyCell(f.nav)}
      ${moneyCell(f.distribution_amount)}
      ${moneyCell(f.total_value)}
      ${moneyCell(f.gain)}
      <td class="inv-recon-ratio"><b>${Number(f.tvpi || 0).toFixed(2)}x</b><small>DPI ${Number(f.dpi || 0).toFixed(2)}x</small></td>
      <td>${f.ok ? '<span class="inv-recon-ok">✓ 对平</span>' : '<span class="inv-recon-bad">待核</span>'}</td>
    </tr>`).join('') || '<tr><td colspan="13" class="empty">暂无基金钩稽数据</td></tr>';
    const issueRows = items.flatMap((f) => (f.issues || []).map((x) => `<li><b>${esc(f.fund_short || f.fund_name)}</b>：${esc(x)}</li>`)).join('');
    const totalItem = (label, key, cls = '') => `<div class="inv-recon-total ${cls}"><span>${label}</span><b>${invMoney(totals[key])}</b></div>`;
    modal.innerHTML = `
      <h3>基金钩稽总账 <span class="inv-recon-head-pill ${reconciliation.all_ok ? 'ok' : 'warn'}">${reconciliation.all_ok ? `✓ ${reconciliation.ok_count}/${reconciliation.fund_count} 对平` : `! ${reconciliation.ok_count}/${reconciliation.fund_count} 对平`}</span></h3>
      <div class="inv-recon-formula">
        <div><b>投资人侧</b>：投资人认缴 = 基金认缴；投资人出资 = 基金实缴；投资人分配 = 基金分配；投资人持有净值 = 基金净值 × 份额。</div>
        <div><b>基金侧</b>：基金现金 = 实缴 − 项目出资 + 退出回款 − 已分配；基金净值 = 基金现金 + 持有估值。</div>
        <div><b>收益侧</b>：总价值 = 基金净值 + 已分配；增值 = 总价值 − 实缴；TVPI = 总价值 ÷ 实缴，DPI = 已分配 ÷ 实缴。</div>
      </div>
      <div class="inv-recon-totals">
        ${totalItem('认缴', 'committed_amount')}
        ${totalItem('实缴', 'paid_in_amount', 'out')}
        ${totalItem('项目出资', 'project_cost')}
        ${totalItem('退出回款', 'exit_proceeds', 'in')}
        ${totalItem('基金现金', 'cash_balance')}
        ${totalItem('持有估值', 'holdings_value')}
        ${totalItem('基金净值', 'nav', 'in')}
        ${totalItem('已分配', 'distribution_amount', 'in')}
        ${totalItem('总价值', 'total_value', 'in')}
        ${totalItem('增值', 'gain', 'in')}
      </div>
      <div class="fund-table-wrap">
        <table class="fund-table inv-recon-table">
          <thead><tr><th>基金 / GP</th><th>认缴</th><th>实缴</th><th>项目出资</th><th>退出回款</th><th>基金现金</th><th>持有估值</th><th>基金净值</th><th>已分配</th><th>总价值</th><th>增值</th><th>TVPI / DPI</th><th>钩稽</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${issueRows ? `<div class="inv-recon-issues"><b>待核差异</b><ul>${issueRows}</ul></div>` : '<div class="inv-recon-clean">✓ 五只基金的认缴、实缴、出资、退出回款、分配、净值与持有估值均已对平。</div>'}
      <div class="form-actions"><button class="btn subtle" type="button" data-iclose>关闭</button></div>`;
    modal.querySelectorAll('[data-iclose]').forEach((b) => b.addEventListener('click', close));
  }

  async function loadBase() {
    const [fr, ir] = await Promise.all([api('/funds'), api('/investors')]);
    funds = fr.data || [];
    investors = ir.data || [];
    summary = ir.summary || {
      total: investors.length, active: 0, gp: 0, employee: 0,
      committed: 0, contributed: 0, distributed: 0, residual: 0, total_value: 0, net: 0,
    };
    reconciliation = ir.reconciliation || reconciliation;
    renderSummary();
  }

  async function loadInfo() {
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    try {
      await loadBase();
      const opt = (list, cur, allLabel) => `<option value="">${allLabel}</option>${list.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
      window.DataTable.mount(body, {
        title: '投资人信息',
        subtitle: 'GP、LP 与员工跟投档案，认缴、实缴和持有净值',
        columns: [
          {
            key: 'name', label: '投资人', sortable: true, sortValue: (i) => `${i.investor_type === 'GP' ? '0' : '1'}-${i.name || ''}`,
            render: (i) => {
              const isGp = i.investor_type === 'GP';
              return `<div class="inv-name-cell">${invTableLogo(i.name, i.investor_type, i.avatar_url)}<div class="inv-name-main"><b>${esc(i.name)}</b><small class="inv-cell-sub">${esc(i.investor_type || '其他机构')}</small></div></div>`;
            },
          },
          {
            key: 'contact_name', label: '联系人', sortable: true, sortValue: (i) => i.contact_name || '',
            render: (i) => `<div class="inv-contact-cell"><span>${esc(i.contact_name || '—')}</span><small class="inv-cell-sub">${esc(i.phone || '未填写手机号')}</small></div>`,
          },
          {
            key: 'committed_amount', label: '累计认缴', sortable: true, sortValue: (i) => Number(i.committed_amount || 0),
            render: (i) => `<b class="inv-money">${invMoney(i.committed_amount)}</b><small class="inv-cell-sub">${Number(i.fund_count || 0)} 只基金</small>`,
          },
          {
            key: 'contributed_amount', label: '累计实缴', sortable: true, sortValue: (i) => Number(i.contributed_amount || 0),
            render: (i) => `<b class="inv-money out">${invMoney(i.contributed_amount)}</b>`,
          },
          {
            key: 'paid_rate', label: '实缴进度', sortable: true, sortValue: (i) => Number(i.paid_rate || 0),
            render: (i) => {
              const rate = Number(i.paid_rate || 0);
              const ratePct = window.uiProgressPct ? window.uiProgressPct(rate) : `${rate.toFixed(1)}%`;
              return `<b class="inv-money">${ratePct}</b>`;
            },
          },
          { key: 'residual_value', label: '持有净值', sortable: true, sortValue: (i) => Number(i.residual_value || 0), render: (i) => `<b class="inv-money">${invMoney(i.residual_value)}</b>` },
          { key: 'distributed_amount', label: '累计分配', sortable: true, sortValue: (i) => Number(i.distributed_amount || 0), render: (i) => `<b class="inv-money in">${invMoney(i.distributed_amount)}</b>` },
        ],
        filters: [
          { key: 'investor_type', allLabel: '全部类型', options: INV_TYPES },
          { key: 'status', allLabel: '全部状态', options: [{ value: 'active', label: '在管' }, { value: 'inactive', label: '暂停' }] },
        ],
        search: { placeholder: '搜索', keys: ['name', 'contact_name', 'region', 'tax_no', 'email', 'employee_username'] },
        rows: investors,
        sortKey: 'name',
        sortDir: 'asc',
        pageSize: 10,
        countText: (n) => `共 ${n} 位`,
        emptyText: '暂无符合筛选条件的投资人',
        rowClass: (i) => (i.investor_type === 'GP' ? 'inv-gp-row' : ''),
        rowActions: [
          { key: 'view', icon: 'info', title: '查看投资人', onClick: (row) => openInvestorDetail(row, () => loadInfo()) },
          {
            key: 'delete', icon: 'delete', title: '删除投资人', danger: true, visible: () => invCanWrite(),
            onClick: async (row) => {
              if (!window.confirm(`确认删除投资人「${row.name}」？\n仅可删除没有基金认缴与资金流水的投资人。`)) return;
              try {
                await api(`/investors/${row.id}`, { method: 'DELETE' });
                kbTip('投资人已删除');
                loadInfo();
              } catch (e) {
                kbTip(e.message, 'err');
              }
            },
          },
        ],
        actions: invCanWrite() ? [{ label: '新增投资人', onClick: () => openInvestorForm(null, 'create', () => loadInfo()) }] : [],
        afterRender: () => { if (window.applyTableColumnAlign) window.applyTableColumnAlign(); },
      });
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">投资人档案加载失败：${esc(e.message)}</div></div>`;
    }
  }

  async function loadFlows(flowType) {
    const st = flowStates[flowType];
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    try {
      if (!funds.length || !investors.length) await loadBase();
      const r = await api(`/investor-cashflows?flow_type=${flowType}`);
      const all = r.data || [];
      const label = invFlowLabel(flowType);
      const earliestDate = all.reduce((min, x) => {
        const d = String(x.trade_date || '').slice(0, 10);
        return d && (!min || d < min) ? d : min;
      }, '');
      if (!st.from) st.from = earliestDate;
      if (!st.to) st.to = foToday();
      const investorOptions = [...new Map(all.map((x) => [x.investor_id, x.investor_name])).entries()];
      const typeOptions = flowType === 'distribution'
        ? [...new Set(all.map((x) => x.distribution_type).filter(Boolean))]
        : [...new Set([...INV_TYPES, ...all.map((x) => x.investor_type).filter(Boolean)])];
      const typeAllLabel = flowType === 'distribution' ? '全部分配类型' : '全部类型';
      const columns = [
        { key: 'trade_date', label: '交易日期', sortable: true, render: (x) => invDate(x.trade_date) },
        { key: 'fund_name', label: '基金', sortable: true, sortValue: (x) => x.fund_name || x.fund_short || '', render: (x) => `<div class="inv-fund-cell"><b>${esc(x.fund_name || x.fund_short || '—')}</b><small>${esc(x.fund_short || '')}</small></div>` },
        { key: 'investor_name', label: '投资人', sortable: true, render: (x) => `<div class="inv-fund-cell"><b>${esc(x.investor_name)}</b><small>${esc(x.fund_name || '')}</small></div>` },
        { key: 'investor_type', label: '类型', render: (x) => invTypeTag(x.investor_type) },
      ];
      if (flowType === 'distribution') columns.push({ key: 'distribution_type', label: '分配类型', render: (x) => esc(x.distribution_type || '—') });
      columns.push({ key: 'amount', label: '金额', sortable: true, sortValue: (x) => Number(x.amount || 0), render: (x) => `<b class="inv-money ${flowType === 'distribution' ? 'in' : ''}">${invMoney(x.amount)}</b>` });
      window.DataTable.mount(body, {
        title: `${label}记录`,
        subtitle: `${label}日期、基金、投资人与金额`,
        columns,
        filters: [
          { type: 'dateRange', key: 'trade_date', fromKey: 'from', toKey: 'to', from: st.from || earliestDate, to: st.to || foToday() },
          { key: 'investor_id', allLabel: '全部投资人', options: investorOptions.map(([id, name]) => ({ value: id, label: name })), value: st.investor },
          {
            key: flowType === 'distribution' ? 'distribution_type' : 'investor_type',
            allLabel: typeAllLabel,
            options: typeOptions,
            value: st.invType,
          },
        ],
        search: { placeholder: '搜索投资人 / 基金', keys: ['investor_name', 'fund_short', 'fund_name', 'distribution_type'], value: st.q },
        rows: all,
        sortKey: 'trade_date',
        sortDir: 'desc',
        pageSize: 10,
        countText: (n) => `共 ${n} 笔`,
        emptyText: `暂无${label}记录`,
        rowActions: [
          { key: 'view', icon: 'info', title: `查看${label}详情`, visible: () => invCanWrite(), onClick: (x) => openFlowDetail(flowType, x, funds, investors, () => loadFlows(flowType)) },
          {
            key: 'delete', icon: 'delete', title: `删除${label}`, danger: true, visible: () => invCanWrite(),
            onClick: async (x) => {
              if (!window.confirm(`确认删除这条${label}记录？\n${x.investor_name} · ${x.fund_short || x.fund_name} · ${foShortAmount(Number(x.amount))}`)) return;
              try {
                await api(`/investor-cashflows/${x.id}`, { method: 'DELETE' });
                kbTip(`${label}记录已删除`);
                loadFlows(flowType);
              } catch (e) {
                kbTip(e.message, 'err');
              }
            },
          },
        ],
        actions: invCanWrite() ? [{ label: `新增${label}`, onClick: () => openFlowForm(flowType, null, funds, investors, () => loadFlows(flowType)) }] : [],
        afterRender: (h, ctx) => {
          st.q = ctx.state.q;
          st.from = ctx.state.filters.from;
          st.to = ctx.state.filters.to;
          st.investor = ctx.state.filters.investor_id;
          st.invType = ctx.state.filters[flowType === 'distribution' ? 'distribution_type' : 'investor_type'];
          if (window.applyTableColumnAlign) window.applyTableColumnAlign();
        },
        onReset: (ctx) => {
          Object.assign(st, { q: '', from: earliestDate, to: foToday(), investor: '', invType: '' });
          ctx.state.filters = { from: earliestDate, to: foToday(), investor_id: '', distribution_type: '', investor_type: '' };
        },
      });
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${invFlowLabel(flowType)}记录加载失败：${esc(e.message)}</div></div>`;
    }
  }

  tabBar.querySelectorAll('[data-inv-tab]').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.dataset.invTab === active) return;
    active = btn.dataset.invTab;
    tabBar.querySelectorAll('[data-inv-tab]').forEach((x) => x.classList.toggle('active', x === btn));
    if (active === 'info') loadInfo();
    else loadFlows(active);
  }));

  await loadInfo();
}

window.renderInvestorManagement = renderInvestorManagement;
