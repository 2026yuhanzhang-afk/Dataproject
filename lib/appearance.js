const DEFAULT_TABLE_ELEMENTS = {
  title: { size: 14, color: '#17233a', bold: true, align: 'left' },
  header: { size: 10, color: '#55637a', bold: false, align: 'left' },
  control: { size: 12, color: '#1c2430', bold: false, align: 'left' },
  text: { size: 12, color: '#1c2430', bold: false, align: 'left' },
  text_upper: { size: 12, color: '#243a57', bold: true, align: 'left' },
  text_lower: { size: 10, color: '#8b98a9', bold: false, align: 'left' },
  amount: { size: 12, color: '#111827', bold: true, align: 'right' },
  number: { size: 12, color: '#1c2430', bold: false, align: 'right' },
  percent: { size: 12, color: '#1c2430', bold: false, align: 'right' },
  unit: { size: 10, color: '#8b98a9', bold: false, align: 'left' },
  avatar: { size: 24, color: '#ffffff', bold: false, align: 'center' },
  tag: { size: 10, color: '#3d648c', bold: false, align: 'center' },
};

const THEME_PRESETS = ['ocean', 'jade', 'ink', 'amber', 'plum'];
const DOC_ICON_STYLES = ['color', 'line'];
const FOLDER_STYLES = ['filled', 'outline'];
const ALIGNS = ['left', 'center', 'right'];
const ACTION_STYLES = ['solid', 'tint', 'outline', 'ghost'];
const ACTION_ICON_SETS = ['line', 'duotone', 'solid', 'soft'];
const NEGATIVE_FORMATS = ['sign_same', 'minus_red', 'paren_same', 'paren_red'];
const PERCENT_SCALES = ['pct', 'ratio'];
const PERCENT_DISPLAYS = ['number', 'bar'];
const DOC_ICON_SETS = ['classic', 'outline', 'tile', 'duotone', 'mono', 'letter', 'pureicon'];
const FOLDER_ICON_SETS = ['classic', 'outline', 'round', 'duotone'];

const ACTION_COLORS = {
  detail: '#2459b6',
  copy: '#0f8f8a',
  edit: '#1f8a5b',
  quote: '#2f73e8',
  disable: '#d97706',
  enable: '#1f8a5b',
  delete: '#d92d20',
  approve: '#1f8a5b',
  reject: '#d92d20',
  withdraw: '#b45309',
  reset: '#64748b',
  run: '#0f8f8a',
  invoice: '#b45309',
  book: '#0f766e',
};

