/* 团队知识库 · 按目录管理（v114）
   首页：每个一级知识库一张卡片，显示最近 4 个文件；最后一张卡片“新建知识库”。
   点进去：面包屑 + 子文件夹 + 文件，可新建下一级文件夹、上传文件（可多选、可拖拽）、移动、删除、预览。
   接口：/api/kb/libs、/api/kb/folders/:id、/api/kb/folders/:id/folders、/api/kb/folders/:id/upload、/api/kb/entries/:id/folder */
(() => {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = window.__kbLib || (window.__kbLib = { folderId: null, q: '' });
  const tip = (m, kind) => (typeof kbTip === 'function' ? kbTip(m, kind) : console.log(m));
  const ICONS = { method: '🧭', template: '🧩', asset: '🗂️', case: '🏆', review: '💡', dg: '🛡️', inbox: '🌐', book: '📘' };
  const FILE_ICON = (ext) => ({ '.pdf': '📕', '.docx': '📘', '.doc': '📘', '.xlsx': '📗', '.xls': '📗', '.csv': '📗', '.pptx': '📙', '.ppt': '📙',
    '.md': '📝', '.txt': '📝', '.png': '🖼️', '.jpg': '🖼️', '.jpeg': '🖼️', '.mp4': '🎬', '.mov': '🎬', '.mp3': '🎵', '.zip': '🗜️' }[ext] || '📄');
  const token = () => (typeof state !== 'undefined' && state && state.token) || '';
  const fileUrl = (p, download) => `/api/kb/file?path=${encodeURIComponent(p)}${download ? '&download=1' : ''}${token() ? `&token=${encodeURIComponent(token())}` : ''}`;
  const when = (iso) => {
    if (!iso) return '';
    const d = new Date(iso); const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    if (days < 1) return '今天';
    if (days < 7) return `${days}天前`;
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  };
  const size = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

  let ROOT = null;
  let CAN = { upload: false, edit: false, download: false, delete: false };

  async function render(root) {
    ROOT = root || ROOT;
    if (!ROOT) return;
    if (S.q) return renderSearch();
    if (S.folderId) return renderFolder(S.folderId);
    return renderHome();
  }

  function shell(inner, crumbs) {
    ROOT.innerHTML = `<div class="kbl">
      <div class="kbl-top">
        <div class="kbl-crumbs">${crumbs || '<h2>团队知识库</h2>'}</div>
        <label class="kbl-search"><span>🔍</span><input id="kblQ" type="search" placeholder="搜索知识库" value="${esc(S.q)}" /></label>
      </div>
      ${inner}
      <div class="kbl-viewer-mask" id="kblViewer" hidden><div class="kbl-viewer"><div class="kbl-viewer-body" id="kblViewerBody"></div></div></div>
    </div>`;
    const q = ROOT.querySelector('#kblQ');
    let t = null;
    // 中文输入法组合输入期间（拼音未上屏）不搜索，上屏后再搜，避免把拼音字母打进去
    const run = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (q.dataset.composing === '1') return;
        S.q = q.value.trim();
        render().then(() => { const n = ROOT.querySelector('#kblQ'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } });
      }, 350);
    };
    q.addEventListener('compositionstart', () => { q.dataset.composing = '1'; clearTimeout(t); });
    q.addEventListener('compositionend', () => { q.dataset.composing = ''; run(); });
    q.addEventListener('input', (e) => { if (e.isComposing || q.dataset.composing === '1') return; run(); });
    ROOT.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); S.q = ''; S.folderId = el.dataset.go || null; render(); }));
    const mask = ROOT.querySelector('#kblViewer');
    mask.addEventListener('click', (e) => { if (e.target === mask) closeViewer(); });
  }

  /* ---------------- 首页卡片 ---------------- */
  async function renderHome() {
    ROOT.innerHTML = '<div class="kbl"><div class="kbl-loading">正在加载知识库…</div></div>';
    let res;
    try { res = await api('/kb/libs'); } catch (e) { ROOT.innerHTML = `<div class="kbl"><div class="kbl-empty">${esc(e.message)}</div></div>`; return; }
    CAN = res.can || CAN;
    const cards = res.data.map((l) => `
      <article class="kbl-card c-${esc(l.color || 'blue')}" data-go="${l.id}" tabindex="0">
        <header><span class="kbl-ico">${ICONS[l.icon] || '📘'}</span><b>${esc(l.name)}</b>${l.total ? `<em>${l.total}</em>` : ''}</header>
        ${l.recent.length ? `<ul>${l.recent.map((f) => `<li data-open="${esc(f.path)}" data-ext="${esc(f.ext)}" data-title="${esc(f.title)}" title="${esc(f.title)}"><span>${esc(f.title)}</span><time>${when(f.updated_at)}</time></li>`).join('')}</ul>`
          : '<div class="kbl-card-empty">知识空空，等待创作</div>'}
      </article>`).join('');
    const add = CAN.edit ? '<article class="kbl-card kbl-card-add" id="kblNewLib" tabindex="0"><span>＋</span><b>新建知识库</b></article>' : '';
    shell(`<div class="kbl-grid">${cards}${add}</div>`);
    ROOT.querySelectorAll('.kbl-card li[data-open]').forEach((li) => li.addEventListener('click', (e) => {
      e.stopPropagation();
      openFile({ path: li.dataset.open, ext: li.dataset.ext, title: li.dataset.title });
    }));
    ROOT.querySelector('#kblNewLib')?.addEventListener('click', async () => {
      const name = (prompt('新知识库名称：', '') || '').trim();
      if (!name) return;
      try { await api('/kb/libs', { method: 'POST', body: { name } }); tip('已新建知识库'); render(); } catch (e) { tip(e.message, 'err'); }
    });
  }

  /* ---------------- 目录 ---------------- */
  async function renderFolder(id) {
    let d;
    try { d = (await api(`/kb/folders/${id}`)).data; } catch (e) { S.folderId = null; tip(e.message, 'err'); return renderHome(); }
    if (!CAN.upload && !CAN.edit) { try { CAN = (await api('/kb/libs')).can || CAN; } catch {} }
    const crumbs = `<a href="#" data-go="">团队知识库</a>${d.chain.map((c, i) => (i === d.chain.length - 1
      ? `<span>/</span><b>${esc(c.name)}</b>` : `<span>/</span><a href="#" data-go="${c.id}">${esc(c.name)}</a>`)).join('')}`;
    const folders = d.folders.map((f) => `
      <div class="kbl-row kbl-dir" data-go="${f.id}">
        <span class="kbl-row-ico">📁</span><span class="kbl-row-name">${esc(f.name)}</span>
        <span class="kbl-row-meta">${f.folders ? `${f.folders} 个文件夹 · ` : ''}${f.files} 个文件</span><span class="kbl-row-meta"></span>
        <span class="kbl-row-act">${CAN.edit && !f.is_default ? `<button type="button" data-rename="${f.id}" data-name="${esc(f.name)}" title="重命名">✎</button><button type="button" data-rmdir="${f.id}" data-name="${esc(f.name)}" title="删除空文件夹">🗑</button>` : ''}</span>
      </div>`).join('');
    const files = d.files.map((f) => `
      <div class="kbl-row kbl-file" data-id="${f.id}">
        <span class="kbl-row-ico">${FILE_ICON(f.ext)}</span><span class="kbl-row-name" title="${esc(f.title)}${esc(f.ext)}">${esc(f.title)}<small>${esc(f.ext)}</small></span>
        <span class="kbl-row-meta">${esc(f.owner_name)} · ${when(f.updated_at)}</span><span class="kbl-row-meta">${size(f.size)}</span>
        <span class="kbl-row-act">
          ${CAN.download ? `<a href="${esc(fileUrl(f.path, true))}" title="下载">⤓</a>` : ''}
          ${CAN.upload ? `<button type="button" data-move="${f.id}" title="移动到其他文件夹">⇄</button>` : ''}
          ${CAN.delete ? `<button type="button" data-del="${f.id}" data-name="${esc(f.title)}" title="删除">🗑</button>` : ''}
        </span>
      </div>`).join('');
    const empty = !d.folders.length && !d.files.length;
    shell(`
      <div class="kbl-tools">
        ${CAN.upload ? '<button class="btn sm" type="button" id="kblMkdir">＋ 新建文件夹</button><button class="btn primary sm" type="button" id="kblUpload">⤒ 上传文件</button><input id="kblFile" type="file" multiple hidden />' : ''}
        <span class="kbl-tools-note">${d.folder.description ? esc(d.folder.description) : ''}</span>
      </div>
      <div class="kbl-list" id="kblDrop">
        ${empty ? `<div class="kbl-empty">这里还没有内容${CAN.upload ? '，可以新建文件夹，或把文件拖到这里上传' : ''}</div>` : folders + files}
      </div>`, crumbs);
    const curFiles = d.files;
    ROOT.querySelectorAll('.kbl-file').forEach((row) => row.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      const f = curFiles.find((x) => x.id === row.dataset.id);
      if (f) openFile(f);
    }));
    ROOT.querySelector('#kblMkdir')?.addEventListener('click', async () => {
      const name = (prompt(`在「${d.chain.map((c) => c.name).join(' / ')}」下新建文件夹，名称：`, '') || '').trim();
      if (!name) return;
      try { await api(`/kb/folders/${id}/folders`, { method: 'POST', body: { name } }); tip('已新建文件夹'); render(); } catch (e) { tip(e.message, 'err'); }
    });
    const input = ROOT.querySelector('#kblFile');
    ROOT.querySelector('#kblUpload')?.addEventListener('click', () => input.click());
    input?.addEventListener('change', () => uploadAll(id, [...input.files]));
    const drop = ROOT.querySelector('#kblDrop');
    if (CAN.upload) {
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-drop'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('is-drop'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-drop'); uploadAll(id, [...(e.dataTransfer?.files || [])]); });
    }
    ROOT.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const name = (prompt('新名称：', b.dataset.name) || '').trim();
      if (!name || name === b.dataset.name) return;
      try { await api(`/kb/folders/${b.dataset.rename}`, { method: 'PATCH', body: { name } }); render(); } catch (err) { tip(err.message, 'err'); }
    }));
    ROOT.querySelectorAll('[data-rmdir]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!(await confirmDialog({ title: '删除文件夹', message: `确定删除「${esc(b.dataset.name)}」？只能删除空文件夹。`, okText: '删除', danger: true }))) return;
      try { await api(`/kb/folders/${b.dataset.rmdir}`, { method: 'DELETE' }); tip('已删除'); render(); } catch (err) { tip(err.message, 'err'); }
    }));
    ROOT.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const reason = (prompt(`删除「${b.dataset.name}」，请填写删除理由（文件先进回收站）：`, '') || '').trim();
      if (!reason) return;
      try { await api(`/kb/entries/${b.dataset.del}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE', body: { reason } }); tip('已移入回收站'); render(); } catch (err) { tip(err.message, 'err'); }
    }));
    ROOT.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openMove(b, b.dataset.move); }));
  }

  async function uploadAll(folderId, files) {
    if (!files.length) return;
    let ok = 0;
    for (const [i, f] of files.entries()) {
      tip(`正在上传 ${i + 1}/${files.length}：${f.name}`);
      const fd = new FormData();
      fd.append('file', f);
      try {
        const r = await fetch(`/api/kb/folders/${folderId}/upload`, { method: 'POST', headers: token() ? { authorization: `Bearer ${token()}` } : {}, body: fd });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || '上传失败');
        ok += 1;
      } catch (e) { tip(`${f.name}：${e.message}`, 'err'); }
    }
    if (ok) tip(`已上传 ${ok} 个文件`);
    render();
  }

  async function openMove(anchor, entryId) {
    document.querySelector('.kbl-move')?.remove();
    let list = [];
    try { list = (await api('/kb/folders')).data; } catch (e) { tip(e.message, 'err'); return; }
    const box = document.createElement('div');
    box.className = 'kbl-move';
    box.innerHTML = `<div class="kbl-move-head">移动到</div>${list.map((f) => `<button type="button" data-to="${f.id}" style="padding-left:${12 + f.depth * 16}px"${f.id === S.folderId ? ' disabled' : ''}>${f.depth ? '📁' : (ICONS.book)} ${esc(f.name)}</button>`).join('')}`;
    document.body.appendChild(box);
    const r = anchor.getBoundingClientRect();
    box.style.top = `${Math.min(window.innerHeight - 340, r.bottom + 4)}px`;
    box.style.left = `${Math.max(8, r.right - 280)}px`;
    const close = (e) => { if (!box.contains(e.target)) { box.remove(); document.removeEventListener('mousedown', close); } };
    setTimeout(() => document.addEventListener('mousedown', close), 0);
    box.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', async () => {
      try { await api(`/kb/entries/${entryId}/folder`, { method: 'PATCH', body: { folder_id: b.dataset.to } }); tip('已移动'); box.remove(); render(); } catch (e) { tip(e.message, 'err'); }
    }));
  }

  /* ---------------- 搜索 ---------------- */
  async function renderSearch() {
    let d = { folders: [], files: [] };
    try { d = (await api(`/kb/libs/search?q=${encodeURIComponent(S.q)}`)).data; } catch (e) { tip(e.message, 'err'); }
    const rows = [
      ...d.folders.map((f) => `<div class="kbl-row kbl-dir" data-go="${f.id}"><span class="kbl-row-ico">📁</span><span class="kbl-row-name">${esc(f.name)}</span><span class="kbl-row-meta">文件夹</span><span></span><span></span></div>`),
      ...d.files.map((f, i) => `<div class="kbl-row kbl-file" data-i="${i}"><span class="kbl-row-ico">${FILE_ICON(f.ext)}</span><span class="kbl-row-name">${esc(f.title)}<small>${esc(f.ext)}</small></span><span class="kbl-row-meta">${esc(f.folder_name)}</span><span class="kbl-row-meta">${when(f.updated_at)}</span><span></span></div>`),
    ].join('');
    shell(`<div class="kbl-list">${rows || `<div class="kbl-empty">没有找到与“${esc(S.q)}”相关的文件夹或文件</div>`}</div>`,
      `<a href="#" data-go="">团队知识库</a><span>/</span><b>搜索“${esc(S.q)}”</b>`);
    ROOT.querySelectorAll('.kbl-file[data-i]').forEach((row) => row.addEventListener('click', () => openFile(d.files[Number(row.dataset.i)])));
  }

  /* ---------------- 预览（与项目协同共用文档查看器） ---------------- */
  function closeViewer() {
    const mask = ROOT?.querySelector('#kblViewer');
    if (mask) { mask.hidden = true; mask.querySelector('#kblViewerBody').innerHTML = ''; }
  }
  function openFile(f) {
    const mask = ROOT.querySelector('#kblViewer');
    const body = mask.querySelector('#kblViewerBody');
    const ext = (f.ext || '').toLowerCase();
    mask.hidden = false;
    body.innerHTML = '';
    const title = f.title || f.path.split('/').pop();
    if (!(window.CollabDocTools && typeof window.CollabDocTools.openViewer === 'function')) {
      window.open(fileUrl(f.path), '_blank', 'noopener');
      closeViewer();
      return;
    }
    window.CollabDocTools.openViewer({
      host: body,
      title,
      subtitle: '团队知识库 · 原文预览',
      resource: { file_name: `${title}${ext}`, kb_path: f.path, file_url: fileUrl(f.path), title },
      fileUrl: fileUrl(f.path),
      sourceRef: `知识库：${f.path}`,
      quoteEnabled: false,
      readOnly: true,
      showDownload: CAN.download,
      showPrint: CAN.download,
      onClose: closeViewer,
      load: async () => {
        const data = (await api(`/kb/preview?path=${encodeURIComponent(f.path)}`)).data || {};
        if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp'].includes(ext)) return { ...data, kind: 'image', url: fileUrl(f.path) };
        if (ext === '.pdf') return { ...data, kind: 'pdf', pages: [] };
        return data;
      },
    });
  }

  window.renderKbLibs = (root) => render(root);
})();
