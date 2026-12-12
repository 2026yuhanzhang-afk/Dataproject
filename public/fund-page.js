/* 基金总览与基金交易记录页面 */
const FO_PALETTE = ['#245b7a', '#2f8578', '#b8843c', '#7d5f91', '#b65d55', '#5f7b3b', '#3e6fae', '#8a6a4b'];
const FO_INVEST_TYPES = ['原始股', '增资', '受让老股', '并购'];
const FO_EXIT_TYPES = ['二级市场卖出', '转让老股', '回购', '清算'];
const FO_TRADE_TYPES = [...FO_INVEST_TYPES, ...FO_EXIT_TYPES];
const FO_OUTFLOW = FO_INVEST_TYPES;
const FO_FUND_WRITE_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin', 'finance_cashier'];
const FUND_LOGO_TONES = {
  创业投资基金: '#2f6fb0',
  股权投资基金: '#2f8578',
  并购基金: '#a8652f',
  母基金: '#7d5f91',
  其他: '#5b718c',
};
function fundTypeShort(type) {
  const text = String(type || '').trim();
  if (!text) return '—';
  if (text === '创业投资基金') return '创投';
  if (text === '股权投资基金') return '股权';
  if (text === '并购基金') return '并购';
  return text;
}
function fundTypeClass(type) {
  return {
    创业投资基金: 'info',
    股权投资基金: 'teal',
    并购基金: 'orange',
    母基金: 'violet',
    其他: 'muted',
  }[type] || 'muted';
}

function fundLogoHtml(f, extra = '') {  const data = f || {};
  const short = String(data.short_name || data.name || '').trim();
  const chars = Array.from(short).slice(0, 2).join('') || '基';
  const url = data.logo_url ? String(data.logo_url) : '';
  const tone = FUND_LOGO_TONES[data.fund_type] || FUND_LOGO_TONES['其他'];
  const style = url ? '' : ` style="color:${tone};border-color:${tone}33;background:linear-gradient(145deg,${tone}10,${tone}24)"`;
  return `<i class="fund-logo ${extra}"${style}>${url ? `<img src="${esc(url)}" alt="${esc(short)}" />` : `<b>${esc(chars)}</b>`}</i>`;
}

function foNum(v, digits = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const p = 10 ** digits;
  const rounded = Math.round((Math.abs(n) + Number.EPSILON) * p) / p;
  return rounded.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function foYi(v, digits = 2) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n < 0 ? '-' : ''}${foNum(n / 100000000, digits)}`;
}
function foWan(v, digits = 2) {
  if (v == null || v === '' || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n < 0 ? '-' : ''}${foNum(n / 10000, digits)}`;
}
function foAmount(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  const body = abs >= 100000000 ? `${foNum(abs / 100000000, 2)} 亿` : `${foNum(abs / 10000, 2)} 万`;
  return `${n < 0 ? '-' : ''}${body}`;
}
function foShortAmount(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  const body = abs >= 100000000 ? `${foNum(abs / 100000000, 2)} 亿` : `${foNum(abs / 10000, 2)} 万`;
  return `${n < 0 ? '-' : ''}${body}`;
}
function foSignedShortAmount(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n < 0 ? '-' : '+'}${foShortAmount(Math.abs(n))}`;
}
function foPct(v, digits = 1) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${(Number(v) * 100).toFixed(digits)}%`;
}
function foX(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return `${Number(v).toFixed(2)}x`;
}
function foToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function foDateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 0));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function foDateOnly(v) {
  return v ? String(v).slice(0, 10) : '';
}
function foPagerHtml(page, totalPages) {
  const total = Math.max(1, Number(totalPages) || 1);
  const current = Math.min(total, Math.max(1, Number(page) || 1));
  const nums = new Set([1, total, current - 1, current, current + 1]);
  if (total <= 7) for (let i = 1; i <= total; i += 1) nums.add(i);
  const sorted = [...nums].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const btn = (label, target, disabled, extra = '') => `<button type="button" class="fund-page-btn ${extra}" data-fpage="${target}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  let numbers = '';
  let prev = 0;
  sorted.forEach((n) => {
    if (n - prev > 1) numbers += '<span class="fund-page-gap">…</span>';
    numbers += btn(String(n), n, false, n === current ? 'active' : '');
    prev = n;
  });
  return `<div class="fund-pager">
    <span class="fund-page-total">第 ${current} / ${total} 页</span>
    <div class="fund-page-nav">
      ${btn('首页', 1, current === 1)}
      ${btn('上一页', current - 1, current === 1)}
      ${numbers}
      ${btn('下一页', current + 1, current === total)}
      ${btn('尾页', total, current === total)}
    </div>
  </div>`;
}
function foBindPager(root, go) {
  root.querySelectorAll('[data-fpage]').forEach((b) => {
    b.addEventListener('click', () => {
      const page = Number(b.dataset.fpage || 0);
      if (page > 0) go(page);
    });
  });
}
function foSortableTh(label, key, state) {
  const active = state.sortKey === key;
  const token = active ? (state.sortDir === 'asc' ? '↑' : '↓') : '↕';
  return `<th class="fund-sortable"><button type="button" class="fund-sort-btn ${active ? 'active' : ''}" data-fsort="${key}">${label}<span>${token}</span></button></th>`;
}
function foTxRound(name) {
  const m = String(name || '').match(/(Pre-[A-Z]\+?|[A-Z]\+?|天使|种子|战略)\s*轮/i);
  return m ? m[0].replace(/\s+/g, '') : '未标注';
}
function foCanWrite() {
  return Boolean(state.user) && FO_FUND_WRITE_ROLES.includes(state.user.role);
}
function foMix(hex, ratio) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const f = (x) => Math.round(x + (255 - x) * ratio).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}
function foSub(node) {
  return Array.isArray(node.children) ? node.children : [];
}
function foTreeTotal(tree) {
  return (tree || []).reduce((s, x) => s + Number(x.value || 0), 0);
}

/* 三层环形图：一级从 12 点方向起逆时针，二级/三级严格嵌在父级扇区内 */
function foArcPath(cx, cy, r0, r1, a0, a1) {
  const rad = (d) => d * Math.PI / 180;
  const pt = (r, a) => [cx - r * Math.sin(rad(a)), cy - r * Math.cos(rad(a))];
  let span = a1 - a0;
  if (span < 0.01) return '';
  if (span > 359.99) span = 359.99;
  const end = a0 + span;
  const p1 = pt(r1, a0);
  const p2 = pt(r1, end);
  const p3 = pt(r0, end);
  const p4 = pt(r0, a0);
  const large = span > 180 ? 1 : 0;
  return `M ${p1[0].toFixed(2)} ${p1[1].toFixed(2)} A ${r1} ${r1} 0 ${large} 0 ${p2[0].toFixed(2)} ${p2[1].toFixed(2)} L ${p3[0].toFixed(2)} ${p3[1].toFixed(2)} A ${r0} ${r0} 0 ${large} 1 ${p4[0].toFixed(2)} ${p4[1].toFixed(2)} Z`;
}

function foSunburst(tree, centerLabel, chartId) {
  const data = Array.isArray(tree) ? tree : [];
  const total = foTreeTotal(data);
  if (!total) return '<div class="fo-chart-empty">暂无可展示的赛道数据</div>';
  const cx = 180;
  const cy = 180;
  const rings = [[52, 92], [92, 128], [128, 164]];
  let cursor = 0;
  const paths = [];
  const legend = [];
  const segAttr = (path, name, value, level, l1) => [
    `data-path="${esc(path)}"`,
    `data-name="${esc(name)}"`,
    `data-value="${Number(value) || 0}"`,
    `data-pct="${(Number(value) / total * 100).toFixed(2)}"`,
    `data-level="${level}"`,
    `data-l1="${esc(l1)}"`,
  ].join(' ');
  data.forEach((l1, i) => {
    const base = FO_PALETTE[i % FO_PALETTE.length];
    const span = Number(l1.value || 0) / total * 360;
    const start = cursor;
    cursor += span;
    if (span < 0.02) return;
    const d = foArcPath(cx, cy, rings[0][0], rings[0][1], start, start + span);
    paths.push(`<path d="${d}" fill="${base}" stroke="#fff" stroke-width="1.2" ${segAttr(l1.name, l1.name, l1.value, 1, l1.name)}></path>`);
    legend.push({ name: l1.name, value: l1.value, color: base });
    const kids = foSub(l1).slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
    let c1 = start;
    kids.forEach((l2, j) => {
      const s2 = Number(l2.value || 0) / Number(l1.value || 1) * span;
      const st2 = c1;
      c1 += s2;
      if (s2 < 0.02) return;
      const c2 = foMix(base, 0.18 + (j % 3) * 0.04);
      const d2 = foArcPath(cx, cy, rings[1][0], rings[1][1], st2, st2 + s2);
      paths.push(`<path d="${d2}" fill="${c2}" stroke="#fff" stroke-width="1" ${segAttr(`${l1.name} / ${l2.name}`, l2.name, l2.value, 2, l1.name)}></path>`);
      const kids3 = foSub(l2).slice().sort((a, b) => Number(b.value || 0) - Number(a.value || 0));
      let c3 = st2;
      kids3.forEach((l3, k) => {
        const s3 = Number(l3.value || 0) / Number(l2.value || 1) * s2;
        const st3 = c3;
        c3 += s3;
        if (s3 < 0.02) return;
        const c3Color = foMix(base, 0.36 + (k % 3) * 0.05);
        const d3 = foArcPath(cx, cy, rings[2][0], rings[2][1], st3, st3 + s3);
        paths.push(`<path d="${d3}" fill="${c3Color}" stroke="#fff" stroke-width="0.9" ${segAttr(`${l1.name} / ${l2.name} / ${l3.name}`, l3.name, l3.value, 3, l1.name)}></path>`);
      });
    });
  });
  const legendHtml = legend.map((x) => `<button type="button" class="fo-legend-item" data-fotrack="${esc(x.name)}" aria-pressed="false"><i style="background:${x.color}"></i><b>${esc(x.name)}</b><em>${foShortAmount(x.value)} · ${(x.value / total * 100).toFixed(1)}%</em></button>`).join('');
  return `
    <div class="fo-ring-wrap">
      <svg class="fo-ring" viewBox="0 0 360 360" role="img" aria-label="${esc(centerLabel)}三级赛道环形图" data-fo-ring="${esc(chartId)}" data-total="${total}" data-center-label="${esc(centerLabel)}">
        ${paths.join('')}
        <circle cx="${cx}" cy="${cy}" r="51" fill="#fff" stroke="#e6ebf2" stroke-width="1" />
        <text x="${cx}" y="${cy - 8}" text-anchor="middle" class="fo-ring-center-label" data-center-label-text>${esc(centerLabel)}</text>
        <text x="${cx}" y="${cy + 15}" text-anchor="middle" class="fo-ring-center-value" data-center-value>${foShortAmount(total)}</text>
      </svg>
      <div class="fo-ring-legend">${legendHtml}</div>
    </div>`;
}

/* ---------------------------------------------------------------- 基金总览交互图表 */
let foChartSeq = 0;

function foTruncateText(value, max) {
  const chars = Array.from(String(value || ''));
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, Math.max(1, max - 1)).join('')}…`;
}

