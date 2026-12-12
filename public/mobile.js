/* 手机端增强：把标准表格转换成携带列名的纵向卡片。
   - 2~7 列的普通列表表格才转换，复杂编辑表格保持横向滚动。
   - 通过 MutationObserver 跟随 SPA 的局部重绘。 */
(function () {
  'use strict';
  var SKIP = '.oa-table, .md-table, .tok-heat-table, .kb-table, .tool-param-table table';
  var pending = 0;

  function labelTable(table) {
    if (!(table instanceof HTMLTableElement)) return;
    if (table.dataset.mobileLabeled === '1') return;
    if (table.matches(SKIP)) return;
    var heads = Array.prototype.slice.call(table.querySelectorAll('thead th'));
    if (heads.length < 2 || heads.length > 7) return;
    var body = table.tBodies && table.tBodies[0];
    if (!body) return;
    var rows = Array.prototype.slice.call(body.rows);
    if (!rows.length) return;
    table.dataset.mobileLabeled = '1';
    table.classList.add('mobile-card-table');
    rows.forEach(function (tr) {
      Array.prototype.forEach.call(tr.children, function (cell, index) {
        if (cell.tagName !== 'TD') return;
        var text = heads[index] ? (heads[index].textContent || '').replace(/\s+/g, ' ').trim() : '';
        cell.setAttribute('data-label', text);
        if (cell.colSpan > 1) cell.setAttribute('data-mobile-full', '1');
      });
    });
  }

  function scan(root) {
    var scope = root && root.querySelectorAll ? root : document;
    if (scope.matches && scope.matches('table')) labelTable(scope);
    var tables = scope.querySelectorAll ? scope.querySelectorAll('table') : [];
    Array.prototype.forEach.call(tables, labelTable);
  }

  function schedule(root) {
    if (pending) cancelAnimationFrame(pending);
    pending = requestAnimationFrame(function () {
      pending = 0;
      scan(root || document);
    });
  }

  schedule(document);
  var observer = new MutationObserver(function (mutations) {
    for (var i = 0; i < mutations.length; i += 1) {
      var added = mutations[i].addedNodes;
      for (var j = 0; j < added.length; j += 1) {
        var node = added[j];
        if (node.nodeType === 1) {
          if (node.tagName === 'TABLE' || (node.querySelector && node.querySelector('table'))) {
            schedule(document);
            return;
          }
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('hashchange', function () { schedule(document); });
})();
