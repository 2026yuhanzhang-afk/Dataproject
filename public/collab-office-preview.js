(function () {
  'use strict';

  const OFFICE_KINDS = { docx: 'Word', xlsx: 'Excel', pptx: 'PowerPoint' };
  const scriptCache = {};
  const vendor = '/vendor/';

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const loadScript = (src) => {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise((resolve, reject) => {
      const old = Array.from(document.scripts).find((s) => s.src === src);
      if (old && old.dataset.officeLoaded === '1') { resolve(); return; }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => { script.dataset.officeLoaded = '1'; resolve(); };
      script.onerror = () => reject(new Error(`渲染组件加载失败：${src.split('/').pop()}`));
      document.head.appendChild(script);
    });
    return scriptCache[src];
  };

  async function ensureLibs(kind, ext) {
    if (kind === 'docx') {
      if (typeof window.docx === 'undefined') {
        await loadScript(`${vendor}jszip.min.js`);
        await loadScript(`${vendor}docx-preview.min.js`);
      }
      if (typeof window.docx === 'undefined') throw new Error('Word 渲染组件未就绪');
      return;
    }
    if (kind === 'pptx') {
      if (typeof window.pptxPreview === 'undefined') await loadScript(`${vendor}pptx-preview.umd.js`);
      if (typeof window.pptxPreview === 'undefined') throw new Error('PPT 渲染组件未就绪');
      return;
    }
    if (kind === 'xlsx') {
      if (String(ext || '').toLowerCase() === '.xls') {
        if (typeof window.XLSX === 'undefined') await loadScript(`${vendor}xlsx.full.min.js`);
        if (typeof window.XLSX === 'undefined') throw new Error('旧版 Excel 渲染组件未就绪');
      } else {
        if (typeof window.ExcelJS === 'undefined') await loadScript(`${vendor}exceljs.min.js`);
        if (typeof window.ExcelJS === 'undefined') throw new Error('Excel 渲染组件未就绪');
      }
    }
  }

  function shell(kind) {
    const label = OFFICE_KINDS[kind] || 'Office';
    return `<div class="office-render office-render-${esc(kind)} office-${kind === 'docx' ? 'word' : (kind === 'pptx' ? 'ppt' : 'excel')}" data-office-render="${esc(kind)}">
      <div class="office-render-bar">
        <span class="office-render-badge">${esc(label)}</span>
        <span class="office-render-meta" data-office-render-meta>正在读取原始文件…</span>
        <span class="office-render-native">本地解析 · 原始版式</span>
      </div>
      <div class="office-render-stage" data-office-render-stage>
        <div class="office-render-loading"><i></i><b>正在渲染 ${esc(label)} 文件…</b><small>首次打开会加载本地渲染组件，文件不会上传到第三方服务</small></div>
      </div>
      <div class="office-render-foot" data-office-render-foot></div>
    </div>`;
  }

  function setMeta(host, text) {
    const meta = host.querySelector('[data-office-render-meta]');
    if (meta) meta.textContent = text;
  }

  function errorCard(host, err, url) {
    const stage = host.querySelector('[data-office-render-stage]');
    if (!stage) return;
    stage.innerHTML = `<div class="office-render-error">
      <div class="office-render-error-ico">!</div>
      <b>无法渲染该文件</b>
      <p>${esc(err && err.message ? err.message : '文件解析失败')}</p>
      ${url ? `<a class="office-render-download" href="${esc(url)}" target="_blank" rel="noopener">下载原件</a>` : ''}
    </div>`;
    setMeta(host, '渲染失败');
  }

  function fitHost(host, stage, natural, minimum) {
    if (!host || !stage || !natural) return;
    const available = Math.max(180, stage.clientWidth - 24);
    const zoom = Math.min(1, Math.max(minimum || .62, available / natural));
    host.style.zoom = String(Math.round(zoom * 1000) / 1000);
  }

  function fileExt(data, url) {
    const raw = String((data && data.ext) || (data && data.file_name) || url || '').split('?')[0];
    const m = raw.match(/(\.[a-z0-9]+)$/i);
    return m ? m[1].toLowerCase() : '';
  }

  async function renderDocx(host, data, url) {
    const stage = host.querySelector('[data-office-render-stage]');
    if (!stage) return;
    if (typeof docx === 'undefined') throw new Error('Word 渲染组件未就绪');
    const meta = stage.querySelector('[data-office-render-meta]');
    setMeta(host, '下载原始 Word 文档…');
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`文件下载失败（${res.status}）`);
    const buffer = await res.arrayBuffer();
    setMeta(host, '正在排版…');
    const docHost = document.createElement('div');
    docHost.className = 'office-docx-host';
    stage.innerHTML = '';
    stage.appendChild(docHost);
    await window.docx.renderAsync(buffer, docHost, null, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      useBase64URL: true,
      experimental: false,
    });
    const pages = docHost.querySelectorAll('section.docx').length;
    if (!pages) throw new Error('Word 内容为空或文件结构不受支持');
    fitHost(docHost, stage, docHost.querySelector('section.docx')?.scrollWidth || 794, .64);
    const foot = host.querySelector('[data-office-render-foot]');
    if (foot) foot.innerHTML = `<span>${pages} 页</span><span>${esc(data.file_name || '')}</span>`;
    setMeta(host, `已渲染 ${pages} 页`);
  }

  async function renderPptx(host, data, url) {
    const stage = host.querySelector('[data-office-render-stage]');
    if (!stage) return;
    if (typeof pptxPreview === 'undefined') throw new Error('PPT 渲染组件未就绪');
    setMeta(host, '下载原始 PowerPoint 文档…');
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`文件下载失败（${res.status}）`);
    const buffer = await res.arrayBuffer();
    const deckW = Number(data.width) || 12192000;
    const deckH = Number(data.height) || 6858000;
    const ratio = deckW > 0 && deckH > 0 ? deckH / deckW : 9 / 16;
    const width = 960;
    const height = Math.round(width * ratio);
    const pptHost = document.createElement('div');
    pptHost.className = 'office-pptx-host';
    stage.innerHTML = '';
    stage.appendChild(pptHost);
    setMeta(host, '正在渲染幻灯片…');
    const viewer = window.pptxPreview.init(pptHost, { width, height, mode: 'list' });
    await viewer.preview(buffer);
    const slides = pptHost.querySelectorAll('.pptx-preview-slide-wrapper').length;
    if (!slides) throw new Error('PPT 内容为空或文件结构不受支持');
    fitHost(pptHost, stage, width, .54);
    const foot = host.querySelector('[data-office-render-foot]');
    if (foot) foot.innerHTML = `<span>${slides} 张幻灯片</span><span>${esc(data.file_name || '')}</span>`;
    setMeta(host, `已渲染 ${slides} 张幻灯片`);
  }

  const THEME = ['#FFFFFF', '#000000', '#E7E6E6', '#44546A', '#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47', '#0563C1', '#954F72'];
  const tintHex = (hex, tint) => {
    const h = String(hex || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(h) || !tint) return hex;
    const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    const target = Number(tint) > 0 ? 255 : 0;
    const amt = Math.abs(Number(tint));
    const out = rgb.map((v) => Math.round(v + (target - v) * amt));
    return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };

  const argb = (color) => {
    if (!color) return '';
    if (typeof color === 'string') {
      if (/^#[0-9a-f]{6}$/i.test(color)) return color;
      if (/^[0-9a-f]{8}$/i.test(color)) return `#${color.slice(2)}`;
      return color;
    }
    const v = color.argb || color.value || '';
    if (/^[0-9a-f]{8}$/i.test(v)) return tintHex(`#${v.slice(2)}`, color.tint);
    if (/^[0-9a-f]{6}$/i.test(v)) return tintHex(`#${v}`, color.tint);
    if (color.theme != null && THEME[Number(color.theme)]) return tintHex(THEME[Number(color.theme)], color.tint);
    return '';
  };

  const borderCss = (border) => {
    if (!border) return '';
    const styles = { thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', double: '3px double' };
    const out = [];
    ['top', 'right', 'bottom', 'left'].forEach((side) => {
      const b = border[side];
      if (!b || !b.style) return;
      const width = styles[b.style] || `${b.style === 'hair' ? 1 : 1}px solid`;
      out.push(`border-${side}:${width} ${argb(b.color) || '#d7dee7'}`);
    });
    return out.join(';');
  };

  const excelCellText = (cell) => {
    if (!cell) return '';
    const v = cell.value;
    if (v == null) return '';
    if (typeof v === 'object') {
      if (v instanceof Date) return cell.text || v.toLocaleDateString();
      if (Array.isArray(v.richText)) return v.richText.map((r) => r.text || '').join('');
      if ('formula' in v || 'sharedFormula' in v) return cell.text != null ? String(cell.text) : String(v.result == null ? '' : v.result);
      if ('error' in v) return String(v.error || '');
      if ('text' in v) return String(v.text || '');
      if (v.hyperlink) return String(v.text || v.hyperlink);
    }
    return cell.text != null ? String(cell.text) : String(v == null ? '' : v);
  };

  const excelAddress = (row, col) => {
    let n = col; let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return `${s}${row}`;
  };

  function mergeMap(sheet) {
    const map = new Map();
    const merges = [];
    if (sheet.model && Array.isArray(sheet.model.merges)) merges.push(...sheet.model.merges);
    if (sheet._merges && typeof sheet._merges === 'object') {
      Object.values(sheet._merges).forEach((m) => {
        if (typeof m === 'string') merges.push(m);
        else if (m && m.model) {
          const r1 = m.model.top; const c1 = m.model.left; const r2 = m.model.bottom; const c2 = m.model.right;
          if (r1 && c1 && r2 && c2) merges.push(`${excelAddress(r1, c1)}:${excelAddress(r2, c2)}`);
        }
      });
    }
    merges.forEach((ref) => {
      const m = String(ref).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
      if (!m) return;
      const c1 = m[1].toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
      const r1 = Number(m[2]); const c2 = m[3].toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0); const r2 = Number(m[4]);
      map.set(`${r1}:${c1}`, { row: r1, col: c1, rowSpan: r2 - r1 + 1, colSpan: c2 - c1 + 1 });
      for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) if (!(r === r1 && c === c1)) map.set(`${r}:${c}`, { covered: true });
    });
    return map;
  }

  function excelSheetHtml(sheet) {
    const rows = Math.max(1, Math.min(Number(sheet.rowCount) || 1, 800));
    const cols = Math.max(1, Math.min(Number(sheet.columnCount) || 1, 80));
    const merges = mergeMap(sheet);
    const visibleCols = [];
    for (let c = 1; c <= cols; c += 1) {
      const column = sheet.getColumn(c);
      if (!(column && column.hidden)) visibleCols.push(c);
    }
    if (!visibleCols.length) visibleCols.push(1);
    const colgroup = '<col style="width:20px" />' + visibleCols.map((c) => {
      const column = sheet.getColumn(c);
      const w = Math.max(46, Math.min(280, Math.round((Number(column && column.width) || 10) * 7 + 8)));
      return `<col style="width:${w}px" />`;
    }).join('');
    let head = '<tr><th class="office-excel-corner"></th>';
    visibleCols.forEach((c) => { head += `<th class="office-excel-colhead" data-col="${c}">${excelAddress(1, c).replace(/1$/, '')}</th>`; });
    head += '</tr>';
    let body = '';
    for (let r = 1; r <= rows; r += 1) {
      const row = sheet.getRow(r);
      if (row && row.hidden) continue;
      const rh = row && row.height ? Math.max(18, Math.round(Number(row.height) * 1.35)) : 22;
      body += `<tr style="height:${rh}px">`;
      body += `<th class="office-excel-rowno" data-row="${r}">${r}</th>`;
      for (const c of visibleCols) {
        const key = `${r}:${c}`;
        const merge = merges.get(key);
        if (merge && merge.covered) continue;
        const cell = row ? row.getCell(c) : null;
        const text = excelCellText(cell);
        const styles = [];
        const font = cell && cell.font;
        if (font) {
          if (font.name) styles.push(`font-family:"${String(font.name).replace(/"/g, '')}"`);
          if (font.size) styles.push(`font-size:${Math.max(8, Math.min(36, Number(font.size))) * 1.18}px`);
          if (font.bold) styles.push('font-weight:700');
          if (font.italic) styles.push('font-style:italic');
          if (font.underline) styles.push('text-decoration:underline');
          const fc = argb(font.color);
          if (fc) styles.push(`color:${fc}`);
        }
        const fill = cell && cell.fill;
        if (fill && fill.type === 'pattern' && fill.pattern === 'solid') {
          const bg = argb(fill.fgColor);
          if (bg) styles.push(`background:${bg}`);
        }
        const bd = cell && borderCss(cell.border);
        if (bd) styles.push(bd);
        const align = cell && cell.alignment;
        if (align) {
          if (align.horizontal) styles.push(`text-align:${align.horizontal}`);
          if (align.vertical) styles.push(`vertical-align:${align.vertical}`);
          if (align.wrapText) styles.push('white-space:pre-wrap');
        }
        if (cell && cell.numFmt) styles.push(`mso-number-format:"${String(cell.numFmt).replace(/"/g, '')}"`);
        const span = merge && !merge.covered ? ` colspan="${merge.colSpan}" rowspan="${merge.rowSpan}"` : '';
        const formula = cell && cell.value && typeof cell.value === 'object' && cell.value.formula ? ` data-formula="${esc(cell.value.formula)}"` : '';
        body += `<td class="office-excel-cell" data-ref="${excelAddress(r, c)}" data-row="${r}" data-col="${c}"${span}${formula} style="${styles.join(';')}">${esc(text)}</td>`;
      }
      body += '</tr>';
    }
    return `<div class="office-excel-sheet" data-excel-sheet data-excel-sheet-name="${esc(sheet.name || '')}">
      <div class="office-excel-grid-wrap"><table class="office-excel-grid"><colgroup>${colgroup}</colgroup><thead>${head}</thead><tbody>${body}</tbody></table></div>
    </div>`;
  }

  async function renderXlsx(host, data, url, ext) {
    const stage = host.querySelector('[data-office-render-stage]');
    if (!stage) return;
    setMeta(host, '下载原始 Excel 工作簿…');
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`文件下载失败（${res.status}）`);
    const buffer = await res.arrayBuffer();
    const isOld = String(ext || '').toLowerCase() === '.xls';
    let sheets = [];
    if (isOld) {
      if (typeof XLSX === 'undefined') throw new Error('旧版 Excel 渲染组件未就绪');
      const wb = XLSX.read(buffer, { type: 'array', cellStyles: true, cellDates: true });
      sheets = wb.SheetNames.map((name) => {
        const ws = wb.Sheets[name];
        const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
        const rows = [];
        for (let r = range.s.r; r <= range.e.r; r += 1) {
          const row = [];
          for (let c = range.s.c; c <= range.e.c; c += 1) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })];
            row.push(cell ? (cell.w != null ? cell.w : cell.v) : '');
          }
          rows.push(row);
        }
        return { name, rows, maxCol: range.e.c + 1 };
      });
    } else {
      if (typeof ExcelJS === 'undefined') throw new Error('Excel 渲染组件未就绪');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      sheets = wb.worksheets;
    }
    if (!sheets.length) throw new Error('工作簿没有可显示的工作表');
    const sheetTabs = sheets.map((s, i) => `<button type="button" class="office-excel-tab ${i === 0 ? 'active' : ''}" data-excel-tab="${i}">${esc(s.name || `Sheet${i + 1}`)}</button>`).join('');
    let panes = '';
    if (isOld) {
      panes = sheets.map((sheet, si) => {
        const cols = Math.max(1, Math.min(sheet.maxCol, 80));
        let body = '';
        for (let r = 0; r < sheet.rows.length; r += 1) {
          body += '<tr>';
          body += `<th class="office-excel-rowno" data-row="${r + 1}">${r + 1}</th>`;
          for (let c = 0; c < cols; c += 1) {
            const v = sheet.rows[r][c];
            body += `<td class="office-excel-cell" data-ref="${excelAddress(r + 1, c + 1)}" data-row="${r + 1}" data-col="${c + 1}">${esc(v == null ? '' : v)}</td>`;
          }
          body += '</tr>';
        }
        const head = '<tr><th class="office-excel-corner"></th>' + Array.from({ length: cols }, (_, c) => `<th class="office-excel-colhead" data-col="${c + 1}">${excelAddress(1, c + 1).replace(/1$/, '')}</th>`).join('') + '</tr>';
        return `<div class="office-excel-sheet ${si === 0 ? 'active' : ''}" data-excel-sheet="${si}" data-excel-sheet-name="${esc(sheet.name || '')}"><div class="office-excel-grid-wrap"><table class="office-excel-grid"><thead>${head}</thead><tbody>${body}</tbody></table></div></div>`;
      }).join('');
    } else {
      panes = sheets.map((sheet, si) => {
        const html = excelSheetHtml(sheet).replace('data-excel-sheet', `data-excel-sheet="${si}"`);
        return html.replace('class="office-excel-sheet"', `class="office-excel-sheet ${si === 0 ? 'active' : ''}"`);
      }).join('');
    }
    stage.innerHTML = `<div class="office-excel-app">
      <div class="office-excel-toolbar">
        <span class="office-excel-ref" data-excel-ref>A1</span>
        <span class="office-excel-fx">fx</span>
        <span class="office-excel-formula" data-excel-formula></span>
        <span class="office-excel-count" data-excel-count>${sheets.length} 个工作表</span>
      </div>
      <div class="office-excel-panes">${panes}</div>
      <div class="office-excel-tabs"><div class="office-excel-tab-list">${sheetTabs}</div></div>
    </div>`;
    const app = stage.querySelector('.office-excel-app');
    const panesEl = app && app.querySelector('.office-excel-panes');
    const setSheet = (idx) => {
      if (!panesEl) return;
      const tabs = app.querySelectorAll('[data-excel-tab]');
      const sheetsEl = panesEl.querySelectorAll('[data-excel-sheet]');
      tabs.forEach((t, i) => t.classList.toggle('active', i === idx));
      sheetsEl.forEach((s, i) => s.classList.toggle('active', i === idx));
      const active = panesEl.querySelector('[data-excel-sheet].active');
      if (active) {
        const first = active.querySelector('.office-excel-cell');
        if (first) first.classList.add('is-active');
        const ref = app.querySelector('[data-excel-ref]');
        const fx = app.querySelector('[data-excel-formula]');
        if (ref) ref.textContent = first ? (first.dataset.ref || 'A1') : 'A1';
        if (fx) fx.textContent = first ? (first.dataset.formula || first.textContent || '') : '';
      }
    };
    app.querySelectorAll('[data-excel-tab]').forEach((tab) => {
      tab.addEventListener('click', () => setSheet(Number(tab.dataset.excelTab) || 0));
    });
    app.querySelectorAll('.office-excel-panes').forEach((pane) => {
      pane.addEventListener('click', (e) => {
        if (pane.dataset.rangeLock === '1') { pane.dataset.rangeLock = '0'; return; }
        const cell = e.target.closest('.office-excel-cell');
        if (!cell) return;
        pane.querySelectorAll('.office-excel-cell.is-active').forEach((el) => el.classList.remove('is-active'));
        cell.classList.add('is-active');
        const ref = app.querySelector('[data-excel-ref]');
        const fx = app.querySelector('[data-excel-formula]');
        if (ref) ref.textContent = cell.dataset.ref || '';
        if (fx) fx.textContent = cell.dataset.formula || cell.textContent || '';
      });
    });
    setSheet(0);
    const foot = host.querySelector('[data-office-render-foot]');
    if (foot) foot.innerHTML = `<span>${sheets.length} 个工作表</span><span>${esc(data.file_name || '')}</span>`;
    setMeta(host, `已读取 ${sheets.length} 个工作表`);
  }

  async function hydrate(body, data, resource, baseFileUrl) {
    const kind = data && data.kind;
    if (!kind || !OFFICE_KINDS[kind]) return;
    const host = body.querySelector(`[data-office-render="${kind}"]`);
    if (!host) return;
    const url = data.url || baseFileUrl || (resource && resource.file_url) || '';
    if (!url) { errorCard(host, new Error('缺少原始文件地址'), ''); return; }
    const ext = fileExt(data, url);
    try {
      await ensureLibs(kind, ext);
      if (kind === 'docx') await renderDocx(host, data, url);
      else if (kind === 'pptx') await renderPptx(host, data, url);
      else await renderXlsx(host, data, url, ext);
    } catch (err) {
      errorCard(host, err, url);
    }
  }

  window.CollabOfficePreview = { shell, hydrate };
})();