const ACTION_CATEGORY_KEYS = ['detail', 'copy', 'edit', 'invoice', 'book', 'quote', 'disable', 'enable', 'delete', 'approve', 'reject', 'withdraw', 'reset', 'run'];
const ACTION_PATTERN_SETS = {
  detail: ['detail-info', 'detail-file', 'detail-letter', 'detail-eye', 'detail-open', 'detail-han'],
  copy: ['copy-clipboard', 'copy-pages', 'copy-document', 'copy-lines', 'copy-han'],
  edit: ['edit-pencil', 'edit-square', 'edit-sliders', 'edit-copy', 'edit-han'],
  invoice: ['invoice-receipt', 'invoice-file', 'invoice-yuan', 'invoice-stamp', 'invoice-han'],
  book: ['book-ticket', 'book-plane', 'book-train', 'book-hotel', 'book-han'],
  quote: ['quote-bubble', 'chat-bubble-dots', 'copy-lines', 'quote-han'],
  disable: ['disable-ban', 'disable-pause', 'disable-lock', 'disable-power', 'disable-han'],
  enable: ['enable-play', 'enable-check-circle', 'enable-unlock', 'enable-power', 'enable-han'],
  delete: ['delete-trash', 'delete-x-circle', 'delete-eraser', 'delete-minus-circle', 'delete-han'],
  approve: ['approve-check', 'approve-check-circle', 'approve-thumb', 'approve-stamp', 'approve-han'],
  reject: ['reject-x', 'reject-x-circle', 'reject-thumb-down', 'reject-undo', 'reject-han'],
  withdraw: ['withdraw-undo', 'withdraw-return', 'withdraw-circle', 'withdraw-han'],
  reset: ['reset-circular', 'reset-rotate', 'reset-undo', 'reset-han'],
  run: ['run-play', 'run-circle', 'run-bolt', 'run-han'],
};
const ACTION_PATTERN_LEGACY = { info: 'detail-info', edit: 'edit-pencil', ban: 'disable-ban', play: 'enable-play', delete: 'delete-trash', check: 'approve-check', close: 'reject-x' };
const BG_TONES = ['none', 'soft', 'mid', 'deep'];
const BORDER_TONES = ['none', 'soft', 'mid', 'deep'];
const FG_TONES = ['auto', 'soft', 'mid', 'deep', 'white'];
const ACTION_HOVERS = ['darken', 'lift', 'scale', 'none'];
const ACTION_CLICKS = ['press', 'scale', 'none'];
const ACTION_PATTERN_DEFAULTS = { detail: 'detail-info', copy: 'copy-pages', edit: 'edit-pencil', invoice: 'invoice-receipt', book: 'book-ticket', quote: 'quote-bubble', disable: 'disable-ban', enable: 'enable-play', delete: 'delete-trash', approve: 'approve-check', reject: 'reject-x', withdraw: 'withdraw-undo', reset: 'reset-circular', run: 'run-play' };
const ACTION_BG_TONE_DEFAULTS = { detail: 'deep', copy: 'deep', edit: 'deep', invoice: 'deep', book: 'deep', quote: 'deep', disable: 'deep', enable: 'deep', delete: 'deep', approve: 'deep', reject: 'deep', withdraw: 'deep', reset: 'deep', run: 'deep' };
const ACTION_BORDER_TONE_DEFAULTS = { detail: 'deep', copy: 'deep', edit: 'deep', invoice: 'deep', book: 'deep', quote: 'deep', disable: 'deep', enable: 'deep', delete: 'deep', approve: 'deep', reject: 'deep', withdraw: 'deep', reset: 'deep', run: 'deep' };
const ACTION_FG_TONE_DEFAULTS = { detail: 'white', copy: 'white', edit: 'white', invoice: 'white', book: 'white', quote: 'white', disable: 'white', enable: 'white', delete: 'white', approve: 'white', reject: 'white', withdraw: 'white', reset: 'white', run: 'white' };
const ACTION_SIZE_DEFAULTS = { detail: 24, copy: 24, edit: 24, invoice: 24, book: 24, quote: 24, disable: 24, enable: 24, delete: 24, approve: 24, reject: 24, withdraw: 24, reset: 24, run: 24 };
const ACTION_RADIUS_DEFAULTS = { detail: 7, copy: 7, edit: 7, invoice: 7, book: 7, quote: 7, disable: 7, enable: 7, delete: 7, approve: 7, reject: 7, withdraw: 7, reset: 7, run: 7 };

const GLOBAL_ACTION_COLORS = {
  edit: '#1f8a5b',
  save: '#2459b6',
  settings: '#64748b',
  download: '#0f8f8a',
  upload: '#2f73e8',
  attach: '#64748b',
  delete: '#d92d20',
  archive: '#64748b',
  history: '#64748b',
  add: '#1f8a5b',
  zoomOut: '#64748b',
  chat: '#2459b6',
  collab: '#0f8f8a',
  copy: '#0f8f8a',
  quote: '#2f73e8',
  search: '#64748b',
  shot: '#7c3aed',
  focus: '#0f8f8a',
  print: '#64748b',
  back: '#64748b',
  send: '#f97316',
  close: '#d92d20',
  cancel: '#64748b',
  exit: '#d92d20',
  refresh: '#d97706',
  progress: '#1f6fe5',
  terminate: '#d92d20',
  vote: '#0f8f8a',
  submit: '#2459b6',
  approve: '#1f8a5b',
  reject: '#d92d20',
  run: '#0f8f8a',
  simulate: '#7c3aed',
};