function foEnsureChartTip(host) {
  let tip = host.querySelector(':scope > .fo-chart-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'fo-chart-tip';
    tip.hidden = true;
    host.appendChild(tip);
  }
  return tip;
}

function foPlaceChartTip(tip, html, event) {
  if (!tip || !event) return;
  tip.innerHTML = html;
  tip.hidden = false;
  const gap = 14;
  const vw = window.innerWidth || 1200;
  const vh = window.innerHeight || 800;
  let left = event.clientX + gap;
  let top = event.clientY + gap;
  const tw = tip.offsetWidth || 180;
  const th = tip.offsetHeight || 60;
  if (left + tw > vw - 8) left = event.clientX - tw - gap;
  if (top + th > vh - 8) top = event.clientY - th - gap;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
}

function foHideChartTip(tip) {
  if (tip) tip.hidden = true;
}

function foBarDomain(values) {
  const nums = values.map((v) => Number(v)).filter(Number.isFinite);
  if (!nums.length) return { min: 0, max: 1 };
  let min = Math.min(0, ...nums);
  let max = Math.max(0, ...nums);
  if (min === 0 && max === 0) max = 1;
  const gran = (v) => {
    const a = Math.abs(Number(v) || 0);
    if (a >= 10) return 5;
    if (a >= 5) return 2;
    if (a >= 2) return 1;
    if (a >= 1) return 0.5;
    if (a >= 0.4) return 0.25;
    return 0.1;
  };
  if (max > 0) {
    const g = gran(max);
    max = Math.ceil(max / g) * g;
  }
  if (min < 0) {
    const g = gran(min);
    min = -Math.ceil(Math.abs(min) / g) * g;
  }
  return { min, max };
}

function foBarSteps(min, max) {
  if (min < 0 || max >= 10) return 5;
  if (max >= 2) return Math.min(5, Math.max(2, Math.round(max)));
  if (max >= 1) return 3;
  return 4;
}

function foAxisLabel(value) {
  const abs = Math.abs(Number(value) || 0);
  return foNum(value, abs >= 10 ? 1 : 2).replace(/\.?0+$/, '');
}

