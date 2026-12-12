/* 协同空间（项目 / 基金 / 运营）消息渲染：Agent 回复按 GFM Markdown 渲染，
   用户消息保持纯文本 —— 人手打字不需要被当成文档解析。

   为什么单独一份：个人助理页那套 fmtMessage 在页面闭包里，协同页取不到，
   而协同页原先只做了「转义 + **加粗** + 换行」，于是 Agent 回的表格、
   标题、列表全都变成一堆竖线和井号。

   XSS 边界与助理页同一套规则：marked 默认放行原始 HTML，这里把
   html / image / link 三个出口全部改写 —— 原文转义、图片降级成文字、
   链接只放行 http(s) / mailto / tel / 相对路径。

   @提及先用占位符替换再交给 markdown，渲染完成后换回高亮 span；
   否则高亮用的 <span> 会被 marked 当原文转义成可见标签。 */
(function () {
  const TOKEN_PREFIX = 'AIVESTORMENTION';

  const escapeHtml = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  function collectNames(mentions, extra) {
    const out = [];
    for (const m of (mentions || [])) if (m && m.name) out.push(String(m.name));
    if (typeof extra === 'function') {
      try {
        for (const n of (extra() || [])) if (n) out.push(String(n));
      } catch (e) { /* 忽略：取不到成员名单时只是不高亮 */ }
    }
    return [...new Set(out)].filter(Boolean);
  }

  function mentionHtml(name) {
    return `<span class="collab-inline-mention">@${escapeHtml(name)}</span>`;
  }

  /* 纯文本路径：与旧实现外观一致（转义 + @高亮 + **加粗** + 换行）。
     提及用不带 @ 的占位符过渡再换回 span —— 旧实现连着做两次 split/join，
     第二次会把刚插进去的 span 里的 @名字 再包一层，变成嵌套两层 span。 */
  function renderPlain(text, names) {
    let out = escapeHtml(text);
    const hits = [];
    for (const name of names) {
      for (const needle of [...new Set(['@' + name, '@' + escapeHtml(name)])]) {
        if (!needle || !out.includes(needle)) continue;
        const key = `${TOKEN_PREFIX}P${hits.length}X`;
        hits.push({ key, name });
        out = out.split(needle).join(key);
      }
    }
    for (const it of hits) out = out.split(it.key).join(mentionHtml(it.name));
    return out.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br />');
  }

  function safeUrl(value) {
    const url = String(value || '').trim();
    return /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(url) ? url : '';
  }

  /* 公式：先把 $...$ / $$...$$ / \[...\] / \(...\) 抠成占位符，渲染完再换回 KaTeX。
     判断规则与助理页一致 —— 行内 $...$ 太容易和「价格 $5 到 $10」这类正文撞车，
     所以带中文、或者不像数学表达式的直接当普通文本留下。 */
  function stashMath(source, mathItems) {
    const stash = (expr, display) => {
      const key = `AIVESTORMATH${display ? 'B' : 'I'}${mathItems.length}X`;
      mathItems.push({ key, expr: String(expr || '').trim(), display });
      return key;
    };
    let out = source;
    out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => stash(expr, true));
    out = out.replace(/\\\[([\s\S]+?)\\\]/g, (_, expr) => stash(expr, true));
    out = out.replace(/\\\(([\s\S]+?)\\\)/g, (_, expr) => stash(expr, false));
    const looksLikeInlineMath = (expr) => {
      const value = String(expr || '').trim();
      if (!value || /[\u4e00-\u9fa5]/.test(value)) return false;
      if (/[\\^_{}=+\-*/<>]/.test(value)) return true;
      return /[A-Za-z]/.test(value) && /^[A-Za-z0-9]+$/.test(value);
    };
    out = out.replace(/(^|[^\\$])\$(?!\s)([^$\n]+?)\$(?!\d)/g, (match, prefix, expr) => (
      looksLikeInlineMath(expr) ? prefix + stash(expr, false) : match
    ));
    return out;
  }

  function renderFormula(item) {
    const tex = item.expr;
    if (!tex) return '';
    let html = '';
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        html = window.katex.renderToString(tex, {
          displayMode: item.display,
          throwOnError: false,
          strict: 'ignore',
          trust: false,
        });
      } catch (e) { html = ''; }
    }
    if (!html) html = `<code class="asz-formula">${escapeHtml(tex)}</code>`;
    return item.display ? `<div class="asz-math-block">${html}</div>` : `<span class="asz-math-inline">${html}</span>`;
  }

  function buildRenderer(marked) {
    const renderer = new marked.Renderer();
    renderer.html = (token) => escapeHtml((token && (token.text || token.raw)) || '');
    renderer.image = (token) => `<span class="asz-md-image">图片：${escapeHtml((token && (token.text || token.title)) || '')}</span>`;
    renderer.link = function (token) {
      const label = this.parser.parseInline(token.tokens || []);
      const href = safeUrl(token.href);
      if (!href) return label;
      const title = token.title ? ` title="${escapeHtml(token.title)}"` : '';
      return `<a href="${escapeHtml(href)}"${title} target="_blank" rel="noopener noreferrer">${label}</a>`;
    };
    renderer.table = function (token) {
      return `<div class="asz-table-wrap">${marked.Renderer.prototype.table.call(this, token)}</div>`;
    };
    return renderer;
  }

  window.collabRenderContent = function (raw, mentions, opts) {
    const text = String(raw == null ? '' : raw);
    const names = collectNames(mentions, opts && opts.names);
    const isAgent = Boolean(opts && opts.isAgent);
    const marked = window.marked;
    if (!isAgent || !marked || typeof marked.parse !== 'function' || typeof marked.Renderer !== 'function') {
      return renderPlain(text, names);
    }
    const mathItems = [];
    const mentionItems = [];
    let src = stashMath(text, mathItems);
    for (const name of names) {
      const needle = '@' + name;
      if (!src.includes(needle)) continue;
      const key = `${TOKEN_PREFIX}${mentionItems.length}X`;
      mentionItems.push({ key, name });
      src = src.split(needle).join(key);
    }
    let html = '';
    try {
      html = src.trim() ? marked.parse(src, { gfm: true, breaks: true, renderer: buildRenderer(marked) }) : '';
    } catch (e) {
      return renderPlain(text, names);
    }
    for (const it of mentionItems) html = html.split(it.key).join(mentionHtml(it.name));
    for (const it of mathItems) {
      const rendered = renderFormula(it);
      if (it.display) html = html.replace(new RegExp(`<p>\\s*${it.key}\\s*</p>`, 'g'), rendered);
      html = html.split(it.key).join(rendered);
    }
    return `<div class="asz-md">${html}</div>`;
  };

  /* 摘录 / 引用场景用：只要纯文本，不带 markdown 结构 */
  window.collabRenderPlain = function (raw) {
    return renderPlain(String(raw == null ? '' : raw), []);
  };
})();