const GLOBAL_ACTION_CATEGORY_KEYS = ['edit', 'save', 'settings', 'download', 'upload', 'attach', 'delete', 'archive', 'history', 'add', 'zoomOut', 'chat', 'collab', 'copy', 'quote', 'search', 'shot', 'focus', 'print', 'back', 'send', 'close', 'cancel', 'exit', 'refresh', 'progress', 'terminate', 'vote', 'submit', 'approve', 'reject', 'run', 'simulate'];
const GLOBAL_ACTION_PATTERN_SETS = {
  edit: ['edit-pencil', 'edit-square', 'edit-sliders', 'edit-han'],
  save: ['save-floppy', 'save-check', 'save-arrow', 'save-han'],
  settings: ['settings-gear', 'settings-sliders', 'settings-han'],
  download: ['download-line', 'download-tray', 'download-file', 'download-han'],
  upload: ['upload-line', 'upload-tray', 'upload-cloud', 'upload-han'],
  attach: ['attach-clip', 'attach-cloud', 'attach-tray', 'attach-han'],
  delete: ['delete-trash', 'delete-x-circle', 'delete-eraser', 'delete-han'],
  archive: ['archive-box', 'archive-tray', 'archive-folder', 'archive-han'],
  history: ['history-clock', 'history-arrow', 'history-list', 'history-han'],
  add: ['add-plus', 'add-circle', 'add-square', 'add-han'],
  zoomOut: ['zoom-minus', 'zoom-minus-circle', 'zoom-minus-square', 'zoom-minus-han'],
  chat: ['chat-bubble-plus', 'chat-bubble-dots', 'chat-square-plus', 'chat-han'],
  collab: ['collab-link', 'collab-nodes', 'collab-people', 'collab-han'],
  copy: ['copy-pages', 'copy-clipboard', 'copy-document', 'copy-han'],
  quote: ['quote-bubble', 'chat-bubble-dots', 'copy-lines', 'quote-han'],
  search: ['search-magnifier', 'search-circle', 'search-scan', 'search-han'],
  shot: ['shot-frame', 'shot-camera', 'shot-crop', 'shot-han'],
  focus: ['focus-expand', 'focus-maximize', 'focus-eye', 'focus-han'],
  print: ['print-printer', 'print-paper', 'print-output', 'print-han'],
  back: ['back-arrow', 'back-return', 'back-han'],
  send: ['send-plane', 'send-arrow', 'send-paper', 'send-han'],
  close: ['reject-x', 'reject-x-circle', 'reject-undo', 'reject-han'],
  cancel: ['reject-x', 'reject-x-circle', 'reject-undo', 'cancel-han'],
  exit: ['exit-door', 'exit-arrow', 'exit-han'],
  refresh: ['refresh-arrows', 'refresh-rotate', 'refresh-sync', 'refresh-han'],
  progress: ['progress-arrow', 'progress-flag', 'progress-rocket', 'progress-han'],
  terminate: ['terminate-stop', 'terminate-ban', 'terminate-octagon', 'terminate-han'],
  vote: ['vote-ballot', 'vote-bars', 'vote-hand', 'vote-han'],
  submit: ['submit-tray', 'submit-doc', 'submit-arrow', 'submit-han'],
  approve: ['approve-check', 'approve-check-circle', 'approve-stamp', 'approve-han'],
  reject: ['reject-x', 'reject-x-circle', 'reject-undo', 'reject-han'],
  run: ['run-play', 'run-circle', 'run-bolt', 'run-han'],
  simulate: ['simulate-flask', 'simulate-play', 'simulate-han'],
};
const GLOBAL_ACTION_PATTERN_DEFAULTS = {
  edit: 'edit-pencil',
  save: 'save-floppy',
  settings: 'settings-gear',
  download: 'download-line',
  upload: 'upload-line',
  attach: 'attach-clip',
  delete: 'delete-trash',
  archive: 'archive-box',
  history: 'history-clock',
  add: 'add-plus',
  zoomOut: 'zoom-minus',
  chat: 'chat-bubble-plus',
  collab: 'collab-nodes',
  copy: 'copy-pages',
  quote: 'quote-bubble',
  search: 'search-magnifier',
  shot: 'shot-camera',
  focus: 'focus-expand',
  print: 'print-printer',
  back: 'back-arrow',
  send: 'send-plane',
  close: 'reject-x',
  cancel: 'reject-x',
  exit: 'exit-door',
  refresh: 'refresh-arrows',
  progress: 'progress-arrow',
  terminate: 'terminate-stop',
  vote: 'vote-ballot',
  submit: 'submit-tray',
  approve: 'approve-check',
  reject: 'reject-x',
  run: 'run-play',
  simulate: 'simulate-flask',
};

