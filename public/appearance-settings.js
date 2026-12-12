/* 全站外观标准：窗口 / 文档 / 表格 */
(function () {
  const THEMES = {
    ocean: { label: '深海蓝', note: '稳健 · 默认', brand: '#1a5fb4', dark: '#134a8e', soft: '#e8f0fb', blue: '#2f73e8', blueDark: '#1d5fd4', nav: '#10233f' },
    jade: { label: '青玉绿', note: '克制 · 专业', brand: '#0f766e', dark: '#0b5f58', soft: '#e6f5f3', blue: '#0f9d8f', blueDark: '#0b7a70', nav: '#0b3d3a' },
    ink: { label: '石墨灰', note: '冷静 · 中性', brand: '#334155', dark: '#1e293b', soft: '#eef1f5', blue: '#475569', blueDark: '#334155', nav: '#1f2937' },
    amber: { label: '琥珀橙', note: '温暖 · 活跃', brand: '#b45309', dark: '#92400e', soft: '#fdf1e3', blue: '#d97706', blueDark: '#a34708', nav: '#4a2a0b' },
    plum: { label: '绛紫', note: '鲜明 · 品牌', brand: '#7c3aed', dark: '#6d28d9', soft: '#f1ebff', blue: '#8b5cf6', blueDark: '#6d28d9', nav: '#3b1f6e' },
  };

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

  const TABLE_FIELDS = [
    { key: 'title', label: '表标题', sample: '基金信息', note: '列表 / 表格区块标题' },
    { key: 'header', label: '列标题', sample: '项目名称', note: '表格表头列名' },
    { key: 'control', label: '筛选器和搜索框', sample: '全部类型 / 搜索', note: '下拉筛选与搜索输入' },
    { key: 'text', label: '单层文本', sample: '2026/11/30', note: '普通单行内容' },
    { key: 'text_upper', label: '双层文本 · 上层', sample: '深势科技', note: '名称、主标题与主行' },
    { key: 'text_lower', label: '双层文本 · 下层', sample: 'AI for Science', note: '说明、次行与相对时间' },
    { key: 'amount', label: '金额', sample: '1234567.8', note: '金额、出资额与交易额', money: true },
    { key: 'number', label: '数字', sample: '1234567.8', note: '数量、比例与普通数字', num: true },
    { key: 'percent', label: '百分比', sample: '70.0%', note: '实缴率、完成率与占比', pct: true },
    { key: 'unit', label: '单位', sample: '万元', note: '金额单位与计量单位' },
    { key: 'avatar', label: '头像', sample: '领', note: '头像列表与成员头像', avatar: true },
    { key: 'tag', label: '标签', sample: '进行中', note: '状态、类型与阶段标签' },
  ];

  const FRAME_FIELDS = [
    { key: 'filter_width', label: '筛选器宽度', unit: 'px' },
    { key: 'search_width', label: '搜索框宽度', unit: 'px' },
    { key: 'control_height', label: '控件高度', unit: 'px' },
    { key: 'table_cell_pad', label: '单元格留白', unit: 'px' },
    { key: 'table_head_pad', label: '表头留白', unit: 'px' },
    { key: 'table_radius', label: '表格圆角', unit: 'px' },
    { key: 'card_pad', label: '卡片留白', unit: 'px' },
    { key: 'logo_size', label: '表格 Logo 尺寸', unit: 'px' },
    { key: 'logo_radius', label: 'Logo 圆角', unit: 'px' },
    { key: 'logo_font', label: 'Logo 字号', unit: 'px' },
  ];

  const ACTION_COLOR_DEFAULTS = {
    detail: '#2459b6',
    copy: '#0f8f8a',
    edit: '#1f8a5b',
    quote: '#2f73e8',
    share: '#2b62a8',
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

  const ACTION_CATEGORIES = [
    { key: 'detail', label: '详情', icon: 'info' },
    { key: 'copy', label: '复制信息', icon: 'copy' },
    { key: 'edit', label: '编辑', icon: 'edit' },
    { key: 'invoice', label: '开发票', icon: 'invoice' },
    { key: 'book', label: '订票', icon: 'book' },
    { key: 'quote', label: '引用', icon: 'copy' },
    { key: 'share', label: '分享', icon: 'share' },
    { key: 'disable', label: '停用', icon: 'ban' },
    { key: 'enable', label: '启用', icon: 'play' },
    { key: 'delete', label: '删除', icon: 'delete' },
    { key: 'approve', label: '通过', icon: 'check' },
    { key: 'reject', label: '驳回', icon: 'close' },
    { key: 'withdraw', label: '撤回', icon: 'undo' },
    { key: 'reset', label: '重置筛选', icon: 'refresh' },
    { key: 'run', label: '立即运行', icon: 'play' },
  ];

  const ACTION_PATTERN_OPTIONS = {
    detail: [
      { key: 'detail-info', label: '信息圈' },
      { key: 'detail-file', label: '文件' },
      { key: 'detail-letter', label: '字母 i' },
      { key: 'detail-eye', label: '眼睛' },
      { key: 'detail-open', label: '打开' },
      { key: 'detail-han', label: '中文 详' },
    ],
    copy: [
      { key: 'copy-clipboard', label: '剪贴板' },
      { key: 'copy-pages', label: '双页副本' },
      { key: 'copy-document', label: '文档复制' },
      { key: 'copy-lines', label: '文本复制' },
      { key: 'copy-han', label: '中文 复' },
    ],
    edit: [
      { key: 'edit-pencil', label: '铅笔' },
      { key: 'edit-square', label: '编辑框' },
      { key: 'edit-sliders', label: '调节' },
      { key: 'edit-copy', label: '副本' },
      { key: 'edit-han', label: '中文 编' },
    ],
    invoice: [
      { key: 'invoice-receipt', label: '票据' },
      { key: 'invoice-file', label: '发票文件' },
      { key: 'invoice-yuan', label: '金额' },
      { key: 'invoice-stamp', label: '开票章' },
      { key: 'invoice-han', label: '中文 票' },
    ],
    book: [
      { key: 'book-ticket', label: '票据' },
      { key: 'book-plane', label: '飞机' },
      { key: 'book-train', label: '高铁' },
      { key: 'book-hotel', label: '酒店' },
      { key: 'book-han', label: '中文 订' },
    ],
    quote: [
      { key: 'quote-bubble', label: '引用气泡' },
      { key: 'chat-bubble-dots', label: '对话省略' },
      { key: 'copy-lines', label: '引用线' },
      { key: 'quote-han', label: '中文 引' },
    ],
    share: [
      { key: 'share-nodes', label: '节点分享' },
      { key: 'share-arrow', label: '转发箭头' },
      { key: 'share-paper-plane', label: '纸飞机' },
      { key: 'share-han', label: '中文 享' },
    ],
    disable: [
      { key: 'disable-ban', label: '禁止' },
      { key: 'disable-pause', label: '暂停' },
      { key: 'disable-lock', label: '锁定' },
      { key: 'disable-power', label: '关机' },
      { key: 'disable-han', label: '中文 停' },
    ],
    enable: [
      { key: 'enable-play', label: '播放' },
      { key: 'enable-check-circle', label: '勾选圈' },
      { key: 'enable-unlock', label: '解锁' },
      { key: 'enable-power', label: '电源' },
      { key: 'enable-han', label: '中文 启' },
    ],
    delete: [
      { key: 'delete-trash', label: '垃圾桶' },
      { key: 'delete-x-circle', label: '叉圈' },
      { key: 'delete-eraser', label: '擦除' },
      { key: 'delete-minus-circle', label: '减号圈' },
      { key: 'delete-han', label: '中文 删' },
    ],
    approve: [
      { key: 'approve-check', label: '对勾' },
      { key: 'approve-check-circle', label: '勾选圈' },
      { key: 'approve-thumb', label: '点赞' },
      { key: 'approve-stamp', label: '印章' },
      { key: 'approve-han', label: '中文 通' },
    ],
    reject: [
      { key: 'reject-x', label: '叉号' },
      { key: 'reject-x-circle', label: '叉圈' },
      { key: 'reject-thumb-down', label: '点踩' },
      { key: 'reject-undo', label: '退回' },
      { key: 'reject-han', label: '中文 驳' },
    ],
    withdraw: [
      { key: 'withdraw-undo', label: '回退箭头' },
      { key: 'withdraw-return', label: '返回' },
      { key: 'withdraw-circle', label: '圆圈撤回' },
      { key: 'withdraw-han', label: '中文 撤' },
    ],
    reset: [
      { key: 'reset-circular', label: '循环箭头' },
      { key: 'reset-rotate', label: '旋转箭头' },
      { key: 'reset-undo', label: '回退箭头' },
      { key: 'reset-han', label: '中文 重' },
    ],
    run: [
      { key: 'run-play', label: '播放三角' },
      { key: 'run-circle', label: '圆圈播放' },
      { key: 'run-bolt', label: '闪电' },
      { key: 'run-han', label: '中文 运' },
    ],
  };

  const GLOBAL_ACTION_CATEGORIES = [
    { key: 'edit', label: '编辑' },
    { key: 'save', label: '保存' },
    { key: 'settings', label: '设置' },
    { key: 'download', label: '下载' },
    { key: 'upload', label: '上传' },
    { key: 'attach', label: '上传附件' },
    { key: 'delete', label: '删除' },
    { key: 'archive', label: '归档' },
    { key: 'history', label: '历史' },
    { key: 'add', label: '新建' },
    { key: 'zoomOut', label: '缩小' },
    { key: 'chat', label: '发起对话' },
    { key: 'collab', label: '发起协同' },
    { key: 'copy', label: '复制' },
    { key: 'quote', label: '引用' },
    { key: 'search', label: '搜索' },
    { key: 'filter', label: '筛选' },
    { key: 'sort', label: '排序' },
    { key: 'preview', label: '预览' },
    { key: 'stats', label: '统计' },
    { key: 'shot', label: '截图引用' },
    { key: 'focus', label: '专注模式' },
    { key: 'print', label: '打印' },
    { key: 'back', label: '返回' },
    { key: 'next', label: '下一页' },
    { key: 'down', label: '展开' },
    { key: 'send', label: '发送' },
    { key: 'close', label: '关闭' },
    { key: 'cancel', label: '取消' },
    { key: 'exit', label: '退出' },
    { key: 'refresh', label: '刷新' },
    { key: 'progress', label: '推进项目' },
    { key: 'terminate', label: '终止项目' },
    { key: 'vote', label: '发起投票' },
    { key: 'submit', label: '提交审批' },
    { key: 'approve', label: '通过审批' },
    { key: 'reject', label: '拒绝审批' },
    { key: 'run', label: '立即运行' },
    { key: 'simulate', label: '模拟运行' },
  ];

  const GLOBAL_ACTION_COLOR_DEFAULTS = {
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
    filter: '#64748b',
    sort: '#64748b',
    preview: '#2459b6',
    stats: '#7c3aed',
    shot: '#7c3aed',
    focus: '#0f8f8a',
    print: '#64748b',
    back: '#64748b',
    next: '#64748b',
    down: '#64748b',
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

  const GLOBAL_ACTION_PATTERN_OPTIONS = {
    edit: [
      { key: 'edit-pencil', label: '铅笔' },
      { key: 'edit-square', label: '编辑框' },
      { key: 'edit-sliders', label: '调节' },
      { key: 'edit-han', label: '中文 编' },
    ],
    save: [
      { key: 'save-floppy', label: '软盘' },
      { key: 'save-check', label: '保存勾' },
      { key: 'save-arrow', label: '存入箭头' },
      { key: 'save-han', label: '中文 存' },
    ],
    settings: [
      { key: 'settings-gear', label: '齿轮' },
      { key: 'settings-sliders', label: '滑杆' },
      { key: 'settings-han', label: '中文 设' },
    ],
    download: [
      { key: 'download-line', label: '下载箭头' },
      { key: 'download-tray', label: '下载托盘' },
      { key: 'download-file', label: '文件下载' },
      { key: 'download-han', label: '中文 下' },
    ],
    upload: [
      { key: 'upload-line', label: '上传箭头' },
      { key: 'upload-tray', label: '上传托盘' },
      { key: 'upload-cloud', label: '云上传' },
      { key: 'upload-han', label: '中文 上' },
    ],
    attach: [
      { key: 'attach-clip', label: '回形针' },
      { key: 'attach-cloud', label: '云附件' },
      { key: 'attach-tray', label: '附件托盘' },
      { key: 'attach-han', label: '中文 附' },
    ],
    delete: [
      { key: 'delete-trash', label: '垃圾桶' },
      { key: 'delete-x-circle', label: '叉圈' },
      { key: 'delete-eraser', label: '擦除' },
      { key: 'delete-han', label: '中文 删' },
    ],
    archive: [
      { key: 'archive-box', label: '归档箱' },
      { key: 'archive-tray', label: '归档托盘' },
      { key: 'archive-folder', label: '文件夹' },
      { key: 'archive-han', label: '中文 归' },
    ],
    history: [
      { key: 'history-clock', label: '历史时钟' },
      { key: 'history-arrow', label: '回溯箭头' },
      { key: 'history-list', label: '历史列表' },
      { key: 'history-han', label: '中文 史' },
    ],
    add: [
      { key: 'add-plus', label: '加号' },
      { key: 'add-circle', label: '圆圈加号' },
      { key: 'add-square', label: '方框加号' },
      { key: 'add-han', label: '中文 新' },
    ],
    zoomOut: [
      { key: 'zoom-minus', label: '减号' },
      { key: 'zoom-minus-circle', label: '圆圈减号' },
      { key: 'zoom-minus-square', label: '方框减号' },
      { key: 'zoom-minus-han', label: '中文 缩' },
    ],
    chat: [
      { key: 'chat-bubble-plus', label: '对话加号' },
      { key: 'chat-bubble-dots', label: '对话省略' },
      { key: 'chat-square-plus', label: '方框对话' },
      { key: 'chat-han', label: '中文 聊' },
    ],
    collab: [
      { key: 'collab-link', label: '协同链接' },
      { key: 'collab-nodes', label: '协同节点' },
      { key: 'collab-people', label: '成员协同' },
      { key: 'collab-han', label: '中文 协' },
    ],
    copy: [
      { key: 'copy-pages', label: '双页副本' },
      { key: 'copy-clipboard', label: '剪贴板' },
      { key: 'copy-document', label: '文档复制' },
      { key: 'copy-han', label: '中文 复' },
    ],
    quote: [
      { key: 'quote-bubble', label: '引用气泡' },
      { key: 'chat-bubble-dots', label: '对话省略' },
      { key: 'copy-lines', label: '引用线' },
      { key: 'quote-han', label: '中文 引' },
    ],
    search: [
      { key: 'search-magnifier', label: '放大镜' },
      { key: 'search-circle', label: '圆圈放大' },
      { key: 'search-scan', label: '扫描框' },
      { key: 'search-han', label: '中文 搜' },
    ],
    filter: [
      { key: 'filter-funnel', label: '漏斗' },
      { key: 'filter-funnel-line', label: '线性漏斗' },
      { key: 'filter-han', label: '中文 筛' },
    ],
    sort: [
      { key: 'sort-arrows', label: '升降箭头' },
      { key: 'sort-bars', label: '排序柱' },
      { key: 'sort-han', label: '中文 排' },
    ],
    preview: [
      { key: 'detail-eye', label: '眼睛' },
      { key: 'detail-file', label: '文档' },
      { key: 'search-scan', label: '扫描框' },
      { key: 'doc-view-han', label: '中文 查' },
    ],
    stats: [
      { key: 'stats-bars', label: '柱状图' },
      { key: 'stats-line', label: '折线图' },
      { key: 'stats-pie', label: '环形图' },
      { key: 'stats-han', label: '中文 统' },
    ],
    shot: [
      { key: 'shot-frame', label: '取景框' },
      { key: 'shot-camera', label: '相机' },
      { key: 'shot-crop', label: '裁剪框' },
      { key: 'shot-han', label: '中文 截' },
    ],
    focus: [
      { key: 'focus-expand', label: '四角展开' },
      { key: 'focus-maximize', label: '放大箭头' },
      { key: 'focus-eye', label: '聚焦眼睛' },
      { key: 'focus-han', label: '中文 专' },
    ],
    print: [
      { key: 'print-printer', label: '打印机' },
      { key: 'print-paper', label: '打印纸张' },
      { key: 'print-output', label: '输出打印' },
      { key: 'print-han', label: '中文 打' },
    ],
    back: [
      { key: 'back-arrow', label: '左箭头' },
      { key: 'back-return', label: '回转箭头' },
      { key: 'back-han', label: '中文 返' },
    ],
    next: [
      { key: 'next-arrow', label: '右箭头' },
      { key: 'next-chevron', label: '右折角' },
      { key: 'next-han', label: '中文 下' },
    ],
    down: [
      { key: 'down-chevron', label: '下折角' },
      { key: 'down-triangle', label: '下三角' },
      { key: 'down-han', label: '中文 展' },
    ],
    send: [
      { key: 'send-plane', label: '纸飞机' },
      { key: 'send-arrow', label: '发送箭头' },
      { key: 'send-paper', label: '发送文件' },
      { key: 'send-han', label: '中文 发' },
    ],
    close: [
      { key: 'reject-x', label: '叉号' },
      { key: 'reject-x-circle', label: '叉圈' },
      { key: 'reject-undo', label: '返回' },
      { key: 'reject-han', label: '中文 关' },
    ],
    cancel: [
      { key: 'reject-x', label: '叉号' },
      { key: 'reject-x-circle', label: '叉圈' },
      { key: 'reject-undo', label: '返回' },
      { key: 'cancel-han', label: '中文 取' },
    ],
    exit: [
      { key: 'exit-door', label: '门与箭头' },
      { key: 'exit-arrow', label: '退出箭头' },
      { key: 'exit-han', label: '中文 退' },
    ],
    refresh: [
      { key: 'refresh-arrows', label: '双箭头' },
      { key: 'refresh-rotate', label: '旋转箭头' },
      { key: 'refresh-sync', label: '同步箭头' },
      { key: 'refresh-han', label: '中文 刷' },
    ],
    progress: [
      { key: 'progress-arrow', label: '前进箭头' },
      { key: 'progress-flag', label: '旗帜' },
      { key: 'progress-rocket', label: '火箭' },
      { key: 'progress-han', label: '中文 推' },
    ],
    terminate: [
      { key: 'terminate-stop', label: '停止方块' },
      { key: 'terminate-ban', label: '禁止' },
      { key: 'terminate-octagon', label: '八边形停止' },
      { key: 'terminate-han', label: '中文 止' },
    ],
    vote: [
      { key: 'vote-ballot', label: '投票箱' },
      { key: 'vote-bars', label: '票型柱' },
      { key: 'vote-hand', label: '举手' },
      { key: 'vote-han', label: '中文 投' },
    ],
    submit: [
      { key: 'submit-tray', label: '提交托盘' },
      { key: 'submit-doc', label: '文件勾选' },
      { key: 'submit-arrow', label: '送入箭头' },
      { key: 'submit-han', label: '中文 提' },
    ],
    approve: [
      { key: 'approve-check', label: '对勾' },
      { key: 'approve-check-circle', label: '勾选圈' },
      { key: 'approve-stamp', label: '印章' },
      { key: 'approve-han', label: '中文 通' },
    ],
    reject: [
      { key: 'reject-x', label: '叉号' },
      { key: 'reject-x-circle', label: '叉圈' },
      { key: 'reject-undo', label: '退回' },
      { key: 'reject-han', label: '中文 驳' },
    ],
    run: [
      { key: 'run-play', label: '播放三角' },
      { key: 'run-circle', label: '圆圈播放' },
      { key: 'run-bolt', label: '闪电' },
      { key: 'run-han', label: '中文 运' },
    ],
    simulate: [
      { key: 'simulate-flask', label: '烧瓶' },
      { key: 'simulate-play', label: '虚线播放' },
      { key: 'simulate-han', label: '中文 模' },
    ],
  };

  const ACTION_PATTERN_DEFAULTS = { detail: 'detail-info', copy: 'copy-pages', edit: 'edit-pencil', invoice: 'invoice-receipt', book: 'book-ticket', quote: 'quote-bubble', share: 'share-nodes', disable: 'disable-ban', enable: 'enable-play', delete: 'delete-trash', approve: 'approve-check', reject: 'reject-x', withdraw: 'withdraw-undo', reset: 'reset-circular', run: 'run-play' };
  const ACTION_PATTERN_LEGACY = { info: 'detail-info', edit: 'edit-pencil', ban: 'disable-ban', play: 'enable-play', delete: 'delete-trash', check: 'approve-check', close: 'reject-x' };
  const ACTION_PATTERN_KEYS = (cat) => (ACTION_PATTERN_OPTIONS[cat] || []).map((x) => x.key);
  const GLOBAL_ACTION_PATTERN_DEFAULTS = {
    edit: 'edit-pencil', save: 'save-floppy', settings: 'settings-gear', download: 'download-line', upload: 'upload-line',
    attach: 'attach-clip', delete: 'delete-trash', archive: 'archive-box', history: 'history-clock', add: 'add-plus', zoomOut: 'zoom-minus',
    chat: 'chat-bubble-plus', collab: 'collab-nodes', copy: 'copy-pages', quote: 'quote-bubble',
    search: 'search-magnifier', filter: 'filter-funnel', sort: 'sort-arrows', preview: 'detail-eye', send: 'send-plane', close: 'reject-x', cancel: 'reject-x', exit: 'exit-door', refresh: 'refresh-arrows',
    stats: 'stats-bars',
    shot: 'shot-camera', focus: 'focus-expand', print: 'print-printer', back: 'back-arrow', next: 'next-arrow', down: 'down-chevron',
    progress: 'progress-arrow', terminate: 'terminate-stop', vote: 'vote-ballot',
    submit: 'submit-tray', approve: 'approve-check', reject: 'reject-x', run: 'run-play',
    simulate: 'simulate-flask',
  };
  const GLOBAL_ACTION_PATTERN_KEYS = (cat) => (GLOBAL_ACTION_PATTERN_OPTIONS[cat] || []).map((x) => x.key);

  const DOC_ACTION_CATEGORIES = [
    { key: 'more', label: '操作' },
    { key: 'quote', label: '引用' },
    { key: 'kb_view', label: '知识库查看' },
    { key: 'download', label: '下载' },
    { key: 'print', label: '打印' },
    { key: 'unmatch', label: '解除匹配' },
    { key: 'archive_kb', label: '归档到知识库' },
    { key: 'archive_project', label: '归档到项目' },
    { key: 'delete', label: '删除' },
  ];
  const DOC_ACTION_PATTERN_OPTIONS = {
    more: [
      { key: 'doc-more-dots', label: '三个点' },
      { key: 'doc-more-bars', label: '三横线' },
      { key: 'doc-more-han', label: '中文 操' },
    ],
    quote: [
      { key: 'doc-quote-mark', label: '双引号 “' },
      { key: 'quote-bubble', label: '引用气泡' },
      { key: 'quote-han', label: '中文 引' },
    ],
    kb_view: [
      { key: 'detail-file', label: '文档' },
      { key: 'detail-eye', label: '眼睛' },
      { key: 'detail-open', label: '打开' },
      { key: 'doc-view-han', label: '中文 查' },
    ],
    download: GLOBAL_ACTION_PATTERN_OPTIONS.download,
    print: GLOBAL_ACTION_PATTERN_OPTIONS.print,
    unmatch: [
      { key: 'doc-unlink', label: '断开链接' },
      { key: 'delete-minus-circle', label: '减号圈' },
      { key: 'reject-x-circle', label: '叉圈' },
      { key: 'doc-unlink-han', label: '中文 解' },
    ],
    archive_kb: GLOBAL_ACTION_PATTERN_OPTIONS.archive,
    archive_project: [
      { key: 'archive-folder', label: '文件夹' },
      { key: 'archive-box', label: '归档箱' },
      { key: 'archive-tray', label: '归档托盘' },
      { key: 'doc-project-han', label: '中文 项' },
    ],
    delete: GLOBAL_ACTION_PATTERN_OPTIONS.delete,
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
  const DOC_LABEL_KIND = {
    操作: 'more',
    更多: 'more',
    更多操作: 'more',
    文档操作: 'more',
    引用: 'quote',
    引用到对话: 'quote',
    引用文件: 'quote',
    知识库查看: 'kb_view',
    在知识库查看: 'kb_view',
    查看文档: 'kb_view',
    打开原件: 'kb_view',
    下载: 'download',
    打印: 'print',
    打印文档: 'print',
    打印文件: 'print',
    解除匹配: 'unmatch',
    归档到知识库: 'archive_kb',
    归档到项目: 'archive_project',
    归档到基金文档: 'archive_project',
    删除: 'delete',
  };

  const ACTION_BG_TONE_DEFAULTS = { detail: 'deep', copy: 'deep', edit: 'deep', invoice: 'deep', book: 'deep', quote: 'deep', disable: 'deep', enable: 'deep', delete: 'deep', approve: 'deep', reject: 'deep', withdraw: 'deep', reset: 'deep', run: 'deep' };
  const ACTION_BORDER_TONE_DEFAULTS = { detail: 'deep', copy: 'deep', edit: 'deep', invoice: 'deep', book: 'deep', quote: 'deep', disable: 'deep', enable: 'deep', delete: 'deep', approve: 'deep', reject: 'deep', withdraw: 'deep', reset: 'deep', run: 'deep' };
  const ACTION_FG_TONE_DEFAULTS = { detail: 'white', copy: 'white', edit: 'white', invoice: 'white', book: 'white', quote: 'white', disable: 'white', enable: 'white', delete: 'white', approve: 'white', reject: 'white', withdraw: 'white', reset: 'white', run: 'white' };
  const ACTION_SIZE_DEFAULTS = { detail: 24, copy: 24, edit: 24, invoice: 24, book: 24, quote: 24, disable: 24, enable: 24, delete: 24, approve: 24, reject: 24, withdraw: 24, reset: 24, run: 24 };
  const ACTION_RADIUS_DEFAULTS = { detail: 7, copy: 7, edit: 7, invoice: 7, book: 7, quote: 7, disable: 7, enable: 7, delete: 7, approve: 7, reject: 7, withdraw: 7, reset: 7, run: 7 };
  const GLOBAL_ACTION_BG_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 'deep']));
  const GLOBAL_ACTION_BORDER_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 'deep']));
  const GLOBAL_ACTION_FG_TONE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 'white']));
  const GLOBAL_ACTION_SIZE_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 30]));
  const GLOBAL_ACTION_RADIUS_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 8]));
  const GLOBAL_ACTION_HOVER_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 'darken']));
  const GLOBAL_ACTION_CLICK_DEFAULTS = Object.fromEntries(GLOBAL_ACTION_CATEGORIES.map((c) => [c.key, 'press']));
  const ACTION_HOVER_DEFAULTS = Object.fromEntries(ACTION_CATEGORIES.map((c) => [c.key, 'darken']));
  const ACTION_CLICK_DEFAULTS = Object.fromEntries(ACTION_CATEGORIES.map((c) => [c.key, 'press']));
  const ACTION_GAP_DEFAULTS = Object.fromEntries(ACTION_CATEGORIES.map((c) => [c.key, 6]));
  const NAV_ICON_OPTIONS = [
    { key: 'line', label: '线性图标', note: '细描边 · 语义图形' },
    { key: 'outline', label: '线框徽记', note: '空心几何 · 轻盈轮廓' },
    { key: 'geometric', label: '几何徽记', note: '实心几何 · 极简构成' },
    { key: 'glyph', label: '原生字符', note: '沿用系统符号字符' },
  ];

  const NAV_SAMPLE_PRIMARY = ['⌂', '◍', '◐', '◫', '▥', '◩', '◎', 'AI', '⚙'];
  const NAV_SAMPLE_SECONDARY = ['▤', '✦', '✉', '▦', '☑', '◈', '◉', '⚙'];

  const NAV_CONCEPT = {
    '⌂': 'home', '◍': 'discover', '◐': 'personal', '◫': 'team', '▥': 'pipeline', '◩': 'knowledge',
    '◎': 'process', AI: 'ai', '⚙': 'system', '▤': 'list', '✦': 'insight', '⌕': 'search', '✧': 'assistant',
    '✉': 'mail', '▦': 'calendar', '☑': 'task', '✎': 'report', '◈': 'project', '◇': 'ops', '◉': 'target',
    '▣': 'company', '⛓': 'link', '☺': 'agent', '◷': 'clock', '⏱': 'timer', '¥': 'expense', '⇄': 'flow',
    '◧': 'appearance', '✓': 'approve', '✈': 'trip', '⟲': 'refresh', '↗': 'outside', '☰': 'leave',
  };

  const NAV_LINE_ICONS = {
    home: '<path d="M4 10.3 12 3.8l8 6.5V19a1.4 1.4 0 0 1-1.4 1.4h-3.9v-5.6H9.3v5.6H5.4A1.4 1.4 0 0 1 4 19v-8.7Z"/>',
    discover: '<circle cx="12" cy="12" r="8.2"/><path d="m15.2 8.8-2 4.4-4.4 2 2-4.4 4.4-2Z"/>',
    personal: '<circle cx="12" cy="8.2" r="3.4"/><path d="M5.2 20c.5-3.5 3.3-5.6 6.8-5.6s6.3 2.1 6.8 5.6"/>',
    team: '<circle cx="8.3" cy="9.1" r="2.9"/><circle cx="15.7" cy="9.1" r="2.9"/><path d="M2.9 19.2c.4-2.9 2.5-4.6 5.4-4.6s5 1.7 5.4 4.6M13.8 15.2c2.7-.2 4.8 1.4 5.3 4"/>',
    pipeline: '<rect x="4" y="4.8" width="4.4" height="14.4" rx="1.3"/><rect x="9.8" y="4.8" width="4.4" height="10.5" rx="1.3"/><rect x="15.6" y="4.8" width="4.4" height="7" rx="1.3"/>',
    knowledge: '<path d="M12 6.2c-1.9-1.3-4.4-1.8-7.4-1.4v13.4c3-.4 5.5.1 7.4 1.4 1.9-1.3 4.4-1.8 7.4-1.4V4.8c-3-.4-5.5.1-7.4 1.4Z"/><path d="M12 6.2v13.4"/>',
    process: '<rect x="3.8" y="4.4" width="6.4" height="5.3" rx="1.4"/><rect x="13.8" y="14.3" width="6.4" height="5.3" rx="1.4"/><path d="M10.2 7.1h3.7a2 2 0 0 1 2 2v3.1M13.8 16.9h-3.7a2 2 0 0 1-2-2v-3.1"/>',
    ai: '<path d="M12 3.2 13.7 8.9 19.4 10.6 13.7 12.3 12 18 10.3 12.3 4.6 10.6 10.3 8.9 12 3.2Z"/><path d="M18.3 15.9v4.6M16 18.2h4.6"/>',
    system: '<circle cx="12" cy="12" r="3.1"/><path d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.7 5.7l1.5 1.5M16.8 16.8l1.5 1.5M18.3 5.7l-1.5 1.5M7.2 16.8l-1.5 1.5"/>',
    list: '<path d="M5 6.2h14M5 12h14M5 17.8h8.8"/>',
    insight: '<path d="m12 3.5 2.5 5.4 5.8.6-4.3 3.9 1.2 5.7-5.2-2.9-5.2 2.9 1.2-5.7-4.3-3.9 5.8-.6L12 3.5Z"/>',
    search: '<circle cx="10.7" cy="10.7" r="6.3"/><path d="m15.4 15.4 4.2 4.2"/>',
    assistant: '<path d="M11.2 3.4 12.9 8.6 18.1 10.3 12.9 12 11.2 17.2 9.5 12 4.3 10.3 9.5 8.6 11.2 3.4Z"/><path d="M18.4 15.8v4.4M16.2 18h4.4"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="1.8"/><path d="m4.4 7 7.6 5.5L19.6 7"/>',
    calendar: '<rect x="3.8" y="5.4" width="16.4" height="14.8" rx="1.8"/><path d="M3.8 9.6h16.4M8 3.4v3.9M16 3.4v3.9M7.5 13h2M11 13h2M14.5 13h2M7.5 16.4h2M11 16.4h2"/>',
    task: '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="2.4"/><path d="m7.4 12 3.1 3.1 6.1-6.2"/>',
    report: '<path d="M6 3.6h8.5L19 8.1v12.3H6V3.6Z"/><path d="M14.2 3.8v4.6h4.4M9 12h6M9 15.2h6M9 18.4h3.8"/>',
    project: '<path d="M12 3.4 20 8v8l-8 4.6L4 16V8l8-4.6Z"/><path d="m4.4 8.2 7.6 4.4 7.6-4.4M12 12.6v7.6"/>',
    ops: '<path d="M12 3.5 20.5 12 12 20.5 3.5 12 12 3.5Z"/><path d="M8.2 12h7.6"/>',
    target: '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="4.4"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    company: '<path d="M4.2 20.4V5.2h9V20.4M13.2 10h6.6v10.4M2.8 20.4h18.4M7 8.6h3.4M7 12h3.4M7 15.4h3.4"/>',
    link: '<path d="M9.4 14.6 14.6 9.4"/><path d="M10.6 7.4 12.2 5.8a4.1 4.1 0 0 1 5.8 5.8l-1.6 1.6M13.4 16.6l-1.6 1.6a4.1 4.1 0 0 1-5.8-5.8l1.6-1.6"/>',
    agent: '<rect x="4.2" y="6.8" width="15.6" height="11.4" rx="3"/><path d="M12 3.4v3.4M9.2 11.2h.1M14.8 11.2h.1M9.5 15h5"/>',
    clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4v5l3.2 1.9"/>',
    timer: '<circle cx="12" cy="13.2" r="6.6"/><path d="M12 6.6V4M9.4 3.1h5.2M16.4 8.1l1.5-1.5M12 9.8v3.4l2.4 1.4"/>',
    expense: '<path d="M6.6 4.6 12 10.6l5.4-6M12 10.6v9M7.8 12.4h8.4M7.8 15.4h8.4"/>',
    flow: '<path d="M4.2 8.3h13.2M14.6 5.5l2.8 2.8-2.8 2.8M19.8 15.7H6.6M9.4 12.9l-2.8 2.8 2.8 2.8"/>',
    appearance: '<circle cx="12" cy="12" r="8.2"/><path d="M12 3.8v16.4"/><path d="M12 3.8a8.2 8.2 0 0 1 0 16.4Z" fill="currentColor" stroke="none"/>',
    approve: '<circle cx="12" cy="12" r="8.4"/><path d="m8 12.4 2.6 2.6L16.4 9"/>',
    trip: '<path d="M3.5 13.2 20.3 6.8l-3.5 11.4-4.7-2.2-2 3.2-1.7-4.1-4.9-1.9Z"/><path d="m8.4 15.1 8.4-8.3"/>',
    refresh: '<path d="M19 8.2A8 8 0 1 0 20 12"/><path d="M20 3.9v4.6h-4.6"/>',
    outside: '<path d="M6.5 17.5 17.5 6.5M8.2 6.5h9.3v9.3"/>',
    leave: '<path d="M5 7h14M5 12h14M5 17h9"/>',
    generic: '<circle cx="12" cy="12" r="7.8"/><path d="M8.6 12h6.8"/>',
  };

  const NAV_GEOMETRIC_SHAPES = {
    house: '<path fill-rule="evenodd" d="M12 3.2 21 11h-2.8v9.4H5.8V11H3l9-7.8Zm0 3.4L7.8 10.2v7.4h2.6v-4.4h3.2v4.4h2.6v-7.4L12 6.6Z"/>',
    person: '<circle cx="12" cy="8" r="3.6"/><path d="M4.6 20c0-4 3.4-6.6 7.4-6.6s7.4 2.6 7.4 6.6H4.6Z"/>',
    ring: '<path fill-rule="evenodd" d="M12 3.4a8.6 8.6 0 1 0 0 17.2 8.6 8.6 0 0 0 0-17.2Zm0 2.6a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z"/>',
    square: '<path fill-rule="evenodd" d="M4 4h16v16H4V4Zm2.8 2.8v10.4h10.4V6.8H6.8Z"/>',
    diamond: '<path fill-rule="evenodd" d="M12 3.4 20.6 12 12 20.6 3.4 12 12 3.4Zm0 3.6L7 12l5 5 5-5-5-5Z"/>',
    hex: '<path fill-rule="evenodd" d="M12 3.4 20 8v8l-8 4.6L4 16V8l8-4.6Zm0 3L6.4 9.6v4.8L12 17.6l5.6-3.2V9.6L12 6.4Z"/>',
    triangle: '<path fill-rule="evenodd" d="M12 3.5 21 19H3l9-15.5Zm0 4L6.1 17h11.8L12 7.5Z"/>',
    bars: '<rect x="4" y="5" width="4.4" height="14" rx="1.4"/><rect x="9.8" y="5" width="4.4" height="9.8" rx="1.4"/><rect x="15.6" y="5" width="4.4" height="6.2" rx="1.4"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.4"/><rect x="13" y="4" width="7" height="7" rx="1.4"/><rect x="4" y="13" width="7" height="7" rx="1.4"/><rect x="13" y="13" width="7" height="7" rx="1.4"/>',
    star: '<path d="m12 3.4 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9 2.6-5.3Z"/>',
    dot: '<path fill-rule="evenodd" d="M12 3.6a8.4 8.4 0 1 0 0 16.8 8.4 8.4 0 0 0 0-16.8Zm0 5.8a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2Z"/>',
    check: '<path fill-rule="evenodd" d="M5 3.8h14v16.4H5V3.8Zm2.6 8.4 2.5 2.5 5.3-5.3-1.6-1.6-3.7 3.7-1-1-1.5 1.7Z"/>',
    split: '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3.4a8.6 8.6 0 0 0 0 17.2V3.4Z"/>',
  };

  const NAV_GEOMETRIC_BY_CONCEPT = {
    home: 'house', discover: 'diamond', personal: 'person', team: 'grid', pipeline: 'bars', knowledge: 'square',
    process: 'ring', ai: 'star', system: 'split', list: 'bars', insight: 'star', search: 'dot', assistant: 'star',
    mail: 'square', calendar: 'grid', task: 'check', report: 'bars', project: 'hex', ops: 'diamond',
    target: 'ring', company: 'square', link: 'ring', agent: 'grid', clock: 'ring', timer: 'ring',
    expense: 'diamond', flow: 'bars', appearance: 'split', approve: 'check', trip: 'triangle',
    refresh: 'ring', outside: 'triangle', leave: 'bars', generic: 'dot',
  };

  function navConcept(glyph) {
    return NAV_CONCEPT[glyph] || 'generic';
  }

  function navIconMark(glyph, scheme) {
    if (scheme === 'glyph') return esc(glyph);
    const concept = navConcept(glyph);
    if (scheme === 'geometric' || scheme === 'outline') {
      const shape = NAV_GEOMETRIC_BY_CONCEPT[concept] || 'dot';
      const paint = scheme === 'outline'
        ? 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"'
        : 'fill="currentColor"';
      return `<svg viewBox="0 0 24 24" ${paint} aria-hidden="true">${NAV_GEOMETRIC_SHAPES[shape] || NAV_GEOMETRIC_SHAPES.dot}</svg>`;
    }
    const body = NAV_LINE_ICONS[concept] || NAV_LINE_ICONS.generic;
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function navLevelKey(level) {
    return level === 'primary' ? 'primary' : 'secondary';
  }

  function navSchemeFor(cfg, level) {
    const key = navLevelKey(level);
    return (key === 'primary' ? cfg.nav_primary_icon_set : cfg.nav_secondary_icon_set) || 'line';
  }

  function navSizeFor(cfg, level) {
    const key = navLevelKey(level);
    const n = Number(key === 'primary' ? cfg.nav_primary_icon_size : cfg.nav_secondary_icon_size);
    return Number.isFinite(n) ? n : (key === 'primary' ? 18 : 16);
  }

  function navIconHtml(glyph, level, opts = {}) {
    const cfg = state.config || DEFAULTS;
    const key = navLevelKey(level);
    const scheme = opts.scheme || navSchemeFor(cfg, level);
    const size = Math.max(10, Number(opts.size) || navSizeFor(cfg, level));
    const fontSize = glyph === 'AI' ? Math.max(7, Math.round(size * 0.42)) : Math.max(8, Math.round(size * 0.58));
    return `<span class="nav-glyph nav-glyph-${esc(scheme)} nav-glyph-${key}${glyph === 'AI' ? ' nav-glyph-ai' : ''}" style="--nav-size:${size}px;width:${size}px;height:${size}px;font-size:${fontSize}px">${navIconMark(glyph, scheme)}</span>`;
  }

  const ACTION_TONE_OPTIONS = {
    bg: [['none', '透明'], ['soft', '浅色'], ['mid', '中色'], ['deep', '纯色']],
    border: [['none', '无边框'], ['soft', '浅色'], ['mid', '中色'], ['deep', '纯色']],
    fg: [['auto', '自动'], ['soft', '浅色'], ['mid', '中色'], ['deep', '主色'], ['white', '白色']],
  };

  const ACTION_HOVER_OPTIONS = [
    { key: 'darken', label: '变深' },
    { key: 'lift', label: '上浮' },
    { key: 'scale', label: '放大' },
    { key: 'none', label: '无' },
  ];

  const ACTION_CLICK_OPTIONS = [
    { key: 'press', label: '下沉' },
    { key: 'scale', label: '缩放' },
    { key: 'none', label: '无' },
  ];

  const ACTION_STYLE_OPTIONS = [
    { key: 'solid', label: '实心', note: '彩色底 · 白色图标' },
    { key: 'tint', label: '浅色底', note: '线框 · 同系浅底' },
    { key: 'outline', label: '白色底', note: '线框 · 白底彩字' },
    { key: 'ghost', label: '灰色底', note: '灰底 · 悬停变彩' },
  ];

  const ACTION_ICON_OPTIONS = [
    { key: 'line', label: '线性', note: '1.8px 线性描边' },
    { key: 'duotone', label: '双色', note: '线性 + 浅色块' },
    { key: 'solid', label: '实心', note: '实心图形 + 白色符号' },
    { key: 'soft', label: '圆润', note: '2.2px 圆头粗线' },
  ];

  const DOC_ICON_OPTIONS = [
    { key: 'classic', label: '经典彩色', note: '彩色文件 + 白色标识' },
    { key: 'outline', label: '线性文件', note: '白底线框 + 彩色描边' },
    { key: 'tile', label: '圆角色块', note: '彩色圆角块 + 白色标识' },
    { key: 'duotone', label: '浅彩双色', note: '浅色底 + 同系描边' },
    { key: 'mono', label: '单色页签', note: '白底 + 彩色侧签' },
    { key: 'letter', label: '大写字母', note: '圆角色块 + 大字母 / 符号' },
    { key: 'pureicon', label: '纯图标', note: '彩色底 + 白色图形' },
  ];

  const FOLDER_ICON_OPTIONS = [
    { key: 'classic', label: '经典实心', note: '实心文件夹' },
    { key: 'outline', label: '线性文件夹', note: '白底线框' },
    { key: 'round', label: '圆角实心', note: '圆角文件夹' },
    { key: 'duotone', label: '浅彩双色', note: '浅底 + 描边' },
  ];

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
    system_name: '投资智能体平台',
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
    action_colors: ACTION_COLOR_DEFAULTS,
    action_patterns: ACTION_PATTERN_DEFAULTS,
    action_bg_tones: ACTION_BG_TONE_DEFAULTS,
    action_border_tones: ACTION_BORDER_TONE_DEFAULTS,
    action_fg_tones: ACTION_FG_TONE_DEFAULTS,
    action_sizes: ACTION_SIZE_DEFAULTS,
    action_radii: ACTION_RADIUS_DEFAULTS,
    global_action_colors: GLOBAL_ACTION_COLOR_DEFAULTS,
    global_action_patterns: GLOBAL_ACTION_PATTERN_DEFAULTS,
    action_hover: 'darken',
    action_click: 'press',
    action_bg_tone: 'deep',
    action_border_tone: 'deep',
    action_fg_tone: 'white',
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

  const state = window.__appearanceState || (window.__appearanceState = { config: null, loaded: false });
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HEX = /^#[0-9a-f]{6}$/i;
  const hex = (v, fallback) => (HEX.test(String(v || '')) ? String(v).toLowerCase() : fallback);
  const pick = (v, arr, fallback) => (arr.includes(v) ? v : fallback);
  const rgbOf = (value) => {
    const h = hex(value, '#000000').slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const shade = (value, ratio) => {
    const target = ratio >= 0 ? 255 : 0;
    const p = Math.min(1, Math.abs(ratio));
    return '#' + rgbOf(value).map((n) => Math.round(n + (target - n) * p).toString(16).padStart(2, '0')).join('');
  };
  const readableOn = (value) => {
    const [r, g, b] = rgbOf(value);
    const yiq = (r * 299 + g * 587 + b * 114) / 1000;
    return yiq > 168 ? '#26364d' : '#ffffff';
  };
  state.config = normalize(DEFAULTS);

  function normalize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    const OBJECT_KEYS = ['table_elements', 'action_colors', 'action_patterns', 'action_bg_tones', 'action_border_tones', 'action_fg_tones', 'action_sizes', 'action_radii', 'action_hovers', 'action_clicks', 'action_gaps', 'global_action_colors', 'global_action_patterns', 'global_action_bg_tones', 'global_action_border_tones', 'global_action_fg_tones', 'global_action_sizes', 'global_action_radii', 'global_action_hovers', 'global_action_clicks', 'doc_action_patterns'];
    Object.keys(DEFAULTS).forEach((key) => {
      if (OBJECT_KEYS.includes(key)) return;
      const fallback = DEFAULTS[key];
      if (typeof fallback === 'string') {
        if (key === 'system_name') out[key] = String(src[key] || '').trim().slice(0, 40) || fallback;
        else if (key === 'system_logo') out[key] = String(src[key] || '').trim().slice(0, 600) || fallback;
        else if (key === 'theme_preset') out[key] = pick(src[key], Object.keys(THEMES), fallback);
        else if (key === 'doc_icon_style') out[key] = pick(src[key], ['color', 'line'], fallback);
        else if (key === 'doc_folder_style') out[key] = pick(src[key], ['filled', 'outline'], fallback);
        else if (key === 'doc_icon_set') out[key] = pick(src[key], DOC_ICON_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'doc_folder_set') out[key] = pick(src[key], FOLDER_ICON_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'nav_icon_set') out[key] = pick(src[key], ['line', 'outline', 'geometric', 'glyph', 'plain', 'soft', 'solid'], fallback);
        else if (key === 'nav_primary_icon_set' || key === 'nav_secondary_icon_set') out[key] = pick(src[key], NAV_ICON_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'action_style') out[key] = pick(src[key], ACTION_STYLE_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'action_icon_set') out[key] = pick(src[key], ACTION_ICON_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'action_hover') out[key] = pick(src[key], ACTION_HOVER_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'action_click') out[key] = pick(src[key], ACTION_CLICK_OPTIONS.map((x) => x.key), fallback);
        else if (key === 'action_bg_tone') out[key] = pick(src[key], ACTION_TONE_OPTIONS.bg.map((x) => x[0]), fallback);
        else if (key === 'action_border_tone') out[key] = pick(src[key], ACTION_TONE_OPTIONS.border.map((x) => x[0]), fallback);
        else if (key === 'action_fg_tone') out[key] = pick(src[key], ACTION_TONE_OPTIONS.fg.map((x) => x[0]), fallback);
        else if (key === 'percent_scale') out[key] = pick(src[key], ['pct', 'ratio'], fallback);
        else if (key === 'percent_display') out[key] = pick(src[key], ['number', 'bar'], fallback);
        else if (key === 'amount_negative' || key === 'number_negative') out[key] = pick(src[key], ['sign_same', 'minus_red', 'paren_same', 'paren_red'], fallback);
        else if (key === 'workbench_bubble_me') out[key] = hex(src[key], out.assistant_accent || fallback);
        else if (['doc_icon_color', 'assistant_accent', 'assistant_bg', 'assistant_surface', 'workbench_bubble_other', 'workbench_bubble_agent', 'workbench_chip_file', 'workbench_chip_selection', 'progress_track', 'progress_fill'].includes(key)) out[key] = hex(src[key], fallback);
        else out[key] = fallback;
      } else if (typeof fallback === 'boolean') {
        out[key] = typeof src[key] === 'boolean' ? src[key] : fallback;
      } else {
        out[key] = num(src[key], fallback);
      }
    });
    out.table_elements = {};
    if (!src.doc_icon_set && src.doc_icon_style === 'line') out.doc_icon_set = 'outline';
    if (!src.doc_folder_set && src.doc_folder_style === 'outline') out.doc_folder_set = 'outline';
    Object.keys(DEFAULT_TABLE_ELEMENTS).forEach((key) => {
      const def = DEFAULT_TABLE_ELEMENTS[key];
      const row = src.table_elements && src.table_elements[key] ? src.table_elements[key] : {};
      const size = num(row.size, def.size);
      out.table_elements[key] = {
        size: Math.min(key === 'avatar' ? 64 : 28, Math.max(key === 'avatar' ? 16 : 8, size)),
        color: hex(row.color, def.color),
        bold: typeof row.bold === 'boolean' ? row.bold : def.bold,
        align: pick(row.align, ['left', 'center', 'right'], def.align),
      };
    });
    out.progress_decimals = Math.max(0, Math.min(2, Math.round(out.progress_decimals)));
    out.amount_decimals = Math.max(0, Math.min(4, Math.round(out.amount_decimals)));
    out.number_decimals = Math.max(0, Math.min(4, Math.round(out.number_decimals)));
    out.percent_decimals = Math.max(0, Math.min(3, Math.round(out.percent_decimals)));
    out.action_size = Math.max(18, Math.min(36, out.action_size));
    out.action_radius = Math.max(0, Math.min(14, out.action_radius));
    out.action_gap = Math.max(2, Math.min(14, out.action_gap));
    out.nav_primary_icon_size = Math.max(14, Math.min(26, out.nav_primary_icon_size));
    out.nav_secondary_icon_size = Math.max(12, Math.min(24, out.nav_secondary_icon_size));
    out.workbench_bubble_radius = Math.max(0, Math.min(24, Math.round(out.workbench_bubble_radius)));
    out.graph_autoplay_seconds = Math.max(3, Math.min(60, Math.round(out.graph_autoplay_seconds)));
    const legacyBg = src.action_bg_tones && typeof src.action_bg_tones === 'object' ? src.action_bg_tones.detail : '';
    const legacyBorder = src.action_border_tones && typeof src.action_border_tones === 'object' ? src.action_border_tones.detail : '';
    const legacyFg = src.action_fg_tones && typeof src.action_fg_tones === 'object' ? src.action_fg_tones.detail : '';
    if (!src.action_bg_tone) out.action_bg_tone = pick(legacyBg, ACTION_TONE_OPTIONS.bg.map((x) => x[0]), out.action_bg_tone);
    if (!src.action_border_tone) out.action_border_tone = pick(legacyBorder, ACTION_TONE_OPTIONS.border.map((x) => x[0]), out.action_border_tone);
    if (!src.action_fg_tone) out.action_fg_tone = pick(legacyFg, ACTION_TONE_OPTIONS.fg.map((x) => x[0]), out.action_fg_tone);
    out.progress_radius = Math.max(0, Math.min(999, out.progress_radius));
    out.action_colors = {};
    const colorSrc = src.action_colors && typeof src.action_colors === 'object' ? src.action_colors : {};
    Object.keys(ACTION_COLOR_DEFAULTS).forEach((key) => { out.action_colors[key] = hex(colorSrc[key], ACTION_COLOR_DEFAULTS[key]); });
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
    ACTION_CATEGORIES.forEach((cat) => {
      const pattern = ACTION_PATTERN_LEGACY[patterns[cat.key]] || patterns[cat.key];
      out.action_patterns[cat.key] = pick(pattern, ACTION_PATTERN_KEYS(cat.key), ACTION_PATTERN_DEFAULTS[cat.key]);
      out.action_bg_tones[cat.key] = pick(bgTones[cat.key], ACTION_TONE_OPTIONS.bg.map((x) => x[0]), out.action_bg_tone);
      out.action_border_tones[cat.key] = pick(borderTones[cat.key], ACTION_TONE_OPTIONS.border.map((x) => x[0]), out.action_border_tone);
      out.action_fg_tones[cat.key] = pick(fgTones[cat.key], ACTION_TONE_OPTIONS.fg.map((x) => x[0]), out.action_fg_tone);
      out.action_hovers[cat.key] = pick(hoverMap[cat.key], ACTION_HOVER_OPTIONS.map((x) => x.key), out.action_hover);
      out.action_clicks[cat.key] = pick(clickMap[cat.key], ACTION_CLICK_OPTIONS.map((x) => x.key), out.action_click);
      out.action_sizes[cat.key] = Math.max(18, Math.min(36, num(sizes[cat.key], out.action_size)));
      out.action_radii[cat.key] = Math.max(0, Math.min(14, num(radii[cat.key], out.action_radius)));
      out.action_gaps[cat.key] = Math.max(2, Math.min(14, num(gapMap[cat.key], out.action_gap)));
    });
    out.global_action_colors = {};
    const globalColors = src.global_action_colors && typeof src.global_action_colors === 'object' ? src.global_action_colors : {};
    GLOBAL_ACTION_CATEGORIES.forEach((cat) => {
      out.global_action_colors[cat.key] = hex(globalColors[cat.key], GLOBAL_ACTION_COLOR_DEFAULTS[cat.key]);
    });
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
    GLOBAL_ACTION_CATEGORIES.forEach((cat) => {
      out.global_action_patterns[cat.key] = pick(globalPatterns[cat.key], GLOBAL_ACTION_PATTERN_KEYS(cat.key), GLOBAL_ACTION_PATTERN_DEFAULTS[cat.key]);
      out.global_action_bg_tones[cat.key] = pick(gBgTones[cat.key], ACTION_TONE_OPTIONS.bg.map((x) => x[0]), 'deep');
      out.global_action_border_tones[cat.key] = pick(gBorderTones[cat.key], ACTION_TONE_OPTIONS.border.map((x) => x[0]), 'deep');
      out.global_action_fg_tones[cat.key] = pick(gFgTones[cat.key], ACTION_TONE_OPTIONS.fg.map((x) => x[0]), 'white');
      out.global_action_hovers[cat.key] = pick(gHover[cat.key], ACTION_HOVER_OPTIONS.map((x) => x.key), 'darken');
      out.global_action_clicks[cat.key] = pick(gClick[cat.key], ACTION_CLICK_OPTIONS.map((x) => x.key), 'press');
      out.global_action_sizes[cat.key] = Math.max(18, Math.min(42, num(gSizes[cat.key], 30)));
      out.global_action_radii[cat.key] = Math.max(0, Math.min(16, num(gRadii[cat.key], 8)));
    });
    out.doc_action_patterns = {};
    const docPatterns = src.doc_action_patterns && typeof src.doc_action_patterns === 'object' ? src.doc_action_patterns : {};
    DOC_ACTION_CATEGORIES.forEach((cat) => {
      out.doc_action_patterns[cat.key] = pick(docPatterns[cat.key], (DOC_ACTION_PATTERN_OPTIONS[cat.key] || []).map((x) => x.key), DOC_ACTION_PATTERN_DEFAULTS[cat.key]);
    });
    // 软件操作、表格操作改为组级统一设置：组内所有图标共用一套外观参数，行内只保留图案与色系。
    const unifyGroupMaps = (keys, mapKeys) => {
      if (!keys.length) return;
      mapKeys.forEach((mapKey) => {
        const shared = out[mapKey][keys[0]];
        keys.forEach((key) => { out[mapKey][key] = shared; });
      });
    };
    unifyGroupMaps(ACTION_CATEGORIES.map((cat) => cat.key), ['action_bg_tones', 'action_border_tones', 'action_fg_tones', 'action_sizes', 'action_radii', 'action_hovers', 'action_clicks', 'action_gaps']);
    unifyGroupMaps(GLOBAL_ACTION_CATEGORIES.map((cat) => cat.key), ['global_action_bg_tones', 'global_action_border_tones', 'global_action_fg_tones', 'global_action_sizes', 'global_action_radii', 'global_action_hovers', 'global_action_clicks']);
    return out;
  }

  function progressDigits() {
    const d = Number(state.config && state.config.progress_decimals);
    return Number.isFinite(d) ? Math.max(0, Math.min(2, Math.round(d))) : 1;
  }
  function progressChars() {
    const d = progressDigits();
    return d === 0 ? 4 : d + 5;
  }
  window.uiProgressPct = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return `${n.toFixed(progressDigits())}%`;
  };
  window.uiProgressChars = progressChars;

  function negativeStyle(kind) {
    const cfg = state.config || DEFAULTS;
    const key = kind === 'amount' ? 'amount_negative' : 'number_negative';
    return pick(cfg[key], ['sign_same', 'minus_red', 'paren_same', 'paren_red'], 'sign_same');
  }
  function isNegativeRed(kind) { return /_red$/.test(negativeStyle(kind)); }
  function isParentheses(kind) { return /^paren_/.test(negativeStyle(kind)); }

  function baseNumber(value, decimals, grouping) {
    const fixed = Math.abs(Number(value)).toFixed(decimals);
    const parts = fixed.split('.');
    if (grouping) parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
  function signedNumber(value, decimals, grouping) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const body = baseNumber(n, decimals, grouping);
    if (n >= 0) return body;
    return isParentheses('number') ? `(${body})` : `-${body}`;
  }
  window.uiFormatNumber = (value, opts) => {
    const o = opts || {};
    const cfg = state.config || DEFAULTS;
    return signedNumber(value, Number.isFinite(o.decimals) ? o.decimals : cfg.number_decimals, typeof o.grouping === 'boolean' ? o.grouping : cfg.number_grouping);
  };
  window.uiFormatAmount = (value, opts) => {
    const o = opts || {};
    const cfg = state.config || DEFAULTS;
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const body = baseNumber(n, Number.isFinite(o.decimals) ? o.decimals : cfg.amount_decimals, typeof o.grouping === 'boolean' ? o.grouping : cfg.amount_grouping);
    const symbol = o.currency === false ? '' : '¥';
    if (n >= 0) return `${symbol}${body}`;
    return isParentheses('amount') ? `(${symbol}${body})` : `-${symbol}${body}`;
  };
  window.uiNegativeClass = (value, kind) => (Number(value) < 0 && isNegativeRed(kind || 'number') ? 'ui-neg' : '');
  window.uiFormatPercent = (value, opts) => {
    const o = opts || {};
    const cfg = state.config || DEFAULTS;
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const scaled = cfg.percent_scale === 'ratio' ? n * 100 : n;
    const digits = Number.isFinite(o.decimals) ? o.decimals : cfg.percent_decimals;
    return `${scaled.toFixed(digits)}${cfg.percent_space ? ' ' : ''}%`;
  };
  window.uiPercentBar = (value, opts) => {
    const o = opts || {};
    const cfg = state.config || DEFAULTS;
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const width = Math.max(4, Math.min(160, Number.isFinite(o.width) ? o.width : (Number(cfg.progress_width) || 30)));
    const height = Math.max(1, Math.min(10, Number.isFinite(o.height) ? o.height : (Number(cfg.progress_height) || 6)));
    const pct = Math.max(0, Math.min(100, n));
    const label = window.uiFormatPercent(n);
    return `<span class="ui-percent-bar" role="img" aria-label="${label}" title="${label}" style="width:${width}px;height:${height}px;background:${cfg.progress_track}"><i style="width:${pct}%;background:${cfg.progress_fill}"></i></span>`;
  };

  function themeOf(key) {
    return THEMES[key] || THEMES.ocean;
  }

  function applyTheme(key) {
    const t = themeOf(key);
    const root = document.documentElement;
    root.style.setProperty('--brand', t.brand);
    root.style.setProperty('--brand-dark', t.dark);
    root.style.setProperty('--brand-soft', t.soft);
    root.style.setProperty('--ui-blue', t.blue);
    root.style.setProperty('--ui-blue-dark', t.blueDark);
    root.style.setProperty('--nav-dark', t.nav);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', '#10233f');
  }

  function applyBrand() {
    const cfg = state.config || DEFAULTS;
    document.title = cfg.system_name;
    document.querySelectorAll('.brand').forEach((brand) => {
      Array.from(brand.childNodes).forEach((n) => {
        if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim()) n.nodeValue = cfg.system_name;
      });
      const heading = brand.querySelector('h1, span');
      if (heading && heading.children.length === 0 && heading.textContent.trim()) heading.textContent = cfg.system_name;
      const img = brand.querySelector('img.mark-img, img');
      if (img && cfg.system_logo) img.setAttribute('src', cfg.system_logo);
    });
  }

  function apply(config) {
    const cfg = normalize(config);
    state.config = cfg;
    const root = document.documentElement;
    root.style.setProperty('--ui-logo-size', cfg.logo_size + 'px');
    root.style.setProperty('--ui-logo-radius', cfg.logo_radius + 'px');
    root.style.setProperty('--ui-logo-font', cfg.logo_font + 'px');
    root.style.setProperty('--ui-filter-width', cfg.filter_width + 'px');
    root.style.setProperty('--ui-filter-font', cfg.filter_font + 'px');
    root.style.setProperty('--ui-search-width', cfg.search_width + 'px');
    root.style.setProperty('--ui-search-font', cfg.search_font + 'px');
    root.style.setProperty('--ui-table-primary', cfg.table_primary + 'px');
    root.style.setProperty('--ui-table-secondary', cfg.table_secondary + 'px');
    root.style.setProperty('--ui-table-tag', cfg.table_tag + 'px');
    root.style.setProperty('--ui-table-header', cfg.table_header + 'px');
    root.style.setProperty('--ui-progress-width', cfg.progress_width + 'px');
    root.style.setProperty('--ui-progress-height', cfg.progress_height + 'px');
    root.style.setProperty('--ui-progress-chars', String(progressChars()));
    root.style.setProperty('--ui-progress-radius', cfg.progress_radius + 'px');
    root.style.setProperty('--ui-progress-track', cfg.progress_track);
    root.style.setProperty('--ui-progress-fill', cfg.progress_fill);
    root.style.setProperty('--ui-act-size', cfg.action_size + 'px');
    root.style.setProperty('--ui-act-radius', cfg.action_radius + 'px');
    root.style.setProperty('--ui-act-gap', cfg.action_gap + 'px');
    Object.keys(cfg.action_colors || {}).forEach((key) => root.style.setProperty(`--ui-act-${key}`, cfg.action_colors[key]));
    Object.keys(cfg.global_action_colors || {}).forEach((key) => root.style.setProperty(`--ui-gact-${key}`, cfg.global_action_colors[key]));
    const gactIconUrl = (kind, color) => {
      const svg = globalActionSvg(kind).replace(/currentColor/g, color || '#fff');
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    };
    root.style.setProperty('--ui-gact-add-icon', gactIconUrl('add', '#fff'));
    root.style.setProperty('--ui-gact-search-icon', gactIconUrl('search', cfg.global_action_colors.search || '#64748b'));
    root.style.setProperty('--ui-gact-filter-icon', gactIconUrl('filter', cfg.global_action_colors.filter || '#64748b'));
    root.style.setProperty('--ui-gact-sort-icon', gactIconUrl('sort', cfg.global_action_colors.sort || '#64748b'));
    root.style.setProperty('--ui-gact-attach-icon', gactIconUrl('attach', cfg.global_action_colors.attach || '#6b7280'));
    root.style.setProperty('--ui-gact-send-icon', gactIconUrl('send', '#fff'));
    root.style.setProperty('--ui-gact-copy-icon', gactIconUrl('copy', cfg.global_action_colors.copy || '#2459b6'));
    root.style.setProperty('--ui-table-cell-pad', cfg.table_cell_pad + 'px');
    root.style.setProperty('--ui-table-head-pad', cfg.table_head_pad + 'px');
    root.style.setProperty('--ui-table-radius', cfg.table_radius + 'px');
    root.style.setProperty('--ui-control-height', cfg.control_height + 'px');
    root.style.setProperty('--ui-card-pad', cfg.card_pad + 'px');
    root.style.setProperty('--doc-icon-size', cfg.doc_icon_size + 'px');
    root.style.setProperty('--doc-icon-color', cfg.doc_icon_color);
    root.style.setProperty('--asz-accent', cfg.assistant_accent);
    root.style.setProperty('--asz-accent-dark', shade(cfg.assistant_accent, -0.14));
    root.style.setProperty('--asz-accent-soft', shade(cfg.assistant_accent, 0.9));
    root.style.setProperty('--asz-accent-rgb', rgbOf(cfg.assistant_accent).join(','));
    root.style.setProperty('--asz-bg', cfg.assistant_bg);
    root.style.setProperty('--asz-surface', cfg.assistant_surface);
    root.style.setProperty('--asz-font-size', cfg.assistant_font_size + 'px');
    root.style.setProperty('--asz-title-size', cfg.assistant_title_size + 'px');
    root.style.setProperty('--wb-accent', cfg.assistant_accent);
    root.style.setProperty('--wb-accent-dark', shade(cfg.assistant_accent, -0.14));
    root.style.setProperty('--wb-accent-soft', shade(cfg.assistant_accent, 0.9));
    root.style.setProperty('--wb-accent-line', shade(cfg.assistant_accent, 0.55));
    root.style.setProperty('--wb-bg', cfg.assistant_bg);
    root.style.setProperty('--wb-surface', cfg.assistant_surface);
    root.style.setProperty('--wb-font-size', cfg.assistant_font_size + 'px');
    root.style.setProperty('--wb-title-size', cfg.assistant_title_size + 'px');
    root.style.setProperty('--wb-bubble-me', cfg.workbench_bubble_me);
    root.style.setProperty('--wb-bubble-me-dark', shade(cfg.workbench_bubble_me, -0.16));
    root.style.setProperty('--wb-bubble-me-fg', readableOn(cfg.workbench_bubble_me));
    root.style.setProperty('--wb-bubble-other', cfg.workbench_bubble_other);
    root.style.setProperty('--wb-bubble-other-fg', readableOn(cfg.workbench_bubble_other));
    root.style.setProperty('--wb-bubble-other-border', shade(cfg.workbench_bubble_other, -0.09));
    root.style.setProperty('--wb-bubble-agent', cfg.workbench_bubble_agent);
    root.style.setProperty('--wb-bubble-agent-fg', readableOn(cfg.workbench_bubble_agent));
    root.style.setProperty('--wb-bubble-agent-border', shade(cfg.workbench_bubble_agent, -0.09));
    root.style.setProperty('--wb-bubble-radius', cfg.workbench_bubble_radius + 'px');
    root.style.setProperty('--wb-chip-file', cfg.workbench_chip_file);
    root.style.setProperty('--wb-chip-file-fg', readableOn(cfg.workbench_chip_file));
    root.style.setProperty('--wb-chip-file-border', shade(cfg.workbench_chip_file, -0.11));
    root.style.setProperty('--wb-chip-file-tag', shade(cfg.workbench_chip_file, -0.16));
    root.style.setProperty('--wb-chip-file-tag-fg', readableOn(shade(cfg.workbench_chip_file, -0.16)));
    root.style.setProperty('--wb-chip-selection', cfg.workbench_chip_selection);
    root.style.setProperty('--wb-chip-selection-fg', readableOn(cfg.workbench_chip_selection));
    root.style.setProperty('--wb-chip-selection-border', shade(cfg.workbench_chip_selection, -0.11));
    root.style.setProperty('--wb-chip-selection-tag', shade(cfg.workbench_chip_selection, -0.16));
    root.style.setProperty('--wb-chip-selection-tag-fg', readableOn(shade(cfg.workbench_chip_selection, -0.16)));
    root.style.setProperty('--ui-avatar-size', cfg.table_elements.avatar.size + 'px');
    root.style.setProperty('--ui-avatar-ring', cfg.table_elements.avatar.color);
    root.style.setProperty('--ui-avatar-font-weight', cfg.table_elements.avatar.bold ? '700' : '600');
    applyTheme(cfg.theme_preset);
    document.body.classList.toggle('doc-ext-off', !cfg.doc_show_ext);
    document.body.classList.toggle('app-hide-win-frame', Boolean(cfg.hide_win_frame));
    document.body.dataset.docFolderStyle = cfg.doc_folder_style;
    document.body.dataset.actionStyle = cfg.action_style;
    document.body.dataset.actionIcons = cfg.action_icon_set;
    document.body.dataset.navIcons = cfg.nav_primary_icon_set;
    document.body.dataset.navSecondaryIcons = cfg.nav_secondary_icon_set;
    root.style.setProperty('--nav-primary-size', cfg.nav_primary_icon_size + 'px');
    root.style.setProperty('--nav-secondary-size', cfg.nav_secondary_icon_size + 'px');
    document.body.dataset.actHover = cfg.action_hover;
    document.body.dataset.actClick = cfg.action_click;
    document.body.dataset.docIcons = cfg.doc_icon_set;
    document.body.dataset.progressValue = cfg.progress_show_value ? 'on' : 'off';
    applyActionIconSet();
    applyBrand();
    applyTableElementStyles();
    if (typeof window.applyNavIconStyle === 'function') window.applyNavIconStyle();
    applyCustomGlobalActionStyles();
    if (typeof window.decorateAppActions === 'function') window.decorateAppActions(document, { force: true });
  }

  function token() {
    try { return localStorage.getItem('oa_token') || ''; } catch { return ''; }
  }

  async function request(path, opts) {
    const t = token();
    const res = await fetch('/api' + path, {
      method: (opts && opts.method) || 'GET',
      headers: {
        'content-type': 'application/json',
        ...(t ? { authorization: 'Bearer ' + t } : {}),
      },
      body: opts && opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '请求失败');
    return data.data || {};
  }

  async function uploadLogo(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', headers: token() ? { authorization: 'Bearer ' + token() } : {}, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '上传失败');
    return data.file_url;
  }

  async function load(force) {
    if (state.loaded && !force) return state.config;
    try {
      const data = await request('/appearance-settings');
      apply(data.config || DEFAULTS);
      state.loaded = true;
    } catch {
      apply(DEFAULTS);
    }
    return state.config;
  }

  window.applyAppearanceSettings = load;
  window.applyAppearanceBrand = applyBrand;

  function toast(msg, kind) {
    if (typeof window.kbTip === 'function') return window.kbTip(msg, kind);
    const el = document.createElement('div');
    el.textContent = msg;
    el.style.cssText = 'position:fixed;left:50%;top:22px;transform:translateX(-50%);z-index:99999;padding:9px 14px;border-radius:8px;font-size:12px;color:#153b22;background:#e4f7ea;box-shadow:0 6px 22px rgba(0,0,0,.18)';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  /* ------------------------------------------------ 表格操作图标 */
  const ACT_CATEGORY = {
    info: 'detail', detail: 'detail',
    /* 「进入协同」这类行操作沿用 share 分类的连接节点图案 */
    collab: 'share',
    copy: 'copy',
    quote: 'quote',
    share: 'share',
    'mail-delete': 'delete',
    edit: 'edit', save: 'edit',
    invoice: 'invoice',
    book: 'book',
    ban: 'disable', stop: 'disable', disable: 'disable',
    play: 'enable', restart: 'enable', unarchive: 'enable', enable: 'enable',
    delete: 'delete',
    check: 'approve', approve: 'approve', ok: 'approve',
    close: 'reject', reject: 'reject', cancel: 'reject',
    withdraw: 'withdraw',
    undo: 'withdraw', download: 'detail',
    reset: 'reset', refresh: 'reset',
    run: 'run',
  };

  const GLOBAL_ACT_KIND = {
    edit: 'edit', pencil: 'edit',
    save: 'save', confirm: 'save',
    settings: 'settings', setting: 'settings', config: 'settings', preference: 'settings',
    download: 'download', export: 'download',
    upload: 'upload', import: 'upload', attach: 'attach',
    delete: 'delete', remove: 'delete', trash: 'delete',
    archive: 'archive', unarchive: 'archive',
    history: 'history', record: 'history', log: 'history',
    add: 'add', plus: 'add', new: 'add', create: 'add',
    zoomOut: 'zoomOut', 'zoom-out': 'zoomOut', zoomout: 'zoomOut',
    chat: 'chat', newchat: 'chat', assistant: 'chat',
    collab: 'collab', collaborate: 'collab',
    copy: 'copy', duplicate: 'copy',
    quote: 'quote', cite: 'quote', reference: 'quote', 'quote-bubble': 'quote',
    search: 'search', find: 'search',
    filter: 'filter', funnel: 'filter',
    sort: 'sort', order: 'sort',
    preview: 'preview',
    stats: 'stats', chart: 'stats', analytics: 'stats', report: 'stats',
    shot: 'shot', screenshot: 'shot', capture: 'shot',
    focus: 'focus', zen: 'focus',
    print: 'print',
    back: 'back', return: 'back',
    next: 'next', forward: 'next',
    down: 'down', caret: 'down',
    send: 'send',
    close: 'close', cancel: 'cancel', exit: 'exit', quit: 'exit',
    refresh: 'refresh', reload: 'refresh', reset: 'refresh', undo: 'refresh',
    progress: 'progress', advance: 'progress',
    terminate: 'terminate', stop: 'terminate',
    vote: 'vote', poll: 'vote',
    submit: 'submit',
    approve: 'approve',
    reject: 'reject',
    run: 'run',
    simulate: 'simulate', sim: 'simulate',
  };

  const LINE_ICONS = {
    info: '<path d="M7 3.6h6.3L18.8 9v11.4H7V3.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M13.3 4v5.2h5.2M9.7 12.2h5.4M9.7 15.3h4.3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    edit: '<path d="M4.2 19.8h4L19 9.1a2.15 2.15 0 00-3-3L5.2 16.8l-1 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14.2 7.7l3 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'invoice-receipt': '<path d="M6 3.6h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4v-17z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 8h6M9 11.2h6M9 14.4h3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'invoice-file': '<path d="M6.2 3.6h7l4.8 4.8v12h-11.8v-16.8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13 3.9v4.9h4.7M8.8 12h6.4M8.8 15.1h6.4M8.8 18.2h3.7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'invoice-yuan': '<path d="M5.4 4.2h13.2v15.6H5.4V4.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 7.2v8.2M8.4 10.2 12 13.2l3.6-3M8.8 16.2h6.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'invoice-stamp': '<path d="M8.6 4.4h6.8v5.3l-1.5 2.1h-3.8L8.6 9.7V4.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M6.1 12.2h11.8v3.6H6.1zM4.8 18.8h14.4M7.2 19.4v-1.6M16.8 19.4v-1.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'invoice-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">票</text>',
    ban: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6.4 17.6L17.6 6.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    play: '<path d="M8 5.1l10.5 6.9-10.5 6.9V5.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    delete: '<path d="M5 7.2h14M9.2 7.2V4.6h5.6v2.6M7.2 7.2l.9 12.4h7.8L16.8 7.2M10 10.6v5.9M14 10.6v5.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    check: '<path d="M4.8 12.6l4.9 4.8L19.4 6.7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M5.2 5.2l13.6 13.6M18.8 5.2L5.2 18.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    'share-nodes': '<circle cx="18" cy="5.5" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="6" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="18.5" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.3 10.8l7.4-4M8.3 13.2l7.4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'share-arrow': '<path d="M13 5h6v6M19 5l-8.6 8.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M18 14.4V18a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'share-paper-plane': '<path d="M4 11.4 20 4l-7.4 16-2.1-6.5L4 11.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10.5 13.5 20 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'share-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">享</text>',
    'book-ticket': '<path d="M4.4 7.2h15.2v3.1a1.7 1.7 0 0 0 0 3.4v3.1H4.4v-3.1a1.7 1.7 0 0 0 0-3.4V7.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14.6 8.2v1.5M14.6 11.2v1.6M14.6 14.3v1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="1.6 1.8"/>',
    'book-plane': '<path d="M21 3.6 3.7 10.4l6.2 2.2 2.2 6.2L21 3.6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m9.9 12.6 4.4-4.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'book-train': '<rect x="5.6" y="3.8" width="12.8" height="14.4" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.9 9.2h12.2M9 14.8h6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="8.8" cy="6.4" r="1" fill="currentColor"/><circle cx="15.2" cy="6.4" r="1" fill="currentColor"/><path d="m7.6 18.2-1.2 2M16.4 18.2l1.2 2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'book-hotel': '<path d="M3.8 18.6V8.2M3.8 15h16.4v3.6M20.2 15v-2.2a2.2 2.2 0 0 0-2.2-2.2h-6.4V15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7.4" cy="11.6" r="1.7" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    'book-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">订</text>',
  };
  Object.assign(LINE_ICONS, {
    'detail-info': '<circle cx="12" cy="12" r="8.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 11v5.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="7.9" r="1" fill="currentColor"/>',
    'detail-file': '<path d="M6.5 3.5h7.1l4.9 4.9v12.1h-12V3.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.2 3.8v5h5M9.2 12.2h5.6M9.2 15.3h4.3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'detail-letter': '<text x="12" y="17.4" text-anchor="middle" font-size="16" font-weight="700" font-family="Georgia, serif" font-style="italic" fill="currentColor">i</text>',
    'detail-eye': '<path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6S2.8 12 2.8 12z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.7" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    'detail-open': '<path d="M18.2 18.2 6 6M6 10.4V6h4.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'detail-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">详</text>',
    'copy-clipboard': '<rect x="5.6" y="4.6" width="12.8" height="15.2" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="9" y="2.8" width="6" height="3.3" rx="1.4" fill="currentColor"/><path d="M9.2 10.3h5.6M9.2 13.4h5.6M9.2 16.5h3.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'copy-pages': '<rect x="8.2" y="6.2" width="10.1" height="13" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.7 17.8V5.5c0-.8.7-1.5 1.5-1.5h8.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'copy-document': '<path d="M6.4 3.7h6.3l4.7 4.7v11.2H6.4V3.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.5 4v4.7h4.6M9 12.2h5.4M9 15.1h3.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M15.3 15.2v4.2M13.2 17.3h4.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'copy-lines': '<path d="M8.3 6.3h9.2M8.3 9.9h9.2M8.3 13.5h5.8M8.3 17.1h4.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="3.2" y="4.1" width="3.1" height="15" rx="1.5" fill="currentColor" opacity=".3"/>',
    'copy-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">复</text>',
    'quote-bubble': '<path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.3 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1M14.8 8.3c-.8 0-1.4.6-1.4 1.4s.6 1.4 1.4 1.4h1v.6c0 .6-.4 1-.9 1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
    'quote-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">引</text>',
    'doc-quote-mark': '<g transform="translate(24 0) scale(-1 1)"><path d="M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.667-1.333 4.333-4 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.667-1.333 4.333-4 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g>',
    'doc-more-dots': '<path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>',
    'doc-more-bars': '<path d="M5 7.2h14M5 12h14M5 16.8h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'doc-more-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">操</text>',
    'edit-pencil': LINE_ICONS.edit,
    'edit-square': '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.2 15.8h3.3L17 10.3a1.7 1.7 0 00-2.4-2.4l-5.5 5.5-.9 2.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
    'edit-sliders': '<path d="M4 7h16M4 12h16M4 17h16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="7" r="2.1" fill="#fff" stroke="currentColor" stroke-width="1.7"/><circle cx="15" cy="12" r="2.1" fill="#fff" stroke="currentColor" stroke-width="1.7"/><circle cx="10" cy="17" r="2.1" fill="#fff" stroke="currentColor" stroke-width="1.7"/>',
    'edit-copy': '<rect x="8" y="6" width="10.2" height="13.2" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.8 17.8V5.5c0-.8.7-1.5 1.5-1.5h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'edit-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">编</text>',
    'settings-gear': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    'settings-sliders': '<path d="M4 7h7M15 7h5M4 17h5M13 17h7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="13" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="11" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    'settings-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">设</text>',
    'disable-ban': LINE_ICONS.ban,
    'disable-pause': '<rect x="7" y="5.2" width="3.6" height="13.6" rx="1.8" fill="currentColor"/><rect x="13.4" y="5.2" width="3.6" height="13.6" rx="1.8" fill="currentColor"/>',
    'disable-lock': '<rect x="5.2" y="10" width="13.6" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.2 10V7.3a3.8 3.8 0 017.6 0V10M12 14v2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'disable-power': '<path d="M12 3.5v7.2M7.2 5.7a7.2 7.2 0 108.6 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'disable-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">停</text>',
    'enable-play': LINE_ICONS.play,
    'enable-check-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 12.2l3 3 6-6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'enable-unlock': '<rect x="5.2" y="10" width="13.6" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.2 10V7.3a3.8 3.8 0 017.1-1.8M12 14v2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'enable-power': '<path d="M12 3.5v7.2M7.2 5.7a7.2 7.2 0 108.6 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'enable-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">启</text>',
    'delete-trash': LINE_ICONS.delete,
    'delete-x-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.7 8.7l6.6 6.6M15.3 8.7l-6.6 6.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'delete-eraser': '<path d="M4.6 16.2 14.1 6.7a2.1 2.1 0 013 3l-7.3 7.3H6.4L4.6 16.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10.5 10.3l3 3M6 20h13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'delete-minus-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7.8 12h8.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    'delete-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">删</text>',
    'approve-check': LINE_ICONS.check,
    'approve-check-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 12.2l3 3 6-6.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'approve-thumb': '<path d="M8.2 10.2 11 4.2a2 2 0 013.9.8v4h4.2a2 2 0 011.9 2.5l-1.4 5.2a2 2 0 01-1.9 1.5H8.2v-8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.2 10.2H4.1V18h4.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'approve-stamp': '<path d="M8.6 5.2h6.8v5.1l-1.6 2h-3.6l-1.6-2V5.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M6.2 12.3h11.6v3.8H6.2zM5 18.8h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>',
    'approve-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">通</text>',
    'reject-x': LINE_ICONS.close,
    'reject-x-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.7 8.7l6.6 6.6M15.3 8.7l-6.6 6.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'reject-thumb-down': '<g transform="rotate(180 12 12)"><path d="M8.2 10.2 11 4.2a2 2 0 013.9.8v4h4.2a2 2 0 011.9 2.5l-1.4 5.2a2 2 0 01-1.9 1.5H8.2v-8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.2 10.2H4.1V18h4.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></g>',
    'reject-undo': '<path d="M8.2 7.2H14a4.6 4.6 0 010 9.2H9.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M8.8 4.1 5.6 7.2l3.2 3.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'reject-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">驳</text>',
    'cancel-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">取</text>',
    'withdraw-undo': '<path d="M8.2 7.2H14a4.6 4.6 0 010 9.2H9.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M8.8 4.1 5.6 7.2l3.2 3.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'withdraw-return': '<path d="M5.4 11.2 9.1 7.5M5.4 11.2l3.7 3.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.4 11.2h8.2a4.8 4.8 0 010 9.6H9.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'withdraw-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.3 10.6h7.4M12 7.2v6.8M9.5 12.2l2.5 2.6 2.5-2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'withdraw-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">撤</text>',
    'reset-circular': '<path d="M19.2 9.2a7.6 7.6 0 1 0 .2 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M19.6 5.4v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'reset-rotate': '<path d="M18.7 8.7a7.1 7.1 0 1 0 1 5.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M19.2 5.2v3.9h-3.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.1" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    'reset-undo': '<path d="M8 7.2h6a4.9 4.9 0 0 1 0 9.8H9.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M9.1 3.9 5.8 7.2l3.3 3.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'reset-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">重</text>',
    'save-floppy': '<path d="M4.5 5.2h12.8l2.2 2.2v11.4H4.5V5.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.2 5.4v5.1h7.2V5.4M8.4 18.6v-5.4h7.2v5.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'save-check': '<path d="M4.5 5.2h12.8l2.2 2.2v11.4H4.5V5.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.2 5.4v4.8h7.2V5.4M8.2 16.6l2.4 2.1 4.6-4.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'save-arrow': '<path d="M4.6 4.8h14.8v14.4H4.6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 7.4v7.2M9.2 12l2.8 2.8 2.8-2.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'save-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">存</text>',
    'download-line': '<path d="M12 4.2v11.2M7.8 11.2 12 15.4l4.2-4.2M5 19.5h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'download-tray': '<path d="M12 4v9.4M8.5 10.2 12 13.7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.8 15.2v4.4h14.4v-4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'download-file': '<path d="M6.2 3.6h6.4l4.8 4.8v6.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.4 3.9v4.8h4.7M12 12.2v7M9.4 16.4l2.6 2.6 2.6-2.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'download-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">下</text>',
    'upload-line': '<path d="M12 19.2V8M7.8 12.2 12 8l4.2 4.2M5 4.5h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'upload-tray': '<path d="M12 14.8V5.4M8.5 8.8 12 5.3l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.8 15.2v4.4h14.4v-4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'upload-cloud': '<path d="M7.2 17.4h9.5a3.4 3.4 0 0 0 .5-6.8A5.4 5.4 0 0 0 6.7 9.3a4.1 4.1 0 0 0 .5 8.1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 15.4v-5M9.8 12.4 12 10.2l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'upload-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">上</text>',
    'attach-clip': '<path d="M18.8 10.7l-6.4 6.4a4.6 4.6 0 0 1-6.5-6.5l7.1-7.1a3.1 3.1 0 0 1 4.4 4.4l-7.1 7.1a1.6 1.6 0 0 1-2.3-2.3l6.4-6.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'attach-cloud': '<path d="M7.2 17.4h9.5a3.4 3.4 0 0 0 .5-6.8A5.4 5.4 0 0 0 6.7 9.3a4.1 4.1 0 0 0 .5 8.1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 15.6v-5.2M9.8 12.6 12 10.4l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'attach-tray': '<path d="M12 14.8V5.4M8.5 8.8 12 5.3l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.8 15.2v4.4h14.4v-4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'attach-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">附</text>',
    'archive-box': '<rect x="4" y="5" width="16" height="4.2" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M5.3 9.2h13.4v9.5H5.3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.7 12.4h4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'archive-tray': '<path d="M4.3 8.2h15.4v3.2H4.3zM5.6 11.4h12.8v7.3H5.6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 6.2V2.9M9.8 5.1 12 2.9l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'archive-folder': '<path d="M3.6 6.4h6l2 2.2h8.8v9.8H3.6V6.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.4 12.2h7.2M10 14.9h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'archive-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">归</text>',
    'add-plus': '<path d="M12 4.5v15M4.5 12h15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    'add-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.6v8.8M7.6 12h8.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'add-square': '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.8v8.4M7.8 12h8.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'add-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">新</text>',
    'zoom-minus': '<path d="M4.5 12h15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    'zoom-minus-circle': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7.6 12h8.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'zoom-minus-square': '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7.8 12h8.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'zoom-minus-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">缩</text>',
    'chat-bubble-plus': '<path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 7.4v5.2M9.4 10h5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'chat-bubble-dots': '<path d="M4.2 4.6h15.6v11.2H9.6L4.2 20V4.6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8.6" cy="10.2" r="1.05" fill="currentColor"/><circle cx="12" cy="10.2" r="1.05" fill="currentColor"/><circle cx="15.4" cy="10.2" r="1.05" fill="currentColor"/>',
    'chat-square-plus': '<rect x="3.8" y="4.2" width="16.4" height="12.2" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8.2 16.4v3.4l3.4-3.4M12 7.2v6M9 10.2h6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'chat-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">聊</text>',
    'collab-link': '<circle cx="8.4" cy="8.4" r="2.8" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="15.6" cy="15.6" r="2.8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.7 10.7l2.6 2.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'collab-nodes': '<circle cx="12" cy="5.4" r="2.3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="5.5" cy="17.4" r="2.3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18.5" cy="17.4" r="2.3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M10.6 7.5 6.9 15.3M13.4 7.5l3.7 7.8M7.8 17.4h8.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'collab-people': '<circle cx="9" cy="8.2" r="2.9" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.9 18.6a5.1 5.1 0 0 1 10.2 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="17.2" cy="9.2" r="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.2 18.6a4.2 4.2 0 0 1 5.1-3.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'collab-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">协</text>',
    'search-magnifier': '<circle cx="10.8" cy="10.8" r="5.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 15l5.2 5.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'search-circle': '<circle cx="11" cy="11" r="6.2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="11" cy="11" r="2.3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M15.5 15.5 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'search-scan': '<path d="M8 4H4v4M16 4h4v4M20 16v4h-4M8 20H4v-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="11.3" cy="11.3" r="3.1" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M13.6 13.6 17 17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'search-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">搜</text>',
    'filter-funnel': '<path d="M3.8 5.5h16.4L14 13.1v6.7l-4-2.2v-4.5L3.8 5.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    'filter-funnel-line': '<path d="M4.2 5.2h15.6M6.4 9.4h11.2M8.8 13.6h6.4M10.6 17.8h2.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'filter-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">筛</text>',
    'sort-arrows': '<path d="M8 4.5v15M4.8 7.7 8 4.5l3.2 3.2M16 19.5v-15M12.8 16.3l3.2 3.2 3.2-3.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'sort-bars': '<path d="M5.2 6.2h13.6M7.4 12h9.2M9.6 17.8h4.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'sort-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">排</text>',
    'next-arrow': '<path d="M4 12h15.6M13.3 5.9 19.6 12l-6.3 6.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'next-chevron': '<path d="m8.6 4.6 7.4 7.4-7.4 7.4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    'next-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">下</text>',
    'down-chevron': '<path d="m4.6 8.4 7.4 7.4 7.4-7.4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
    'down-triangle': '<path d="M6.2 9h11.6L12 16.2 6.2 9Z" fill="currentColor"/>',
    'down-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">展</text>',
    'send-plane': '<path d="M3.5 11.4 20.4 4.2l-6.9 16.3-2.8-6.6-7.2-2.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M20 4.5 10.7 14" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    'send-arrow': '<path d="M4.2 12h14.6M13.5 6.8 19 12l-5.5 5.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'send-paper': '<path d="M4.2 5.4h11.1l4.3 4.3v8.9H4.2V5.4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15.2 5.7v4.4h4.2M8 13.2h6.6M8 16h4.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M17.2 14.2v5M15.4 17.4l1.8 1.8 1.8-1.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    'send-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">发</text>',
    'refresh-arrows': '<path d="M19.2 9.2a7.6 7.6 0 1 0 .2 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M19.6 5.4v4.2h-4.2M4.8 14.8a7.6 7.6 0 0 0 4 4.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'refresh-rotate': '<path d="M18.7 8.7a7.1 7.1 0 1 0 1 5.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M19.2 5.2v3.9h-3.9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'refresh-sync': '<path d="M6.2 8.4a6.5 6.5 0 0 1 10.8.4M17.8 15.6a6.5 6.5 0 0 1-10.8-.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M18.3 4.8v4h-4M5.7 19.2v-4h4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'refresh-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">刷</text>',
    'progress-arrow': '<path d="M3.8 12h15.6M13.7 6.4 19.4 12l-5.7 5.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'progress-flag': '<path d="M6.5 20V4.2M7.1 4.6h10.8l-2.3 4.1 2.3 4.1H7.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
    'progress-rocket': '<path d="M12 2.8c1.7 2.6 2.6 5.8 2.6 9.3v3.6l2.6 2.8v1.7l-3.7-.6-1.4 3H11.9l-1.4-3-3.7.6v-1.7l2.6-2.8v-3.6c0-3.5.9-6.7 2.6-9.3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="8.3" r="1.5" fill="currentColor"/>',
    'progress-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">推</text>',
    'terminate-stop': '<rect x="6.2" y="6.2" width="11.6" height="11.6" rx="2.3" fill="currentColor"/>',
    'terminate-ban': LINE_ICONS.ban,
    'terminate-octagon': '<path d="M8.1 3.4h7.8l4.7 4.7v7.8l-4.7 4.7H8.1l-4.7-4.7V8.1l4.7-4.7z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M8.4 12h7.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    'terminate-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">止</text>',
    'vote-ballot': '<path d="M4.4 11.1h15.2v8.7H4.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M7.2 11.1V5.2h9.6v5.9M9.1 8.1l1.9 1.9 3.8-3.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'vote-bars': '<path d="M4.8 19.4v-5.2M10 19.4V9.6M15.2 19.4v-3.6M20.2 19.4V5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12.5 4.1h7.4v3.3h-7.4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
    'vote-hand': '<path d="M8.4 12.2V5.7a1.6 1.6 0 0 1 3.2 0v5M11.6 10.7V4.4a1.6 1.6 0 0 1 3.2 0v6.3M14.8 10.7V6.1a1.6 1.6 0 0 1 3.2 0v7.4a5.7 5.7 0 0 1-5.7 5.7h-1a5.7 5.7 0 0 1-4.4-2.1l-2.1-2.7a1.6 1.6 0 0 1 2.4-2.1l1.2 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    'vote-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">投</text>',
    'submit-tray': '<path d="M12 3.6v9M8.6 9.2 12 12.6l3.4-3.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.2 13.6v5.6h15.6v-5.6h-4.2l-1.4 2.1H9.8l-1.4-2.1H4.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'submit-doc': '<path d="M6.2 3.5h6.6l4.9 4.9v7.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12.6 3.8v4.8h4.7M6.2 3.5v17h7.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M13.2 17.2l2.1 2.1 4.2-4.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'submit-arrow': '<path d="M4.2 4.1h11.2M4.2 19.9h11.2M17.3 8.2l2.5 3.8-2.5 3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 11.4h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'submit-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">提</text>',
    'doc-view-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">查</text>',
    'doc-unlink': '<path d="M9.2 8.4 7.1 6.3a3.2 3.2 0 0 0-4.5 4.5l2.9 2.9a3.2 3.2 0 0 0 4.5 0l1.5-1.5M14.8 15.6l2.1 2.1a3.2 3.2 0 0 0 4.5-4.5l-2.9-2.9a3.2 3.2 0 0 0-4.5 0l-1.5 1.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 20 20 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    'doc-unlink-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">解</text>',
    'doc-project-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">项</text>',
    'run-play': '<path d="M8 5.1l10.5 6.9-10.5 6.9V5.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4.2 8.2h2.1M3.4 12h2.9M4.2 15.8h2.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'run-circle': '<circle cx="12" cy="12" r="8.3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 8.4l5.8 3.6-5.8 3.6V8.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'run-bolt': '<path d="M13.8 2.8 5.2 13h5.2l-1 8.2 8.8-10.5h-5.3l.9-7.9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'run-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">运</text>',
    'simulate-flask': '<path d="M9.3 3.5h5.4M10.2 3.5v5.1L5.4 17.8a2 2 0 0 0 1.8 2.9h9.6a2 2 0 0 0 1.8-2.9l-4.8-9.2V3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7.2 14.4h9.6" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10.3" cy="17.1" r=".9" fill="currentColor"/><circle cx="13.9" cy="16.6" r=".7" fill="currentColor"/>',
    'simulate-play': '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="2.4 2.2"/><path d="M9.9 8.2l5.9 3.8-5.9 3.8V8.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'simulate-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">模</text>',
    'history-clock': '<circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.4v5l3.3 2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.8 5.1v3.7h3.7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    'history-arrow': '<path d="M4.2 12a7.8 7.8 0 1 0 2.3-5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M4.2 5.2v4.7h4.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8.4v4.5l3 1.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    'history-list': '<rect x="4.2" y="5.1" width="15.6" height="14.2" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 9.1h8M8 12h8M8 14.9h5.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="5.9" cy="9.1" r=".8" fill="currentColor"/><circle cx="5.9" cy="12" r=".8" fill="currentColor"/><circle cx="5.9" cy="14.9" r=".8" fill="currentColor"/>',
    'history-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">史</text>',
    'shot-frame': '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><rect x="7.2" y="8.2" width="9.6" height="7.6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    'shot-camera': '<path d="M4.2 8.3h3l1.4-2h6.8l1.4 2h3v10.2H4.2V8.3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13.1" r="3.1" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.2" cy="10.7" r=".8" fill="currentColor"/>',
    'shot-crop': '<path d="M7 4v13h13M4 7h13v13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'shot-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">截</text>',
    'focus-expand': '<path d="M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    'focus-maximize': '<path d="M14 4h6v6M10 20H4v-6M20 4l-6.2 6.2M4 20l6.2-6.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'focus-eye': '<path d="M3 12s3.3-5.7 9-5.7 9 5.7 9 5.7-3.3 5.7-9 5.7S3 12 3 12z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M12 4.2v1.4M12 18.4v1.4M4.2 12h1.4M18.4 12h1.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    'focus-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">专</text>',
    'stats-bars': '<path d="M4.2 19.4h15.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="5.4" y="11.8" width="3.2" height="6" rx=".9" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="10.4" y="7.3" width="3.2" height="10.5" rx=".9" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="15.4" y="4.6" width="3.2" height="13.2" rx=".9" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    'stats-line': '<path d="M4 4.2v15.6h16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 15.3l3.4-4.1 3.2 2.3 5.2-6.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.5" cy="15.3" r="1.2" fill="currentColor"/><circle cx="9.9" cy="11.2" r="1.2" fill="currentColor"/><circle cx="13.1" cy="13.5" r="1.2" fill="currentColor"/><circle cx="18.3" cy="7.3" r="1.2" fill="currentColor"/>',
    'stats-pie': '<path d="M12 3.8a8.2 8.2 0 1 0 8.2 8.2H12V3.8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14.2 3.8a8.2 8.2 0 0 1 6 6h-6v-6z" fill="currentColor" opacity=".28"/>',
    'stats-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">统</text>',
    'print-printer': '<path d="M7 8V4.5h10V8M5 8h14a2 2 0 0 1 2 2v5.5h-4V19H7v-3.5H3V10a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><rect x="7" y="13" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M17.2 11h1.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    'print-paper': '<path d="M6.2 3.7h7.2l4.4 4.4v7.1H6.2V3.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M13.2 4v4.4h4.3M9 12.2h5.1M9 14.6h3.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M4.2 17h15.6v3.3H4.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
    'print-output': '<path d="M6.5 4h8l3.5 3.5V13H6.5V4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 12v7M9.3 16.3 12 19l2.7-2.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 16v4h15v-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'print-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">打</text>',
    'back-arrow': '<path d="M20 12H4M10 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    'back-return': '<path d="M9.2 7.2H15a4.7 4.7 0 0 1 0 9.4H9.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M9.8 3.9 6.5 7.2l3.3 3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    'back-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">返</text>',
    'exit-door': '<path d="M4.8 4.2h8.4v15.6H4.8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.4 12h10.2M16.4 8.7 19.7 12l-3.3 3.3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.8 4.2h8.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    'exit-arrow': '<path d="M4 12h14M12.7 5.7 19 12l-6.3 6.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 5.2v13.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
    'exit-han': '<text x="12" y="16.7" text-anchor="middle" font-size="11.4" font-weight="700" font-family="Microsoft YaHei, PingFang SC, sans-serif" fill="currentColor">退</text>',
  });

  const SOLID_ICONS = {
    info: '<path fill-rule="evenodd" d="M12 2.6a9.4 9.4 0 1 0 0 18.8 9.4 9.4 0 0 0 0-18.8Zm-1.15 4h2.3v2.3h-2.3V6.6Zm0 4.3h2.3v6.5h-2.3v-6.5Z" fill="currentColor"/>',
    edit: '<path d="M4 20h4.2L19.4 8.8a2.2 2.2 0 00-3.1-3.1L5.1 16.9 4 20z" fill="currentColor"/>',
    ban: '<rect x="7" y="5.2" width="3.6" height="13.6" rx="1.8" fill="currentColor"/><rect x="13.4" y="5.2" width="3.6" height="13.6" rx="1.8" fill="currentColor"/>',
    play: '<path d="M8 5.1l10.5 6.9-10.5 6.9V5.1z" fill="currentColor"/>',
    delete: '<path d="M5 6.8h14v2.1H5z" fill="currentColor"/><path d="M9.2 3.8h5.6v2.3H9.2z" fill="currentColor"/><path d="M7.1 8.9h9.8l-.8 11.3H7.9L7.1 8.9z" fill="currentColor"/>',
    check: '<path d="M4.8 12.6l4.9 4.8L19.4 6.7" fill="none" stroke="currentColor" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M5.2 5.2l13.6 13.6M18.8 5.2L5.2 18.8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
    'run-play': '<path d="M8 5.1l10.5 6.9-10.5 6.9V5.1z" fill="currentColor"/>',
    'run-circle': '<path fill-rule="evenodd" d="M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4Zm-2.2 5.4 6.2 3.8-6.2 3.8V8.2Z" fill="currentColor"/>',
    'run-bolt': '<path d="M13.8 2.8 5.2 13h5.2l-1 8.2 8.8-10.5h-5.3l.9-7.9z" fill="currentColor"/>',
    'stats-bars': '<rect x="5.2" y="11.6" width="3.4" height="6.2" rx="1" fill="currentColor"/><rect x="10.3" y="7.1" width="3.4" height="10.7" rx="1" fill="currentColor"/><rect x="15.4" y="4.4" width="3.4" height="13.4" rx="1" fill="currentColor"/>',
  };

  function actionIconSvgByKey(key, set) {
    const style = pick(set, ['line', 'duotone', 'solid', 'soft'], (state.config && state.config.action_icon_set) || 'line');
    const iconKey = LINE_ICONS[key] ? key : 'info';
    if (style === 'solid') return `<svg viewBox="0 0 24 24" aria-hidden="true">${SOLID_ICONS[iconKey] || LINE_ICONS[iconKey]}</svg>`;
    if (style === 'duotone') {
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.1" y="3.1" width="17.8" height="17.8" rx="4.6" fill="currentColor" opacity=".16"/>${LINE_ICONS[iconKey].replace(/stroke-width="[0-9.]+"/g, 'stroke-width="2"')}</svg>`;
    }
    if (style === 'soft') {
      return `<svg viewBox="0 0 24 24" aria-hidden="true">${LINE_ICONS[iconKey].replace(/stroke-width="[0-9.]+"/g, 'stroke-width="2.3"').replace(/stroke-linejoin="round"/g, 'stroke-linejoin="round" stroke-linecap="round"')}</svg>`;
    }
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${LINE_ICONS[iconKey]}</svg>`;
  }

  function actionIconSvg(kind, set, pattern) {
    const cat = ACT_CATEGORY[kind] || 'detail';
    const cfg = state.config || DEFAULTS;
    const key = pattern || (cfg.action_patterns && cfg.action_patterns[cat]) || ACTION_PATTERN_DEFAULTS[cat] || 'info';
    return actionIconSvgByKey(key, set);
  }

  function globalActionSvg(kind, pattern) {
    const cfg = state.config || DEFAULTS;
    if (!GLOBAL_ACT_KIND[kind]) return actionIconSvg(kind, cfg.action_icon_set);
    const cat = GLOBAL_ACT_KIND[kind];
    const key = pattern || (cfg.global_action_patterns && cfg.global_action_patterns[cat]) || GLOBAL_ACTION_PATTERN_DEFAULTS[cat];
    return actionIconSvgByKey(key, cfg.action_icon_set);
  }

  function docActionSvg(kind, pattern) {
    const cfg = state.config || DEFAULTS;
    const cat = DOC_ACTION_CATEGORIES.some((x) => x.key === kind) ? kind : 'download';
    const key = pattern || (cfg.doc_action_patterns && cfg.doc_action_patterns[cat]) || DOC_ACTION_PATTERN_DEFAULTS[cat];
    // 文档操作统一使用灰色线条图案，不再跟随软件操作 ICON 的实心/双色形态
    return actionIconSvgByKey(key, 'line');
  }

  function docActionKindByLabel(label) {
    return DOC_LABEL_KIND[String(label || '').replace(/\s+/g, ' ').trim()] || '';
  }

  function docActionSvgByLabel(label) {
    const kind = docActionKindByLabel(label);
    return kind ? docActionSvg(kind) : '';
  }

  function docActionSvgForKey(key) {
    if (key === 'more' || key === 'operate') return docActionSvg('more');
    if (key === 'quote' || key === 'cite') return docActionSvg('quote');
    if (key === 'download') return docActionSvg('download');
    if (key === 'print' || key === 'printer') return docActionSvg('print');
    if (key === 'trash' || key === 'delete') return docActionSvg('delete');
    if (key === 'view' || key === 'kb') return docActionSvg('kb_view');
    return '';
  }

  function globalActionMeta(kind) {
    const cfg = state.config || DEFAULTS;
    if (!GLOBAL_ACT_KIND[kind]) {
      const cat = ACT_CATEGORY[kind] || 'detail';
      const visual = actionVisual(cfg, cat);
      return { cat, color: visual.base, style: actionVars(visual), global: false, hover: visual.hover, click: visual.click };
    }
    const cat = GLOBAL_ACT_KIND[kind];
    const color = (cfg.global_action_colors && cfg.global_action_colors[cat]) || GLOBAL_ACTION_COLOR_DEFAULTS[cat] || '#2459b6';
    const bgTone = (cfg.global_action_bg_tones && cfg.global_action_bg_tones[cat]) || 'deep';
    const borderTone = (cfg.global_action_border_tones && cfg.global_action_border_tones[cat]) || 'deep';
    const fgTone = (cfg.global_action_fg_tones && cfg.global_action_fg_tones[cat]) || 'white';
    const size = Math.max(18, Math.min(42, Number(cfg.global_action_sizes && cfg.global_action_sizes[cat]) || 30));
    const radius = Math.max(0, Math.min(16, Number(cfg.global_action_radii && cfg.global_action_radii[cat]) || 8));
    const hover = (cfg.global_action_hovers && cfg.global_action_hovers[cat]) || 'darken';
    const click = (cfg.global_action_clicks && cfg.global_action_clicks[cat]) || 'press';
    return {
      cat,
      color,
      global: true,
      hover,
      click,
      style: `--gact-color:${color};--gact-bg:${actionToneColor(color, bgTone)};--gact-border:${actionToneColor(color, borderTone)};--gact-fg:${actionFgColor(color, bgTone, fgTone)};--gact-size:${size}px;--gact-radius:${radius}px`,
    };
  }

  // 自定义标题栏/输入框按钮（发起对话、发起协同、上传附件）统一套用软件操作 ICON 外观
  function applyCustomGlobalActionStyles() {
    const decorate = (selector, kind) => {
      const meta = globalActionMeta(kind);
      if (!meta.global) return;
      document.querySelectorAll(selector).forEach((el) => {
        el.dataset.gact = meta.cat;
        el.dataset.gactHover = meta.hover;
        el.dataset.gactClick = meta.click;
        el.classList.add('gact-custom');
        const baseStyle = (el.getAttribute('style') || '').replace(/--gact-[^;]+;?/g, '').replace(/;+$/, '');
        el.setAttribute('style', `${baseStyle}${baseStyle ? ';' : ''}${meta.style}`);
        el.innerHTML = globalActionSvg(kind);
      });
    };
    decorate('#aszNew', 'chat');
    decorate('#aszAttach', 'attach');
    const assistantSend = document.querySelector('#aszSend');
    if (assistantSend) decorateGlobalActionElement(assistantSend, 'send', { mode: 'pill', label: '发送' });
    decorate('.collab-new-icon', 'collab');
  }
  window.applyCustomGlobalActionStyles = applyCustomGlobalActionStyles;

  // 统一把任意按钮装饰成“软件操作 ICON”的形态；icon=方图标，text/pill=带图标与文字
  function decorateGlobalActionElement(el, kind, opts = {}) {
    if (!el || el.nodeType !== 1) return false;
    const meta = globalActionMeta(kind);
    const icon = globalActionSvg(kind);
    if (!meta || !icon) return false;
    const mode = opts.mode || 'icon';
    const label = opts.label != null ? opts.label : String(el.textContent || '').replace(/^[＋+]\s*/, '').trim();
    const marker = `${kind}:${mode}:${label}:${meta.style}`;
    if (el.dataset.gactDecorated === marker) return true;
    el.dataset.gact = meta.cat;
    el.dataset.gactHover = meta.hover || 'darken';
    el.dataset.gactClick = meta.click || 'press';
    el.dataset.gactDecorated = marker;
    el.dataset.gactLabel = label;
    el.classList.remove('gact-custom', 'gact-textbtn', 'gact-pill');
    el.classList.add(mode === 'icon' ? 'gact-custom' : (mode === 'pill' ? 'gact-pill' : 'gact-textbtn'));
    const baseStyle = (el.getAttribute('style') || '').replace(/--gact-[^;]+;?/g, '').replace(/;+$/, '');
    el.setAttribute('style', `${baseStyle}${baseStyle ? ';' : ''}${meta.style}`);
    if (mode === 'icon') {
      el.innerHTML = icon;
    } else {
      el.innerHTML = `<span class="gact-inline-ico">${icon}</span><span class="gact-inline-label">${esc(label)}</span>`;
    }
    return true;
  }
  window.decorateGlobalActionElement = decorateGlobalActionElement;
  window.uiDocActionSvg = docActionSvg;
  window.uiDocActionSvgByLabel = docActionSvgByLabel;
  window.uiDocActionSvgForKey = docActionSvgForKey;
  window.uiDocActionKindByLabel = docActionKindByLabel;

  function actionToneColor(base, tone) {
    if (tone === 'none') return 'transparent';
    if (tone === 'white') return '#ffffff';
    if (tone === 'soft') return shade(base, .88);
    if (tone === 'mid') return shade(base, .56);
    return base;
  }

  function actionFgColor(base, bgTone, tone) {
    if (tone === 'auto') return (bgTone === 'deep' || bgTone === 'mid') ? '#ffffff' : shade(base, -.12);
    return actionToneColor(base, tone);
  }

  function actionVisual(cfg, cat) {
    const base = (cfg.action_colors && cfg.action_colors[cat]) || ACTION_COLOR_DEFAULTS[cat] || '#2459b6';
    const bgTone = (cfg.action_bg_tones && cfg.action_bg_tones[cat]) || cfg.action_bg_tone || 'deep';
    const borderTone = (cfg.action_border_tones && cfg.action_border_tones[cat]) || cfg.action_border_tone || 'deep';
    const fgTone = (cfg.action_fg_tones && cfg.action_fg_tones[cat]) || cfg.action_fg_tone || 'white';
    return {
      base,
      bgTone,
      borderTone,
      fgTone,
      bg: actionToneColor(base, bgTone),
      border: actionToneColor(base, borderTone),
      fg: actionFgColor(base, bgTone, fgTone),
      hover: (cfg.action_hovers && cfg.action_hovers[cat]) || cfg.action_hover || 'darken',
      click: (cfg.action_clicks && cfg.action_clicks[cat]) || cfg.action_click || 'press',
      gap: Math.max(2, Math.min(14, Number(cfg.action_gaps && cfg.action_gaps[cat]) || Number(cfg.action_gap) || 6)),
      size: Math.max(18, Math.min(36, Number(cfg.action_sizes && cfg.action_sizes[cat]) || Number(cfg.action_size) || 24)),
      radius: Math.max(0, Math.min(14, Number(cfg.action_radii && cfg.action_radii[cat]) || Number(cfg.action_radius) || 7)),
    };
  }

  function actionVars(v) {
    return `--act-color:${v.base};--act-bg:${v.bg};--act-border:${v.border};--act-fg:${v.fg};--act-size:${v.size}px;--act-radius:${v.radius}px;--act-gap:${v.gap}px`;
  }

  window.uiActionCategory = (kind) => ACT_CATEGORY[kind] || 'detail';
  window.uiActionColor = (kind) => {
    const cfg = state.config || DEFAULTS;
    const cat = window.uiActionCategory(kind);
    return (cfg.action_colors && cfg.action_colors[cat]) || ACTION_COLOR_DEFAULTS[cat] || '#2459b6';
  };
  window.uiActionIconSvg = (kind) => actionIconSvg(kind, (state.config && state.config.action_icon_set) || 'line');
  window.uiTableActionIconSvg = window.uiActionIconSvg;
  window.uiGlobalActionIconSvg = (kind) => globalActionSvg(kind);
  window.uiGlobalActionButtonMeta = (kind) => globalActionMeta(kind);
  window.uiNavIcon = (glyph, level, opts) => navIconHtml(glyph, level || 'secondary', opts || {});
  window.applyNavIconStyle = () => {
    document.querySelectorAll('[data-nav-glyph]').forEach((el) => {
      el.innerHTML = window.uiNavIcon(el.dataset.navGlyph || '', el.dataset.navLevel || 'secondary');
    });
  };
  window.uiActionButtonMeta = (kind) => {
    const cat = window.uiActionCategory(kind);
    const cfg = state.config || DEFAULTS;
    const visual = actionVisual(cfg, cat);
    return { cat, color: visual.base, style: actionVars(visual), size: visual.size, radius: visual.radius, hover: visual.hover, click: visual.click, gap: visual.gap };
  };

  function applyActionIconSet() {
    const map = window.OA_LIST_ICONS;
    if (!map) return;
    ['info', 'ban', 'play', 'check'].forEach((key) => {
      map[key] = actionIconSvg(key, (state.config && state.config.action_icon_set) || 'line');
    });
    GLOBAL_ACTION_CATEGORIES.forEach((cat) => {
      map[cat.key] = globalActionSvg(cat.key);
    });
  }

  /* ------------------------------------------------ 文档图标 */
  const DOC_COLORS = {
    folder: '#d39a2e', doc: '#2f6fb0', pdf: '#d14b4b', sheet: '#21875a', slide: '#d97706',
    image: '#7c3aed', archive: '#64748b', code: '#0f766e', text: '#64748b',
    video: '#d9486b', audio: '#8b5cf6', default: '#60708a',
  };
  const DOC_PREVIEW_FILES = ['项目纪要.docx', '财务模型.xlsx', '投决材料.pptx', '尽调报告.pdf', '现场照片.png', '底稿归档.zip', '数据脚本.py', '会议记录.md', '路演视频.mp4', '访谈录音.mp3', '其他资料.bin'];
  function docKind(name) {
    const ext = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const e = ext ? ext[1] : '';
    if (/^(docx?|rtf|odt)$/.test(e)) return 'doc';
    if (e === 'pdf') return 'pdf';
    if (/^(xlsx?|csv|tsv|ods)$/.test(e)) return 'sheet';
    if (/^(pptx?|odp)$/.test(e)) return 'slide';
    if (/^(png|jpe?g|gif|webp|bmp|svg|tiff?)$/.test(e)) return 'image';
    if (/^(zip|rar|7z|tar|gz|bz2)$/.test(e)) return 'archive';
    if (/^(js|ts|tsx|jsx|py|java|go|rs|c|cpp|h|css|scss|html|xml|json|ya?ml|sh)$/.test(e)) return 'code';
    if (/^(md|markdown|txt|log)$/.test(e)) return 'text';
    if (/^(mp4|m4v|mov|avi|webm|mkv|wmv|flv|mpe?g|3gp)$/.test(e)) return 'video';
    if (/^(mp3|m4a|wav|aac|ogg|flac|wma|aiff?|opus)$/.test(e)) return 'audio';
    return 'default';
  }
  function docLabel(name) {
    const ext = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    if (!ext) return 'FILE';
    const e = ext[1];
    const map = {
      docx: 'DOC', doc: 'DOC', rtf: 'RTF', odt: 'ODT', pdf: 'PDF', xlsx: 'XLS', xls: 'XLS', csv: 'CSV', tsv: 'TSV', ods: 'ODS',
      pptx: 'PPT', ppt: 'PPT', odp: 'ODP', png: 'IMG', jpg: 'IMG', jpeg: 'IMG', gif: 'GIF', webp: 'IMG', bmp: 'BMP', svg: 'SVG',
      zip: 'ZIP', rar: 'RAR', '7z': '7Z', tar: 'TAR', gz: 'GZ', js: 'JS', ts: 'TS', json: 'JSON', html: 'HTML', css: 'CSS',
      py: 'PY', md: 'MD', markdown: 'MD', txt: 'TXT', log: 'LOG', mp4: 'MP4', m4v: 'M4V', mov: 'MOV', avi: 'AVI', webm: 'WEBM',
      mp3: 'MP3', m4a: 'M4A', wav: 'WAV', aac: 'AAC', ogg: 'OGG', flac: 'FLAC',
    };
    return map[e] || e.slice(0, 4).toUpperCase();
  }
  function docGlyph(name) {
    const ext = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const e = ext ? ext[1] : '';
    if (e === 'md' || e === 'markdown') return 'M';
    const kind = docKind(name);
    return {
      doc: 'W', slide: 'P', sheet: 'X', pdf: 'PDF', image: 'IMG', archive: 'ZIP',
      code: '</>', text: 'T', video: 'V', audio: 'A', default: 'FILE',
    }[kind] || 'FILE';
  }
  function docIconSvg(name, opts) {
    const o = opts || {};
    const cfg = state.config || DEFAULTS;
    const folder = Boolean(o.folder);
    const color = folder ? '#c58a20' : DOC_COLORS[docKind(name)] || DOC_COLORS.default;
    const stroke = cfg.doc_icon_color || '#60708a';
    const folderSet = pick(o.folderSet || cfg.doc_folder_set, FOLDER_ICON_OPTIONS.map((x) => x.key), 'classic');
    if (folder) {
      const body = o.open
        ? 'M3.2 8.2h6.2l1.7 2h9.7l-2.2 8.4H4.9L3.2 8.2z'
        : 'M3.4 5.8h6.2l1.7 2h9.3v10.6H3.4V5.8z';
      const roundBody = o.open
        ? 'M3.2 8.2h6.2l1.7 2h9.7l-2.2 8.4H4.9L3.2 8.2z'
        : 'M3.2 6.2h6.1l1.6 1.9h9.9v9.6a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2V6.2z';
      if (folderSet === 'round') {
        return `<svg class="doc-ico-svg doc-ico-folder" viewBox="0 0 24 24" aria-hidden="true"><path d="${roundBody}" fill="${color}" stroke="${color}" stroke-width="1.2" stroke-linejoin="round"/><path d="M4.2 10h15.6" fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="1.1"/></svg>`;
      }
      if (folderSet === 'duotone') {
        return `<svg class="doc-ico-svg doc-ico-folder" viewBox="0 0 24 24" aria-hidden="true"><path d="${body}" fill="${shade(color, .84)}" stroke="${color}" stroke-width="1.4" stroke-linejoin="round"/><path d="M4.2 9.6h15.4" fill="none" stroke="${color}" stroke-opacity=".4" stroke-width="1.1"/></svg>`;
      }
      const outline = folderSet === 'outline';
      return `<svg class="doc-ico-svg doc-ico-folder" viewBox="0 0 24 24" aria-hidden="true"><path d="${body}" fill="${outline ? 'none' : color}" stroke="${outline ? stroke : color}" stroke-width="1.5" stroke-linejoin="round"/><path d="M3.8 9.5h16" fill="none" stroke="${outline ? stroke : '#ffffff'}" stroke-opacity=".55" stroke-width="1.2"/></svg>`;
    }
    const label = docLabel(name);
    const fontSize = label.length > 3 ? 4.1 : 5;
    const set = pick(o.set || cfg.doc_icon_set, DOC_ICON_OPTIONS.map((x) => x.key), 'classic');
    const corner = Math.min(9, Math.max(1, Number(cfg.doc_icon_radius || 6) * 1.25));
    const labelText = (fill, y) => `<text class="doc-ext-label" x="12" y="${y}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${fill}" font-family="Arial, sans-serif">${esc(label)}</text>`;
    const kind = docKind(name);
    const isVideo = kind === 'video';
    const isAudio = kind === 'audio';
    const isMedia = isVideo || isAudio;
    const mediaMark = (fill, cy = 12) => {
      const shift = cy - 12;
      if (isVideo) {
        return `<g transform="translate(0 ${shift})"><rect x="7.1" y="9" width="7.4" height="5.4" rx="1.25" fill="${fill}"/><path d="M14.5 10.5l3.1-1.8v5.9l-3.1-1.8z" fill="${fill}"/></g>`;
      }
      return `<g transform="translate(0 ${shift})"><circle cx="9.4" cy="15.4" r="1.75" fill="${fill}"/><circle cx="15.2" cy="14.2" r="1.75" fill="${fill}"/><path d="M11.15 15.4V8.9l5.8-1.4v6.7M11.15 10.4l5.8-1.4" fill="none" stroke="${fill}" stroke-width="1.55" stroke-linecap="round"/></g>`;
    };
    const pureIconMark = (k, fill) => {
      const stroke = `fill="none" stroke="${fill}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"`;
      const marks = {
        doc: `<path d="M8 6.3h5l3 3v8.4H8z" ${stroke}/><path d="M13 6.3v3h3" ${stroke}/><path d="M9.8 12.2h4.4M9.8 14.5h4.4" ${stroke}/>`,
        pdf: `<path d="M8 6.3h5l3 3v8.4H8z" ${stroke}/><path d="M13 6.3v3h3" ${stroke}/><path d="M9.7 11.2h2.2M9.7 13.4h4.6M9.7 15.6h4.6" ${stroke}/>`,
        sheet: `<rect x="7.2" y="6.6" width="9.6" height="10.8" rx="1.2" ${stroke}/><path d="M7.2 10h9.6M7.2 13.6h9.6M10.8 6.6v10.8M13.6 6.6v10.8" ${stroke}/>`,
        slide: `<rect x="7" y="6.5" width="10" height="11" rx="1.4" ${stroke}/><path d="M9.6 14.4v-3.2M12 14.4V9.6M14.4 14.4v-2" ${stroke}/>`,
        image: `<rect x="6.8" y="7" width="10.4" height="10" rx="1.4" ${stroke}/><circle cx="9.8" cy="10.1" r="1" fill="${fill}"/><path d="m7.2 15 3.2-3 2.2 2 1.5-1.4 2.7 2.4" ${stroke}/>`,
        archive: `<path d="M7 6.8h10v10.4H7z" ${stroke}/><path d="M10 6.8v3h4v-3M10.2 11h3.6M10.2 13h3.6" ${stroke}/>`,
        code: `<path d="m9.4 8.4-3 3.6 3 3.6M14.6 8.4l3 3.6-3 3.6M12.8 7.4l-1.6 9.2" ${stroke}/>`,
        text: `<path d="M8 7h8M8 10h8M8 13h8M8 16h5" ${stroke}/>`,
      };
      return marks[k] || marks.doc;
    };
    if (set === 'pureicon') {
      const mark = isMedia ? mediaMark('#fff', 12) : pureIconMark(kind, '#fff');
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="${Math.min(8, Math.max(3.6, corner))}" fill="${color}"/>${mark}</svg>`;
    }
    if (set === 'outline') {
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 2.7h8.4l5.2 5.2v13.4H5.2V2.7z" fill="#fff" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/><path d="M13.6 2.7v5.2h5.2" fill="none" stroke="${color}" stroke-width="1.3" stroke-linejoin="round"/>${labelText(color, 17.7)}</svg>`;
    }
    if (set === 'tile') {
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="${corner}" fill="${color}"/><path d="M8 6.3h5.1l2.9 2.9v1.1" fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="1.1" stroke-linejoin="round"/>${labelText('#fff', 15.6)}</svg>`;
    }
    if (set === 'duotone') {
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="${Math.min(8, corner + .4)}" fill="${shade(color, .86)}" stroke="${shade(color, .28)}" stroke-width="1.1"/>${labelText(shade(color, -.12), 15.6)}</svg>`;
    }
    if (set === 'mono') {
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 2.7h8.4l5.2 5.2v13.4H5.2V2.7z" fill="#fff" stroke="#dbe3ee" stroke-width="1.3" stroke-linejoin="round"/><path d="M13.6 2.7v5.2h5.2" fill="none" stroke="#dbe3ee" stroke-width="1.2" stroke-linejoin="round"/><rect x="5.2" y="2.7" width="2.1" height="18.6" rx="1" fill="${color}"/>${labelText(shade(color, -.18), 17.7)}</svg>`;
    }
    if (set === 'letter') {
      const glyph = docGlyph(name);
      const glyphSize = glyph.length === 1 ? 13.4 : (glyph.length === 2 ? 9.6 : (glyph.length === 3 ? 7.4 : 6.2));
      return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><rect x="2.8" y="2.8" width="18.4" height="18.4" rx="${Math.min(7.4, Math.max(4.4, corner))}" fill="${color}"/><text class="doc-letter-label" x="12" y="12" text-anchor="middle" dominant-baseline="central" font-size="${glyphSize}" font-weight="800" fill="#ffffff" font-family="Arial, Helvetica, sans-serif">${esc(glyph)}</text></svg>`;
    }
    return `<svg class="doc-ico-svg doc-ico-${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 2.7h8.4l5.2 5.2v13.4H5.2V2.7z" fill="${color}" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/><path d="M13.6 2.7v5.2h5.2" fill="rgba(255,255,255,.35)" stroke="${color}" stroke-width="1.3" stroke-linejoin="round"/>${labelText('#fff', 17.7)}</svg>`;
  }
  window.uiDocIcon = (name, opts) => docIconSvg(name, opts || {});

  /* ------------------------------------------------ 表格元素样式 */
  const EL_SELECTORS = {
    title: '.fund-panel-title, .fr-config-head h3, .table-title, .card > h3',
    header: 'table:not(.appr-el-table) thead th',
    control: '.inv-filter-select, .inv-search input, .sys-filterbar select, .sys-filterbar input',
    text: 'table:not(.appr-el-table) tbody td',
    text_upper: '.u-name-text, .flow-name, .system-backup-time, .system-audit-actor, .fr-source-name, .fr-log-time, .fund-name, .inv-name, .pj-name',
    text_lower: '.settings-sub, .flow-sub, .u-login-time, .fr-source-note, .fr-lastscan, .system-backup-contents, .fund-company, .inv-sub',
    number: 'table:not(.appr-el-table) td.ui-align-right',
    percent: '.fund-paid-rate small, .inv-paid-rate b, [data-percent]',
    amount: '.fund-money, .inv-money, .inv-amt-num, .fund-money-cell, .money, .pj-amount, [data-amount]',
    unit: '.fund-money-unit, .inv-amt-unit, .inv-unit, .money-unit, .unit',
    tag: '.tag, .fund-type-tag, .fund-stage-tag, .status-pill',
  };

  function applyRule(el, rule, key) {
    if (!el || el.closest('.appr-el-table') || el.closest('.stat-card') || el.closest('.inv-summary-card')) return;
    el.style.setProperty('font-size', rule.size + 'px', 'important');
    if (!(key === 'amount' && el.closest('.neg'))) el.style.setProperty('color', rule.color, 'important');
    el.style.setProperty('font-weight', rule.bold ? '700' : '400', 'important');
    const autoAligned = ALIGN_CLASSES.some((c) => el.classList.contains(c));
    if (!autoAligned) el.style.setProperty('text-align', rule.align, 'important');
  }

  function applyNumericFormats() {
    const cfg = state.config || DEFAULTS;
    const amountSel = '.fund-money, .inv-money, .inv-amt-num, .fund-money-cell, .money, .pj-amount, .fund-amt, [data-amount]';
    document.querySelectorAll('table:not(.appr-el-table)').forEach((table) => {
      const walker = document.createTreeWalker(table, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let node = walker.nextNode();
      while (node) {
        const text = node.nodeValue || '';
        if (text.trim() && !/^(TH|BUTTON|SELECT|OPTION|INPUT|TEXTAREA|SCRIPT|STYLE)$/.test(node.parentElement && node.parentElement.tagName)) nodes.push(node);
        node = walker.nextNode();
      }
      nodes.forEach((textNode) => {
        const parent = textNode.parentElement;
        if (!parent || parent.closest('button, .dt-sort-btn, thead, .appr-el-table, .fund-paid-rate, .inv-paid-rate')) return;
        const raw = textNode.nodeValue;
        const pct = raw.match(/^(\s*)([-−]?\d[\d,]*(?:\.\d+)?)(\s*)%(\s*)$/);
        if (pct) {
          const n = Number(pct[2].replace('−', '-').replace(/,/g, ''));
          if (Number.isFinite(n)) {
            if (cfg.percent_display === 'bar') {
              const wrap = document.createElement('span');
              wrap.innerHTML = window.uiPercentBar(n);
              const bar = wrap.firstElementChild;
              if (bar) parent.replaceChild(bar, textNode);
            } else {
              textNode.nodeValue = `${pct[1]}${n.toFixed(cfg.percent_decimals)}${cfg.percent_space ? ' ' : ''}%${pct[4]}`;
            }
          }
          return;
        }
        const isAmount = Boolean(parent.closest(amountSel));
        const neg = raw.match(/^(\s*)[-−]\s*([¥￥])?\s*(\d[\d,]*(?:\.\d+)?)(\s*)$/);
        const paren = raw.match(/^(\s*)\(([¥￥])?\s*(\d[\d,]*(?:\.\d+)?)\)(\s*)$/);
        if (!neg && !paren) return;
        const symbol = (neg && neg[2]) || (paren && paren[2]) || '';
        const body = (neg && neg[3]) || (paren && paren[3]);
        const lead = (neg && neg[1]) || (paren && paren[1]) || '';
        const tail = (neg && neg[4]) || (paren && paren[4]) || '';
        const kind = isAmount || symbol ? 'amount' : 'number';
        const parenMode = isParentheses(kind);
        const sym = symbol || '';
        textNode.nodeValue = `${lead}${parenMode ? `(${sym}${body})` : `-${sym}${body}`}${tail}`;
        if (isNegativeRed(kind)) parent.classList.add('ui-neg');
        else parent.classList.remove('ui-neg');
      });
    });
  }
  window.uiApplyNumericFormats = applyNumericFormats;

  function applyTableElementStyles() {
    const els = state.config && state.config.table_elements;
    if (!els) return;
    Object.keys(EL_SELECTORS).forEach((key) => {
      const rule = els[key];
      if (!rule || key === 'avatar') return;
      document.querySelectorAll(EL_SELECTORS[key]).forEach((el) => applyRule(el, rule, key));
    });
    const av = els.avatar;
    if (av) {
      document.documentElement.style.setProperty('--ui-avatar-size', av.size + 'px');
      document.documentElement.style.setProperty('--ui-avatar-ring', av.color);
      document.documentElement.style.setProperty('--ui-avatar-font-weight', av.bold ? '700' : '600');
    }
  }

  /* ------------------------------------------------ 外观设置页 */
  function fieldInput(key, value, unit, opts) {
    const o = opts || {};
    return `<div class="appr-input"><input type="number" step="${o.step || 0.5}"${o.min != null ? ` min="${o.min}"` : ''}${o.max != null ? ` max="${o.max}"` : ''} data-appr-key="${key}" value="${esc(value)}" /><span class="appr-unit">${unit}</span></div>`;
  }

  function docPreviewItems() {
    return [
      { label: '文件夹', name: '资料夹', folder: true, open: true },
      { label: 'Word', name: '项目纪要.docx' },
      { label: 'Excel', name: '财务模型.xlsx' },
      { label: 'PPT', name: '投决材料.pptx' },
      { label: 'PDF', name: '尽调报告.pdf' },
      { label: '图片', name: '现场照片.png' },
      { label: '压缩包', name: '底稿归档.zip' },
      { label: 'Markdown', name: '访谈纪要.md' },
      { label: '代码', name: 'datapack.json' },
      { label: '视频', name: '产品演示.avi' },
      { label: '音频', name: '访谈录音.m4a' },
    ];
  }

  function renderDocPreview(host) {
    if (!host) return;
    host.innerHTML = docPreviewItems().map((it) => `<span class="appr-doc-chip" title="${esc(it.label)}">${window.uiDocIcon(it.name, { folder: it.folder, open: it.open })}<span>${esc(it.label)}</span></span>`).join('');
  }

  function actionPreviewButton(cat, cfg, size, radius) {
    const v = actionVisual(cfg, cat);
    const s = Number(size) || v.size;
    const r = Number.isFinite(Number(radius)) ? Number(radius) : v.radius;
    return `<span class="appr-act-btn appr-icon-preview-btn" data-act-preview="${cat}" data-act-hover="${v.hover}" data-act-click="${v.click}" style="${actionVars(v)};width:${s}px;height:${s}px;border-radius:${r}px">${actionIconSvg(cat, cfg.action_icon_set, cfg.action_patterns[cat])}</span>`;
  }

  function actionPreviewStrip(cfg) {
    return ACTION_CATEGORIES.map((cat) => `<span class="appr-act-demo">${actionPreviewButton(cat.key, cfg)}<small>${cat.label}</small></span>`).join('');
  }

  function actionPatternCell(cat, cfg) {
    const value = cfg.action_patterns[cat.key];
    const options = (ACTION_PATTERN_OPTIONS[cat.key] || []).map((opt) => `<option value="${opt.key}" ${opt.key === value ? 'selected' : ''}>${opt.label}</option>`).join('');
    return `<div class="appr-act-pattern-cell"><span class="appr-act-pattern-ico" data-act-pattern-ico="${cat.key}">${actionIconSvgByKey(value, cfg.action_icon_set)}</span><select data-act-pattern="${cat.key}" title="${esc(cat.label)}图案">${options}</select></div>`;
  }

  function actionToneCell(cat, cfg, role) {
    const mapKey = role === 'bg' ? 'action_bg_tones' : role === 'border' ? 'action_border_tones' : 'action_fg_tones';
    const tone = cfg[mapKey][cat.key];
    const base = cfg.action_colors[cat.key];
    const color = role === 'fg' ? actionFgColor(base, cfg.action_bg_tones[cat.key], tone) : actionToneColor(base, tone);
    const options = ACTION_TONE_OPTIONS[role].map(([key, label]) => `<option value="${key}" ${key === tone ? 'selected' : ''}>${label}</option>`).join('');
    return `<div class="appr-tone-cell"><i data-tone-dot="${mapKey}-${cat.key}" style="background:${color};${role === 'border' ? `border:1px solid ${tone === 'none' ? '#c9d4e3' : color}` : ''};${tone === 'none' ? 'background-image:linear-gradient(135deg,#dce4ef 25%,transparent 25%,transparent 75%,#dce4ef 75%);background-size:6px 6px;' : ''}"></i><select data-act-tone="${mapKey}" data-act-tone-cat="${cat.key}">${options}</select></div>`;
  }

  function actionColorCell(cat, cfg) {
    return `<span class="appr-act-color-cell"><input type="color" data-act-color="${cat.key}" value="${esc(cfg.action_colors[cat.key])}" /><code>${esc(cfg.action_colors[cat.key])}</code></span>`;
  }

  function actionMetricCell(cat, cfg, kind) {
    const isSize = kind === 'size';
    const value = isSize ? cfg.action_sizes[cat.key] : cfg.action_radii[cat.key];
    return `<div class="appr-act-metric-cell"><input type="number" step="1" min="${isSize ? 18 : 0}" max="${isSize ? 36 : 14}" data-act-item="${isSize ? 'action_sizes' : 'action_radii'}" data-act-item-cat="${cat.key}" value="${esc(value)}" /><span>px</span></div>`;
  }

  function actionSettingsTable(cfg) {
    const rows = [
      ['图案', '每类可选多种图形', (cat) => actionPatternCell(cat, cfg)],
      ['色系', '该类操作的主色', (cat) => actionColorCell(cat, cfg)],
    ];
    return `<div class="appr-act-table-wrap"><table class="appr-act-table appr-act-table-compact">
      <thead><tr><th>属性</th>${ACTION_CATEGORIES.map((cat) => `<th><span class="appr-act-cat-dot" data-act-cat-dot="${cat.key}" style="background:${esc(cfg.action_colors[cat.key])}"></span>${cat.label}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, note, cell]) => `<tr><th><b>${label}</b><small>${note}</small></th>${ACTION_CATEGORIES.map((cat) => `<td>${cell(cat)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function globalActionPatternCell(cat, cfg) {
    const value = cfg.global_action_patterns[cat.key];
    const options = (GLOBAL_ACTION_PATTERN_OPTIONS[cat.key] || []).map((opt) => `<option value="${opt.key}" ${opt.key === value ? 'selected' : ''}>${opt.label}</option>`).join('');
    return `<div class="appr-act-pattern-cell"><span class="appr-act-pattern-ico" data-gact-pattern-ico="${cat.key}">${globalActionSvg(cat.key, value)}</span><select data-gact-pattern="${cat.key}" title="${esc(cat.label)}图案">${options}</select></div>`;
  }

  function globalActionColorCell(cat, cfg) {
    const value = cfg.global_action_colors[cat.key];
    return `<span class="appr-act-color-cell"><input type="color" data-gact-color="${cat.key}" value="${esc(value)}" /><code>${esc(value)}</code></span>`;
  }

  function globalActionPreviewButton(cat, cfg) {
    const meta = globalActionMeta(cat.key);
    const pattern = (cfg.global_action_patterns && cfg.global_action_patterns[cat.key]) || '';
    return `<span class="appr-gact-btn appr-icon-preview-btn" data-gact-preview="${cat.key}" data-gact-hover="${meta.hover}" data-gact-click="${meta.click}" style="${meta.style}">${globalActionSvg(cat.key, pattern)}</span>`;
  }

  function globalActionSettingsTable(cfg) {
    return `<div class="appr-act-table-wrap appr-gact-table-wrap"><table class="appr-act-table appr-gact-table">
      <thead><tr><th>按键</th><th>图案</th><th>色系</th><th>效果</th></tr></thead>
      <tbody>${GLOBAL_ACTION_CATEGORIES.map((cat) => `<tr data-gact-row="${cat.key}">
        <th><span class="appr-gact-name"><span class="appr-act-pattern-ico" data-gact-head-ico="${cat.key}">${globalActionSvg(cat.key)}</span><b>${cat.label}</b></span></th>
        <td>${globalActionPatternCell(cat, cfg)}</td>
        <td>${globalActionColorCell(cat, cfg)}</td>
        <td><span class="appr-gact-preview">${globalActionPreviewButton(cat, cfg)}</span></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function globalActionPreviewStrip(cfg) {
    return `<div class="appr-gact-strip">${GLOBAL_ACTION_CATEGORIES.map((cat) => `<span class="appr-act-demo">${globalActionPreviewButton(cat, cfg)}<small>${cat.label}</small></span>`).join('')}</div>`;
  }

  function docActionPatternCell(cat, cfg) {
    const value = cfg.doc_action_patterns[cat.key];
    const options = (DOC_ACTION_PATTERN_OPTIONS[cat.key] || []).map((opt) => `<option value="${opt.key}" ${opt.key === value ? 'selected' : ''}>${opt.label}</option>`).join('');
    return `<div class="appr-act-pattern-cell"><span class="appr-act-pattern-ico" data-docact-pattern-ico="${cat.key}">${docActionSvg(cat.key, value)}</span><select data-docact-pattern="${cat.key}" title="${esc(cat.label)}图案">${options}</select></div>`;
  }

  function docActionPreviewButton(cat, cfg) {
    const pattern = (cfg.doc_action_patterns && cfg.doc_action_patterns[cat.key]) || '';
    return `<span class="appr-docact-btn appr-icon-preview-btn" data-docact-preview="${cat.key}">${docActionSvg(cat.key, pattern)}</span>`;
  }

  function docActionItems(cfg) {
    return DOC_ACTION_CATEGORIES.map((cat) => `<div class="appr-icon-item" data-docact-row="${cat.key}">
      <div class="appr-icon-item-head">
        <div class="appr-icon-name"><b>${cat.label}</b></div>
        <span class="appr-icon-preview-host" data-docact-preview-host="${cat.key}">${docActionPreviewButton(cat, cfg)}</span>
      </div>
      <div class="appr-icon-item-fields">
        <div class="appr-icon-item-field"><span>图案</span>${docActionPatternCell(cat, cfg)}</div>
      </div>
    </div>`).join('');
  }

  function actionGlobalToneField(label, key, role, cfg) {    const tone = cfg[key];
    const options = ACTION_TONE_OPTIONS[role].map(([value, text]) => `<option value="${value}" ${value === tone ? 'selected' : ''}>${text}</option>`).join('');
    const base = cfg.action_colors.detail || '#2459b6';
    const color = role === 'fg' ? actionFgColor(base, cfg.action_bg_tone, tone) : actionToneColor(base, tone);
    const dotStyle = tone === 'none'
      ? 'background:#fff;background-image:linear-gradient(135deg,#dce4ef 25%,transparent 25%,transparent 75%,#dce4ef 75%);background-size:6px 6px;'
      : `background:${color};${role === 'border' ? `border:1px solid ${color};` : ''}`;
    return `<label class="appr-frame-field"><span>${label}</span><div class="appr-tone-cell appr-global-tone-cell"><i data-act-global-dot="${key}" style="${dotStyle}"></i><select data-act-global-tone="${key}">${options}</select></div></label>`;
  }

  function actionGlobalControls(cfg) {
    const hover = ACTION_HOVER_OPTIONS.map((opt) => `<label class="appr-radio-pill ${cfg.action_hover === opt.key ? 'active' : ''}"><input type="radio" name="apprActHover" data-act-hover="${opt.key}" ${cfg.action_hover === opt.key ? 'checked' : ''} /><span>${opt.label}</span></label>`).join('');
    const click = ACTION_CLICK_OPTIONS.map((opt) => `<label class="appr-radio-pill ${cfg.action_click === opt.key ? 'active' : ''}"><input type="radio" name="apprActClick" data-act-click="${opt.key}" ${cfg.action_click === opt.key ? 'checked' : ''} /><span>${opt.label}</span></label>`).join('');
    return `<div class="appr-act-global">
      ${actionGlobalToneField('背景色', 'action_bg_tone', 'bg', cfg)}
      ${actionGlobalToneField('边框色', 'action_border_tone', 'border', cfg)}
      ${actionGlobalToneField('图案色', 'action_fg_tone', 'fg', cfg)}
      <label class="appr-frame-field"><span>尺寸</span>${fieldInput('action_size', cfg.action_size, 'px', { min: 18, max: 36, step: 1 })}</label>
      <label class="appr-frame-field"><span>圆角</span>${fieldInput('action_radius', cfg.action_radius, 'px', { min: 0, max: 14, step: 1 })}</label>
      <label class="appr-frame-field"><span>图标间距</span>${fieldInput('action_gap', cfg.action_gap, 'px', { min: 2, max: 14, step: 1 })}</label>
      <div class="appr-frame-field"><span>悬停效果</span><div class="appr-radio-group">${hover}</div></div>
      <div class="appr-frame-field"><span>点击效果</span><div class="appr-radio-group">${click}</div></div>
    </div>`;
  }

  function docSetCards(cfg) {
    const names = ['项目纪要.docx', '财务模型.xlsx', '投决材料.pptx', '尽调报告.pdf', '现场照片.png', '底稿归档.zip', '访谈纪要.md', 'datapack.json', '产品演示.avi', '访谈录音.m4a'];
    return DOC_ICON_OPTIONS.map((opt) => `<button type="button" class="appr-docset ${cfg.doc_icon_set === opt.key ? 'active' : ''}" data-doc-set="${opt.key}"><span class="appr-docset-icons">${names.map((n) => docIconSvg(n, { set: opt.key })).join('')}</span><b>${opt.label}</b><small>${opt.note}</small></button>`).join('');
  }

  function folderSetCards(cfg) {
    return FOLDER_ICON_OPTIONS.map((opt) => `<button type="button" class="appr-docset ${cfg.doc_folder_set === opt.key ? 'active' : ''}" data-folder-set="${opt.key}"><span class="appr-docset-icons">${docIconSvg('资料夹', { folder: true, open: true, folderSet: opt.key })}${docIconSvg('项目底稿', { folder: true, folderSet: opt.key })}</span><b>${opt.label}</b><small>${opt.note}</small></button>`).join('');
  }

  function iconToneOptions(role, value) {
    return ACTION_TONE_OPTIONS[role].map(([key, label]) => `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`).join('');
  }

  function iconToneDot(color, role, tone) {
    const transparent = tone === 'none';
    const style = transparent
      ? 'background:#fff;background-image:linear-gradient(135deg,#dce4ef 25%,transparent 25%,transparent 75%,#dce4ef 75%);background-size:6px 6px;'
      : `background:${color};${role === 'border' ? `border:1px solid ${color};` : ''}`;
    return `<i class="appr-icon-tone-dot" style="${style}"></i>`;
  }

  function globalToneCell(cat, cfg, role) {
    const mapKey = role === 'bg' ? 'global_action_bg_tones' : role === 'border' ? 'global_action_border_tones' : 'global_action_fg_tones';
    const tone = cfg[mapKey][cat.key];
    const base = cfg.global_action_colors[cat.key];
    const color = role === 'fg' ? actionFgColor(base, cfg.global_action_bg_tones[cat.key], tone) : actionToneColor(base, tone);
    return `<div class="appr-tone-cell appr-icon-tone-cell">${iconToneDot(color, role, tone)}<select data-gact-tone="${role}" data-gact-tone-cat="${cat.key}">${iconToneOptions(role, tone)}</select></div>`;
  }

  function globalMetricCell(cat, cfg, kind) {
    const isSize = kind === 'size';
    const value = isSize ? cfg.global_action_sizes[cat.key] : cfg.global_action_radii[cat.key];
    return `<div class="appr-act-metric-cell"><input type="number" step="1" min="${isSize ? 18 : 0}" max="${isSize ? 42 : 16}" data-gact-metric="${isSize ? 'size' : 'radius'}" data-gact-metric-cat="${cat.key}" value="${esc(value)}" /><span>px</span></div>`;
  }

  function effectControls(scope, cat, cfg, withGap) {
    const hoverValue = scope === 'g' ? cfg.global_action_hovers[cat.key] : cfg.action_hovers[cat.key];
    const clickValue = scope === 'g' ? cfg.global_action_clicks[cat.key] : cfg.action_clicks[cat.key];
    const hover = ACTION_HOVER_OPTIONS.map((opt) => `<option value="${opt.key}" ${opt.key === hoverValue ? 'selected' : ''}>${opt.label}</option>`).join('');
    const click = ACTION_CLICK_OPTIONS.map((opt) => `<option value="${opt.key}" ${opt.key === clickValue ? 'selected' : ''}>${opt.label}</option>`).join('');
    const gap = withGap
      ? `<label class="appr-fx-gap"><span>间距</span><input type="number" min="2" max="14" step="1" data-act-gap-cat="${cat.key}" value="${esc(cfg.action_gaps[cat.key])}" /><em>px</em></label>`
      : '';
    return `<div class="appr-fx-cell${withGap ? ' with-gap' : ''}">
      <label><span>悬停</span><select ${scope === 'g' ? `data-gact-fx="hover" data-gact-fx-cat="${cat.key}"` : `data-act-fx="hover" data-act-fx-cat="${cat.key}"`}>${hover}</select></label>
      <label><span>点击</span><select ${scope === 'g' ? `data-gact-fx="click" data-gact-fx-cat="${cat.key}"` : `data-act-fx="click" data-act-fx-cat="${cat.key}"`}>${click}</select></label>
      ${gap}
    </div>`;
  }

  function navIconPreview(level, cfg, glyphs, size) {
    const list = glyphs || (level === 'primary' ? NAV_SAMPLE_PRIMARY : NAV_SAMPLE_SECONDARY);
    const scheme = navSchemeFor(cfg, level);
    return list.slice(0, 5).map((g) => navIconHtml(g, level, { scheme, size: size || navSizeFor(cfg, level) })).join('');
  }

  function navSchemeCard(level, opt, cfg, glyphs) {
    const active = navSchemeFor(cfg, level) === opt.key;
    return `<button type="button" class="appr-nav-scheme${active ? ' active' : ''}" data-nav-scheme="${opt.key}" data-nav-level="${level}" aria-pressed="${active}">
      <span class="appr-nav-scheme-icons">${glyphs.slice(0, 3).map((g) => navIconHtml(g, level, { scheme: opt.key, size: 20 })).join('')}</span>
      <b>${opt.label}</b><small>${opt.note}</small>
    </button>`;
  }

  function navConfigBlock(cfg) {
    const levels = [
      { key: 'primary', title: '一级导航', note: '顶部主导航与模块入口', glyphs: NAV_SAMPLE_PRIMARY, min: 14, max: 26 },
      { key: 'secondary', title: '二级导航', note: '下拉菜单与抽屉内子入口', glyphs: NAV_SAMPLE_SECONDARY, min: 12, max: 24 },
    ];
    return `<div class="appr-nav-section">
      <div class="appr-nav-section-head">
        <div class="appr-icon-group-title"><b>导航 ICON</b><span>一级导航与二级导航分别选择图案方案和尺寸；颜色跟随系统主色。</span></div>
        <em class="appr-nav-count">${NAV_ICON_OPTIONS.length} 套图案方案</em>
      </div>
      <div class="appr-nav-config">
        ${levels.map((lv) => `<div class="appr-nav-level-row">
          <div class="appr-nav-level-name"><b>${lv.title}</b><small>${lv.note}</small></div>
          <div class="appr-nav-scheme-grid">${NAV_ICON_OPTIONS.map((opt) => navSchemeCard(lv.key, opt, cfg, lv.glyphs)).join('')}</div>
          <label class="appr-nav-size"><span>尺寸</span><input type="number" min="${lv.min}" max="${lv.max}" step="1" data-appr-key="nav_${lv.key}_icon_size" data-nav-size="${lv.key}" value="${esc(navSizeFor(cfg, lv.key))}" /><i>px</i></label>
          <div class="appr-nav-live"><span>实际尺寸</span><div data-nav-live="${lv.key}">${navIconPreview(lv.key, cfg, lv.glyphs)}</div></div>
        </div>`).join('')}
      </div>
    </div>`;
  }

  function docPatternSelect(cfg, folder) {
    const list = folder ? FOLDER_ICON_OPTIONS : DOC_ICON_OPTIONS;
    const value = folder ? cfg.doc_folder_set : cfg.doc_icon_set;
    return `<select class="appr-icon-select" ${folder ? 'data-folder-set-select' : 'data-doc-set-select'}>${list.map((opt) => `<option value="${opt.key}" ${opt.key === value ? 'selected' : ''}>${opt.label}</option>`).join('')}</select>`;
  }

  const GLOBAL_GROUP_KEYS = GLOBAL_ACTION_CATEGORIES.map((cat) => cat.key);
  const ACTION_GROUP_KEYS = ACTION_CATEGORIES.map((cat) => cat.key);

  function groupToneField(scope, role, cfg) {
    const isGlobal = scope === 'g';
    const mapKey = role === 'bg'
      ? (isGlobal ? 'global_action_bg_tones' : 'action_bg_tones')
      : role === 'border'
        ? (isGlobal ? 'global_action_border_tones' : 'action_border_tones')
        : (isGlobal ? 'global_action_fg_tones' : 'action_fg_tones');
    const first = (isGlobal ? GLOBAL_GROUP_KEYS : ACTION_GROUP_KEYS)[0];
    const label = role === 'bg' ? '背景色' : role === 'border' ? '边框色' : '图案色';
    return `<label class="appr-icon-group-control"><span>${label}</span><select ${isGlobal ? `data-gact-group-tone="${role}"` : `data-act-group-tone="${role}"`}>${iconToneOptions(role, cfg[mapKey][first])}</select></label>`;
  }

  function groupMetricField(scope, kind, cfg) {
    const isGlobal = scope === 'g';
    const isSize = kind === 'size';
    const mapKey = isGlobal
      ? (isSize ? 'global_action_sizes' : 'global_action_radii')
      : (isSize ? 'action_sizes' : 'action_radii');
    const first = (isGlobal ? GLOBAL_GROUP_KEYS : ACTION_GROUP_KEYS)[0];
    const min = isSize ? 18 : 0;
    const max = isGlobal ? (isSize ? 42 : 16) : (isSize ? 36 : 14);
    return `<label class="appr-icon-group-control"><span>${isSize ? '尺寸' : '圆角'}</span><span class="appr-icon-group-number"><input type="number" step="1" min="${min}" max="${max}" ${isGlobal ? `data-gact-group-metric="${kind}"` : `data-act-group-metric="${kind}"`} value="${esc(cfg[mapKey][first])}" /><em>px</em></span></label>`;
  }

  function groupFxField(scope, kind, cfg) {
    const isGlobal = scope === 'g';
    const mapKey = isGlobal
      ? (kind === 'hover' ? 'global_action_hovers' : 'global_action_clicks')
      : (kind === 'hover' ? 'action_hovers' : 'action_clicks');
    const first = (isGlobal ? GLOBAL_GROUP_KEYS : ACTION_GROUP_KEYS)[0];
    const opts = (kind === 'hover' ? ACTION_HOVER_OPTIONS : ACTION_CLICK_OPTIONS).map((opt) => `<option value="${opt.key}" ${opt.key === cfg[mapKey][first] ? 'selected' : ''}>${opt.label}</option>`).join('');
    return `<label class="appr-icon-group-control"><span>${kind === 'hover' ? '悬停效果' : '点击效果'}</span><select ${isGlobal ? `data-gact-group-fx="${kind}"` : `data-act-group-fx="${kind}"`}>${opts}</select></label>`;
  }

  function groupGapField(cfg) {
    const first = ACTION_GROUP_KEYS[0];
    return `<label class="appr-icon-group-control"><span>按钮间距</span><span class="appr-icon-group-number"><input type="number" step="1" min="2" max="14" data-act-group-gap value="${esc(cfg.action_gaps[first])}" /><em>px</em></span></label>`;
  }

  function groupControls(scope, cfg) {
    return `<div class="appr-icon-group-settings">
      <div class="appr-icon-group-row cols-3">
        ${groupToneField(scope, 'bg', cfg)}
        ${groupToneField(scope, 'border', cfg)}
        ${groupToneField(scope, 'fg', cfg)}
      </div>
      <div class="appr-icon-group-row ${scope === 't' ? 'cols-5' : 'cols-4'}">
        ${groupMetricField(scope, 'size', cfg)}
        ${groupMetricField(scope, 'radius', cfg)}
        ${groupFxField(scope, 'hover', cfg)}
        ${groupFxField(scope, 'click', cfg)}
        ${scope === 't' ? groupGapField(cfg) : ''}
      </div>
    </div>`;
  }

  function iconGroupHead(title, note) {
    return `<div class="appr-icon-group-head">
      <div class="appr-icon-group-title"><b>${title}</b>${note ? `<span>${note}</span>` : ''}</div>
    </div>`;
  }

  function iconItemGrid(items) {
    return `<div class="appr-icon-item-grid">${items}</div>`;
  }

  function iconDesignTable(cfg) {
    const files = DOC_PREVIEW_FILES;

    const globalRows = GLOBAL_ACTION_CATEGORIES.map((cat) => `<div class="appr-icon-item" data-gact-row="${cat.key}">
      <div class="appr-icon-item-head">
        <div class="appr-icon-name"><b>${cat.label}</b></div>
        <span class="appr-icon-preview-host" data-gact-preview-host="${cat.key}">${globalActionPreviewButton(cat, cfg)}</span>
      </div>
      <div class="appr-icon-item-fields">
        <div class="appr-icon-item-field"><span>图案</span>${globalActionPatternCell(cat, cfg)}</div>
        <div class="appr-icon-item-field"><span>色系</span>${globalActionColorCell(cat, cfg)}</div>
      </div>
    </div>`).join('');

    const actionRows = ACTION_CATEGORIES.map((cat) => `<div class="appr-icon-item" data-act-row="${cat.key}">
      <div class="appr-icon-item-head">
        <div class="appr-icon-name"><b>${cat.label}</b></div>
        <span class="appr-icon-preview-host" data-act-preview-host="${cat.key}">${actionPreviewButton(cat.key, cfg)}</span>
      </div>
      <div class="appr-icon-item-fields">
        <div class="appr-icon-item-field"><span>图案</span>${actionPatternCell(cat, cfg)}</div>
        <div class="appr-icon-item-field"><span>色系</span>${actionColorCell(cat, cfg)}</div>
      </div>
    </div>`).join('');

    const fileRow = `<tr class="appr-icon-row" data-icon-row="file">
      <td><div class="appr-icon-name"><b>文件</b><small>按扩展名自动识别</small></div></td>
      <td><span class="appr-icon-preview-lg appr-doc-preview-inline">${files.map((n) => docIconSvg(n)).join('')}</span></td>
      <td>${docPatternSelect(cfg, false)}</td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-act-color-cell"><input type="color" data-doc="doc_icon_color" value="${esc(cfg.doc_icon_color)}" /><code>${esc(cfg.doc_icon_color)}</code></span></td>
      <td><div class="appr-act-metric-cell"><input type="number" step="1" min="12" max="28" data-appr-key="doc_icon_size" value="${esc(cfg.doc_icon_size)}" /><span>px</span></div></td>
      <td><div class="appr-radius-fx"><div class="appr-act-metric-cell"><input type="number" step="1" min="0" max="12" data-appr-key="doc_icon_radius" value="${esc(cfg.doc_icon_radius)}" /><span>px</span></div><label class="appr-ext-toggle"><input type="checkbox" data-doc="doc_show_ext" ${cfg.doc_show_ext ? 'checked' : ''} /><span>扩展名角标</span></label></div></td>
    </tr>`;

    const folderRow = `<tr class="appr-icon-row" data-icon-row="folder">
      <td><div class="appr-icon-name"><b>文件夹</b><small>可独立于文件图标</small></div></td>
      <td><span class="appr-icon-preview-lg appr-doc-preview-inline">${docIconSvg('资料夹', { folder: true, open: true })}${docIconSvg('项目底稿', { folder: true })}</span></td>
      <td>${docPatternSelect(cfg, true)}</td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-muted">自动</span></td>
      <td><span class="appr-muted">同文件描边</span></td>
      <td><span class="appr-muted">同文件</span></td>
      <td><div class="appr-fx-cell"><label><span>圆角</span><select disabled><option>同文件</option></select></label></div></td>
    </tr>`;

    return `<div class="appr-icon-groups">
      <section class="appr-icon-group-card">
        ${iconGroupHead('软件操作 ICON', '组内统一设置背景、边框、图案色、尺寸、圆角与交互')}
        ${groupControls('g', cfg)}
        ${iconItemGrid(globalRows)}
      </section>
      <section class="appr-icon-group-card">
        ${iconGroupHead('文档操作 ICON', '资源池与云文档的操作菜单 · 透明底、无边框、灰色线条，只选图案')}
        ${iconItemGrid(docActionItems(cfg))}
      </section>
      <section class="appr-icon-group-card">
        ${iconGroupHead('表格操作 ICON', '组内统一设置外观与交互，按钮间距也在此调整')}
        ${groupControls('t', cfg)}
        ${iconItemGrid(actionRows)}
      </section>
      <section class="appr-icon-group-card">
        ${iconGroupHead('文件类型 ICON', '文件夹与文件类型图标 · 保留扩展名识别')}
        <div class="appr-icon-table-wrap">
          <table class="appr-icon-table">
            <thead><tr>
              <th>名称</th><th>预览</th><th>图案选择</th><th>色系选择</th><th>背景色</th><th>边框色</th><th>图案色</th><th>尺寸</th><th>圆角 / 其他</th>
            </tr></thead>
            <tbody>${fileRow}${folderRow}</tbody>
          </table>
        </div>
      </section>
    </div>`;
  }

  function progressSettingsHtml(cfg) {
    return `<div class="appr-progress-line">
      <label class="appr-frame-field"><span>长度</span>${fieldInput('progress_width', cfg.progress_width, 'px', { min: 4, max: 160, step: 1 })}</label>
      <label class="appr-frame-field"><span>高度</span>${fieldInput('progress_height', cfg.progress_height, 'px', { min: 1, max: 10, step: 1 })}</label>
      <label class="appr-frame-field"><span>圆角</span>${fieldInput('progress_radius', cfg.progress_radius, 'px', { min: 0, max: 999, step: 1 })}</label>
      <label class="appr-frame-field"><span>百分比小数</span>${fieldInput('progress_decimals', cfg.progress_decimals, '位', { min: 0, max: 2, step: 1 })}</label>
      <label class="appr-frame-field"><span>轨道色</span><span class="appr-color-wrap"><input type="color" data-progress="progress_track" value="${esc(cfg.progress_track)}" /><code>${esc(cfg.progress_track)}</code></span></label>
      <label class="appr-frame-field"><span>填充色</span><span class="appr-color-wrap"><input type="color" data-progress="progress_fill" value="${esc(cfg.progress_fill)}" /><code>${esc(cfg.progress_fill)}</code></span></label>
      <label class="appr-frame-field"><span>显示百分比</span><span class="appr-switch small"><input type="checkbox" data-progress="progress_show_value" ${cfg.progress_show_value ? 'checked' : ''} /><i></i></span></label>
      <div class="appr-progress-demo"><span class="appr-progress-track" style="width:${Math.min(cfg.progress_width, 160)}px;height:${cfg.progress_height}px;border-radius:${cfg.progress_radius}px;background:${esc(cfg.progress_track)}"><i style="width:68%;background:${esc(cfg.progress_fill)};border-radius:${cfg.progress_radius}px"></i></span><b>${window.uiProgressPct(68)}</b></div>
    </div>`;
  }

  function tableElPreviewHtml(field, rule) {
    if (field.pct && state.config.percent_display === 'bar') return `<span class="appr-pct-preview" data-preview-for="${field.key}">${window.uiPercentBar(70)}</span>`;
    const sample = field.money
      ? window.uiFormatAmount(field.sample, { decimals: state.config.amount_decimals, grouping: state.config.amount_grouping })
      : field.num
        ? window.uiFormatNumber(field.sample, { decimals: state.config.number_decimals, grouping: state.config.number_grouping })
        : field.pct
          ? window.uiFormatPercent(70)
          : field.sample;
    if (field.avatar) return `<span class="appr-avatar-sample" data-preview-for="${field.key}" style="width:${rule.size}px;height:${rule.size}px;border-color:${rule.color};font-weight:${rule.bold ? 700 : 600}">领</span>`;
    return `<span class="appr-el-sample" data-preview-for="${field.key}">${esc(sample)}</span>`;
  }

  const NEGATIVE_FORMAT_OPTIONS = [
    ['sign_same', '同色加负号'],
    ['minus_red', '红色加负号'],
    ['paren_same', '同色加括号'],
    ['paren_red', '红色加括号'],
  ];
  function negativeFormatSelect(kind) {
    const key = kind === 'amount' ? 'amount_negative' : 'number_negative';
    return `<label>负值 <select data-num="${key}">${NEGATIVE_FORMAT_OPTIONS.map(([v, l]) => `<option value="${v}" ${state.config[key] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
  }

  function elementRow(field) {
    const rule = state.config.table_elements[field.key];
    let special = '<span class="appr-muted">—</span>';
    if (field.money) {
      special = `<div class="appr-special"><label>小数 <select data-global="amount_decimals">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${state.config.amount_decimals === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="appr-check"><input type="checkbox" data-global="amount_grouping" ${state.config.amount_grouping ? 'checked' : ''} /><span>千分位</span></label>${negativeFormatSelect('amount')}</div>`;
    } else if (field.num) {
      special = `<div class="appr-special"><label>小数 <select data-global="number_decimals">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${state.config.number_decimals === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="appr-check"><input type="checkbox" data-global="number_grouping" ${state.config.number_grouping ? 'checked' : ''} /><span>千分位</span></label>${negativeFormatSelect('number')}</div>`;
    } else if (field.pct) {
      special = `<div class="appr-special appr-percent-special"><label>小数 <select data-pct="percent_decimals">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${state.config.percent_decimals === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label>显示 <select data-pct="percent_display"><option value="number" ${state.config.percent_display === 'number' ? 'selected' : ''}>数字</option><option value="bar" ${state.config.percent_display === 'bar' ? 'selected' : ''}>进度条</option></select></label></div>`;
    } else if (field.avatar) {
      special = '<span class="appr-muted">圆形 · 边框色</span>';
    } else if (field.key === 'control') {
      special = `<span class="appr-muted">宽 ${state.config.filter_width}/${state.config.search_width} · 高 ${state.config.control_height}</span>`;
    }
    return `<tr data-el-row="${field.key}">
      <td><div class="appr-el-name"><b>${esc(field.label)}</b><small>${esc(field.note)}</small></div><div class="appr-el-preview">${tableElPreviewHtml(field, rule)}</div></td>
      <td><div class="appr-input tight"><input type="number" step="0.5" min="${field.key === 'avatar' ? 16 : 8}" max="${field.key === 'avatar' ? 64 : 28}" data-el="${field.key}.size" value="${esc(rule.size)}" /><span class="appr-unit">px</span></div></td>
      <td><div class="appr-color-wrap"><input type="color" data-el="${field.key}.color" value="${esc(rule.color)}" /><code>${esc(rule.color)}</code></div></td>
      <td><label class="appr-check center"><input type="checkbox" data-el="${field.key}.bold" ${rule.bold ? 'checked' : ''} /><span>加粗</span></label></td>
      <td><select class="appr-align" data-el="${field.key}.align">${[['left', '左对齐'], ['center', '居中'], ['right', '右对齐']].map(([v, l]) => `<option value="${v}" ${rule.align === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td>${special}</td>
    </tr>`;
  }

  function frameField(f) {
    return `<label class="appr-frame-field"><span>${f.label}</span>${fieldInput(f.key, state.config[f.key], f.unit, { step: f.unit === '位' ? 1 : 0.5 })}</label>`;
  }

  function themeOptions() {
    return Object.entries(THEMES).map(([key, t]) => `<button type="button" class="appr-theme ${state.config.theme_preset === key ? 'active' : ''}" data-theme="${key}">
      <span class="appr-swatches"><i style="background:${t.brand}"></i><i style="background:${t.blue}"></i><i style="background:${t.soft}"></i></span>
      <b>${t.label}</b><small>${t.note}</small>
    </button>`).join('');
  }

  async function renderAppearancePanel(root) {
    root.innerHTML = '<div class="card fr-loading"><span class="fr-spin"></span>正在加载外观设置…</div>';
    await load(true);
    const cfg = state.config;
    const t = themeOf(cfg.theme_preset);
    root.innerHTML = `
      <div class="page-tabs" role="tablist" aria-label="外观设置分类">
        <button type="button" class="page-tab active" role="tab" aria-selected="true" data-appr-tab="global">全局</button>
        <button type="button" class="page-tab" role="tab" aria-selected="false" data-appr-tab="assistant">工作台</button>
        <button type="button" class="page-tab" role="tab" aria-selected="false" data-appr-tab="icons">ICON</button>
        <button type="button" class="page-tab" role="tab" aria-selected="false" data-appr-tab="table">表格</button>
      </div>

      <section class="card appr-shell">
        <div class="appr-tab-panes">
          <section class="appr-section appr-tab-pane active" data-tab-pane="global">
            <div class="appr-section-head"><div><h4>窗口</h4><p>系统标识、名称与主题配色，作用于登录页、顶部导航与工作台。</p></div></div>
            <div class="appr-window-preview" id="apprWinPreview" style="--preview-brand:${t.brand};--preview-dark:${t.nav};--preview-soft:${t.soft};--preview-blue:${t.blue}">
              <div class="appr-window-bar"><span class="appr-win-dots"><i></i><i></i><i></i></span><span class="appr-win-title">${esc(cfg.system_name)}</span></div>
              <div class="appr-window-body">
                <img class="appr-win-logo" id="apprWinLogo" src="${esc(cfg.system_logo)}" alt="系统 Logo" />
                <div><b id="apprWinName">${esc(cfg.system_name)}</b><small>AIVESTOR LY · 办公与协同工作台</small></div>
                <span class="appr-win-badge" id="apprWinFrame">${cfg.hide_win_frame ? '无边框窗口' : '系统窗口'}</span>
              </div>
            </div>
            <div class="appr-window-grid">
              <div class="appr-window-item">
                <label>系统 Logo</label>
                <div class="appr-logo-upload">
                  <img id="apprSysLogo" src="${esc(cfg.system_logo)}" alt="Logo" />
                  <div><label class="btn sm subtle appr-upload-btn">上传 Logo<input type="file" id="apprLogoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" /></label><button class="btn sm ghost" type="button" id="apprLogoReset">恢复默认</button><small>建议透明 PNG / SVG，正方形。</small></div>
                </div>
              </div>
              <div class="appr-window-item">
                <label>系统名称</label>
                <input class="appr-text-input" id="apprSystemName" value="${esc(cfg.system_name)}" maxlength="40" />
                <small>显示在登录页、顶部导航与浏览器标题。</small>
              </div>
              <div class="appr-window-item full">
                <label>配色方案</label>
                <div class="appr-theme-grid" id="apprThemeGrid">${themeOptions()}</div>
              </div>
              <div class="appr-window-item full">
                <label class="appr-toggle-line"><span><b>隐藏 Windows 系统窗口</b><small>隐藏客户端原生标题栏，只保留平台内容区；客户端重启后生效。</small></span><span class="appr-switch"><input type="checkbox" id="apprHideFrame" ${cfg.hide_win_frame ? 'checked' : ''} /><i></i></span></label>
              </div>
            </div>
            <div class="appr-subhead"><b>动态图标</b><span>知识图谱轮播与节点动效</span></div>
            <div class="appr-frame-grid">
              <label class="appr-frame-field"><span>知识图谱翻页间隔</span>${fieldInput('graph_autoplay_seconds', cfg.graph_autoplay_seconds, '秒', { min: 3, max: 60, step: 1 })}</label>
            </div>
            <p class="appr-note">无人操作时，知识图谱停留满该秒数后自动翻页；点击、拖拽或悬停聚焦节点会重新计时。</p>
          </section>

          <section class="appr-section appr-tab-pane" data-tab-pane="assistant">
            <div class="appr-section-head"><div><h4>工作台</h4><p>统一设置个人助理、项目协同、基金协同、运营协同的配色、字号与对话气泡。</p></div></div>
            <div class="appr-assistant-preview" id="apprAssistantPreview">
              <div class="aa-side">
                <div class="aa-side-brand"><span class="aa-mark">✧</span><b>工作台</b><span class="aa-add"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.4 3.6h11.2a1.8 1.8 0 0 1 1.8 1.8v7.1a1.8 1.8 0 0 1-1.8 1.8H8.9l-3.4 2.3v-2.3H4.4a1.8 1.8 0 0 1-1.8-1.8V5.4a1.8 1.8 0 0 1 1.8-1.8Z"/><path d="M10 7v4.6M7.7 9.3h4.6"/></svg></span></div>
                <div class="aa-topic active">写首诗</div>
                <div class="aa-topic">项目复盘</div>
                <div class="aa-topic">访谈提纲</div>
              </div>
              <div class="aa-main">
                <div class="aa-main-head"><b>写首诗</b><span class="aa-tools"><i>✎</i><i><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.3 6h11.4M8 3.7h4M6.2 6l.6 10.2h6.4L13.8 6M8.2 9v4.2M11.8 9v4.2"/></svg></i></span></div>
                <div class="aa-msg me">帮我写一首关于秋天的短诗。</div>
                <div class="aa-msg collab">协助者：我补一组项目背景，方便一起改。</div>
                <div class="aa-msg ai">可以，我先起一个温柔的开头，再慢慢收束。</div>
                <div class="aa-input"><div class="aa-input-main"><span class="aa-chip is-file"><b>文件</b><span>项目资料.pdf</span></span><span class="aa-chip is-selection"><b>选中</b><span>财务数据</span></span><span class="aa-input-ph">给助理发消息…</span></div><i>✧</i></div>
              </div>
            </div>
            <div class="appr-assistant-grid">
              <label class="appr-frame-field"><span>主题色</span><div class="appr-color-wrap"><input type="color" data-assistant="assistant_accent" value="${esc(cfg.assistant_accent)}" /><code data-code-for="assistant_accent">${esc(cfg.assistant_accent)}</code></div></label>
              <label class="appr-frame-field"><span>页面底色</span><div class="appr-color-wrap"><input type="color" data-assistant="assistant_bg" value="${esc(cfg.assistant_bg)}" /><code data-code-for="assistant_bg">${esc(cfg.assistant_bg)}</code></div></label>
              <label class="appr-frame-field"><span>卡片底色</span><div class="appr-color-wrap"><input type="color" data-assistant="assistant_surface" value="${esc(cfg.assistant_surface)}" /><code data-code-for="assistant_surface">${esc(cfg.assistant_surface)}</code></div></label>
              <label class="appr-frame-field"><span>正文字号</span>${fieldInput('assistant_font_size', cfg.assistant_font_size, 'px', { min: 12, max: 16, step: 1 })}</label>
              <label class="appr-frame-field"><span>标题字号</span>${fieldInput('assistant_title_size', cfg.assistant_title_size, 'px', { min: 15, max: 22, step: 1 })}</label>
            </div>
            <div class="appr-subhead"><b>对话气泡</b><span>个人助理与三类协同共用；文字颜色按底色自动取深色或白色</span></div>
            <div class="appr-assistant-grid">
              <label class="appr-frame-field"><span>本人气泡</span><div class="appr-color-wrap"><input type="color" data-assistant="workbench_bubble_me" value="${esc(cfg.workbench_bubble_me)}" /><code data-code-for="workbench_bubble_me">${esc(cfg.workbench_bubble_me)}</code></div></label>
              <label class="appr-frame-field"><span>协助者气泡</span><div class="appr-color-wrap"><input type="color" data-assistant="workbench_bubble_other" value="${esc(cfg.workbench_bubble_other)}" /><code data-code-for="workbench_bubble_other">${esc(cfg.workbench_bubble_other)}</code></div></label>
              <label class="appr-frame-field"><span>Agent 气泡</span><div class="appr-color-wrap"><input type="color" data-assistant="workbench_bubble_agent" value="${esc(cfg.workbench_bubble_agent)}" /><code data-code-for="workbench_bubble_agent">${esc(cfg.workbench_bubble_agent)}</code></div></label>
              <label class="appr-frame-field"><span>气泡圆角</span>${fieldInput('workbench_bubble_radius', cfg.workbench_bubble_radius, 'px', { min: 0, max: 24, step: 1 })}</label>
            </div>
            <div class="appr-subhead"><b>引用胶囊</b><span>文件引用与选中内容分别配色；胶囊与正文同行混排，超长自动省略</span></div>
            <div class="appr-assistant-grid">
              <label class="appr-frame-field"><span>文件胶囊</span><div class="appr-color-wrap"><input type="color" data-assistant="workbench_chip_file" value="${esc(cfg.workbench_chip_file)}" /><code data-code-for="workbench_chip_file">${esc(cfg.workbench_chip_file)}</code></div></label>
              <label class="appr-frame-field"><span>选中胶囊</span><div class="appr-color-wrap"><input type="color" data-assistant="workbench_chip_selection" value="${esc(cfg.workbench_chip_selection)}" /><code data-code-for="workbench_chip_selection">${esc(cfg.workbench_chip_selection)}</code></div></label>
            </div>
            <p class="appr-note">配色作用于个人助理与项目、基金、运营协同的页面主色、背景、卡片和对话区域；字号控制正文与标题；气泡颜色分别对应本人、协助者和 Agent；引用胶囊颜色分别对应文件引用与选中内容引用。</p>
          </section>

          <section class="appr-section appr-tab-pane" data-tab-pane="icons">
            <div class="appr-section-head"><div><h4>ICON 设计</h4><p>导航图标按一级、二级分别配置；软件操作、文档操作、表格操作与文件类型图标统一在下方分组配置。</p></div></div>
            ${navConfigBlock(cfg)}
            ${iconDesignTable(cfg)}
            <p class="appr-note">导航 ICON 的颜色跟随系统主色；软件操作、表格操作在组标题行统一设置背景、边框、图案色、尺寸、圆角及交互效果，行内只选择图案与色系。文档操作只选择图案，统一为透明底、无边框、灰色线条。</p>
          </section>

          <section class="appr-section appr-tab-pane" data-tab-pane="table">
            <div class="appr-section-head"><div><h4>表格</h4><p>逐项配置表格元素的尺寸、颜色、字重与对齐；金额和数字可单独设置小数位与千分位。</p></div></div>
            <div class="appr-el-wrap">
              <table class="appr-el-table">
                <thead><tr><th>元素</th><th>尺寸</th><th>颜色</th><th>加粗</th><th>对齐</th><th>格式</th></tr></thead>
                <tbody>${TABLE_FIELDS.map(elementRow).join('')}</tbody>
              </table>
            </div>
            <div class="appr-subhead"><b>表格框架</b><span>控制密度、圆角与组件宽度</span></div>
            <div class="appr-frame-grid">${FRAME_FIELDS.map(frameField).join('')}</div>
            <div class="appr-subhead"><b>进度条</b><span>实缴率、完成度等表格内进度条</span></div>
            ${progressSettingsHtml(cfg)}
          </section>
        </div>

        <div class="appr-footer">
          <small>修改仅影响全站展示标准，不改动业务数据。</small>
          <div><button class="btn subtle" type="button" id="apprReset">恢复默认</button></div>
        </div>
      </section>`;

    root.querySelectorAll('[data-appr-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const key = tab.dataset.apprTab;
        root.querySelectorAll('[data-appr-tab]').forEach((x) => {
          const on = x === tab;
          x.classList.toggle('active', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        root.querySelectorAll('[data-tab-pane]').forEach((pane) => pane.classList.toggle('active', pane.dataset.tabPane === key));
        if (typeof root.scrollTo === 'function') root.scrollTo({ top: 0, behavior: 'auto' });
      });
    });

    const syncNavPreview = () => {
      root.querySelectorAll('[data-nav-live]').forEach((el) => {
        el.innerHTML = navIconPreview(el.dataset.navLive, state.config);
      });
    };
    root.querySelectorAll('[data-nav-scheme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const level = navLevelKey(btn.dataset.navLevel);
        const field = level === 'primary' ? 'nav_primary_icon_set' : 'nav_secondary_icon_set';
        state.config[field] = btn.dataset.navScheme;
        root.querySelectorAll(`[data-nav-scheme][data-nav-level="${level}"]`).forEach((x) => {
          const on = x === btn;
          x.classList.toggle('active', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        syncNavPreview();
        if (typeof window.applyNavIconStyle === 'function') window.applyNavIconStyle();
      });
    });
    root.querySelectorAll('[data-nav-size]').forEach((input) => {
      input.addEventListener('input', () => {
        const level = navLevelKey(input.dataset.navSize);
        const field = level === 'primary' ? 'nav_primary_icon_size' : 'nav_secondary_icon_size';
        const min = Number(input.min) || 12;
        const max = Number(input.max) || 26;
        const n = Number(input.value);
        state.config[field] = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : navSizeFor(state.config, level);
        syncNavPreview();
        if (typeof window.applyNavIconStyle === 'function') window.applyNavIconStyle();
      });
      input.addEventListener('change', () => {
        input.value = navSizeFor(state.config, input.dataset.navSize);
      });
    });

    const syncActPreview = () => {
      const strip = root.querySelector('#apprActPreview');
      if (strip) strip.innerHTML = actionPreviewStrip(state.config);
    };
    const syncGactPreview = () => {
      const strip = root.querySelector('#apprGactPreview');
      if (strip) strip.innerHTML = globalActionPreviewStrip(state.config);
    };
    const refreshGactRow = (cat) => {
      const pattern = state.config.global_action_patterns[cat];
      const svg = globalActionSvg(cat, pattern);
      const head = root.querySelector(`[data-gact-head-ico="${cat}"]`);
      if (head) head.innerHTML = svg;
      const cell = root.querySelector(`[data-gact-pattern-ico="${cat}"]`);
      if (cell) cell.innerHTML = svg;
      const host = root.querySelector(`[data-gact-preview-host="${cat}"]`);
      if (host) host.innerHTML = globalActionPreviewButton({ key: cat }, state.config);
    };
    const refreshGactRows = () => GLOBAL_ACTION_CATEGORIES.forEach((cat) => refreshGactRow(cat.key));
    const refreshActRow = (cat) => {
      const host = root.querySelector(`[data-act-preview-host="${cat}"]`);
      if (host) host.innerHTML = actionPreviewButton(cat, state.config);
      const ico = root.querySelector(`[data-act-pattern-ico="${cat}"]`);
      if (ico) ico.innerHTML = actionIconSvgByKey(state.config.action_patterns[cat], state.config.action_icon_set);
    };
    const refreshActRows = () => ACTION_CATEGORIES.forEach((cat) => refreshActRow(cat.key));
    const refreshActTableVisuals = () => {
      ACTION_CATEGORIES.forEach((cat) => {
        const base = state.config.action_colors[cat.key];
        const headDot = root.querySelector(`[data-act-cat-dot="${cat.key}"]`);
        if (headDot) headDot.style.background = base;
        const applyDot = (mapKey, role) => {
          const dot = root.querySelector(`[data-tone-dot="${mapKey}-${cat.key}"]`);
          if (!dot) return;
          const tone = state.config[mapKey][cat.key];
          const color = role === 'fg'
            ? actionFgColor(base, state.config.action_bg_tones[cat.key], tone)
            : actionToneColor(base, tone);
          if (tone === 'none') {
            dot.style.background = '#fff';
            dot.style.backgroundImage = 'linear-gradient(135deg,#dce4ef 25%,transparent 25%,transparent 75%,#dce4ef 75%)';
            dot.style.backgroundSize = '6px 6px';
          } else {
            dot.style.background = color;
            dot.style.backgroundImage = 'none';
          }
          dot.style.border = role === 'border' || tone === 'none' ? `1px solid ${tone === 'none' ? '#d5deea' : color}` : '0';
        };
        applyDot('action_bg_tones', 'bg');
        applyDot('action_border_tones', 'border');
        applyDot('action_fg_tones', 'fg');
      });
      const base = state.config.action_colors.detail;
      [['action_bg_tone', 'bg'], ['action_border_tone', 'border'], ['action_fg_tone', 'fg']].forEach(([key, role]) => {
        const dot = root.querySelector(`[data-act-global-dot="${key}"]`);
        if (!dot) return;
        const tone = state.config[key];
        const color = role === 'fg' ? actionFgColor(base, state.config.action_bg_tone, tone) : actionToneColor(base, tone);
        if (tone === 'none') {
          dot.style.background = '#fff';
          dot.style.backgroundImage = 'linear-gradient(135deg,#dce4ef 25%,transparent 25%,transparent 75%,#dce4ef 75%)';
          dot.style.backgroundSize = '6px 6px';
        } else {
          dot.style.background = color;
          dot.style.backgroundImage = 'none';
        }
        dot.style.border = role === 'border' || tone === 'none' ? `1px solid ${tone === 'none' ? '#d5deea' : color}` : '0';
      });
    };
    const syncNumPreview = () => {
      const box = root.querySelector('.appr-num-preview');
      if (!box) return;
      box.innerHTML = `<span>百分比 <b>${window.uiFormatPercent(12.345)}</b></span><span>金额 <b class="${window.uiNegativeClass(-1234567.8, 'amount')}">${window.uiFormatAmount(-1234567.8)}</b></span><span>数字 <b class="${window.uiNegativeClass(-12345.67, 'number')}">${window.uiFormatNumber(-12345.67)}</b></span>`;
    };
    const syncProgressPreview = () => {
      const track = root.querySelector('.appr-progress-track');
      if (!track) return;
      track.style.width = Math.min(state.config.progress_width, 160) + 'px';
      track.style.height = state.config.progress_height + 'px';
      track.style.borderRadius = state.config.progress_radius + 'px';
      track.style.background = state.config.progress_track;
      const fill = track.querySelector('i');
      if (fill) { fill.style.background = state.config.progress_fill; fill.style.borderRadius = state.config.progress_radius + 'px'; }
      const val = track.parentElement && track.parentElement.querySelector('b');
      if (val) val.style.display = state.config.progress_show_value ? '' : 'none';
    };

    root.querySelectorAll('[data-act-style]').forEach((btn) => btn.addEventListener('click', () => {
      state.config.action_style = btn.dataset.actStyle;
      root.querySelectorAll('[data-act-style]').forEach((b) => b.classList.toggle('active', b === btn));
      document.body.dataset.actionStyle = state.config.action_style;
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-icon]').forEach((btn) => btn.addEventListener('click', () => {
      state.config.action_icon_set = btn.dataset.actIcon;
      root.querySelectorAll('[data-act-icon]').forEach((b) => b.classList.toggle('active', b === btn));
      document.body.dataset.actionIcons = state.config.action_icon_set;
      applyActionIconSet();
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-color]').forEach((el) => el.addEventListener('input', () => {
      const key = el.dataset.actColor;
      state.config.action_colors[key] = el.value;
      const code = el.parentElement.querySelector('code');
      if (code) code.textContent = el.value;
      refreshActTableVisuals();
      refreshActRow(key);
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-pattern]').forEach((el) => el.addEventListener('change', () => {
      const cat = el.dataset.actPattern;
      state.config.action_patterns[cat] = el.value;
      refreshActRow(cat);
      applyActionIconSet();
      syncActPreview();
    }));
    root.querySelectorAll('[data-gact-pattern]').forEach((el) => el.addEventListener('change', () => {
      const cat = el.dataset.gactPattern;
      state.config.global_action_patterns[cat] = el.value;
      refreshGactRow(cat);
      applyActionIconSet();
      syncGactPreview();
    }));
    root.querySelectorAll('[data-docact-pattern]').forEach((el) => el.addEventListener('change', () => {
      const cat = el.dataset.docactPattern;
      state.config.doc_action_patterns[cat] = el.value;
      const ico = root.querySelector(`[data-docact-pattern-ico="${cat}"]`);
      if (ico) ico.innerHTML = docActionSvg(cat, el.value);
      const host = root.querySelector(`[data-docact-preview-host="${cat}"]`);
      if (host) host.innerHTML = docActionPreviewButton(DOC_ACTION_CATEGORIES.find((x) => x.key === cat), state.config);
    }));
    root.querySelectorAll('[data-gact-color]').forEach((el) => el.addEventListener('input', () => {
      const cat = el.dataset.gactColor;
      state.config.global_action_colors[cat] = el.value;
      const code = el.parentElement.querySelector('code');
      if (code) code.textContent = el.value;
      refreshGactRow(cat);
      syncGactPreview();
    }));
    root.querySelectorAll('[data-nav-set]').forEach((el) => el.addEventListener('change', () => {
      state.config.nav_icon_set = el.value;
      document.body.dataset.navIcons = el.value;
      root.querySelectorAll('.appr-nav-preview .nav-glyph').forEach((g) => { g.className = `nav-glyph nav-glyph-${el.value}`; });
      if (typeof window.applyNavIconStyle === 'function') window.applyNavIconStyle();
    }));
    root.querySelectorAll('[data-gact-tone]').forEach((el) => el.addEventListener('change', () => {
      const role = el.dataset.gactTone;
      const cat = el.dataset.gactToneCat;
      const mapKey = role === 'bg' ? 'global_action_bg_tones' : role === 'border' ? 'global_action_border_tones' : 'global_action_fg_tones';
      state.config[mapKey][cat] = el.value;
      refreshGactRow(cat);
    }));
    root.querySelectorAll('[data-gact-metric]').forEach((el) => el.addEventListener('input', () => {
      const isSize = el.dataset.gactMetric === 'size';
      const cat = el.dataset.gactMetricCat;
      const min = isSize ? 18 : 0;
      const max = isSize ? 42 : 16;
      state.config[isSize ? 'global_action_sizes' : 'global_action_radii'][cat] = Math.max(min, Math.min(max, num(el.value, isSize ? 30 : 8)));
      refreshGactRow(cat);
    }));
    root.querySelectorAll('[data-gact-fx]').forEach((el) => el.addEventListener('change', () => {
      const field = el.dataset.gactFx;
      const cat = el.dataset.gactFxCat;
      state.config[field === 'hover' ? 'global_action_hovers' : 'global_action_clicks'][cat] = el.value;
    }));
    root.querySelectorAll('[data-gact-group-tone]').forEach((el) => el.addEventListener('change', () => {
      const role = el.dataset.gactGroupTone;
      const mapKey = role === 'bg' ? 'global_action_bg_tones' : role === 'border' ? 'global_action_border_tones' : 'global_action_fg_tones';
      GLOBAL_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = el.value; });
      refreshGactRows();
    }));
    root.querySelectorAll('[data-gact-group-metric]').forEach((el) => el.addEventListener('input', () => {
      const isSize = el.dataset.gactGroupMetric === 'size';
      const min = isSize ? 18 : 0;
      const max = isSize ? 42 : 16;
      const value = Math.max(min, Math.min(max, num(el.value, isSize ? 30 : 8)));
      const mapKey = isSize ? 'global_action_sizes' : 'global_action_radii';
      GLOBAL_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = value; });
      refreshGactRows();
    }));
    root.querySelectorAll('[data-gact-group-fx]').forEach((el) => el.addEventListener('change', () => {
      const kind = el.dataset.gactGroupFx;
      const mapKey = kind === 'hover' ? 'global_action_hovers' : 'global_action_clicks';
      GLOBAL_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = el.value; });
      refreshGactRows();
    }));
    root.querySelectorAll('[data-act-fx]').forEach((el) => el.addEventListener('change', () => {
      const field = el.dataset.actFx;
      const cat = el.dataset.actFxCat;
      state.config[field === 'hover' ? 'action_hovers' : 'action_clicks'][cat] = el.value;
    }));
    root.querySelectorAll('[data-act-group-tone]').forEach((el) => el.addEventListener('change', () => {
      const role = el.dataset.actGroupTone;
      const mapKey = role === 'bg' ? 'action_bg_tones' : role === 'border' ? 'action_border_tones' : 'action_fg_tones';
      ACTION_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = el.value; });
      refreshActRows();
      refreshActTableVisuals();
    }));
    root.querySelectorAll('[data-act-group-metric]').forEach((el) => el.addEventListener('input', () => {
      const isSize = el.dataset.actGroupMetric === 'size';
      const min = isSize ? 18 : 0;
      const max = isSize ? 36 : 14;
      const value = Math.max(min, Math.min(max, num(el.value, isSize ? 24 : 7)));
      const mapKey = isSize ? 'action_sizes' : 'action_radii';
      ACTION_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = value; });
      refreshActRows();
    }));
    root.querySelectorAll('[data-act-group-fx]').forEach((el) => el.addEventListener('change', () => {
      const kind = el.dataset.actGroupFx;
      const mapKey = kind === 'hover' ? 'action_hovers' : 'action_clicks';
      ACTION_GROUP_KEYS.forEach((key) => { state.config[mapKey][key] = el.value; });
      refreshActRows();
    }));
    root.querySelectorAll('[data-act-group-gap]').forEach((el) => el.addEventListener('input', () => {
      const value = Math.max(2, Math.min(14, num(el.value, 6)));
      ACTION_GROUP_KEYS.forEach((key) => { state.config.action_gaps[key] = value; });
    }));
    root.querySelectorAll('[data-act-gap-cat]').forEach((el) => el.addEventListener('input', () => {
      const cat = el.dataset.actGapCat;
      state.config.action_gaps[cat] = Math.max(2, Math.min(14, num(el.value, 6)));
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-global-tone]').forEach((el) => el.addEventListener('change', () => {
      state.config[el.dataset.actGlobalTone] = el.value;
      refreshActTableVisuals();
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-tone]').forEach((el) => el.addEventListener('change', () => {
      const mapKey = el.dataset.actTone;
      const cat = el.dataset.actToneCat;
      state.config[mapKey][cat] = el.value;
      refreshActTableVisuals();
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-item]').forEach((el) => el.addEventListener('input', () => {
      const mapKey = el.dataset.actItem;
      const cat = el.dataset.actItemCat;
      const min = mapKey === 'action_sizes' ? 18 : 0;
      const max = mapKey === 'action_sizes' ? 36 : 14;
      state.config[mapKey][cat] = Math.max(min, Math.min(max, num(el.value, mapKey === 'action_sizes' ? 24 : 7)));
      syncActPreview();
    }));
    root.querySelectorAll('[data-act-hover]').forEach((el) => el.addEventListener('change', () => {
      state.config.action_hover = el.dataset.actHover;
      root.querySelectorAll('[data-act-hover]').forEach((x) => x.closest('.appr-radio-pill').classList.toggle('active', x.checked));
      document.body.dataset.actHover = state.config.action_hover;
    }));
    root.querySelectorAll('[data-act-click]').forEach((el) => el.addEventListener('change', () => {
      state.config.action_click = el.dataset.actClick;
      root.querySelectorAll('[data-act-click]').forEach((x) => x.closest('.appr-radio-pill').classList.toggle('active', x.checked));
      document.body.dataset.actClick = state.config.action_click;
    }));
    root.querySelectorAll('[data-pct]').forEach((el) => el.addEventListener('change', () => {
      const key = el.dataset.pct;
      state.config[key] = el.type === 'checkbox' ? el.checked : (key === 'percent_decimals' ? Number(el.value) : el.value);
      syncNumPreview();
      syncTablePreview();
    }));

    root.querySelectorAll('[data-doc-set]').forEach((btn) => btn.addEventListener('click', () => {
      state.config.doc_icon_set = btn.dataset.docSet;
      root.querySelectorAll('[data-doc-set]').forEach((b) => b.classList.toggle('active', b === btn));
      document.body.dataset.docIcons = state.config.doc_icon_set;
      syncDocPreview();
    }));
    root.querySelectorAll('[data-folder-set]').forEach((btn) => btn.addEventListener('click', () => {
      state.config.doc_folder_set = btn.dataset.folderSet;
      root.querySelectorAll('[data-folder-set]').forEach((b) => b.classList.toggle('active', b === btn));
      syncDocPreview();
    }));
    root.querySelectorAll('[data-doc-set-select]').forEach((el) => el.addEventListener('change', () => {
      state.config.doc_icon_set = el.value;
      document.body.dataset.docIcons = el.value;
      syncDocPreview();
    }));
    root.querySelectorAll('[data-folder-set-select]').forEach((el) => el.addEventListener('change', () => {
      state.config.doc_folder_set = el.value;
      syncDocPreview();
    }));
    root.querySelectorAll('[data-num]').forEach((el) => el.addEventListener('change', () => {
      const key = el.dataset.num;
      state.config[key] = el.type === 'checkbox' ? el.checked : (el.tagName === 'SELECT' && ['percent_decimals'].includes(key) ? Number(el.value) : el.value);
      if (key === 'percent_decimals') state.config[key] = Math.max(0, Math.min(3, Number(el.value)));
      syncNumPreview();
      syncTablePreview();
    }));
    root.querySelectorAll('[data-progress]').forEach((el) => el.addEventListener(el.type === 'color' ? 'input' : 'change', () => {
      const key = el.dataset.progress;
      state.config[key] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'color') {
        const code = el.parentElement.querySelector('code');
        if (code) code.textContent = el.value;
      }
      syncProgressPreview();
    }));

    const syncWindowPreview = () => {
      const name = root.querySelector('#apprSystemName').value.trim() || DEFAULTS.system_name;
      const preview = root.querySelector('#apprWinPreview');
      preview.querySelector('.appr-win-title').textContent = name;
      root.querySelector('#apprWinName').textContent = name;
      const activeTheme = themeOf(state.config.theme_preset);
      preview.style.setProperty('--preview-brand', activeTheme.brand);
      preview.style.setProperty('--preview-dark', activeTheme.nav);
      preview.style.setProperty('--preview-soft', activeTheme.soft);
      preview.style.setProperty('--preview-blue', activeTheme.blue);
      root.querySelector('#apprWinFrame').textContent = root.querySelector('#apprHideFrame').checked ? '无边框窗口' : '系统窗口';
    };
    root.querySelector('#apprSystemName').addEventListener('input', (e) => { state.config.system_name = e.target.value.trim().slice(0, 40) || DEFAULTS.system_name; syncWindowPreview(); applyBrand(); });
    root.querySelector('#apprHideFrame').addEventListener('change', (e) => { state.config.hide_win_frame = e.target.checked; document.body.classList.toggle('app-hide-win-frame', e.target.checked); syncWindowPreview(); });
    root.querySelector('#apprThemeGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme]');
      if (!btn) return;
      state.config.theme_preset = btn.dataset.theme;
      root.querySelectorAll('.appr-theme').forEach((b) => b.classList.toggle('active', b === btn));
      applyTheme(state.config.theme_preset);
      syncWindowPreview();
    });
    root.querySelector('#apprLogoFile').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (!/^image\//.test(file.type)) { toast('请选择 PNG、JPG、WebP 或 SVG 图片', 'err'); return; }
      if (file.size > 2 * 1024 * 1024) { toast('Logo 不能超过 2MB', 'err'); return; }
      try {
        const url = await uploadLogo(file);
        state.config.system_logo = url;
        root.querySelector('#apprSysLogo').src = url;
        root.querySelector('#apprWinLogo').src = url;
        applyBrand();
        toast('Logo 已上传，保存后全站生效');
      } catch (err) { toast(err.message, 'err'); }
      e.target.value = '';
    });
    root.querySelector('#apprLogoReset').onclick = () => {
      state.config.system_logo = DEFAULTS.system_logo;
      root.querySelector('#apprSysLogo').src = DEFAULTS.system_logo;
      root.querySelector('#apprWinLogo').src = DEFAULTS.system_logo;
      applyBrand();
    };

    const syncDocPreview = () => {
      const host = root.querySelector('#apprDocPreview');
      if (host) {
        host.classList.toggle('doc-ext-off', !state.config.doc_show_ext);
        host.style.setProperty('--doc-icon-size', state.config.doc_icon_size + 'px');
        renderDocPreview(host);
      }
      const files = DOC_PREVIEW_FILES;
      const fileHost = root.querySelector('[data-icon-row="file"] .appr-doc-preview-inline');
      if (fileHost) fileHost.innerHTML = files.map((n) => docIconSvg(n)).join('');
      const folderHost = root.querySelector('[data-icon-row="folder"] .appr-doc-preview-inline');
      if (folderHost) folderHost.innerHTML = `${docIconSvg('资料夹', { folder: true, open: true })}${docIconSvg('项目底稿', { folder: true })}`;
    };
    const syncAssistantPreview = () => {
      const preview = root.querySelector('#apprAssistantPreview');
      if (!preview) return;
      const cfgNow = state.config;
      preview.style.setProperty('--aa-accent', cfgNow.assistant_accent);
      preview.style.setProperty('--aa-accent-dark', shade(cfgNow.assistant_accent, -0.14));
      preview.style.setProperty('--aa-accent-soft', shade(cfgNow.assistant_accent, 0.9));
      preview.style.setProperty('--aa-rgb', rgbOf(cfgNow.assistant_accent).join(','));
      preview.style.setProperty('--aa-bg', cfgNow.assistant_bg);
      preview.style.setProperty('--aa-surface', cfgNow.assistant_surface);
      preview.style.setProperty('--aa-font', cfgNow.assistant_font_size + 'px');
      preview.style.setProperty('--aa-title', cfgNow.assistant_title_size + 'px');
      preview.style.setProperty('--aa-bubble-me', cfgNow.workbench_bubble_me);
      preview.style.setProperty('--aa-bubble-me-dark', shade(cfgNow.workbench_bubble_me, -0.16));
      preview.style.setProperty('--aa-bubble-me-fg', readableOn(cfgNow.workbench_bubble_me));
      preview.style.setProperty('--aa-bubble-other', cfgNow.workbench_bubble_other);
      preview.style.setProperty('--aa-bubble-other-fg', readableOn(cfgNow.workbench_bubble_other));
      preview.style.setProperty('--aa-bubble-other-border', shade(cfgNow.workbench_bubble_other, -0.09));
      preview.style.setProperty('--aa-bubble-agent', cfgNow.workbench_bubble_agent);
      preview.style.setProperty('--aa-bubble-agent-fg', readableOn(cfgNow.workbench_bubble_agent));
      preview.style.setProperty('--aa-bubble-radius', cfgNow.workbench_bubble_radius + 'px');
      preview.style.setProperty('--aa-chip-file', cfgNow.workbench_chip_file);
      preview.style.setProperty('--aa-chip-file-fg', readableOn(cfgNow.workbench_chip_file));
      preview.style.setProperty('--aa-chip-file-border', shade(cfgNow.workbench_chip_file, -0.11));
      preview.style.setProperty('--aa-chip-selection', cfgNow.workbench_chip_selection);
      preview.style.setProperty('--aa-chip-selection-fg', readableOn(cfgNow.workbench_chip_selection));
      preview.style.setProperty('--aa-chip-selection-border', shade(cfgNow.workbench_chip_selection, -0.11));
    };
    root.querySelectorAll('[data-assistant]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = el.dataset.assistant;
        state.config[key] = el.value;
        const code = root.querySelector(`[data-code-for="${key}"]`);
        if (code) code.textContent = el.value;
        syncAssistantPreview();
      });
    });
    root.querySelectorAll('[data-doc]').forEach((el) => {
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
        const key = el.dataset.doc;
        state.config[key] = el.type === 'checkbox' ? el.checked : (el.type === 'color' ? el.value : (el.tagName === 'SELECT' ? el.value : num(el.value, DEFAULTS[key])));
        syncDocPreview();
        if (el.type === 'color') {
          const code = el.parentElement.querySelector('code');
          if (code) code.textContent = el.value;
        }
      });
    });

    const readElementConfig = () => {
      const next = {};
      TABLE_FIELDS.forEach((field) => {
        const rule = state.config.table_elements[field.key];
        const sizeEl = root.querySelector(`[data-el="${field.key}.size"]`);
        const colorEl = root.querySelector(`[data-el="${field.key}.color"]`);
        const boldEl = root.querySelector(`[data-el="${field.key}.bold"]`);
        const alignEl = root.querySelector(`[data-el="${field.key}.align"]`);
        next[field.key] = {
          size: num(sizeEl && sizeEl.value, rule.size),
          color: colorEl && colorEl.value ? colorEl.value : rule.color,
          bold: Boolean(boldEl && boldEl.checked),
          align: alignEl ? alignEl.value : rule.align,
        };
      });
      return next;
    };
    const syncTablePreview = () => {
      const next = readElementConfig();
      TABLE_FIELDS.forEach((field) => {
        const rule = next[field.key];
        const preview = root.querySelector(`[data-preview-for="${field.key}"]`);
        if (!preview) return;
        if (field.avatar) {
          preview.style.width = rule.size + 'px';
          preview.style.height = rule.size + 'px';
          preview.style.borderColor = rule.color;
          preview.style.fontWeight = rule.bold ? '700' : '600';
          return;
        }
        preview.style.fontSize = rule.size + 'px';
        preview.style.color = rule.color;
        preview.style.fontWeight = rule.bold ? '700' : '400';
        preview.style.textAlign = rule.align;
        if (field.money || field.num) {
          const decimals = Number(root.querySelector(`[data-global="${field.money ? 'amount_decimals' : 'number_decimals'}"]`).value);
          const grouping = root.querySelector(`[data-global="${field.money ? 'amount_grouping' : 'number_grouping'}"]`).checked;
          preview.textContent = field.money ? window.uiFormatAmount(field.sample, { decimals, grouping }) : window.uiFormatNumber(field.sample, { decimals, grouping });
        }
        if (field.pct) {
          if (state.config.percent_display === 'bar') preview.innerHTML = window.uiPercentBar(70);
          else preview.textContent = window.uiFormatPercent(70);
        }

      });
      state.config.table_elements = next;
    };
    root.querySelectorAll('[data-el]').forEach((el) => {
      el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'color' ? 'change' : 'input', () => {
        if (el.type === 'color') {
          const code = el.parentElement.querySelector('code');
          if (code) code.textContent = el.value;
        }
        syncTablePreview();
      });
    });
    root.querySelectorAll('[data-global]').forEach((el) => el.addEventListener('change', syncTablePreview));
    root.querySelectorAll('[data-appr-key]').forEach((el) => el.addEventListener('input', () => {
      const key = el.dataset.apprKey;
      state.config[key] = num(el.value, DEFAULTS[key]);
      if (key === 'doc_icon_size' || key === 'doc_icon_radius') syncDocPreview();
      if (key === 'assistant_font_size' || key === 'assistant_title_size' || key === 'workbench_bubble_radius') syncAssistantPreview();
      if (key === 'action_size' || key === 'action_radius' || key === 'action_gap') {
        if (key === 'action_gap') document.documentElement.style.setProperty('--ui-act-gap', Math.max(2, Math.min(14, state.config.action_gap)) + 'px');
        syncActPreview();
      }
      if (key.indexOf('progress_') === 0) syncProgressPreview();
    }));
    syncWindowPreview();
    syncDocPreview();
    syncAssistantPreview();
    syncTablePreview();
    syncNumPreview();
    syncProgressPreview();

    const collect = () => {
      const elements = readElementConfig();
      const next = {};
      Object.keys(DEFAULTS).forEach((key) => {
        if (key === 'table_elements' || typeof DEFAULTS[key] === 'object') return;
        const input = root.querySelector(`[data-appr-key="${key}"]`);
        next[key] = input ? num(input.value, DEFAULTS[key]) : DEFAULTS[key];
      });
      next.system_logo = state.config.system_logo || DEFAULTS.system_logo;
      next.system_name = (root.querySelector('#apprSystemName').value || '').trim().slice(0, 40) || DEFAULTS.system_name;
      next.theme_preset = state.config.theme_preset;
      next.hide_win_frame = root.querySelector('#apprHideFrame').checked;
      next.doc_icon_style = state.config.doc_icon_style;
      next.doc_folder_style = state.config.doc_folder_style;
      next.doc_icon_set = state.config.doc_icon_set;
      next.doc_folder_set = state.config.doc_folder_set;
      next.doc_icon_color = state.config.doc_icon_color;
      next.doc_show_ext = state.config.doc_show_ext;
      next.action_style = state.config.action_style;
      next.action_icon_set = state.config.action_icon_set;
      next.nav_icon_set = state.config.nav_icon_set;
      next.nav_primary_icon_set = state.config.nav_primary_icon_set;
      next.nav_secondary_icon_set = state.config.nav_secondary_icon_set;
      next.action_bg_tone = state.config.action_bg_tone;
      next.action_border_tone = state.config.action_border_tone;
      next.action_fg_tone = state.config.action_fg_tone;
      next.action_colors = { ...state.config.action_colors };
      next.action_patterns = { ...state.config.action_patterns };
      next.action_bg_tones = { ...state.config.action_bg_tones };
      next.action_border_tones = { ...state.config.action_border_tones };
      next.action_fg_tones = { ...state.config.action_fg_tones };
      next.action_sizes = { ...state.config.action_sizes };
      next.action_radii = { ...state.config.action_radii };
      next.action_hovers = { ...state.config.action_hovers };
      next.action_clicks = { ...state.config.action_clicks };
      next.action_gaps = { ...state.config.action_gaps };
      next.global_action_colors = { ...state.config.global_action_colors };
      next.global_action_patterns = { ...state.config.global_action_patterns };
      next.global_action_bg_tones = { ...state.config.global_action_bg_tones };
      next.global_action_border_tones = { ...state.config.global_action_border_tones };
      next.global_action_fg_tones = { ...state.config.global_action_fg_tones };
      next.global_action_sizes = { ...state.config.global_action_sizes };
      next.global_action_radii = { ...state.config.global_action_radii };
      next.global_action_hovers = { ...state.config.global_action_hovers };
      next.global_action_clicks = { ...state.config.global_action_clicks };
      next.action_hover = state.config.action_hover;
      next.action_click = state.config.action_click;
      next.action_gap = state.config.action_gap;
      next.action_size = state.config.action_size;
      next.action_radius = state.config.action_radius;
      next.doc_icon_size = state.config.doc_icon_size;
      next.doc_icon_radius = state.config.doc_icon_radius;
      next.percent_decimals = state.config.percent_decimals;
      next.percent_space = false;
      next.percent_scale = 'pct';
      next.percent_display = state.config.percent_display;
      next.amount_negative = state.config.amount_negative;
      next.number_negative = state.config.number_negative;
      next.progress_show_value = state.config.progress_show_value;
      next.progress_radius = state.config.progress_radius;
      next.progress_track = state.config.progress_track;
      next.progress_fill = state.config.progress_fill;
      next.assistant_accent = state.config.assistant_accent;
      next.assistant_bg = state.config.assistant_bg;
      next.assistant_surface = state.config.assistant_surface;
      next.workbench_bubble_me = state.config.workbench_bubble_me;
      next.workbench_bubble_other = state.config.workbench_bubble_other;
      next.workbench_bubble_agent = state.config.workbench_bubble_agent;
      next.workbench_chip_file = state.config.workbench_chip_file;
      next.workbench_chip_selection = state.config.workbench_chip_selection;
      next.doc_action_patterns = { ...state.config.doc_action_patterns };
      next.table_elements = elements;
      next.amount_decimals = Number(root.querySelector('[data-global="amount_decimals"]').value);
      next.amount_grouping = root.querySelector('[data-global="amount_grouping"]').checked;
      next.number_decimals = Number(root.querySelector('[data-global="number_decimals"]').value);
      next.number_grouping = root.querySelector('[data-global="number_grouping"]').checked;
      next.table_primary = elements.text.size;
      next.table_header = elements.header.size;
      next.table_secondary = elements.text_lower.size;
      next.table_tag = elements.tag.size;
      next.filter_font = elements.control.size;
      next.search_font = elements.control.size;
      return next;
    };

    const save = async (btn) => {
      const next = collect();
      btn.disabled = true;
      try {
        const data = await request('/appearance-settings', { method: 'PUT', body: { config: next } });
        apply(data.config || next);
        state.loaded = true;
        const stateEl = root.querySelector('.appr-state');
        if (stateEl) stateEl.textContent = '已保存 · 全站生效';
        toast('保存成功，已全站生效');
      } catch (err) {
        toast(err.message, 'err');
      } finally { btn.disabled = false; }
    };
    const saveBtn = document.querySelector('#apprSave');
    if (saveBtn) saveBtn.onclick = (e) => save(e.currentTarget);
    root.querySelector('#apprReset').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const data = await request('/appearance-settings', { method: 'PUT', body: { config: DEFAULTS } });
        apply(data.config || DEFAULTS);
        toast('已恢复默认外观标准');
        if (typeof window.renderApp !== 'undefined') window.renderApp();
        else renderAppearancePanel(root);
      } catch (err) {
        toast(err.message, 'err');
      } finally { btn.disabled = false; }
    };
  }

  window.renderAppearancePanel = renderAppearancePanel;

  /* 全站表格列对齐：文本左、标签居中、数字右。表头跟随首行数据列自动判定。 */
  const ALIGN_CLASSES = ['ui-align-left', 'ui-align-center', 'ui-align-right'];
  const TAG_SEL = '.tag, .fund-type-tag, .fund-stage-tag, .inv-gp-badge, .badge, .status-pill';
  const AVATAR_SEL = '.pj-team, .fund-committee-avatars, .member-avatars, .avatar-stack, .fund-avatars, .inv-avatar-stack, .avatar-list';
  const CENTER_SEL = '.stage-gantt, ' + AVATAR_SEL;
  const NUM_SEL = '.fund-money, .inv-money, .inv-amt-num, .fund-money-cell, .money, .pj-amount, [data-amount]';
  const NUM_TEXT = /^[-+¥￥]?\d[\d,]*(?:\.\d+)?\s*(?:亿|万|元|%|x)?$/i;

  function setAlign(el, align) {
    if (!el) return;
    ALIGN_CLASSES.forEach((c) => el.classList.remove(c));
    el.classList.add('ui-align-' + align);
  }

  function classifyCells(cells) {
    let tag = 0;
    let num = 0;
    let center = 0;
    let avatar = 0;
    cells.forEach((cell) => {
      if (!cell || cell.colSpan > 1) return;
      if (cell.querySelector && cell.querySelector(AVATAR_SEL)) avatar += 1;
      const directTag = Array.from(cell.children || []).some((el) => el.matches && el.matches(TAG_SEL));
      if (directTag) tag += 1;
      if (cell.classList.contains('col-act') || cell.classList.contains('ui-op-col') || cell.classList.contains('inv-op-cell') || cell.classList.contains('op-cell') || cell.classList.contains('act-cell')) center += 1;
      if (cell.classList.contains('pj-amount') || cell.classList.contains('fund-amt') || cell.classList.contains('money-cell')) num += 1;
      if (cell.querySelector && cell.querySelector(NUM_SEL)) num += 1;
      if (cell.querySelector && cell.querySelector(CENTER_SEL)) center += 1;
      const text = String(cell.textContent || '').replace(/\s+/g, ' ').trim();
      if (text && NUM_TEXT.test(text)) num += 1;
      else if (text && /^[¥￥]?\s*[-+]?\d[\d,]*\.\d{2}$/.test(text)) num += 1;
    });
    if (avatar) return 'center';
    if (tag) return 'center';
    if (num && num >= center) return 'right';
    if (center) return 'center';
    return 'left';
  }

  function findOperationColumn(headRow, dataRows, maxCols) {
    if (headRow) {
      for (let i = 0; i < headRow.cells.length; i += 1) {
        const th = headRow.cells[i];
        const text = String(th.textContent || '').replace(/\s+/g, '');
        if (th.classList.contains('col-act') || text.indexOf('操作') === 0) return i;
      }
    }
    const last = maxCols - 1;
    const actionSel = '.icon-action, .u-act-btn, .settings-row-acts, .row-actions, .table-actions, .u-row-acts';
    const hasActions = dataRows.some((row) => {
      const cell = row.cells[last];
      return !!(cell && cell.querySelector && cell.querySelector(actionSel));
    });
    return hasActions ? last : -1;
  }

  function alignTable(table) {
    if (!table || !table.tBodies || !table.tBodies.length || !table.tHead) return;
    const rows = Array.from(table.tBodies).reduce((all, tb) => all.concat(Array.from(tb.rows)), []);
    const dataRows = rows.filter((r) => r.cells.length && !r.querySelector('td[colspan]'));
    if (!dataRows.length) return;
    const maxCols = Math.max(...dataRows.map((r) => r.cells.length));
    const headRow = table.tHead.rows[0];
    const opIndex = findOperationColumn(headRow, dataRows, maxCols);
    if (opIndex >= 0) {
      const opTh = headRow && headRow.cells[opIndex];
      if (opTh && opTh.colSpan === 1) opTh.classList.add('ui-op-col');
      dataRows.forEach((row) => {
        const cell = row.cells[opIndex];
        if (cell && cell.colSpan === 1) cell.classList.add('ui-op-col');
      });
    }
    table.querySelectorAll('td.col-act, td.ui-op-col').forEach((cell) => {
      Array.from(cell.childNodes).forEach((node) => {
        if (node.nodeType === 3 && !node.textContent.trim()) cell.removeChild(node);
      });
    });
    for (let i = 0; i < maxCols; i += 1) {
      const cells = dataRows.map((r) => r.cells[i]).filter((c) => c && c.colSpan === 1);
      if (!cells.length) continue;
      const align = classifyCells(cells);
      cells.forEach((cell) => {
        if (align === 'left') ALIGN_CLASSES.forEach((c) => cell.classList.remove(c));
        else setAlign(cell, align);
      });
      const th = headRow && headRow.cells[i];
      if (th && th.colSpan === 1) {
        if (align === 'left') ALIGN_CLASSES.forEach((c) => th.classList.remove(c));
        else setAlign(th, align);
      }
    }
  }

  function alignAllTables() {
    document.querySelectorAll('table:not(.appr-el-table)').forEach((table) => {
      alignTable(table);
      colorTableTags(table);
    });
    applyTableElementStyles();
    applyNumericFormats();
  }
  window.applyTableColumnAlign = alignAllTables;

  /* 全局标签配色：同一列出现多个标签且颜色未区分时，为不同文本分配不同色调 */
  const TAG_TONES = ['info', 'teal', 'ok', 'warn', 'orange', 'violet', 'danger', 'muted'];
  const TAG_ASSIGN_TONES = ['info', 'teal', 'ok', 'orange', 'violet', 'muted'];
  function colorTableTags(table) {
    if (!table || !table.tBodies || !table.tBodies.length) return;
    const rows = Array.from(table.tBodies).reduce((all, tb) => all.concat(Array.from(tb.rows)), []);
    const dataRows = rows.filter((r) => r.cells.length && !r.querySelector('td[colspan]'));
    if (!dataRows.length) return;
    const maxCols = Math.max(...dataRows.map((r) => r.cells.length));
    for (let i = 0; i < maxCols; i += 1) {
      const entries = [];
      dataRows.forEach((r) => {
        const cell = r.cells[i];
        if (!cell || cell.colSpan !== 1) return;
        const tag = Array.from(cell.children || []).find((el) => el.matches && el.matches(TAG_SEL));
        if (!tag) return;
        const text = String(tag.textContent || '').replace(/\s+/g, ' ').trim();
        if (text) entries.push({ tag, text });
      });
      const texts = [...new Set(entries.map((e) => e.text))].sort();
      if (texts.length < 2) continue;
      const tones = new Set(entries.map((e) => TAG_TONES.find((t) => e.tag.classList.contains(t))).filter(Boolean));
      if (tones.size >= texts.length) continue;
      const assigned = new Map();
      const used = new Set();
      texts.forEach((text) => {
        let hash = 0;
        for (let k = 0; k < text.length; k += 1) hash = (hash * 31 + text.charCodeAt(k)) >>> 0;
        let tone = '';
        for (let k = 0; k < TAG_ASSIGN_TONES.length; k += 1) {
          const candidate = TAG_ASSIGN_TONES[(hash + k) % TAG_ASSIGN_TONES.length];
          if (!used.has(candidate)) { tone = candidate; break; }
        }
        if (tone) assigned.set(text, tone);
        used.add(tone);
      });
      entries.forEach(({ tag, text }) => {
        const tone = assigned.get(text);
        if (!tone) return;
        TAG_TONES.forEach((t) => tag.classList.remove(t));
        tag.classList.add(tone);
      });
    }
  }

  let alignQueued = false;
  let brandQueued = false;
  function scheduleAlign() {
    if (alignQueued) return;
    alignQueued = true;
    queueMicrotask(() => { alignQueued = false; alignAllTables(); });
  }
  function scheduleBrand() {
    if (brandQueued) return;
    brandQueued = true;
    queueMicrotask(() => { brandQueued = false; applyBrand(); });
  }
  if (document.body) {
    new MutationObserver((mutations) => {
      let tableChanged = false;
      let brandChanged = false;
      mutations.forEach((m) => {
        Array.from(m.addedNodes || []).forEach((n) => {
          if (!n || n.nodeType !== 1) return;
          if (n.tagName === 'TR' || n.tagName === 'TBODY' || n.tagName === 'TABLE' || !!(n.querySelector && n.querySelector('tr, table'))) tableChanged = true;
          if (n.classList && n.classList.contains('brand')) brandChanged = true;
          if (!brandChanged && n.querySelector && n.querySelector('.brand')) brandChanged = true;
        });
      });
      if (tableChanged) scheduleAlign();
      if (brandChanged) scheduleBrand();
    }).observe(document.body, { childList: true, subtree: true });
    scheduleAlign();
  }
  window.addEventListener('load', () => { scheduleAlign(); scheduleBrand(); applyActionIconSet(); });

  // 页面加载时先套用已保存的全局标准
  if (token()) load(false);
})();

