const ROLES = [
  { key: 'super_admin', label: '系统管理员' },
  // 乔天数据治理平台角色（v114）
  { key: 'management', label: '管理层' },
  { key: 'pm', label: '项目经理' },
  { key: 'consultant', label: '实施顾问' },
  { key: 'hr_admin', label: '人力资源' },
  { key: 'admin_staff', label: '行政' },
  { key: 'finance', label: '财务' },
  { key: 'sales', label: '销售' },
  { key: 'expert', label: '专家' },
  // 以下为投资云基线角色，乔天暂不使用
  { key: 'partner', label: '合伙人' },
  { key: 'investment_manager', label: '投资经理' },
  { key: 'risk_manager', label: '风控经理' },
  { key: 'operation_manager', label: '运营经理' },
  { key: 'analyst', label: '分析师' },
  { key: 'finance_cashier', label: '财务出纳' },
  { key: 'intern', label: '实习生' },
];

const BLOCKS = [
  {
    key: 'nav', label: '导航栏权限',
    note: '直接决定账号能看到哪些一级导航；系统管理员全部可见，不可取消。',
    perms: [
      { key: 'nav.home', label: '首页' },
      { key: 'nav.discover', label: '发现' },
      { key: 'nav.personal', label: '个人' },
      { key: 'nav.team', label: '团队' },
      { key: 'nav.pipeline', label: '管线' },
      { key: 'nav.knowledge', label: '知识' },
      { key: 'nav.process', label: '流程' },
      { key: 'nav.intelligent', label: '智能' },
      { key: 'nav.system', label: '系统' },
    ],
  },
  {
    key: 'assistant', label: '个人助理权限',
    note: '控制个人助理入口、文件上传与长期记忆维护。',
    perms: [
      { key: 'assistant.use', label: '使用个人助理' },
      { key: 'assistant.upload', label: '上传文件 / 归档' },
      { key: 'assistant.memory', label: '维护长期记忆' },
    ],
  },
  {
    key: 'mail', label: '邮箱',
    note: '控制邮箱查看、写信发送、同步归集、附件处理与账户配置。',
    perms: [
      { key: 'mail.view', label: '查看收件 / 已发送' },
      { key: 'mail.send', label: '写邮件 / 发送' },
      { key: 'mail.sync', label: '同步 / 扫描归集' },
      { key: 'mail.attachment', label: '下载 / 归档附件' },
      { key: 'mail.account', label: '配置邮箱账户' },
      { key: 'mail.agent_view', label: 'Agent查看邮件' },
      { key: 'mail.agent_send', label: 'Agent写邮件' },
      { key: 'mail.agent_attachment', label: 'Agent下载附件' },
      { key: 'mail.agent_delete', label: 'Agent删除邮件' },
    ],
  },
  {
    key: 'messages', label: '消息中心',
    note: '控制消息中心入口、查看会话与发送 / 分享消息。关闭查看权限后，个人导航不再显示消息中心。',
    perms: [
      { key: 'messages.view', label: '查看消息中心' },
      { key: 'messages.send', label: '发送 / 分享消息' },
    ],
  },
  {
    key: 'calendar', label: '日程表',
    note: '控制日程查看、维护、OA 单据发起、线上会议与 Agent 日程操作。',
    perms: [
      { key: 'calendar.view', label: '查看日程' },
      { key: 'calendar.edit', label: '新建 / 编辑日程' },
      { key: 'calendar.delete', label: '删除日程' },
      { key: 'calendar.request', label: '发起请假 / 外出 / 出差' },
      { key: 'calendar.meeting', label: '发起线上会议' },
      { key: 'calendar.agent_view', label: 'Agent查看日程' },
      { key: 'calendar.agent_create', label: 'Agent新建日程' },
      { key: 'calendar.agent_delete', label: 'Agent删除日程' },
    ],
  },
  {
    key: 'task', label: '任务权限',
    note: '控制任务看板与任务全生命周期的操作范围。',
    perms: [
      { key: 'task.view', label: '查看任务' },
      { key: 'task.create', label: '新建任务' },
      { key: 'task.edit', label: '编辑 / 分派任务' },
      { key: 'task.complete', label: '完成任务' },
    ],
  },
  {
    key: 'weekly', label: '周报权限',
    note: '控制本人周报、团队周报与评阅催办。',
    perms: [
      { key: 'weekly.own', label: '查看本人周报' },
      { key: 'weekly.submit', label: '填写 / 提交周报' },
      { key: 'weekly.team', label: '查看团队周报' },
      { key: 'weekly.review', label: '评阅 / 催办周报' },
    ],
  },
  {
    key: 'collab_project', label: '项目管理',
    note: '控制项目协同入口、项目创建、成员/Agent 配置以及项目信息的修改、推进与终止。',
    perms: [
      { key: 'collab_project.view', label: '查看项目协同' },
      { key: 'collab_project.view_unjoined', label: '查看未加入协同' },
      { key: 'collab_project.create', label: '新建项目协同' },
      { key: 'collab_project.manage_members', label: '配置项目成员组' },
      { key: 'collab_project.manage_agents', label: '配置项目 Agent' },
      { key: 'collab_project.edit_own', label: '修改项目信息（协同创建者）' },
      { key: 'collab_project.edit_other', label: '修改项目信息（非协同创建者）' },
      { key: 'collab_project.advance_own', label: '推进项目阶段（协同创建者）' },
      { key: 'collab_project.advance_other', label: '推进项目阶段（非协同创建者）' },
      { key: 'collab_project.terminate_own', label: '终止项目阶段（协同创建者）' },
      { key: 'collab_project.terminate_other', label: '终止项目阶段（非协同创建者）' },
    ],
  },
  {
    key: 'collab_project_chat', label: '项目对话',
    note: '控制项目对话的查看、发言以及在对话中 @Agent。',
    perms: [
      { key: 'collab_project.chat_view', label: '查看项目对话' },
      { key: 'collab_project.chat_send', label: '对话内发言' },
      { key: 'collab_project.chat_mention_agent', label: '@Agent' },
    ],
  },
  {
    key: 'collab_project_upload', label: '资料池-上传文档',
    note: '控制上传文档的查看、下载、删除，以及归档到项目文档或知识库。',
    perms: [
      { key: 'collab_project.res_upload_upload', label: '上传文档' },
      { key: 'collab_project.res_upload_view', label: '查看文档' },
      { key: 'collab_project.res_upload_download', label: '下载文档' },
      { key: 'collab_project.res_upload_print', label: '打印文档' },
      { key: 'collab_project.res_upload_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_project.res_upload_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_project.res_upload_archive_project_own', label: '归档项目文档（协同创建者）' },
      { key: 'collab_project.res_upload_archive_project_other', label: '归档项目文档（非协同创建者）' },
      { key: 'collab_project.res_upload_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_project.res_upload_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_project_artifact', label: '资料池-产物文件',
    note: '控制 Agent 产物文件的查看、下载、删除与归档。',
    perms: [
      { key: 'collab_project.res_artifact_view', label: '查看文档' },
      { key: 'collab_project.res_artifact_download', label: '下载文档' },
      { key: 'collab_project.res_artifact_print', label: '打印文档' },
      { key: 'collab_project.res_artifact_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_project.res_artifact_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_project.res_artifact_archive_project_own', label: '归档项目文档（协同创建者）' },
      { key: 'collab_project.res_artifact_archive_project_other', label: '归档项目文档（非协同创建者）' },
      { key: 'collab_project.res_artifact_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_project.res_artifact_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_project_doc', label: '资料池-项目文档',
    note: '控制已归档项目文档的查看、下载与删除。',
    perms: [
      { key: 'collab_project.res_project_doc_view', label: '查看文档' },
      { key: 'collab_project.res_project_doc_download', label: '下载文档' },
      { key: 'collab_project.res_project_doc_print', label: '打印文档' },
      { key: 'collab_project.res_project_doc_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_project.res_project_doc_delete_other', label: '删除文档（非协同创建者）' },
    ],
  },
  {
    key: 'collab_project_kb_doc', label: '资料池-知识库文档',
    note: '控制知识库推荐文档的查看、下载、解除匹配与手动匹配。',
    perms: [
      { key: 'collab_project.res_kb_doc_view', label: '查看文档' },
      { key: 'collab_project.res_kb_doc_view_in_kb', label: '在知识库查看' },
      { key: 'collab_project.res_kb_doc_download', label: '下载文档' },
      { key: 'collab_project.res_kb_doc_print', label: '打印文档' },
      { key: 'collab_project.res_kb_doc_unmatch', label: '解除匹配' },
      { key: 'collab_project.res_kb_doc_manual_match', label: '手动匹配' },
    ],
  },
  {
    key: 'collab_fund', label: '基金协同',
    note: '控制基金协同入口、基金信息维护、成员/Agent 配置与归档。归档默认归属基金协同创建者（运营经理）。',
    perms: [
      { key: 'collab_fund.view', label: '查看基金协同' },
      { key: 'collab_fund.manage_members', label: '配置基金成员组' },
      { key: 'collab_fund.manage_agents', label: '配置基金 Agent' },
      { key: 'collab_fund.edit_own', label: '修改基金信息（协同创建者）' },
      { key: 'collab_fund.edit_other', label: '修改基金信息（非协同创建者）' },
      { key: 'collab_fund.archive_own', label: '归档基金文档（协同创建者）' },
      { key: 'collab_fund.archive_other', label: '归档基金文档（非协同创建者）' },
    ],
  },
  {
    key: 'collab_fund_chat', label: '基金对话',
    note: '控制基金对话查看、发言与 @Agent。',
    perms: [
      { key: 'collab_fund.chat_view', label: '查看基金对话' },
      { key: 'collab_fund.chat_send', label: '对话内发言' },
      { key: 'collab_fund.chat_mention_agent', label: '@Agent' },
    ],
  },
  {
    key: 'collab_fund_upload', label: '基金资料池-上传文档',
    note: '控制基金上传文档的查看、下载、删除与归档。',
    perms: [
      { key: 'collab_fund.res_upload_upload', label: '上传文档' },
      { key: 'collab_fund.res_upload_view', label: '查看文档' },
      { key: 'collab_fund.res_upload_download', label: '下载文档' },
      { key: 'collab_fund.res_upload_print', label: '打印文档' },
      { key: 'collab_fund.res_upload_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_fund.res_upload_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_fund.res_upload_archive_own', label: '归档基金文档（协同创建者）' },
      { key: 'collab_fund.res_upload_archive_other', label: '归档基金文档（非协同创建者）' },
      { key: 'collab_fund.res_upload_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_fund.res_upload_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_fund_artifact', label: '基金资料池-产物文件',
    note: '控制 Agent 产物文件的查看、下载、删除与归档。',
    perms: [
      { key: 'collab_fund.res_artifact_view', label: '查看文档' },
      { key: 'collab_fund.res_artifact_download', label: '下载文档' },
      { key: 'collab_fund.res_artifact_print', label: '打印文档' },
      { key: 'collab_fund.res_artifact_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_fund.res_artifact_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_fund.res_artifact_archive_own', label: '归档基金文档（协同创建者）' },
      { key: 'collab_fund.res_artifact_archive_other', label: '归档基金文档（非协同创建者）' },
      { key: 'collab_fund.res_artifact_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_fund.res_artifact_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_fund_doc', label: '基金资料池-基金文档',
    note: '控制已归档基金文档的查看、下载与删除。',
    perms: [
      { key: 'collab_fund.res_fund_doc_view', label: '查看文档' },
      { key: 'collab_fund.res_fund_doc_download', label: '下载文档' },
      { key: 'collab_fund.res_fund_doc_print', label: '打印文档' },
      { key: 'collab_fund.res_fund_doc_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_fund.res_fund_doc_delete_other', label: '删除文档（非协同创建者）' },
    ],
  },
  {
    key: 'collab_fund_kb_doc', label: '基金资料池-知识库文档',
    note: '控制基金知识库推荐文档的查看、下载、解除匹配与手动匹配。',
    perms: [
      { key: 'collab_fund.res_kb_doc_view', label: '查看文档' },
      { key: 'collab_fund.res_kb_doc_view_in_kb', label: '在知识库查看' },
      { key: 'collab_fund.res_kb_doc_download', label: '下载文档' },
      { key: 'collab_fund.res_kb_doc_print', label: '打印文档' },
      { key: 'collab_fund.res_kb_doc_unmatch', label: '解除匹配' },
      { key: 'collab_fund.res_kb_doc_manual_match', label: '手动匹配' },
    ],
  },
  {
    key: 'collab_ops', label: '运营协同',
    note: '控制运营协同入口、事项创建、成员/Agent 配置、信息修改与归档。归档权归属协同创建者。',
    perms: [
      { key: 'collab_ops.view', label: '查看运营协同' },
      { key: 'collab_ops.create', label: '发起运营事项' },
      { key: 'collab_ops.manage_members', label: '配置运营成员组' },
      { key: 'collab_ops.manage_agents', label: '配置运营 Agent' },
      { key: 'collab_ops.edit_own', label: '编辑运营事项（协同创建者）' },
      { key: 'collab_ops.edit_other', label: '编辑运营事项（非协同创建者）' },
      { key: 'collab_ops.archive_own', label: '归档运营事项（协同创建者）' },
      { key: 'collab_ops.archive_other', label: '归档运营事项（非协同创建者）' },
    ],
  },
  {
    key: 'collab_ops_chat', label: '运营对话',
    note: '控制运营对话查看、发言与 @Agent。',
    perms: [
      { key: 'collab_ops.chat_view', label: '查看运营对话' },
      { key: 'collab_ops.chat_send', label: '对话内发言' },
      { key: 'collab_ops.chat_mention_agent', label: '@Agent' },
    ],
  },
  {
    key: 'collab_ops_upload', label: '运营资料池-上传文档',
    note: '控制运营上传文档的查看、下载、删除与归档。',
    perms: [
      { key: 'collab_ops.res_upload_upload', label: '上传文档' },
      { key: 'collab_ops.res_upload_view', label: '查看文档' },
      { key: 'collab_ops.res_upload_download', label: '下载文档' },
      { key: 'collab_ops.res_upload_print', label: '打印文档' },
      { key: 'collab_ops.res_upload_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_ops.res_upload_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_ops.res_upload_archive_own', label: '归档运营文档（协同创建者）' },
      { key: 'collab_ops.res_upload_archive_other', label: '归档运营文档（非协同创建者）' },
      { key: 'collab_ops.res_upload_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_ops.res_upload_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_ops_artifact', label: '运营资料池-产物文件',
    note: '控制 Agent 产物文件的查看、下载、删除与归档。',
    perms: [
      { key: 'collab_ops.res_artifact_view', label: '查看文档' },
      { key: 'collab_ops.res_artifact_download', label: '下载文档' },
      { key: 'collab_ops.res_artifact_print', label: '打印文档' },
      { key: 'collab_ops.res_artifact_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_ops.res_artifact_delete_other', label: '删除文档（非协同创建者）' },
      { key: 'collab_ops.res_artifact_archive_own', label: '归档运营文档（协同创建者）' },
      { key: 'collab_ops.res_artifact_archive_other', label: '归档运营文档（非协同创建者）' },
      { key: 'collab_ops.res_artifact_archive_kb_own', label: '归档知识库（协同创建者）' },
      { key: 'collab_ops.res_artifact_archive_kb_other', label: '归档知识库（非协同创建者）' },
    ],
  },
  {
    key: 'collab_ops_doc', label: '运营资料池-运营文档',
    note: '控制已归档运营文档的查看、下载与删除。',
    perms: [
      { key: 'collab_ops.res_doc_view', label: '查看文档' },
      { key: 'collab_ops.res_doc_download', label: '下载文档' },
      { key: 'collab_ops.res_doc_print', label: '打印文档' },
      { key: 'collab_ops.res_doc_delete_own', label: '删除文档（协同创建者）' },
      { key: 'collab_ops.res_doc_delete_other', label: '删除文档（非协同创建者）' },
    ],
  },
  {
    key: 'collab_ops_kb_doc', label: '运营资料池-知识库文档',
    note: '控制运营知识库推荐文档的查看、下载、解除匹配与手动匹配。',
    perms: [
      { key: 'collab_ops.res_kb_doc_view', label: '查看文档' },
      { key: 'collab_ops.res_kb_doc_view_in_kb', label: '在知识库查看' },
      { key: 'collab_ops.res_kb_doc_download', label: '下载文档' },
      { key: 'collab_ops.res_kb_doc_print', label: '打印文档' },
      { key: 'collab_ops.res_kb_doc_unmatch', label: '解除匹配' },
      { key: 'collab_ops.res_kb_doc_manual_match', label: '手动匹配' },
    ],
  },
  {
    key: 'poll', label: '投票中心权限',
    note: '控制投票中心入口、发起投票、表决与管理。',
    perms: [
      { key: 'poll.view', label: '查看投票中心' },
      { key: 'poll.create', label: '发起投票' },
      { key: 'poll.vote', label: '参与表决' },
      { key: 'poll.manage', label: '关闭 / 重发投票' },
    ],
  },
  {
    key: 'meeting', label: '周会权限',
    note: '控制周会查看、议题维护与主持记录。',
    perms: [
      { key: 'meeting.view', label: '查看周会' },
      { key: 'meeting.edit', label: '编辑周会议题' },
      { key: 'meeting.host', label: '主持 / 记录周会' },
    ],
  },
  {
    key: 'video_meeting', label: '视频会议权限',
    note: '控制腾讯会议的预约、入会、本地录制与会议纪要下载；查看会议列表沿用日程查看权限。',
    perms: [
      { key: 'video_meeting.book', label: '预约会议' },
      { key: 'video_meeting.join', label: '加入会议' },
      { key: 'video_meeting.record', label: '录制会议' },
      { key: 'video_meeting.minutes_download', label: '下载会议纪要' },
    ],
  },
  {
    key: 'approval', label: '审批流权限',
    note: '控制考勤记录、全部审批流与直属下级审批流的查看范围；系统管理员默认全部开放。',
    perms: [
      { key: 'approval.view_attendance_all', label: '查看所有考勤记录' },
      { key: 'approval.view_all', label: '查看所有审批流' },
      { key: 'approval.view_subordinates', label: '查看直属下级审批流' },
    ],
  },
  {
    key: 'project', label: '项目管理权限',
    note: '控制项目台账的查看与增删改。',
    perms: [
      { key: 'project.view', label: '查看项目' },
      { key: 'project.create', label: '新建项目' },
      { key: 'project.edit', label: '编辑项目' },
      { key: 'project.delete', label: '删除项目' },
    ],
  },
  {
    key: 'company', label: '公司管理权限',
    note: '控制公司台账的查看与增删改。',
    perms: [
      { key: 'company.view', label: '查看公司' },
      { key: 'company.create', label: '新建公司' },
      { key: 'company.edit', label: '编辑公司' },
      { key: 'company.delete', label: '删除公司' },
    ],
  },
  {
    key: 'fund', label: '基金管理权限',
    note: '控制基金台账与基金总览的查看及增删改。',
    perms: [
      { key: 'fund.view', label: '查看基金' },
      { key: 'fund.create', label: '新建基金' },
      { key: 'fund.edit', label: '编辑基金' },
      { key: 'fund.delete', label: '删除基金' },
    ],
  },
  {
    key: 'investor', label: '投资人管理权限',
    note: '控制投资人台账与持仓信息的查看及增删改。',
    perms: [
      { key: 'investor.view', label: '查看投资人' },
      { key: 'investor.create', label: '新建投资人' },
      { key: 'investor.edit', label: '编辑投资人' },
      { key: 'investor.delete', label: '删除投资人' },
    ],
  },
  {
    key: 'travel', label: '差旅与结算权限',
    note: '控制差旅查询规划、预订支付，以及系统-结算中的对账、开票与供应商配置。',
    perms: [
      { key: 'travel.view', label: '查看本人差旅订单' },
      { key: 'travel.plan', label: '查询与规划行程' },
      { key: 'travel.book', label: '预订与扫码支付' },
      { key: 'travel.settlement.view', label: '查看结算账单' },
      { key: 'travel.settlement.manage', label: '配置供应商结算' },
      { key: 'travel.invoice.apply', label: '申请发票' },
      { key: 'travel.invoice.archive', label: '归档发票' },
      { key: 'travel.reconcile.export', label: '导出对账单' },
    ],
  },
  {
    key: 'knowledge', label: '知识库权限',
    note: '控制知识库文件查看、下载、上传、编辑与删除；导航可见由「知识」导航权限单独控制。',
    perms: [
      { key: 'kb.view', label: '查看知识库文件' },
      { key: 'kb.download', label: '下载文档' },
      { key: 'kb.upload', label: '上传文档' },
      { key: 'kb.edit', label: '编辑文档' },
      { key: 'kb.delete', label: '删除文档' },
    ],
  },
];

const ALL_KEYS = BLOCKS.flatMap((b) => b.perms.map((p) => p.key));

function blank() {
  return Object.fromEntries(ALL_KEYS.map((k) => [k, false]));
}

function grant(role, ...keys) {
  for (const key of keys) {
    if (key in role) role[key] = true;
  }
}

const COLLAB_READ_KEYS = [
  'collab_project.view', 'collab_project.chat_view', 'collab_project.chat_send', 'collab_project.chat_mention_agent',
  'collab_project.res_upload_view', 'collab_project.res_upload_download', 'collab_project.res_upload_print',
  'collab_project.res_artifact_view', 'collab_project.res_artifact_download', 'collab_project.res_artifact_print',
  'collab_project.res_project_doc_view', 'collab_project.res_project_doc_download', 'collab_project.res_project_doc_print',
  'collab_project.res_kb_doc_view', 'collab_project.res_kb_doc_view_in_kb', 'collab_project.res_kb_doc_download', 'collab_project.res_kb_doc_print',
];
const COLLAB_MANAGE_KEYS = [
  'collab_project.manage_members', 'collab_project.manage_agents',
  'collab_project.edit_other', 'collab_project.advance_other', 'collab_project.terminate_other',
  'collab_project.res_upload_delete_other', 'collab_project.res_upload_archive_project_other', 'collab_project.res_upload_archive_kb_other',
  'collab_project.res_artifact_delete_other', 'collab_project.res_artifact_archive_project_other', 'collab_project.res_artifact_archive_kb_other',
  'collab_project.res_project_doc_delete_other',
  'collab_project.res_kb_doc_unmatch', 'collab_project.res_kb_doc_manual_match',
];

const FUND_READ_KEYS = [
  'collab_fund.view', 'collab_fund.chat_view', 'collab_fund.chat_send', 'collab_fund.chat_mention_agent',
  'collab_fund.res_upload_view', 'collab_fund.res_upload_download', 'collab_fund.res_upload_print',
  'collab_fund.res_artifact_view', 'collab_fund.res_artifact_download', 'collab_fund.res_artifact_print',
  'collab_fund.res_fund_doc_view', 'collab_fund.res_fund_doc_download', 'collab_fund.res_fund_doc_print',
  'collab_fund.res_kb_doc_view', 'collab_fund.res_kb_doc_view_in_kb', 'collab_fund.res_kb_doc_download', 'collab_fund.res_kb_doc_print',
];
const FUND_OWN_KEYS = [
  'collab_fund.edit_own',
  'collab_fund.res_upload_upload', 'collab_fund.res_upload_delete_own',
  'collab_fund.res_artifact_delete_own',
  'collab_fund.res_fund_doc_delete_own',
];
const FUND_MANAGE_KEYS = [
  'collab_fund.manage_members', 'collab_fund.manage_agents', 'collab_fund.edit_other',
  'collab_fund.res_upload_delete_other',
  'collab_fund.res_artifact_delete_other',
  'collab_fund.res_fund_doc_delete_other',
  'collab_fund.res_kb_doc_unmatch', 'collab_fund.res_kb_doc_manual_match',
];
const OPS_READ_KEYS = [
  'collab_ops.view', 'collab_ops.chat_view', 'collab_ops.chat_send', 'collab_ops.chat_mention_agent',
  'collab_ops.res_upload_view', 'collab_ops.res_upload_download', 'collab_ops.res_upload_print',
  'collab_ops.res_artifact_view', 'collab_ops.res_artifact_download', 'collab_ops.res_artifact_print',
  'collab_ops.res_doc_view', 'collab_ops.res_doc_download', 'collab_ops.res_doc_print',
  'collab_ops.res_kb_doc_view', 'collab_ops.res_kb_doc_view_in_kb', 'collab_ops.res_kb_doc_download', 'collab_ops.res_kb_doc_print',
];
const OPS_OWN_KEYS = [
  'collab_ops.create', 'collab_ops.edit_own', 'collab_ops.archive_own',
  'collab_ops.res_upload_upload', 'collab_ops.res_upload_delete_own',
  'collab_ops.res_upload_archive_own', 'collab_ops.res_upload_archive_kb_own',
  'collab_ops.res_artifact_delete_own', 'collab_ops.res_artifact_archive_own', 'collab_ops.res_artifact_archive_kb_own',
  'collab_ops.res_doc_delete_own',
];
const OPS_MANAGE_KEYS = [
  'collab_ops.manage_members', 'collab_ops.manage_agents', 'collab_ops.edit_other',
  'collab_ops.res_upload_delete_other',
  'collab_ops.res_artifact_delete_other',
  'collab_ops.res_doc_delete_other',
  'collab_ops.res_kb_doc_unmatch', 'collab_ops.res_kb_doc_manual_match',
];

const DEFAULTS = Object.fromEntries(ROLES.map((r) => [r.key, blank()]));
for (const role of Object.values(DEFAULTS)) {
  grant(role, 'nav.home', 'nav.discover', 'nav.personal', 'nav.team', 'nav.pipeline', 'nav.knowledge', 'nav.process');
  grant(role, 'assistant.use', 'assistant.upload');
  grant(role, 'mail.view', 'mail.send', 'mail.sync', 'mail.attachment', 'mail.account',
    'mail.agent_view', 'mail.agent_send', 'mail.agent_attachment', 'mail.agent_delete');
  grant(role, 'messages.view', 'messages.send');
  grant(role, 'calendar.view', 'calendar.edit', 'calendar.delete', 'calendar.request', 'calendar.meeting',
    'calendar.agent_view', 'calendar.agent_create', 'calendar.agent_delete');
  grant(role, 'task.view', 'task.create', 'task.edit', 'task.complete');
  grant(role, 'weekly.own', 'weekly.submit');
  grant(role, ...COLLAB_READ_KEYS);
  grant(role,
    'collab_project.edit_own', 'collab_project.advance_own', 'collab_project.terminate_own',
    'collab_project.res_upload_upload',
    'collab_project.res_upload_delete_own', 'collab_project.res_upload_archive_project_own', 'collab_project.res_upload_archive_kb_own',
    'collab_project.res_artifact_delete_own', 'collab_project.res_artifact_archive_project_own', 'collab_project.res_artifact_archive_kb_own',
    'collab_project.res_project_doc_delete_own');
  grant(role, ...FUND_READ_KEYS);
  grant(role, ...FUND_OWN_KEYS);
  grant(role, ...OPS_READ_KEYS);
  grant(role, ...OPS_OWN_KEYS);
  grant(role, 'poll.view', 'poll.vote');
  grant(role, 'meeting.view');
  grant(role, 'video_meeting.book', 'video_meeting.join', 'video_meeting.record', 'video_meeting.minutes_download');
  grant(role, 'project.view', 'company.view', 'fund.view', 'investor.view');
  grant(role, 'kb.view', 'kb.download', 'kb.upload');
  grant(role, 'travel.view', 'travel.plan', 'travel.book');
}
// 系统管理员默认全部开放，后端也会强制锁定为全部开放。
Object.assign(DEFAULTS.super_admin, Object.fromEntries(ALL_KEYS.map((k) => [k, true])));
// 人力资源承担系统配置职责。
grant(DEFAULTS.hr_admin, 'nav.intelligent', 'nav.system', 'assistant.memory', 'weekly.team', 'weekly.review',
  ...COLLAB_MANAGE_KEYS, ...FUND_MANAGE_KEYS, ...OPS_MANAGE_KEYS, 'collab_project.create', 'collab_ops.create',
  'poll.create', 'poll.manage', 'meeting.edit', 'meeting.host', 'project.create', 'project.edit',
  'company.create', 'company.edit', 'fund.create', 'fund.edit', 'investor.create', 'investor.edit', 'kb.edit',
  'approval.view_attendance_all', 'approval.view_all', 'approval.view_subordinates',
  'travel.settlement.view', 'travel.settlement.manage', 'travel.invoice.apply', 'travel.invoice.archive', 'travel.reconcile.export');
// 乔天角色（v114）：管理层看经营全貌并管理协同；项目经理管理自己负责的项目协同；
// 实施顾问用默认能力（参与项目协同、上传、对话）；行政负责会议、投票与差旅结算。
grant(DEFAULTS.management, 'nav.intelligent', 'assistant.memory', 'weekly.team', 'weekly.review',
  ...COLLAB_MANAGE_KEYS, ...OPS_MANAGE_KEYS, 'collab_project.create', 'collab_project.view_unjoined', 'collab_ops.create',
  'poll.create', 'poll.manage', 'meeting.edit', 'meeting.host', 'project.create', 'project.edit',
  'company.create', 'company.edit', 'kb.edit', 'kb.delete', 'approval.view_all', 'approval.view_subordinates');
grant(DEFAULTS.pm, 'assistant.memory', 'weekly.team', 'weekly.review', ...COLLAB_MANAGE_KEYS, ...OPS_MANAGE_KEYS,
  'collab_project.create', 'collab_ops.create', 'project.create', 'project.edit', 'company.create', 'company.edit',
  'kb.edit', 'meeting.edit', 'meeting.host', 'approval.view_subordinates');
grant(DEFAULTS.consultant, 'kb.edit');
grant(DEFAULTS.expert, 'kb.edit');
grant(DEFAULTS.sales, 'collab_project.create', 'project.create', 'project.edit', 'company.create', 'company.edit');
grant(DEFAULTS.admin_staff, 'poll.create', 'poll.manage', 'meeting.edit', 'meeting.host', 'approval.view_attendance_all',
  'travel.settlement.view', 'travel.settlement.manage', 'travel.invoice.apply', 'travel.invoice.archive', 'travel.reconcile.export');
grant(DEFAULTS.finance, 'nav.system', 'travel.settlement.view', 'travel.invoice.apply', 'travel.invoice.archive', 'travel.reconcile.export');
// 合伙人拥有经营与团队管理范围。
grant(DEFAULTS.partner, 'assistant.memory', 'weekly.team', 'weekly.review',
  ...COLLAB_MANAGE_KEYS, ...FUND_MANAGE_KEYS, ...OPS_MANAGE_KEYS, 'collab_project.create', 'collab_ops.create',
  'poll.create', 'poll.manage', 'meeting.edit', 'meeting.host', 'project.create', 'project.edit',
  'company.create', 'company.edit', 'fund.create', 'fund.edit', 'investor.create', 'investor.edit', 'kb.edit',
  'approval.view_all', 'approval.view_subordinates');
// 投资经理负责项目推进与基金/公司资料维护。
grant(DEFAULTS.investment_manager, 'assistant.memory', ...COLLAB_MANAGE_KEYS, ...FUND_MANAGE_KEYS, ...OPS_MANAGE_KEYS,
  'collab_project.create', 'collab_ops.create', 'project.create', 'project.edit', 'company.create', 'company.edit',
  'fund.create', 'fund.edit', 'investor.create', 'investor.edit', 'kb.edit', 'approval.view_subordinates');
// 风控经理参与项目与公司资料维护。
grant(DEFAULTS.risk_manager, ...COLLAB_MANAGE_KEYS, ...FUND_MANAGE_KEYS, ...OPS_MANAGE_KEYS,
  'project.edit', 'company.edit', 'investor.edit', 'kb.edit', 'weekly.team', 'approval.view_subordinates');
// 运营经理负责运营协同和项目/公司资料维护，并承担基金协同归档（仅本人创建的基金协同）。
grant(DEFAULTS.operation_manager, ...COLLAB_MANAGE_KEYS, ...FUND_MANAGE_KEYS, ...OPS_MANAGE_KEYS,
  'collab_fund.archive_own', 'collab_fund.res_upload_archive_own', 'collab_fund.res_upload_archive_kb_own',
  'collab_fund.res_artifact_archive_own', 'collab_fund.res_artifact_archive_kb_own',
  'collab_project.create', 'collab_ops.create', 'collab_ops.archive_own', 'project.create', 'project.edit',
  'company.create', 'company.edit', 'kb.edit', 'approval.view_subordinates');
// 分析师可编辑研究与知识库文档，但不负责台账增删。
grant(DEFAULTS.analyst, 'collab_fund.res_upload_upload', 'kb.edit');
// 财务出纳仅保留查看与本人任务/周报；结算只给账单查看、开票、归档和对账，不给预订与结算配置。
grant(DEFAULTS.finance_cashier, 'collab_fund.view', 'poll.view', 'meeting.view',
  'project.view', 'company.view', 'fund.view', 'investor.view',
  'nav.system', 'travel.settlement.view', 'travel.invoice.apply', 'travel.invoice.archive', 'travel.reconcile.export');
DEFAULTS.finance_cashier['travel.view'] = false;
DEFAULTS.finance_cashier['travel.plan'] = false;
DEFAULTS.finance_cashier['travel.book'] = false;
// 实习生为只读为主。
for (const key of ALL_KEYS) {
  DEFAULTS.intern[key] = ['nav.home', 'nav.discover', 'nav.personal', 'nav.team', 'nav.pipeline', 'nav.knowledge', 'nav.process',
    'assistant.use', 'task.view', 'task.complete', 'weekly.own', 'weekly.submit',
    'mail.view', 'mail.send', 'mail.sync', 'mail.attachment', 'mail.account',
    'messages.view', 'messages.send',
    'calendar.view', 'calendar.edit', 'calendar.delete', 'calendar.request', 'calendar.meeting',
    'collab_project.view', 'collab_project.chat_view',
    'collab_project.res_upload_view', 'collab_project.res_upload_download', 'collab_project.res_upload_print',
    'collab_project.res_artifact_view', 'collab_project.res_artifact_download', 'collab_project.res_artifact_print',
    'collab_project.res_project_doc_view', 'collab_project.res_project_doc_download', 'collab_project.res_project_doc_print',
    'collab_project.res_kb_doc_view', 'collab_project.res_kb_doc_view_in_kb', 'collab_project.res_kb_doc_download', 'collab_project.res_kb_doc_print',
    'mail.agent_view', 'mail.agent_attachment',
    'calendar.agent_view',
    'collab_fund.view', 'collab_fund.chat_view',
    'collab_fund.res_upload_view', 'collab_fund.res_upload_download', 'collab_fund.res_upload_print',
    'collab_fund.res_artifact_view', 'collab_fund.res_artifact_download', 'collab_fund.res_artifact_print',
    'collab_fund.res_fund_doc_view', 'collab_fund.res_fund_doc_download', 'collab_fund.res_fund_doc_print',
    'collab_fund.res_kb_doc_view', 'collab_fund.res_kb_doc_view_in_kb', 'collab_fund.res_kb_doc_download', 'collab_fund.res_kb_doc_print',
    'collab_ops.view', 'collab_ops.chat_view',
    'collab_ops.res_upload_view', 'collab_ops.res_upload_download', 'collab_ops.res_upload_print',
    'collab_ops.res_artifact_view', 'collab_ops.res_artifact_download', 'collab_ops.res_artifact_print',
    'collab_ops.res_doc_view', 'collab_ops.res_doc_download', 'collab_ops.res_doc_print',
    'collab_ops.res_kb_doc_view', 'collab_ops.res_kb_doc_view_in_kb', 'collab_ops.res_kb_doc_download', 'collab_ops.res_kb_doc_print',
    'poll.view', 'meeting.view', 'video_meeting.book', 'video_meeting.join', 'video_meeting.record', 'video_meeting.minutes_download',
    'project.view', 'company.view', 'kb.view', 'travel.view', 'travel.plan'].includes(key);
}

function legacyCollabValue(key, roleSrc) {
  if (!key.startsWith('collab_project.')) return undefined;
  if (!('collab_project.view' in roleSrc) && !('collab_project.upload' in roleSrc) && !('collab_project.manage' in roleSrc)) {
    return undefined;
  }
  const view = roleSrc['collab_project.view'] === true;
  const upload = roleSrc['collab_project.upload'] === true;
  const manage = roleSrc['collab_project.manage'] === true;
  if (key === 'collab_project.view' || key === 'collab_project.chat_view' ||
      key.endsWith('_view') || key.endsWith('_download') || key.endsWith('_print') || key === 'collab_project.res_kb_doc_view_in_kb') {
    return view;
  }
  if (key === 'collab_project.chat_send' || key === 'collab_project.chat_mention_agent' ||
      key === 'collab_project.res_upload_upload') {
    return upload || manage;
  }
  if (key === 'collab_project.create') return roleSrc['project.create'] === true;
  if (key === 'collab_project.view_unjoined') return false;
  if (key.endsWith('_own') || key.endsWith('_other')) return manage;
  if (key === 'collab_project.manage_members' || key === 'collab_project.manage_agents' ||
      key === 'collab_project.res_kb_doc_unmatch' || key === 'collab_project.res_kb_doc_manual_match') {
    return manage;
  }
  return undefined;
}

function normalizeConfig(value) {
  const src = value && typeof value === 'object' ? value : {};
  const out = {};
  for (const role of ROLES) {
    const roleKey = role.key;
    const roleSrc = src[roleKey] && typeof src[roleKey] === 'object' ? src[roleKey] : {};
    out[roleKey] = {};
    for (const key of ALL_KEYS) {
      if (roleKey === 'super_admin') {
        out[roleKey][key] = true;
        continue;
      }
      if (roleSrc[key] !== undefined) {
        out[roleKey][key] = roleSrc[key] === true;
        continue;
      }
      const legacy = legacyCollabValue(key, roleSrc);
      out[roleKey][key] = legacy === undefined ? Boolean(DEFAULTS[roleKey][key]) : legacy;
    }
  }
  return out;
}

export default function registerPermissions(app, { sql, auth, wrap }) {
  app.get('/api/permission-settings', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT config, updated_at, updated_by FROM permission_settings WHERE id = 1 LIMIT 1`;
    const row = rows[0] || {};
    const full = normalizeConfig(row.config);
    const canViewAll = req.user && ['super_admin', 'hr_admin'].includes(req.user.role);
    const config = canViewAll ? full : { [req.user.role]: full[req.user.role] || {} };
    res.json({
      data: {
        config, blocks: BLOCKS, roles: ROLES,
        editable: Boolean(req.user && req.user.role === 'super_admin'),
        updated_at: row.updated_at || null,
        updated_by: row.updated_by || '',
      },
    });
  }));

  app.put('/api/permission-settings', auth, wrap(async (req, res) => {
    if (!req.user || req.user.role !== 'super_admin') {
      return res.status(403).json({ error: '仅系统管理员可修改权限设置' });
    }
    const config = normalizeConfig(req.body && req.body.config);
    const rows = await sql`
      INSERT INTO permission_settings (id, config, updated_at, updated_by)
      VALUES (1, ${sql.json(config)}, now(), ${req.user.full_name || req.user.username || ''})
      ON CONFLICT (id) DO UPDATE SET
        config = EXCLUDED.config,
        updated_at = now(),
        updated_by = EXCLUDED.updated_by
      RETURNING config, updated_at, updated_by`;
    res.json({
      data: {
        config: normalizeConfig(rows[0] && rows[0].config),
        blocks: BLOCKS, roles: ROLES, editable: true,
        updated_at: rows[0] && rows[0].updated_at,
        updated_by: rows[0] && rows[0].updated_by,
      },
    });
  }));
}

export { ROLES, BLOCKS, ALL_KEYS, DEFAULTS, normalizeConfig };
