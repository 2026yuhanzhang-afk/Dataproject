/* 引用对象协议（RefCore）
 * ---------------------------------------------------------------
 * 把界面上任意一个 DOM 节点翻译成统一的引用对象，供全局右键/长按菜单
 * 「问我的助理」使用。所有引用最终长成同一个形状：
 *
 *   { kind, label, ref, digest }
 *     kind   —— 对象类型，见 KINDS
 *     label  —— chip 上给用户看的短标签，如「项目 · 远山航空」
 *     ref    —— 指针 { table, id, page, url }，只放标量，不放业务数据
 *     digest —— 可见内容摘要，助理先用它回答；需要细节时按 ref 走工具再查
 *
 * 菜单上的文案由 noun 决定（「引用 + noun」）：表格是 行（数据）/列（字段）/
 * 全表/单元格；文档是 全文/选中内容；对话是 对话；统计卡是 统计卡。
 * 若列表能看出业务对象（项目管理 → 项目），行就直接叫「引用项目」。
 *
 * 文档内引用遵循「先文档、再内容」：选中内容时，候选里同时给出所属文档，
 * 菜单点「引用选中内容」会把文档 chip 一起带进输入框，助理才知道这句话出自哪份文件。
 *
 * 为什么是「指针 + 摘要」而不是「全量数据」：
 *   1) 摘要足够回答 80% 的问题，且不会撞后端单条上限；
 *   2) 指针让助理能在需要时精确回查，不会像纯文本那样丢失隐藏列；
 *   3) ref 里不含业务字段，权限边界始终由后端按 id 再校验一次。
 * --------------------------------------------------------------- */
