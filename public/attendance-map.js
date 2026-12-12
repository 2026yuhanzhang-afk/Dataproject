/* 考勤地图：Leaflet + 高德标准地图（路网）瓦片 */
(function () {
  const CENTERS = [
    { key: 'shanghai', name: '上海SK大厦', address: '上海市浦东新区友诚路149号', lat: 31.170482, lng: 121.474359 },
    { key: 'guangzhou', name: '广州保利国际广场', address: '广州市海珠区阅江中路688号', lat: 23.102766, lng: 113.372400 },
  ];
  const TILE_URL = 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}';
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const distance = (a, b, c, d) => {
    const R = 6371000, rad = (x) => (x * Math.PI) / 180;
    const dLat = rad(c - a), dLng = rad(d - b);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(h)));
  };

  function fallback(el, msg) {
    el.innerHTML = `<div class="att-map-fallback"><b>地图组件未加载</b><span>${esc(msg || '请刷新页面后重试')}</span></div>`;
  }

  function baseMap(el, center, zoom) {
    if (!window.L) { fallback(el); return null; }
    const map = L.map(el, { zoomControl: false, attributionControl: true, preferCanvas: true, minZoom: 10, maxZoom: 18 })
      .setView([center.lat, center.lng], zoom || 16);
    L.tileLayer(TILE_URL, { subdomains: '1234', maxZoom: 18, attribution: '© 高德地图' }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', metric: true, imperial: false, maxWidth: 90 }).addTo(map);
    setTimeout(() => map.invalidateSize(), 80);
    return map;
  }

  const centerPin = () => L.divIcon({
    className: 'att-map-pin-wrap',
    html: '<div class="att-map-pin"><i></i></div>',
    iconSize: [30, 38],
    iconAnchor: [15, 34],
  });
  const userPin = () => L.divIcon({
    className: 'att-user-pin-wrap',
    html: '<div class="att-user-pin"><i></i></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });

  function createRuleMap(el, opts = {}) {
    const start = opts.center || CENTERS[0];
    el.innerHTML = '';
    const map = baseMap(el, start, opts.zoom || 16);
    if (!map) return null;
    const editable = opts.editable !== false;
    let state = {
      lat: num(start.lat, CENTERS[0].lat),
      lng: num(start.lng, CENTERS[0].lng),
      radius: num(opts.radius, 500),
      name: start.name || '打卡中心',
      address: start.address || '',
    };
    const circle = L.circle([state.lat, state.lng], {
      radius: state.radius, color: '#2f6fed', weight: 1.5, opacity: 0.85,
      fillColor: '#6d9df5', fillOpacity: 0.15,
    }).addTo(map);
    const marker = L.marker([state.lat, state.lng], { icon: centerPin(), draggable: editable }).addTo(map);
    const tip = L.tooltip({ permanent: true, direction: 'top', offset: [0, -30], className: 'att-map-tip' }).setContent('');
    marker.bindTooltip(tip);
    const refreshTip = () => {
      const name = state.name || '打卡中心';
      marker.setTooltipContent(`<b>${esc(name)}</b><span>${esc(state.address || '')}</span><em>${state.radius} 米</em>`);
    };
    const sync = (fromMap) => {
      circle.setLatLng([state.lat, state.lng]).setRadius(state.radius);
      marker.setLatLng([state.lat, state.lng]);
      refreshTip();
      if (fromMap && typeof opts.onChange === 'function') opts.onChange({ lat: state.lat, lng: state.lng, radius: state.radius, name: state.name, address: state.address });
    };
    if (editable) {
      map.on('click', (e) => {
        state.lat = Number(e.latlng.lat.toFixed(6));
        state.lng = Number(e.latlng.lng.toFixed(6));
        sync(true);
      });
      marker.on('drag', () => {
        const p = marker.getLatLng();
        state.lat = Number(p.lat.toFixed(6));
        state.lng = Number(p.lng.toFixed(6));
        circle.setLatLng([state.lat, state.lng]);
      });
      marker.on('dragend', () => sync(true));
    }
    refreshTip();
    const ctx = {
      map,
      setCenter(next = {}) {
        state = { ...state, ...next };
        state.lat = num(state.lat, state.lat);
        state.lng = num(state.lng, state.lng);
        state.radius = num(state.radius, state.radius);
        sync(false);
        map.setView([state.lat, state.lng], Math.max(map.getZoom(), 16));
      },
      setRadius(r) { state.radius = num(r, state.radius); sync(false); },
      setLabel(name, address) { state.name = name || '打卡中心'; state.address = address || ''; refreshTip(); },
      fit() {
        const b = circle.getBounds();
        if (b.isValid()) map.fitBounds(b, { padding: [28, 28], maxZoom: 17 });
      },
      destroy() { try { map.remove(); } catch {} },
    };
    ctx.fit();
    return ctx;
  }

  function createViewMap(el, opts = {}) {
    const rules = Array.isArray(opts.rules) ? opts.rules : [];
    el.innerHTML = '';
    const first = rules[0] ? { lat: num(rules[0].center_lat, CENTERS[0].lat), lng: num(rules[0].center_lng, CENTERS[0].lng) } : CENTERS[0];
    const map = baseMap(el, first, 16);
    if (!map) return null;
    const groups = [];
    for (const r of rules) {
      const lat = num(r.center_lat, first.lat), lng = num(r.center_lng, first.lng), rad = num(r.radius_meters, 500);
      let g = groups.find((x) => Math.abs(x.lat - lat) < 0.00001 && Math.abs(x.lng - lng) < 0.00001 && x.radius === rad);
      if (!g) {
        g = { lat, lng, radius: rad, types: [], rules: [] };
        groups.push(g);
      }
      g.types.push(r.punch_type);
      g.rules.push(r);
    }
    const layers = [];
    const markers = [];
    for (const g of groups) {
      const both = g.types.includes('check_in') && g.types.includes('check_out');
      const isIn = g.types.includes('check_in') && !both;
      const color = both ? '#2f6fed' : isIn ? '#2f6fed' : '#0f9f6e';
      const fill = both ? '#6d9df5' : isIn ? '#6d9df5' : '#48c99c';
      const circle = L.circle([g.lat, g.lng], {
        radius: g.radius, color, weight: 2, opacity: 0.9, fillColor: fill, fillOpacity: 0.14,
      }).addTo(map);
      layers.push(circle);
      const item = g.rules[0] || {};
      const label = `${esc(item.center_name || item.name || '打卡中心')}<em>${both ? '上班 / 下班' : isIn ? '上班' : '下班'} · ${g.radius} 米</em>`;
      const mk = L.marker([g.lat, g.lng], { icon: centerPin() }).addTo(map);
      mk.bindTooltip(L.tooltip({ permanent: true, direction: 'top', offset: [0, -30], className: 'att-map-tip' }).setContent(label));
      markers.push(mk);
    }
    let user = null, accuracy = null, line = null;
    const ctx = {
      map,
      setUser(lat, lng, acc) {
        const p = [num(lat), num(lng)];
        if (!p[0] || !p[1]) return;
        if (!user) {
          user = L.marker(p, { icon: userPin(), zIndexOffset: 900 }).addTo(map);
          user.bindTooltip(L.tooltip({ direction: 'top', offset: [0, -12], className: 'att-map-tip' }).setContent('我的位置'));
          accuracy = L.circle(p, { radius: Math.max(8, num(acc, 0)), color: '#2563eb', weight: 1, opacity: 0.45, fillColor: '#93b4ff', fillOpacity: 0.10 }).addTo(map);
        } else {
          user.setLatLng(p);
          accuracy.setLatLng(p).setRadius(Math.max(8, num(acc, 0)));
        }
        let nearest = null;
        for (const g of groups) {
          const d = distance(p[0], p[1], g.lat, g.lng);
          if (!nearest || d < nearest.d) nearest = { g, d };
        }
        if (nearest && (!line)) {
          line = L.polyline([p, [nearest.g.lat, nearest.g.lng]], { color: '#7c93b8', weight: 1, opacity: 0.65, dashArray: '5 5' }).addTo(map);
        } else if (nearest && line) {
          line.setLatLngs([p, [nearest.g.lat, nearest.g.lng]]);
        }
        if (typeof opts.onUserChange === 'function') opts.onUserChange({ lat: p[0], lng: p[1], nearest });
        ctx.fit();
      },
      fit() {
        const pts = layers.map((c) => c.getBounds());
        if (user) pts.push(L.latLngBounds(user.getLatLng(), user.getLatLng()));
        const bounds = pts.reduce((a, b) => (a ? a.extend(b) : b), null);
        if (bounds && bounds.isValid()) map.fitBounds(bounds, { padding: [26, 32], maxZoom: 17 });
      },
      destroy() { try { map.remove(); } catch {} },
    };
    ctx.fit();
    return ctx;
  }

  window.AttendanceMap = { centers: CENTERS, createRuleMap, createViewMap, distance };
})();
