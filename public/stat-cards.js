/* 通用统计卡模块：标题 / 数值 / 补充说明，配色与图标均由调用方配置 */
(function () {
  const TONES = {
    navy: { color: '#10233f', soft: '#e9eef5' },
    blue: { color: '#2457b8', soft: '#eaf0ff' },
    amber: { color: '#a8652f', soft: '#fff3e5' },
    green: { color: '#147d60', soft: '#e8f6f0' },
    teal: { color: '#0f6b72', soft: '#e6f4f5' },
    violet: { color: '#6650b5', soft: '#f0edff' },
    slate: { color: '#4f6278', soft: '#eef3f8' },
    red: { color: '#b33a3a', soft: '#fbecec' },
  };

  const ICONS = {
    users: '<circle cx="9" cy="8" r="3.1"/><path d="M3.8 19c.4-3.3 2.3-5.1 5.2-5.1s4.8 1.8 5.2 5.1"/><path d="M15.2 5.4a2.7 2.7 0 0 1 0 5.2"/><path d="M17 13.9c2 .4 3.3 1.9 3.6 4.4"/>',
    wallet: '<rect x="3" y="6.5" width="18" height="13" rx="2.2"/><path d="M3.5 8.5V7a2 2 0 0 1 2-2h11"/><path d="M16.5 12.8h2.8v3.2h-2.8a1.6 1.6 0 0 1 0-3.2Z"/>',
    down: '<path d="M12 4v10"/><path d="m8 10 4 4 4-4"/><path d="M4.5 19.5h15"/>',
    up: '<path d="M12 20V10"/><path d="m8 14 4-4 4 4"/><path d="M4.5 4.5h15"/>',
    funds: '<path d="M3 20h18"/><path d="M5 20V9l7-4 7 4v11"/><path d="M9 20v-6h6v6"/><path d="M9 8h.01M12 8h.01M15 8h.01"/>',
    coins: '<ellipse cx="12" cy="6.5" rx="6.5" ry="2.6"/><path d="M5.5 6.5v5c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6v-5"/><path d="M5.5 11.5v5c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6v-5"/>',
    trend: '<path d="M4 16l5-5 3 3 7-7"/><path d="M15 7h4v4"/>',
    award: '<circle cx="12" cy="9" r="5"/><path d="m9 13-1 7 4-2 4 2-1-7"/>',
    stack: '<path d="m12 4 8 4-8 4-8-4 8-4Z"/><path d="m4 12 8 4 8-4"/><path d="m4 16 8 4 8-4"/>',
  };

  function iconSvg(icon) {
    if (!icon) return '';
    const raw = String(icon).trim();
    if (/^<svg[\s>]/i.test(raw)) return raw;
    const body = ICONS[raw];
    if (!body) return '';
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function resolveTone(tone) {
    if (typeof tone === 'string' && TONES[tone]) return TONES[tone];
    if (tone && typeof tone === 'object') {
      return {
        color: tone.color || tone.accent || TONES.blue.color,
        soft: tone.soft || tone.background || TONES.blue.soft,
      };
    }
    return TONES.blue;
  }

  function cardHtml(card) {
    const tone = resolveTone(card.tone);
    const icon = iconSvg(card.icon);
    return `<article class="stat-card${card.className ? ` ${card.className}` : ''}" style="--stat-tone:${tone.color};--stat-soft:${tone.soft}">
      <div class="stat-card__head">
        <span class="stat-card__title">${card.title || ''}</span>
        ${icon ? `<span class="stat-card__icon">${icon}</span>` : ''}
      </div>
      <div class="stat-card__value">${card.value == null ? '—' : card.value}</div>
      <div class="stat-card__note">${card.note || card.meta || ''}</div>
    </article>`;
  }

  function render(host, options) {
    if (!host) return;
    const opts = Array.isArray(options) ? { cards: options } : (options || {});
    const cards = Array.isArray(opts.cards) ? opts.cards : [];
    const className = opts.className ? ` ${opts.className}` : '';
    host.innerHTML = `<div class="stat-cards${className}">${cards.map(cardHtml).join('')}</div>`;
  }

  window.StatCards = { render, iconSvg, icons: ICONS, tones: TONES };
})();