(() => {
  const KINDS = {
    table: '全表',
    'table-row': '行（数据）',
    'table-col': '列（字段）',
    'table-cell': '单元格',
    'stat-card': '统计卡',
    chart: '图表',
    'nav-item': '导航',
    'flow-node': '流程节点',
    'chat-message': '对话',
    'doc-full': '文档',
    'doc-page': '文档页',
    'doc-selection': '选中文本',
    'excel-range': 'Excel 区域',
    /* 兜底三件套 + 通用对象 */
    text: '文字',
    image: '图片',
    link: '链接',
    /* generic 用于「整块业务对象」，normalize 不会丢掉它 */
    generic: '内容',
  };

  /* 菜单项名词：菜单上显示为「引用 + noun」 */
  const NOUNS = {
    table: '表',
    'table-row': '行（数据）',
    'table-col': '列（字段）',
    'table-cell': '单元格',
    'stat-card': '统计卡',
    chart: '图表',
    'nav-item': '导航',
    'flow-node': '流程节点',
    'chat-message': '对话',
    'doc-full': '全文',
    'doc-page': '本页',
    'doc-selection': '选中内容',
    'excel-range': '选中区域',
    text: '文字',
    image: '图片',
    link: '链接',
    generic: '内容',
  };

  /* 列表标题 → 业务名词。命中就把行说成「引用项目」，没命中就退回「引用行（数据）」 */
  const TABLE_NOUN = [
    [/项目|管线/, '项目'],
    [/公司|企业/, '公司'],
    [/基金/, '基金'],
    [/投资人|出资人|LP/i, '投资人'],
    [/任务/, '任务'],
    [/审批|申请/, '审批单'],
    [/考勤|打卡/, '考勤记录'],
    [/发票|报销/, '发票'],
    [/邮件|邮箱/, '邮件'],
    [/周会|会议/, '会议'],
    [/供应商|采购/, '供应商'],
    [/知识|文献|文档/, '文档'],
  ];

  const MAX_DIGEST = 1200;   // 单个对象摘要上限（字符）
  const MAX_CANDIDATES = 6;  // 同一位置最多提供几个候选（表格要 4 项）

  const clip = (v, n) => {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  };
  const attr = (el, name) => (el && el.getAttribute ? el.getAttribute(name) : null);

  /* 只取真正可见的文字：跳过 script/style、display:none、aria-hidden */
  function visibleText(el, max = 600) {
    if (!el) return '';
    const buf = [];
    const walk = (node) => {
      if (!node || buf.join('').length > max * 2) return;
      if (node.nodeType === 3) { buf.push(node.nodeValue); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') return;
      if (node.getAttribute && node.getAttribute('aria-hidden') === 'true') return;
      const cs = window.getComputedStyle ? window.getComputedStyle(node) : null;
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return;
      for (const c of node.childNodes) walk(c);
    };
    walk(el);
    return clip(buf.join(' '), max);
  }

  /* data-ref-digest 是 JSON 字符串；解析失败就当没有，绝不抛错打断右键 */
  function parseDigest(el) {
    const raw = attr(el, 'data-ref-digest');
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }

  /* 只保留标量，且限制键数，防止把整行数据塞进 ref */
  function scalarRef(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const out = {};
    for (const [k, v] of Object.entries(obj).slice(0, 8)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'object') continue;
      out[clip(k, 40)] = clip(v, 240);
    }
    return Object.keys(out).length ? out : null;
  }

  /* ---------- 表格工具 ---------- */

  function tableOf(el) {
    return (el && el.closest && el.closest('table')) || null;
  }

  function tableInfo(table) {
    if (!table) return { table: null, card: null, name: '', noun: '' };
    const card = table.closest('[data-ref-table], .dt-card, .card, .kb-info-pane') || table.parentElement;
    const titleEl = card && (card.querySelector('.dt-titlebar h3')
      || card.querySelector('.card-h, .card-title, h3, h2'));
    const name = attr(card, 'data-ref-table') || (titleEl ? visibleText(titleEl, 24).replace(/[·:：\s]+$/g, '') : '');
    return { table, card, name, noun: tableNoun(name) };
  }

  function tableNoun(name) {
    const hit = TABLE_NOUN.find(([re]) => re.test(name || ''));
    return hit ? hit[1] : '';
  }

  function columnNames(table) {
    const ths = table.querySelectorAll('thead th');
    return Array.prototype.map.call(ths, (th) => visibleText(th, 20).replace(/[↕↑↓]/g, '').trim());
  }

  function columnNameAt(table, index) {
    return columnNames(table)[index] || `第 ${index + 1} 列`;
  }

  function rowIndexOf(tr) {
    const body = tr.parentElement;
    if (!body) return 1;
    return Array.prototype.indexOf.call(body.children, tr) + 1;
  }

  /* 行名：优先显式标签，其次第一格文字（列表里通常就是对象名） */
  function rowNameOf(tr) {
    const explicit = attr(tr, 'data-ref-label');
    if (explicit) return explicit;
    const first = tr.querySelector('td, th');
    return first ? visibleText(first, 30) : '';
  }

  /* 表头当列名：th 文本；没有表头就用 c1..cN */
  function rowCells(tr) {
    const table = tr.closest('table');
    const heads = table ? columnNames(table) : [];
    const cells = {};
    Array.prototype.forEach.call(tr.children, (td, i) => {
      const key = heads[i] || `第 ${i + 1} 列`;
      const val = visibleText(td, 120);
      if (val) cells[key] = val;
    });
    return cells;
  }

  /* ---------- 解析器：从具体到兜底，自上而下匹配 ---------- */

  const resolvers = [];
  const on = (fn) => resolvers.push(fn);

  /* 1. 整张表（放在最前，菜单顺序与「引用表 / 引用列 / 引用行 / 引用单元格」一致） */
  on((el) => {
    const explicit = attr(el, 'data-ref-kind') === 'table' ? el : null;
    const table = explicit ? explicit.querySelector('table') || explicit : tableOf(el);
    if (!table) return null;
    const { name, noun } = tableInfo(table);
    if (!name && !noun && table.rows.length < 3) return null; /* 别把三格小布局当表 */
    const heads = columnNames(table);
    const bodyRows = Array.prototype.slice.call(table.querySelectorAll('tbody tr'), 0, 20);
    const samples = bodyRows.slice(0, 6).map((tr) => rowCells(tr));
    return {
      kind: 'table',
      key: `table:${name || ''}:${bodyRows.length}`,
      label: attr(el, 'data-ref-label') || name || '当前表格',
      ref: scalarRef({ table: name, kind: noun || '' }),
      digest: parseDigest(el) || { 表: name, 列: heads, 条数: bodyRows.length, 样例: samples },
    };
  });

  /* 2. 表格列（字段） */
  on((el) => {
    const cell = el.closest && el.closest('td, th');
    const table = cell && tableOf(cell);
    if (!table) return null;
    const index = Array.prototype.indexOf.call(cell.parentElement.children, cell);
    const col = columnNameAt(table, index);
    const values = Array.prototype.slice.call(table.querySelectorAll('tbody tr'), 0, 12)
      .map((tr) => visibleText(tr.children[index], 60))
      .filter(Boolean);
    const { name, noun } = tableInfo(table);
    return {
      kind: 'table-col',
      key: `table-col:${name || ''}:${col}`,
      label: `${col}${name ? `（${name}）` : ''}`,
      ref: scalarRef({ table: name, column: col }),
      digest: { 表: name, 字段: col, 取值: values },
    };
  });

  /* 3. 表格行（数据）。系统里三种写法并存：data-table.js 用 data-dt-row-id，
       业务手写表用 data-id / data-row-id，新组件可加 data-ref-kind="table-row"。 */
  on((el) => {
    const explicit = attr(el, 'data-ref-kind') === 'table-row' ? el : null;
    const row = explicit || (el.closest && el.closest('tr[data-ref-kind], tr[data-dt-row-id], tr[data-id], tr[data-row-id]'))
      || (el.closest && el.closest('tbody tr'));
    if (!row) return null;
    if (row.querySelector('td.empty, .empty[colspan]')) return null; /* 空态行不算数据 */
    const table = row.closest('table');
    const info = tableInfo(table);
    const id = attr(row, 'data-ref-id') || attr(row, 'data-dt-row-id') || attr(row, 'data-id') || attr(row, 'data-row-id') || '';
    const name = rowNameOf(row);
    const noun = info.noun || '行（数据）';
    return {
      kind: 'table-row',
      noun,
      type: noun,
      key: `table-row:${info.name}:${id || rowIndexOf(row)}`,
      label: attr(row, 'data-ref-label') || name || `第 ${rowIndexOf(row)} 行`,
      ref: scalarRef({ table: info.name, id }),
      digest: parseDigest(row) || { 表: info.name, 行: rowIndexOf(row), 内容: rowCells(row) },
    };
  });

  /* 4. 单元格 */
  on((el) => {
    const cell = el.closest && el.closest('td, th');
    if (!cell) return null;
    const table = tableOf(cell);
    if (!table) return null;
    const index = Array.prototype.indexOf.call(cell.parentElement.children, cell);
    const col = columnNameAt(table, index);
    const row = cell.parentElement;
    const info = tableInfo(table);
    const value = visibleText(cell, 200);
    if (!value) return null;
    return {
      kind: 'table-cell',
      key: `table-cell:${info.name || ''}:${rowIndexOf(row)}:${col}`,
      label: `${col}：${clip(value, 20)}`,
      ref: scalarRef({ table: info.name, id: attr(row, 'data-ref-dt-row-id') || attr(row, 'data-dt-row-id') || '', column: col }),
      digest: { 表: info.name, 行: rowIndexOf(row), 字段: col, 值: value },
    };
  });

  /* 5. 统计卡。stat-cards.js 用 BEM 命名：__title / __value / __note */
  on((el) => {
    const card = attr(el, 'data-ref-kind') === 'stat-card' ? el : (el.closest && el.closest('.stat-card, [data-stat-card]'));
    if (!card) return null;
    const title = visibleText(card.querySelector('.stat-card__title, .stat-title, .stat-card-title, h3, h4') || card, 40);
    const value = visibleText(card.querySelector('.stat-card__value, .stat-value') || card, 40);
    const note = visibleText(card.querySelector('.stat-card__note, .stat-note') || card, 80);
    return {
      kind: 'stat-card',
      key: `stat-card:${attr(card, 'data-ref-id') || title}`,
      label: attr(card, 'data-ref-label') || title || '指标',
      ref: scalarRef({ id: attr(card, 'data-ref-id') }),
      digest: parseDigest(card) || { 指标: title, 值: value, 说明: note },
    };
  });

  /* 6. 图表（canvas/svg 拿不到文字，靠 data-ref-digest 补；
        系统里的柱图/趋势图是 div 画的，类名见 .fo-bar-chart 等） */
  on((el) => {
    const box = el.closest && el.closest('[data-ref-kind="chart"], [data-chart], .fo-bar-chart, .fo-chart, .chart-card, .chart-box');
    if (!box) return null;
    const head = box.querySelector('.fo-chart-title, .chart-title, h3, h4');
    const name = attr(box, 'data-ref-label') || (head ? visibleText(head, 30) : '') || visibleText(box, 30);
    return {
      kind: 'chart',
      key: `chart:${attr(box, 'data-ref-id') || name}`,
      label: name || '未命名图表',
      ref: scalarRef({ id: attr(box, 'data-ref-id') }),
      digest: parseDigest(box) || { text: visibleText(box, 600) },
    };
  });

  /* 7. 对话（个人助理消息、协同消息、助理话题条目）。
       这一条必须排在兜底文字之前，否则右键对话只会得到「文字」。 */
  on((el) => {
    if (!el.closest) return null;
    const topic = el.closest('.asz-topic, [data-topic]');
    if (topic && !el.closest('.asz-msg, .collab-msg')) {
      const name = visibleText(topic.querySelector('b, .asz-topic-title') || topic, 40);
      const meta = visibleText(topic.querySelector('small, .asz-topic-meta') || topic, 40);
      if (!name) return null;
      return {
        kind: 'chat-message',
        key: `chat-topic:${attr(topic, 'data-topic') || name}`,
        label: name,
        ref: scalarRef({ topic: attr(topic, 'data-topic'), page: 'assistant' }),
        digest: { 话题: name, 摘要: meta, 内容: visibleText(topic, 400) },
      };
    }
    const msg = el.closest('.asz-msg, .collab-msg, .kb-chat-msg');
    if (!msg) return null;
    const text = visibleText(msg.querySelector('.asz-msg-text, .collab-msg-bubble, .kb-chat-bubble, .asz-msg-bubble') || msg, 800);
    if (!text) return null;
    const whoEl = msg.querySelector('.collab-msg-who b, .asz-msg-time, .kb-chat-who');
    const isMe = msg.classList.contains('me');
    const isAgent = msg.classList.contains('agent') || msg.classList.contains('ai');
    return {
      kind: 'chat-message',
      key: `chat-msg:${clip(text, 60)}`,
      label: clip(text, 28),
      ref: scalarRef({ page: 'chat' }),
      digest: { 发言: isMe ? '我' : (isAgent ? '助理' : (whoEl ? visibleText(whoEl, 12) : '对方')), 内容: text },
    };
  });

  /* 8. 导航目录项。系统里有 4 套导航 DOM，统一用 a[data-page] 兜住 */
  on((el) => {
    const nav = el.closest && el.closest('a[data-page], [role="menuitem"][data-page], .navtop-item, .mnav-link');
    if (!nav) return null;
    const page = attr(nav, 'data-page') || '';
    if (!page || page === 'logout') return null;
    const label = visibleText(nav, 40);
    return {
      kind: 'nav-item',
      key: `nav-item:${page}`,
      label: label || page,
      ref: scalarRef({ page }),
      digest: { page, label },
    };
  });

  /* 9. 流程节点卡片 */
  on((el) => {
    const node = el.closest && el.closest('[data-ref-kind="flow-node"], .flow-node, [data-flow-node]');
    if (!node) return null;
    return {
      kind: 'flow-node',
      key: `flow-node:${attr(node, 'data-ref-id') || visibleText(node, 40)}`,
      label: attr(node, 'data-ref-label') || visibleText(node, 30) || '未命名节点',
      ref: scalarRef({ id: attr(node, 'data-ref-id') }),
      digest: parseDigest(node) || { text: visibleText(node, 400) },
    };
  });

  /* 10. Excel 选中范围 */
  on((el) => {
    const box = el.closest && el.closest('[data-ref-kind="excel-range"]');
    if (!box) return null;
    return {
      kind: 'excel-range',
      key: `excel-range:${attr(box, 'data-ref-id') || 'sel'}`,
      label: attr(box, 'data-ref-label') || 'Excel 选中范围',
      ref: scalarRef({ id: attr(box, 'data-ref-id') }),
      digest: parseDigest(box) || { text: visibleText(box, 600) },
    };
  });

  /* 11. 文档页面（页内可再向上命中 doc-full，形成「本页 / 整篇」二选一） */
  on((el) => {
    const page = el.closest && el.closest('[data-ref-kind="doc-page"]');
    if (!page) return null;
    return {
      kind: 'doc-page',
      key: `doc-page:${attr(page, 'data-ref-doc') || ''}:${attr(page, 'data-ref-page') || ''}`,
      label: attr(page, 'data-ref-label') || `文档第 ${attr(page, 'data-ref-page') || '?'} 页`,
      ref: scalarRef({ doc: attr(page, 'data-ref-doc'), page: attr(page, 'data-ref-page') }),
      digest: parseDigest(page) || { text: visibleText(page, 600) },
    };
  });

  /* 12. 文档全文。除了显式 data-ref-kind，也认文档预览组件本身
        （collab-doc-tools 的 .collab-doc-viewer 会把标题挂在 data-doc-title 上） */
  on((el) => {
    const doc = (el.closest && el.closest('[data-ref-kind="doc-full"]'))
      || (el.closest && el.closest('.collab-doc-viewer, .kb-doc-viewer, .appr-doc-viewer'));
    if (!doc) return null;
    return docCandidate(doc);
  });

  /* 13. 文件列表里的一行（知识库目录、云文档等）→ 引用该文件的全文 */
  on((el) => {
    const row = el.closest && el.closest('[data-file], .kb-file, [data-doc-path], .file-row');
    if (!row) return null;
    const path = attr(row, 'data-file') || attr(row, 'data-doc-path') || '';
    const name = visibleText(row.querySelector('.kb-name, .file-name, b') || row, 40)
      || attr(row, 'title') || path.split('/').pop();
    if (!name && !path) return null;
    return {
      kind: 'doc-full',
      key: `doc-file:${path || name}`,
      label: clip(name || path, 40),
      ref: scalarRef({ doc: path || name }),
      digest: { 文档: name, 路径: path },
      /* 文件行上原有的管理动作（改名 / 删除）由菜单追加显示 */
      __extra: row.__refExtra || null,
    };
  });

  /* 14. 兜底：图片 / 链接 / 任意文字 */
  on((el) => {
    const img = el.tagName === 'IMG' ? el : (el.closest && el.closest('img'));
    if (!img) return null;
    const src = img.getAttribute('src') || '';
    if (!src || src.startsWith('data:')) return null;
    return {
      kind: 'image',
      key: `image:${src.slice(0, 200)}`,
      label: img.getAttribute('alt') || src.split('/').pop().slice(0, 24),
      ref: scalarRef({ url: src }),
      digest: { alt: img.getAttribute('alt') || '', url: src.slice(0, 400) },
    };
  });

  on((el) => {
    const a = el.tagName === 'A' ? el : (el.closest && el.closest('a[href]'));
    if (!a) return null;
    const href = a.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('javascript')) return null;
    return {
      kind: 'link',
      key: `link:${href.slice(0, 200)}`,
      label: visibleText(a, 30) || href.slice(0, 30),
      ref: scalarRef({ url: a.href || href }),
      digest: { text: visibleText(a, 200), url: href.slice(0, 400) },
    };
  });

  on((el) => {
    const text = visibleText(el, 600);
    if (!text || text.length < 2) return null;
    return {
      kind: 'text',
      key: `text:${clip(text, 80)}`,
      label: clip(text, 24),
      ref: null,
      digest: { text },
    };
  });

  /* ---------- 文档候选 ---------- */

  /* 文档标识：显式 data-ref-doc → 组件上的 data-doc-title → 标题文字 */
  function docCandidate(doc) {
    const id = attr(doc, 'data-ref-doc') || doc.dataset.docTitle || attr(doc, 'data-doc-title')
      || attr(doc, 'data-ref-label') || '';
    const title = attr(doc, 'data-ref-label') || doc.dataset.docTitle || attr(doc, 'data-doc-title')
      || visibleText(doc.querySelector('b, h1, h2, h3') || doc, 40);
    if (!id && !title) return null;
    return {
      kind: 'doc-full',
      key: `doc-full:${id || title}`,
      label: clip(title || id, 40),
      ref: scalarRef({ doc: id || title }),
      digest: parseDigest(doc) || { 文档: title || id, 摘要: visibleText(doc, 600) },
    };
  }

  function docHostOf(el) {
    if (!el || !el.closest) return null;
    return el.closest('[data-ref-kind="doc-full"]')
      || el.closest('.collab-doc-viewer, .kb-doc-viewer, .appr-doc-viewer')
      || null;
  }

  /* 当前选中文本。
     原来是硬要求「选区锚点必须落在右键的那个元素里」，跨单元格拖选时会整段丢掉。
     现在锚点或焦点任一在本元素内即可；都不在内时退一步看是否同属一个页面容器。 */
  function pageRootOf(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return (el && el.closest && el.closest('[data-page], #pageRoot, main')) || null;
  }

  function selectionOf(el) {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed) return null;
    const text = clip(sel.toString(), 1000);
    if (text.length < 2) return null;
    if (el) {
      const inside = (n) => n && el.contains && el.contains(n);
      const anchorIn = inside(sel.anchorNode) || inside(sel.focusNode);
      const root = pageRootOf(el);
      const samePage = !root || root === pageRootOf(sel.anchorNode) || root === pageRootOf(sel.focusNode);
      if (!anchorIn && !samePage) return null;
    }
    /* 找最近的页面容器，带上页码，方便助理知道"哪一页的哪句话" */
    const pageEl = el && el.closest && el.closest('[data-ref-kind="doc-page"]');
    const host = docHostOf(el);
    const parent = host ? docCandidate(host) : null;
    return {
      kind: 'doc-selection',
      key: `doc-selection:${clip(text, 60)}`,
      label: clip(text, 28),
      ref: pageEl ? scalarRef({ doc: attr(pageEl, 'data-ref-doc'), page: attr(pageEl, 'data-ref-page') }) : null,
      digest: { 内容: text, 页: pageEl ? attr(pageEl, 'data-ref-page') : null, 文档: parent ? parent.label : null },
      /* 只用于菜单/输入框「先文档再内容」，normalize 时会被丢掉，不会发给后端 */
      __parent: parent,
    };
  }

  /* 文档预览里浏览器原生选区被禁用（自绘选区），所以原生拿不到时回落到
     预览组件登记的那一段（window.__refDocSelection，60 秒内有效）。 */
  function hookedSelectionOf(el) {
    const cur = window.__refDocSelection;
    if (!cur || !cur.text) return null;
    if (Date.now() - Number(cur.at || 0) > 60000) return null;
    const host = docHostOf(el);
    if (!host) return null;
    const hostId = attr(host, 'data-ref-doc') || host.dataset.docTitle || '';
    if (cur.docId && hostId && cur.docId !== hostId) return null;
    const parent = docCandidate(host);
    return {
      kind: 'doc-selection',
      key: `doc-selection:${clip(cur.text, 60)}`,
      label: clip(cur.text, 28),
      ref: scalarRef({ doc: cur.docId, page: cur.page }),
      digest: { 内容: cur.text, 页: cur.page, 文档: cur.title || (parent && parent.label) || null },
      __parent: parent,
    };
  }

  /* 从元素向上收集候选：先近后远，用来消解歧义 */
  function resolve(el) {
    if (!el || el.nodeType !== 1) return [];
    const out = [];
    const seen = new Set();
    const push = (c) => {
      if (!c || !c.kind || seen.has(c.key)) return;
      seen.add(c.key);
      out.push(c);
    };

    /* 选中内容优先级最高：用户刚划了字，意思最明确 */
    const selected = selectionOf(el) || hookedSelectionOf(el);
    /* 文档内选中：先把所属文档放进去，菜单才有「引用全文」可选 */
    const docFirst = selected && selected.__parent;
    if (docFirst) push(docFirst);

    let node = el;
    let guard = 0;
    while (node && node.nodeType === 1 && node !== document.documentElement && guard++ < 60) {
      for (const r of resolvers) {
        if (out.length >= MAX_CANDIDATES) break;
        push(r(node));
      }
      if (out.length >= MAX_CANDIDATES) break;
      node = node.parentElement;
    }
    /* 有选区时不要再拿祖先元素的整段文字凑数——用户已经明确划了范围。
       顺序固定成「先文档、再内容」：菜单上是 引用全文 / 引用选中内容。 */
    const others = selected
      ? out.filter((c) => c !== selected && c !== docFirst && c.kind !== 'text')
      : out;
    let list = selected ? [...(docFirst ? [docFirst] : []), selected, ...others] : others;

    /* 已经认出具体对象（项目、统计卡、对话、文档…）时，兜底的「文字」就是噪音，直接丢掉；
       一个都没有具体对象时，文字也只留最靠内的那一条。 */
    if (list.some((c) => c.kind !== 'text')) list = list.filter((c) => c.kind !== 'text');
    else {
      const firstText = list.find((c) => c.kind === 'text');
      list = firstText ? [firstText] : [];
    }
    return list.slice(0, MAX_CANDIDATES);
  }

  /* 菜单文案：引用 + 名词（表格行命中业务名词时就是「引用项目」） */
  function nounOf(c) {
    if (!c) return '内容';
    return c.noun || NOUNS[c.kind] || KINDS[c.kind] || '内容';
  }

  /* chip 上显示的类型标签：文档 → 文档，选中内容 → 选中文本，表格行 → 项目/行（数据） */
  function typeLabelOf(c) {
    if (!c) return '内容';
    return c.type || KINDS[c.kind] || nounOf(c);
  }

  function resolveAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return [];
    return resolve(el);
  }

  /* 交给后端前的最后一道整形：digest 截断、ref 只留标量 */
  function normalize(obj) {
    if (!obj || !KINDS[obj.kind]) return null;
    let digest = obj.digest || null;
    let digestText = '';
    if (digest) {
      try {
        digestText = JSON.stringify(digest);
        if (digestText.length > MAX_DIGEST) digestText = digestText.slice(0, MAX_DIGEST);
      } catch { digestText = ''; }
    }
    return {
      kind: obj.kind,
      label: clip(obj.label || KINDS[obj.kind], 120),
      ref: scalarRef(obj.ref),
      digest: digestText,
    };
  }

  /* 去重指纹：同一对象重复引用只保留一个 chip */
  function fingerprint(obj) {
    const n = normalize(obj);
    if (!n) return '';
    const r = n.ref ? JSON.stringify(n.ref) : '';
    return `${n.kind}|${r || n.label}`;
  }

  window.RefCore = {
    KINDS,
    NOUNS,
    register: (fn) => { if (typeof fn === 'function') resolvers.unshift(fn); },
    resolve,
    resolveAt,
    normalize,
    fingerprint,
    visibleText,
    nounOf,
    typeLabelOf,
    /* 供菜单做「选中内容」这一项（含文档预览的自绘选区回落） */
    selectionOf: (el) => selectionOf(el) || hookedSelectionOf(el),
  };
})();