const DOC_ACTION_CATEGORY_KEYS = ['more', 'quote', 'kb_view', 'download', 'print', 'unmatch', 'archive_kb', 'archive_project', 'delete'];
const DOC_ACTION_PATTERN_SETS = {
  more: ['doc-more-dots', 'doc-more-bars', 'doc-more-han'],
  quote: ['doc-quote-mark', 'quote-bubble', 'quote-han'],
  kb_view: ['detail-file', 'detail-eye', 'detail-open', 'doc-view-han'],
  download: ['download-line', 'download-tray', 'download-file', 'download-han'],
  print: ['print-printer', 'print-paper', 'print-output', 'print-han'],
  unmatch: ['doc-unlink', 'delete-minus-circle', 'reject-x-circle', 'doc-unlink-han'],
  archive_kb: ['archive-box', 'archive-tray', 'archive-folder', 'archive-han'],
  archive_project: ['archive-folder', 'archive-box', 'archive-tray', 'doc-project-han'],
  delete: ['delete-trash', 'delete-x-circle', 'delete-eraser', 'delete-han'],
};
const DOC_ACTION_PATTERN_DEFAULTS = {
  more: 'doc-more-dots',
  quote: 'doc-quote-mark',
  kb_view: 'detail-file',
  download: 'download-line',
  print: 'print-printer',
  unmatch: 'doc-unlink',
  archive_kb: 'archive-box',
  archive_project: 'archive-folder',
  delete: 'delete-trash',
};
const NAV_ICON_SETS = ['line', 'outline', 'geometric', 'glyph'];
const NAV_ICON_LEGACY_SETS = ['plain', 'soft', 'solid'];
const GLOBAL_ACTION_BG_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 'deep']));
const GLOBAL_ACTION_BORDER_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 'deep']));
const GLOBAL_ACTION_FG_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 'white']));
const GLOBAL_ACTION_SIZE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 30]));
const GLOBAL_ACTION_RADIUS_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 8]));
const GLOBAL_ACTION_HOVER_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 'darken']));
const GLOBAL_ACTION_CLICK_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORY_KEYS.map((key) => [key, 'press']));
const ACTION_HOVER_DEFAULTS = Object.fromEntries(ACTION_CATEGORY_KEYS.map((key) => [key, 'darken']));
const ACTION_CLICK_DEFAULTS = Object.fromEntries(ACTION_CATEGORY_KEYS.map((key) => [key, 'press']));
const ACTION_GAP_DEFAULTS = Object.fromEntries(ACTION_CATEGORY_KEYS.map((key) => [key, 6]));