function foHorizontalBars(host, rows, opts = {}) {
  if (!host) return;
  const list = (Array.isArray(rows) ? rows : []).filter((r) => r && Number.isFinite(Number(r.value)));
  if (!list.length) {
    host.innerHTML = `<div class="fo-chart-empty">${esc(opts.empty || '暂无数据')}</div>`;
    return;
  }
  const width = Math.max(300, Math.round(host.clientWidth || 560));
  const compact = width < 430;
  const labelW = compact ? 80 : 104;
  const plotX = labelW;
  const plotW = Math.max(90, width - labelW - 16);
  const rowH = compact ? 42 : 44;
  const top = 8;
  const bottom = 24;
  const height = top + list.length * rowH + bottom;
  const values = list.map((r) => Number(r.value) || 0);
  const domain = foBarDomain(values);
  const span = Math.max(0.0001, domain.max - domain.min);
  const x = (v) => plotX + ((Number(v) || 0) - domain.min) / span * plotW;
  const zeroX = x(0);
  const gid = `foBarGrad${++foChartSeq}`;
  const grad = opts.gradient || ['#1f5f8b', '#3d9b8d'];
  const steps = foBarSteps(domain.min, domain.max);

  let grid = '';
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const gx = plotX + plotW * t;
    const val = domain.min + span * t;
    grid += `<line class="fo-grid-line" x1="${gx.toFixed(1)}" y1="${top}" x2="${gx.toFixed(1)}" y2="${top + list.length * rowH - 6}"/>`;
    grid += `<text class="fo-axis-text" x="${gx.toFixed(1)}" y="${height - 7}" text-anchor="middle">${esc(foAxisLabel(val))}</text>`;
  }
  if (domain.min < 0) {
    grid += `<line class="fo-zero-line" x1="${zeroX.toFixed(1)}" y1="${top}" x2="${zeroX.toFixed(1)}" y2="${top + list.length * rowH - 6}"/>`;
  }

  const bars = list.map((row, i) => {
    const y = top + i * rowH;
    const v = Number(row.value) || 0;
    const edge = x(v);
    const bx = Math.min(edge, zeroX);
    const bw = Math.max(1.5, Math.abs(edge - zeroX));
    const active = opts.activeId != null && String(opts.activeId) === String(row.id);
    const fill = v < 0 ? '#bf5b52' : `url(#${gid})`;
    const valText = opts.valueText ? opts.valueText(row) : String(v);
    const textW = Math.min(66, String(valText).length * 6.4);
    let tx;
    let anchor;
    let ink;
    if (v >= 0) {
      tx = bx + bw + 5;
      if (tx + textW > width - 2) { tx = bx + bw - 5; anchor = 'end'; ink = '#fff'; } else { anchor = 'start'; ink = '#2d4058'; }
    } else {
      tx = bx - 5;
      if (tx - textW < 2) { tx = bx + 5; anchor = 'start'; ink = '#fff'; } else { anchor = 'end'; ink = '#b24a43'; }
    }
    const sub = row.sub ? `<text class="fo-bar-sub" x="0" y="${y + 29}">${esc(foTruncateText(row.sub, compact ? 10 : 14))}</text>` : '';
    return `<g class="fo-bar-g${active ? ' is-active' : ''}" data-fo-bar="${esc(row.id)}" tabindex="0" role="button" aria-label="${esc(`${row.label} ${valText}${opts.unit || ''}`)}">
      <rect class="fo-bar-hit" x="0" y="${y - 2}" width="${width}" height="${rowH}" rx="6"></rect>
      <text class="fo-bar-label" x="0" y="${y + 15}">${esc(foTruncateText(row.label, compact ? 7 : 10))}</text>
      ${sub}
      <rect class="fo-bar-track" x="${plotX}" y="${y + 12}" width="${plotW}" height="14" rx="7"></rect>
      <rect class="fo-bar-fill" x="${bx.toFixed(1)}" y="${y + 12}" width="${bw.toFixed(1)}" height="14" rx="7" fill="${fill}"></rect>
      <text class="fo-bar-amount" x="${tx.toFixed(1)}" y="${y + 23}" text-anchor="${anchor}" fill="${ink}">${esc(valText)}</text>
    </g>`;
  }).join('');

  host.innerHTML = `<svg class="fo-bars" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(opts.ariaLabel || '水平柱状图')}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${grad[0]}"/><stop offset="100%" stop-color="${grad[1]}"/></linearGradient></defs>
    ${grid}${bars}
  </svg>`;

  const tip = foEnsureChartTip(host);
  const svg = host.querySelector('.fo-bars');
  const groups = [...svg.querySelectorAll('.fo-bar-g')];
  let hot = null;
  const setHot = (g) => {
    if (hot === g) return;
    if (hot) hot.classList.remove('is-hot');
    hot = g;
    if (hot) hot.classList.add('is-hot');
  };
  const show = (g, event) => {
    const row = list.find((r) => String(r.id) === g.dataset.foBar);
    if (!row) return;
    const meta = opts.tip ? opts.tip(row) : [];
    foPlaceChartTip(tip, `<b>${esc(row.label)}</b><span><em>${esc(opts.valueLabel || '数值')}</em><strong>${esc(opts.valueText ? opts.valueText(row) : row.value)}${esc(opts.unit || '')}</strong></span>${meta.map(([k, v]) => `<span><em>${esc(k)}</em><strong>${esc(v)}</strong></span>`).join('')}`, event);
  };
  svg.addEventListener('pointermove', (event) => {
    const rect = svg.getBoundingClientRect();
    const y = (event.clientY - rect.top) * (height / Math.max(1, rect.height));
    const idx = Math.floor((y - top) / rowH);
    const g = groups[idx];
    if (!g) { setHot(null); foHideChartTip(tip); return; }
    setHot(g);
    show(g, event);
  });
  svg.addEventListener('pointerleave', () => { setHot(null); foHideChartTip(tip); });
  groups.forEach((g) => {
    const pick = () => {
      const row = list.find((r) => String(r.id) === g.dataset.foBar);
      if (row && opts.onPick) opts.onPick(row);
    };
    g.addEventListener('click', pick);
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pick();
      }
    });
  });
}

