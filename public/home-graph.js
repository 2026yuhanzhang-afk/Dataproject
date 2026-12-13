/* 首页知识图谱：白底 / 3D 力导向 / 拖拽动力学 / 轮播 */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ROLE_LABELS = {
    super_admin: '系统管理员', management: '管理层', pm: '项目经理', consultant: '实施顾问', admin_staff: '行政', sales: '销售', expert: '专家', admin: '管理员', partner: '合伙人', investment_manager: '投资经理',
    risk_manager: '风控经理', hr_admin: '人事管理员', finance: '财务', intern: '实习生',
    lp: '出资人', viewer: '访客',
  };
  const MODE_META = {
    pre: { title: '投前项目', sub: '人员 × 投前项目', source: '人员', target: '投前项目', line: '成员关系' },
    post: { title: '投后项目', sub: '人员 × 投后项目', source: '人员', target: '投后项目', line: '成员关系' },
    fund: { title: '基金投资', sub: '基金 × 投后项目', source: '基金', target: '投后项目', line: '出资关系' },
  };
  /* 白底配色：原来这套是给深色星空调的，浅色底上发白看不清，
     统一压深一档（红 / 蓝 / 琥珀），保证在白底上的对比度够。 */
  const COLORS = { user: '#e5484d', project: '#2f7fe0', fund: '#c98a10' };

  function esc(v) {
    return window.esc ? window.esc(v == null ? '' : String(v)) : String(v == null ? '' : v)
      .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function el(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => node.setAttribute(k, attrs[k]));
    return node;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function money(v) {
    const n = Number(v || 0);
    if (!n) return '—';
    if (n >= 1e8) return (n / 1e8).toFixed(2).replace(/\.00$/, '') + ' 亿';
    if (n >= 1e4) return (n / 1e4).toFixed(0) + ' 万';
    return n.toLocaleString('zh-CN');
  }
  function shortProject(name) {
    return String(name || '').replace(/\s*(天使轮|Pre-[A-Z]\+?\s*轮?|[A-D]\+?\s*轮)\s*$/i, '').trim() || String(name || '');
  }
  function labelLines(name, maxLines) {
    const s = String(name || '').trim();
    if (!s) return ['—'];
    const n = Math.min(maxLines || 2, Math.ceil(s.length / 4));
    const lines = [];
    for (let i = 0; i < n; i += 1) lines.push(s.slice(i * 4, (i + 1) * 4) || '');
    if (s.length > n * 4) lines[n - 1] = s.slice((n - 1) * 4, (n - 1) * 4 + 3) + '…';
    return lines;
  }
  function seeded(seed) {
    let s = seed >>> 0;
    return function rand() {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  class Graph3D {
    constructor(opts) {
      this.page = opts.page;
      this.svg = opts.svg;
      this.edgeLayer = opts.edges;
      this.nodeLayer = opts.nodes;
      this.onOpen = opts.onOpen || function () {};
      this.onHover = opts.onHover || function () {};
      this.mode = 'pre';
      this.nodes = [];
      this.links = [];
      this.byId = new Map();
      this.width = 1;
      this.height = 1;
      this.zoom = 1;
      this.rotY = 0.45;
      this.rotX = 0.16;
      this.hoverId = null;
      this.drag = null;
      this.alpha = 0;
      this.frame = 0;
      this.last = 0;
      this.raf = 0;
      this.destroyed = false;
      this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.measure();
      this.ro = new ResizeObserver(() => this.measure());
      this.ro.observe(this.page);
      this.bind();
      this.loop = this.loop.bind(this);
      this.raf = requestAnimationFrame(this.loop);
    }

    measure() {
      const r = this.page.getBoundingClientRect();
      this.width = Math.max(320, r.width);
      this.height = Math.max(420, r.height);
      this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    }

    bind() {
      this.onWheel = (e) => {
        if (e.target.closest('.kg-panel')) return;
        e.preventDefault();
        this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.0011), 0.62, 1.55);
      };
      this.svg.addEventListener('wheel', this.onWheel, { passive: false });

      this.onPointerMove = (e) => {
        if (!this.drag) return;
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
        const n = this.drag.node;
        const p = this.project(n);
        const px = e.clientX - (this.drag.offX || 0);
        const py = e.clientY - (this.drag.offY || 0);
        const x1 = (px - this.width / 2) / (this.scale() * p.p);
        const y1 = (py - this.height * 0.60) / (this.scale() * p.p);
        const cx = Math.cos(this.rotX), sx = Math.sin(this.rotX);
        const cy = Math.cos(this.rotY), sy = Math.sin(this.rotY);
        const y = y1 * cx + p.z * sx;
        const z1 = -y1 * sx + p.z * cx;
        n.x = x1 * cy - z1 * sy;
        n.y = y;
        n.z = x1 * sy + z1 * cy;
        n.vx = n.vy = n.vz = 0;
        n.pinned = true;
        this.alpha = Math.max(this.alpha, 0.55);
        this.lastMove = { x: e.clientX, y: e.clientY, t: performance.now() };
        this.render();
      };
      this.onPointerUp = (e) => {
        if (!this.drag) return;
        const n = this.drag.node;
        n.pinned = true;
        clearTimeout(n.pinTimer);
        n.pinTimer = setTimeout(() => {
          n.pinned = false;
          n.vx *= 0.25; n.vy *= 0.25; n.vz *= 0.25;
          this.alpha = Math.max(this.alpha, 0.34);
        }, 650);
        if (this.lastMove) {
          const dt = Math.max(16, performance.now() - this.lastMove.t);
          n.vx = (e.clientX - this.lastMove.x) / dt * 0.018;
          n.vy = (e.clientY - this.lastMove.y) / dt * 0.018;
        }
        if (this.drag.moved) this.suppressClick = true;
        this.drag = null;
        this.lastMove = null;
        this.alpha = 0.5;
      };
      window.addEventListener('pointermove', this.onPointerMove);
      window.addEventListener('pointerup', this.onPointerUp);
      window.addEventListener('pointercancel', this.onPointerUp);
    }

    destroy() {
      this.destroyed = true;
      cancelAnimationFrame(this.raf);
      this.ro.disconnect();
      this.svg.removeEventListener('wheel', this.onWheel);
      window.removeEventListener('pointermove', this.onPointerMove);
      window.removeEventListener('pointerup', this.onPointerUp);
      window.removeEventListener('pointercancel', this.onPointerUp);
    }

    setData(data, mode) {
      this.mode = mode;
      this.hoverId = null;
      this.drag = null;
      this.zoom = 1;
      this.rotY = mode === 'fund' ? 0.9 : 0.45;
      this.alpha = 1;
      const users = Array.isArray(data.users) ? data.users : [];
      const projects = Array.isArray(data.projects) ? data.projects : [];
      const funds = Array.isArray(data.funds) ? data.funds : [];
      const modeData = (data.modes && data.modes[mode]) || {};
      const mProjects = Array.isArray(modeData.projects) ? modeData.projects : [];
      const mFunds = Array.isArray(modeData.funds) ? modeData.funds : [];
      const mLink = Array.isArray(modeData.links) ? modeData.links : [];

      const uMap = new Map(users.map((u) => [u.id, u]));
      const pMap = new Map(projects.map((p) => [p.id, p]));
      const fMap = new Map(funds.map((f) => [f.id, f]));
      mProjects.forEach((p) => pMap.set(p.id, Object.assign({}, pMap.get(p.id) || {}, p)));
      mFunds.forEach((f) => fMap.set(f.id, Object.assign({}, fMap.get(f.id) || {}, f)));

      const nodes = [];
      const byId = new Map();
      const addUser = (u) => {
        if (!u || byId.has(u.id)) return;
        const n = {
          id: u.id, kind: 'user', name: u.full_name || u.username || '人员', role: u.role || '',
          status: u.status || 'active', raw: u,
        };
        byId.set(n.id, n); nodes.push(n);
      };
      const addProject = (p) => {
        if (!p || byId.has(p.id)) return;
        const n = {
          id: p.id, kind: 'project', name: shortProject(p.name), fullName: p.name || '',
          stage: p.stage || '', company: p.company_name || '', pipeline: p.pipeline || '', raw: p,
        };
        byId.set(n.id, n); nodes.push(n);
      };
      const addFund = (f) => {
        if (!f || byId.has(f.id)) return;
        const n = {
          id: f.id, kind: 'fund', name: f.short_name || f.name || '基金', fullName: f.name || '',
          fundType: f.fund_type || '', manager: f.manager_name || '', raw: f,
        };
        byId.set(n.id, n); nodes.push(n);
      };

      mProjects.forEach((p) => addProject(pMap.get(p.id) || p));
      mFunds.forEach((f) => addFund(fMap.get(f.id) || f));

      const linkSet = new Set();
      mLink.forEach((l) => {
        const sid = typeof l.source === 'object' ? l.source.id : l.source;
        const tid = typeof l.target === 'object' ? l.target.id : l.target;
        if (!sid || !tid) return;
        if (!byId.has(sid)) {
          if (fMap.has(sid)) addFund(fMap.get(sid));
          else if (uMap.has(sid)) addUser(uMap.get(sid));
          else if (pMap.has(sid)) addProject(pMap.get(sid));
        }
        if (!byId.has(tid)) {
          if (pMap.has(tid)) addProject(pMap.get(tid));
          else if (uMap.has(tid)) addUser(uMap.get(tid));
          else if (fMap.has(tid)) addFund(fMap.get(tid));
        }
        const a = byId.get(sid);
        const b = byId.get(tid);
        if (!a || !b) return;
        const key = `${sid}>${tid}:${l.kind || ''}:${l.label || ''}`;
        if (linkSet.has(key)) return;
        linkSet.add(key);
        nodes.forEach((n) => { if (n.id === sid || n.id === tid) n.linked = true; });
        this.linksPlaceholder = true;
      });

      // 仅保留有连线的节点，避免孤立点漂浮在星空中
      const visible = nodes.filter((n) => n.linked);
      const finalNodes = visible.length ? visible : nodes;
      const finalSet = new Set(finalNodes.map((n) => n.id));
      const links = [];
      mLink.forEach((l) => {
        const sid = typeof l.source === 'object' ? l.source.id : l.source;
        const tid = typeof l.target === 'object' ? l.target.id : l.target;
        if (!finalSet.has(sid) || !finalSet.has(tid)) return;
        links.push({
          source: sid, target: tid, kind: l.kind || '', label: l.label || '',
          amount: Number(l.amount || 0),
        });
      });

      this.nodes = finalNodes;
      this.links = links;
      this.byId = byId;
      this.initPositions();
      this.warm(640);
      this.fit();
      this.build();
      this.assignLabelSides();
      this.render();
    }

    initPositions() {
      const rand = seeded(20261204 + this.nodes.length * 17 + (this.mode === 'fund' ? 9 : this.mode === 'post' ? 5 : 1));
      const n = this.nodes.length;
      this.nodes.forEach((node, i) => {
        const y = 1 - 2 * (i + 0.5) / Math.max(1, n);
        const rr = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = i * 2.399963229728653 + rand() * 0.5;
        node.x = Math.cos(theta) * rr * 0.86 + (rand() - 0.5) * 0.12;
        node.y = y * 0.82 + (rand() - 0.5) * 0.12;
        node.z = Math.sin(theta) * rr * 0.86 + (rand() - 0.5) * 0.12;
        node.vx = node.vy = node.vz = 0;
        node.pinned = false;
        node.r = node.kind === 'fund' ? 0.095 : node.kind === 'user' ? 0.082 : 0.086;
        node.color = COLORS[node.kind] || COLORS.project;
      });
    }

    step(alpha) {
      const ns = this.nodes;
      const len = ns.length;
      const minBase = 0.17;
      for (let i = 0; i < len; i += 1) {
        const a = ns[i];
        for (let j = i + 1; j < len; j += 1) {
          const b = ns[j];
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let dz = a.z - b.z;
          let d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 0.0004) {
            dx = (i - j) * 0.001 + 0.001;
            dy = 0.0007; dz = 0.0005;
            d2 = dx * dx + dy * dy + dz * dz;
          }
          const d = Math.sqrt(d2);
          const min = a.r + b.r + 0.05;
          let f = 0.0022 / d2;
          if (d < min) f += (min - d) * 0.75 / d;
          f *= alpha;
          const fx = dx / d * f;
          const fy = dy / d * f;
          const fz = dz / d * f;
          a.vx += fx; a.vy += fy; a.vz += fz;
          b.vx -= fx; b.vy -= fy; b.vz -= fz;
        }
      }
      this.links.forEach((l) => {
        const a = this.byId.get(l.source);
        const b = this.byId.get(l.target);
        if (!a || !b) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d = Math.max(0.0001, Math.sqrt(dx * dx + dy * dy + dz * dz));
        const target = 0.52;
        const f = (d - target) * 0.075 * alpha;
        const fx = dx / d * f;
        const fy = dy / d * f;
        const fz = dz / d * f;
        a.vx += fx; a.vy += fy; a.vz += fz;
        b.vx -= fx; b.vy -= fy; b.vz -= fz;
      });
      ns.forEach((n) => {
        n.vx -= n.x * 0.012 * alpha;
        n.vy -= n.y * 0.012 * alpha;
        n.vz -= n.z * 0.012 * alpha;
        if (n.pinned) {
          n.vx = n.vy = n.vz = 0;
          return;
        }
        n.vx *= 0.84;
        n.vy *= 0.84;
        n.vz *= 0.84;
        n.x += n.vx;
        n.y += n.vy;
        n.z += n.vz;
      });
    }

    warm(iterations) {
      for (let i = 0; i < iterations; i += 1) this.step(0.95 * (1 - i / iterations) + 0.06);
      this.alpha = 0.08;
    }

    fit() {
      let max = 0;
      this.nodes.forEach((n) => { max = Math.max(max, Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z)); });
      const k = max > 1.02 ? 1.02 / max : 1;
      this.nodes.forEach((n) => { n.x *= k; n.y *= k; n.z *= k; n.vx *= k; n.vy *= k; n.vz *= k; });
    }

    assignLabelSides() {
      const nodes = this.nodes;
      if (!nodes.length) return;
      const placed = [];
      const order = nodes.slice().sort((a, b) => (b.linked || 0) - (a.linked || 0));
      const overlaps = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
      const hitsCircle = (rect, p, r) => {
        const nx = clamp(p.x, rect.x1, rect.x2);
        const ny = clamp(p.y, rect.y1, rect.y2);
        return (p.x - nx) ** 2 + (p.y - ny) ** 2 < (r + 2.5) ** 2;
      };
      order.forEach((n) => {
        const p = this.project(n);
        const fs = clamp(10.2 * p.p * this.zoom, 9, 15.2);
        const lh = fs * 1.12;
        const baseR = n.kind === 'fund' ? 8.2 : n.kind === 'user' ? 7.1 : 7.4;
        const r = baseR * p.p * this.zoom;
        const chars = Math.max(1, ...(n.lines || [n.name]).map((l) => l.length));
        const w = chars * fs * 0.94 + 8;
        const h = (n.lines || [n.name]).length * lh + 4;
        let picked = null;
        [false, true].some((up) => {
          const cy = p.y + (up ? -1 : 1) * (r * 1.9);
          const rect = { x1: p.x - w / 2, x2: p.x + w / 2, y1: cy - h / 2, y2: cy + h / 2 };
          if (rect.x1 < 6 || rect.x2 > this.width - 6 || rect.y1 < 148 || rect.y2 > this.height - 10) return false;
          if (placed.some((q) => overlaps(rect, q))) return false;
          if (nodes.some((m) => {
            if (m.id === n.id) return false;
            const mp = this.project(m);
            const mr = (m.kind === 'fund' ? 8.2 : m.kind === 'user' ? 7.1 : 7.4) * mp.p * this.zoom;
            return hitsCircle(rect, mp, mr);
          })) return false;
          picked = { up, rect };
          return true;
        });
        n.labelUp = picked ? picked.up : false;
        n.labelHidden = !picked;
        if (picked) placed.push(picked.rect);
      });
    }

    build() {
      this.edgeLayer.textContent = '';
      this.nodeLayer.textContent = '';
      this.edgeEls = [];
      this.nodeEls = new Map();

      this.links.forEach((l) => {
        const p = el('path', { class: 'kg-edge', 'data-kind': l.kind || 'member' });
        this.edgeLayer.appendChild(p);
        const flow = l.kind === 'fund' ? el('path', { class: 'kg-edge-flow', 'data-kind': 'fund' }) : null;
        if (flow) this.edgeLayer.appendChild(flow);
        this.edgeEls.push({ link: l, path: p, flow });
      });

      this.nodes.forEach((n) => {
        const g = el('g', {
          class: 'kg-node kg-' + n.kind, 'data-id': n.id, tabindex: '0', role: 'button',
          'aria-label': n.kind === 'fund' ? `基金 ${n.name}` : n.kind === 'user' ? `人员 ${n.name}` : `项目 ${n.name}`,
        });
        g.style.setProperty('--kg', n.color);
        const halo = el('circle', { class: 'kg-halo', r: 24 });
        const ring = el('circle', { class: 'kg-ring', r: 12 });
        const core = el('circle', { class: 'kg-core', r: 7 });
        const dot = el('circle', { class: 'kg-dot', r: 2 });
        const text = el('text', { class: 'kg-label', 'text-anchor': 'middle' });
        const lines = labelLines(n.name, n.kind === 'project' ? 2 : 2);
        n.lines = lines;
        n.tspans = lines.map((line) => {
          const t = el('tspan', { x: 0 });
          t.textContent = line;
          text.appendChild(t);
          return t;
        });
        g.appendChild(halo); g.appendChild(ring); g.appendChild(core); g.appendChild(dot); g.appendChild(text);
        this.nodeLayer.appendChild(g);
        this.nodeEls.set(n.id, { g, halo, ring, core, dot, text });

        g.addEventListener('pointerenter', () => { this.hoverId = n.id; this.onHover(n); });
        g.addEventListener('pointerleave', () => { this.hoverId = null; this.onHover(null); });
        g.addEventListener('focus', () => { this.hoverId = n.id; this.onHover(n); });
        g.addEventListener('blur', () => { this.hoverId = null; this.onHover(null); });
        g.addEventListener('pointerdown', (e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          const pp = this.project(n);
          this.drag = {
            node: n, x: e.clientX, y: e.clientY, moved: false,
            offX: e.clientX - pp.x, offY: e.clientY - pp.y,
          };
          this.lastMove = null;
          this.suppressClick = false;
          this.alpha = Math.max(this.alpha, 0.6);
        });
        g.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.suppressClick) { this.suppressClick = false; return; }
          this.onOpen(n);
        });
        g.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onOpen(n); }
        });
      });
    }

    scale() { return Math.min(this.width, this.height) * (this.mode === 'fund' ? 0.355 : 0.30); }

    project(n) {
      const cy = Math.cos(this.rotY), sy = Math.sin(this.rotY);
      const cx = Math.cos(this.rotX), sx = Math.sin(this.rotX);
      const x1 = n.x * cy + n.z * sy;
      const z1 = -n.x * sy + n.z * cy;
      const y1 = n.y * cx - z1 * sx;
      const z2 = n.y * sx + z1 * cx;
      const p = 1 / Math.max(0.62, 1 - z2 * 0.29);
      const s = this.scale() * p * this.zoom;
      return { x: this.width / 2 + x1 * s, y: this.height * 0.60 + y1 * s, p, z: z2 };
    }

    render() {
      if (!this.nodes.length) return;
      const focus = this.hoverId;
      const related = new Set();
      if (focus) {
        related.add(focus);
        this.links.forEach((l) => {
          if (l.source === focus) related.add(l.target);
          if (l.target === focus) related.add(l.source);
        });
      }
      const proj = new Map();
      this.nodes.forEach((n) => proj.set(n.id, this.project(n)));

      this.edgeEls.forEach(({ link, path, flow }) => {
        const a = proj.get(link.source);
        const b = proj.get(link.target);
        if (!a || !b) return;
        const dim = focus && link.source !== focus && link.target !== focus;
        const depth = (a.p + b.p) / 2;
        const d = `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
        path.setAttribute('d', d);
        if (flow) flow.setAttribute('d', d);
        const amount = Math.abs(Number(link.amount || 0));
        const amtWidth = link.kind === 'fund'
          ? 1.25 + Math.min(4.6, Math.sqrt(amount / 1e6) * 0.5)
          : 0.95;
        const width = amtWidth * depth * (focus && !dim ? 1.45 : 1);
        path.setAttribute('stroke-width', width.toFixed(2));
        /* 白底上线的对比度会被背景吃掉一档，基础不透明度比深色版抬高 */
        path.setAttribute('opacity', dim ? 0.05 : (0.22 + depth * 0.2).toFixed(3));
        if (flow) {
          flow.setAttribute('stroke-width', Math.max(1.5, width * 0.44).toFixed(2));
          flow.setAttribute('opacity', dim ? 0.03 : (0.55 + depth * 0.3).toFixed(3));
        }
      });

      this.nodes.forEach((n) => {
        const p = proj.get(n.id);
        const els = this.nodeEls.get(n.id);
        if (!p || !els) return;
        const dim = focus && !related.has(n.id);
        const baseR = n.kind === 'fund' ? 8.2 : n.kind === 'user' ? 7.1 : 7.4;
        const r = baseR * p.p * this.zoom * (n.id === focus ? 1.35 : 1);
        els.g.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
        els.g.setAttribute('opacity', dim ? 0.26 : (0.74 + clamp((p.p - 0.72) * 1.1, 0, 0.26)).toFixed(3));
        els.halo.setAttribute('r', (r * 3.1).toFixed(2));
        els.ring.setAttribute('r', (r * 1.85).toFixed(2));
        els.core.setAttribute('r', r.toFixed(2));
        els.dot.setAttribute('r', Math.max(1.1, r * 0.24).toFixed(2));
        const fs = clamp(10.2 * p.p * this.zoom, 9, 15.2);
        els.text.setAttribute('font-size', fs.toFixed(2));
        const lh = fs * 1.12;
        const start = -((n.lines.length - 1) * lh) / 2 + fs * 0.34;
        const base = n.labelUp ? -(r * 1.9) : (r * 1.9);
        n.tspans.forEach((tsp, i) => tsp.setAttribute('y', (base + start + i * lh).toFixed(2)));
        els.text.setAttribute('opacity', dim ? 0.26 : Math.min(1, 0.9 + (p.p - 0.75) * 0.35).toFixed(3));
        els.g.classList.toggle('is-near', n.id === focus);
        els.g.classList.toggle('label-hidden', !!n.labelHidden && n.id !== focus);
      });

      // 每 8 帧按深度重排，让近处节点压住远处节点
      if (this.frame % 8 === 0) {
        const ordered = this.nodes.slice().sort((a, b) => (proj.get(a.id).z - proj.get(b.id).z));
        ordered.forEach((n) => this.nodeLayer.appendChild(this.nodeEls.get(n.id).g));
      }
    }

    loop(ts) {
      if (this.destroyed) return;
      if (!document.body.contains(this.page)) { this.destroy(); return; }
      const dt = this.last ? Math.min(64, ts - this.last) : 16;
      this.last = ts;
      this.frame += 1;
      if (!this.reduced) {
        this.rotY += dt * 0.000045;
        this.rotX = 0.16 + Math.sin(ts * 0.00007) * 0.055;
      }
      if (this.alpha > 0.004 && !this.drag) {
        this.step(this.alpha);
        this.alpha *= 0.988;
      }
      if (this.drag) this.step(0.42);
      this.render();
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  function starField(host) {
    const rand = seeded(991204);
    const count = 96;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const s = document.createElement('i');
      s.className = 'kg-star';
      const size = (rand() * 1.8 + 0.7).toFixed(1);
      s.style.left = (rand() * 100).toFixed(2) + '%';
      s.style.top = (rand() * 100).toFixed(2) + '%';
      s.style.width = size + 'px';
      s.style.height = size + 'px';
      /* 白底：不再闪烁，透明度也压到 0.08–0.24，只当一层点阵肌理 */
      s.style.opacity = (0.08 + rand() * 0.16).toFixed(2);
      frag.appendChild(s);
    }
    host.appendChild(frag);
  }

  async function pageHomePlatform3D(root) {
    if (window.__kgCleanup) { try { window.__kgCleanup(); } catch (_) { /* noop */ } }
    let data = null;
    root.innerHTML = `<section class="kg-page" id="kgPage">
      <div class="kg-nebula"></div>
      <div class="kg-stars" id="kgStars"></div>
      <div class="kg-orbit orbit-a"></div>
      <div class="kg-orbit orbit-b"></div>
      <div class="kg-top">
        <div class="kg-dots" id="kgDots" role="tablist" aria-label="知识图谱分类">
          <button class="kg-dot active" type="button" role="tab" aria-selected="true" data-mode="pre" aria-label="投前项目"></button>
          <button class="kg-dot" type="button" role="tab" aria-selected="false" data-mode="post" aria-label="投后项目"></button>
          <button class="kg-dot" type="button" role="tab" aria-selected="false" data-mode="fund" aria-label="基金投资"></button>
        </div>
        <div class="kg-title-wrap">
          <h1 class="kg-title" id="kgTitle">投前项目</h1>
        </div>
        <div class="kg-metrics" id="kgMetrics"></div>
      </div>
      <svg class="kg-svg" id="kgSvg" role="img" aria-label="组织知识图谱"><g id="kgEdges"></g><g id="kgNodes"></g></svg>
      <div class="kg-legend" id="kgLegend"></div>
      <div class="kg-controls">
        <button type="button" class="kg-ctrl" data-zoom="in" data-gact="add" aria-label="放大">${window.globalIconSvg ? window.globalIconSvg('add') : '＋'}</button>
        <button type="button" class="kg-ctrl" data-zoom="out" data-gact="zoomOut" aria-label="缩小">${window.globalIconSvg ? window.globalIconSvg('zoomOut') : '－'}</button>
        <button type="button" class="kg-ctrl kg-reset" data-zoom="reset" data-gact="focus" aria-label="复位视角">${window.globalIconSvg ? window.globalIconSvg('focus') : '⌖'}</button>
      </div>
      <div class="kg-hint">拖拽节点 · 悬停聚焦 · 点击查看详情</div>
      <aside class="kg-panel" id="kgPanel" aria-live="polite"></aside>
      <div class="kg-empty" id="kgEmpty" hidden>暂无图谱数据</div>
    </section>`;

    const page = root.querySelector('#kgPage');
    starField(root.querySelector('#kgStars'));
    const svg = root.querySelector('#kgSvg');
    const panel = root.querySelector('#kgPanel');

    /* 跳项目详情。app.js 里 currentProjectId 是模块内变量，外部脚本改不到，
       只能走它挂在 window.AivestorNav 上的钩子。 */
    function openProject(id) {
      const pid = String(id || '').trim();
      if (!pid) return;
      const nav = window.AivestorNav;
      if (nav && typeof nav.openProject === 'function') { nav.openProject(pid); return; }
      /* 钩子没挂上（旧版本 app.js）也不能让点击变哑巴，至少退到项目列表 */
      if (nav && typeof nav.go === 'function') { nav.go('projects'); return; }
      location.hash = '#projects';
    }

    /* 胶囊跳转走事件委托：panel.innerHTML 每次打开详情都会重写，逐个绑会漏 */
    panel.addEventListener('click', (e) => {
      const pill = e.target.closest('.kg-rel-pill[data-project]');
      if (!pill) return;
      e.preventDefault();
      e.stopPropagation();
      openProject(pill.dataset.project);
    });

    const graph = new Graph3D({
      page, svg, edges: root.querySelector('#kgEdges'), nodes: root.querySelector('#kgNodes'),
      onOpen: openPanel,
      onHover: () => restartAuto(),
    });

    function closePanel() {
      panel.classList.remove('open');
      panel.innerHTML = '';
    }

    function openPanel(n) {
      if (!n) return;
      const rel = graph.links.filter((l) => l.source === n.id || l.target === n.id);
      /* 把每条连线换算成「对面的那个节点」。三种模式连线方向不一样
         （人员→项目 / 基金→项目），按 source/target 硬取会取错对象 ——
         原来基金模式下点项目节点，会把出资基金错标成「项目成员」。 */
      const near = rel.map((l) => {
        const oid = l.source === n.id ? l.target : l.source;
        const o = graph.byId.get(oid);
        return o ? { node: o, link: l } : null;
      }).filter(Boolean);
      const modeMeta = MODE_META[graph.mode] || MODE_META.pre;
      const projectPill = (p, extra) => `<button type="button" class="kg-rel-pill is-link" data-project="${esc(p.id)}" title="打开「${esc(p.fullName || p.name)}」项目详情"><i style="--kg:${COLORS.project}"></i>${esc(p.name)}${extra ? `<em>${esc(extra)}</em>` : ''}<span class="kg-pill-go" aria-hidden="true">›</span></button>`;
      let head = '';
      let rows = '';
      if (n.kind === 'user') {
        head = `<span class="kg-panel-kicker">人员</span><h3>${esc(n.name)}</h3>
          <p class="kg-panel-sub">${esc(ROLE_LABELS[n.role] || n.role || '成员')}${n.status === 'disabled' ? ' · 已停用' : ''}</p>`;
        /* 以前这里是纯 <span>，点了没反应，用户体感就是「关联不到项目」——
           现在做成按钮，点了直接进该项目详情页。 */
        const projNear = near.filter((x) => x.node.kind === 'project');
        const projects = projNear.map((x) => projectPill(x.node, x.link.label)).join('');
        rows = `<div class="kg-panel-section"><h4>关联${esc(modeMeta.target)} <b>${projNear.length}</b></h4><div class="kg-rel-list">${projects || '<small class="kg-muted">暂无关联项目</small>'}</div></div>`;
      } else if (n.kind === 'fund') {
        head = `<span class="kg-panel-kicker">基金</span><h3>${esc(n.name)}</h3>
          <p class="kg-panel-sub">${esc(n.fullName || '')}${n.manager ? ` · ${esc(n.manager)}` : ''}</p>`;
        const projNear = near.filter((x) => x.node.kind === 'project');
        const projects = projNear.map((x) => projectPill(x.node, x.link.amount ? money(x.link.amount) : '')).join('');
        rows = `<div class="kg-panel-section"><h4>已投项目 <b>${projNear.length}</b></h4><div class="kg-rel-list">${projects || '<small class="kg-muted">暂无关联项目</small>'}</div></div>`;
      } else {
        head = `<span class="kg-panel-kicker">${esc(modeMeta.target)}</span><h3>${esc(n.name)}</h3>
          <p class="kg-panel-sub">${esc(n.company || n.fullName || '')}${n.stage ? ` · ${esc(n.stage)}` : ''}</p>`;
        const people = near.filter((x) => x.node.kind === 'user').map((x) => {
          const roleLabel = x.link.label && !['基金出资', '出资关系'].includes(x.link.label) ? x.link.label : '';
          return `<span class="kg-rel-pill"><i style="--kg:${COLORS.user}"></i>${esc(x.node.name)}${roleLabel ? `<em>${esc(roleLabel)}</em>` : ''}</span>`;
        }).join('');
        const fundsIn = near.filter((x) => x.node.kind === 'fund').map((x) => {
          const amt = x.link.amount ? money(x.link.amount) : '';
          return `<span class="kg-rel-pill"><i style="--kg:${COLORS.fund}"></i>${esc(x.node.name)}${amt ? `<em>${amt}</em>` : ''}</span>`;
        }).join('');
        const docs = Array.isArray(n.raw && n.raw.attachments) ? n.raw.attachments : [];
        const userNear = near.filter((x) => x.node.kind === 'user');
        const fundNear = near.filter((x) => x.node.kind === 'fund');
        const membersBlock = userNear.length
          ? `<div class="kg-panel-section"><h4>项目成员 <b>${userNear.length}</b></h4><div class="kg-rel-list">${people}</div></div>`
          : '';
        const fundBlock = fundNear.length
          ? `<div class="kg-panel-section"><h4>出资基金 <b>${fundNear.length}</b></h4><div class="kg-rel-list">${fundsIn}</div></div>`
          : '';
        /* 基金模式下连线里只有基金，没有成员关系 —— 这时别硬写「项目成员 0 · 暂无成员」 */
        const emptyBlock = (!userNear.length && !fundNear.length)
          ? `<div class="kg-panel-section"><h4>关联关系</h4><div class="kg-rel-list"><small class="kg-muted">暂无关联成员或基金</small></div></div>`
          : '';
        rows = `${membersBlock}${fundBlock}${emptyBlock}
          ${docs.length ? `<div class="kg-panel-section"><h4>项目文件 <b>${docs.length}</b></h4><div class="kg-file-list">${docs.slice(0, 4).map((d) => `<a href="${esc(d.file_url || '#')}" target="_blank" rel="noopener">${esc(d.file_name || d.category || '文件')}</a>`).join('')}</div></div>` : ''}`;
      }
      /* 底部入口要跟着节点类型走：点开的是基金却写「进入项目管理」，
         文案和跳转目标都对不上。基金节点改为「进入基金」并带上基金 id。 */
      const foot = n.kind === 'fund'
        ? `<a href="#fund-management" class="kg-project-link" data-kg-page="fund"${n.id ? ` data-fund="${esc(n.id)}"` : ''}>进入基金 <span>→</span></a>`
        : `<a href="#projects" class="kg-project-link" data-kg-page="projects">进入项目管理 <span>→</span></a>`;
      panel.innerHTML = `<button class="kg-panel-close" type="button" aria-label="关闭详情">✕</button>
        <div class="kg-panel-head">${head}</div>${rows}
        <div class="kg-panel-foot">${foot}<span class="kg-panel-note">拖拽图谱可继续探索</span></div>`;
      panel.classList.add('open');
      if (window.paintInlineAction) window.paintInlineAction(panel.querySelector('.kg-panel-close'), 'close', 'global', '关闭详情');
      panel.querySelector('.kg-panel-close').addEventListener('click', closePanel);
      panel.querySelector('.kg-project-link').addEventListener('click', (e) => {
        e.preventDefault();
        const link = e.currentTarget;
        /* 基金入口：优先让 app.js 打开这只基金自己的详情；
           钩子或 id 缺失时退回基金管理页，不能又跳回项目列表。 */
        if (link.dataset.kgPage === 'fund') {
          if (link.dataset.fund && window.AivestorNav && typeof window.AivestorNav.openFund === 'function') {
            window.AivestorNav.openFund(link.dataset.fund);
            return;
          }
          if (window.AivestorNav && typeof window.AivestorNav.go === 'function') {
            window.AivestorNav.go('fund-management');
            return;
          }
          location.hash = '#fund-management';
          return;
        }
        /* 先走 app.js 的统一跳转入口。原来的写法是点
           `.topnav [data-page="projects"]`，但顶栏「管线」这个一级分组标签的
           data-page 正好指向组内第一项 projects，而分组标签被点只会展开子菜单、
           不跳转 —— 面板上这个「进入项目管理」因此一直点不动。 */
        if (window.AivestorNav && typeof window.AivestorNav.go === 'function') {
          window.AivestorNav.go('projects');
          return;
        }
        const nav = document.querySelector('.topnav .submenu a[data-page="projects"]')
          || document.querySelector('#mobileSheet [data-page="projects"]')
          || document.querySelector('.mnav-link[data-page="projects"]');
        if (nav && nav.isConnected) { nav.click(); return; }
        location.hash = '#projects';
      });
    }

    closePanel();
    page.addEventListener('pointerdown', (e) => {
      restartAuto();
      if (!e.target.closest('.kg-node') && !e.target.closest('.kg-panel')) closePanel();
    });
    page.addEventListener('pointermove', () => { if (graph && graph.drag) restartAuto(); }, { passive: true });
    page.addEventListener('wheel', () => restartAuto(), { passive: true });

    let current = 'pre';
    const apprCfg = (window.__appearanceState && window.__appearanceState.config) || null;
    function autoMs() {
      const cfg = (window.__appearanceState && window.__appearanceState.config) || apprCfg || {};
      return clamp(Number(cfg.graph_autoplay_seconds) || 10, 3, 60) * 1000;
    }
    let timer = 0;
    function renderMode(mode, userAction) {
      current = mode;
      const meta = MODE_META[mode] || MODE_META.pre;
      root.querySelectorAll('.kg-dots .kg-dot').forEach((b) => {
        const on = b.dataset.mode === mode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      const titleEl = root.querySelector('#kgTitle');
      titleEl.textContent = meta.title;
      titleEl.classList.remove('is-in');
      void titleEl.offsetWidth;
      titleEl.classList.add('is-in');
      const md = (data && data.modes && data.modes[mode]) || {};
      const projects = Array.isArray(md.projects) ? md.projects.length : 0;
      const funds = Array.isArray(md.funds) ? md.funds.length : 0;
      const links = Array.isArray(md.links) ? md.links.length : 0;
      const users = new Set((Array.isArray(md.links) ? md.links : []).map((l) => typeof l.source === 'object' ? l.source.id : l.source)).size;
      root.querySelector('#kgMetrics').innerHTML = mode === 'fund'
        ? `<span class="kg-metric"><i style="--kg:${COLORS.fund}"></i>基金 <b>${funds}</b></span><span class="kg-metric"><i style="--kg:${COLORS.project}"></i>项目 <b>${projects}</b></span><span class="kg-metric kg-metric-line"><i></i>链路 <b>${links}</b></span>`
        : `<span class="kg-metric"><i style="--kg:${COLORS.user}"></i>${meta.source} <b>${users || (data ? data.users.length : 0)}</b></span><span class="kg-metric"><i style="--kg:${COLORS.project}"></i>${meta.target} <b>${projects}</b></span><span class="kg-metric kg-metric-line"><i></i>链路 <b>${links}</b></span>`;
      root.querySelector('#kgLegend').innerHTML = mode === 'fund'
        ? `<span><i style="--kg:${COLORS.fund}"></i>基金</span><span><i style="--kg:${COLORS.project}"></i>投后项目</span><span class="kg-legend-line"><i></i>出资关系 · 线宽=金额</span>`
        : `<span><i style="--kg:${COLORS.user}"></i>人员</span><span><i style="--kg:${COLORS.project}"></i>${meta.target}</span><span class="kg-legend-line"><i></i>${meta.line}</span>`;
      graph.setData(data || {}, mode);
      root.querySelector('#kgEmpty').hidden = graph.nodes.length > 0;
      closePanel();
      if (userAction) restartAuto();
    }

    function nextMode() {
      if (!document.body.contains(page)) return;
      if (panel.classList.contains('open') || (graph && graph.drag)) { restartAuto(); return; }
      const order = ['pre', 'post', 'fund'];
      const i = order.indexOf(current);
      renderMode(order[(i + 1) % order.length], false);
      restartAuto();
    }
    function restartAuto() {
      clearTimeout(timer);
      timer = setTimeout(nextMode, autoMs());
    }

    root.querySelectorAll('.kg-dots .kg-dot').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.mode === current) { restartAuto(); return; }
        renderMode(b.dataset.mode, true);
      });
    });
    root.querySelectorAll('[data-zoom]').forEach((b) => {
      b.addEventListener('click', () => {
        const v = b.dataset.zoom;
        if (v === 'reset') { graph.zoom = 1; graph.rotY = current === 'fund' ? 0.9 : 0.45; graph.rotX = 0.16; }
        else graph.zoom = clamp(graph.zoom * (v === 'in' ? 1.16 : 0.86), 0.62, 1.55);
        graph.render();
      });
    });

    try {
      const res = await window.api('/org-graph');
      data = res.data || {};
      renderMode('pre', false);
      restartAuto();
    } catch (e) {
      root.querySelector('#kgEmpty').hidden = false;
      root.querySelector('#kgEmpty').textContent = e.message || '图谱加载失败';
    }

    window.__kgCleanup = () => {
      clearTimeout(timer);
      graph.destroy();
      window.__kgCleanup = null;
    };
  }

  window.pageHomePlatform3D = pageHomePlatform3D;
}());