const DEFAULTS = {
  logo_size: 30,
  logo_radius: 8,
  logo_font: 10.5,
  filter_width: 117,
  filter_font: 12,
  search_width: 148,
  search_font: 12,
  table_primary: 12,
  table_secondary: 10,
  table_tag: 10,
  table_header: 10,
  progress_width: 30,
  progress_height: 6,
  progress_decimals: 1,
  table_cell_pad: 9,
  table_head_pad: 9,
  table_radius: 8,
  control_height: 34,
  card_pad: 14,
  system_logo: '/brand-icon-qt.png?v=1',
  system_name: '乔天数据治理平台',
  theme_preset: 'ocean',
  hide_win_frame: false,
  graph_autoplay_seconds: 10,
  doc_icon_style: 'color',
  doc_icon_set: 'classic',
  doc_folder_set: 'classic',
  doc_icon_size: 16,
  doc_icon_radius: 6,
  doc_icon_color: '#60708a',
  doc_show_ext: true,
  doc_folder_style: 'filled',
  nav_icon_set: 'soft',
  nav_primary_icon_set: 'line',
  nav_secondary_icon_set: 'line',
  nav_primary_icon_size: 18,
  nav_secondary_icon_size: 16,
  action_style: 'solid',
  action_icon_set: 'line',
  action_size: 24,
  action_radius: 7,
  action_gap: 6,
  action_bg_tone: 'deep',
  action_border_tone: 'deep',
  action_fg_tone: 'white',
  action_colors: ACTION_COLORS,
  action_patterns: ACTION_PATTERN_DEFAULTS,
  action_bg_tones: ACTION_BG_TONE_DEFAULTS,
  action_border_tones: ACTION_BORDER_TONE_DEFAULTS,
  action_fg_tones: ACTION_FG_TONE_DEFAULTS,
  action_sizes: ACTION_SIZE_DEFAULTS,
  action_radii: ACTION_RADIUS_DEFAULTS,
  global_action_colors: GLOBAL_ACTION_COLORS,
  global_action_patterns: GLOBAL_ACTION_PATTERN_DEFAULTS,
  global_action_bg_tones: GLOBAL_ACTION_BG_TONE_DEFAULTS,
  global_action_border_tones: GLOBAL_ACTION_BORDER_TONE_DEFAULTS,
  global_action_fg_tones: GLOBAL_ACTION_FG_TONE_DEFAULTS,
  global_action_sizes: GLOBAL_ACTION_SIZE_DEFAULTS,
  global_action_radii: GLOBAL_ACTION_RADIUS_DEFAULTS,
  global_action_hovers: GLOBAL_ACTION_HOVER_DEFAULTS,
  global_action_clicks: GLOBAL_ACTION_CLICK_DEFAULTS,
  action_hovers: ACTION_HOVER_DEFAULTS,
  action_clicks: ACTION_CLICK_DEFAULTS,
  action_gaps: ACTION_GAP_DEFAULTS,
  action_hover: 'darken',
  action_click: 'press',
  percent_decimals: 1,
  percent_space: false,
  percent_scale: 'pct',
  percent_display: 'number',
  amount_negative: 'minus_red',
  number_negative: 'sign_same',
  progress_show_value: true,
  progress_radius: 999,
  progress_track: '#e9eef5',
  progress_fill: '#2f8578',
  assistant_accent: '#e8532f',
  assistant_bg: '#f3f5f9',
  assistant_surface: '#ffffff',
  assistant_font_size: 13,
  assistant_title_size: 16,
  workbench_bubble_me: '#e8532f',
  workbench_bubble_other: '#ffffff',
  workbench_bubble_agent: '#f7f5ff',
  workbench_bubble_radius: 11,
  workbench_chip_file: '#eef4fc',
  workbench_chip_selection: '#fff8ea',
  doc_action_patterns: DOC_ACTION_PATTERN_DEFAULTS,
  table_elements: DEFAULT_TABLE_ELEMENTS,
  amount_decimals: 2,
  amount_grouping: true,
  number_decimals: 0,
  number_grouping: true,
};

const LIMITS = {
  logo_size: [24, 44],
  logo_radius: [4, 14],
  logo_font: [8, 14],
  filter_width: [90, 180],
  filter_font: [10, 14],
  search_width: [120, 260],
  search_font: [10, 14],
  table_primary: [11, 14],
  table_secondary: [9, 12],
  table_tag: [9, 12],
  table_header: [9, 14],
  progress_width: [4, 160],
  progress_height: [1, 10],
  progress_decimals: [0, 2],
  progress_radius: [0, 999],
  action_size: [18, 36],
  action_radius: [0, 14],
  action_gap: [2, 14],
  percent_decimals: [0, 3],
  table_cell_pad: [4, 16],
  table_head_pad: [4, 16],
  table_radius: [0, 14],
  control_height: [28, 42],
  card_pad: [8, 24],
  doc_icon_size: [12, 28],
  doc_icon_radius: [0, 12],
  nav_primary_icon_size: [14, 26],
  nav_secondary_icon_size: [12, 24],
  assistant_font_size: [12, 16],
  assistant_title_size: [15, 22],
  workbench_bubble_radius: [0, 24],
  graph_autoplay_seconds: [3, 60],
  amount_decimals: [0, 4],
  number_decimals: [0, 4],
};

const HEX = /^#[0-9a-f]{6}$/i;
const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const hex = (value, fallback) => (HEX.test(String(value || '')) ? String(value).toLowerCase() : fallback);