function bindFoRings(host) {
  if (!host) return;
  const tip = foEnsureChartTip(host);
  host.querySelectorAll('[data-fo-ring]').forEach((svg) => {
    const paths = [...svg.querySelectorAll('path[data-path]')];
    const centerLabel = svg.querySelector('[data-center-label-text]');
    const centerValue = svg.querySelector('[data-center-value]');
    const baseLabel = svg.dataset.centerLabel || '合计';
    const total = Number(svg.dataset.total) || 0;
    const legend = [...(svg.parentElement?.querySelectorAll('[data-fotrack]') || [])];
    let active = null;
    const trackValue = (name) => {
      const p = paths.find((x) => x.dataset.level === '1' && x.dataset.l1 === name);
      return Number(p?.dataset.value || 0);
    };
    const apply = (track, hotPath) => {
      paths.forEach((p) => {
        const same = track && p.dataset.l1 === track;
        p.classList.toggle('is-dim', Boolean(track) && !same);
        p.classList.toggle('is-hot', hotPath ? p === hotPath : Boolean(track) && same);
      });
      legend.forEach((btn) => {
        const on = Boolean(track) && btn.dataset.fotrack === track;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    };
    const restoreCenter = () => {
      if (active) {
        centerLabel.textContent = foTruncateText(active, 9);
        centerValue.textContent = foShortAmount(trackValue(active));
      } else {
        centerLabel.textContent = baseLabel;
        centerValue.textContent = foShortAmount(total);
      }
    };
    const setActive = (track) => {
      active = track || null;
      apply(active);
      restoreCenter();
    };
    const show = (p, event) => {
      const value = Number(p.dataset.value) || 0;
      const level = { 1: '一级赛道', 2: '二级赛道', 3: '三级赛道' }[p.dataset.level] || '赛道';
      foPlaceChartTip(tip, `<b>${esc(p.dataset.path)}</b><span><em>${level}</em><strong>${foShortAmount(value)}</strong></span><span><em>占总额</em><strong>${esc(p.dataset.pct)}%</strong></span>`, event);
    };
    paths.forEach((p) => {
      p.addEventListener('pointerenter', (event) => {
        apply(p.dataset.l1, p);
        centerLabel.textContent = foTruncateText(p.dataset.name, 9);
        centerValue.textContent = foShortAmount(Number(p.dataset.value) || 0);
        show(p, event);
      });
      p.addEventListener('pointermove', (event) => show(p, event));
      p.addEventListener('pointerleave', () => {
        apply(active);
        restoreCenter();
        foHideChartTip(tip);
      });
      p.addEventListener('click', () => {
        setActive(active === p.dataset.l1 ? null : p.dataset.l1);
      });
    });
    legend.forEach((btn) => {
      btn.addEventListener('click', () => {
        const track = btn.dataset.fotrack;
        setActive(active === track ? null : track);
      });
    });
    apply(null);
    restoreCenter();
  });
}

async function renderFundOverview(root) {
  root.innerHTML = pageHead('基金总览', '');
  const body = document.createElement('div');
  body.className = 'page-body fo-page';
  root.appendChild(body);
  body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
  try {
    const r = await api('/funds/overview');
    const d = r.data;
    const summary = d.summary || {};
    const funds = d.funds || [];

    const fundCards = funds.map((f) => {
      const paidRate = f.committed_size ? Number(f.paid_in_size || 0) / Number(f.committed_size) * 100 : 0;
      return `<article class="fo-fund-card">
        <div class="fo-fund-card-top">
          <div><div class="fo-fund-type">${esc(f.fund_type || '股权投资基金')}</div><h4>${esc(f.short_name || f.name)}</h4></div>
          <span class="tag ${fundStageClass(f.lifecycle_stage)}">${esc(f.lifecycle_stage || '—')}</span>
        </div>
        <div class="fo-fund-nav"><b>${foYi(f.nav)}</b><em>亿元</em><span>当前净值</span></div>
        <div class="fo-fund-metrics">
          <div><span>认缴</span><b>${foYi(f.committed_size)} 亿</b></div>
          <div><span>实缴</span><b>${foYi(f.paid_in_size)} 亿</b></div>
          <div><span>回报</span><b>${foX(f.return_multiple)}</b></div>
        </div>
        <div class="fo-progress"><i style="width:${Math.min(100, paidRate)}%"></i></div>
        <div class="fo-fund-foot"><span>实缴率 ${paidRate.toFixed(1)}%</span><span>已投 ${Number(f.portfolio_count || 0)} 个项目</span></div>
      </article>`;
    }).join('');

    body.innerHTML = `
      <section class="fo-summary-grid">
        <div class="fo-summary-card"><span>在管基金</span><b>${summary.fund_count || 0}<em>只</em></b><small>全部处于运营状态</small></div>
        <div class="fo-summary-card"><span>认缴规模</span><b>${foYi(summary.total_committed, 1)}<em>亿元</em></b><small>累计承诺资本</small></div>
        <div class="fo-summary-card"><span>实缴规模</span><b>${foYi(summary.total_paid, 1)}<em>亿元</em></b><small>可用于组合投资</small></div>
        <div class="fo-summary-card accent"><span>组合净值</span><b>${foYi(summary.total_nav, 1)}<em>亿元</em></b><small>实缴 + 项目贡献</small></div>
      </section>

      <section class="fo-section">
        <div class="fo-section-head"><div><h3>基金规模</h3><p>按当前净值口径，实缴规模叠加各项目累计现金流与当前持有股权价值</p></div><span class="fo-asof">截至 ${esc(d.as_of || '')}</span></div>
        <div class="fo-fund-strip">${fundCards || '<div class="fo-chart-empty">暂无基金</div>'}</div>
      </section>

      <section class="fo-two-col">
        <div class="fo-panel">
          <div class="fo-panel-head"><div><h3>基金净值排名</h3><p>按当前净值从高到低；悬停看明细，点击柱条联动筛选项目贡献</p></div><span class="fo-unit">单位：亿元</span></div>
          <div class="fo-bar-chart" id="foNavChart"></div>
        </div>
        <div class="fo-panel" id="foContribPanel">
          <div class="fo-panel-head"><div><h3>项目净值贡献 TOP5</h3><p>出资现金流 + 当前持有股权价值；点击柱条固定项目明细</p></div><span class="fo-unit">按基金筛选</span></div>
          <div class="fo-chips" id="foFundChips">
            <button class="fo-chip active" data-foc="all">全部基金</button>
            ${funds.map((f) => `<button class="fo-chip" data-foc="${f.id}">${esc(f.short_name || f.name)}</button>`).join('')}
          </div>
          <div class="fo-bar-chart" id="foContribChart"></div>
          <div class="fo-chart-detail" id="foContribDetail">悬停查看明细，点击柱条固定项目数据</div>
        </div>
      </section>

      <section class="fo-section">
        <div class="fo-section-head"><div><h3>赛道投向</h3></div></div>
        <div class="fo-ring-grid">
          <div class="fo-panel fo-ring-panel">
            <div class="fo-panel-head"><div><h3>按累计投资金额</h3><p>项目累计出资额口径</p></div><span class="fo-unit">金额</span></div>
            ${foSunburst(d.track_amount, '累计投资', 'foAmtRing')}
          </div>
          <div class="fo-panel fo-ring-panel">
            <div class="fo-panel-head"><div><h3>按项目最新估值</h3><p>项目最新估值口径，不按基金份额拆分</p></div><span class="fo-unit">估值</span></div>
            ${foSunburst(d.track_valuation, '最新估值', 'foValRing')}
          </div>
        </div>
      </section>

      <section class="fo-section">
        <div class="fo-section-head"><div><h3>收益最佳项目</h3><p>账面 IRR 按实际出资、退出现金流与当前估值变现假设计算</p></div><span class="fo-asof">截至 ${esc(d.as_of || '')}</span></div>
        <div class="fo-best-grid">
          ${(d.top_projects || []).map((p, i) => `<article class="fo-best-card">
            <div class="fo-best-top"><span class="fo-best-no">0${i + 1}</span><span class="tag info">${esc(p.track_l1 || '—')}</span></div>
            <h4>${esc(p.short_name || p.name)}</h4>
            <div class="fo-best-irr"><b>${foPct(p.irr)}</b><span>账面 IRR</span></div>
            <div class="fo-best-foot"><div><span>投资金额</span><b>${foYi(p.invested)} 亿</b></div><div><span>回报倍数</span><b>${foX(p.moic)}</b></div></div>
          </article>`).join('') || '<div class="fo-chart-empty">暂无已投项目收益数据</div>'}
        </div>
      </section>`;

    const navHost = body.querySelector('#foNavChart');
    const contribHost = body.querySelector('#foContribChart');
    const contribDetail = body.querySelector('#foContribDetail');
    let activeFund = 'all';

    const navRows = funds.map((f) => ({
      id: String(f.id),
      label: f.short_name || f.name,
      sub: f.lifecycle_stage || '',
      value: (Number(f.nav) || 0) / 1e8,
      raw: f,
    }));
    const renderNav = () => {
      foHorizontalBars(navHost, navRows, {
        activeId: activeFund,
        valueLabel: '当前净值',
        valueText: (r) => foYi(r.raw.nav),
        unit: ' 亿元',
        gradient: ['#1f5f8b', '#3d9b8d'],
        ariaLabel: '基金当前净值排名',
        empty: '暂无基金净值数据',
        tip: (r) => [
          ['存续阶段', r.raw.lifecycle_stage || '—'],
          ['认缴规模', `${foYi(r.raw.committed_size)} 亿元`],
          ['实缴规模', `${foYi(r.raw.paid_in_size)} 亿元`],
          ['回报倍数', foX(r.raw.return_multiple)],
        ],
        onPick: (r) => selectFund(r.id),
      });
      navHost.querySelectorAll('[data-fo-bar]').forEach((g) => {
        g.classList.toggle('is-active', activeFund !== 'all' && g.dataset.foBar === activeFund);
      });
    };

    const renderContrib = (key) => {
      const list = (d.project_contributions && d.project_contributions[key]) || [];
      const top = list.slice(0, 5);
      const rows = top.map((x, i) => ({
        id: String(x.project_id || `${key}-${i}`),
        label: x.short_name || x.name,
        sub: `投资 ${foShortAmount(x.invested)}`,
        value: (Number(x.contribution) || 0) / 1e8,
        raw: x,
      }));
      foHorizontalBars(contribHost, rows, {
        valueLabel: '净贡献',
        valueText: (r) => foSignedShortAmount(r.raw.contribution),
        gradient: ['#2d7f74', '#72b59e'],
        ariaLabel: '项目净值贡献 TOP5',
        empty: '该基金暂无项目贡献数据',
        tip: (r) => [
          ['累计投资', foShortAmount(r.raw.invested)],
          ['当前价值', foShortAmount(r.raw.current_value)],
          ['已退出现金', foShortAmount(r.raw.proceeds)],
        ],
        onPick: (r) => {
          contribDetail.innerHTML = `<b>${esc(r.label)}</b><span>净贡献 <strong>${foSignedShortAmount(r.raw.contribution)}</strong></span><span>累计投资 <strong>${foShortAmount(r.raw.invested)}</strong></span><span>当前价值 <strong>${foShortAmount(r.raw.current_value)}</strong></span><span>已退出现金 <strong>${foShortAmount(r.raw.proceeds)}</strong></span>`;
        },
      });
      contribDetail.innerHTML = top.length
        ? '悬停查看明细，点击柱条固定项目数据'
        : '该基金暂无项目贡献数据';
    };

    const selectFund = (key) => {
      activeFund = key && key !== 'all' ? String(key) : 'all';
      body.querySelectorAll('[data-foc]').forEach((x) => x.classList.toggle('active', x.dataset.foc === activeFund));
      navHost.querySelectorAll('[data-fo-bar]').forEach((g) => g.classList.toggle('is-active', activeFund !== 'all' && g.dataset.foBar === activeFund));
      renderContrib(activeFund);
      if (activeFund !== 'all' && window.innerWidth <= 900) {
        body.querySelector('#foContribPanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };

    body.querySelectorAll('[data-foc]').forEach((b) => b.addEventListener('click', () => selectFund(b.dataset.foc)));
    renderNav();
    renderContrib('all');
    bindFoRings(body);

    if (window.__foOverviewResize) window.removeEventListener('resize', window.__foOverviewResize);
    if (window.__foOverviewScroll) window.removeEventListener('scroll', window.__foOverviewScroll);
    const hideTips = () => {
      if (!body.isConnected) {
        window.removeEventListener('scroll', hideTips);
        if (window.__foOverviewScroll === hideTips) window.__foOverviewScroll = null;
        return;
      }
      body.querySelectorAll('.fo-chart-tip').forEach((tip) => { tip.hidden = true; });
    };
    window.__foOverviewScroll = hideTips;
    window.addEventListener('scroll', hideTips, { passive: true });
    const onResize = () => {
      if (!body.isConnected) {
        window.removeEventListener('resize', onResize);
        if (window.__foOverviewResize === onResize) window.__foOverviewResize = null;
        return;
      }
      body.querySelectorAll('.fo-chart-tip').forEach((tip) => { tip.hidden = true; });
      renderNav();
      renderContrib(activeFund);
    };
    window.__foOverviewResize = onResize;
    window.addEventListener('resize', onResize);
  } catch (e) {
    body.innerHTML = `<div class="card"><div class="empty">基金总览加载失败：${esc(e.message)}</div></div>`;
  }
}

/* ---------------------------------------------------------------- 基金管理：基金信息 / 投资记录 / 退出记录 */
async function renderFundManagement(root) {
  root.innerHTML = pageHead('基金管理', '', '');
  const summaryHost = document.createElement('div');
  summaryHost.className = 'stat-cards-host';
  summaryHost.id = 'fundSummaryHost';
  root.appendChild(summaryHost);
  const tabBar = document.createElement('div');
  tabBar.className = 'page-tabs';
  tabBar.innerHTML = '<button class="page-tab active" data-fund-tab="info">基金信息</button><button class="page-tab" data-fund-tab="invest">投资记录</button><button class="page-tab" data-fund-tab="exit">退出记录</button>';
  root.appendChild(tabBar);
  const body = document.createElement('div');
  body.className = 'page-body';
  root.appendChild(body);
  body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';

  let active = 'info';
  let txKind = 'invest';
  let fundList = [];
  let txRows = [];
  const STAGE_ORDER = { 募集期: 0, 投资期: 1, 退出期: 2, 清算: 3 };
  const infoState = { page: 1, q: '', type: '', stage: '', sortKey: 'stage', sortDir: 'desc' };
  const txState = { page: 1, q: '', from: '', to: foToday(), fund: '', type: '', round: '', sortKey: 'trade_date', sortDir: 'desc' };

  const renderSummary = () => {
    const invested = fundList.filter((f) => Number(f.invested_amount || 0) > 0);
    const investedTotal = invested.reduce((s, f) => s + Number(f.invested_amount || 0), 0);
    const projectTotal = fundList.reduce((s, f) => s + Number(f.portfolio_count || 0), 0);
    const irrList = fundList.map((f) => Number(f.irr)).filter((v) => Number.isFinite(v));
    const avgIrr = irrList.length ? irrList.reduce((s, v) => s + v, 0) / irrList.length : null;
    const carry = fundList.reduce((s, f) => {
      const gain = Math.max(0, Number(f.total_value || 0) - Number(f.paid_in_size || 0));
      return s + gain * (Number(f.carried_interest_rate || 0) / 100);
    }, 0);
    const statMoney = (v, digits = 2) => {
      const text = foYi(v, digits);
      return text === '—' ? '<b>—</b>' : `<b>${esc(text)}</b><em>亿</em>`;
    };
    const cards = [
      {
        tone: 'teal',
        title: '在投基金数',
        icon: 'funds',
        value: `<b>${invested.length}</b><em>只</em>`,
        note: `已投项目 <b>${projectTotal}</b> 个`,
      },
      {
        tone: 'blue',
        title: '在投总金额',
        icon: 'coins',
        value: statMoney(investedTotal),
        note: '各基金已投项目金额合计',
      },
      {
        tone: 'violet',
        title: '平均收益率',
        icon: 'trend',
        value: avgIrr == null ? '<b>—</b>' : `<b>${avgIrr.toFixed(1)}</b><em>%</em>`,
        note: '按各基金 IRR 简单平均',
      },
      {
        tone: 'amber',
        title: '待提管理人绩效金额',
        icon: 'award',
        value: statMoney(carry),
        note: '（基金总价值 − 实缴规模）× 业绩报酬比例',
      },
    ];
    window.StatCards.render(summaryHost, { className: 'stat-cards--fund', cards });
  };

  async function loadInfo() {
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    try {
      const funds = await api('/funds');
      fundList = funds.data || [];
      renderSummary();
      const types = [...new Set(['创业投资基金', '股权投资基金', '并购基金', '母基金', '其他', ...fundList.map((f) => f.fund_type).filter(Boolean)])];
      const stages = Object.keys(STAGE_ORDER);
      const opt = (list, cur, allLabel) => `<option value="">${allLabel}</option>${list.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
      const stageRank = (f) => STAGE_ORDER[f.lifecycle_stage] ?? 9;
      window.DataTable.mount(body, {
        title: '基金信息',
        subtitle: '基金主体、规模、存续阶段与投委会配置',
        columns: [
          {
            key: 'name', label: '基金名称', sortable: true, sortValue: (f) => f.name, width: '190px',
            render: (f) => `<div class="fund-name-cell fund-name-logo">${fundLogoHtml(f, 'table-logo')}<div class="fund-name-main"><b title="${esc(f.name || '')}">${esc(f.name)}</b><small title="${esc(f.short_name || '')}">${esc(f.short_name || '—')}</small></div></div>`,
          },
          { key: 'fund_type', label: '基金类型', width: '76px', render: (f) => `<span class="tag ${fundTypeClass(f.fund_type)} fund-type-tag" title="${esc(f.fund_type || '')}">${esc(fundTypeShort(f.fund_type))}</span>` },
          { key: 'manager_name', label: '基金管理人', width: '150px', render: (f) => `<div class="fund-manager-cell" title="${esc(f.manager_name || '')}">${esc(f.manager_name || '—')}</div>` },
          {
            key: 'establishment_date', label: '成立时间', sortable: true, width: '110px', sortValue: (f) => f.establishment_date || '',
            render: (f) => `<div class="fund-name-cell"><b class="fund-date-text">${f.establishment_date ? fmtDateOnly(f.establishment_date) : '—'}</b><small title="备案号 ${esc(f.filing_code || '未备案')}">${esc(f.filing_code || '未备案')}</small></div>`,
          },
          {
            key: 'committed_size', label: '认缴规模', sortable: true, width: '92px', sortValue: (f) => Number(f.committed_size || 0),
            render: (f) => {
              const investorList = Array.isArray(f.investors) ? f.investors : [];
              const lpCount = investorList.filter((x) => String((x && x.type) || 'LP').toUpperCase() !== 'GP').length;
              return `<div class="fund-money-cell"><div><b class="fund-money">${foYi(f.committed_size)}</b><span class="fund-money-unit">亿</span></div><small class="fund-cell-sub">共${lpCount}家LP</small></div>`;
            },
          },
          {
            key: 'paid_in_size', label: '实缴规模', sortable: true, width: '100px', sortValue: (f) => Number(f.paid_in_size || 0),
            render: (f) => {
              const paidRate = f.committed_size ? Math.max(0, Math.min(100, (Number(f.paid_in_size || 0) / Number(f.committed_size)) * 100)) : 0;
              const paidPct = window.uiProgressPct ? window.uiProgressPct(paidRate) : `${paidRate.toFixed(1)}%`;
              return `<div class="fund-money-cell"><div><b class="fund-money">${foYi(f.paid_in_size)}</b><span class="fund-money-unit">亿</span></div><div class="fund-paid-rate" title="实缴率 ${paidPct}"><span class="fund-paid-track"><i style="width:${paidRate}%"></i></span><small>${paidPct}</small></div></div>`;
            },
          },
          {
            key: 'invested_amount', label: '已投金额', width: '92px',
            render: (f) => `<div class="fund-money-cell"><div><b class="fund-money">${foYi(f.invested_amount)}</b><span class="fund-money-unit">亿</span></div><small class="fund-cell-sub">${Number(f.portfolio_count || 0)} 个项目</small></div>`,
          },
          {
            key: 'nav', label: '每股净值', width: '86px',
            render: (f) => {
              const navValue = f.nav ?? f.total_value;
              const paidIn = Number(f.paid_in_size || 0);
              const navUnit = paidIn > 0 && navValue != null ? Number(navValue) / paidIn : null;
              const navText = navUnit == null ? '—' : navUnit.toFixed(4);
              return `<div class="fund-money-cell"><div><b class="fund-money">${navText}</b><span class="fund-money-unit">${navUnit == null ? '' : '元'}</span></div><small class="fund-cell-sub">DPI ${Number(f.dpi || 0).toFixed(2)}</small></div>`;
            },
          },
          {
            key: 'lifecycle_stage', label: '存续阶段', sortable: true, width: '86px', sortValue: stageRank,
            render: (f) => `<span class="tag ${fundStageClass(f.lifecycle_stage)} fund-stage-tag">${esc(f.lifecycle_stage || '—')}</span>`,
          },
          {
            key: 'committee', label: '投委会成员', width: '120px',
            render: (f) => `<div class="fund-committee-avatars" title="${esc((f.committee || []).map((m) => `${m.full_name}（${m.role || '投委'}）`).join('、') || '未配置投委')}">
              ${(f.committee || []).map((m) => `<i class="fund-committee-avatar">${m.avatar ? `<img src="${esc(m.avatar)}" alt="" />` : esc((m.full_name || '').slice(0, 1))}</i>`).join('')}
            </div>`,
          },
        ],
        filters: [
          { key: 'fund_type', allLabel: '全部类型', options: types },
          { key: 'lifecycle_stage', allLabel: '全部阶段', options: stages },
        ],
        search: { placeholder: '搜索', keys: ['name', 'short_name', 'manager_name', 'filing_code'] },
        rows: fundList,
        sortKey: 'lifecycle_stage',
        sortDir: 'asc',
        pageSize: 10,
        countText: (n) => `共 ${n} 只`,
        emptyText: '暂无符合筛选条件的基金',
        rowActions: [
          {
            key: 'detail', icon: 'info', title: '查看基金详情',
            onClick: async (f) => {
              try {
                const r = await api('/funds/' + f.id);
                if (r && r.data) Object.assign(f, r.data);
              } catch (e) { /* 详情补充失败不阻塞弹窗 */ }
              openFundModal(f, 'view');
            },
          },
          {
            key: 'delete', icon: 'delete', title: '删除基金', danger: true,
            visible: () => foCanWrite(),
            onClick: async (f) => {
              if (!window.confirm(`确认删除基金「${f.name}」？\n基金下已有项目、交易、投资人认缴或资金流水时不可删除。`)) return;
              try {
                await api(`/funds/${f.id}`, { method: 'DELETE' });
                kbTip('基金已删除');
                loadInfo();
              } catch (e) {
                kbTip(e.message, 'err');
              }
            },
          },
        ],
        actions: canEditPipeline() ? [{ label: '新建基金', onClick: () => openFundModal(null, 'create') }] : [],
        afterRender: () => { if (window.applyTableColumnAlign) window.applyTableColumnAlign(); },
      });
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`;
    }
  }

  async function loadTx(kind = txKind) {
    txKind = kind;
    const kinds = kind === 'exit' ? FO_EXIT_TYPES : FO_INVEST_TYPES;
    const kindLabel = kind === 'exit' ? '退出' : '投资';
    body.innerHTML = '<div class="card"><div class="empty">加载中…</div></div>';
    try {
      const r = await api('/fund-transactions');
      txRows = (r.data || []).map((x) => ({ ...x, round: foTxRound(x.project_name) }));
      const kindRows = txRows.filter((x) => kinds.includes(x.trade_type));
      const earliestDate = kindRows.reduce((min, x) => {
        const d = foDateOnly(x.trade_date);
        return d && (!min || d < min) ? d : min;
      }, '');
      if (!txState.from) txState.from = earliestDate;
      if (!txState.to) txState.to = foToday();
      const fundOptions = [...new Map(kindRows.map((x) => [x.fund_id, { id: x.fund_id, name: x.fund_short || x.fund_name }])).values()];
      const typeOptions = [...new Set([...kinds, ...kindRows.map((x) => x.trade_type).filter(Boolean)])];
      const roundOrder = ['种子轮', '天使轮', 'Pre-A轮', 'Pre-A+轮', 'A轮', 'A+轮', 'B轮', 'B+轮', 'C轮', 'C+轮', '战略轮', '未标注'];
      const roundOptions = [...new Set(kindRows.map((x) => x.round).filter(Boolean))].sort((a, b) => {
        const ia = roundOrder.indexOf(a);
        const ib = roundOrder.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      const opt = (list, cur, allLabel, valueKey = null, labelKey = null) => `<option value="">${allLabel}</option>${list.map((v) => {
        const value = valueKey ? v[valueKey] : v;
        const label = labelKey ? v[labelKey] : v;
        return `<option value="${esc(value)}" ${String(value) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
      }).join('')}`;
      window.DataTable.mount(body, {
        title: `${kindLabel}记录`,
        subtitle: `${kindLabel}金额、出资基金、投资主体与交易轮次`,
        columns: [
          { key: 'trade_date', label: '交易日期', sortable: true, width: '16%', render: (x) => fmtDateOnly(x.trade_date) },
          {
            key: 'trade_type', label: '交易类型', width: '18%',
            render: (x) => {
              const pending = x.pending_request;
              return `<span class="tag ${kind === 'exit' ? 'info' : 'ok'}">${esc(x.trade_type)}</span>${pending ? `<div class="fund-pending-tag">${pending.action === 'delete' ? '删除' : '修改'}审批中</div>` : ''}`;
            },
          },
          { key: 'amount', label: '交易金额', sortable: true, sortValue: (x) => Math.abs(Number(x.amount || 0)), width: '16%', render: (x) => `<span class="fund-amt"><b>${foAmount(Math.abs(Number(x.amount || 0)))}</b></span>` },
          { key: 'fund_id', label: '出资基金', sortable: true, sortValue: (x) => x.fund_short || x.fund_name || '', width: '16%', render: (x) => `<div class="fund-name-cell"><b>${esc(x.fund_short || x.fund_name)}</b></div>` },
          { key: 'company_name', label: '投资主体', sortable: true, sortValue: (x) => x.company_name || x.project_short || x.project_name || '', width: '18%', render: (x) => `<div class="fund-name-cell"><b>${esc(x.company_name || x.project_short || x.project_name)}</b><small>${esc(x.project_short || x.project_name)}</small></div>` },
          { key: 'round', label: '交易轮次', render: (x) => `<span class="tag muted">${esc(x.round)}</span>` },
        ],
        filters: [
          { type: 'dateRange', key: 'trade_date', fromKey: 'from', toKey: 'to', from: txState.from || earliestDate, to: txState.to || foToday() },
          { key: 'fund_id', allLabel: '全部基金', options: fundOptions.map((f) => ({ value: f.id, label: f.name })), value: txState.fund },
          { key: 'trade_type', allLabel: '全部类型', options: typeOptions, value: txState.type },
          { key: 'round', allLabel: '全部轮次', options: roundOptions, value: txState.round },
        ],
        search: { placeholder: '搜索', keys: ['fund_short', 'fund_name', 'company_name', 'project_short', 'project_name', 'trade_type', 'round', 'note'], value: txState.q },
        rows: kindRows,
        sortKey: 'trade_date',
        sortDir: 'desc',
        pageSize: 10,
        countText: (n) => `共 ${n} 笔`,
        emptyText: `当前日期与筛选条件下暂无${kindLabel}记录`,
        rowActions: [
          { key: 'detail', icon: 'info', title: '查看交易详情', onClick: (x) => openFundTxDetail(x.id, () => loadTx(kind)) },
          {
            key: 'delete', icon: 'delete', title: '删除交易', danger: true,
            visible: () => foCanWrite(),
            disabled: (x) => Boolean(x.pending_request),
            onClick: (x) => confirmFundTxDelete(x, () => loadTx(kind)),
          },
        ],
        actions: foCanWrite() ? [{ label: `发起${kindLabel}`, icon: 'add', onClick: () => openFundTxForm(null, () => loadTx(kind), kind) }] : [],
        afterRender: (h, ctx) => {
          txState.q = ctx.state.q;
          txState.from = ctx.state.filters.from;
          txState.to = ctx.state.filters.to;
          txState.fund = ctx.state.filters.fund_id;
          txState.type = ctx.state.filters.trade_type;
          txState.round = ctx.state.filters.round;
          if (window.applyTableColumnAlign) window.applyTableColumnAlign();
        },
        onReset: (ctx) => {
          Object.assign(txState, { page: 1, q: '', from: earliestDate, to: foToday(), fund: '', type: '', round: '' });
          ctx.state.filters = { from: earliestDate, to: foToday(), fund_id: '', trade_type: '', round: '' };
        },
      });
    } catch (e) {
      body.innerHTML = `<div class="card"><div class="empty">${kindLabel}记录加载失败：${esc(e.message)}</div></div>`;
    }
  }

  const setTab = (tab) => {
    if ((tab === 'invest' || tab === 'exit') && txKind !== tab) {
      Object.assign(txState, { page: 1, from: '', to: foToday(), type: '', round: '' });
    }
    active = tab;
    root.querySelectorAll('[data-fund-tab]').forEach((b) => b.classList.toggle('active', b.dataset.fundTab === tab));
    if (tab === 'info') loadInfo(); else loadTx(tab);
  };
  root.querySelectorAll('[data-fund-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.fundTab)));
  setTab(active);
}

/* ---------------------------------------------------------------- 交易弹窗 */
function foModal(html, cls = '') {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  const modal = document.createElement('div');
  modal.className = `modal ${cls}`;
  modal.innerHTML = html;
  mask.appendChild(modal);
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  modal.querySelectorAll('[data-fo-close]').forEach((b) => b.addEventListener('click', close));
  return { mask, modal, close };
}

function foOptions(list, value, labelFn = (x) => x) {
  return list.map((x) => `<option value="${x}" ${x === value ? 'selected' : ''}>${esc(labelFn(x))}</option>`).join('');
}

async function openFundTxForm(row, onDone, kind = 'invest') {
  let funds = [];
  let projects = [];
  try {
    const [fr, pr] = await Promise.all([api('/funds'), api('/projects')]);
    funds = fr.data || [];
    projects = pr.data || [];
  } catch (e) {
    kbTip(e.message, 'err');
    return;
  }
  const isEdit = Boolean(row && row.id);
  const formTypes = isEdit ? FO_TRADE_TYPES : (kind === 'exit' ? FO_EXIT_TYPES : FO_INVEST_TYPES);
  const formType = row ? row.trade_type : formTypes[0];
  const fundId = row ? row.fund_id : (funds[0] && funds[0].id) || '';
  const projectId = row ? row.project_id : (projects.find((p) => p.pipeline === 'post') || projects[0] || {}).id;
  const amountW = row && row.amount != null ? Math.abs(Number(row.amount)) / 10000 : '';
  const price = row ? Number(row.transaction_price || '') : '';
  const shares = row ? Number(row.shares || '') : '';
  const m = foModal(`
    <div class="modal-head"><h3>${isEdit ? '修改交易' : `发起${kind === 'exit' ? '退出' : '投资'}`}</h3><button type="button" class="x" data-fo-close>✕</button></div>
    <div class="modal-body fund-tx-form">
      <div class="hint" style="margin-bottom:14px">${isEdit ? '修改不会立即生效：提交后进入“合伙人 → 财务出纳”审批，通过后覆盖原交易。' : '交易录入后直接生效。金额/价格/股数任意填写两项，第三项自动补齐。'}</div>
      <div class="form-grid">
        <div><label class="hint">出资基金 *</label><select id="txFund">${foOptions(funds, fundId, (f) => `${f.short_name || f.name} · ${f.name}`)}</select></div>
        <div><label class="hint">投资主体（项目名称）*</label><select id="txProject">${foOptions(projects, projectId, (p) => `${p.name} · ${p.company_short || ''}`)}</select></div>
        <div><label class="hint">交易类型 *</label><select id="txType">${foOptions(formTypes, formType)}</select></div>
        <div><label class="hint">交易日期 *</label><input id="txDate" type="date" value="${row && row.trade_date ? String(row.trade_date).slice(0, 10) : foToday()}" /></div>
        <div><label class="hint">交易金额（万元）</label><input id="txAmount" type="number" min="0" step="0.01" value="${amountW}" placeholder="按万元填写" /></div>
        <div><label class="hint">交易价格（元/股）</label><input id="txPrice" type="number" min="0" step="0.0001" value="${price}" placeholder="每股价格" /></div>
        <div><label class="hint">交易股份数（万股）</label><input id="txShares" type="number" min="0" step="0.0001" value="${shares}" placeholder="按万股填写" /></div>
        <div><label class="hint">金额方向</label><div id="txSignPreview" class="fund-tx-sign"></div></div>
        <div class="full"><label class="hint">备注</label><input id="txNote" value="${esc(row && row.note ? row.note : '')}" placeholder="选填" /></div>
      </div>
      <div class="fund-tx-calc-hint" id="txCalcHint">填写任意两项，自动计算第三项。</div>
      <div class="form-actions" style="margin-top:16px">
        <button type="button" class="btn subtle" data-fo-close>取消</button>
        <button type="button" class="btn" id="txSubmit">${isEdit ? '提交修改审批' : '保存交易'}</button>
      </div>
    </div>`, 'fund-tx-modal');

  const q = (s) => m.modal.querySelector(s);
  const aEl = q('#txAmount');
  const pEl = q('#txPrice');
  const sEl = q('#txShares');
  const signEl = q('#txSignPreview');
  const hintEl = q('#txCalcHint');
  let last = null;
  let calcTimer = null;
  const num = (el) => Number(String(el.value || '').replace(/,/g, ''));
  const setVal = (el, v) => { if (Number.isFinite(v) && v > 0) el.value = Number(v.toFixed(4)); };
  const preview = () => {
    const type = q('#txType').value;
    signEl.innerHTML = FO_OUTFLOW.includes(type)
      ? '<span class="out">投资支出 · 计入投资记录</span>'
      : '<span class="in">退出回款 · 计入退出记录</span>';
  };
  const calc = () => {
    const a = num(aEl) || 0;
    const p = num(pEl) || 0;
    const s = num(sEl) || 0;
    if (last === 'amount' && a > 0 && p > 0) setVal(sEl, a / p);
    else if (last === 'price' && p > 0 && s > 0) setVal(aEl, p * s);
    else if (last === 'shares' && p > 0 && s > 0) setVal(aEl, p * s);
    else if (a > 0 && p > 0 && s === 0) setVal(sEl, a / p);
    else if (a > 0 && s > 0 && p === 0) setVal(pEl, a / s);
    else if (p > 0 && s > 0 && a === 0) setVal(aEl, p * s);
    const filled = [num(aEl), num(pEl), num(sEl)].filter((x) => x > 0).length;
    hintEl.textContent = filled >= 3 ? '三项已齐备；如修改其中一项，其余两项保持并自动校正金额。' : `已填写 ${filled} 项，再填写 ${Math.max(0, 2 - filled)} 项即可自动补齐。`;
  };
  ['amount', 'price', 'shares'].forEach((name) => {
    const el = name === 'amount' ? aEl : name === 'price' ? pEl : sEl;
    el.addEventListener('focus', () => { last = name; });
    el.addEventListener('input', () => {
      clearTimeout(calcTimer);
      calcTimer = setTimeout(calc, 320);
    });
  });
  q('#txType').addEventListener('change', preview);
  preview();
  calc();

  q('#txSubmit').addEventListener('click', async () => {
    let a = num(aEl) || 0;
    let p = num(pEl) || 0;
    let s = num(sEl) || 0;
    if (a > 0 && p > 0 && s === 0) s = a / p;
    if (a > 0 && s > 0 && p === 0) p = a / s;
    if (p > 0 && s > 0 && a === 0) a = p * s;
    if (!a || !p || !s) return kbTip('请填写金额、价格、股份数中的任意两项', 'err');
    if (!q('#txFund').value || !q('#txProject').value || !q('#txDate').value) return kbTip('出资基金、投资主体、交易日期必填', 'err');
    const body = {
      fund_id: q('#txFund').value,
      project_id: q('#txProject').value,
      trade_type: q('#txType').value,
      amount: a * 10000,
      transaction_price: p,
      shares: s,
      trade_date: q('#txDate').value,
      note: q('#txNote').value.trim() || null,
    };
    const btn = q('#txSubmit');
    btn.disabled = true;
    try {
      if (isEdit) {
        const r = await api(`/fund-transactions/${row.id}`, { method: 'PATCH', body });
        kbTip(r.message || '修改已提交审批，通过后生效');
      } else {
        await api('/fund-transactions', { method: 'POST', body });
        kbTip('交易已保存并生效');
      }
      m.close();
      if (onDone) onDone();
    } catch (e) {
      kbTip(e.message, 'err');
    } finally { btn.disabled = false; }
  });
}

async function openFundTxDetail(id, onDone) {
  let row;
  try {
    const r = await api(`/fund-transactions/${id}`);
    row = r.data;
  } catch (e) { return kbTip(e.message, 'err'); }
  if (!row) return;
  const pending = (row.requests || []).find((x) => x.status === 'pending');
  const isExit = FO_EXIT_TYPES.includes(row.trade_type);
  const absAmount = foAmount(Math.abs(Number(row.amount || 0)));
  const m = foModal(`
    <div class="modal-head"><h3>交易详情</h3><button type="button" class="x" data-fo-close>✕</button></div>
    <div class="modal-body">
      <div class="fund-detail-head fund-tx-detail-head">
        <div><div class="fund-detail-tags"><span class="tag ${isExit ? 'info' : 'ok'}">${esc(row.trade_type)}</span>${pending ? '<span class="tag warn">变更审批中</span>' : ''}</div><h3>${esc(row.company_name || row.project_short || row.project_name)}</h3><p>${esc(row.fund_name)} · ${fmtDateOnly(row.trade_date)}</p></div>
        <div class="fund-detail-size"><b class="fund-amt-in">${absAmount}</b><span>交易金额</span></div>
      </div>
      <div class="fund-info-grid" style="margin-top:14px">
        ${fundInfoItem('出资基金', esc(row.fund_name), true)}
        ${fundInfoItem('投资主体', `${esc(row.company_name || '')} · ${esc(row.project_short || '')}`, true)}
        ${fundInfoItem('交易类型', esc(row.trade_type))}
        ${fundInfoItem('交易金额', `<span class="fund-amt-in">${absAmount}</span>`)}
        ${fundInfoItem('交易价格', row.transaction_price ? `${Number(row.transaction_price).toLocaleString('zh-CN')} 元/股` : '—')}
        ${fundInfoItem('交易股份数', row.shares ? `${Number(row.shares).toLocaleString('zh-CN')} 万股` : '—')}
        ${fundInfoItem('创建人', esc(row.created_by_name || '—'))}
        ${fundInfoItem('创建日期', row.created_at ? fmtTime(row.created_at) : '—')}
        ${fundInfoItem('最后修改人', esc(row.updated_by_name || '—'))}
        ${fundInfoItem('修改日期', row.updated_at ? fmtTime(row.updated_at) : '—')}
        ${fundInfoItem('备注', esc(row.note || '—'), true)}
      </div>
      <section class="fund-section">
        <h4>变更审批记录 <small>${(row.requests || []).length} 条</small></h4>
        ${(row.requests || []).length ? `<div class="fund-request-list">${row.requests.map((x) => `<div class="fund-request-row"><span class="tag ${x.status === 'approved' ? 'ok' : x.status === 'pending' ? 'warn' : 'danger'}">${x.status === 'approved' ? '已通过' : x.status === 'pending' ? '审批中' : '已驳回'}</span><b>${x.action === 'delete' ? '删除交易' : '修改交易'}</b><span>${esc(x.user_name || '')} 提交 · ${fmtTime(x.created_at)}</span></div>`).join('')}</div>` : '<div class="hint">暂无变更申请</div>'}
      </section>
      <div class="form-actions" style="margin-top:16px">
        <button type="button" class="btn subtle" data-fo-close>关闭</button>
        ${foCanWrite() && !pending ? window.iconAction('delete', 'id="txDelete"', '删除交易') + window.iconAction('edit', 'id="txEdit"', '编辑交易') : ''}
      </div>
    </div>`, 'fund-tx-modal');
  const edit = m.modal.querySelector('#txEdit');
  if (edit) edit.addEventListener('click', () => { m.close(); openFundTxForm(row, onDone); });
  const del = m.modal.querySelector('#txDelete');
  if (del) del.addEventListener('click', () => { m.close(); confirmFundTxDelete(row, onDone); });
}

function confirmFundTxDelete(row, onDone) {
  const m = foModal(`
    <div class="modal-head"><h3>提交删除审批</h3><button type="button" class="x" data-fo-close>✕</button></div>
    <div class="modal-body">
      <div class="fund-delete-warning"><b>${esc(row.company_name || row.project_short || row.project_name)}</b><p>${esc(row.fund_short || row.fund_name)} · ${esc(row.trade_type)} · ${foAmount(Math.abs(Number(row.amount || 0)))}</p></div>
      <p class="hint">删除不会立即生效。提交后需合伙人、财务出纳依次审批通过，原交易才会失效。</p>
    </div>
    <div class="modal-foot"><button type="button" class="btn subtle" data-fo-close>取消</button><button type="button" class="btn danger" id="txDeleteConfirm">提交审批</button></div>`, 'fund-tx-modal small');
  m.modal.querySelector('#txDeleteConfirm').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const r = await api(`/fund-transactions/${row.id}`, { method: 'DELETE' });
      kbTip(r.message || '删除申请已提交审批');
      m.close();
      if (onDone) onDone();
    } catch (err) { kbTip(err.message, 'err'); e.target.disabled = false; }
  });
}