function normalizeElements(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, def] of Object.entries(DEFAULT_TABLE_ELEMENTS)) {
    const row = src[key] && typeof src[key] === 'object' ? src[key] : {};
    const sizeLimit = key === 'avatar' ? [16, 64] : [8, 28];
    const size = Number(row.size);
    const bold = row.bold;
    out[key] = {
      size: Number.isFinite(size) ? Math.min(sizeLimit[1], Math.max(sizeLimit[0], size)) : def.size,
      color: hex(row.color, def.color),
      bold: typeof bold === 'boolean' ? bold : def.bold,
      align: pick(row.align, ALIGNS, def.align),
    };
  }
  return out;
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    if (key === 'table_elements' || key === 'action_colors' || key === 'action_patterns' || key === 'action_bg_tones' || key === 'action_border_tones' || key === 'action_fg_tones' || key === 'action_sizes' || key === 'action_radii' || key === 'action_hovers' || key === 'action_clicks' || key === 'action_gaps' || key === 'global_action_colors' || key === 'global_action_patterns' || key === 'global_action_bg_tones' || key === 'global_action_border_tones' || key === 'global_action_fg_tones' || key === 'global_action_sizes' || key === 'global_action_radii' || key === 'global_action_hovers' || key === 'global_action_clicks' || key === 'doc_action_patterns') continue;
    if (typeof fallback === 'string') {
      if (key === 'system_logo') {
        const v = String(src[key] || '').trim();
        out[key] = v && v.length <= 600 ? v : fallback;
      } else if (key === 'system_name') {
        const v = String(src[key] || '').trim();
        out[key] = v ? v.slice(0, 40) : fallback;
      } else if (key === 'theme_preset') {
        out[key] = pick(src[key], THEME_PRESETS, fallback);
      } else if (key === 'doc_icon_style') {
        out[key] = pick(src[key], DOC_ICON_STYLES, fallback);
      } else if (key === 'doc_folder_style') {
        out[key] = pick(src[key], FOLDER_STYLES, fallback);
      } else if (key === 'doc_icon_set') {
        out[key] = pick(src[key], DOC_ICON_SETS, fallback);
      } else if (key === 'doc_folder_set') {
        out[key] = pick(src[key], FOLDER_ICON_SETS, fallback);
      } else if (key === 'nav_icon_set') {
        out[key] = pick(src[key], [...NAV_ICON_SETS, ...NAV_ICON_LEGACY_SETS], fallback);
      } else if (key === 'nav_primary_icon_set' || key === 'nav_secondary_icon_set') {
        out[key] = pick(src[key], NAV_ICON_SETS, fallback);
      } else if (key === 'action_style') {
        out[key] = pick(src[key], ACTION_STYLES, fallback);
      } else if (key === 'action_icon_set') {
        out[key] = pick(src[key], ACTION_ICON_SETS, fallback);
      } else if (key === 'action_hover') {
        out[key] = pick(src[key], ACTION_HOVERS, fallback);
      } else if (key === 'action_click') {
        out[key] = pick(src[key], ACTION_CLICKS, fallback);
      } else if (key === 'action_bg_tone') {
        out[key] = pick(src[key], BG_TONES, fallback);
      } else if (key === 'action_border_tone') {
        out[key] = pick(src[key], BORDER_TONES, fallback);
      } else if (key === 'action_fg_tone') {
        out[key] = pick(src[key], FG_TONES, fallback);
      } else if (key === 'percent_scale') {
        out[key] = pick(src[key], PERCENT_SCALES, fallback);
      } else if (key === 'percent_display') {
        out[key] = pick(src[key], PERCENT_DISPLAYS, fallback);
      } else if (key === 'amount_negative' || key === 'number_negative') {
        out[key] = pick(src[key], NEGATIVE_FORMATS, fallback);
      } else if (key === 'workbench_bubble_me') {
      out[key] = hex(src[key], out.assistant_accent || fallback);
    } else if (['doc_icon_color', 'assistant_accent', 'assistant_bg', 'assistant_surface', 'workbench_bubble_other', 'workbench_bubble_agent', 'workbench_chip_file', 'workbench_chip_selection', 'progress_track', 'progress_fill'].includes(key)) {
        out[key] = hex(src[key], fallback);
      } else {
        out[key] = fallback;
      }
      continue;
    }
    if (typeof fallback === 'boolean') {
      out[key] = typeof src[key] === 'boolean' ? src[key] : fallback;
      continue;
    }
    const [min, max] = LIMITS[key];
    const n = Number(src[key]);
    out[key] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
    if (key === 'progress_decimals' || key === 'amount_decimals' || key === 'number_decimals') out[key] = Math.round(out[key]);
  }
  out.table_elements = normalizeElements(src.table_elements);
  const legacyBg = src.action_bg_tones && typeof src.action_bg_tones === 'object' ? src.action_bg_tones.detail : '';
  const legacyBorder = src.action_border_tones && typeof src.action_border_tones === 'object' ? src.action_border_tones.detail : '';
  const legacyFg = src.action_fg_tones && typeof src.action_fg_tones === 'object' ? src.action_fg_tones.detail : '';
  if (!src.action_bg_tone) out.action_bg_tone = pick(legacyBg, BG_TONES, out.action_bg_tone);
  if (!src.action_border_tone) out.action_border_tone = pick(legacyBorder, BORDER_TONES, out.action_border_tone);
  if (!src.action_fg_tone) out.action_fg_tone = pick(legacyFg, FG_TONES, out.action_fg_tone);
  out.action_colors = {};
  const colorSrc = src.action_colors && typeof src.action_colors === 'object' ? src.action_colors : {};
  for (const [key, fallback] of Object.entries(ACTION_COLORS)) out.action_colors[key] = hex(colorSrc[key], fallback);

  out.action_patterns = {};
  out.action_bg_tones = {};
  out.action_border_tones = {};
  out.action_fg_tones = {};
  out.action_sizes = {};
  out.action_radii = {};
  out.action_hovers = {};
  out.action_clicks = {};
  out.action_gaps = {};
  const patterns = src.action_patterns && typeof src.action_patterns === 'object' ? src.action_patterns : {};
  const bgTones = src.action_bg_tones && typeof src.action_bg_tones === 'object' ? src.action_bg_tones : {};
  const borderTones = src.action_border_tones && typeof src.action_border_tones === 'object' ? src.action_border_tones : {};
  const fgTones = src.action_fg_tones && typeof src.action_fg_tones === 'object' ? src.action_fg_tones : {};
  const sizes = src.action_sizes && typeof src.action_sizes === 'object' ? src.action_sizes : {};
  const radii = src.action_radii && typeof src.action_radii === 'object' ? src.action_radii : {};
  const hoverMap = src.action_hovers && typeof src.action_hovers === 'object' ? src.action_hovers : {};
  const clickMap = src.action_clicks && typeof src.action_clicks === 'object' ? src.action_clicks : {};
  const gapMap = src.action_gaps && typeof src.action_gaps === 'object' ? src.action_gaps : {};
  for (const key of ACTION_CATEGORY_KEYS) {
    const pattern = ACTION_PATTERN_LEGACY[patterns[key]] || patterns[key];
    out.action_patterns[key] = pick(pattern, ACTION_PATTERN_SETS[key], ACTION_PATTERN_DEFAULTS[key]);
    out.action_bg_tones[key] = pick(bgTones[key], BG_TONES, out.action_bg_tone);
    out.action_border_tones[key] = pick(borderTones[key], BORDER_TONES, out.action_border_tone);
    out.action_fg_tones[key] = pick(fgTones[key], FG_TONES, out.action_fg_tone);
    out.action_hovers[key] = pick(hoverMap[key], ACTION_HOVERS, out.action_hover);
    out.action_clicks[key] = pick(clickMap[key], ACTION_CLICKS, out.action_click);
    const size = Number(sizes[key]);
    const radius = Number(radii[key]);
    const gap = Number(gapMap[key]);
    out.action_sizes[key] = Number.isFinite(size) ? Math.min(36, Math.max(18, size)) : out.action_size;
    out.action_radii[key] = Number.isFinite(radius) ? Math.min(14, Math.max(0, radius)) : out.action_radius;
    out.action_gaps[key] = Number.isFinite(gap) ? Math.min(14, Math.max(2, gap)) : out.action_gap;
  }

  out.global_action_colors = {};
  const globalColors = src.global_action_colors && typeof src.global_action_colors === 'object' ? src.global_action_colors : {};
  for (const [key, fallback] of Object.entries(GLOBAL_ACTION_COLORS)) out.global_action_colors[key] = hex(globalColors[key], fallback);

  out.global_action_patterns = {};
  out.global_action_bg_tones = {};
  out.global_action_border_tones = {};
  out.global_action_fg_tones = {};
  out.global_action_sizes = {};
  out.global_action_radii = {};
  out.global_action_hovers = {};
  out.global_action_clicks = {};
  const globalPatterns = src.global_action_patterns && typeof src.global_action_patterns === 'object' ? src.global_action_patterns : {};
  const gBgTones = src.global_action_bg_tones && typeof src.global_action_bg_tones === 'object' ? src.global_action_bg_tones : {};
  const gBorderTones = src.global_action_border_tones && typeof src.global_action_border_tones === 'object' ? src.global_action_border_tones : {};
  const gFgTones = src.global_action_fg_tones && typeof src.global_action_fg_tones === 'object' ? src.global_action_fg_tones : {};
  const gSizes = src.global_action_sizes && typeof src.global_action_sizes === 'object' ? src.global_action_sizes : {};
  const gRadii = src.global_action_radii && typeof src.global_action_radii === 'object' ? src.global_action_radii : {};
  const gHover = src.global_action_hovers && typeof src.global_action_hovers === 'object' ? src.global_action_hovers : {};
  const gClick = src.global_action_clicks && typeof src.global_action_clicks === 'object' ? src.global_action_clicks : {};
  for (const key of GLOBAL_ACTION_CATEGORY_KEYS) {
    out.global_action_patterns[key] = pick(globalPatterns[key], GLOBAL_ACTION_PATTERN_SETS[key], GLOBAL_ACTION_PATTERN_DEFAULTS[key]);
    out.global_action_bg_tones[key] = pick(gBgTones[key], BG_TONES, 'deep');
    out.global_action_border_tones[key] = pick(gBorderTones[key], BORDER_TONES, 'deep');
    out.global_action_fg_tones[key] = pick(gFgTones[key], FG_TONES, 'white');
    out.global_action_hovers[key] = pick(gHover[key], ACTION_HOVERS, 'darken');
    out.global_action_clicks[key] = pick(gClick[key], ACTION_CLICKS, 'press');
    const size = Number(gSizes[key]);
    const radius = Number(gRadii[key]);
    out.global_action_sizes[key] = Number.isFinite(size) ? Math.min(42, Math.max(18, size)) : 30;
    out.global_action_radii[key] = Number.isFinite(radius) ? Math.min(16, Math.max(0, radius)) : 8;
  }

  out.doc_action_patterns = {};
  const docPatterns = src.doc_action_patterns && typeof src.doc_action_patterns === 'object' ? src.doc_action_patterns : {};
  for (const key of DOC_ACTION_CATEGORY_KEYS) {
    out.doc_action_patterns[key] = pick(docPatterns[key], DOC_ACTION_PATTERN_SETS[key], DOC_ACTION_PATTERN_DEFAULTS[key]);
  }

  out.percent_decimals = Math.round(out.percent_decimals);
  return out;
}

export default function registerAppearance(app, { sql, auth, wrap }) {
  app.get('/api/appearance-settings', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT config, updated_at FROM appearance_settings WHERE id = 1 LIMIT 1`;
    const row = rows[0] || {};
    res.json({ data: { config: normalizeConfig(row.config), updated_at: row.updated_at || null } });
  }));

  app.put('/api/appearance-settings', auth, wrap(async (req, res) => {
    if (!req.user || req.user.role !== 'super_admin') {
      return res.status(403).json({ error: '仅超级管理员可修改外观设置' });
    }
    const config = normalizeConfig(req.body && req.body.config);
    const rows = await sql`
      INSERT INTO appearance_settings (id, config, updated_at, updated_by)
      VALUES (1, ${sql.json(config)}, now(), ${req.user.full_name || req.user.username || ''})
      ON CONFLICT (id) DO UPDATE SET
        config = EXCLUDED.config,
        updated_at = now(),
        updated_by = EXCLUDED.updated_by
      RETURNING config, updated_at`;
    res.json({ data: { config: normalizeConfig(rows[0] && rows[0].config), updated_at: rows[0] && rows[0].updated_at } });
  }));
}

export { DEFAULTS, DEFAULT_TABLE_ELEMENTS, normalizeConfig };
