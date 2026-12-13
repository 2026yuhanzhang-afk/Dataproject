import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import multer from 'multer';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { extractDocx, extractXlsx, extractPptx, parseDrawio } from './lib/kb-extract.js';
import registerMail from './lib/mail.js';
import registerMessages from './lib/messages.js';
import registerKb from './lib/kb.js';
import registerKbLibs from './lib/kb-libs.js';
import registerAssistant from './lib/assistant.js';
import registerCollab from './lib/collab.js';
import registerCollabEngine from './lib/collab-engine.js';
import registerSysadmin from './lib/sysadmin.js';
import registerProposals from './lib/proposal.js';
import registerPublish from './lib/publish.js';
import registerVotes, { createVoteRecord } from './lib/votes.js';
import { validateFundCommittee, committeeIssue } from './lib/committee.js';
import registerFundCollab from './lib/fund-collab.js';
import registerOpsCollab from './lib/ops-collab.js';
import registerCalendar from './lib/calendar.js';
import registerTeamPolls from './lib/team-polls.js';
import { buildFundOverview } from './lib/fund-overview.js';
import { computeFundMetrics, applyFundMetrics, computeFundPortfolio } from './lib/fund-metrics.js';
import registerFundTransactions, { applyFundTransactionChange } from './lib/fund-transactions.js';
import registerInvestors from './lib/investors.js';
import registerFrontier from './lib/frontier.js';
import registerAppearance from './lib/appearance.js';
import registerPermissions, { normalizeConfig } from './lib/permissions.js';
import registerScientists from './lib/scientists.js';
import registerSystemBackup from './lib/system-backup.js';
import registerTasks from './lib/tasks.js';
import registerTravel from './lib/travel.js';
import registerTravelSettlement from './lib/travel-settlement.js';
import registerAuditLog, { writeOperationLog } from './lib/audit-log.js';
import registerQiaoyun from './lib/qy/index.js';
import { lookupCompany, qccStatus, QccCliError } from './lib/qcc-cli.js';
import { previewUploadedFile } from './lib/resource-preview.js';
import { geocodeAddress } from './lib/geocode.js';
import {
  sanitizeTool, encryptToolSecret, decryptToolSecret, secretHint, toolRuntime,
  executeExternalTool, validateToolDraft, missingParams,
} from './lib/external-tools.js';
import { chatCompletion, modelApiKey } from './lib/llm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DB_URL = process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa';
const sql = postgres(DB_URL, {
  max: 10,
  onnotice: () => {},
});

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const roleApproverFile = path.join(dataDir, 'role-approvers.json');
const userApproverFile = path.join(dataDir, 'user-approvers.json');

// 每个账号的审批角色审批人（按角色类别配置，数组顺序即审批顺序；不写数据库）
const APPROVER_ROLES = ['partner', 'hr_admin', 'finance_cashier', 'investment_manager', 'operation_manager', 'risk_manager', 'analyst'];
const FLOW_PROCESS_TYPES = ['makeup', 'leave', 'outside', 'business_trip', 'expense', 'seal', 'fund_transaction_change', 'general_approval'];
const FLOW_PROCESS_LABELS = {
  makeup: '补卡',
  leave: '请假',
  outside: '外出/居家',
  business_trip: '出差',
  expense: '报销',
  seal: '用印',
  fund_transaction_change: '基金交易变更',
  general_approval: '通用审批',
};
// 审批流「关联记录」可选类型：考勤记录排在补卡之前；通用审批本身没有记录表，不作为可关联记录
const FLOW_RECORD_TYPES = [
  'attendance', 'makeup', 'leave', 'outside', 'business_trip', 'expense', 'seal', 'fund_transaction_change',
  'investment_initiation_vote', 'investment_decision_vote', 'investment_exit_vote',
];
const FLOW_RECORD_LABELS = {
  attendance: '考勤',
  ...FLOW_PROCESS_LABELS,
  investment_initiation_vote: '投资立项投票',
  investment_decision_vote: '投资投决投票',
  investment_exit_vote: '退出投决投票',
  leave_quota: '假期余额表',
};
// 余额扣减可选的记录表：比“关联记录”多一张假期余额表
const FLOW_BALANCE_RECORD_TYPES = [...FLOW_RECORD_TYPES, 'leave_quota'];
const FLOW_FILTER_OPS = ['eq', 'ne', 'gt', 'lt', 'gte', 'lte'];
const FLOW_NUMBER_FILTER_OPS = [
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'eq', label: '等于' },
  { value: 'lte', label: '小于等于' },
  { value: 'lt', label: '小于' },
  { value: 'not_empty', label: '不为空' },
  { value: 'empty', label: '为空' },
];
const FLOW_NUMBER_FILTER_OP_VALUES = FLOW_NUMBER_FILTER_OPS.map((x) => x.value);
const FLOW_BOOL_FILTER_OPTIONS = [
  { value: 'true', label: '是' },
  { value: 'false', label: '否' },
];
const FLOW_TAG_FILTER_OPS = [
  { value: 'in', label: '包含' },
  { value: 'not_in', label: '不包含' },
];
const FLOW_PROJECT_STAGES = ['储备', '尽调', '协议', '投后', '退出', '放弃'];
const FLOW_FUND_STAGES = ['筹备期', '募集期', '投资期', '退出期', '已清算'];
const FLOW_ENTITY_TYPES = [
  { value: 'gp', label: '基金管理人' },
  { value: 'expense_entity', label: '报销主体' },
];
const FLOW_ENTITY_TYPE_VALUES = FLOW_ENTITY_TYPES.map((x) => x.value);
const FLOW_ENTITY_LABELS = Object.fromEntries(FLOW_ENTITY_TYPES.map((x) => [x.value, x.label]));
const FLOW_ENTITY_FILTER_FIELDS = {
  gp: [
    { key: 'name', label: '基金管理人名称', type: 'text' },
    { key: 'contact_name', label: '联系人', type: 'text' },
    { key: 'phone', label: '联系电话', type: 'text' },
    { key: 'email', label: '邮箱', type: 'text' },
    { key: 'region', label: '地区', type: 'text' },
    { key: 'aum', label: '可投资产规模', type: 'number' },
    { key: 'status', label: '状态', type: 'select', options: [
      { value: 'active', label: '启用' }, { value: 'inactive', label: '停用' },
    ] },
  ],
  expense_entity: [],
};
const FLOW_TEXT_FILTER_OPS = [
  { value: 'contains', label: '包含' },
  { value: 'not_contains', label: '不包含' },
  { value: 'not_empty', label: '不为空' },
  { value: 'empty', label: '为空' },
];
const FLOW_USER_FILTER_OPS = [
  { value: 'in_group', label: '用户组' },
  { value: 'has_role', label: '用户身份' },
  { value: 'in_users', label: '指定人' },
  { value: 'self', label: '我的' },
];
const FLOW_USER_FILTER_OP_VALUES = FLOW_USER_FILTER_OPS.map((x) => x.value);
const FLOW_SELF_RELATIONS = [
  { value: 'self', label: '本人' },
  { value: 'direct_supervisor', label: '直属上级' },
  { value: 'final_supervisor', label: '最终上级' },
];
const FLOW_SELF_RELATION_VALUES = FLOW_SELF_RELATIONS.map((x) => x.value);
const FLOW_FORM_FIELD_TYPES = [
  { value: 'text', label: '输入框' },
  { value: 'textarea', label: '多行文本输入框' },
  { value: 'select', label: '下拉单选框' },
  { value: 'multiselect', label: '下拉复选框' },
  { value: 'number', label: '数值输入框' },
  { value: 'date', label: '日期选择器' },
  { value: 'time', label: '时间选择器' },
  { value: 'date_range_halfday', label: '日期范围选择器' },
  { value: 'region', label: '省市选择器' },
  { value: 'industry', label: '行业赛道选择器' },
  { value: 'table', label: '表格' },
  { value: 'attachment', label: '附件' },
];
const FLOW_FORM_FIELD_TYPE_VALUES = FLOW_FORM_FIELD_TYPES.map((x) => x.value);
// 数量级：1%、1、万、亿。历史数据中的数字 scale 会在 normalizeFormFields 中兼容转换。
const FLOW_NUMBER_SCALES = [
  { value: 'percent', label: '1%', unit: '%', percent: true },
  { value: '1', label: '1', unit: '', percent: false },
  { value: 'wan', label: '万', unit: '万', percent: false },
  { value: 'yi', label: '亿', unit: '亿', percent: false },
];
const FLOW_NUMBER_SCALE_VALUES = FLOW_NUMBER_SCALES.map((x) => x.value);
const FLOW_NUMBER_VALIDATION_OPS = [
  { value: 'gt', label: '大于' },
  { value: 'gte', label: '大于等于' },
  { value: 'lt', label: '小于' },
  { value: 'lte', label: '小于等于' },
  { value: 'integer', label: '整数' },
  { value: 'multiple', label: '倍数' },
];
const FLOW_NUMBER_VALIDATION_VALUES = new Set(FLOW_NUMBER_VALIDATION_OPS.map((x) => x.value));
const FLOW_TABLE_COLUMN_TYPES = [
  { value: 'text', label: '文本' },
  { value: 'boolean', label: '布尔值' },
  { value: 'number', label: '数值' },
  { value: 'percent', label: '百分比' },
  { value: 'currency', label: '货币' },
];
const FLOW_TABLE_COLUMN_TYPE_VALUES = FLOW_TABLE_COLUMN_TYPES.map((x) => x.value);
const FLOW_TABLE_NUMERIC_TYPES = new Set(['number', 'percent', 'currency']);
const FLOW_TABLE_MAX_ROWS = 200;
const FLOW_STATUS_OPTIONS = [
  { value: 'pending', label: '审批中' }, { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已驳回' }, { value: 'cancelled', label: '已撤回' },
];
const FLOW_PUNCH_OPTIONS = [{ value: 'check_in', label: '上班' }, { value: 'check_out', label: '下班' }];
// 关联记录的筛选字段：按记录表给出可筛选字段，前端据此渲染字段/运算符/值
const FLOW_RECORD_FILTER_FIELDS = {
  attendance: [
    { key: 'punch_date', label: '打卡日期', type: 'date' },
    { key: 'punch_type', label: '打卡类型', type: 'select', options: FLOW_PUNCH_OPTIONS },
    { key: 'rule_name', label: '打卡组', type: 'text' },
    { key: 'user_name', label: '打卡人', type: 'text' },
    { key: 'result', label: '打卡结果', type: 'select', options: [
      { value: 'normal', label: '正常' }, { value: 'late', label: '迟到' },
      { value: 'early_leave', label: '早退' },
      { value: 'missing', label: '缺卡' }, { value: 'makeup', label: '补卡' },
    ] },
  ],
  makeup: [
    { key: 'punch_date', label: '打卡日期', type: 'date' },
    { key: 'punch_type', label: '打卡类型', type: 'select', options: [{ value: 'in', label: '上班' }, { value: 'out', label: '下班' }] },
    { key: 'rule_name', label: '打卡组', type: 'text' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  leave: [
    { key: 'leave_type', label: '假期类型', type: 'text' },
    { key: 'start_date', label: '开始日期', type: 'date' },
    { key: 'end_date', label: '结束日期', type: 'date' },
    { key: 'days', label: '请假天数', type: 'number' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  outside: [
    { key: 'mode', label: '类型', type: 'select', options: [{ value: 'outside', label: '外出' }, { value: 'home', label: '居家办公' }] },
    { key: 'start_time', label: '开始时间', type: 'date' },
    { key: 'end_time', label: '结束时间', type: 'date' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  business_trip: [
    { key: 'destination', label: '目的地', type: 'text' },
    { key: 'start_date', label: '开始日期', type: 'date' },
    { key: 'end_date', label: '结束日期', type: 'date' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  expense: [
    { key: 'claim_type', label: '报销类型', type: 'select', options: [{ value: 'travel', label: '差旅报销' }, { value: 'general', label: '一般报销' }] },
    { key: 'entity_name', label: '报销主体', type: 'text' },
    { key: 'total_amount', label: '金额', type: 'number' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  seal: [
    { key: 'seal_type', label: '印章类型', type: 'text' },
    { key: 'copies', label: '用印份数', type: 'number' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  fund_transaction_change: [
    { key: 'fund_name', label: '基金', type: 'text' },
    { key: 'trade_type', label: '交易类型', type: 'text' },
    { key: 'amount', label: '金额', type: 'number' },
    { key: 'user_name', label: '申请人', type: 'text' },
    { key: 'status', label: '审批状态', type: 'select', options: FLOW_STATUS_OPTIONS },
  ],
  investment_initiation_vote: [
    { key: 'project_name', label: '项目名称', type: 'text' },
    { key: 'round', label: '轮次', type: 'text' },
    { key: 'valuation', label: '估值', type: 'number' },
    { key: 'investment_amount', label: '拟投金额', type: 'number' },
    { key: 'vote_date', label: '投票日期', type: 'date' },
    { key: 'vote_result', label: '投票结果', type: 'select', options: [
      { value: '通过', label: '通过' }, { value: '未通过', label: '未通过' },
    ] },
  ],
  investment_decision_vote: [
    { key: 'project_name', label: '项目名称', type: 'text' },
    { key: 'round', label: '轮次', type: 'text' },
    { key: 'valuation', label: '估值', type: 'number' },
    { key: 'investment_amount', label: '拟投金额', type: 'number' },
    { key: 'vote_date', label: '投票日期', type: 'date' },
    { key: 'vote_result', label: '投票结果', type: 'select', options: [
      { value: '通过', label: '通过' }, { value: '未通过', label: '未通过' },
    ] },
  ],
  investment_exit_vote: [
    { key: 'project_name', label: '项目名称', type: 'text' },
    { key: 'valuation', label: '估值', type: 'number' },
    { key: 'shares_to_sell', label: '拟退股份数', type: 'number' },
    { key: 'vote_date', label: '投票日期', type: 'date' },
    { key: 'vote_result', label: '投票结果', type: 'select', options: [
      { value: '通过', label: '通过' }, { value: '未通过', label: '未通过' },
    ] },
  ],
  leave_quota: [
    { key: 'user_name', label: '员工', type: 'user' },
    { key: 'leave_type_code', label: '假期类型', type: 'select', options: [
      { value: 'annual', label: '年假' }, { value: 'childcare', label: '育儿假' },
    ] },
    { key: 'carry_days', label: '上期结转', type: 'number' },
    { key: 'current_days', label: '本期额度', type: 'number' },
  ],
};
// 人员字段统一标记为 user，前端据此只提供“用户组/身份/指定人员/本人”四类规则
for (const fields of Object.values(FLOW_RECORD_FILTER_FIELDS)) {
  for (const field of fields) {
    if (field.key === 'user_name') field.type = 'user';
    // 原先的下拉单选列都是表格里的标签列，统一按多选标签筛选
    else if (field.type === 'select') field.type = 'tag';
  }
}
// 主体筛选（基金管理人）：状态等下拉列同样按多选标签处理
for (const fields of Object.values(FLOW_ENTITY_FILTER_FIELDS)) {
  for (const field of fields) {
    if (field.type === 'select') field.type = 'tag';
  }
}
const FLOW_SPECIAL_APPROVERS = ['applicant', 'direct_supervisor', 'final_supervisor'];
const FLOW_PROCESS_BY_BIZ = {
  leave: 'leave',
  leave_proof: 'leave',
  makeup: 'makeup',
  outside: 'outside',
  business_trip: 'business_trip',
  expense: 'expense',
  travel_expense: 'expense',
  general_expense: 'expense',
  seal: 'seal',
  fund_transaction_change: 'fund_transaction_change',
  general_approval: 'general_approval',
};
// 各账号类型必须配置的最低人数（未列出的类别为可选）
const APPROVER_MIN = {
  partner: { partner: 1, risk_manager: 1, hr_admin: 1, finance_cashier: 1 },
  investment_manager: { partner: 1, risk_manager: 1, hr_admin: 1, finance_cashier: 1 },
  operation_manager: { partner: 1, risk_manager: 1, hr_admin: 1, finance_cashier: 1 },
  risk_manager: { partner: 1, hr_admin: 1, finance_cashier: 1 },
  hr_admin: { partner: 1, hr_admin: 1, finance_cashier: 1 },
  finance_cashier: { partner: 1, hr_admin: 1 },
  analyst: { partner: 1, risk_manager: 1, hr_admin: 1, finance_cashier: 1 },
  intern: { hr_admin: 1, finance_cashier: 1 },
};

// 角色 -> 审批人账号顺序（不写数据库，独立 JSON 配置）
function readRoleApprovers() {
  try {
    return JSON.parse(fs.readFileSync(roleApproverFile, 'utf8')) || {};
  } catch {
    return {};
  }
}
function writeRoleApprovers(obj) {
  fs.writeFileSync(roleApproverFile, JSON.stringify(obj, null, 2), 'utf8');
}
function readUserApprovers() {
  try {
    return JSON.parse(fs.readFileSync(userApproverFile, 'utf8')) || {};
  } catch {
    return {};
  }
}
function writeUserApprovers(obj) {
  fs.writeFileSync(userApproverFile, JSON.stringify(obj, null, 2), 'utf8');
}
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname) || ''}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const app = express();
// B/S 部署：CORS_ORIGINS 逗号分隔即可限定来源；留空时保持便携版行为（反射来源）
const corsOrigins = String(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: corsOrigins.length ? corsOrigins : true, credentials: true }));
// 反代（Nginx/网关）后取真实 IP；TRUST_PROXY 设为 0 可关闭
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.use(cookieParser());
app.use(express.json({ limit: '12mb' }));
app.use('/uploads', express.static(uploadDir));

// ---------------------------------------------------------------- 权限矩阵
const PERMISSIONS = {
  super_admin: { account_admin: true, flow_admin: true, weekly_report: true, weekly_meeting: true },
  hr_admin: {
    attendance: true, business_trip: true, outside: true, leave: true,
    seal: true, expense: true, weekly_report: true, weekly_meeting: true,
    account_admin: true, flow_admin: true,
  },
  finance_cashier: { attendance: true, business_trip: true, outside: true, leave: true, expense: true, weekly_report: true, approver: true },
  partner: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true, weekly_meeting: true, approver: true },
  investment_manager: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  operation_manager: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  risk_manager: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  analyst: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  intern: { attendance: true, leave: true, expense: true, weekly_report: true },
  // 乔云业务系统新增角色（docs/新系统/01-需求规格说明书.md §2）
  management: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true, weekly_meeting: true, approver: true },
  sales: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  consultant: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  pm: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true },
  finance: { attendance: true, business_trip: true, outside: true, leave: true, expense: true, weekly_report: true, approver: true },
  expert: { attendance: true, business_trip: true, outside: true, leave: true, expense: true, weekly_report: true },
  admin_staff: { attendance: true, business_trip: true, outside: true, leave: true, seal: true, expense: true, weekly_report: true, weekly_meeting: true, approver: true },
};
const ROLE_LABELS = {
  super_admin: '系统管理员', management: '管理层', pm: '项目经理', consultant: '实施顾问', hr_admin: '人力资源',
  admin_staff: '行政', finance: '财务', sales: '销售', expert: '专家',
  finance_cashier: '财务出纳', partner: '合伙人', investment_manager: '投资经理', operation_manager: '运营经理',
  risk_manager: '风控经理', analyst: '分析师', intern: '实习生',
};
// 新版权限（任务等）以权限设置为准；审批、流程等旧版权限继续沿用角色默认矩阵。
function buildPermissions(role, config) {
  return { ...(PERMISSIONS[role] || {}), ...(normalizeConfig(config)[role] || {}) };
}
const can = (u, p) => Boolean(u && (u.role === 'super_admin' || (PERMISSIONS[u.role] && PERMISSIONS[u.role][p])));
const canSetting = (u, p) => Boolean(u && (u.role === 'super_admin' || (u.permissions && u.permissions[p] === true)));
// 审批入口能力；具体节点是否轮到本人处理，统一由 stepMatchesUser 判断
const canApprove = (u) => Boolean(u && (PERMISSIONS[u.role]?.account_admin || PERMISSIONS[u.role]?.approver));

// ---------------------------------------------------------------- 工具
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
const parseHM = (t) => {
  if (!t) return null;
  const s = String(t).slice(0, 5).split(':').map(Number);
  return s[0] * 60 + (s[1] || 0);
};
const fmtD = (v) => (v ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v)) : '-');
const fmtDT = (v) => (v ? new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(v)) : '-');
function approvalDayCount(start, end, periodStart = 'am', periodEnd = 'pm') {
  const s = String(start || '').slice(0, 10);
  const e = String(end || '').slice(0, 10);
  if (!s || !e) return 0;
  const sd = new Date(`${s}T00:00:00Z`);
  const ed = new Date(`${e}T00:00:00Z`);
  if (Number.isNaN(sd.getTime()) || Number.isNaN(ed.getTime()) || ed < sd) return 0;
  const full = Math.round((ed - sd) / 86400000) + 1;
  const cut = (periodStart === 'pm' ? 0.5 : 0) + (periodEnd === 'am' ? 0.5 : 0);
  return Math.max(0, full - cut);
}
function cnParts(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday, hm: `${p.hour}:${p.minute}` };
}

function flowNumberScaleMeta(value) {
  return FLOW_NUMBER_SCALES.find((x) => x.value === value) || FLOW_NUMBER_SCALES[1];
}
function flowNumberScaleKey(rawScale, percent = false, unit = '') {
  const raw = String(rawScale == null ? '' : rawScale).trim();
  if (FLOW_NUMBER_SCALE_VALUES.includes(raw)) return raw;
  if (percent || String(unit || '') === '%') return 'percent';
  if (String(unit || '') === '万') return 'wan';
  if (String(unit || '') === '亿') return 'yi';
  const n = Number(rawScale);
  if (Number.isFinite(n)) {
    if (n >= 1e8) return 'yi';
    if (n >= 1e4) return 'wan';
  }
  return '1';
}
function normalizeFlowNumberValidations(raw, enabled) {
  if (!enabled) return { data: [] };
  if (!Array.isArray(raw) || !raw.length) return { error: '开启数值校验后至少需要一条校验逻辑' };
  if (raw.length > 20) return { error: '数值校验逻辑最多 20 条' };
  const out = [];
  for (const [i, item] of raw.entries()) {
    const no = i + 1;
    const op = String(item?.op || '').trim();
    if (!FLOW_NUMBER_VALIDATION_VALUES.has(op)) return { error: `第 ${no} 条数值校验的关系无效` };
    let base = null;
    if (op !== 'integer') {
      base = Number(item?.base);
      if (!Number.isFinite(base)) return { error: `第 ${no} 条数值校验的基数无效` };
      if (op === 'multiple' && !(base > 0)) return { error: `第 ${no} 条数值校验的倍数基数必须大于 0` };
    }
    out.push({ op, base });
  }
  return { data: out };
}
function flowNumberRuleError(field, value) {
  const rules = Array.isArray(field?.number_validations) ? field.number_validations : [];
  if (!rules.length || value == null || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  for (const rule of rules) {
    if (rule.op === 'gt' && !(n > Number(rule.base))) return `“${field.label}”必须大于 ${rule.base}`;
    if (rule.op === 'gte' && !(n >= Number(rule.base))) return `“${field.label}”必须大于等于 ${rule.base}`;
    if (rule.op === 'lt' && !(n < Number(rule.base))) return `“${field.label}”必须小于 ${rule.base}`;
    if (rule.op === 'lte' && !(n <= Number(rule.base))) return `“${field.label}”必须小于等于 ${rule.base}`;
    if (rule.op === 'integer' && !Number.isInteger(n)) return `“${field.label}”必须为整数`;
    if (rule.op === 'multiple') {
      const base = Number(rule.base);
      if (!(base > 0) || Math.abs(n / base - Math.round(n / base)) > 1e-9) {
        return `“${field.label}”必须是 ${rule.base} 的整数倍`;
      }
    }
  }
  return '';
}
function flowNotBeforeError(field, value) {
  if (!field?.not_before_submit) return '';
  const today = cnParts().date;
  let date = '';
  if (field.type === 'date') date = String(value || '').slice(0, 10);
  else if (field.type === 'date_range') date = String(value?.start || '').slice(0, 10);
  else if (field.type === 'date_range_halfday') date = String(halfDayRangeValue(value).start.date || '').slice(0, 10);
  if (date && date < today) return `“${field.label}”不能早于提交日期`;
  return '';
}
function flowTimeError(field, value) {
  if (field?.type !== 'time' || !value) return '';
  const m = String(value).match(/^(\d{2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59 || Number(m[2]) % 30 !== 0) {
    return `“${field.label}”请选择半小时精度的时间`;
  }
  return '';
}

// ---------------------------------------------------------------- 鉴权
async function currentUser(req) {
  const pathName = req.path || '';
  const tokenQueryPath = /^\/api\/kb\/(file|preview-file)$/.test(pathName)
    || /^\/api\/assistant\/files\/[^/]+\/(raw|pages\/[^/]+)$/.test(pathName);
  const queryToken = tokenQueryPath ? String(req.query.token || '') : '';
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.cookies?.oa_token || queryToken;
  if (!token) return null;
  const rows = await sql`
    SELECT u.*, ps.config AS permission_config
    FROM oa_sessions s
    JOIN oa_users u ON u.id = s.user_id
    LEFT JOIN permission_settings ps ON ps.id = 1
    WHERE s.token = ${token} AND s.expires_at > now() AND u.status = 'active' LIMIT 1`;
  if (!rows.length) return null;
  const u = rows[0];
  return {
    id: u.id, username: u.username, full_name: u.full_name, role: u.role,
    role_label: ROLE_LABELS[u.role] || u.role,
    permissions: buildPermissions(u.role, u.permission_config),
  };
}
// 个人办公（个人助理 / 邮箱 / 任务 / 日程）为账号私有空间：
// 只允许读写 req.user.id 名下的数据，禁止通过 user_id 等参数跨账号查看。
const PERSONAL_API_RE = /^\/api\/(assistant|mail)(\/|$)/;
const PERSONAL_OWNER_KEYS = ['user_id', 'userId', 'owner_id', 'ownerId', 'account_user_id', 'accountUserId'];
function personalPrivacyGuard(req, res, next) {
  if (!PERSONAL_API_RE.test(req.path || '')) return next();
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Authorization, Cookie');
  const bag = { ...(req.query || {}), ...(req.body || {}) };
  for (const key of PERSONAL_OWNER_KEYS) {
    if (Object.prototype.hasOwnProperty.call(bag, key) && bag[key] != null && bag[key] !== '') {
      if (String(bag[key]) !== String(req.user.id)) {
        return res.status(403).json({ error: '个人办公数据仅限本账号访问' });
      }
    }
  }
  next();
}
const auth = wrap(async (req, res, next) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: '未登录或登录已失效' });
  req.user = user;
  personalPrivacyGuard(req, res, next);
});
const perm = (p) => wrap(async (req, res, next) => {
  if (!can(req.user, p)) return res.status(403).json({ error: '当前账号无此操作权限' });
  next();
});
const approverOnly = wrap(async (req, res, next) => {
  if (!canApprove(req.user)) return res.status(403).json({ error: '当前账号无审批权限' });
  next();
});
// 审批附件预览：只允许预览 uploads 目录内的文件，PDF 会生成逐页图片供内嵌查看
app.get('/api/file-preview', auth, wrap(async (req, res) => {
  const preview = previewUploadedFile(req.query.url, uploadDir);
  res.json({ data: preview });
}));
registerAuditLog(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 认证
const DEFAULT_LOGIN_CITY = process.env.DEFAULT_LOGIN_CITY || '上海';
function normalizeClientIp(ip) {
  return String(ip || '').split(',')[0].trim().replace(/^::ffff:/i, '');
}
function cityForIp(ip) {
  const addr = normalizeClientIp(ip);
  if (!addr) return '';
  if (addr === '::1' || addr === '127.0.0.1') return DEFAULT_LOGIN_CITY;
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr)) return DEFAULT_LOGIN_CITY;
  return '';
}

// 开发测试专用：本机账号快速切换。生产环境或显式设置 DEV_ACCOUNT_SWITCH=0 时自动关闭。
const DEV_ACCOUNT_SWITCH_ENABLED = process.env.DEV_ACCOUNT_SWITCH !== '0' && process.env.NODE_ENV !== 'production';
function devAccountSwitchGuard(req, res, next) {
  const ip = normalizeClientIp(req.ip);
  if (!DEV_ACCOUNT_SWITCH_ENABLED || (ip !== '127.0.0.1' && ip !== '::1')) {
    return res.status(404).json({ error: '接口不存在' });
  }
  next();
}
app.get('/api/dev/account-switch/users', auth, devAccountSwitchGuard, wrap(async (req, res) => {
  const rows = await sql`SELECT id, username, full_name, role
    FROM oa_users WHERE status = 'active' ORDER BY full_name, username`;
  res.json({
    dev_only: true,
    data: rows.map((u) => ({
      id: u.id,
      username: u.username,
      full_name: u.full_name,
      role: u.role,
      role_label: ROLE_LABELS[u.role] || u.role,
      current: u.id === req.user.id,
    })),
  });
}));
app.post('/api/dev/account-switch/login', auth, devAccountSwitchGuard, wrap(async (req, res) => {
  const userId = String(req.body?.user_id || '').trim();
  if (!userId) return res.status(400).json({ error: '请选择要切换的账号' });
  const rows = await sql`SELECT * FROM oa_users WHERE id = ${userId} AND status = 'active' LIMIT 1`;
  if (!rows.length) return res.status(404).json({ error: '账号不存在或已停用' });
  const u = rows[0];
  const token = crypto.randomBytes(32).toString('hex');
  const loginIp = normalizeClientIp(req.ip);
  const loginCity = cityForIp(loginIp);
  await sql`INSERT INTO oa_sessions (user_id, token, expires_at, ip, user_agent)
            VALUES (${u.id}, ${token}, ${new Date(Date.now() + 30 * 86400000)}, ${loginIp || null}, ${(req.headers['user-agent'] || '').slice(0, 500)})`;
  await sql`UPDATE oa_users SET last_login_at = now(), last_login_ip = ${loginIp || null}, last_login_city = ${loginCity || null} WHERE id = ${u.id}`;
  writeOperationLog(sql, {
    actor_type: 'user', actor_id: req.user.id, actor_name: req.user.full_name, username: req.user.username,
    action: '开发工具切换账号', resource: 'POST /api/dev/account-switch/login',
    detail: `切换到 ${u.full_name}（${u.username}）`,
    ip: String(loginIp || '').slice(0, 80), status_code: 200, duration_ms: null,
  });
  const permissionRows = await sql`SELECT config FROM permission_settings WHERE id = 1 LIMIT 1`;
  res.json({
    dev_only: true,
    token,
    user: {
      id: u.id, username: u.username, full_name: u.full_name, role: u.role,
      role_label: ROLE_LABELS[u.role] || u.role, permissions: buildPermissions(u.role, permissionRows[0]?.config),
    },
  });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: '请输入账号和密码' });
  const rows = await sql`SELECT * FROM oa_users WHERE username = ${username} LIMIT 1`;
  if (!rows.length) return res.status(401).json({ error: '账号或密码错误' });
  const u = rows[0];
  if (u.status !== 'active') return res.status(403).json({ error: '账号已停用，请联系管理员' });
  if (!(await bcrypt.compare(String(password), u.password_hash))) return res.status(401).json({ error: '账号或密码错误' });
  const token = crypto.randomBytes(32).toString('hex');
  const loginIp = normalizeClientIp(req.ip);
  const loginCity = cityForIp(loginIp);
  await sql`INSERT INTO oa_sessions (user_id, token, expires_at, ip, user_agent)
            VALUES (${u.id}, ${token}, ${new Date(Date.now() + 30 * 86400000)}, ${loginIp || null}, ${(req.headers['user-agent'] || '').slice(0, 500)})`;
  await sql`UPDATE oa_users SET last_login_at = now(), last_login_ip = ${loginIp || null}, last_login_city = ${loginCity || null} WHERE id = ${u.id}`;
  writeOperationLog(sql, {
    actor_type: 'user', actor_id: u.id, actor_name: u.full_name, username: u.username,
    action: '登录系统', resource: 'POST /api/auth/login', detail: '',
    ip: String(loginIp || '').slice(0, 80), status_code: 200, duration_ms: null,
  });
  const permissionRows = await sql`SELECT config FROM permission_settings WHERE id = 1 LIMIT 1`;
  res.json({
    token,
    user: {
      id: u.id, username: u.username, full_name: u.full_name, role: u.role,
      role_label: ROLE_LABELS[u.role] || u.role, permissions: buildPermissions(u.role, permissionRows[0]?.config),
    },
  });
}));

app.post('/api/auth/logout', wrap(async (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.cookies?.oa_token;
  if (token) await sql`DELETE FROM oa_sessions WHERE token = ${token}`;
  res.json({ ok: true });
}));
app.get('/api/auth/me', auth, (req, res) => {
  const profile = readUserProfiles()[req.user.id] || {};
  res.json({ user: { ...req.user, avatar: profile.avatar || '' } });
});

// ---------------------------------------------------------------- 账号管理
// 账号附加资料（手机/工作邮箱/身份证号/常住地）存独立 JSON，不改数据库
const userProfileFile = path.join(dataDir, 'user-profiles.json');
function readUserProfiles() {
  try {
    return JSON.parse(fs.readFileSync(userProfileFile, 'utf8')) || {};
  } catch {
    return {};
  }
}
function writeUserProfiles(obj) {
  fs.writeFileSync(userProfileFile, JSON.stringify(obj, null, 2), 'utf8');
}

// 助理文档夹容量：前端按字节提交，允许 0.1GB ~ 100GB，缺省 1GB
function clampQuota(v) {
  if (v === undefined || v === null || v === '') return 1073741824;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const bytes = Math.round(n);
  if (bytes < 100 * 1024 * 1024 || bytes > 100 * 1024 * 1024 * 1024) return null;
  return bytes;
}

function normalizeHireDate(v) {
  const s = String(v || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

app.get('/api/oa-users', auth, perm('account_admin'), wrap(async (req, res) => {
  const rows = await sql`SELECT id, username, full_name, role, status, hire_date, created_at, last_login_at, last_login_ip, last_login_city, assistant_quota_bytes, supervisor_id FROM oa_users ORDER BY created_at`;
  const profiles = readUserProfiles();
  res.json({ data: rows.map((u) => ({ ...u, profile: profiles[u.id] || {} })) });
}));
app.put('/api/user-profiles/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(req.params.id)) return res.status(404).json({ error: '账号不存在' });
  const exists = (await sql`SELECT id FROM oa_users WHERE id = ${req.params.id}`)[0];
  if (!exists) return res.status(404).json({ error: '账号不存在' });
  const b = req.body || {};
  const phone = String(b.phone || '').trim();
  const email = String(b.email || '').trim();
  const idCard = String(b.id_card || '').trim().toUpperCase();
  const province = String(b.province || '').trim();
  const city = String(b.city || '').trim();
  const avatar = String(b.avatar || '').trim();
  if (phone && !/^1[3-9]\d{9}$/.test(phone)) return res.status(400).json({ error: '手机号格式不正确（11 位大陆手机号）' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: '工作邮箱格式不正确' });
  if (idCard && !/^\d{17}[\dX]$/.test(idCard)) return res.status(400).json({ error: '身份证号格式不正确（18 位）' });
  if (city && !province) return res.status(400).json({ error: '请先选择省份' });
  const profiles = readUserProfiles();
  const prev = profiles[req.params.id] || {};
  const base = { ...prev, phone, email, id_card: idCard, province, city, avatar, updated_at: new Date().toISOString() };
  const empty = !phone && !email && !idCard && !province && !city && !avatar;
  if (empty && !base.disabled_at) delete profiles[req.params.id];
  else if (empty) profiles[req.params.id] = { disabled_at: base.disabled_at };
  else {
    profiles[req.params.id] = base;
    if (!avatar) delete profiles[req.params.id].avatar;
  }
  writeUserProfiles(profiles);
  res.json({ data: profiles[req.params.id] || {} });
}));

// 历史已停用账号补记停用时间（用 updated_at 近似，缺失时补一次）
async function backfillDisabledAt() {
  try {
    const rows = await sql`SELECT id, updated_at FROM oa_users WHERE status <> 'active'`;
    if (!rows.length) return;
    const profiles = readUserProfiles();
    let changed = 0;
    for (const r of rows) {
      const prof = profiles[r.id] || {};
      if (!prof.disabled_at) {
        profiles[r.id] = { ...prof, disabled_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString() };
        changed += 1;
      }
    }
    if (changed) writeUserProfiles(profiles);
  } catch { /* 忽略补记失败 */ }
}

app.post('/api/oa-users', auth, perm('account_admin'), wrap(async (req, res) => {
  const { username, password, full_name, role, assistant_quota_bytes, hire_date, group_ids, supervisor_id } = req.body || {};
  if (!username || !password || !full_name) return res.status(400).json({ error: '账号、密码、姓名必填' });
  if (!PERMISSIONS[role]) return res.status(400).json({ error: '账号类型无效' });
  if ((await sql`SELECT 1 FROM oa_users WHERE username = ${username}`).length) return res.status(409).json({ error: '账号已存在' });
  let supervisorId = String(supervisor_id || '').trim() || null;
  if (supervisorId) {
    if (!USER_GROUP_UUID_RE.test(supervisorId)) return res.status(400).json({ error: '直属上级无效' });
    if (!(await sql`SELECT 1 FROM oa_users WHERE id = ${supervisorId} AND status = 'active'`).length) {
      return res.status(400).json({ error: '直属上级必须是活跃账号' });
    }
  }
  const quota = clampQuota(assistant_quota_bytes);
  if (quota === null) return res.status(400).json({ error: '助理文档夹容量需在 0.1GB 到 100GB 之间' });
  const hireDate = String(hire_date || '').trim() ? normalizeHireDate(hire_date) : fmtD(new Date());
  if (!hireDate) return res.status(400).json({ error: '入职日期格式不正确' });
  const groups = uniqueGroupMemberIds(group_ids);
  const hash = await bcrypt.hash(String(password), 10);
  const rows = await sql.begin(async (tx) => {
    const created = await tx`INSERT INTO oa_users (username, password_hash, full_name, role, hire_date, assistant_quota_bytes, supervisor_id)
      VALUES (${username}, ${hash}, ${full_name}, ${role}, ${hireDate}, ${quota}, ${supervisorId}) RETURNING id, username, full_name, role, status, hire_date, assistant_quota_bytes, supervisor_id`;
    if (groups.length) {
      await tx`INSERT INTO user_group_members (group_id, user_id)
        SELECT id, ${created[0].id}::uuid FROM user_groups WHERE id IN ${sql(groups)}
        ON CONFLICT DO NOTHING`;
    }
    return created;
  });
  res.status(201).json({ data: rows[0] });
}));
app.patch('/api/oa-users/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const { full_name, role, status, password, assistant_quota_bytes, hire_date, supervisor_id } = req.body || {};
  const cur = (await sql`SELECT id, role, status, supervisor_id FROM oa_users WHERE id = ${req.params.id}`)[0];
  if (!cur) return res.status(404).json({ error: '账号不存在' });
  // 超级管理员账号不可停用
  if (status !== undefined && status !== 'active' && (role === undefined ? cur.role : role) === 'super_admin') {
    return res.status(400).json({ error: '超级管理员账号不可停用' });
  }
  // 超级管理员账号类型不可修改
  if (cur.role === 'super_admin' && role !== undefined && role !== 'super_admin') {
    return res.status(400).json({ error: '超级管理员账号类型不可修改' });
  }
  const patch = {};
  if (full_name !== undefined) patch.full_name = full_name;
  if (role !== undefined) { if (!PERMISSIONS[role]) return res.status(400).json({ error: '账号类型无效' }); patch.role = role; }
  if (status !== undefined) patch.status = status;
  if (hire_date !== undefined) {
    const hireDate = String(hire_date || '').trim() ? normalizeHireDate(hire_date) : null;
    if (String(hire_date || '').trim() && !hireDate) return res.status(400).json({ error: '入职日期格式不正确' });
    patch.hire_date = hireDate;
  }
  if (supervisor_id !== undefined) {
    const supervisorId = String(supervisor_id || '').trim() || null;
    if (supervisorId === req.params.id) return res.status(400).json({ error: '直属上级不能是本人' });
    if (supervisorId) {
      if (!USER_GROUP_UUID_RE.test(supervisorId)) return res.status(400).json({ error: '直属上级无效' });
      if (!(await sql`SELECT 1 FROM oa_users WHERE id = ${supervisorId} AND status = 'active'`).length) {
        return res.status(400).json({ error: '直属上级必须是活跃账号' });
      }
      let cursor = supervisorId;
      for (let i = 0; i < 20 && cursor; i += 1) {
        if (cursor === req.params.id) return res.status(400).json({ error: '直属上级关系不能形成循环' });
        const row = (await sql`SELECT supervisor_id FROM oa_users WHERE id = ${cursor}`)[0];
        cursor = row ? row.supervisor_id : null;
      }
    }
    patch.supervisor_id = supervisorId;
  }
  if (password) patch.password_hash = await bcrypt.hash(String(password), 10);
  if (assistant_quota_bytes !== undefined) {
    const q = clampQuota(assistant_quota_bytes);
    if (q === null) return res.status(400).json({ error: '助理文档夹容量需在 0.1GB 到 100GB 之间' });
    patch.assistant_quota_bytes = q;
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: '没有可更新字段' });
  const rows = await sql`UPDATE oa_users SET ${sql(patch)}, updated_at = now()
    WHERE id = ${req.params.id} RETURNING id, username, full_name, role, status, hire_date, created_at, assistant_quota_bytes, supervisor_id`;
  if (!rows.length) return res.status(404).json({ error: '账号不存在' });

  // 记录/清除停用时间（只存在 JSON，不改数据库结构）
  if (status !== undefined) {
    const profiles = readUserProfiles();
    const prof = { ...(profiles[req.params.id] || {}) };
    if (status !== 'active') {
      if (!prof.disabled_at) prof.disabled_at = new Date().toISOString();
    } else {
      delete prof.disabled_at;
    }
    profiles[req.params.id] = prof;
    writeUserProfiles(profiles);
    // 停用账号自动移出所有用户组（数据库触发器同时兜底）
    if (status !== 'active') {
      await sql`DELETE FROM user_group_members WHERE user_id = ${req.params.id}`;
    }
  }
  res.json({ data: rows[0] });
}));

// ---------------------------------------------------------------- 用户组
const USER_GROUP_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uniqueGroupMemberIds(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((v) => String(v || '').trim()).filter((v) => USER_GROUP_UUID_RE.test(v)))];
}

app.get('/api/user-groups', auth, perm('account_admin'), wrap(async (req, res) => {
  const groups = await sql`
    SELECT g.id, g.name, g.notes, g.created_at, g.updated_at,
      (SELECT count(*)::int FROM user_group_members m
        JOIN oa_users u ON u.id = m.user_id
        WHERE m.group_id = g.id AND u.status = 'active') AS member_count
    FROM user_groups g
    ORDER BY g.created_at, g.name`;
  const members = await sql`
    SELECT m.group_id, u.id, u.username, u.full_name, u.role, u.status
    FROM user_group_members m
    JOIN oa_users u ON u.id = m.user_id
    WHERE u.status = 'active'
    ORDER BY u.full_name, u.username`;
  const profiles = readUserProfiles();
  const byGroup = new Map();
  members.forEach((m) => {
    if (!byGroup.has(m.group_id)) byGroup.set(m.group_id, []);
    byGroup.get(m.group_id).push({ ...m, avatar: String((profiles[m.id] || {}).avatar || '') });
  });
  res.json({ data: groups.map((g) => ({ ...g, members: byGroup.get(g.id) || [] })) });
}));

app.post('/api/user-groups', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const notes = String(b.notes || '').trim();
  if (!name) return res.status(400).json({ error: '请填写用户组名称' });
  if (name.length > 40) return res.status(400).json({ error: '用户组名称不能超过 40 个字' });
  if (notes.length > 200) return res.status(400).json({ error: '备注不能超过 200 个字' });
  if ((await sql`SELECT 1 FROM user_groups WHERE name = ${name}`).length) {
    return res.status(409).json({ error: '用户组名称已存在' });
  }
  const memberIds = uniqueGroupMemberIds(b.member_ids);
  const group = await sql.begin(async (tx) => {
    const rows = await tx`INSERT INTO user_groups (name, notes) VALUES (${name}, ${notes || null})
      RETURNING id, name, notes, created_at, updated_at, 0::int AS member_count`;
    if (memberIds.length) {
      await tx`INSERT INTO user_group_members (group_id, user_id)
        SELECT ${rows[0].id}::uuid, id FROM oa_users
        WHERE status = 'active' AND id IN ${sql(memberIds)}
        ON CONFLICT DO NOTHING`;
    }
    return rows[0];
  });
  res.status(201).json({ data: { ...group, members: [] } });
}));

app.patch('/api/user-groups/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const cur = (await sql`SELECT id, name, notes FROM user_groups WHERE id = ${req.params.id}`)[0];
  if (!cur) return res.status(404).json({ error: '用户组不存在' });
  const name = b.name === undefined ? cur.name : String(b.name || '').trim();
  const notes = b.notes === undefined ? cur.notes : String(b.notes || '').trim();
  if (!name) return res.status(400).json({ error: '请填写用户组名称' });
  if (name.length > 40) return res.status(400).json({ error: '用户组名称不能超过 40 个字' });
  if (String(notes || '').length > 200) return res.status(400).json({ error: '备注不能超过 200 个字' });
  if (name !== cur.name && (await sql`SELECT 1 FROM user_groups WHERE name = ${name} AND id <> ${req.params.id}`).length) {
    return res.status(409).json({ error: '用户组名称已存在' });
  }
  const memberIds = b.member_ids === undefined ? null : uniqueGroupMemberIds(b.member_ids);
  const group = await sql.begin(async (tx) => {
    const rows = await tx`UPDATE user_groups SET name = ${name}, notes = ${notes || null}, updated_at = now()
      WHERE id = ${req.params.id} RETURNING id, name, notes, created_at, updated_at`;
    if (memberIds !== null) {
      await tx`DELETE FROM user_group_members WHERE group_id = ${req.params.id}`;
      if (memberIds.length) {
        await tx`INSERT INTO user_group_members (group_id, user_id)
          SELECT ${req.params.id}::uuid, id FROM oa_users
          WHERE status = 'active' AND id IN ${sql(memberIds)}
          ON CONFLICT DO NOTHING`;
      }
    }
    return rows[0];
  });
  res.json({ data: group });
}));

app.delete('/api/user-groups/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const rows = await sql`DELETE FROM user_groups WHERE id = ${req.params.id} RETURNING id`;
  if (!rows.length) return res.status(404).json({ error: '用户组不存在' });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- 打卡
const ATTENDANCE_RADII = [100, 200, 500, 1000];
const attendanceRadius = (v) => {
  const n = Number(v);
  return ATTENDANCE_RADII.includes(n) ? n : null;
};
const attRound5 = (minutes) => Math.max(0, Math.min(1435, Math.floor(Number(minutes || 0) / 5) * 5));
const attHM = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
// 正常打卡窗口 + 迟到（上班）/早退（下班）窗口；全部按 5 分钟精度归一化
function attendanceRuleWindows(punchType, src = {}, old = {}) {
  const pick = (key) => {
    const v = src[key] != null && src[key] !== '' ? src[key] : old[key];
    return v != null && v !== '' ? v : null;
  };
  const defStart = punchType === 'check_in' ? '06:00' : '17:30';
  const defEnd = punchType === 'check_in' ? '09:00' : '23:55';
  const normalStart = attRound5(parseHM(pick('punch_start_time')) ?? parseHM(defStart));
  const normalEnd = attRound5(parseHM(pick('punch_end_time')) ?? parseHM(defEnd));
  if (normalStart >= normalEnd) throw Object.assign(new Error('正常打卡结束时间需晚于开始时间'), { statusCode: 400 });
  if (punchType === 'check_in') {
    let lateStart = attRound5(parseHM(pick('late_start_time')) ?? normalEnd);
    let lateEnd = attRound5(parseHM(pick('late_end_time')) ?? Math.min(normalEnd + 180, 1435));
    if (lateStart < normalEnd) throw Object.assign(new Error('迟到打卡开始时间不能早于正常打卡结束时间'), { statusCode: 400 });
    if (lateStart !== normalEnd) throw Object.assign(new Error('迟到打卡开始时间需与正常打卡结束时间一致'), { statusCode: 400 });
    if (lateEnd > 1435) lateEnd = 1435;
    if (lateStart >= lateEnd) throw Object.assign(new Error('迟到打卡时间范围需晚于正常打卡结束时间'), { statusCode: 400 });
    return {
      normalStart: attHM(normalStart), normalEnd: attHM(normalEnd),
      lateStart: attHM(lateStart), lateEnd: attHM(lateEnd),
      earlyStart: null, earlyEnd: null,
    };
  }
  let earlyStart = attRound5(parseHM(pick('early_start_time')) ?? Math.max(0, normalStart - 180));
  let earlyEnd = attRound5(parseHM(pick('early_end_time')) ?? normalStart);
  if (earlyEnd > normalStart) throw Object.assign(new Error('早退打卡结束时间不能晚于正常打卡开始时间'), { statusCode: 400 });
  if (earlyEnd !== normalStart) throw Object.assign(new Error('早退打卡结束时间需与正常打卡开始时间一致'), { statusCode: 400 });
  if (earlyStart < 0) earlyStart = 0;
  if (earlyStart >= earlyEnd) throw Object.assign(new Error('早退打卡时间范围需早于正常打卡开始时间'), { statusCode: 400 });
  return {
    normalStart: attHM(normalStart), normalEnd: attHM(normalEnd),
    lateStart: null, lateEnd: null,
    earlyStart: attHM(earlyStart), earlyEnd: attHM(earlyEnd),
  };
}

function attendanceRuleView(rule, memberRows, profiles) {
  const members = memberRows.filter((m) => m.rule_id === rule.id).map((m) => {
    const p = profiles[m.user_id] || {};
    return {
      user_id: m.user_id,
      full_name: m.full_name,
      username: m.username,
      role: m.role,
      status: m.status,
      avatar: p.avatar || '',
      province: p.province || '',
      city: p.city || '',
      created_at: m.created_at,
    };
  });
  return { ...rule, members, member_count: members.length };
}

async function loadAttendanceRules() {
  const rules = await sql`SELECT * FROM attendance_rules ORDER BY punch_type, created_at`;
  const members = await sql`SELECT m.rule_id, m.user_id, m.punch_type, m.created_at,
      u.full_name, u.username, u.role, u.status
    FROM attendance_rule_members m JOIN oa_users u ON u.id = m.user_id
    ORDER BY u.full_name`;
  const profiles = readUserProfiles();
  return rules.map((r) => attendanceRuleView(r, members, profiles));
}

async function replaceRuleMembers(tx, ruleId, punchType, memberIds) {
  const clean = [...new Set((Array.isArray(memberIds) ? memberIds : []).filter(Boolean))];
  const valid = [];
  for (const id of clean) {
    const rows = await tx`SELECT id FROM oa_users WHERE id = ${id}`;
    if (rows.length) valid.push(id);
  }
  await tx`DELETE FROM attendance_rule_members WHERE rule_id = ${ruleId}`;
  for (const id of valid) {
    // 同一账号在同一打卡类型下只能属于一个组：自动从旧组迁出
    await tx`DELETE FROM attendance_rule_members WHERE user_id = ${id} AND punch_type = ${punchType}`;
    await tx`INSERT INTO attendance_rule_members (rule_id, user_id, punch_type)
      VALUES (${ruleId}, ${id}, ${punchType})
      ON CONFLICT (user_id, punch_type) DO UPDATE SET rule_id = EXCLUDED.rule_id`;
  }
  return valid.length;
}

app.get('/api/attendance/rules', auth, wrap(async (req, res) => {
  if (!can(req.user, 'attendance') && !can(req.user, 'account_admin')) {
    return res.status(403).json({ error: '当前账号无查看打卡规则的权限' });
  }
  res.json({ data: await loadAttendanceRules() });
}));
// 地址 → 坐标（打卡中心定位）
app.get('/api/attendance/geocode', auth, wrap(async (req, res) => {
  if (!can(req.user, 'attendance') && !can(req.user, 'account_admin')) {
    return res.status(403).json({ error: '当前账号无地址解析权限' });
  }
  const q = String(req.query.q || req.query.address || '').trim();
  if (q.length < 2) return res.status(400).json({ error: '请输入至少 2 个字的地址或地点名称' });
  if (q.length > 120) return res.status(400).json({ error: '地址过长，请精简后重试' });
  const list = await geocodeAddress(q);
  res.json({ data: list });
}));
// 当前 IP 所在城市：优先使用中文 IP 库，失败时回退 ipinfo。
app.get('/api/geo/ip-city', auth, wrap(async (req, res) => {
  const out = { city: '', region: '', ip: '', source: '' };
  try {
    const r = await fetch('https://myip.ipip.net/json', { signal: AbortSignal.timeout(4500) });
    if (r.ok) {
      const d = await r.json();
      const loc = Array.isArray(d?.data?.location) ? d.data.location : [];
      out.ip = String(d?.data?.ip || '');
      out.region = String(loc[1] || '');
      out.city = String(loc[2] || loc[1] || '').replace(/市$/, '');
      out.source = 'ipip';
    }
  } catch (e) {}
  if (!out.city) {
    try {
      const r = await fetch('https://ipinfo.io/json', { signal: AbortSignal.timeout(4500) });
      if (r.ok) {
        const d = await r.json();
        const regionMap = { Shanghai: '上海', Beijing: '北京', Tianjin: '天津', Chongqing: '重庆', Zhejiang: '杭州', Jiangsu: '南京', Guangdong: '广州', Sichuan: '成都', Hubei: '武汉', Shaanxi: '西安', Fujian: '厦门' };
        out.ip = String(d.ip || out.ip);
        out.region = String(d.region || '');
        out.city = regionMap[d.region] || String(d.city || '').replace(/\s*County$/i, '');
        out.source = 'ipinfo';
      }
    } catch (e) {}
  }
  if (!out.city) { out.city = '上海'; out.source = 'fallback'; }
  res.json({ data: out });
}));
app.post('/api/attendance/rules', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.punch_type || b.center_lng == null || b.center_lat == null) return res.status(400).json({ error: '打卡类型与中心点坐标必填' });
  if (!['check_in', 'check_out'].includes(b.punch_type)) return res.status(400).json({ error: '打卡类型无效' });
  const radius = attendanceRadius(b.radius_meters ?? 500);
  if (!radius) return res.status(400).json({ error: '打卡半径只能选择 100 / 200 / 500 / 1000 米' });
  const lat = Number(b.center_lat), lng = Number(b.center_lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)
    return res.status(400).json({ error: '打卡中心坐标无效' });
  const windows = attendanceRuleWindows(b.punch_type, b);

  const data = await sql.begin(async (tx) => {
    const rows = await tx`INSERT INTO attendance_rules
      (name, punch_type, center_lng, center_lat, radius_meters, work_deadline_time, work_start_before_hours,
       off_work_start_time, off_work_end_time, punch_start_time, punch_end_time,
       late_start_time, late_end_time, early_start_time, early_end_time,
       center_name, center_address, applicable_roles, applicable_regions, status)
      VALUES (${b.name || (b.punch_type === 'check_in' ? '上班打卡组' : '下班打卡组')}, ${b.punch_type},
        ${lng}, ${lat}, ${radius},
        ${windows.normalEnd}, ${b.work_start_before_hours ?? 3},
        ${windows.normalStart}, ${windows.normalEnd},
        ${windows.normalStart}, ${windows.normalEnd},
        ${windows.lateStart}, ${windows.lateEnd}, ${windows.earlyStart}, ${windows.earlyEnd},
        ${b.center_name || null}, ${b.center_address || null}, ${tx.json([])}, ${tx.json([])}, ${b.status === 'inactive' ? 'inactive' : 'active'})
      RETURNING *`;
    const memberCount = await replaceRuleMembers(tx, rows[0].id, rows[0].punch_type, b.member_ids || []);
    return { ...rows[0], member_count: memberCount };
  });
  res.status(201).json({ data });
}));
app.patch('/api/attendance/rules/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  if (b.punch_type && !['check_in', 'check_out'].includes(b.punch_type)) return res.status(400).json({ error: '打卡类型无效' });
  if (b.radius_meters != null && !attendanceRadius(b.radius_meters))
    return res.status(400).json({ error: '打卡半径只能选择 100 / 200 / 500 / 1000 米' });
  if (b.center_lat != null || b.center_lng != null) {
    const lat = Number(b.center_lat), lng = Number(b.center_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)
      return res.status(400).json({ error: '打卡中心坐标无效' });
  }
  const result = await sql.begin(async (tx) => {
    const old = await tx`SELECT * FROM attendance_rules WHERE id = ${req.params.id}`;
    if (!old.length) return null;
    const oldRule = old[0];
    const nextType = b.punch_type || oldRule.punch_type;
    const nextStatus = b.status === 'active' || b.status === 'inactive' ? b.status : oldRule.status;
    if (nextType !== oldRule.punch_type && !Array.isArray(b.member_ids))
      throw Object.assign(new Error('更改打卡类型时，请重新选择该组成员'), { statusCode: 400 });
    const windows = attendanceRuleWindows(nextType, b, oldRule);
    const rows = await tx`UPDATE attendance_rules SET
      name = COALESCE(${b.name ?? null}, name),
      punch_type = COALESCE(${b.punch_type ?? null}, punch_type),
      center_lng = COALESCE(${b.center_lng ?? null}, center_lng),
      center_lat = COALESCE(${b.center_lat ?? null}, center_lat),
      radius_meters = COALESCE(${b.radius_meters ?? null}, radius_meters),
      center_name = COALESCE(${b.center_name ?? null}, center_name),
      center_address = COALESCE(${b.center_address ?? null}, center_address),
      work_deadline_time = ${windows.normalEnd},
      work_start_before_hours = COALESCE(${b.work_start_before_hours ?? null}, work_start_before_hours),
      off_work_start_time = ${windows.normalStart},
      off_work_end_time = ${windows.normalEnd},
      punch_start_time = ${windows.normalStart},
      punch_end_time = ${windows.normalEnd},
      late_start_time = ${windows.lateStart},
      late_end_time = ${windows.lateEnd},
      early_start_time = ${windows.earlyStart},
      early_end_time = ${windows.earlyEnd},
      applicable_roles = '[]'::jsonb,
      applicable_regions = '[]'::jsonb,
      status = ${nextStatus}
      WHERE id = ${req.params.id} RETURNING *`;
    if (nextStatus === 'inactive' && !Array.isArray(b.member_ids)) {
      await tx`DELETE FROM attendance_rule_members WHERE rule_id = ${req.params.id}`;
    } else if (Array.isArray(b.member_ids)) {
      await replaceRuleMembers(tx, req.params.id, nextType, b.member_ids);
    }
    return rows[0];
  });
  if (!result) return res.status(404).json({ error: '打卡规则不存在' });
  res.json({ data: result });
}));
app.delete('/api/attendance/rules/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  await sql.begin(async (tx) => {
    await tx`UPDATE attendance_rules SET status = 'inactive' WHERE id = ${req.params.id}`;
    await tx`DELETE FROM attendance_rule_members WHERE rule_id = ${req.params.id}`;
  });
  res.json({ ok: true });
}));
app.get('/api/attendance/exempt-groups', auth, perm('account_admin'), wrap(async (req, res) => {
  const rows = await sql`SELECT group_id FROM attendance_exempt_groups ORDER BY created_at`;
  res.json({ data: rows.map((r) => r.group_id) });
}));
app.put('/api/attendance/exempt-groups', auth, perm('account_admin'), wrap(async (req, res) => {
  const raw = Array.isArray(req.body?.group_ids) ? req.body.group_ids : [];
  const ids = [...new Set(raw.map((v) => String(v || '').trim()).filter((v) => USER_GROUP_UUID_RE.test(v)))];
  if (ids.length) {
    const found = await sql`SELECT id FROM user_groups WHERE id IN ${sql(ids)}`;
    if (found.length !== ids.length) return res.status(400).json({ error: '包含不存在的用户组' });
  }
  await sql.begin(async (tx) => {
    await tx`DELETE FROM attendance_exempt_groups`;
    if (ids.length) {
      await tx`INSERT INTO attendance_exempt_groups (group_id)
        SELECT id FROM user_groups WHERE id IN ${sql(ids)}
        ON CONFLICT DO NOTHING`;
    }
  });
  res.json({ ok: true });
}));
app.get('/api/attendance/exempt', auth, perm('account_admin'), wrap(async (req, res) => {
  res.json({ data: await sql`SELECT e.*, u.full_name FROM attendance_exempt_users e JOIN oa_users u ON u.id = e.user_id` });
}));
app.post('/api/attendance/exempt', auth, perm('account_admin'), wrap(async (req, res) => {
  const { user_id, reason } = req.body || {};
  if (!user_id) return res.status(400).json({ error: '请选择人员' });
  await sql`INSERT INTO attendance_exempt_users (user_id, reason) VALUES (${user_id}, ${reason || null})
            ON CONFLICT (user_id) DO UPDATE SET reason = ${reason || null}`;
  res.status(201).json({ ok: true });
}));
app.delete('/api/attendance/exempt/:userId', auth, perm('account_admin'), wrap(async (req, res) => {
  await sql`DELETE FROM attendance_exempt_users WHERE user_id = ${req.params.userId}`;
  res.json({ ok: true });
}));

app.get('/api/attendance/my-rules', auth, perm('attendance'), wrap(async (req, res) => {
  const rules = await sql`SELECT r.* FROM attendance_rules r
    JOIN attendance_rule_members m ON m.rule_id = r.id
    WHERE m.user_id = ${req.user.id} AND r.status = 'active'
    ORDER BY r.punch_type`;
  res.json({ data: rules });
}));

app.get('/api/attendance/status', auth, perm('attendance'), wrap(async (req, res) => {
  const { date } = cnParts();
  const rows = await sql`SELECT punch_type, punch_time, status, late_minutes, early_leave_minutes
    FROM attendance_records WHERE user_id = ${req.user.id} AND punch_date = ${date}`;
  const exempt = await sql`SELECT 1 FROM attendance_exempt_groups eg
    JOIN user_group_members m ON m.group_id = eg.group_id
    JOIN oa_users u ON u.id = m.user_id
    WHERE m.user_id = ${req.user.id} AND u.status = 'active'`;
  const rules = await sql`SELECT r.* FROM attendance_rules r
    JOIN attendance_rule_members m ON m.rule_id = r.id
    WHERE m.user_id = ${req.user.id} AND r.status = 'active'
    ORDER BY r.punch_type`;
  res.json({ date, records: rows, exempt: exempt.length > 0, rules });
}));

app.post('/api/attendance/punch', auth, perm('attendance'), wrap(async (req, res) => {
  const { punch_type, lat, lng, address } = req.body || {};
  if (!['check_in', 'check_out'].includes(punch_type)) return res.status(400).json({ error: '打卡类型无效' });
  if (lat == null || lng == null) return res.status(400).json({ error: '未获取到定位，无法打卡' });
  if ((await sql`SELECT 1 FROM attendance_exempt_groups eg
    JOIN user_group_members m ON m.group_id = eg.group_id
    JOIN oa_users u ON u.id = m.user_id
    WHERE m.user_id = ${req.user.id} AND u.status = 'active'`).length)
    return res.status(400).json({ error: '你属于免打卡用户组，无需打卡' });

  const memberRules = await sql`SELECT r.* FROM attendance_rules r
    JOIN attendance_rule_members m ON m.rule_id = r.id
    WHERE m.user_id = ${req.user.id} AND m.punch_type = ${punch_type}
      AND r.punch_type = ${punch_type} AND r.status = 'active'
    ORDER BY m.created_at DESC LIMIT 1`;
  if (!memberRules.length)
    return res.status(400).json({ error: `你尚未被加入${punch_type === 'check_in' ? '上班' : '下班'}打卡组，请联系行政人事经理在「考勤设置」中配置` });
  const rule = memberRules[0];
  const distance = haversine(Number(rule.center_lat), Number(rule.center_lng), Number(lat), Number(lng));
  if (distance > rule.radius_meters)
    return res.status(400).json({ error: `超出可打卡范围，距打卡点 ${distance} 米（允许 ${rule.radius_meters} 米）` });

  const now = new Date();
  const { date, minutes } = cnParts(now);
  if ((await sql`SELECT 1 FROM attendance_records WHERE user_id = ${req.user.id} AND punch_date = ${date} AND punch_type = ${punch_type}`).length)
    return res.status(400).json({ error: '本时段已打卡，不可重复打卡' });

  let status = 'normal', lateMinutes = 0, earlyMinutes = 0;
  const ruleStart = parseHM(rule.punch_start_time)
    ?? (punch_type === 'check_in'
      ? (parseHM(rule.work_deadline_time || '09:00') - (rule.work_start_before_hours ?? 3) * 60)
      : parseHM(rule.off_work_start_time || '17:30'));
  const ruleEnd = parseHM(rule.punch_end_time)
    ?? (punch_type === 'check_in' ? parseHM(rule.work_deadline_time || '09:00') : parseHM(rule.off_work_end_time || '23:55'));
  const lateStart = parseHM(rule.late_start_time) ?? ruleEnd;
  const lateEnd = parseHM(rule.late_end_time) ?? Math.min(ruleEnd + 180, 1435);
  const earlyStart = parseHM(rule.early_start_time) ?? Math.max(0, ruleStart - 180);
  const earlyEnd = parseHM(rule.early_end_time) ?? ruleStart;
  if (punch_type === 'check_in') {
    if (minutes < ruleStart) {
      return res.status(400).json({ error: `还未到上班打卡时间（${String(rule.punch_start_time || '').slice(0, 5) || '—'} 起）` });
    }
    if (minutes <= ruleEnd) {
      status = 'normal';
    } else if (minutes >= lateStart && minutes <= lateEnd) {
      status = 'late';
      lateMinutes = minutes - ruleEnd;
    } else if (minutes < lateStart) {
      return res.status(400).json({ error: `当前不在打卡时段（正常至 ${String(rule.punch_end_time || '').slice(0, 5) || '—'}，迟到 ${String(rule.late_start_time || '').slice(0, 5) || '—'} 起）` });
    } else {
      return res.status(400).json({ error: `已超过迟到打卡时段（至 ${String(rule.late_end_time || '').slice(0, 5) || '—'}）` });
    }
  } else {
    if (minutes > ruleEnd) {
      return res.status(400).json({ error: `已超过下班打卡时段（至 ${String(rule.punch_end_time || '').slice(0, 5) || '—'}）` });
    }
    if (minutes >= ruleStart) {
      status = 'normal';
    } else if (minutes >= earlyStart && minutes <= earlyEnd) {
      status = 'early_leave';
      earlyMinutes = ruleStart - minutes;
    } else if (minutes > earlyEnd) {
      return res.status(400).json({ error: `当前不在打卡时段（早退至 ${String(rule.early_end_time || '').slice(0, 5) || '—'}，正常 ${String(rule.punch_start_time || '').slice(0, 5) || '—'} 起）` });
    } else {
      return res.status(400).json({ error: `未到早退打卡时段（${String(rule.early_start_time || '').slice(0, 5) || '—'} 起）` });
    }
  }

  const rows = await sql`INSERT INTO attendance_records
    (user_id, rule_id, punch_type, punch_time, punch_date, status, late_minutes, early_leave_minutes,
     location_lng, location_lat, distance_meters)
    VALUES (${req.user.id}, ${rule.id}, ${punch_type}, ${now}, ${date}, ${status}, ${lateMinutes}, ${earlyMinutes},
      ${lng}, ${lat}, ${distance}) RETURNING *`;
  res.status(201).json({ data: rows[0], distance_meters: distance, address: address || null });
}));

app.get('/api/attendance/records', auth, perm('attendance'), wrap(async (req, res) => {
  const { month } = req.query;
  const mine = req.query.mine === '1' || !can(req.user, 'account_admin');
  const conds = [];
  if (month) conds.push(sql`to_char(r.punch_date, 'YYYY-MM') = ${month}`);
  if (mine) conds.push(sql`r.user_id = ${req.user.id}`);
  const where = conds.length ? sql`WHERE ${conds.reduce((a, b) => sql`${a} AND ${b}`)}` : sql``;
  res.json({ data: await sql`SELECT r.*, u.full_name FROM attendance_records r
    JOIN oa_users u ON u.id = r.user_id ${where}
    ORDER BY r.punch_date DESC, r.punch_time DESC LIMIT 500` });
}));

// 考勤记录台账：按打卡组成员生成应打卡周期，合并首次上班 / 末次下班打卡、缺卡与补卡状态
const ATT_PUNCH_OUT = (t) => (t === 'check_in' || t === 'in' ? 'check_in' : 'check_out');
const ATT_PERIOD_END = (rule) => {
  const raw = rule.punch_end_time || (rule.punch_type === 'check_in' ? rule.work_deadline_time : rule.off_work_end_time);
  return parseHM(raw || (rule.punch_type === 'check_in' ? '09:00' : '23:55'));
};
const attTimeText = (value) => {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).format(d);
};
const attHHMM = (value) => (value ? String(value).slice(0, 5) : '—');
app.get('/api/attendance/ledger', auth, perm('attendance'), wrap(async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : cnParts().date.slice(0, 7);
  const all = can(req.user, 'account_admin') || canSetting(req.user, 'approval.view_attendance_all');
  const mine = req.query.mine === '1' || !all;
  const userFilter = mine ? sql`AND u.id = ${req.user.id}` : sql``;
  const today = cnParts();
  const rules = await sql`SELECT * FROM attendance_rules ORDER BY punch_type, name`;
  const ruleMap = Object.fromEntries(rules.map((r) => [r.id, r]));
  const members = await sql`SELECT r.id AS rule_id, r.name AS rule_name, r.punch_type, r.punch_start_time,
      r.punch_end_time, r.work_deadline_time, r.off_work_end_time, r.radius_meters,
      u.id AS user_id, u.full_name, u.role
    FROM attendance_rules r
    JOIN attendance_rule_members m ON m.rule_id = r.id
    JOIN oa_users u ON u.id = m.user_id
    WHERE r.status = 'active' AND u.status = 'active' ${userFilter}
    ORDER BY u.full_name, r.punch_type`;
  const userOptions = [...new Map(members.map((m) => [m.user_id, {
    id: m.user_id, full_name: m.full_name, role: m.role,
  }])).values()];
  const exempt = new Set((await sql`SELECT m.user_id FROM attendance_exempt_groups eg
    JOIN user_group_members m ON m.group_id = eg.group_id
    JOIN oa_users u ON u.id = m.user_id WHERE u.status = 'active'`).map((r) => r.user_id));
  const records = await sql`SELECT a.id, a.user_id, a.rule_id, a.punch_type, a.punch_time,
      a.punch_date::text AS punch_date, a.status, a.late_minutes, a.early_leave_minutes,
      a.location_lng, a.location_lat, a.distance_meters, a.created_at, u.full_name
    FROM attendance_records a
    JOIN oa_users u ON u.id = a.user_id
    WHERE to_char(a.punch_date, 'YYYY-MM') = ${month} ${mine ? sql`AND a.user_id = ${req.user.id}` : sql``}
    ORDER BY a.punch_date, a.user_id, a.punch_time`;
  const makeups = await sql`SELECT id, user_id, punch_date::text AS d, punch_type, status, attendance_rule_id
    FROM makeup_requests
    WHERE to_char(punch_date, 'YYYY-MM') = ${month} AND status IN ('pending', 'approved')
      ${mine ? sql`AND user_id = ${req.user.id}` : sql``}
    ORDER BY created_at`;
  const makeupMap = {};
  for (const m of makeups) makeupMap[`${m.user_id}|${m.d}|${ATT_PUNCH_OUT(m.punch_type)}`] = m;

  // 同一账号同一天同一类型只保留首次上班 / 末次下班
  const recMap = {};
  for (const r of records) {
    const type = ATT_PUNCH_OUT(r.punch_type);
    const key = `${r.user_id}|${r.punch_date}|${type}`;
    const cur = recMap[key];
    if (!cur) {
      recMap[key] = { ...r, punch_type: type, first: r.punch_time, last: r.punch_time, count: 1 };
      continue;
    }
    cur.count += 1;
    if (new Date(r.punch_time) < new Date(cur.first)) cur.first = r.punch_time;
    if (new Date(r.punch_time) > new Date(cur.last)) cur.last = r.punch_time;
  }

  const [y, mo] = month.split('-').map(Number);
  const dayCount = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const rows = [];
  const seen = new Set();
  const pushRow = (base, rec, mk, expected) => {
    if (!rec && !expected && !mk) return;
    const key = `${base.user_id}|${base.punch_date}|${base.punch_type}`;
    if (seen.has(key)) return;
    seen.add(key);
    const approved = mk && mk.status === 'approved';
    const pending = mk && mk.status === 'pending';
    const recStatus = rec && rec.status === 'late' ? 'late'
      : rec && rec.status === 'early_leave' ? 'early_leave'
      : rec && (rec.status === 'missing' || rec.status === 'absent') ? 'missing'
      : 'normal';
    const hasPunch = Boolean(rec && recStatus !== 'missing');
    const status = approved ? 'makeup' : (rec ? recStatus : 'missing');
    const punchTime = hasPunch ? attTimeText(base.punch_type === 'check_in' ? rec.first : rec.last) : null;
    rows.push({
      key,
      user_id: base.user_id,
      full_name: base.full_name,
      role: base.role,
      avatar: base.avatar || '',
      punch_date: base.punch_date,
      punch_type: base.punch_type,
      rule_id: base.rule_id,
      rule_name: base.rule_name,
      period_start: attHHMM(base.period_start),
      period_end: attHHMM(base.period_end),
      period_text: `${attHHMM(base.period_start)}–${attHHMM(base.period_end)}`,
      punch_time: punchTime,
      distance_meters: hasPunch ? rec.distance_meters : null,
      status,
      raw_status: rec ? rec.status : null,
      late_minutes: rec ? rec.late_minutes : 0,
      early_leave_minutes: rec ? rec.early_leave_minutes : 0,
      record_id: rec ? rec.id : null,
      record_count: rec ? rec.count : 0,
      makeup_id: mk ? mk.id : null,
      makeup_status: mk ? mk.status : null,
      can_makeup: status === 'missing' && !pending && (all || base.user_id === req.user.id),
    });
  };

  const membershipRules = {};
  for (const m of members) {
    if (exempt.has(m.user_id)) continue;
    const key = `${m.user_id}|${m.rule_id}`;
    if (membershipRules[key]) continue;
    membershipRules[key] = true;
    for (let d = 1; d <= dayCount; d += 1) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
      const rec = recMap[`${m.user_id}|${date}|${ATT_PUNCH_OUT(m.punch_type)}`];
      const mk = makeupMap[`${m.user_id}|${date}|${ATT_PUNCH_OUT(m.punch_type)}`];
      const isWorkday = weekday >= 1 && weekday <= 5;
      const isPast = date < today.date;
      const isTodayDue = date === today.date && today.minutes > ATT_PERIOD_END(m);
      const expected = isWorkday && (isPast || isTodayDue);
      pushRow({
        user_id: m.user_id, full_name: m.full_name, role: m.role, avatar: m.avatar,
        punch_date: date, punch_type: ATT_PUNCH_OUT(m.punch_type),
        rule_id: m.rule_id, rule_name: m.rule_name,
        period_start: m.punch_start_time, period_end: m.punch_end_time || m.off_work_end_time || m.work_deadline_time,
      }, rec, mk, expected);
    }
  }
  // 规则外或规则已变更的历史打卡仍要展示
  for (const [key, rec] of Object.entries(recMap)) {
    if (seen.has(key)) continue;
    const rule = ruleMap[rec.rule_id] || {};
    pushRow({
      user_id: rec.user_id, full_name: rec.full_name, role: rec.role, avatar: rec.avatar,
      punch_date: rec.punch_date, punch_type: rec.punch_type,
      rule_id: rec.rule_id, rule_name: rule.name || '未分组',
      period_start: rule.punch_start_time, period_end: rule.punch_end_time,
    }, rec, makeupMap[key], false);
  }
  rows.sort((a, b) => {
    if (a.punch_date !== b.punch_date) return a.punch_date < b.punch_date ? 1 : -1;
    if (a.full_name !== b.full_name) return String(a.full_name).localeCompare(String(b.full_name), 'zh-CN');
    return a.punch_type === 'check_in' ? -1 : 1;
  });
  const summary = rows.reduce((acc, r) => {
    acc.total += 1;
    acc[r.status] = (acc[r.status] || 0) + 1;
    if (r.makeup_status === 'pending') acc.pending_makeup += 1;
    return acc;
  }, { total: 0, normal: 0, missing: 0, makeup: 0, pending_makeup: 0 });
  res.json({
    data: rows, summary, month, scope: all && !mine ? 'all' : 'mine',
    users: userOptions,
    rules: rules.filter((r) => r.status === 'active').map((r) => ({ id: r.id, name: r.name, punch_type: r.punch_type })),
  });
}));


// 月度考勤汇总（行政人事经理可查看全部，员工仅看自己）
app.get('/api/attendance/summary', auth, perm('attendance'), wrap(async (req, res) => {
  const month = req.query.month || cnParts().date.slice(0, 7);
  const all = can(req.user, 'account_admin') || canSetting(req.user, 'approval.view_attendance_all');
  res.json({ data: all
    ? await sql`SELECT s.*, u.full_name FROM attendance_monthly_summaries s JOIN oa_users u ON u.id = s.user_id WHERE s.month = ${month} ORDER BY u.full_name`
    : await sql`SELECT s.*, u.full_name FROM attendance_monthly_summaries s JOIN oa_users u ON u.id = s.user_id WHERE s.month = ${month} AND s.user_id = ${req.user.id}` });
}));

async function rebuildMonth(month) {
  const users = await sql`SELECT id FROM oa_users WHERE status = 'active'`;
  for (const u of users) {
    const recs = await sql`SELECT punch_type, status, late_minutes, early_leave_minutes
      FROM attendance_records WHERE user_id = ${u.id} AND to_char(punch_date, 'YYYY-MM') = ${month}`;
    const ins = recs.filter((r) => r.punch_type === 'check_in' && r.status !== 'missing');
    const leave = await sql`SELECT coalesce(sum(days), 0)::numeric AS d FROM leave_requests
      WHERE user_id = ${u.id} AND status = 'approved' AND to_char(start_date, 'YYYY-MM') = ${month}`;
    const trip = await sql`SELECT coalesce(sum(end_date - start_date + 1), 0)::int AS d FROM business_trips
      WHERE user_id = ${u.id} AND status = 'approved' AND to_char(start_date, 'YYYY-MM') = ${month}`;
    const out = await sql`SELECT count(*)::int AS c FROM outside_records WHERE user_id = ${u.id} AND status = 'approved' AND to_char(start_time, 'YYYY-MM') = ${month}`;
    const late = ins.filter((r) => r.status === 'late');
    const early = recs.filter((r) => r.status === 'early_leave');
    await sql`INSERT INTO attendance_monthly_summaries
      (user_id, month, required_days, actual_days, normal_count, late_count, late_minutes,
       early_leave_count, early_leave_minutes, missing_count, leave_days, business_trip_days, outside_count)
      VALUES (${u.id}, ${month}, ${0}, ${ins.length}, ${ins.filter((r) => r.status === 'normal').length},
        ${late.length}, ${late.reduce((a, b) => a + b.late_minutes, 0)},
        ${early.length}, ${early.reduce((a, b) => a + b.early_leave_minutes, 0)},
        ${0}, ${leave[0].d}, ${trip[0].d}, ${out[0].c})
      ON CONFLICT (user_id, month) DO UPDATE SET
        actual_days = EXCLUDED.actual_days, normal_count = EXCLUDED.normal_count,
        late_count = EXCLUDED.late_count, late_minutes = EXCLUDED.late_minutes,
        early_leave_count = EXCLUDED.early_leave_count, early_leave_minutes = EXCLUDED.early_leave_minutes,
        leave_days = EXCLUDED.leave_days, business_trip_days = EXCLUDED.business_trip_days,
        outside_count = EXCLUDED.outside_count`;
  }
  return users.length;
}
app.post('/api/attendance/summary/rebuild', auth, perm('account_admin'), wrap(async (req, res) => {
  await rebuildMonth(req.body?.month || cnParts().date.slice(0, 7));
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- 请假
const LEAVE_RESET_LABELS = { 12: '本年12月底', 1: '次年1月底', 2: '次年2月底', 3: '次年3月底' };

const leavePad2 = (n) => String(n).padStart(2, '0');
const leaveYmd = (y, m, d) => `${y}-${leavePad2(m)}-${leavePad2(d)}`;
const leaveDaysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const leaveRound = (n) => Math.round(Number(n || 0) * 10) / 10;

function leaveGrantDateOfYear(year, month, day) {
  const m = Number(month) || 1;
  const d = Math.min(Number(day) || 1, leaveDaysInMonth(year, m));
  return leaveYmd(year, m, d);
}

function leaveLatestGrantDate(today, month, day) {
  const y = Number(String(today).slice(0, 4));
  let candidate = leaveGrantDateOfYear(y, month, day);
  if (candidate > today) candidate = leaveGrantDateOfYear(y - 1, month, day);
  return candidate;
}

function leaveLatestResetDate(today, resetMonth) {
  const y = Number(String(today).slice(0, 4));
  const m = Number(resetMonth);
  let candidate = m === 12 ? leaveYmd(y, 12, 31) : leaveYmd(y, m, leaveDaysInMonth(y, m));
  if (candidate > today) {
    candidate = m === 12 ? leaveYmd(y - 1, 12, 31) : leaveYmd(y - 1, m, leaveDaysInMonth(y - 1, m));
  }
  return candidate;
}

function leaveResetDateForGrantYear(grantYear, resetMonth) {
  const m = Number(resetMonth);
  return m === 12 ? leaveYmd(grantYear, 12, 31) : leaveYmd(grantYear + 1, m, leaveDaysInMonth(grantYear + 1, m));
}

function leaveScheduleError(grantMonth, grantDay) {
  const gm = Number(grantMonth);
  const gd = Number(grantDay);
  if (!Number.isInteger(gm) || gm < 1 || gm > 12) return '发放月份必须在 1—12 月之间';
  if (!Number.isInteger(gd) || gd < 1 || gd > 31) return '发放日必须在 1—31 日之间';
  if (gd > leaveDaysInMonth(2024, gm)) return `${gm} 月没有 ${gd} 日，请检查发放日期`;
  return '';
}

function leaveResetDateOfYear(year, month, day) {
  const m = Number(month) || 3;
  const d = Math.min(Number(day) || 31, leaveDaysInMonth(year, m));
  return leaveYmd(year, m, d);
}

function leaveLatestResetDateOf(today, month, day) {
  const y = Number(String(today).slice(0, 4));
  let candidate = leaveResetDateOfYear(y, month, day);
  if (candidate > today) candidate = leaveResetDateOfYear(y - 1, month, day);
  return candidate;
}

function leaveQuotaTotal(row) {
  return leaveRound(Number(row?.carry_days || 0) + Number(row?.current_days || 0));
}

function leaveToDateOnly(v) {
  if (!v) return null;
  if (typeof v === 'string') {
    const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

async function insertLeaveQuotaLog(runId, rule, action, actionDate, amount, carryBefore, carryAfter, currentBefore, currentAfter, status, message) {
  await sql`INSERT INTO leave_quota_logs
    (run_id, rule_id, user_id, leave_type_id, action, action_date, amount,
     pending_before, pending_after, year_before, year_after, status, message)
    VALUES (${runId}, ${rule.id}, ${rule.user_id}, ${rule.leave_type_id}, ${action}, ${actionDate},
      ${leaveRound(amount)}, ${leaveRound(carryBefore)}, ${leaveRound(carryAfter)},
      ${leaveRound(currentBefore)}, ${leaveRound(currentAfter)}, ${status}, ${message || null})`;
}

// 发放：上期结转清零 → 原本期额度转入上期结转 → 新发放额度写入本期
async function applyLeaveGrant(rule, grantDate, runId, annualOverride = null) {
  const carryBefore = Number(rule.carry_days || 0);
  const currentBefore = Number(rule.current_days || 0);
  const grantYear = Number(String(grantDate).slice(0, 4));
  const annual = leaveRound(annualOverride == null ? (rule.annual_days || 0) : annualOverride);
  const carryAfter = leaveRound(currentBefore);
  const currentAfter = annual;
  const consumesNext = rule.next_year != null && Number(rule.next_year) === grantYear;
  await sql`UPDATE leave_quota_rules SET carry_days = ${carryAfter}, current_days = ${currentAfter},
    last_grant_date = ${grantDate},
    next_year = ${consumesNext ? null : rule.next_year},
    next_year_days = ${consumesNext ? null : rule.next_year_days},
    updated_at = now() WHERE id = ${rule.id}`;
  await insertLeaveQuotaLog(runId, rule, 'grant', grantDate, annual, carryBefore, carryAfter,
    currentBefore, currentAfter, 'success',
    `发放 ${annual} 天：上期结转清零，原本期 ${leaveRound(currentBefore)} 天转入上期结转，新额度存入本期`);
}

async function processLeaveQuotaRule(rule, today, runId, config = null) {
  const grantMonth = Number(config?.grant_month || rule.grant_month || 1);
  const grantDay = Number(config?.grant_day || rule.grant_day || 1);
  const grantEnabled = config?.grant_enabled !== false;
  if (!grantEnabled) return { grant: false };
  const grantDate = leaveGrantDateOfYear(Number(today.slice(0, 4)), grantMonth, grantDay);
  if (grantDate > today) return { grant: false };
  const grantYear = Number(grantDate.slice(0, 4));
  const plannedNext = rule.next_year != null && Number(rule.next_year) === grantYear && rule.next_year_days != null;
  const annual = leaveRound(plannedNext ? rule.next_year_days : rule.annual_days);
  if (annual <= 0) return { grant: false };
  const deadline = leaveToDateOnly(rule.disable_date);
  if (deadline && today > deadline) return { grant: false };
  const lastGrant = leaveToDateOnly(rule.last_grant_date);
  if (lastGrant && lastGrant >= grantDate) return { grant: false };
  await applyLeaveGrant(rule, grantDate, runId, annual);
  return { grant: true };
}

// 清算：只清上期结转，本期额度保留
async function processLeaveQuotaResets(today, runId) {
  const configs = await sql`SELECT rr.*, lt.name AS leave_type_name, lt.code AS leave_type_code
    FROM leave_quota_reset_rules rr JOIN leave_types lt ON lt.id = rr.leave_type_id
    WHERE rr.enabled = true ORDER BY lt.sort_order`;
  let count = 0;
  let errors = 0;
  for (const cfg of configs) {
    try {
      const latest = leaveLatestResetDateOf(today, cfg.reset_month, cfg.reset_day);
      const last = leaveToDateOnly(cfg.last_reset_date);
      if (last && last >= latest) continue;
      const rules = await sql`SELECT r.*, u.full_name, lt.name AS leave_type_name
        FROM leave_quota_rules r JOIN oa_users u ON u.id = r.user_id
        JOIN leave_types lt ON lt.id = r.leave_type_id
        WHERE r.leave_type_id = ${cfg.leave_type_id}`;
      for (const rule of rules) {
        const carryBefore = Number(rule.carry_days || 0);
        const current = Number(rule.current_days || 0);
        if (carryBefore <= 0) continue;
        await sql`UPDATE leave_quota_rules SET carry_days = 0, updated_at = now() WHERE id = ${rule.id}`;
        await insertLeaveQuotaLog(runId, rule, 'reset', latest, 0, carryBefore, 0, current, current,
          'success', `到达清零日期 ${latest}，上期结转 ${leaveRound(carryBefore)} 天已清零，本期额度保留`);
        count += 1;
      }
      await sql`UPDATE leave_quota_reset_rules SET last_reset_date = ${latest}, updated_at = now()
        WHERE id = ${cfg.id}`;
    } catch (err) {
      errors += 1;
    }
  }
  return { resets: count, errors };
}

// 请假提交时按“上期结转 → 本期额度”正式扣减，并记录扣减来源；驳回/撤回按来源返还
async function deductLeaveQuotaForRequest(db, leave) {
  const rule = (await db`SELECT * FROM leave_quota_rules
    WHERE user_id = ${leave.user_id} AND leave_type_id = ${leave.leave_type_id}`)[0];
  if (!rule) return;
  let remaining = Number(leave.days || 0);
  for (const column of ['carry_days', 'current_days']) {
    if (remaining <= 1e-9) break;
    const available = Number(rule[column] || 0);
    const amount = leaveRound(Math.min(available, remaining));
    if (amount <= 0) continue;
    const updated = await db`UPDATE leave_quota_rules
      SET ${db(column)} = COALESCE(${db(column)}, 0) - ${amount}, updated_at = now()
      WHERE id = ${rule.id} AND COALESCE(${db(column)}, 0) >= ${amount}
      RETURNING id`;
    if (!updated.length) throw new Error('额度已发生变化，请刷新后重试');
    await db`INSERT INTO leave_quota_deductions
      (leave_id, rule_id, value_field, amount, status)
      VALUES (${leave.id}, ${rule.id}, ${column}, ${amount}, 'deducted')`;
    remaining = leaveRound(remaining - amount);
  }
  if (remaining > 1e-9) throw new Error('假期额度不足');
}

async function refundLeaveQuotaDeductions(leaveId, reason) {
  const rows = await sql`SELECT * FROM leave_quota_deductions
    WHERE leave_id = ${leaveId} AND status = 'deducted' ORDER BY created_at`;
  if (!rows.length) return;
  await sql.begin(async (tx) => {
    for (const row of rows) {
      await tx`UPDATE leave_quota_rules
        SET ${tx(row.value_field)} = COALESCE(${tx(row.value_field)}, 0) + ${Number(row.amount)},
          updated_at = now()
        WHERE id = ${row.rule_id}`;
      await tx`UPDATE leave_quota_deductions
        SET status = 'refunded', refunded_at = now(), refund_reason = ${reason}
        WHERE id = ${row.id} AND status = 'deducted'`;
    }
  });
}

function leaveRuleDue(rule, today, config = null) {
  if (config?.grant_enabled === false) return false;
  const grantMonth = Number(config?.grant_month || rule.grant_month || 1);
  const grantDay = Number(config?.grant_day || rule.grant_day || 1);
  const grantDate = leaveGrantDateOfYear(Number(today.slice(0, 4)), grantMonth, grantDay);
  if (grantDate > today) return false;
  const grantYear = Number(grantDate.slice(0, 4));
  const plannedNext = rule.next_year != null && Number(rule.next_year) === grantYear && rule.next_year_days != null;
  const annual = Number(plannedNext ? rule.next_year_days : rule.annual_days || 0);
  if (annual <= 0) return false;
  const deadline = leaveToDateOnly(rule.disable_date);
  if (deadline && today > deadline) return false;
  const lastGrant = leaveToDateOnly(rule.last_grant_date);
  return !lastGrant || lastGrant < grantDate;
}

function leaveResetRuleDue(cfg, today) {
  const latest = leaveLatestResetDateOf(today, cfg.reset_month, cfg.reset_day);
  const last = leaveToDateOnly(cfg.last_reset_date);
  return !last || last < latest;
}

let leaveQuotaRunLock = false;

async function runLeaveQuotaAutomation({ trigger = 'manual', onlyIfDue = false, date = '' } = {}) {
  if (leaveQuotaRunLock) throw new Error('假期额度任务正在执行，请稍后再试');
  leaveQuotaRunLock = true;
  try {
    const today = date ? normalizeHireDate(date) : cnParts().date;
    if (!today) throw new Error('执行日期格式无效');
    const [rules, resetConfigs] = await Promise.all([
      sql`SELECT r.*, u.full_name, u.username, lt.name AS leave_type_name, lt.code AS leave_type_code
        FROM leave_quota_rules r
        JOIN oa_users u ON u.id = r.user_id
        JOIN leave_types lt ON lt.id = r.leave_type_id
        ORDER BY u.full_name, lt.sort_order, r.created_at`,
      sql`SELECT rr.*, lt.name AS leave_type_name, lt.code AS leave_type_code
        FROM leave_quota_reset_rules rr
        JOIN leave_types lt ON lt.id = rr.leave_type_id ORDER BY lt.sort_order`,
    ]);
    const configByType = Object.fromEntries(resetConfigs.map((cfg) => [cfg.leave_type_id, cfg]));
    if (onlyIfDue && !rules.some((r) => leaveRuleDue(r, today, configByType[r.leave_type_id]))
      && !resetConfigs.filter((c) => c.enabled !== false).some((c) => leaveResetRuleDue(c, today))) {
      return { skipped: true, checked: rules.length, grants: 0, resets: 0, errors: 0, status: 'skipped' };
    }
    const runRows = await sql`INSERT INTO leave_quota_runs
      (trigger_type, target_date, checked_count, status)
      VALUES (${trigger}, ${today}, ${rules.length}, 'running') RETURNING *`;
    const run = runRows[0];
    let grants = 0;
    let resets = 0;
    let errors = 0;
    for (const rule of rules) {
      try {
        const r = await processLeaveQuotaRule(rule, today, run.id, configByType[rule.leave_type_id] || null);
        if (r.grant) grants += 1;
      } catch (err) {
        errors += 1;
        await insertLeaveQuotaLog(run.id, rule, 'error', today, 0,
          rule.carry_days, rule.carry_days, rule.current_days, rule.current_days,
          'failed', String(err?.message || err)).catch(() => {});
      }
    }
    const resetResult = await processLeaveQuotaResets(today, run.id);
    resets = resetResult.resets;
    errors += resetResult.errors;
    const status = errors ? 'partial' : 'success';
    await sql`UPDATE leave_quota_runs SET grant_count = ${grants}, reset_count = ${resets},
      error_count = ${errors}, status = ${status}, message = ${`检查 ${rules.length} 条，发放 ${grants} 条，清零 ${resets} 条，异常 ${errors} 条`}
      WHERE id = ${run.id}`;
    return { run_id: run.id, checked: rules.length, grants, resets, errors, status, target_date: today };
  } finally {
    leaveQuotaRunLock = false;
  }
}

async function leaveVisibleUserIds(user) {
  const groups = await sql`SELECT g.id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id
    WHERE m.user_id = ${user.id} AND g.name NOT IN ('全体', '全部')`;
  const ids = new Set([user.id]);
  if (groups.length) {
    const members = await sql`SELECT DISTINCT user_id FROM user_group_members
      WHERE group_id IN ${sql(groups.map((g) => g.id))}`;
    members.forEach((m) => ids.add(m.user_id));
  }
  return [...ids];
}

function leaveQuotaRuleOut(row, today) {
  const disable = leaveToDateOnly(row.disable_date);
  const carry = leaveRound(row.carry_days);
  const current = leaveRound(row.current_days);
  const total = leaveRound(carry + current);
  return {
    ...row,
    disable_date: disable,
    last_reset_date: leaveToDateOnly(row.last_reset_date),
    last_grant_date: leaveToDateOnly(row.last_grant_date),
    grant_month: Number(row.grant_month || 1),
    grant_day: Number(row.grant_day || 1),
    annual_days: leaveRound(row.annual_days),
    next_year: row.next_year == null ? null : Number(row.next_year),
    next_year_days: row.next_year_days == null ? null : leaveRound(row.next_year_days),
    carry_days: carry,
    current_days: current,
    total_days: total,
    grant_label: `${Number(row.grant_month || 1)} 月 ${Number(row.grant_day || 1)} 日`,
    status: disable && disable < today ? 'expired' : 'active',
  };
}

app.get('/api/leave/types', auth, perm('leave'), wrap(async (req, res) => {
  res.json({ data: await sql`SELECT * FROM leave_types ORDER BY sort_order, created_at` });
}));
app.get('/api/leave/quota', auth, perm('leave'), wrap(async (req, res) => {
  const today = cnParts().date;
  const year = Number(today.slice(0, 4));
  const [types, rules, usedRows] = await Promise.all([
    sql`SELECT * FROM leave_types ORDER BY sort_order, created_at`,
    sql`SELECT * FROM leave_quota_rules WHERE user_id = ${req.user.id}`,
    sql`SELECT leave_type_id,
        coalesce(sum(days) FILTER (WHERE status = 'approved'), 0)::numeric AS used_total,
        coalesce(sum(days) FILTER (WHERE status = 'approved' AND extract(year from start_date) = ${year}), 0)::numeric AS used_year
      FROM leave_requests WHERE user_id = ${req.user.id} GROUP BY leave_type_id`,
  ]);
  const ruleMap = Object.fromEntries(rules.map((r) => [r.leave_type_id, r]));
  const usedMap = Object.fromEntries(usedRows.map((u) => [u.leave_type_id, u]));
  res.json({ data: types.map((t) => {
    const rule = ruleMap[t.id];
    const used = usedMap[t.id] || {};
    const disable = rule ? leaveToDateOnly(rule.disable_date) : null;
    let hasQuota = false;
    let quotaMode = 'none';
    let allocated = 0;
    let usedDays = Number(used.used_year || 0);
    let remaining = null;
    if (rule) {
      hasQuota = true;
      quotaMode = 'rule';
      allocated = leaveQuotaTotal(rule);
      remaining = allocated;
    } else if (['annual', 'childcare'].includes(t.code)) {
      hasQuota = false;
      quotaMode = 'none';
      allocated = 0;
      usedDays = Number(used.used_year || 0);
      remaining = 0;
    }
    return {
      ...t,
      has_quota: hasQuota,
      quota_mode: quotaMode,
      allocated_days: leaveRound(allocated),
      used: leaveRound(usedDays),
      remaining: remaining == null ? null : leaveRound(remaining),
      rule_id: rule?.id || null,
      rule_carry_days: rule ? leaveRound(rule.carry_days) : null,
      rule_current_days: rule ? leaveRound(rule.current_days) : null,
      rule_total_days: rule ? leaveQuotaTotal(rule) : null,
      rule_last_grant_date: rule ? leaveToDateOnly(rule.last_grant_date) : null,
      rule_disable_date: disable,
      rule_expired: Boolean(disable && disable < today),
      rule_grant_month: rule ? Number(rule.grant_month || 1) : null,
      rule_grant_day: rule ? Number(rule.grant_day || 1) : null,
    };
  }) });
}));

// 假期额度规则：按账号 + 假期类型维护
app.get('/api/leave/quota-rules', auth, perm('leave'), wrap(async (req, res) => {
  const today = cnParts().date;
  const admin = can(req.user, 'account_admin');
  const [types, users] = await Promise.all([
    sql`SELECT * FROM leave_types WHERE code IN ('annual', 'childcare') ORDER BY sort_order, created_at`,
    admin
      ? sql`SELECT id, full_name, username, role, status, created_at FROM oa_users WHERE status = 'active' ORDER BY created_at DESC`
      : sql`SELECT id, full_name, username, role, status, created_at FROM oa_users WHERE id = ${req.user.id}`,
  ]);
  if (!types.length || !users.length) return res.json({ data: [], can_manage: admin });
  const rules = await sql`SELECT r.*, u.full_name, u.username, u.role, u.created_at AS user_created_at,
      lt.name AS leave_type_name, lt.code AS leave_type_code, lt.sort_order
    FROM leave_quota_rules r JOIN oa_users u ON u.id = r.user_id
    JOIN leave_types lt ON lt.id = r.leave_type_id
    WHERE r.user_id IN ${sql(users.map((u) => u.id))}
      AND r.leave_type_id IN ${sql(types.map((t) => t.id))}`;
  const ruleMap = Object.fromEntries(rules.map((r) => [`${r.user_id}:${r.leave_type_id}`, r]));
  const assignedUsers = new Set(rules.map((r) => r.user_id));
  const rows = [];
  for (const user of users) {
    for (const type of types) {
      const rule = ruleMap[`${user.id}:${type.id}`];
      const base = rule || {
        id: null, user_id: user.id, full_name: user.full_name, username: user.username,
        role: user.role, user_created_at: user.created_at,
        leave_type_id: type.id, leave_type_name: type.name, leave_type_code: type.code,
        sort_order: type.sort_order, annual_days: 0, grant_month: 1, grant_day: 1,
        carry_days: 0, current_days: 0, last_grant_date: null, disable_date: null, created_at: null,
      };
      rows.push({
        ...leaveQuotaRuleOut(base, today),
        has_rule: Boolean(rule),
        unassigned: !rule,
        new_account: !assignedUsers.has(user.id),
      });
    }
  }
  rows.sort((a, b) => {
    if (a.new_account !== b.new_account) return a.new_account ? -1 : 1;
    if (a.unassigned !== b.unassigned) return a.unassigned ? -1 : 1;
    return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'zh')
      || Number(a.sort_order || 0) - Number(b.sort_order || 0);
  });
  res.json({ data: rows, can_manage: admin });
}));

app.post('/api/leave/quota-rules', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以新增假期额度记录' });
  const body = req.body || {};
  const target = body.user_id
    ? (await sql`SELECT id, status, role, full_name FROM oa_users WHERE id = ${body.user_id}`)[0]
    : (await sql`SELECT id, status, role, full_name FROM oa_users WHERE username = ${String(body.username || '').trim()}`)[0];
  if (!target || target.status !== 'active') return res.status(400).json({ error: '账号不存在或已停用' });
  const type = (await sql`SELECT id, name FROM leave_types WHERE id = ${body.leave_type_id}`)[0];
  if (!type) return res.status(400).json({ error: '假期类型不存在' });
  const grantMonth = Number(body.grant_month || 1);
  const grantDay = Number(body.grant_day || 1);
  const annualDays = Number(body.annual_days);
  if (!Number.isInteger(annualDays) || annualDays < 0) return res.status(400).json({ error: '每年发放额必须是非负整数' });
  const scheduleError = leaveScheduleError(grantMonth, grantDay);
  if (scheduleError) return res.status(400).json({ error: scheduleError });
  const disableDate = body.disable_date ? normalizeHireDate(body.disable_date) : null;
  if (body.disable_date && !disableDate) return res.status(400).json({ error: '截止日期格式无效' });
  const exists = await sql`SELECT 1 FROM leave_quota_rules WHERE user_id = ${target.id} AND leave_type_id = ${type.id}`;
  if (exists.length) return res.status(400).json({ error: '该账号与假期类型已存在额度记录，请直接编辑' });
  const today = cnParts().date;
  const rows = await sql`INSERT INTO leave_quota_rules
    (user_id, leave_type_id, disable_date, reset_month, grant_month, grant_day, annual_days,
     last_reset_date, last_grant_date, carry_days, current_days, created_by, updated_at)
    VALUES (${target.id}, ${type.id}, ${disableDate}, null, ${grantMonth}, ${grantDay}, ${leaveRound(annualDays)},
      null, null, 0, 0, ${req.user.id}, now())
    RETURNING *`;
  await runLeaveQuotaAutomation({ trigger: 'manual', date: today }).catch(() => {});
  const row = (await sql`SELECT r.*, u.full_name, u.username, u.role, u.created_at AS user_created_at,
      lt.name AS leave_type_name, lt.code AS leave_type_code, lt.sort_order
    FROM leave_quota_rules r JOIN oa_users u ON u.id = r.user_id
    JOIN leave_types lt ON lt.id = r.leave_type_id WHERE r.id = ${rows[0].id}`)[0];
  res.status(201).json({ data: leaveQuotaRuleOut(row, today) });
}));

app.put('/api/leave/quota-rules/:id', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以修改假期额度记录' });
  const existing = (await sql`SELECT * FROM leave_quota_rules WHERE id = ${req.params.id}`)[0];
  if (!existing) return res.status(404).json({ error: '额度记录不存在' });
  const body = req.body || {};
  const grantMonth = body.grant_month === undefined ? Number(existing.grant_month) : Number(body.grant_month);
  const grantDay = body.grant_day === undefined ? Number(existing.grant_day) : Number(body.grant_day);
  const annualDays = body.annual_days === undefined ? Number(existing.annual_days) : Number(body.annual_days);
  if (!Number.isInteger(annualDays) || annualDays < 0) return res.status(400).json({ error: '每年发放额必须是非负整数' });
  const scheduleError = leaveScheduleError(grantMonth, grantDay);
  if (scheduleError) return res.status(400).json({ error: scheduleError });
  let disableDate = existing.disable_date;
  if (body.disable_date !== undefined) {
    disableDate = body.disable_date ? normalizeHireDate(body.disable_date) : null;
    if (body.disable_date && !disableDate) return res.status(400).json({ error: '截止日期格式无效' });
  }
  const today = cnParts().date;
  await sql`UPDATE leave_quota_rules SET disable_date = ${disableDate}, reset_month = null,
    grant_month = ${grantMonth}, grant_day = ${grantDay}, annual_days = ${leaveRound(annualDays)},
    updated_at = now() WHERE id = ${req.params.id}`;
  await runLeaveQuotaAutomation({ trigger: 'manual', date: today }).catch(() => {});
  const row = (await sql`SELECT r.*, u.full_name, u.username, u.role, u.created_at AS user_created_at,
      lt.name AS leave_type_name, lt.code AS leave_type_code, lt.sort_order
    FROM leave_quota_rules r JOIN oa_users u ON u.id = r.user_id
    JOIN leave_types lt ON lt.id = r.leave_type_id WHERE r.id = ${req.params.id}`)[0];
  res.json({ data: leaveQuotaRuleOut(row, today) });
}));

app.delete('/api/leave/quota-rules/:id', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以删除假期额度记录' });
  const rows = await sql`DELETE FROM leave_quota_rules WHERE id = ${req.params.id} RETURNING id`;
  if (!rows.length) return res.status(404).json({ error: '额度记录不存在' });
  res.json({ ok: true });
}));

function leaveLedgerSlot(rule) {
  if (!rule) {
    return {
      rule_id: null, carry_days: 0, current_days: 0, annual_days: 0,
      next_year: null, next_year_days: null,
    };
  }
  return {
    rule_id: rule.id,
    carry_days: leaveRound(rule.carry_days),
    current_days: leaveRound(rule.current_days),
    annual_days: leaveRound(rule.annual_days),
    next_year: rule.next_year == null ? null : Number(rule.next_year),
    next_year_days: rule.next_year_days == null ? null : leaveRound(rule.next_year_days),
  };
}

// 假期额度台账：每人一行，年假 / 育儿假两列，余额按“上期结转+本期额度”展示
app.get('/api/leave/quota-ledger', auth, perm('leave'), wrap(async (req, res) => {
  const admin = can(req.user, 'account_admin');
  const [types, users] = await Promise.all([
    sql`SELECT * FROM leave_types WHERE code IN ('annual', 'childcare') ORDER BY sort_order, created_at`,
    admin
      ? sql`SELECT id, full_name, username, role, status, created_at FROM oa_users WHERE status = 'active' ORDER BY created_at DESC`
      : sql`SELECT id, full_name, username, role, status, created_at FROM oa_users WHERE id = ${req.user.id}`,
  ]);
  if (!types.length || !users.length) return res.json({ data: [], can_manage: admin });
  const rules = await sql`SELECT r.* FROM leave_quota_rules r
    WHERE r.user_id IN ${sql(users.map((u) => u.id))}
      AND r.leave_type_id IN ${sql(types.map((t) => t.id))}`;
  const ruleMap = Object.fromEntries(rules.map((r) => [`${r.user_id}:${r.leave_type_id}`, r]));
  const typeByCode = Object.fromEntries(types.map((t) => [t.code, t]));
  const rows = users.map((user) => {
    const annualRule = typeByCode.annual ? ruleMap[`${user.id}:${typeByCode.annual.id}`] : null;
    const childcareRule = typeByCode.childcare ? ruleMap[`${user.id}:${typeByCode.childcare.id}`] : null;
    return {
      user_id: user.id,
      full_name: user.full_name,
      username: user.username,
      role: user.role,
      user_created_at: user.created_at,
      new_account: !annualRule && !childcareRule,
      unassigned: !annualRule && !childcareRule,
      annual: leaveLedgerSlot(annualRule),
      childcare: leaveLedgerSlot(childcareRule),
    };
  });
  res.json({ data: rows, can_manage: admin });
}));

app.put('/api/leave/quota-ledger/:userId', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以修改假期额度' });
  const user = (await sql`SELECT id, status FROM oa_users WHERE id = ${req.params.userId}`)[0];
  if (!user || user.status !== 'active') return res.status(400).json({ error: '账号不存在或已停用' });
  const types = await sql`SELECT * FROM leave_types WHERE code IN ('annual', 'childcare') ORDER BY sort_order`;
  const typeByCode = Object.fromEntries(types.map((t) => [t.code, t]));
  const nextYear = Number(cnParts().date.slice(0, 4)) + 1;
  const configs = await sql`SELECT * FROM leave_quota_reset_rules`;
  const configByType = Object.fromEntries(configs.map((c) => [c.leave_type_id, c]));
  const body = req.body || {};
  for (const code of ['annual', 'childcare']) {
    const type = typeByCode[code];
    const input = body[code];
    if (!type || !input) continue;
    const carry = Number(input.carry_days ?? 0);
    const current = Number(input.current_days ?? 0);
    if (!Number.isFinite(carry) || carry < 0 || !Number.isFinite(current) || current < 0) {
      return res.status(400).json({ error: `${type.name}的结转额度和本期额度必须是非负数字` });
    }
    const rawNext = input.next_year_days;
    const hasNext = rawNext !== '' && rawNext != null;
    const nextDays = hasNext ? Number(rawNext) : null;
    if (hasNext && (!Number.isInteger(nextDays) || nextDays < 0)) {
      return res.status(400).json({ error: `${type.name}下年发放额度必须是整数` });
    }
    const existing = (await sql`SELECT * FROM leave_quota_rules
      WHERE user_id = ${user.id} AND leave_type_id = ${type.id}`)[0];
    if (existing) {
      await sql`UPDATE leave_quota_rules
        SET carry_days = ${leaveRound(carry)}, current_days = ${leaveRound(current)},
          next_year = ${hasNext ? nextYear : null}, next_year_days = ${hasNext ? nextDays : null},
          updated_at = now()
        WHERE id = ${existing.id}`;
    } else if (carry > 0 || current > 0 || hasNext) {
      const cfg = configByType[type.id];
      const grantMonth = Number(cfg?.grant_month || 1);
      const grantDay = Number(cfg?.grant_day || 1);
      await sql`INSERT INTO leave_quota_rules
        (user_id, leave_type_id, disable_date, grant_month, grant_day, annual_days,
         next_year, next_year_days, last_reset_date, last_grant_date, carry_days, current_days, created_by, updated_at)
        VALUES (${user.id}, ${type.id}, null, ${grantMonth}, ${grantDay}, 0,
          ${hasNext ? nextYear : null}, ${hasNext ? nextDays : null}, null, null,
          ${leaveRound(carry)}, ${leaveRound(current)}, ${req.user.id}, now())`;
    }
  }
  res.json({ ok: true });
}));

// 假期规则设置：两类假期的发放日期与上期结转清零日期
app.get('/api/leave/quota/settings', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以查看假期规则' });
  const rows = await sql`SELECT lt.id AS leave_type_id, lt.name AS leave_type_name, lt.code AS leave_type_code,
      coalesce(rr.grant_month, 1) AS grant_month, coalesce(rr.grant_day, 1) AS grant_day,
      coalesce(rr.reset_month, 3) AS reset_month, coalesce(rr.reset_day, 31) AS reset_day,
      coalesce(rr.grant_enabled, true) AS grant_enabled, coalesce(rr.enabled, true) AS enabled,
      rr.last_reset_date
    FROM leave_types lt LEFT JOIN leave_quota_reset_rules rr ON rr.leave_type_id = lt.id
    WHERE lt.code IN ('annual', 'childcare') ORDER BY lt.sort_order, lt.created_at`;
  res.json({ data: rows.map((r) => ({ ...r, last_reset_date: leaveToDateOnly(r.last_reset_date) })) });
}));

app.put('/api/leave/quota/settings', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以修改假期规则' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ error: '请至少设置一个假期的规则' });
  for (const row of rows) {
    const type = (await sql`SELECT id FROM leave_types WHERE id = ${row.leave_type_id}
      AND code IN ('annual', 'childcare')`)[0];
    if (!type) continue;
    const grantMonth = Number(row.grant_month);
    const grantDay = Number(row.grant_day);
    const resetMonth = Number(row.reset_month);
    const resetDay = Number(row.reset_day);
    for (const [label, month, day] of [['发放', grantMonth, grantDay], ['清零', resetMonth, resetDay]]) {
      if (!Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ error: `${label}月份必须在 1—12 月之间` });
      if (!Number.isInteger(day) || day < 1 || day > leaveDaysInMonth(2024, month)) {
        return res.status(400).json({ error: `${month} 月没有 ${day} 日，请检查${label}日期` });
      }
    }
    await sql`INSERT INTO leave_quota_reset_rules
      (leave_type_id, grant_month, grant_day, grant_enabled, reset_month, reset_day, enabled, updated_at)
      VALUES (${type.id}, ${grantMonth}, ${grantDay}, true, ${resetMonth}, ${resetDay}, true, now())
      ON CONFLICT (leave_type_id) DO UPDATE SET grant_month = EXCLUDED.grant_month,
        grant_day = EXCLUDED.grant_day, grant_enabled = true,
        reset_month = EXCLUDED.reset_month, reset_day = EXCLUDED.reset_day,
        enabled = true, updated_at = now()`;
  }
  res.json({ ok: true });
}));

// 发放程序：按假期类别维护每个人每年的发放额、发放日与截止日
app.get('/api/leave/quota/grant-program', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以查看发放程序' });
  const type = (await sql`SELECT * FROM leave_types WHERE id = ${req.query.leave_type_id || null} AND code IN ('annual', 'childcare')`)[0];
  if (!type) return res.status(400).json({ error: '假期类别不存在' });
  const [users, rules] = await Promise.all([
    sql`SELECT id, full_name, username, status, created_at FROM oa_users WHERE status = 'active' ORDER BY created_at DESC`,
    sql`SELECT * FROM leave_quota_rules WHERE leave_type_id = ${type.id}`,
  ]);
  const ruleMap = Object.fromEntries(rules.map((r) => [r.user_id, r]));
  res.json({ data: {
    leave_type: type,
    rows: users.map((u) => {
      const rule = ruleMap[u.id];
      return {
        user_id: u.id, full_name: u.full_name, username: u.username, created_at: u.created_at,
        has_rule: Boolean(rule),
        annual_days: rule ? leaveRound(rule.annual_days) : 0,
        grant_month: rule ? Number(rule.grant_month || 1) : 1,
        grant_day: rule ? Number(rule.grant_day || 1) : 1,
        disable_date: rule ? leaveToDateOnly(rule.disable_date) : null,
        carry_days: rule ? leaveRound(rule.carry_days) : 0,
        current_days: rule ? leaveRound(rule.current_days) : 0,
        total_days: rule ? leaveQuotaTotal(rule) : 0,
      };
    }),
  } });
}));

app.put('/api/leave/quota/grant-program', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以修改发放程序' });
  const body = req.body || {};
  const type = (await sql`SELECT * FROM leave_types WHERE id = ${body.leave_type_id} AND code IN ('annual', 'childcare')`)[0];
  if (!type) return res.status(400).json({ error: '假期类别不存在' });
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) return res.status(400).json({ error: '请至少设置一个人的发放额度' });
  const users = await sql`SELECT id, status FROM oa_users WHERE status = 'active'`;
  const activeIds = new Set(users.map((u) => u.id));
  const existingRows = await sql`SELECT * FROM leave_quota_rules WHERE leave_type_id = ${type.id}`;
  const existingMap = Object.fromEntries(existingRows.map((r) => [r.user_id, r]));
  let saved = 0;
  for (const row of rows) {
    const userId = row.user_id;
    if (!activeIds.has(userId)) continue;
    const annual = Number(row.annual_days);
    if (!Number.isInteger(annual) || annual < 0) return res.status(400).json({ error: '发放额度必须是非负整数' });
    const month = Number(row.grant_month || 1);
    const day = Number(row.grant_day || 1);
    const scheduleError = leaveScheduleError(month, day);
    if (scheduleError) return res.status(400).json({ error: scheduleError });
    const disableDate = row.disable_date ? normalizeHireDate(row.disable_date) : null;
    if (row.disable_date && !disableDate) return res.status(400).json({ error: '截止日期格式无效' });
    const existing = existingMap[userId];
    if (existing) {
      await sql`UPDATE leave_quota_rules SET annual_days = ${leaveRound(annual)}, grant_month = ${month},
        grant_day = ${day}, disable_date = ${disableDate}, reset_month = null, updated_at = now()
        WHERE id = ${existing.id}`;
      saved += 1;
    } else if (annual > 0) {
      await sql`INSERT INTO leave_quota_rules
        (user_id, leave_type_id, disable_date, grant_month, grant_day, annual_days,
         last_reset_date, last_grant_date, carry_days, current_days, created_by, updated_at)
        VALUES (${userId}, ${type.id}, ${disableDate}, ${month}, ${day}, ${leaveRound(annual)},
          null, null, 0, 0, ${req.user.id}, now())`;
      saved += 1;
    }
  }
  let run = null;
  let runError = '';
  try { run = await runLeaveQuotaAutomation({ trigger: 'manual' }); } catch (e) { runError = e.message; }
  res.json({ data: { saved, run, run_error: runError } });
}));

// 清算程序：按假期类别设置清零日期，只清上期结转
app.get('/api/leave/quota/reset-rules', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以查看清算程序' });
  const rows = await sql`SELECT lt.id AS leave_type_id, lt.name AS leave_type_name, lt.code AS leave_type_code,
      coalesce(rr.reset_month, 3) AS reset_month, coalesce(rr.reset_day, 31) AS reset_day,
      coalesce(rr.enabled, true) AS enabled, rr.last_reset_date
    FROM leave_types lt LEFT JOIN leave_quota_reset_rules rr ON rr.leave_type_id = lt.id
    WHERE lt.code IN ('annual', 'childcare') ORDER BY lt.sort_order, lt.created_at`;
  res.json({ data: rows.map((r) => ({ ...r, last_reset_date: leaveToDateOnly(r.last_reset_date) })) });
}));

app.put('/api/leave/quota/reset-rules', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以修改清算程序' });
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (!rows.length) return res.status(400).json({ error: '请至少设置一个假期的清零日期' });
  for (const row of rows) {
    const type = (await sql`SELECT id FROM leave_types WHERE id = ${row.leave_type_id} AND code IN ('annual', 'childcare')`)[0];
    if (!type) continue;
    const month = Number(row.reset_month);
    const day = Number(row.reset_day);
    if (!Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ error: '清零月份必须在 1—12 月之间' });
    if (!Number.isInteger(day) || day < 1 || day > leaveDaysInMonth(2024, month)) {
      return res.status(400).json({ error: `${month} 月没有 ${day} 日，请检查清零日期` });
    }
    await sql`INSERT INTO leave_quota_reset_rules (leave_type_id, reset_month, reset_day, enabled, updated_at)
      VALUES (${type.id}, ${month}, ${day}, ${row.enabled !== false}, now())
      ON CONFLICT (leave_type_id) DO UPDATE SET reset_month = EXCLUDED.reset_month,
        reset_day = EXCLUDED.reset_day, enabled = EXCLUDED.enabled, updated_at = now()`;
  }
  let run = null;
  let runError = '';
  try { run = await runLeaveQuotaAutomation({ trigger: 'manual' }); } catch (e) { runError = e.message; }
  res.json({ data: { saved: rows.length, run, run_error: runError } });
}));

// 手动执行一次发放 / 清零，并返回逐条日志用于校验
app.post('/api/leave/quota-rules/run', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以执行额度发放/清零' });
  const result = await runLeaveQuotaAutomation({ trigger: 'manual', date: req.body?.date || '' });
  const logs = result.run_id
    ? await sql`SELECT l.*, u.full_name, lt.name AS leave_type_name FROM leave_quota_logs l
        LEFT JOIN oa_users u ON u.id = l.user_id LEFT JOIN leave_types lt ON lt.id = l.leave_type_id
        WHERE l.run_id = ${result.run_id} ORDER BY l.created_at`
    : [];
  res.json({ data: { ...result, logs: logs.map((l) => ({ ...l, action_date: leaveToDateOnly(l.action_date) })) } });
}));

app.get('/api/leave/quota-runs', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以查看执行记录' });
  const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
  const rows = await sql`SELECT * FROM leave_quota_runs ORDER BY run_at DESC LIMIT ${limit}`;
  res.json({ data: rows.map((r) => ({ ...r, target_date: leaveToDateOnly(r.target_date) })) });
}));

app.get('/api/leave/quota-runs/:id/logs', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以查看执行记录' });
  const run = (await sql`SELECT * FROM leave_quota_runs WHERE id = ${req.params.id}`)[0];
  if (!run) return res.status(404).json({ error: '执行记录不存在' });
  const logs = await sql`SELECT l.*, u.full_name, lt.name AS leave_type_name FROM leave_quota_logs l
    LEFT JOIN oa_users u ON u.id = l.user_id LEFT JOIN leave_types lt ON lt.id = l.leave_type_id
    WHERE l.run_id = ${run.id} ORDER BY l.created_at`;
  res.json({ data: { ...run, target_date: leaveToDateOnly(run.target_date), logs: logs.map((l) => ({ ...l, action_date: leaveToDateOnly(l.action_date) })) } });
}));

// 育儿假年度额度：由行政人事经理按人分配（保留旧入口，新额度规则优先）
app.get('/api/leave/allocations', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以分配育儿假额度' });
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = await sql`SELECT u.id AS user_id, u.full_name, u.username, u.role,
      lt.id AS leave_type_id, lt.default_days,
      coalesce(la.days, 0)::numeric AS days
    FROM oa_users u
    JOIN leave_types lt ON lt.code = 'childcare'
    LEFT JOIN leave_allocations la ON la.user_id = u.id AND la.leave_type_id = lt.id AND la.year = ${year}
    WHERE u.status = 'active'
    ORDER BY u.role, u.full_name`;
  res.json({ data: rows.map((r) => ({ ...r, year, days: Number(r.days || 0) })) });
}));
app.post('/api/leave/allocations', auth, perm('leave'), wrap(async (req, res) => {
  if (!can(req.user, 'account_admin')) return res.status(403).json({ error: '只有行政人事经理可以分配育儿假额度' });
  const { user_id, days, year } = req.body || {};
  const y = Number(year) || new Date().getFullYear();
  const d = Number(days);
  if (!user_id || !(d >= 0)) return res.status(400).json({ error: '账号与分配天数必填，天数不能为负' });
  const target = (await sql`SELECT id, status FROM oa_users WHERE id = ${user_id}`)[0];
  if (!target || target.status !== 'active') return res.status(400).json({ error: '只能给在用账号分配额度' });
  const type = (await sql`SELECT id FROM leave_types WHERE code = 'childcare'`)[0];
  if (!type) return res.status(400).json({ error: '育儿假类型不存在' });
  const rows = await sql`INSERT INTO leave_allocations (user_id, leave_type_id, year, days, updated_by, updated_at)
    VALUES (${user_id}, ${type.id}, ${y}, ${d}, ${req.user.id}, now())
    ON CONFLICT (user_id, leave_type_id, year)
    DO UPDATE SET days = EXCLUDED.days, updated_by = EXCLUDED.updated_by, updated_at = now()
    RETURNING *`;
  res.json({ data: rows[0] });
}));
app.get('/api/leave/flow-preview', auth, perm('leave'), wrap(async (req, res) => {
  const flowId = String(req.query.flow_id || '').trim();
  const leaveTypeId = String(req.query.leave_type_id || '').trim();
  const type = leaveTypeId ? (await sql`SELECT id, name, code FROM leave_types WHERE id = ${leaveTypeId}`)[0] : null;
  const cfg = await getActiveFlow('leave', flowId || null, req.user.id, type ? type.code : '');
  if (!cfg || !cfg.steps.length) {
    return res.json({
      data: {
        configured: false,
        flow: null,
        steps: [],
        message: '请选择已配置的请假审批流，或联系管理员在「审批流设置」中配置',
      },
    });
  }
  const expanded = await expandStepsByRoleApprovers(cfg.steps, req.user.id);
  const previewSteps = mergePreviewSteps(cfg.steps, expanded);
  res.json({
    data: {
      configured: true,
      flow: { id: cfg.flow.id, name: cfg.flow.name },
      steps: previewSteps.map((s, i) => ({
        order: i + 1,
        name: s.step_name || `第 ${i + 1} 级审批`,
        approver_role: s.approver_role,
        approver_user_id: s.approver_user_id,
        approver_display: s.approver_user_id ? (s.approver_name || '指定审批人') : (ROLE_LABELS[s.approver_role] || '待认领'),
        requires_attachment: Boolean(s.requires_attachment),
        requires_remark: Boolean(s.requires_remark),
      })),
    },
  });
}));

app.post('/api/leave/requests', auth, perm('leave'), wrap(async (req, res) => {
  const { leave_type_id, start_date, end_date, days, reason, attachments, period_start, period_end, flow_id, form_data } = req.body || {};
  if (!flow_id) return res.status(400).json({ error: '请选择请假审批流' });
  if (!leave_type_id) return res.status(400).json({ error: '请选择假期类型' });
  const type = (await sql`SELECT id, name, code, requires_proof, manual_quota, default_days FROM leave_types WHERE id = ${leave_type_id}`)[0];
  if (!type) return res.status(400).json({ error: '假期类型不存在' });
  const cfg = await getActiveFlow('leave', flow_id, req.user.id, type.code);
  if (!cfg) return res.status(400).json({ error: '当前假期类型不适用该审批流，请重新选择流程' });
  const fields = Array.isArray(cfg.flow.form_fields) ? cfg.flow.form_fields : [];
  const validated = validateSealFormData(cfg.flow, form_data);
  if (validated.error) return res.status(400).json({ error: validated.error });
  const data = validated.data;
  const range = leaveRangeFromForm(fields, data);
  let startDate = range ? range.start_date : String(start_date || '').slice(0, 10);
  let endDate = range ? range.end_date : String(end_date || '').slice(0, 10);
  let periodStart = range ? range.period_start : (period_start || 'am');
  let periodEnd = range ? range.period_end : (period_end || 'pm');
  if (!startDate || !endDate) {
    return res.status(400).json({ error: '该请假流程未配置请假日期控件，请联系管理员完善审批流表单' });
  }
  const numDays = range ? leaveDaysFromRange({ start_date: startDate, end_date: endDate, period_start: periodStart, period_end: periodEnd }) : Number(days);
  if (!(numDays > 0)) return res.status(400).json({ error: '请假天数必须大于 0' });
  const reasonField = fields.find((f) => ['text', 'textarea'].includes(f.type) && /原因|事由/.test(String(f.label || '')));
  const formReason = reasonField ? sealFormValueText(reasonField, data[reasonField.id]) : '';
  const reasonText = String(formReason || reason || '').trim();
  // 以假期额度台账为准；未建立额度记录时不允许申请年假 / 育儿假
  const rule = (await sql`SELECT * FROM leave_quota_rules WHERE user_id = ${req.user.id} AND leave_type_id = ${leave_type_id}`)[0];
  if (rule) {
    const remaining = leaveQuotaTotal(rule);
    if (numDays > remaining + 1e-9) {
      return res.status(400).json({ error: `${type.name}当前总额度 ${leaveRound(remaining)} 天，本次申请 ${numDays} 天，额度不足` });
    }
  } else if (['annual', 'childcare'].includes(type.code)) {
    return res.status(400).json({ error: `${type.name}尚未分配额度，请联系行政人事经理` });
  }
  const formFiles = mergeSealAttachments([], data, fields);
  const files = fields.some((f) => f.type === 'attachment')
    ? formFiles
    : (Array.isArray(attachments) ? attachments : []);
  let rows;
  try {
    rows = await sql.begin(async (tx) => {
      const inserted = await tx`INSERT INTO leave_requests (user_id, leave_type_id, start_date, end_date, days, reason, status, attachments, period_start, period_end, flow_id, form_data, form_fields)
        VALUES (${req.user.id}, ${leave_type_id}, ${startDate}, ${endDate}, ${numDays}, ${reasonText || null}, 'pending', ${sql.json(files)}, ${periodStart}, ${periodEnd}, ${flow_id}, ${sql.json(data)}, ${sql.json(fields)}) RETURNING *`;
      await deductLeaveQuotaForRequest(tx, inserted[0]);
      return inserted;
    });
  } catch (err) {
    return res.status(409).json({ error: err.message || '假期额度扣减失败' });
  }
  const bizType = type.requires_proof ? 'leave_proof' : 'leave';
  const started = await startApproval(bizType, rows[0].id, files, req.user.id, flow_id || null, type.code);
  if (!started.ok) {
    await refundLeaveQuotaDeductions(rows[0].id, '提交失败返还').catch(() => {});
    await sql`DELETE FROM leave_requests WHERE id = ${rows[0].id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: rows[0], approval_steps: started.steps, approval_type: bizType });
}));
app.get('/api/leave/requests', auth, perm('leave'), wrap(async (req, res) => {
  const base = sql`SELECT lr.*, u.full_name, lt.name AS leave_type_name, lt.code AS leave_type_code,
      lt.requires_proof, lt.manual_quota FROM leave_requests lr
    JOIN oa_users u ON u.id = lr.user_id JOIN leave_types lt ON lt.id = lr.leave_type_id`;
  const isSuper = req.user.role === 'super_admin';
  const rows = isSuper
    ? await sql`${base} ORDER BY lr.created_at DESC`
    : await sql`${base} WHERE lr.user_id = ${req.user.id} ORDER BY lr.created_at DESC`;
  // 记录表需要展示完整审批节点与当前节点，同时带上实际审批类型供详情/撤回使用
  const data = [];
  for (const row of rows) {
    const approvalType = row.requires_proof ? 'leave_proof' : 'leave';
    const item = await buildApprovalItem(approvalType, row, req.user);
    data.push({
      ...row,
      approval_type: approvalType,
      nodes: item.nodes,
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));

// ---------------------------------------------------------------- 外出 / 居家办公
app.post('/api/outside', auth, perm('outside'), wrap(async (req, res) => {
  const b = req.body || {};
  const flowId = String(b.flow_id || '').trim();
  const hasDynamic = Boolean(flowId && b.form_data && typeof b.form_data === 'object');
  let startTime = b.start_time;
  let endTime = b.end_time;
  let reason = b.reason;
  let mode = b.mode === 'home' ? 'home' : 'outside';
  let periodStart = b.period_start || 'am';
  let periodEnd = b.period_end || 'pm';
  let files = Array.isArray(b.attachments) ? b.attachments : [];
  let formData = {};
  let fields = [];
  if (hasDynamic) {
    const flowCfg = await getActiveFlow('outside', flowId, req.user.id);
    const flow = flowCfg && flowCfg.flow;
    if (!flow) return res.status(400).json({ error: '审批流程不存在、已停用或当前账号不可用' });
    const linkageError = await validateSealLinkage(flow, b.project_id, b.fund_id);
    if (linkageError) return res.status(400).json({ error: linkageError.replace(/用印/g, '外出/居家') });
    const recordResult = await validateSealRecordLink(flow, b.link_record_id, req.user);
    if (recordResult.error) return res.status(400).json({ error: recordResult.error });
    const entityResult = await validateSealEntity(flow, b.entity_id);
    if (entityResult.error) return res.status(400).json({ error: entityResult.error });
    const fieldResult = validateSealFormData(flow, b.form_data);
    if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
    fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
    formData = { ...fieldResult.data };
    if (entityResult.entity) formData.__link_entity = { id: entityResult.entity.id, name: entityResult.entity.name, type: flow.link_entity_type };
    if (recordResult.record) formData.__link_record = { id: recordResult.record.id, type: recordResult.record_type, label: recordResult.record_label, name: balanceRecordLabel(recordResult.record_type, recordResult.record) };
    const derived = deriveOutsideFields(fields, formData);
    startTime = derived.start_time;
    endTime = derived.end_time;
    reason = derived.reason;
    mode = derived.mode;
    periodStart = derived.period_start;
    periodEnd = derived.period_end;
    files = mergeSealAttachments(files, formData, fields);
  }
  if (!startTime || !endTime || !reason) return res.status(400).json({ error: '起止时间与申请原由必填' });
  const rows = await sql`INSERT INTO outside_records
      (user_id, start_time, end_time, reason, status, attachments, mode, period_start, period_end,
       flow_id, form_data, form_fields, project_id, fund_id)
    VALUES (${req.user.id}, ${startTime}, ${endTime}, ${reason}, 'pending', ${sql.json(files)}, ${mode}, ${periodStart}, ${periodEnd},
      ${flowId || null}, ${sql.json(formData)}, ${sql.json(fields)}, ${b.project_id || null}, ${b.fund_id || null}) RETURNING *`;
  const started = await startApproval('outside', rows[0].id, files, req.user.id, flowId || null);
  if (!started.ok) {
    await sql`DELETE FROM outside_records WHERE id = ${rows[0].id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: rows[0], approval_steps: started.steps });
}));
app.get('/api/outside', auth, perm('outside'), wrap(async (req, res) => {
  const mine = req.query.mine === '1';
  const base = sql`SELECT o.*, u.full_name, af.name AS flow_name,
      p.name AS project_name, f.name AS fund_name, f.short_name AS fund_short_name
    FROM outside_records o
    JOIN oa_users u ON u.id = o.user_id
    LEFT JOIN approval_flows af ON af.id = o.flow_id
    LEFT JOIN projects p ON p.id = o.project_id
    LEFT JOIN funds f ON f.id = o.fund_id`;
  const rows = mine
    ? await sql`${base} WHERE o.user_id = ${req.user.id} ORDER BY o.created_at DESC`
    : await sql`${base} ORDER BY o.created_at DESC`;
  const data = [];
  for (const row of rows) {
    const item = await buildApprovalItem('outside', row, req.user);
    data.push({
      ...row,
      owner_id: item.owner_id,
      owner_name: item.owner_name,
      title: item.title,
      detail: item.detail,
      status_label: item.status_label,
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_decide: item.can_decide,
      can_edit: item.can_edit,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));

// ---------------------------------------------------------------- 补卡
app.get('/api/makeup', auth, perm('attendance'), wrap(async (req, res) => {
  const mine = req.query.mine === '1' || !can(req.user, 'account_admin');
  const base = sql`SELECT m.*, u.full_name, r.name AS rule_name, c.full_name AS created_by_name
    FROM makeup_requests m
    JOIN oa_users u ON u.id = m.user_id
    LEFT JOIN attendance_rules r ON r.id = m.attendance_rule_id
    LEFT JOIN oa_users c ON c.id = m.created_by`;
  res.json({ data: mine
    ? await sql`${base} WHERE m.user_id = ${req.user.id} ORDER BY m.created_at DESC`
    : await sql`${base} ORDER BY m.created_at DESC` });
}));
app.post('/api/makeup', auth, perm('attendance'), wrap(async (req, res) => {
  const { punch_date, attachments, flow_id, form_data } = req.body || {};
  let reason = req.body?.reason;
  const flowId = String(flow_id || '').trim();
  const punchType = req.body?.punch_type === 'check_in' ? 'in' : req.body?.punch_type === 'check_out' ? 'out' : req.body?.punch_type;
  if (!punch_date || !punchType) return res.status(400).json({ error: '补卡日期与打卡类型必填' });
  if (!flowId) return res.status(400).json({ error: '请选择补卡审批流程' });
  if (!['in', 'out'].includes(punchType)) return res.status(400).json({ error: '打卡类型无效' });
  const all = can(req.user, 'account_admin');
  const targetId = req.body?.user_id && req.body.user_id !== req.user.id ? req.body.user_id : req.user.id;
  if (targetId !== req.user.id && !all) return res.status(403).json({ error: '仅行政人事经理可代他人发起补卡' });
  const [target] = await sql`SELECT id, full_name, role, status FROM oa_users WHERE id = ${targetId}`;
  if (!target || target.status !== 'active') return res.status(400).json({ error: '打卡人不存在或已停用' });
  const flowCfg = await getActiveFlow('makeup', flowId, targetId);
  if (!flowCfg) return res.status(400).json({ error: '补卡审批流程不存在、已停用或当前打卡人不可用' });
  if (!flowCfg.steps.length) return res.status(400).json({ error: '补卡审批流程未配置审批节点，请在「审批流设置」中补充' });
  // 关联记录完全按流程配置校验，避免只靠前端下拉限制
  if (!flowCfg.flow.link_flow_enabled || !flowCfg.flow.link_flow_type) {
    return res.status(400).json({ error: '补卡审批流程未配置关联考勤记录，请在「审批流设置 → 补卡 → 关联记录」中配置' });
  }
  const recordCand = await sealRecordCandidates(flowCfg.flow, { id: targetId, role: target.role });
  if (recordCand.error) return res.status(400).json({ error: recordCand.error });
  const wantedType = ATT_PUNCH_OUT(punchType);
  const wantedDate = String(punch_date).slice(0, 10);
  const linked = (recordCand.records || []).find((r) => String(r.user_id) === String(targetId)
    && String(r.punch_date).slice(0, 10) === wantedDate && ATT_PUNCH_OUT(r.punch_type) === wantedType);
  if (!linked) return res.status(400).json({ error: '所选补卡记录不存在，或不符合当前审批流配置的关联记录筛选条件' });
  const fields = Array.isArray(flowCfg.flow.form_fields) ? flowCfg.flow.form_fields.filter((f) => f && f.type) : [];
  const formData = form_data && typeof form_data === 'object' && !Array.isArray(form_data) ? { ...form_data } : {};
  if (!Object.keys(formData).length && reason) {
    const legacyField = businessFormField(fields, ['textarea', 'text'], /事由|原因|说明|用途|内容/);
    if (legacyField) formData[legacyField.id] = reason;
  }
  const fieldResult = validateSealFormData(flowCfg.flow, formData);
  if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
  const finalFormData = { ...fieldResult.data };
  reason = businessFormReason(fields, finalFormData, reason);
  if (!reason) return res.status(400).json({ error: '请填写补卡原因' });
  const dup = await sql`SELECT 1 FROM makeup_requests WHERE user_id = ${targetId}
    AND punch_date = ${punch_date} AND punch_type = ${punchType} AND status IN ('pending', 'approved')`;
  if (dup.length) return res.status(409).json({ error: '该次打卡已有待处理或已通过的补卡申请' });
  const ruleTypes = punchType === 'in' ? ['check_in', 'in'] : ['check_out', 'out'];
  const [record] = await sql`SELECT id, rule_id FROM attendance_records
    WHERE user_id = ${targetId} AND punch_date = ${punch_date} AND punch_type IN ${sql(ruleTypes)}
    ORDER BY punch_time LIMIT 1`;
  const [member] = record ? [] : await sql`SELECT rule_id FROM attendance_rule_members
    WHERE user_id = ${targetId} AND punch_type IN ${sql(ruleTypes)} LIMIT 1`;
  const ruleId = record?.rule_id || member?.rule_id || null;
  const files = mergeSealAttachments(attachments, finalFormData, fields);
  const source = req.body?.source === 'attendance_ledger' ? 'attendance_ledger' : 'self';
  const rows = await sql`INSERT INTO makeup_requests
      (user_id, punch_date, punch_type, reason, status, attachments, attendance_record_id, attendance_rule_id,
       created_by, source, flow_id, form_data, form_fields)
    VALUES (${targetId}, ${punch_date}, ${punchType}, ${reason}, 'pending', ${sql.json(files)},
      ${record?.id || null}, ${ruleId}, ${req.user.id}, ${source}, ${flowId}, ${sql.json(finalFormData)},
      ${sql.json(fields)}) RETURNING *`;
  const started = await startApproval('makeup', rows[0].id, files, targetId, flowId);
  if (!started.ok) {
    await sql`DELETE FROM makeup_requests WHERE id = ${rows[0].id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: rows[0], approval_steps: started.steps });
}));

// ---------------------------------------------------------------- 出差
app.post('/api/business-trips', auth, perm('business_trip'), wrap(async (req, res) => {
  const b = req.body || {};
  const flowId = String(b.flow_id || '').trim();
  const hasDynamic = Boolean(flowId && b.form_data && typeof b.form_data === 'object');
  let startDate = b.start_date;
  let endDate = b.end_date;
  let destText = b.destination;
  let dests = Array.isArray(b.destinations) ? b.destinations.filter((d) => d && (d.city || d.province)) : [];
  let reason = b.reason;
  let periodStart = b.period_start || 'am';
  let periodEnd = b.period_end || 'pm';
  let files = Array.isArray(b.attachments) ? b.attachments : [];
  let formData = {};
  let fields = [];
  if (hasDynamic) {
    const flowCfg = await getActiveFlow('business_trip', flowId, req.user.id);
    const flow = flowCfg && flowCfg.flow;
    if (!flow) return res.status(400).json({ error: '审批流程不存在、已停用或当前账号不可用' });
    const linkageError = await validateSealLinkage(flow, b.project_id, b.fund_id);
    if (linkageError) return res.status(400).json({ error: linkageError.replace(/用印/g, '出差') });
    const recordResult = await validateSealRecordLink(flow, b.link_record_id, req.user);
    if (recordResult.error) return res.status(400).json({ error: recordResult.error });
    const entityResult = await validateSealEntity(flow, b.entity_id);
    if (entityResult.error) return res.status(400).json({ error: entityResult.error });
    const fieldResult = validateSealFormData(flow, b.form_data);
    if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
    fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
    formData = { ...fieldResult.data };
    if (entityResult.entity) formData.__link_entity = { id: entityResult.entity.id, name: entityResult.entity.name, type: flow.link_entity_type };
    if (recordResult.record) formData.__link_record = { id: recordResult.record.id, type: recordResult.record_type, label: recordResult.record_label, name: balanceRecordLabel(recordResult.record_type, recordResult.record) };
    const derived = deriveBusinessTripFields(fields, formData);
    startDate = derived.start_date;
    endDate = derived.end_date;
    destText = derived.destination;
    dests = derived.destinations;
    reason = derived.reason;
    periodStart = derived.period_start;
    periodEnd = derived.period_end;
    files = mergeSealAttachments(files, formData, fields);
  }
  if (!startDate || !endDate || !destText || !reason) return res.status(400).json({ error: '起止日期、目的地、出差原由必填' });
  const rows = await sql`INSERT INTO business_trips
      (user_id, start_date, end_date, destination, reason, status, attachments, destinations,
       period_start, period_end, flow_id, form_data, form_fields, project_id, fund_id)
    VALUES (${req.user.id}, ${startDate}, ${endDate}, ${destText}, ${reason}, 'pending', ${sql.json(files)},
      ${sql.json(dests)}, ${periodStart}, ${periodEnd}, ${flowId || null}, ${sql.json(formData)},
      ${sql.json(fields)}, ${b.project_id || null}, ${b.fund_id || null}) RETURNING *`;
  const started = await startApproval('business_trip', rows[0].id, files, req.user.id, flowId || null);
  if (!started.ok) {
    await sql`DELETE FROM business_trips WHERE id = ${rows[0].id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: rows[0], approval_steps: started.steps });
}));
app.get('/api/business-trips', auth, perm('business_trip'), wrap(async (req, res) => {
  const mine = req.query.mine === '1';
  const base = sql`SELECT t.*, u.full_name, af.name AS flow_name,
      p.name AS project_name, f.name AS fund_name, f.short_name AS fund_short_name
    FROM business_trips t
    JOIN oa_users u ON u.id = t.user_id
    LEFT JOIN approval_flows af ON af.id = t.flow_id
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN funds f ON f.id = t.fund_id`;
  const rows = mine
    ? await sql`${base} WHERE t.user_id = ${req.user.id} ORDER BY t.created_at DESC`
    : await sql`${base} ORDER BY t.created_at DESC`;
  const data = [];
  for (const row of rows) {
    const item = await buildApprovalItem('business_trip', row, req.user);
    data.push({
      ...row,
      owner_id: item.owner_id,
      owner_name: item.owner_name,
      title: item.title,
      detail: item.detail,
      status_label: item.status_label,
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_decide: item.can_decide,
      can_edit: item.can_edit,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));

// ---------------------------------------------------------------- 报销
app.get('/api/company-entities', auth, wrap(async (req, res) => {
  const all = req.query.all === '1' && can(req.user, 'account_admin');
  const rows = all
    ? await sql`SELECT * FROM company_entities ORDER BY status, name`
    : await sql`SELECT * FROM company_entities WHERE status = 'active' ORDER BY name`;
  res.json({ data: rows });
}));
app.post('/api/company-entities', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: '公司主体名称必填' });
  const rows = await sql`INSERT INTO company_entities
    (name, code, tax_no, invoice_address, invoice_phone, bank_name, bank_account, invoice_email, invoice_type, invoice_note, status)
    VALUES (${b.name}, ${b.code || null}, ${b.tax_no || null}, ${b.invoice_address || null}, ${b.invoice_phone || null},
      ${b.bank_name || null}, ${b.bank_account || null}, ${b.invoice_email || null}, ${b.invoice_type || '增值税专用发票'}, ${b.invoice_note || null}, ${b.status || 'active'})
    RETURNING *`;
  res.status(201).json({ data: rows[0] });
}));
app.patch('/api/company-entities/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const rows = await sql`UPDATE company_entities SET
    name = COALESCE(${b.name ?? null}, name),
    code = COALESCE(${b.code ?? null}, code),
    tax_no = COALESCE(${b.tax_no ?? null}, tax_no),
    invoice_address = COALESCE(${b.invoice_address ?? null}, invoice_address),
    invoice_phone = COALESCE(${b.invoice_phone ?? null}, invoice_phone),
    bank_name = COALESCE(${b.bank_name ?? null}, bank_name),
    bank_account = COALESCE(${b.bank_account ?? null}, bank_account),
    invoice_email = COALESCE(${b.invoice_email ?? null}, invoice_email),
    invoice_type = COALESCE(${b.invoice_type ?? null}, invoice_type),
    invoice_note = COALESCE(${b.invoice_note ?? null}, invoice_note),
    status = COALESCE(${b.status === 'active' || b.status === 'inactive' ? b.status : null}, status)
    WHERE id = ${req.params.id} RETURNING *`;
  if (!rows.length) return res.status(404).json({ error: '报销主体不存在' });
  res.json({ data: rows[0] });
}));
app.get('/api/expense/claims', auth, perm('expense'), wrap(async (req, res) => {
  const mine = req.query.mine === '1';
  const base = sql`SELECT c.*, u.full_name, ce.name AS entity_name, af.name AS flow_name,
      p.name AS project_name, f.name AS fund_name, f.short_name AS fund_short_name
    FROM expense_claims c
    JOIN oa_users u ON u.id = c.user_id
    LEFT JOIN company_entities ce ON ce.id = c.company_entity_id
    LEFT JOIN approval_flows af ON af.id = c.flow_id
    LEFT JOIN projects p ON p.id = c.project_id
    LEFT JOIN funds f ON f.id = c.fund_id`;
  const rows = mine
    ? await sql`${base} WHERE c.user_id = ${req.user.id} ORDER BY c.created_at DESC`
    : await sql`${base} ORDER BY c.created_at DESC`;
  const ids = rows.map((r) => r.id);
  const items = ids.length ? await sql`SELECT * FROM expense_items WHERE claim_id IN ${sql(ids)}` : [];
  const data = [];
  for (const row of rows) {
    const approvalType = row.claim_type === 'general' ? 'general_expense' : 'travel_expense';
    const item = await buildApprovalItem(approvalType, row, req.user);
    data.push({
      ...row,
      approval_type: approvalType,
      items: items.filter((i) => i.claim_id === row.id),
      owner_id: item.owner_id,
      owner_name: item.owner_name,
      title: item.title,
      detail: item.detail,
      status_label: item.status_label,
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_decide: item.can_decide,
      can_edit: item.can_edit,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));
app.post('/api/expense/claims', auth, perm('expense'), wrap(async (req, res) => {
  const b = req.body || {};
  const { category, business_trip_id, business_trip_ids, remark, items, attachments, flow_id } = b;
  let type = b.claim_type === 'general' ? 'general' : 'travel';
  const flowId = String(flow_id || '').trim();
  const hasDynamic = Boolean(flowId && b.form_data && typeof b.form_data === 'object');
  let companyEntityId = b.company_entity_id;
  let total = 0;
  let normalizedItems = normalizeExpenseItems(items);
  let formData = {};
  let fields = [];
  let files = Array.isArray(attachments) ? attachments : [];
  let remarkText = remark || '';
  if (hasDynamic) {
    const flowCfg = await getActiveFlow('expense', flowId, req.user.id, null, type);
    const flow = flowCfg && flowCfg.flow;
    if (!flow) return res.status(400).json({ error: '审批流程不存在、已停用或当前账号不可用' });
    const linkageError = await validateSealLinkage(flow, b.project_id, b.fund_id);
    if (linkageError) return res.status(400).json({ error: linkageError.replace(/用印/g, '报销') });
    const recordResult = await validateSealRecordLink(flow, b.link_record_id, req.user);
    if (recordResult.error) return res.status(400).json({ error: recordResult.error });
    const entityResult = await validateSealEntity(flow, b.entity_id);
    if (entityResult.error) return res.status(400).json({ error: entityResult.error });
    const fieldResult = validateSealFormData(flow, b.form_data);
    if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
    fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
    formData = { ...fieldResult.data };
    if (entityResult.entity) {
      formData.__link_entity = { id: entityResult.entity.id, name: entityResult.entity.name, type: flow.link_entity_type };
      companyEntityId = entityResult.entity.id;
    }
    if (recordResult.record) formData.__link_record = { id: recordResult.record.id, type: recordResult.record_type, label: recordResult.record_label, name: balanceRecordLabel(recordResult.record_type, recordResult.record) };
    const derived = deriveExpenseFields(fields, formData, { items: normalizedItems, company_entity_id: companyEntityId });
    companyEntityId = derived.company_entity_id;
    total = derived.total_amount;
    remarkText = remarkText || derived.remark;
    if (!normalizedItems.length && Array.isArray(b.items)) normalizedItems = normalizeExpenseItems(b.items);
    formData.__items = normalizedItems;
    files = mergeSealAttachments(files, formData, fields);
  } else {
    total = normalizedItems.reduce((a, it) => a + Number(it.amount || 0), 0);
  }
  if (!companyEntityId) return res.status(400).json({ error: '报销主体必填，请在审批流中配置关联主体' });
  if (!normalizedItems.length && total <= 0) return res.status(400).json({ error: '请至少填写一条报销明细或有效报销金额' });
  const tripIds = Array.isArray(business_trip_ids) ? business_trip_ids.filter(Boolean) : (business_trip_id ? [business_trip_id] : []);
  if (type === 'travel' && !tripIds.length) return res.status(400).json({ error: '差旅报销需关联至少一条未报销的出差记录' });
  const cat = type === 'general' ? 'general' : 'travel';
  const claim = (await sql`INSERT INTO expense_claims
      (user_id, company_entity_id, category, claim_type, business_trip_id, business_trip_ids, total_amount,
       remark, status, attachments, flow_id, form_data, form_fields, project_id, fund_id)
    VALUES (${req.user.id}, ${companyEntityId}, ${cat}, ${type}, ${tripIds[0] || null},
      ${sql.json(tripIds)}, ${total}, ${remarkText || null}, 'pending', ${sql.json(files)},
      ${flowId || null}, ${sql.json(formData)}, ${sql.json(fields)}, ${b.project_id || null}, ${b.fund_id || null})
    RETURNING *`)[0];
  for (const it of normalizedItems) {
    await sql`INSERT INTO expense_items (claim_id, item_type, amount, item_date, description, attachment_url)
      VALUES (${claim.id}, ${it.item_type}, ${it.amount}, ${it.item_date || null}, ${it.description || null}, ${it.attachment_url || null})`;
  }
  const bizType = type === 'general' ? 'general_expense' : 'travel_expense';
  const started = await startApproval(bizType, claim.id, files, req.user.id, flowId || null, null, type);
  if (!started.ok) {
    await sql`DELETE FROM expense_items WHERE claim_id = ${claim.id}`;
    await sql`DELETE FROM expense_claims WHERE id = ${claim.id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: claim, approval_steps: started.steps });
}));

// 撤回后修改：只允许本人且已撤回 / 已驳回的报销单
app.patch('/api/expense/claims/:id', auth, perm('expense'), wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM expense_claims WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '报销单不存在' });
  const claim = rows[0];
  if (claim.user_id !== req.user.id) return res.status(403).json({ error: '只能修改本人报销单' });
  if (!['cancelled', 'rejected'].includes(claim.status)) return res.status(400).json({ error: '只有已撤回或已驳回的报销单可以修改' });
  const b = req.body || {};
  const type = claim.claim_type === 'general' ? 'general' : 'travel';
  let companyEntityId = b.company_entity_id;
  let total = 0;
  let normalizedItems = normalizeExpenseItems(b.items);
  let formData = claim.form_data && typeof claim.form_data === 'object' ? { ...claim.form_data } : {};
  let fields = Array.isArray(claim.form_fields) ? claim.form_fields : [];
  let remarkText = b.remark || '';
  if (b.form_data && typeof b.form_data === 'object' && claim.flow_id) {
    const flowCfg = await getActiveFlow('expense', claim.flow_id, req.user.id, null, type);
    const flow = flowCfg && flowCfg.flow;
    if (!flow) return res.status(400).json({ error: '原审批流程已停用，无法保存修改' });
    const entityResult = await validateSealEntity(flow, b.entity_id);
    if (entityResult.error) return res.status(400).json({ error: entityResult.error });
    const fieldResult = validateSealFormData(flow, b.form_data);
    if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
    fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
    formData = { ...fieldResult.data };
    if (entityResult.entity) {
      formData.__link_entity = { id: entityResult.entity.id, name: entityResult.entity.name, type: flow.link_entity_type };
      companyEntityId = entityResult.entity.id;
    }
    const derived = deriveExpenseFields(fields, formData, { items: normalizedItems, company_entity_id: companyEntityId });
    companyEntityId = derived.company_entity_id;
    total = derived.total_amount;
    remarkText = remarkText || derived.remark;
    formData.__items = normalizedItems;
  } else {
    total = normalizedItems.reduce((a, it) => a + Number(it.amount || 0), 0);
  }
  if (!companyEntityId) return res.status(400).json({ error: '报销主体必填' });
  if (!normalizedItems.length && total <= 0) return res.status(400).json({ error: '请至少填写一条报销明细或有效报销金额' });
  const tripIds = Array.isArray(b.business_trip_ids) ? b.business_trip_ids.filter(Boolean) : [];
  if (type === 'travel' && !tripIds.length) return res.status(400).json({ error: '差旅报销需关联至少一条出差记录' });
  await sql.begin(async (tx) => {
    await tx`DELETE FROM expense_items WHERE claim_id = ${claim.id}`;
    for (const it of normalizedItems) {
      await tx`INSERT INTO expense_items (claim_id, item_type, amount, item_date, description, attachment_url)
        VALUES (${claim.id}, ${it.item_type}, ${it.amount}, ${it.item_date || null}, ${it.description || null}, ${it.attachment_url || null})`;
    }
    await tx`UPDATE expense_claims SET
      company_entity_id = ${companyEntityId},
      business_trip_id = ${tripIds[0] || null},
      business_trip_ids = ${tx.json(tripIds)},
      total_amount = ${total},
      remark = ${remarkText || null},
      attachments = ${tx.json(Array.isArray(b.attachments) ? b.attachments : [])},
      form_data = ${tx.json(formData)},
      form_fields = ${tx.json(fields)},
      project_id = ${b.project_id || null},
      fund_id = ${b.fund_id || null}
      WHERE id = ${claim.id}`;
  });
  res.json({ data: { ...claim, total_amount: total, form_data: formData, form_fields: fields } });
}));

// 重新提交：清理旧审批记录后重新生成审批
app.post('/api/expense/claims/:id/resubmit', auth, perm('expense'), wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM expense_claims WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '报销单不存在' });
  const claim = rows[0];
  if (claim.user_id !== req.user.id) return res.status(403).json({ error: '只能重新提交本人报销单' });
  if (!['cancelled', 'rejected'].includes(claim.status)) return res.status(400).json({ error: '只有已撤回或已驳回的报销单可以重新提交' });
  const items = await sql`SELECT * FROM expense_items WHERE claim_id = ${claim.id}`;
  if (!items.length) return res.status(400).json({ error: '报销明细为空，请先修改' });
  await sql`DELETE FROM approval_records WHERE business_type IN ('travel_expense','general_expense') AND business_id = ${claim.id}`;
  await sql`UPDATE expense_claims SET status = 'pending', approval_remark = NULL, approver_id = NULL, approved_at = NULL
    WHERE id = ${claim.id}`;
  const bizType = claim.claim_type === 'general' ? 'general_expense' : 'travel_expense';
  const started = await startApproval(bizType, claim.id, approvalAttachments(claim.attachments), req.user.id, (req.body || {}).flow_id || null, null, claim.claim_type === 'general' ? 'general' : 'travel');
  if (!started.ok) {
    await sql`UPDATE expense_claims SET status = ${claim.status} WHERE id = ${claim.id}`;
    return res.status(400).json({ error: started.error });
  }
  res.json({ ok: true, approval_steps: started.steps });
}));

// 删除撤回 / 驳回的本人报销单
app.delete('/api/expense/claims/:id', auth, perm('expense'), wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM expense_claims WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '报销单不存在' });
  const claim = rows[0];
  if (claim.user_id !== req.user.id) return res.status(403).json({ error: '只能删除本人报销单' });
  if (!['cancelled', 'rejected'].includes(claim.status)) return res.status(400).json({ error: '只有已撤回或已驳回的报销单可以删除' });
  await sql.begin(async (tx) => {
    await tx`DELETE FROM approval_records WHERE business_type IN ('travel_expense','general_expense') AND business_id = ${claim.id}`;
    await tx`DELETE FROM expense_items WHERE claim_id = ${claim.id}`;
    await tx`DELETE FROM expense_claims WHERE id = ${claim.id}`;
  });
  res.json({ ok: true });
}));

// 差旅报销可关联的出差记录：本人已审批通过且尚未报销
app.get('/api/expense/open-trips', auth, perm('expense'), wrap(async (req, res) => {
  const rows = await sql`SELECT t.id, t.start_date, t.end_date, t.destination
    FROM business_trips t
    WHERE t.user_id = ${req.user.id} AND t.status = 'approved'
      AND NOT EXISTS (
        SELECT 1 FROM expense_claims c
        WHERE c.user_id = ${req.user.id}
          AND c.business_trip_ids @> to_jsonb(ARRAY[t.id]::text[])
          AND c.status IN ('pending', 'approved')
      )
    ORDER BY t.start_date DESC`;
  res.json({ data: rows });
}));

// ---------------------------------------------------------------- 用印
const HALF_DAY_PERIOD_LABELS = { am: '上午', pm: '下午' };
function halfDayPeriod(value) {
  return String(value || '').trim().toLowerCase() === 'pm' ? 'pm' : 'am';
}
function halfDayRangeKey(value) {
  const date = String(value?.date || '').trim();
  return date ? `${date}-${halfDayPeriod(value?.period) === 'pm' ? '1' : '0'}` : '';
}
// 兼容早期“日期范围选择器”的 {start:'YYYY-MM-DD',end:'YYYY-MM-DD'} 数据。
function halfDayRangeValue(value) {
  const startRaw = value?.start;
  const endRaw = value?.end;
  return {
    start: startRaw && typeof startRaw === 'object'
      ? startRaw
      : { date: typeof startRaw === 'string' ? startRaw : '' },
    end: endRaw && typeof endRaw === 'object'
      ? endRaw
      : { date: typeof endRaw === 'string' ? endRaw : '' },
  };
}
function normalizeHalfDayRange(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const { start, end } = halfDayRangeValue(src);
  const startDate = String(start.date ?? src.start_date ?? '').trim();
  const endDate = String(end.date ?? src.end_date ?? '').trim();
  const startPeriod = halfDayPeriod(start.period ?? src.start_period);
  const endPeriod = halfDayPeriod(end.period ?? src.end_period);
  if (!startDate && !endDate) return { value: null };
  if (!startDate || !endDate) return { error: '请完整选择开始和结束时间' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { error: '日期格式无效' };
  }
  const value = {
    start: { date: startDate, period: startPeriod },
    end: { date: endDate, period: endPeriod },
  };
  if (halfDayRangeKey(value.end) < halfDayRangeKey(value.start)) {
    return { error: '结束时间不能早于开始时间' };
  }
  return { value };
}
function halfDayRangeText(value) {
  const { start, end } = halfDayRangeValue(value);
  if (!start.date && !end.date) return '';
  return `${start.date || ''} ${HALF_DAY_PERIOD_LABELS[halfDayPeriod(start.period)]} ~ ${end.date || ''} ${HALF_DAY_PERIOD_LABELS[halfDayPeriod(end.period)]}`.trim();
}
function halfDayRangeEmpty(value) {
  const { start, end } = halfDayRangeValue(value);
  return !start.date && !end.date;
}
function sealFormValueEmpty(field, value) {
  if (value == null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (field.type === 'date_range') return !(value.start || value.end);
  if (field.type === 'date_range_halfday') return halfDayRangeEmpty(value);
  if (field.type === 'region') return !(value.province || value.city);
  if (field.type === 'industry') return !(value.l1 || value.l2 || value.l3);
  if (field.type === 'table') return tableValueEmpty(field, value);
  return false;
}

function sealFormValueText(field, value) {
  if (value == null || value === '') return '';
  if (field.type === 'attachment') return (Array.isArray(value) ? value : []).map((f) => f.name || f.file_name || '').filter(Boolean).join('、');
  if (Array.isArray(value)) return value.map(String).filter(Boolean).join('、');
  if (field.type === 'date_range') return [value.start, value.end].filter(Boolean).join(' ~ ');
  if (field.type === 'date_range_halfday') return halfDayRangeText(value);
  if (field.type === 'region') return [value.province, value.city].filter(Boolean).join(' / ');
  if (field.type === 'industry') return [value.l1, value.l2, value.l3].filter(Boolean).join(' / ');
  if (field.type === 'table') {
    const rows = Array.isArray(value?.rows) ? value.rows : [];
    const total = value?.summary && value.summary.value != null ? `，汇总 ${value.summary.value}` : '';
    return `表格 · ${rows.length} 行${total}`;
  }
  if (field.type === 'number') {
    const unit = flowNumberScaleMeta(flowNumberScaleKey(field.number_scale, field.number_percent, field.unit)).unit;
    return `${value}${unit}`;
  }
  return String(value);
}

function sealFormSummary(fields, data) {
  const list = Array.isArray(fields) ? fields : [];
  const textFields = list.filter((f) => ['text', 'textarea'].includes(f.type));
  const primary = textFields.find((f) => /材料|事项|内容|用途|合同|文件/.test(String(f.label || ''))) || textFields[0];
  const primaryText = primary ? sealFormValueText(primary, data?.[primary.id]) : '';
  if (primaryText) return primaryText.slice(0, 500);
  const parts = list.map((f) => sealFormValueText(f, data?.[f.id])).filter(Boolean);
  return parts.slice(0, 4).join(' · ').slice(0, 500) || '用印申请';
}

function sealFormCopies(fields, data) {
  const list = Array.isArray(fields) ? fields : [];
  const field = list.find((f) => f.type === 'number' && /份数|数量/.test(String(f.label || '')));
  const n = Number(field ? data?.[field.id] : 1);
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.floor(n)) : 1;
}

function sealFormStampName(fields, data) {
  const list = Array.isArray(fields) ? fields : [];
  const field = list.find((f) => ['select', 'text'].includes(f.type) && /印章|用印类型/.test(String(f.label || '')))
    || list.find((f) => f.type === 'select');
  return field ? sealFormValueText(field, data?.[field.id]) : '';
}

function sealStampTypesText(fields, data) {
  const list = Array.isArray(fields) ? fields : [];
  const values = [];
  const push = (raw) => {
    if (Array.isArray(raw)) { raw.forEach(push); return; }
    String(raw == null ? '' : raw).split(/[、,，/·|]/).map((x) => x.trim()).filter(Boolean)
      .forEach((x) => { if (!values.includes(x)) values.push(x); });
  };
  list.filter((f) => ['select', 'multiselect', 'text'].includes(f.type) && /印章|用印类型/.test(String(f.label || '')))
    .forEach((f) => push(data?.[f.id]));
  if (!values.length) push(sealFormStampName(fields, data));
  return values.join('·');
}

function sealRequirementText(material, sealTypes, copies) {
  let text = String(material || '').trim();
  const suffixes = [
    ` · ${sealTypes} · ${copies} 份`,
    ` · ${sealTypes} · ${copies}`,
    ` · ${sealTypes}`,
    ` · ${copies} 份`,
    ` · ${copies}`,
  ].filter((x) => x && !/ ·\s*$/.test(x));
  for (const suffix of suffixes) {
    if (suffix && text.endsWith(suffix)) { text = text.slice(0, -suffix.length).trim(); break; }
  }
  if (!text) text = String(material || '').trim() || '用印申请';
  return copies ? `${text} · ${copies} 份` : text;
}

// 所有用印审批流共用 seal_requests：差异字段按流程 form_fields 校验后写入 form_data
function validateSealFormData(flow, raw) {
  const fields = Array.isArray(flow && flow.form_fields) ? flow.form_fields : [];
  const source = raw && typeof raw === 'object' ? raw : {};
  const data = {};
  for (const f of fields) {
    let value = source[f.id];
    if (f.type === 'attachment') {
      value = Array.isArray(value) ? value.filter((x) => x && x.file_url) : [];
    } else if (f.type === 'select') {
      if (Array.isArray(value)) value = value[0];
      value = value == null ? '' : String(value).trim();
      if (value && !(f.options || []).map(String).includes(value)) return { error: `“${f.label}”选项无效` };
    } else if (f.type === 'multiselect') {
      const list = Array.isArray(value) ? value : (value == null || value === '' ? [] : [value]);
      value = [...new Set(list.map((x) => String(x == null ? '' : x).trim()).filter(Boolean))];
      const allowed = new Set((f.options || []).map(String));
      const invalid = value.find((x) => !allowed.has(x));
      if (invalid) return { error: `“${f.label}”选项无效：${invalid}` };
    } else if (f.type === 'text' || f.type === 'textarea' || f.type === 'date' || f.type === 'time') {
      value = value == null ? '' : String(value).trim();
    } else if (f.type === 'date_range') {
      value = value && (value.start || value.end)
        ? { start: String(value.start || ''), end: String(value.end || '') }
        : null;
      if (value && ((value.start && !value.end) || (!value.start && value.end))) {
        return { error: `请完整选择“${f.label}”的开始和结束日期` };
      }
      if (value && value.start && value.end && value.start > value.end) {
        return { error: `“${f.label}”的结束日期不能早于开始日期` };
      }
    } else if (f.type === 'date_range_halfday') {
      const parsed = normalizeHalfDayRange(value);
      if (parsed.error) return { error: `“${f.label}”${parsed.error}` };
      value = parsed.value;
    } else if (f.type === 'region') {
      value = value && (value.province || value.city)
        ? { province: String(value.province || '').trim(), city: String(value.city || '').trim() }
        : null;
      if (value && (!value.province || !value.city)) return { error: `请完整填写“${f.label}”的省份和城市` };
    } else if (f.type === 'industry') {
      value = value && (value.l1 || value.l2 || value.l3)
        ? { l1: String(value.l1 || '').trim(), l2: String(value.l2 || '').trim(), l3: String(value.l3 || '').trim() }
        : null;
      if (value && (!value.l1 || !value.l2 || !value.l3)) return { error: `请完整填写“${f.label}”的三级赛道` };
    } else if (f.type === 'table') {
      const normalizedTable = normalizeTableValue(f, value);
      if (normalizedTable.error) return { error: normalizedTable.error };
      value = normalizedTable.data;
    } else if (f.type === 'number') {
      if (value !== '' && value != null) {
        const n = Number(value);
        if (!Number.isFinite(n)) return { error: `“${f.label}”必须填写有效数字` };
        const ruleError = flowNumberRuleError(f, n);
        if (ruleError) return { error: ruleError };
        value = n;
      }
    }
    if (f.required && sealFormValueEmpty(f, value)) {
      const label = String(f.label || '').replace(/^请?上传/, '').replace(/^请?填写/, '');
      const action = f.type === 'attachment' ? '上传' : (['select', 'multiselect'].includes(f.type) ? '选择' : '填写');
      return { error: `请${action}“${label}”` };
    }
    const notBeforeError = flowNotBeforeError(f, value);
    if (notBeforeError) return { error: notBeforeError };
    const timeError = flowTimeError(f, value);
    if (timeError) return { error: timeError };
    data[f.id] = value;
  }
  return { data };
}

function mergeSealAttachments(baseFiles, formData, fields) {
  const map = new Map();
  const push = (file) => {
    if (file && file.file_url && !map.has(file.file_url)) map.set(file.file_url, file);
  };
  (Array.isArray(baseFiles) ? baseFiles : []).forEach(push);
  for (const f of fields || []) {
    if (f.type !== 'attachment') continue;
    const files = formData && Array.isArray(formData[f.id]) ? formData[f.id] : [];
    files.forEach(push);
  }
  return [...map.values()];
}

// ---------------------------------------------------------------- 通用业务表单（外出/出差/报销/通用审批/补卡）
const BUSINESS_APPROVAL_PROCESSES = ['outside', 'business_trip', 'expense', 'general_approval', 'makeup'];
const BUSINESS_APPROVAL_LABELS = {
  outside: '外出/居家',
  business_trip: '出差',
  expense: '报销',
  general_approval: '通用审批',
  makeup: '补卡',
};
function businessFormField(fields, types, pattern) {
  const list = Array.isArray(fields) ? fields : [];
  const allow = Array.isArray(types) ? types : [types];
  return list.find((f) => f && allow.includes(f.type) && pattern.test(String(f.label || ''))) || null;
}
function businessFormReason(fields, data, fallback = '') {
  const field = businessFormField(fields, ['textarea', 'text'], /事由|原因|说明|用途|内容/);
  return String((field && sealFormValueText(field, data?.[field.id])) || fallback || '').trim();
}
function businessHalfDayRange(fields, data) {
  const field = (Array.isArray(fields) ? fields : []).find((f) => f && f.type === 'date_range_halfday')
    || (Array.isArray(fields) ? fields : []).find((f) => f && f.type === 'date_range');
  if (!field) return null;
  const value = data?.[field.id];
  if (!value) return null;
  if (field.type === 'date_range_halfday') {
    const { start, end } = halfDayRangeValue(value);
    if (!start.date || !end.date) return null;
    return {
      start_date: start.date, end_date: end.date,
      period_start: halfDayPeriod(start.period), period_end: halfDayPeriod(end.period),
    };
  }
  if (!value.start || !value.end) return null;
  return { start_date: value.start, end_date: value.end, period_start: 'am', period_end: 'pm' };
}
function outsideTimeFor(date, period, edge) {
  const time = edge === 'start' ? (period === 'pm' ? '13:30:00' : '09:00:00') : (period === 'am' ? '12:00:00' : '18:30:00');
  return `${date}T${time}+08:00`;
}
function deriveOutsideFields(fields, data) {
  const range = businessHalfDayRange(fields, data);
  const modeField = businessFormField(fields, ['select', 'multiselect'], /外出|居家|申请类型|类型/);
  const modeValue = modeField ? sealFormValueText(modeField, data?.[modeField.id]) : '';
  return {
    start_time: range ? outsideTimeFor(range.start_date, range.period_start, 'start') : null,
    end_time: range ? outsideTimeFor(range.end_date, range.period_end, 'end') : null,
    period_start: range ? range.period_start : 'am',
    period_end: range ? range.period_end : 'pm',
    mode: /居家/.test(modeValue) ? 'home' : 'outside',
    reason: businessFormReason(fields, data, '外出/居家申请'),
  };
}
function deriveBusinessTripFields(fields, data) {
  const range = businessHalfDayRange(fields, data);
  const destinationField = businessFormField(fields, ['region', 'text', 'multiselect', 'select'], /目的地|地点|城市|出差地/);
  const destinationValue = destinationField ? data?.[destinationField.id] : null;
  let destination = '';
  const destinations = [];
  if (destinationField && destinationField.type === 'region' && destinationValue) {
    const province = String(destinationValue.province || '').trim();
    const city = String(destinationValue.city || '').trim();
    destination = [province, city].filter(Boolean).join('-');
    if (province || city) destinations.push({ province, city, contact: '' });
  } else if (destinationField) {
    destination = sealFormValueText(destinationField, destinationValue);
  }
  return {
    start_date: range ? range.start_date : null,
    end_date: range ? range.end_date : null,
    period_start: range ? range.period_start : 'am',
    period_end: range ? range.period_end : 'pm',
    destination: destination || '出差申请',
    destinations,
    reason: businessFormReason(fields, data, '出差申请'),
  };
}
function normalizeExpenseItems(raw) {
  return (Array.isArray(raw) ? raw : []).map((it) => ({
    item_type: String(it?.item_type || 'other').trim() || 'other',
    amount: Math.max(0, Number(it?.amount || 0)),
    item_date: it?.item_date ? String(it.item_date).slice(0, 10) : null,
    description: String(it?.description || '').trim() || null,
    attachment_url: it?.attachment_url || null,
  })).filter((it) => it.amount > 0);
}
function expenseItemsTotal(items) {
  return (Array.isArray(items) ? items : []).reduce((sum, it) => sum + Number(it.amount || 0), 0);
}
function deriveExpenseFields(fields, data, extras = {}) {
  const amountField = businessFormField(fields, ['number'], /金额|合计|总额|费用/);
  const items = normalizeExpenseItems(extras.items);
  const amount = Number(amountField ? data?.[amountField.id] : 0);
  const total = items.length ? expenseItemsTotal(items) : (Number.isFinite(amount) ? amount : 0);
  const linked = data && data.__link_entity && typeof data.__link_entity === 'object' ? data.__link_entity : null;
  return {
    company_entity_id: linked?.id || extras.company_entity_id || null,
    total_amount: total,
    remark: businessFormReason(fields, data, '报销申请'),
    items,
  };
}
function businessFormTitle(fields, data, fallback) {
  const list = Array.isArray(fields) ? fields : [];
  const primary = list.find((f) => ['text', 'textarea'].includes(f.type) && /事项|事由|内容|用途|说明|目的地/.test(String(f.label || '')))
    || list.find((f) => ['text', 'textarea'].includes(f.type));
  const text = primary ? sealFormValueText(primary, data?.[primary.id]) : '';
  if (text) return text.slice(0, 120);
  const values = list.map((f) => sealFormValueText(f, data?.[f.id])).filter(Boolean);
  return values.slice(0, 2).join(' · ').slice(0, 120) || fallback;
}

function leaveRangeFromForm(fields, data) {
  const list = Array.isArray(fields) ? fields : [];
  const field = list.find((f) => f.type === 'date_range_halfday') || list.find((f) => f.type === 'date_range');
  if (!field) return null;
  const value = data && data[field.id];
  if (!value) return null;
  if (field.type === 'date_range_halfday') {
    const { start, end } = halfDayRangeValue(value);
    if (!start.date || !end.date) return null;
    return {
      start_date: start.date,
      end_date: end.date,
      period_start: halfDayPeriod(start.period),
      period_end: halfDayPeriod(end.period),
      field,
    };
  }
  if (!value.start || !value.end) return null;
  return { start_date: value.start, end_date: value.end, period_start: 'am', period_end: 'pm', field };
}

function leaveDaysFromRange({ start_date, end_date, period_start, period_end }) {
  const start = Date.parse(`${String(start_date || '').slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${String(end_date || '').slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  const startHalf = period_start === 'pm' ? 1 : 0;
  const endHalf = Math.round((end - start) / 86400000) * 2 + (period_end === 'am' ? 0 : 1);
  return Math.max(0, leaveRound((endHalf - startHalf + 1) / 2));
}

function sealEntityFilterMatch(row, filter) {
  if (!filter || !filter.field) return true;
  const actual = row[filter.field];
  const value = filter.value;
  const text = String(actual == null ? '' : actual).trim();
  const expected = String(value == null ? '' : value).trim();
  switch (filter.op) {
    case 'contains': {
      const terms = expected.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
      return !terms.length || terms.every((term) => text.includes(term));
    }
    case 'not_contains': {
      const terms = expected.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
      return !terms.some((term) => text.includes(term));
    }
    case 'empty': return !text;
    case 'not_empty': return Boolean(text);
    case 'eq': return text === expected;
    case 'ne': return text !== expected;
    case 'gt': return Number(actual) > Number(expected);
    case 'gte': return Number(actual) >= Number(expected);
    case 'lt': return Number(actual) < Number(expected);
    case 'lte': return Number(actual) <= Number(expected);
    case 'in': return Array.isArray(actual) ? actual.map(String).includes(expected) : text === expected;
    case 'not_in': return Array.isArray(actual) ? !actual.map(String).includes(expected) : text !== expected;
    default: return true;
  }
}

async function sealEntityOptions(flow) {
  if (!flow || !flow.link_entity_enabled) return [];
  const filters = Array.isArray(flow.link_entity_filters) ? flow.link_entity_filters.filter(Boolean) : [];
  if (flow.link_entity_type === 'gp') {
    const rows = await sql`SELECT id, name, contact_name, phone, email, region, aum, status
      FROM investors WHERE investor_type = 'GP' AND status = 'active' ORDER BY name`;
    return rows.filter((row) => filters.every((f) => sealEntityFilterMatch(row, f)));
  }
  if (flow.link_entity_type === 'expense_entity') {
    return await sql`SELECT id, name FROM company_entities WHERE status = 'active' ORDER BY name`;
  }
  return [];
}

async function validateSealEntity(flow, entityId) {
  if (!flow || !flow.link_entity_enabled) return { entity: null };
  const label = FLOW_ENTITY_LABELS[flow.link_entity_type] || '主体';
  if (!entityId) return { error: `该用印流程需关联${label}，请选择` };
  const options = await sealEntityOptions(flow);
  const entity = options.find((x) => x.id === entityId);
  if (!entity) return { error: `关联${label}不存在或不符合流程配置的筛选条件` };
  return { entity };
}

async function sealRecordCandidates(flow, currentUser) {
  const type = String(flow?.link_flow_type || flow?.link_record_type || '').trim();
  if (!flow?.link_flow_enabled || !type) return { type: '', label: '', records: [], filters: [] };
  const fields = FLOW_RECORD_FILTER_FIELDS[type] || [];
  if (!fields.length) return { type, label: FLOW_RECORD_LABELS[type] || type, records: [], filters: [], error: '关联记录类型无效' };
  const filters = [];
  for (const raw of (Array.isArray(flow.link_record_filters) ? flow.link_record_filters : [])) {
    const field = fields.find((f) => f.key === raw.field);
    if (!field) continue;
    const filter = { ...raw, __allowedUserIds: null };
    if (field.type === 'user') filter.__allowedUserIds = await resolveUserFilterIds(filter, currentUser);
    filters.push({ field, filter });
  }
  let records = (await loadBalanceRecords(type)).filter((row) => filters.every(({ field, filter }) => recordValueMatches(
    field,
    filter,
    field.type === 'user' ? row.user_id : row[filter.field]
  )));
  if (flow.link_flow_unique) {
    const linkedIds = [...new Set(records.flatMap((row) => splitLinkedFlowIds(row.linked_approval_flow_ids)))];
    if (linkedIds.length) {
      const priorFlows = await sql`SELECT id, business_type FROM approval_flows WHERE id IN ${sql(linkedIds)}`;
      const sameClass = new Set(priorFlows.filter((f) => f.business_type === flow.business_type).map((f) => String(f.id)));
      records = records.filter((row) => !splitLinkedFlowIds(row.linked_approval_flow_ids)
        .some((id) => id === String(flow.id) || sameClass.has(id)));
    }
  }
  return {
    type,
    label: FLOW_RECORD_LABELS[type] || type,
    filters: Array.isArray(flow.link_record_filters) ? flow.link_record_filters : [],
    records,
  };
}

async function validateSealRecordLink(flow, recordId, currentUser) {
  if (!flow || !flow.link_flow_enabled) return { record: null };
  const cand = await sealRecordCandidates(flow, currentUser || { id: null, role: 'system' });
  const label = cand.label || '关联记录';
  if (cand.error) return { error: cand.error };
  if (!recordId) return { error: `该用印流程需关联${label}，请选择` };
  const record = cand.records.find((row) => String(row.id) === String(recordId));
  if (!record) return { error: `所选${label}不存在、不符合流程筛选条件，或已被本类审批流关联` };
  return {
    record,
    record_type: cand.type,
    record_label: `${label} · ${balanceRecordLabel(cand.type, record)}`,
  };
}

async function validateSealLinkage(flow, projectId, fundId) {
  if (!flow) return null;
  if (flow.link_project_enabled) {
    if (!projectId) return '该用印流程需关联项目，请选择项目';
    const project = (await sql`SELECT id, stage FROM projects WHERE id = ${projectId}`)[0];
    if (!project) return '关联项目不存在';
    const stages = Array.isArray(flow.link_project_stages) ? flow.link_project_stages : [];
    if (stages.length && !stages.includes(project.stage)) {
      return `关联项目阶段不符合要求，仅允许：${stages.join('、')}`;
    }
  }
  if (flow.link_fund_enabled) {
    const targetFundId = fundId || flow.link_fund_id;
    if (!targetFundId) return '该用印流程需关联基金，请选择基金';
    const fund = (await sql`SELECT id, lifecycle_stage FROM funds WHERE id = ${targetFundId}`)[0];
    if (!fund) return '关联基金不存在';
    const stages = Array.isArray(flow.link_fund_stages) ? flow.link_fund_stages : [];
    if (stages.length && !stages.includes(fund.lifecycle_stage)) {
      return `关联基金阶段不符合要求，仅允许：${stages.join('、')}`;
    }
  }
  return null;
}

app.get('/api/seal/types', auth, perm('seal'), wrap(async (req, res) => {
  res.json({ data: await sql`SELECT * FROM seal_types WHERE status = 'active' ORDER BY name` });
}));

// 用印申请列表：所有具备用印权限的用户均可查看全部申请，并附带当前审批节点与操作权限
app.get('/api/seal/requests', auth, perm('seal'), wrap(async (req, res) => {
  const rows = await sql`SELECT s.*, u.full_name, st.name AS seal_name,
      af.name AS flow_name,
      ip.name AS pipeline_name, p.name AS project_name,
      f.name AS fund_name, f.short_name AS fund_short_name
    FROM seal_requests s
    JOIN oa_users u ON u.id = s.user_id
    LEFT JOIN seal_types st ON st.id = s.seal_type_id
    LEFT JOIN approval_flows af ON af.id = s.flow_id
    LEFT JOIN investment_pipelines ip ON ip.id = s.pipeline_id
    LEFT JOIN projects p ON p.id = s.project_id
    LEFT JOIN funds f ON f.id = s.fund_id
    ORDER BY s.created_at DESC`;
  const data = [];
  for (const row of rows) {
    const item = await buildApprovalItem('seal', row, req.user);
    const firstNode = (item.nodes || [])[0] || null;
    const dynamicSealName = row.seal_name || sealFormStampName(row.form_fields, row.form_data);
    data.push({
      ...row,
      seal_name: dynamicSealName || '',
      owner_id: item.owner_id,
      owner_name: item.owner_name,
      status_label: item.status_label,
      flow_id: row.flow_id || (firstNode ? firstNode.flow_id : null),
      flow_name: row.flow_name || (item.current_step && item.current_step.flow_name) || (firstNode && firstNode.flow_name) || '',
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_decide: item.can_decide,
      can_edit: item.can_edit,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));

// 用印审批节点预览：普通用印申请人可预览所选流程的实际节点顺序
app.get('/api/seal/flow-preview', auth, perm('seal'), wrap(async (req, res) => {
  const flowId = String(req.query.flow_id || '').trim();
  let cfg = await getActiveFlow('seal', flowId || null, req.user.id);
  if (!cfg && !flowId && req.user.role === 'super_admin') {
    const active = await sql`SELECT * FROM approval_flows
      WHERE business_type = 'seal' AND status = 'active' ORDER BY created_at, name`;
    if (active.length === 1) {
      const flow = decorateFlow(active[0]);
      const steps = await loadFlowSteps(flow);
      cfg = { flow, steps };
    }
  }
  if (!cfg || !cfg.steps.length) {
    return res.json({
      data: {
        configured: false,
        flow: null,
        steps: [],
        message: '该业务未配置审批流，请联系管理员在「审批流设置」中配置',
      },
    });
  }
  const expanded = await expandStepsByRoleApprovers(cfg.steps, req.user.id);
  const previewSteps = mergePreviewSteps(cfg.steps, expanded);
  res.json({
    data: {
      configured: true,
      flow: {
        id: cfg.flow.id,
        name: cfg.flow.name,
        description: cfg.flow.description,
        link_project_enabled: Boolean(cfg.flow.link_project_enabled),
        link_project_stages: cfg.flow.link_project_stages || [],
        link_fund_enabled: Boolean(cfg.flow.link_fund_enabled),
        link_fund_id: cfg.flow.link_fund_id || null,
        link_fund_stages: cfg.flow.link_fund_stages || [],
        link_flow_enabled: Boolean(cfg.flow.link_flow_enabled),
        link_flow_type: cfg.flow.link_flow_type || null,
        link_record_type: cfg.flow.link_flow_type || null,
        link_record_label: cfg.flow.link_flow_type ? (FLOW_RECORD_LABELS[cfg.flow.link_flow_type] || cfg.flow.link_flow_type) : null,
        link_record_filters: Array.isArray(cfg.flow.link_record_filters) ? cfg.flow.link_record_filters : [],
        link_flow_unique: Boolean(cfg.flow.link_flow_unique),
        link_entity_enabled: Boolean(cfg.flow.link_entity_enabled),
        link_entity_type: cfg.flow.link_entity_type || null,
        link_entity_label: cfg.flow.link_entity_type ? (FLOW_ENTITY_LABELS[cfg.flow.link_entity_type] || cfg.flow.link_entity_type) : null,
        link_entity_filters: Array.isArray(cfg.flow.link_entity_filters) ? cfg.flow.link_entity_filters : [],
        link_entity_options: await sealEntityOptions(cfg.flow),
        form_fields: Array.isArray(cfg.flow.form_fields) ? cfg.flow.form_fields : [],
      },
      steps: previewSteps.map((s, i) => ({
        order: i + 1,
        name: s.step_name || `第 ${i + 1} 级审批`,
        approver_role: s.approver_role,
        approver_user_id: s.approver_user_id,
        approver_display: s.approver_user_id ? (s.approver_name || '指定审批人') : (ROLE_LABELS[s.approver_role] || '待认领'),
        requires_attachment: Boolean(s.requires_attachment),
        requires_remark: Boolean(s.requires_remark),
      })),
    },
  });
}));

// 用印发起页的关联记录/项目候选：严格按审批流保存的筛选条件与项目阶段过滤
app.get('/api/seal/flow-link-options', auth, perm('seal'), wrap(async (req, res) => {
  const flowId = String(req.query.flow_id || '').trim();
  if (!flowId) return res.status(400).json({ error: '请选择用印审批流' });
  const flowCfg = await getActiveFlow('seal', flowId, req.user.id);
  const flow = flowCfg && flowCfg.flow;
  if (!flow) return res.status(404).json({ error: '审批流程不存在、已停用或当前账号不可用' });
  const recordCand = await sealRecordCandidates(flow, req.user);
  if (recordCand.error) return res.status(400).json({ error: recordCand.error });
  const projectStages = Array.isArray(flow.link_project_stages) ? flow.link_project_stages.filter(Boolean) : [];
  let projects = await sql`SELECT id, name, stage FROM projects ORDER BY created_at DESC NULLS LAST`;
  if (projectStages.length) projects = projects.filter((p) => projectStages.includes(p.stage));
  res.json({
    data: {
      link_flow_enabled: Boolean(flow.link_flow_enabled),
      link_flow_unique: Boolean(flow.link_flow_unique),
      record_type: recordCand.type || '',
      record_label: recordCand.label || '',
      record_filters: recordCand.filters || [],
      records: recordCand.records.slice(0, 200).map((row) => ({
        id: row.id,
        label: balanceRecordLabel(recordCand.type, row),
        punch_date: row.punch_date ? String(row.punch_date).slice(0, 10) : null,
        punch_type: row.punch_type || null,
        record_status: row.result || row.status || null,
        rule_id: row.rule_id || null,
        rule_name: row.rule_name || null,
        user_id: row.user_id || null,
      })),
      link_project_enabled: Boolean(flow.link_project_enabled),
      project_stages: projectStages,
      projects: projects.slice(0, 200).map((p) => ({ id: p.id, name: p.name || '未命名项目', stage: p.stage || '' })),
    },
  });
}));

// 四类审批共用：按业务类型返回所选流程的实际节点、表单控件与关联选项
const BUSINESS_APPROVAL_PERMS = {
  outside: 'outside',
  business_trip: 'business_trip',
  expense: 'expense',
  general_approval: null,
  makeup: 'attendance',
};
function businessProcessLabel(process) {
  return BUSINESS_APPROVAL_LABELS[process] || process;
}
function businessProcessAllowed(user, process) {
  const permKey = BUSINESS_APPROVAL_PERMS[process];
  return !permKey || can(user, permKey);
}
app.get('/api/business-approvals/flow-preview', auth, wrap(async (req, res) => {
  const process = String(req.query.process || '');
  if (!BUSINESS_APPROVAL_PROCESSES.includes(process)) return res.status(400).json({ error: '业务类型无效' });
  if (!businessProcessAllowed(req.user, process)) return res.status(403).json({ error: '无该业务审批权限' });
  const flowId = String(req.query.flow_id || '').trim();
  const subtype = String(req.query.subtype || '').trim();
  let cfg = flowId ? await getActiveFlow(process, flowId, req.user.id, null, subtype || null) : null;
  if (!flowId) {
    const flows = await fetchActiveFlowsForUser(process, req.user, subtype || null);
    if (flows.length === 1) cfg = await getActiveFlow(process, flows[0].id, req.user.id, null, subtype || null);
  }
  if (!cfg || !cfg.steps.length) {
    return res.json({
      data: {
        configured: false,
        flow: null,
        steps: [],
        message: '该业务未配置可用审批流，请联系管理员在「审批流设置」中配置',
      },
    });
  }
  const expanded = await expandStepsByRoleApprovers(cfg.steps, req.user.id);
  const previewSteps = mergePreviewSteps(cfg.steps, expanded);
  res.json({
    data: {
      configured: true,
      flow: {
        id: cfg.flow.id,
        name: cfg.flow.name,
        description: cfg.flow.description,
        business_subtype: cfg.flow.business_subtype || null,
        link_project_enabled: Boolean(cfg.flow.link_project_enabled),
        link_project_stages: cfg.flow.link_project_stages || [],
        link_fund_enabled: Boolean(cfg.flow.link_fund_enabled),
        link_fund_id: cfg.flow.link_fund_id || null,
        link_fund_stages: cfg.flow.link_fund_stages || [],
        link_flow_enabled: Boolean(cfg.flow.link_flow_enabled),
        link_flow_type: cfg.flow.link_flow_type || null,
        link_record_type: cfg.flow.link_flow_type || null,
        link_record_label: cfg.flow.link_flow_type ? (FLOW_RECORD_LABELS[cfg.flow.link_flow_type] || cfg.flow.link_flow_type) : null,
        link_record_filters: Array.isArray(cfg.flow.link_record_filters) ? cfg.flow.link_record_filters : [],
        link_flow_unique: Boolean(cfg.flow.link_flow_unique),
        link_entity_enabled: Boolean(cfg.flow.link_entity_enabled),
        link_entity_type: cfg.flow.link_entity_type || null,
        link_entity_label: cfg.flow.link_entity_type ? (FLOW_ENTITY_LABELS[cfg.flow.link_entity_type] || cfg.flow.link_entity_type) : null,
        link_entity_filters: Array.isArray(cfg.flow.link_entity_filters) ? cfg.flow.link_entity_filters : [],
        link_entity_options: await sealEntityOptions(cfg.flow),
        form_fields: Array.isArray(cfg.flow.form_fields) ? cfg.flow.form_fields : [],
      },
      steps: previewSteps.map((s, i) => ({
        order: i + 1,
        name: s.step_name || `第 ${i + 1} 级审批`,
        approver_role: s.approver_role,
        approver_user_id: s.approver_user_id,
        approver_display: s.approver_user_id ? (s.approver_name || '指定审批人') : (ROLE_LABELS[s.approver_role] || '待认领'),
        requires_attachment: Boolean(s.requires_attachment),
        requires_remark: Boolean(s.requires_remark),
      })),
    },
  });
}));
app.get('/api/business-approvals/link-options', auth, wrap(async (req, res) => {
  const process = String(req.query.process || '');
  const flowId = String(req.query.flow_id || '').trim();
  if (!BUSINESS_APPROVAL_PROCESSES.includes(process)) return res.status(400).json({ error: '业务类型无效' });
  if (!businessProcessAllowed(req.user, process)) return res.status(403).json({ error: '无该业务审批权限' });
  if (!flowId) return res.status(400).json({ error: '请选择审批流程' });
  const flowCfg = await getActiveFlow(process, flowId, req.user.id);
  const flow = flowCfg && flowCfg.flow;
  if (!flow) return res.status(404).json({ error: '审批流程不存在、已停用或当前账号不可用' });
  const recordCand = await sealRecordCandidates(flow, req.user);
  if (recordCand.error) return res.status(400).json({ error: recordCand.error });
  const projectStages = Array.isArray(flow.link_project_stages) ? flow.link_project_stages.filter(Boolean) : [];
  let projects = await sql`SELECT id, name, stage FROM projects ORDER BY created_at DESC NULLS LAST`;
  if (projectStages.length) projects = projects.filter((p) => projectStages.includes(p.stage));
  let funds = await sql`SELECT id, name, short_name, lifecycle_stage FROM funds ORDER BY name`;
  const fundStages = Array.isArray(flow.link_fund_stages) ? flow.link_fund_stages.filter(Boolean) : [];
  if (fundStages.length) funds = funds.filter((f) => fundStages.includes(f.lifecycle_stage));
  res.json({
    data: {
      link_flow_enabled: Boolean(flow.link_flow_enabled),
      link_flow_unique: Boolean(flow.link_flow_unique),
      record_type: recordCand.type || '',
      record_label: recordCand.label || '',
      record_filters: recordCand.filters || [],
      records: recordCand.records.slice(0, 200).map((row) => ({
        id: row.id,
        label: balanceRecordLabel(recordCand.type, row),
        punch_date: row.punch_date ? String(row.punch_date).slice(0, 10) : null,
        punch_type: row.punch_type || null,
        record_status: row.result || row.status || null,
        rule_id: row.rule_id || null,
        rule_name: row.rule_name || null,
        user_id: row.user_id || null,
      })),
      link_project_enabled: Boolean(flow.link_project_enabled),
      project_stages: projectStages,
      projects: projects.slice(0, 200).map((p) => ({ id: p.id, name: p.name || '未命名项目', stage: p.stage || '' })),
      link_fund_enabled: Boolean(flow.link_fund_enabled),
      fund_stages: fundStages,
      funds: funds.slice(0, 200).map((f) => ({ id: f.id, name: f.short_name || f.name || '未命名基金', stage: f.lifecycle_stage || '' })),
    },
  });
}));

app.post('/api/seal/requests', auth, perm('seal'), wrap(async (req, res) => {
  const { project_id, fund_id, entity_id, link_record_id, attachments, flow_id, form_data } = req.body || {};
  const flowId = String(flow_id || '').trim();
  if (!flowId) return res.status(400).json({ error: '请选择用印审批流' });
  const flowCfg = await getActiveFlow('seal', flowId, req.user.id);
  const flow = flowCfg && flowCfg.flow;
  if (!flow) return res.status(400).json({ error: '审批流程不存在、已停用或当前账号不可用' });
  const linkageError = await validateSealLinkage(flow, project_id, fund_id);
  if (linkageError) return res.status(400).json({ error: linkageError });
  const recordResult = await validateSealRecordLink(flow, link_record_id, req.user);
  if (recordResult.error) return res.status(400).json({ error: recordResult.error });
  const entityResult = await validateSealEntity(flow, entity_id);
  if (entityResult.error) return res.status(400).json({ error: entityResult.error });
  const fieldResult = validateSealFormData(flow, form_data);
  if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
  const fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
  const files = mergeSealAttachments(attachments, fieldResult.data, fields);
  const savedFormData = { ...fieldResult.data };
  if (entityResult.entity) {
    savedFormData.__link_entity = {
      id: entityResult.entity.id,
      name: entityResult.entity.name,
      type: flow.link_entity_type,
    };
  }
  if (recordResult.record) {
    savedFormData.__link_record = {
      id: recordResult.record.id,
      type: recordResult.record_type,
      label: recordResult.record_label,
      name: balanceRecordLabel(recordResult.record_type, recordResult.record),
    };
  }
  const copies = sealFormCopies(fields, fieldResult.data);
  const materialText = sealFormSummary(fields, fieldResult.data);
  const rows = await sql`INSERT INTO seal_requests
      (user_id, seal_type_id, copies, material_text, remark, pipeline_id, project_id, fund_id, flow_id, status, attachments, form_data, form_fields)
    VALUES (${req.user.id}, ${null}, ${copies}, ${materialText}, ${null},
      ${null}, ${project_id || null}, ${fund_id || flow.link_fund_id || null},
      ${flowId}, 'pending', ${sql.json(files)}, ${sql.json(savedFormData)}, ${sql.json(fields)}) RETURNING *`;
  const started = await startApproval('seal', rows[0].id, files, req.user.id, flowId);
  if (!started.ok) {
    await sql`DELETE FROM seal_requests WHERE id = ${rows[0].id}`;
    return res.status(400).json({ error: started.error });
  }
  res.status(201).json({ data: rows[0], approval_steps: started.steps });
}));

// 发起人修改用印申请：仅待审批且尚无节点处理结果时可编辑，审批流程不变
app.patch('/api/seal/requests/:id', auth, perm('seal'), wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM seal_requests WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '用印申请不存在' });
  const existing = rows[0];
  if (existing.user_id !== req.user.id) return res.status(403).json({ error: '只有该用印申请的发起人可以编辑' });
  if (existing.status !== 'pending') return res.status(400).json({ error: '该用印申请已结束，不能再编辑' });
  const nodes = await sql`SELECT status FROM approval_records
    WHERE business_type = 'seal' AND business_id = ${req.params.id} ORDER BY step_order`;
  if (nodes.some((n) => n.status === 'approved' || n.status === 'rejected')) {
    return res.status(400).json({ error: '审批已开始处理，不能再编辑用印申请' });
  }
  const { project_id, fund_id, entity_id, link_record_id, attachments, form_data } = req.body || {};
  const flowRows = existing.flow_id
    ? await sql`SELECT * FROM approval_flows WHERE id = ${existing.flow_id} AND status = 'active'`
    : await sql`SELECT f.* FROM approval_records r
      JOIN approval_flows f ON f.id = r.flow_id
      WHERE r.business_type = 'seal' AND r.business_id = ${req.params.id}
      ORDER BY r.step_order LIMIT 1`;
  const flow = decorateFlow(flowRows[0] || null);
  if (!flow) return res.status(400).json({ error: '该用印申请没有可用的审批流配置，无法继续编辑' });
  const linkageError = await validateSealLinkage(flow, project_id, fund_id);
  if (linkageError) return res.status(400).json({ error: linkageError });
  const existingRecord = existing.form_data && existing.form_data.__link_record ? existing.form_data.__link_record : null;
  const recordResult = await validateSealRecordLink(flow, link_record_id || (existingRecord && existingRecord.id), req.user);
  if (recordResult.error) return res.status(400).json({ error: recordResult.error });
  const existingEntity = existing.form_data && existing.form_data.__link_entity ? existing.form_data.__link_entity : null;
  const entityResult = await validateSealEntity(flow, entity_id || (existingEntity && existingEntity.id));
  if (entityResult.error) return res.status(400).json({ error: entityResult.error });
  const fieldResult = validateSealFormData(flow, form_data);
  if (fieldResult.error) return res.status(400).json({ error: fieldResult.error });
  const fields = Array.isArray(flow.form_fields) ? flow.form_fields : [];
  const files = mergeSealAttachments(attachments, fieldResult.data, fields);
  const savedFormData = { ...fieldResult.data };
  if (entityResult.entity) {
    savedFormData.__link_entity = {
      id: entityResult.entity.id,
      name: entityResult.entity.name,
      type: flow.link_entity_type,
    };
  }
  if (recordResult.record) {
    savedFormData.__link_record = {
      id: recordResult.record.id,
      type: recordResult.record_type,
      label: recordResult.record_label,
      name: balanceRecordLabel(recordResult.record_type, recordResult.record),
    };
  }
  const copies = sealFormCopies(fields, fieldResult.data);
  const materialText = sealFormSummary(fields, fieldResult.data);
  const updated = await sql`UPDATE seal_requests SET
      seal_type_id = ${existing.seal_type_id || null},
      copies = ${copies},
      material_text = ${materialText},
      remark = ${existing.remark || null},
      pipeline_id = ${existing.pipeline_id || null},
      project_id = ${project_id || null},
      fund_id = ${fund_id || flow.link_fund_id || null},
      attachments = ${sql.json(files)},
      form_data = ${sql.json(savedFormData)},
      form_fields = ${sql.json(fields)},
      updated_at = now()
    WHERE id = ${req.params.id} RETURNING *`;
  res.json({ data: updated[0] });
}));

// ---------------------------------------------------------------- 附件上传
app.post('/api/upload', auth, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '未收到文件' });
  const original = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  res.status(201).json({ file_url: '/uploads/' + req.file.filename, file_name: original, size: req.file.size });
}));

// 每个账号的审批角色审批人（按审批角色类别维护有序账号列表，只允许活跃账号）
app.get('/api/user-approvers', auth, perm('account_admin'), wrap(async (req, res) => {
  res.json({ data: readUserApprovers(), roles: APPROVER_ROLES, mins: APPROVER_MIN });
}));
app.get('/api/user-approvers/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const map = readUserApprovers();
  res.json({ data: map[req.params.id] || {} });
}));
app.put('/api/user-approvers/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const uuidRe0 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRe0.test(req.params.id)) return res.status(404).json({ error: '账号不存在' });
  const target = (await sql`SELECT id, full_name, role, status FROM oa_users WHERE id = ${req.params.id}`)[0];
  if (!target) return res.status(404).json({ error: '账号不存在' });
  const input = req.body?.config;
  if (!input || typeof input !== 'object') return res.status(400).json({ error: '配置格式不正确' });

  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const clean = {};
  for (const role of Object.keys(input)) {
    if (!APPROVER_ROLES.includes(role)) return res.status(400).json({ error: `审批类别无效：${role}` });
  }
  for (const role of APPROVER_ROLES) {
    const ids = Array.isArray(input[role]) ? input[role] : [];
    const unique = [...new Set(ids.filter((x) => typeof x === 'string' && x))];
    if (!unique.length) continue;
    if (unique.some((id) => !uuidRe.test(id))) return res.status(400).json({ error: '审批账号格式不正确' });
    const rows = await sql`SELECT id, full_name, status, role FROM oa_users WHERE id IN ${sql(unique)}`;
    const inactive = unique.filter((id) => !rows.some((u) => u.id === id && u.status === 'active'));
    if (inactive.length) {
      const names = inactive.map((id) => rows.find((u) => u.id === id)?.full_name || id).join('、');
      return res.status(400).json({ error: `只能选择活跃账号，以下账号不可用：${names}` });
    }
    const wrongRole = unique.filter((id) => rows.find((u) => u.id === id)?.role !== role);
    if (wrongRole.length) {
      const names = wrongRole.map((id) => rows.find((u) => u.id === id)?.full_name || id).join('、');
      return res.status(400).json({ error: `${ROLE_LABELS[role] || role}类别只能选择同类型账号，以下不符：${names}` });
    }
    clean[role] = unique;
  }

  // 必填人数只作提示，不阻止保存（未配齐时由页面显示警示）
  const mins = APPROVER_MIN[target.role] || {};
  const lacking = Object.keys(mins).filter((role) => (clean[role] || []).length < mins[role]);

  const map = readUserApprovers();
  if (Object.keys(clean).length) map[target.id] = clean; else delete map[target.id];
  writeUserApprovers(map);
  res.json({ data: clean, warnings: lacking.map((role) => `${ROLE_LABELS[role] || role}建议至少 ${mins[role]} 名，当前未配齐`) });
}));

// 按"直属上级 / 最终上级 / 本人 / 指定人员"展开为具体人员的多级节点
async function supervisorIdOf(userId) {
  const row = (await sql`SELECT supervisor_id FROM oa_users WHERE id = ${userId}`)[0];
  return row ? row.supervisor_id : null;
}

async function finalSupervisorIdOf(userId) {
  let cursor = await supervisorIdOf(userId);
  let final = null;
  for (let i = 0; i < 30 && cursor; i += 1) {
    final = cursor;
    const next = await supervisorIdOf(cursor);
    if (!next || next === cursor) break;
    cursor = next;
  }
  return final;
}

async function resolveFlowApproverId(step, submitterId) {
  const role = step.approver_role;
  if (role === 'applicant') return submitterId;
  if (role === 'direct_supervisor') return supervisorIdOf(submitterId);
  if (role === 'final_supervisor') return finalSupervisorIdOf(submitterId);
  return null;
}

function mergePreviewSteps(configured, expanded) {
  const byOrder = new Map((Array.isArray(expanded) ? expanded : []).map((s, i) => [Number(s.step_order) || i + 1, s]));
  return (Array.isArray(configured) ? configured : []).map((s, i) => byOrder.get(Number(s.step_order) || i + 1) || s);
}

async function expandStepsByRoleApprovers(steps, submitterId) {
  const map = submitterId ? readUserApprovers()[submitterId] || {} : {};
  const out = [];
  for (const s of steps) {
    if (s.approver_user_id) {
      const person = (await sql`SELECT full_name FROM oa_users WHERE id = ${s.approver_user_id}`)[0];
      out.push({ ...s, approver_name: person ? person.full_name : '指定审批人' });
      continue;
    }
    if (FLOW_SPECIAL_APPROVERS.includes(s.approver_role)) {
      const approverId = await resolveFlowApproverId(s, submitterId);
      if (approverId) {
        const person = (await sql`SELECT full_name FROM oa_users WHERE id = ${approverId}`)[0];
        out.push({
          ...s,
          approver_role: null,
          approver_user_id: approverId,
          approver_name: person ? person.full_name : '本人',
          step_name: `${s.step_name || '审批'}（${person ? person.full_name : '本人'}）`,
        });
      }
      continue;
    }
    const ids = s.approver_role ? (map[s.approver_role] || []) : [];
    if (s.approver_role && !s.approver_user_id && ids.length) {
      const users = await sql`SELECT id, full_name, status, role FROM oa_users WHERE id IN ${sql(ids)}`;
      const ordered = ids.map((id) => users.find((u) => u.id === id && u.status === 'active')).filter(Boolean);
      if (ordered.length) {
        for (const u of ordered) {
          out.push({ ...s, approver_role: null, approver_user_id: u.id, approver_name: u.full_name, step_name: `${s.step_name || '审批'}（${u.full_name}）` });
        }
        continue;
      }
    }
    out.push(s);
  }
  return out;
}

// 审批链预览（只读，不产生数据）：查看某业务类型实际会走哪些节点、发给谁
app.get('/api/approval-preview', auth, perm('flow_admin'), wrap(async (req, res) => {
  const type = String(req.query.type || '');
  if (!APPROVABLE[type]) return res.status(400).json({ error: '业务类型无效' });
  const submitterId = String(req.query.user_id || req.user.id);
  const cfg = await getActiveFlow(type, req.query.flow_id ? String(req.query.flow_id) : null, submitterId);
  if (!cfg || !cfg.steps.length) {
    return res.json({ data: { configured: false, flow: null, steps: [], message: '该业务未配置审批流，请联系管理员在「审批流设置」中配置' } });
  }
  const expanded = await expandStepsByRoleApprovers(cfg.steps, submitterId);
  const previewSteps = mergePreviewSteps(cfg.steps, expanded);
  res.json({
    data: {
      configured: true, flow: cfg.flow.name, submitter_id: submitterId,
      steps: previewSteps.map((s, i) => ({
        order: i + 1, name: s.step_name || `第 ${i + 1} 级审批`,
        approver_role: s.approver_role, approver_user_id: s.approver_user_id,
        requires_attachment: Boolean(s.requires_attachment), requires_remark: Boolean(s.requires_remark),
      })),
    },
  });
}));

// 审批流表单预览：按关联筛选条件返回可选项
app.post('/api/approval-flows/link-options', auth, perm('flow_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const type = String(b.link_flow_type || '');
  const fields = FLOW_RECORD_FILTER_FIELDS[type] || [];
  const filters = [];
  for (const raw of (Array.isArray(b.link_record_filters) ? b.link_record_filters : [])) {
    const field = fields.find((f) => f.key === raw.field);
    if (!field) continue;
    const filter = { ...raw, __allowedUserIds: null };
    if (field.type === 'user') filter.__allowedUserIds = await resolveUserFilterIds(filter, req.user);
    filters.push({ field, filter });
  }
  let records = [];
  if (type) {
    const rows = await loadBalanceRecords(type);
    records = rows
      .filter((row) => filters.every(({ field, filter }) => recordValueMatches(
        field,
        filter,
        field.type === 'user' ? row.user_id : row[filter.field]
      )))
      .slice(0, 100)
      .map((row) => ({ id: row.id, label: balanceRecordLabel(type, row) }));
  }

  const projectStages = Array.isArray(b.link_project_stages) ? b.link_project_stages.filter(Boolean) : [];
  let projects = await sql`SELECT id, name, stage FROM projects ORDER BY created_at DESC NULLS LAST`;
  if (projectStages.length) projects = projects.filter((p) => projectStages.includes(p.stage));
  projects = projects.slice(0, 100).map((p) => ({
    id: p.id,
    label: `${p.name || '未命名项目'}${p.stage ? ` · ${p.stage}` : ''}`,
  }));

  const fundStages = Array.isArray(b.link_fund_stages) ? b.link_fund_stages.filter(Boolean) : [];
  let funds = await sql`SELECT id, name, short_name, lifecycle_stage FROM funds WHERE status = 'active' ORDER BY created_at DESC NULLS LAST`;
  if (fundStages.length) funds = funds.filter((f) => fundStages.includes(f.lifecycle_stage));
  funds = funds.slice(0, 100).map((f) => ({
    id: f.id,
    label: `${f.short_name || f.name || '未命名基金'}${f.lifecycle_stage ? ` · ${f.lifecycle_stage}` : ''}`,
  }));

  let entities = [];
  if (b.link_entity_type) {
    const rows = await sealEntityOptions({
      link_entity_enabled: true,
      link_entity_type: b.link_entity_type,
      link_entity_filters: Array.isArray(b.link_entity_filters) ? b.link_entity_filters : [],
    });
    entities = rows.slice(0, 100).map((x) => ({ id: x.id, label: x.name || '未命名主体' }));
  }

  res.json({ data: { records, projects, funds, entities } });
}));

// ---------------------------------------------------------------- 统一审批
const APPROVABLE = {
  leave: { table: 'leave_requests', perm: 'leave', label: '请假' },
  leave_proof: { table: 'leave_requests', perm: 'leave', label: '请假（证明材料）' },
  makeup: { table: 'makeup_requests', perm: 'attendance', label: '补卡' },
  outside: { table: 'outside_records', perm: 'outside', label: '外出/居家办公' },
  business_trip: { table: 'business_trips', perm: 'business_trip', label: '出差' },
  seal: { table: 'seal_requests', perm: 'seal', label: '用印' },
  travel_expense: { table: 'expense_claims', perm: 'expense', label: '差旅报销' },
  general_expense: { table: 'expense_claims', perm: 'expense', label: '一般报销' },
  expense: { table: 'expense_claims', perm: 'expense', label: '报销' },
  fund_transaction_change: { table: 'fund_transaction_requests', perm: 'fund_transaction', label: '基金交易变更' },
  general_approval: { table: 'general_approval_requests', perm: null, label: '通用审批' },
};
const CALENDAR_APPROVED_TYPES = { leave: 'leave', leave_proof: 'leave', outside: 'outside', business_trip: 'trip' };
const calendarAt = (date, hhmm) => new Date(`${date}T${hhmm}:00+08:00`);

// 审批通过后把请假 / 外出 / 出差补成日程；已有同名关联日程时不重复创建
async function syncApprovedRequestToCalendar(type, id) {
  const kind = CALENDAR_APPROVED_TYPES[type];
  if (!kind) return null;
  const existing = await sql`SELECT id FROM calendar_events
    WHERE request_type = ${kind} AND request_id = ${id} LIMIT 1`;
  if (existing.length) return existing[0].id;

  let row;
  let title = '';
  let start = null;
  let end = null;
  let location = null;
  let note = null;

  if (kind === 'leave') {
    [row] = await sql`SELECT l.user_id, l.start_date::text AS start_date, l.end_date::text AS end_date,
        l.period_start, l.period_end, l.reason, lt.name AS leave_type
      FROM leave_requests l LEFT JOIN leave_types lt ON lt.id = l.leave_type_id
      WHERE l.id = ${id} AND l.status = 'approved'`;
    if (!row) return null;
    title = `请假${row.leave_type ? ` · ${row.leave_type}` : ''}`;
    start = calendarAt(row.start_date, row.period_start === 'pm' ? '13:30' : '09:00');
    end = calendarAt(row.end_date, row.period_end === 'am' ? '12:00' : '18:30');
    note = row.reason || null;
  } else if (kind === 'outside') {
    [row] = await sql`SELECT user_id, start_time, end_time, mode, reason
      FROM outside_records WHERE id = ${id} AND status = 'approved'`;
    if (!row) return null;
    title = row.mode === 'home' ? '居家办公' : '外出';
    start = new Date(row.start_time);
    end = new Date(row.end_time);
    const loc = String(row.reason || '').match(/地点[：:]\s*([^；;]+)/);
    if (loc) location = loc[1].trim();
    note = row.reason || null;
  } else {
    [row] = await sql`SELECT user_id, start_date::text AS start_date, end_date::text AS end_date,
        period_start, period_end, destination, reason
      FROM business_trips WHERE id = ${id} AND status = 'approved'`;
    if (!row) return null;
    title = `出差${row.destination ? ` · ${row.destination}` : ''}`;
    start = calendarAt(row.start_date, row.period_start === 'pm' ? '13:30' : '09:00');
    end = calendarAt(row.end_date, row.period_end === 'am' ? '12:00' : '18:30');
    location = row.destination || null;
    note = row.reason || null;
  }

  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return null;
  const inserted = await sql`INSERT INTO calendar_events
    (user_id, title, event_type, start_at, end_at, all_day, location, request_type, request_id, note, reminder_minutes)
    VALUES (${row.user_id}, ${title}, ${kind}, ${start}, ${end}, false, ${location}, ${kind}, ${id}, ${note}, 0)
    RETURNING id`;
  return inserted[0] ? inserted[0].id : null;
}

const LINKED_RECORD_TABLES = {
  attendance: 'attendance_records',
  makeup: 'makeup_requests',
  leave: 'leave_requests',
  outside: 'outside_records',
  business_trip: 'business_trips',
  expense: 'expense_claims',
  seal: 'seal_requests',
  fund_transaction_change: 'fund_transaction_requests',
  investment_initiation_vote: 'investment_initiation_votes',
  investment_decision_vote: 'investment_decision_votes',
  investment_exit_vote: 'investment_exit_votes',
  leave_quota: 'leave_quota_rules',
};
const splitLinkedFlowIds = (value) => String(value || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean);
const joinLinkedFlowIds = (ids) => [...new Set(ids)].join(',');
const approvalRecordType = (type) => {
  if (type === 'leave_proof') return 'leave';
  if (['travel_expense', 'general_expense', 'expense'].includes(type)) return 'expense';
  return type;
};
async function resolveLinkedRecords(type, businessId, linkType) {
  if (!linkType) return null;
  if (linkType === approvalRecordType(type) && APPROVABLE[type]) {
    return { table: APPROVABLE[type].table, ids: [businessId], label: FLOW_RECORD_LABELS[linkType] || linkType };
  }
  if (type === 'makeup' && linkType === 'attendance') {
    const row = (await sql`SELECT attendance_record_id FROM makeup_requests WHERE id = ${businessId}`)[0];
    return row?.attendance_record_id
      ? { table: 'attendance_records', ids: [row.attendance_record_id], label: FLOW_RECORD_LABELS.attendance }
      : null;
  }
  if (['travel_expense', 'general_expense', 'expense'].includes(type) && linkType === 'business_trip') {
    const row = (await sql`SELECT business_trip_id, business_trip_ids FROM expense_claims WHERE id = ${businessId}`)[0];
    const ids = Array.isArray(row?.business_trip_ids) ? row.business_trip_ids.filter(Boolean) : (row?.business_trip_id ? [row.business_trip_id] : []);
    return ids.length ? { table: 'business_trips', ids: [...new Set(ids)], label: FLOW_RECORD_LABELS.business_trip } : null;
  }
  // 发起页显式选择的关联记录：以表单快照中的 __link_record 为准，支持用印→投票等跨业务关联
  if (APPROVABLE[type]?.table) {
    const row = (await sql`SELECT form_data FROM ${sql(APPROVABLE[type].table)} WHERE id = ${businessId}`)[0];
    const meta = row?.form_data && typeof row.form_data === 'object' ? row.form_data.__link_record : null;
    if (meta && meta.id && String(meta.type || '') === String(linkType)) {
      return {
        table: LINKED_RECORD_TABLES[linkType],
        ids: [meta.id],
        label: meta.label || FLOW_RECORD_LABELS[linkType] || linkType,
      };
    }
  }
  return null;
}
async function markUniqueLinkedRecord(type, businessId, flow) {
  if (!flow?.link_flow_enabled || !flow.link_flow_unique || !flow.link_flow_type) return { ok: true };
  const target = await resolveLinkedRecords(type, businessId, flow.link_flow_type);
  if (!target || !target.ids.length) return { ok: true };
  const rows = await sql`SELECT id, linked_approval_flow_ids FROM ${sql(target.table)} WHERE id IN ${sql(target.ids)}`;
  const existingIds = [...new Set(rows.flatMap((r) => splitLinkedFlowIds(r.linked_approval_flow_ids)))];
  let sameClass = false;
  if (existingIds.length) {
    const priorFlows = await sql`SELECT id, business_type FROM approval_flows WHERE id IN ${sql(existingIds)}`;
    sameClass = priorFlows.some((f) => f.business_type === flow.business_type);
  }
  if (existingIds.includes(String(flow.id)) || sameClass) {
    return { ok: false, error: `选中的${target.label || '记录'}已被本类审批流关联，不能重复发起` };
  }
  for (const row of rows) {
    const next = joinLinkedFlowIds([...splitLinkedFlowIds(row.linked_approval_flow_ids), String(flow.id)]);
    await sql`UPDATE ${sql(target.table)} SET linked_approval_flow_ids = ${next} WHERE id = ${row.id}`;
  }
  return { ok: true };
}
async function clearLinkedRecordMark(type, businessId, flow) {
  if (!flow?.link_flow_type) return;
  const target = await resolveLinkedRecords(type, businessId, flow.link_flow_type);
  if (!target || !target.ids.length) return;
  const rows = await sql`SELECT id, linked_approval_flow_ids FROM ${sql(target.table)} WHERE id IN ${sql(target.ids)}`;
  for (const row of rows) {
    const current = splitLinkedFlowIds(row.linked_approval_flow_ids);
    if (!current.includes(String(flow.id))) continue;
    const next = joinLinkedFlowIds(current.filter((id) => id !== String(flow.id)));
    await sql`UPDATE ${sql(target.table)} SET linked_approval_flow_ids = ${next} WHERE id = ${row.id}`;
  }
}
/* ---------------------------------------------------------------- 通用审批：表单与余额扣减 */
// 考勤关联记录：既有实际打卡，也包含台账口径下“应打卡但无记录”的缺卡周期
async function loadAttendanceCandidateRecords() {
  const today = cnParts();
  const [yy, mm, dd] = today.date.split('-').map(Number);
  const from = new Date(Date.UTC(yy, mm - 1, dd - 59));
  const fromDate = `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, '0')}-${String(from.getUTCDate()).padStart(2, '0')}`;
  const members = await sql`SELECT r.id AS rule_id, r.name AS rule_name, r.punch_type,
      r.punch_start_time, r.punch_end_time, r.work_deadline_time, r.off_work_end_time,
      u.id AS user_id, u.full_name AS user_name
    FROM attendance_rules r
    JOIN attendance_rule_members m ON m.rule_id = r.id
    JOIN oa_users u ON u.id = m.user_id
    WHERE r.status = 'active' AND u.status = 'active'
    ORDER BY u.full_name, r.punch_type`;
  const exempt = new Set((await sql`SELECT m.user_id FROM attendance_exempt_groups eg
    JOIN user_group_members m ON m.group_id = eg.group_id
    JOIN oa_users u ON u.id = m.user_id WHERE u.status = 'active'`).map((r) => r.user_id));
  const records = await sql`SELECT a.id, a.user_id, a.punch_date::text AS punch_date, a.punch_type,
      a.status AS result, a.rule_id, r.name AS rule_name, u.full_name AS user_name
    FROM attendance_records a
    LEFT JOIN attendance_rules r ON r.id = a.rule_id
    LEFT JOIN oa_users u ON u.id = a.user_id
    WHERE a.punch_date >= ${fromDate}
    ORDER BY a.punch_date DESC, a.created_at DESC`;
  const makeups = await sql`SELECT id, user_id, punch_date::text AS d, punch_type, status
    FROM makeup_requests WHERE punch_date >= ${fromDate} AND status IN ('pending', 'approved')`;
  const makeupMap = new Map();
  for (const m of makeups) makeupMap.set(`${m.user_id}|${m.d}|${ATT_PUNCH_OUT(m.punch_type)}`, m);
  const recSet = new Set(records.map((r) => `${r.user_id}|${r.punch_date}|${ATT_PUNCH_OUT(r.punch_type)}`));
  const seen = new Set();
  const rows = [];
  const push = (row) => {
    const key = `${row.user_id}|${row.punch_date}|${row.punch_type}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  };
  for (const r of records) {
    push({
      id: r.id,
      user_id: r.user_id,
      punch_date: r.punch_date,
      punch_type: ATT_PUNCH_OUT(r.punch_type),
      result: r.result,
      rule_id: r.rule_id,
      rule_name: r.rule_name || '未分组',
      user_name: r.user_name,
      makeup_status: null,
    });
  }
  const membership = new Set();
  for (const m of members) {
    if (exempt.has(m.user_id)) continue;
    const membershipKey = `${m.user_id}|${m.rule_id}`;
    if (membership.has(membershipKey)) continue;
    membership.add(membershipKey);
    for (let i = 59; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(yy, mm - 1, dd - i));
      const date = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      const weekday = dt.getUTCDay();
      if (weekday < 1 || weekday > 5) continue;
      const type = ATT_PUNCH_OUT(m.punch_type);
      const due = date < today.date || (date === today.date && today.minutes > ATT_PERIOD_END(m));
      if (!due) continue;
      const recKey = `${m.user_id}|${date}|${type}`;
      if (recSet.has(recKey)) continue;
      const mk = makeupMap.get(recKey);
      push({
        id: mk ? `makeup:${mk.id}` : `missing:${m.user_id}:${date}:${type}`,
        user_id: m.user_id,
        punch_date: date,
        punch_type: type,
        result: mk ? 'makeup' : 'missing',
        rule_id: m.rule_id,
        rule_name: m.rule_name || '未分组',
        user_name: m.user_name,
        makeup_status: mk ? mk.status : null,
      });
    }
  }
  rows.sort((a, b) => {
    if (a.punch_date !== b.punch_date) return a.punch_date < b.punch_date ? 1 : -1;
    return String(a.user_name || '').localeCompare(String(b.user_name || ''), 'zh-CN');
  });
  return rows;
}

async function loadBalanceRecords(type) {
  if (type === 'attendance') {
    return loadAttendanceCandidateRecords();
  }
  if (type === 'makeup') {
    return sql`SELECT m.id, m.user_id, m.punch_date, m.punch_type, m.status,
        r.name AS rule_name, u.full_name AS user_name
      FROM makeup_requests m
      LEFT JOIN attendance_rules r ON r.id = m.attendance_rule_id
      LEFT JOIN oa_users u ON u.id = m.user_id
      ORDER BY m.created_at DESC`;
  }
  if (type === 'leave') {
    return sql`SELECT l.id, l.user_id, l.start_date, l.end_date, l.days, l.status,
        lt.name AS leave_type, u.full_name AS user_name
      FROM leave_requests l
      LEFT JOIN leave_types lt ON lt.id = l.leave_type_id
      LEFT JOIN oa_users u ON u.id = l.user_id
      ORDER BY l.created_at DESC`;
  }
  if (type === 'outside') {
    return sql`SELECT o.id, o.user_id, o.mode, o.start_time, o.end_time, o.status,
        u.full_name AS user_name
      FROM outside_records o LEFT JOIN oa_users u ON u.id = o.user_id
      ORDER BY o.created_at DESC`;
  }
  if (type === 'business_trip') {
    return sql`SELECT b.id, b.user_id, b.destination, b.start_date, b.end_date, b.status,
        u.full_name AS user_name
      FROM business_trips b LEFT JOIN oa_users u ON u.id = b.user_id
      ORDER BY b.created_at DESC`;
  }
  if (type === 'expense') {
    return sql`SELECT e.id, e.user_id, e.claim_type, COALESCE(c.full_name, c.short_name) AS entity_name,
        e.total_amount, e.status, u.full_name AS user_name
      FROM expense_claims e
      LEFT JOIN companies c ON c.id = e.company_entity_id
      LEFT JOIN oa_users u ON u.id = e.user_id
      ORDER BY e.created_at DESC`;
  }
  if (type === 'seal') {
    return sql`SELECT s.id, s.user_id, s.copies, s.status, st.name AS seal_type,
        u.full_name AS user_name
      FROM seal_requests s
      LEFT JOIN seal_types st ON st.id = s.seal_type_id
      LEFT JOIN oa_users u ON u.id = s.user_id
      ORDER BY s.created_at DESC`;
  }
  if (type === 'fund_transaction_change') {
    return sql`SELECT r.id, r.user_id, r.status, t.trade_type, t.amount, f.name AS fund_name,
        u.full_name AS user_name
      FROM fund_transaction_requests r
      LEFT JOIN fund_transactions t ON t.id = r.transaction_id
      LEFT JOIN funds f ON f.id = t.fund_id
      LEFT JOIN oa_users u ON u.id = r.user_id
      ORDER BY r.created_at DESC`;
  }
  if (type === 'investment_initiation_vote') {
    return sql`SELECT id, project_name, round, valuation, investment_amount, vote_date, vote_result,
        linked_approval_flow_ids
      FROM investment_initiation_votes
      ORDER BY vote_date DESC, created_at DESC`;
  }
  if (type === 'investment_decision_vote') {
    return sql`SELECT id, project_name, round, valuation, investment_amount, vote_date, vote_result,
        linked_approval_flow_ids
      FROM investment_decision_votes
      ORDER BY vote_date DESC, created_at DESC`;
  }
  if (type === 'investment_exit_vote') {
    return sql`SELECT id, project_name, valuation, shares_to_sell, vote_date, vote_result,
        linked_approval_flow_ids
      FROM investment_exit_votes
      ORDER BY vote_date DESC, created_at DESC`;
  }
  if (type === 'leave_quota') {
    return sql`SELECT r.id, r.user_id, u.full_name AS user_name, r.leave_type_id,
        lt.name AS leave_type, lt.code AS leave_type_code,
        r.carry_days, r.current_days, r.annual_days, r.next_year, r.next_year_days
      FROM leave_quota_rules r
      JOIN oa_users u ON u.id = r.user_id
      JOIN leave_types lt ON lt.id = r.leave_type_id
      ORDER BY u.full_name, lt.sort_order`;
  }
  return [];
}

function balanceRecordLabel(type, row) {
  if (!row) return '';
  if (type === 'leave') return `${row.leave_type || '请假'} ${fmtD(row.start_date)} ~ ${fmtD(row.end_date)}`;
  if (type === 'attendance') {
    const st = row.result || row.status || '';
    const stText = { normal: '正常', late: '迟到', early_leave: '早退', absent: '缺卡', missing: '缺卡', makeup: '补卡' }[st] || '';
    return `${fmtD(row.punch_date)} ${row.punch_type === 'check_in' ? '上班' : '下班'}${stText ? ` · ${stText}` : ''}`;
  }
  if (type === 'makeup') return `补卡 ${fmtD(row.punch_date)} ${row.punch_type === 'in' ? '上班' : '下班'}`;
  if (type === 'outside') return `${row.mode === 'home' ? '居家' : '外出'} ${fmtDT(row.start_time)}`;
  if (type === 'business_trip') return `出差 ${row.destination || ''} ${fmtD(row.start_date)}`;
  if (type === 'expense') return `报销 ¥${Number(row.total_amount || 0).toFixed(2)}`;
  if (type === 'seal') return `用印 ${row.seal_type || ''} ${row.copies || 0} 份`;
  if (type === 'fund_transaction_change') return `基金交易 ${row.fund_name || ''} ${row.trade_type || ''}`;
  if (type === 'investment_initiation_vote') return `投资立项 ${row.project_name || ''} ${row.round || ''} ${fmtD(row.vote_date)}${row.vote_result ? ` · ${row.vote_result}` : ''}`;
  if (type === 'investment_decision_vote') return `投资投决 ${row.project_name || ''} ${row.round || ''} ${fmtD(row.vote_date)}${row.vote_result ? ` · ${row.vote_result}` : ''}`;
  if (type === 'investment_exit_vote') return `退出投决 ${row.project_name || ''} ${fmtD(row.vote_date)}${row.vote_result ? ` · ${row.vote_result}` : ''}`;
  if (type === 'leave_quota') return `${row.user_name || ''} · ${row.leave_type || '假期'}余额`;
  return String(row.id || '').slice(0, 8);
}

async function supervisorChain(userId) {
  const chain = [];
  let current = userId;
  for (let i = 0; i < 20 && current; i += 1) {
    const row = (await sql`SELECT id, supervisor_id FROM oa_users WHERE id = ${current}`)[0];
    if (!row || !row.supervisor_id) break;
    chain.push(row.supervisor_id);
    current = row.supervisor_id;
  }
  return chain;
}

async function resolveUserFilterIds(filter, currentUser) {
  if (filter.op === 'in_group') {
    return new Set((await sql`SELECT user_id FROM user_group_members WHERE group_id = ${filter.value}`).map((r) => String(r.user_id)));
  }
  if (filter.op === 'has_role') {
    return new Set((await sql`SELECT id FROM oa_users WHERE role = ${filter.value} AND status = 'active'`).map((r) => String(r.id)));
  }
  if (filter.op === 'in_users') {
    return new Set((Array.isArray(filter.value) ? filter.value : []).map((id) => String(id)));
  }
  if (filter.op === 'self') {
    if (filter.value === 'direct_supervisor') {
      const chain = await supervisorChain(currentUser.id);
      return new Set(chain.length ? [String(chain[0])] : []);
    }
    if (filter.value === 'final_supervisor') {
      const chain = await supervisorChain(currentUser.id);
      return new Set(chain.length ? [String(chain[chain.length - 1])] : []);
    }
    return new Set([String(currentUser.id)]);
  }
  return new Set();
}

function recordValueMatches(field, filter, value) {
  if (field?.type === 'user') return Boolean(filter.__allowedUserIds?.has(String(value)));
  if (filter.op === 'empty') return value == null || String(value).trim() === '' || (Array.isArray(value) && !value.length);
  if (filter.op === 'not_empty') return !(value == null || String(value).trim() === '' || (Array.isArray(value) && !value.length));
  if (field?.type === 'tag') {
    const selected = Array.isArray(filter.value) ? filter.value.map(String) : [String(filter.value || '')];
    const has = selected.includes(String(value || ''));
    return filter.op === 'not_in' ? !has : has;
  }
  if (field?.type === 'text') {
    const text = String(value || '');
    const needle = String(filter.value || '');
    if (filter.op === 'contains') return text.includes(needle);
    if (filter.op === 'not_contains') return !text.includes(needle);
  }
  if (field?.type === 'number') {
    const left = Number(value);
    const right = Number(filter.value);
    if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
    if (filter.op === 'gt') return left > right;
    if (filter.op === 'gte') return left >= right;
    if (filter.op === 'eq') return Math.abs(left - right) < 1e-9;
    if (filter.op === 'lte') return left <= right;
    if (filter.op === 'lt') return left < right;
  }
  if (field?.type === 'bool') return String(Boolean(value)) === String(filter.value === true || filter.value === 'true');
  if (field?.type === 'date') {
    const left = value ? new Date(value).getTime() : NaN;
    const right = filter.value ? new Date(filter.value).getTime() : NaN;
    if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
    if (filter.op === 'gt') return left > right;
    if (filter.op === 'gte') return left >= right;
    if (filter.op === 'eq') return left === right;
    if (filter.op === 'lte') return left <= right;
    if (filter.op === 'lt') return left < right;
  }
  return false;
}

async function resolveBalanceRule(rule, currentUser) {
  const type = rule.balance_record_type;
  const fieldKey = rule.balance_field;
  const fields = FLOW_RECORD_FILTER_FIELDS[type] || [];
  const numericField = fields.find((f) => f.key === fieldKey && f.type === 'number');
  if (!numericField) return { ok: false, error: '扣减数值字段无效' };
  const filters = [];
  for (const raw of (rule.balance_record_filters || [])) {
    const field = fields.find((f) => f.key === raw.field);
    if (!field) return { ok: false, error: '余额筛选字段无效' };
    const filter = { ...raw, __allowedUserIds: null };
    if (field.type === 'user') filter.__allowedUserIds = await resolveUserFilterIds(filter, currentUser);
    filters.push({ field, filter });
  }
  const rows = await loadBalanceRecords(type);
  const matched = rows.filter((row) => filters.every(({ field, filter }) => (
    recordValueMatches(field, filter, field.type === 'user' ? row.user_id : row[filter.field])
  )));
  if (matched.length !== 1) {
    return {
      ok: false,
      error: matched.length
        ? `余额记录筛选条件匹配到 ${matched.length} 条，必须唯一匹配一条`
        : '余额记录筛选条件未匹配到任何记录',
    };
  }
  const row = matched[0];
  const available = Number(row[fieldKey]);
  if (!Number.isFinite(available)) return { ok: false, error: '余额字段不是有效数值' };
  return {
    ok: true,
    record: row,
    record_type: type,
    record_label: balanceRecordLabel(type, row),
    field_key: fieldKey,
    available,
  };
}

function flowBalanceRulesOf(field) {
  if (!field) return [];
  if (Array.isArray(field.balance_rules) && field.balance_rules.length) {
    return field.balance_rules.map((rule) => ({
      record_type: String(rule?.record_type || '').trim(),
      record_filters: Array.isArray(rule?.record_filters) ? rule.record_filters : [],
      field: String(rule?.field || '').trim(),
    }));
  }
  if (field.balance_record_type) {
    return [{
      record_type: String(field.balance_record_type || '').trim(),
      record_filters: Array.isArray(field.balance_record_filters) ? field.balance_record_filters : [],
      field: String(field.balance_field || '').trim(),
    }];
  }
  return [];
}

async function resolveBalanceRules(field, currentUser) {
  const rules = flowBalanceRulesOf(field);
  if (!rules.length) return { ok: false, error: '未配置扣减项' };
  const sources = [];
  const seen = new Set();
  for (const [index, rule] of rules.entries()) {
    const resolved = await resolveBalanceRule({
      balance_record_type: rule.record_type,
      balance_record_filters: rule.record_filters,
      balance_field: rule.field,
    }, currentUser);
    if (!resolved.ok) return { ok: false, error: `扣减项 ${index + 1}：${resolved.error}` };
    const key = `${resolved.record_type}:${resolved.record.id}:${resolved.field_key}`;
    if (seen.has(key)) return { ok: false, error: `扣减项 ${index + 1} 与其他扣减项重复` };
    seen.add(key);
    sources.push({ ...resolved, order: index + 1 });
  }
  const available = sources.reduce((sum, source) => sum + Math.max(0, Number(source.available) || 0), 0);
  return { ok: true, sources, available };
}

function allocateGeneralDeductions(amount, sources) {
  let remaining = Number(amount);
  const allocations = [];
  for (const source of sources) {
    if (remaining <= 1e-9) break;
    const take = Math.min(Math.max(Number(source.available) || 0, 0), remaining);
    if (take > 1e-9) {
      allocations.push({ source, amount: take });
      remaining -= take;
    }
  }
  return { allocations, remaining: Math.max(remaining, 0) };
}

function generalDeductionAmount(field, value) {
  if (field.type === 'number') return Number(value);
  if (field.type === 'date') return String(value || '').trim() ? 1 : NaN;
  if (field.type === 'date_range_halfday') {
    const { start, end } = halfDayRangeValue(value);
    return approvalDayCount(start.date, end.date, halfDayPeriod(start.period), halfDayPeriod(end.period));
  }
  if (field.type === 'date_range') {
    return approvalDayCount(value?.start, value?.end, 'am', 'pm');
  }
  return NaN;
}

function generalDeductionUnit(field) {
  if (field.type === 'date' || field.type === 'date_range_halfday' || field.type === 'date_range') return ' 天';
  return flowNumberScaleMeta(flowNumberScaleKey(field.number_scale, field.number_percent, field.unit)).unit;
}

function displayGeneralValue(field, value) {
  if (value == null) return '';
  if (field.type === 'attachment') return (value || []).map((f) => f.name || f.file_name || '').filter(Boolean).join('、');
  if (Array.isArray(value)) return value.map((x) => String(x)).filter(Boolean).join('、');
  if (field.type === 'date_range') return `${value.start || ''} ~ ${value.end || ''}`;
  if (field.type === 'date_range_halfday') return halfDayRangeText(value);
  if (field.type === 'region') return [value.province, value.city].filter(Boolean).join(' / ');
  if (field.type === 'industry') return [value.l1, value.l2, value.l3].filter(Boolean).join(' / ');
  if (field.type === 'table') {
    const rows = Array.isArray(value?.rows) ? value.rows : [];
    const total = value?.summary && value.summary.value != null ? `，汇总 ${value.summary.value}` : '';
    return `表格 · ${rows.length} 行${total}`;
  }
  if (field.type === 'number') {
    const unit = flowNumberScaleMeta(flowNumberScaleKey(field.number_scale, field.number_percent, field.unit)).unit;
    return `${value}${unit}`;
  }
  return String(value);
}

function normalizeGeneralForm(fields, input) {
  const values = {};
  const snapshot = [];
  const attachments = [];
  for (const field of fields) {
    const raw = input?.[field.id];
    let value = raw;
    if (field.type === 'text' || field.type === 'textarea') {
      value = String(raw == null ? '' : raw).trim();
    } else if (field.type === 'number') {
      value = raw === '' || raw == null ? null : Number(raw);
      if (value != null && !Number.isFinite(value)) return { error: `“${field.label}”请填写有效数字` };
      if (value != null) {
        const ruleError = flowNumberRuleError(field, value);
        if (ruleError) return { error: ruleError };
      }
    } else if (field.type === 'select') {
      if (Array.isArray(raw)) value = raw[0];
      value = String(value == null ? '' : value).trim();
      if (value && !(field.options || []).includes(value)) return { error: `“${field.label}”选项无效` };
    } else if (field.type === 'multiselect') {
      const list = Array.isArray(raw) ? raw : (raw == null || raw === '' ? [] : [raw]);
      value = [...new Set(list.map((x) => String(x == null ? '' : x).trim()).filter(Boolean))];
      const allowed = new Set((field.options || []).map(String));
      const invalid = value.find((x) => !allowed.has(x));
      if (invalid) return { error: `“${field.label}”选项无效：${invalid}` };
    } else if (field.type === 'date') {
      value = String(raw == null ? '' : raw).trim();
      if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { error: `“${field.label}”日期格式无效` };
    } else if (field.type === 'time') {
      value = String(raw == null ? '' : raw).trim();
      if (value && !/^(?:[01]\d|2[0-3]):(00|30)$/.test(value)) return { error: `“${field.label}”时间必须按半小时选择` };
    } else if (field.type === 'date_range') {
      const start = String(raw?.start ?? raw?.[0] ?? '').trim();
      const end = String(raw?.end ?? raw?.[1] ?? '').trim();
      value = (start || end) ? { start, end } : null;
      if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end)) {
        return { error: `“${field.label}”日期范围无效` };
      }
    } else if (field.type === 'date_range_halfday') {
      const parsed = normalizeHalfDayRange(raw);
      if (parsed.error) return { error: `“${field.label}”${parsed.error}` };
      value = parsed.value;
    } else if (field.type === 'region') {
      const province = String(raw?.province ?? '').trim();
      const city = String(raw?.city ?? '').trim();
      value = (province || city) ? { province, city } : null;
      if (value && (!province || !city)) return { error: `“${field.label}”请完整选择省和市` };
    } else if (field.type === 'industry') {
      const l1 = String(raw?.l1 ?? '').trim();
      const l2 = String(raw?.l2 ?? '').trim();
      const l3 = String(raw?.l3 ?? '').trim();
      value = (l1 || l2 || l3) ? { l1, l2, l3 } : null;
      if (value && (!l1 || !l2 || !l3)) return { error: `“${field.label}”请完整选择三级行业赛道` };
    } else if (field.type === 'table') {
      const normalizedTable = normalizeTableValue(field, raw);
      if (normalizedTable.error) return { error: normalizedTable.error };
      value = normalizedTable.data;
    } else if (field.type === 'attachment') {
      value = (Array.isArray(raw) ? raw : (raw ? [raw] : []))
        .map((x) => (typeof x === 'string' ? { file_url: x, name: x.split('/').pop() } : x))
        .filter((x) => x && x.file_url);
      attachments.push(...value);
    }
    const empty = value == null
      || (typeof value === 'string' && !value)
      || (Array.isArray(value) && !value.length)
      || (field.type === 'date_range' && !value?.start && !value?.end)
      || (field.type === 'date_range_halfday' && halfDayRangeEmpty(value))
      || (field.type === 'table' && tableValueEmpty(field, value));
    if (field.required && empty) return { error: `请填写“${field.label}”` };
    const notBeforeError = flowNotBeforeError(field, value);
    if (notBeforeError) return { error: notBeforeError };
    const timeError = flowTimeError(field, value);
    if (timeError) return { error: timeError };
    values[field.id] = value;
    snapshot.push({
      field_id: field.id,
      label: field.label,
      type: field.type,
      value,
      display: displayGeneralValue(field, value),
    });
  }
  return { values, snapshot, attachments };
}

async function loadGeneralFlowForUser(flowId, user) {
  const cfg = await getActiveFlow('general_approval', flowId, user.id);
  if (!cfg || !cfg.flow) return { error: '通用审批流不存在或已停用' };
  if (cfg.flow.user_group_id && user.role !== 'super_admin') {
    const member = await sql`SELECT 1 FROM user_group_members WHERE user_id = ${user.id} AND group_id = ${cfg.flow.user_group_id}`;
    if (!member.length) return { error: '你不在该通用审批流的生效用户组内' };
  }
  return cfg;
}

async function refundGeneralApprovalDeductions(requestId, reason) {
  const rows = await sql`SELECT * FROM general_approval_deductions
    WHERE request_id = ${requestId} AND status = 'deducted' ORDER BY created_at`;
  if (!rows.length) return;
  await sql.begin(async (tx) => {
    for (const row of rows) {
      const table = LINKED_RECORD_TABLES[row.record_type];
      if (!table) continue;
      await tx`UPDATE ${tx(table)}
        SET ${tx(row.value_field)} = COALESCE(${tx(row.value_field)}, 0) + ${Number(row.amount)}
        WHERE id = ${row.record_id}`;
      await tx`UPDATE general_approval_deductions
        SET status = 'refunded', refunded_at = now(), refund_reason = ${reason}
        WHERE id = ${row.id} AND status = 'deducted'`;
    }
  });
}

const APPROVAL_STATUS_LABELS = {
  pending: '进行中', approved: '已通过', rejected: '已拒绝', cancelled: '已撤回', withdrawn: '已撤回',
};
const APPROVAL_ENDED_STATUSES = new Set(['approved', 'rejected', 'cancelled', 'withdrawn']);
const msBetween = (a, b) => (a && b ? Math.max(0, new Date(b).getTime() - new Date(a).getTime()) : null);

// 审批流的可变结构统一放在 approval_flows 一行内，且只以这三个 JSONB 字段为准：
//   link_config / form_fields / step_config
// 列表与详情返回前，把 JSON 还原成前端和历史代码使用的扁平字段（只读投影，不再回写列）。
function normalizeFlowLinkConfig(row) {
  const cfg = row && row.link_config && typeof row.link_config === 'object' && !Array.isArray(row.link_config)
    ? row.link_config : {};
  return {
    link_flow_enabled: Boolean(cfg.link_flow_enabled),
    link_flow_type: cfg.link_flow_type || null,
    link_flow_unique: Boolean(cfg.link_flow_unique),
    link_record_filters: Array.isArray(cfg.link_record_filters) ? cfg.link_record_filters : [],
    link_project_enabled: Boolean(cfg.link_project_enabled),
    link_project_pipeline: cfg.link_project_pipeline || null,
    link_project_stages: Array.isArray(cfg.link_project_stages) ? cfg.link_project_stages : [],
    link_fund_enabled: Boolean(cfg.link_fund_enabled),
    link_fund_id: cfg.link_fund_id ? String(cfg.link_fund_id) : null,
    link_fund_stages: Array.isArray(cfg.link_fund_stages) ? cfg.link_fund_stages : [],
    link_entity_enabled: Boolean(cfg.link_entity_enabled),
    link_entity_type: cfg.link_entity_type || null,
    link_entity_filters: Array.isArray(cfg.link_entity_filters) ? cfg.link_entity_filters : [],
  };
}

function decorateFlow(row) {
  if (!row) return row;
  const linkConfig = normalizeFlowLinkConfig(row);
  const formFields = Array.isArray(row.form_fields)
    ? row.form_fields.map((f) => {
      if (!f) return f;
      const next = f && f.type === 'date_range' ? { ...f, type: 'date_range_halfday' } : f;
      if (!next.balance_deduct) return next;
      return { ...next, balance_rules: flowBalanceRulesOf(next) };
    })
    : row.form_fields;
  return { ...row, ...linkConfig, form_fields: formFields, link_config: linkConfig };
}

function buildFlowLinkConfig(d) {
  return {
    link_flow_enabled: Boolean(d.link_flow_enabled),
    link_flow_type: d.link_flow_type || null,
    link_flow_unique: Boolean(d.link_flow_unique),
    link_record_filters: Array.isArray(d.link_record_filters) ? d.link_record_filters : [],
    link_project_enabled: Boolean(d.link_project_enabled),
    link_project_pipeline: d.link_project_pipeline || null,
    link_project_stages: Array.isArray(d.link_project_stages) ? d.link_project_stages : [],
    link_fund_enabled: Boolean(d.link_fund_enabled),
    link_fund_id: d.link_fund_id || null,
    link_fund_stages: Array.isArray(d.link_fund_stages) ? d.link_fund_stages : [],
    link_entity_enabled: Boolean(d.link_entity_enabled),
    link_entity_type: d.link_entity_type || null,
    link_entity_filters: Array.isArray(d.link_entity_filters) ? d.link_entity_filters : [],
  };
}

function buildFlowStepConfig(steps) {
  return (Array.isArray(steps) ? steps : []).map((s, i) => ({
    ...s,
    step_order: i + 1,
  }));
}

async function loadFlowSteps(flow) {
  const configured = Array.isArray(flow?.step_config) ? flow.step_config.filter(Boolean) : [];
  if (!configured.length) return [];
  return configured
    .map((s, i) => ({ ...s, step_order: Number(s.step_order) || i + 1 }))
    .sort((a, b) => a.step_order - b.step_order);
}

async function getActiveFlow(type, flowId, submitterId, leaveTypeCode, subtype) {
  const process = FLOW_PROCESS_BY_BIZ[type] || type;
  if (flowId) {
    const flows = await sql`SELECT * FROM approval_flows WHERE id = ${flowId} AND status = 'active'`;
    if (!flows.length) return null;
    const flow = decorateFlow(flows[0]);
    if (flow.business_type !== process) return null;
    if (leaveTypeCode && flow.leave_type_codes?.length && !flow.leave_type_codes.includes(leaveTypeCode)) return null;
    if (subtype && flow.business_subtype && flow.business_subtype !== subtype) return null;
    if (submitterId && flow.user_group_id) {
      const submitter = (await sql`SELECT role FROM oa_users WHERE id = ${submitterId}`)[0];
      if (!submitter || submitter.role !== 'super_admin') {
        const member = (await sql`SELECT 1 FROM user_group_members WHERE user_id = ${submitterId} AND group_id = ${flow.user_group_id}`).length;
        if (!member) return null;
      }
    }
    const steps = await loadFlowSteps(flow);
    return { flow, steps };
  }
  const flows = (await sql`SELECT * FROM approval_flows WHERE business_type = ${process} AND status = 'active'
    ORDER BY created_at DESC`).map(decorateFlow);
  if (!flows.length) return null;
  let usable = flows;
  if (leaveTypeCode) usable = usable.filter((f) => !f.leave_type_codes || !f.leave_type_codes.length || f.leave_type_codes.includes(leaveTypeCode));
  if (subtype) usable = usable.filter((f) => !f.business_subtype || f.business_subtype === subtype);
  if (submitterId) {
    const submitter = (await sql`SELECT role FROM oa_users WHERE id = ${submitterId}`)[0];
    if (!submitter || submitter.role !== 'super_admin') {
      const groups = new Set((await sql`SELECT group_id FROM user_group_members WHERE user_id = ${submitterId}`).map((r) => r.group_id));
      usable = usable.filter((f) => !f.user_group_id || groups.has(f.user_group_id));
      if (!usable.length) return null;
    }
  }
  const flow = usable[0];
  const steps = await loadFlowSteps(flow);
  return { flow, steps, multiple: usable.length > 1 };
}

async function fetchActiveFlowsForUser(process, user, subtype = null) {
  let rows = await sql`SELECT id, name, business_subtype, user_group_id FROM approval_flows
    WHERE business_type = ${process} AND status = 'active' ORDER BY created_at, name`;
  if (subtype) rows = rows.filter((f) => !f.business_subtype || f.business_subtype === subtype);
  if (!user || user.role === 'super_admin') return rows;
  const groups = new Set((await sql`SELECT group_id FROM user_group_members WHERE user_id = ${user.id}`).map((r) => r.group_id));
  return rows.filter((f) => !f.user_group_id || groups.has(f.user_group_id));
}

// 提交单据时按后台配置的审批流生成审批实例；未配置流程则拒绝提交，不再生成默认节点
async function startApproval(type, businessId, attachments, submitterId, flowId, leaveTypeCode, subtype) {
  const cfg = await getActiveFlow(type, flowId, submitterId, leaveTypeCode, subtype);
  if (cfg && cfg.multiple && !flowId) {
    return { ok: false, error: '存在多条可用审批流，请先选择流程后提交' };
  }
  if (!cfg || !cfg.steps.length) {
    return { ok: false, error: '该业务未配置审批流，请联系管理员在「审批流设置」中配置' };
  }
  {
    const expanded = await expandStepsByRoleApprovers(cfg.steps, submitterId);
    if (!expanded.length) return { ok: false, error: '审批流未解析出有效审批人，请联系管理员' };
    const marked = await markUniqueLinkedRecord(type, businessId, cfg.flow);
    if (!marked.ok) return marked;
    try {
      for (const [i, s] of expanded.entries()) {
        await sql`INSERT INTO approval_records
          (business_type, business_id, step_order, step_name, approver_role, approver_user_id,
           requires_attachment, requires_remark, status, arrived_at, flow_id, flow_name)
          VALUES (${type}, ${businessId}, ${i + 1}, ${s.step_name || `第 ${i + 1} 级审批`}, ${s.approver_role || null}, ${s.approver_user_id || null},
            ${Boolean(s.requires_attachment)}, ${Boolean(s.requires_remark)}, 'pending', ${i === 0 ? new Date() : null},
            ${cfg.flow.id}, ${cfg.flow.name})`;
      }
    } catch (err) {
      await clearLinkedRecordMark(type, businessId, cfg.flow);
      throw err;
    }
    return { ok: true, steps: expanded.length, flow_id: cfg.flow.id, flow_name: cfg.flow.name };
  }
}

function stepMatchesUser(step, user) {
  if (!step || !user) return false;
  // 指定审批人优先；超级管理员只有被明确指定到该节点时才可操作
  if (step.approver_user_id) return String(step.approver_user_id) === String(user.id);
  if (step.approver_role === 'applicant') return false;
  if (step.approver_role === 'hr_admin') return user.role === 'hr_admin' && can(user, 'account_admin');
  if (step.approver_role === 'partner') return user.role === 'partner';
  return Boolean(step.approver_role) && step.approver_role === user.role;
}

function approvalAttachments(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return []; }
  }
  return [];
}

async function approvalFlowNameFor(type, businessId) {
  if (!type || !businessId) return '';
  const row = (await sql`SELECT af.name
    FROM approval_records ar JOIN approval_flows af ON af.id = ar.flow_id
    WHERE ar.business_type = ${type} AND ar.business_id = ${businessId}
    ORDER BY ar.step_order LIMIT 1`)[0];
  return row?.name || '';
}

async function approvalBusinessInfo(type, biz) {
  const conf = APPROVABLE[type];
  let title = conf ? conf.label : type;
  let detail = '';
  let formFields = [];
  let formData = {};
  let projectId = null;
  let projectName = '';
  let projectStage = '';
  let fundId = null;
  let fundName = '';
  let fundStage = '';
  let meta = {};
  if (type === 'leave' || type === 'leave_proof') {
    const lt = await sql`SELECT name FROM leave_types WHERE id = ${biz.leave_type_id}`;
    title = lt.length ? lt[0].name : '请假';
    const flow = biz.flow_id
      ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0]
      : { name: await approvalFlowNameFor(type, biz.id) };
    const flowName = flow?.name || title;
    detail = `${fmtD(biz.start_date)} ~ ${fmtD(biz.end_date)} · ${biz.days} 天 · ${biz.reason || ''}`;
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    meta = {
      flow_name: flowName,
      start_date: fmtD(biz.start_date),
      end_date: fmtD(biz.end_date),
      period_start: biz.period_start || 'am',
      period_end: biz.period_end || 'pm',
      days: Number(biz.days || approvalDayCount(fmtD(biz.start_date), fmtD(biz.end_date), biz.period_start, biz.period_end)),
    };
  } else if (type === 'outside') {
    const flow = biz.flow_id
      ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0]
      : { name: await approvalFlowNameFor('outside', biz.id) };
    const fallbackName = '外出/居家';
    const startDate = fmtD(biz.start_time);
    const endDate = fmtD(biz.end_time);
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    const primary = businessFormTitle(formFields, formData, '');
    title = biz.mode === 'home' ? '居家办公' : '外出';
    detail = primary || biz.reason || '';
    meta = {
      flow_name: flow?.name || fallbackName,
      start_date: startDate,
      end_date: endDate,
      period_start: biz.period_start || 'am',
      period_end: biz.period_end || 'pm',
      days: approvalDayCount(startDate, endDate, biz.period_start, biz.period_end),
      mode: biz.mode || 'outside',
    };
  } else if (type === 'business_trip') {
    const flow = biz.flow_id
      ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0]
      : { name: await approvalFlowNameFor('business_trip', biz.id) };
    const startDate = fmtD(biz.start_date);
    const endDate = fmtD(biz.end_date);
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    const primary = businessFormTitle(formFields, formData, '');
    title = biz.destination ? `出差 · ${biz.destination}` : (primary ? `出差 · ${primary}` : '出差');
    detail = biz.reason || '';
    meta = {
      flow_name: flow?.name || '出差',
      destination: biz.destination || '',
      start_date: startDate,
      end_date: endDate,
      period_start: biz.period_start || 'am',
      period_end: biz.period_end || 'pm',
      days: approvalDayCount(startDate, endDate, biz.period_start, biz.period_end),
    };
  } else if (type === 'seal') {
    title = `用印 ${biz.copies || 1} 份`;
    detail = biz.material_text || biz.remark || '';
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    const flow = biz.flow_id ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0] : null;
    const sealTypes = sealStampTypesText(formFields, formData) || String(biz.seal_name || '').trim() || '未指定印章';
    let pipelineName = '';
    if (biz.pipeline_id) {
      const pipeline = (await sql`SELECT name FROM investment_pipelines WHERE id = ${biz.pipeline_id}`)[0];
      pipelineName = pipeline?.name || '';
    }
    if (biz.project_id) {
      const project = (await sql`SELECT p.id, p.name, p.stage
        FROM projects p WHERE p.id = ${biz.project_id}`)[0];
      if (project) {
        projectId = project.id;
        projectName = project.name || '';
        projectStage = project.stage || '';
      }
    }
    if (biz.fund_id) {
      const fund = (await sql`SELECT id, name, short_name, lifecycle_stage
        FROM funds WHERE id = ${biz.fund_id}`)[0];
      if (fund) {
        fundId = fund.id;
        fundName = fund.short_name || fund.name || '';
        fundStage = fund.lifecycle_stage || '';
      }
    }
    const linked = formData.__link_entity && typeof formData.__link_entity === 'object' ? formData.__link_entity : null;
    meta = {
      flow_name: flow?.name || '用印',
      seal_types: sealTypes,
      requirement: sealRequirementText(biz.material_text || biz.remark || '', sealTypes, biz.copies || 1),
      project_name: projectName,
      fund_name: fundName,
      pipeline_name: pipelineName,
      entity_name: linked?.name || '',
    };
  } else if (type === 'expense' || type === 'travel_expense' || type === 'general_expense') {
    const kind = type === 'general_expense' ? '一般报销' : (type === 'travel_expense' ? '差旅报销' : '报销');
    const entity = biz.company_entity_id
      ? (await sql`SELECT name FROM company_entities WHERE id = ${biz.company_entity_id}`)[0]
      : null;
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    const primary = businessFormTitle(formFields, formData, '');
    title = `${kind}${primary ? ` · ${primary}` : ''}`;
    detail = '';
    const flow = biz.flow_id ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0] : null;
    meta = {
      total_amount: Number(biz.total_amount || 0),
      entity_name: entity?.name || '',
      flow_name: flow?.name || kind,
    };
  } else if (type === 'makeup') {
    title = `补卡 ${fmtD(biz.punch_date)} ${biz.punch_type === 'in' ? '上班' : '下班'}`;
    formFields = Array.isArray(biz.form_fields) ? biz.form_fields : [];
    formData = biz.form_data && typeof biz.form_data === 'object' ? biz.form_data : {};
    const flow = biz.flow_id
      ? (await sql`SELECT name FROM approval_flows WHERE id = ${biz.flow_id}`)[0]
      : { name: await approvalFlowNameFor('makeup', biz.id) };
    detail = businessFormTitle(formFields, formData, biz.reason || '');
    meta = {
      flow_name: flow?.name || '补卡',
      punch_date: fmtD(biz.punch_date),
      punch_type: biz.punch_type,
      punch_type_label: biz.punch_type === 'in' ? '上班' : '下班',
    };
  } else if (type === 'fund_transaction_change') {
    const tx = biz.transaction_id
      ? (await sql`SELECT t.*, f.name AS fund_name, p.name AS project_name, c.short_name AS project_short
          FROM fund_transactions t
          LEFT JOIN funds f ON f.id = t.fund_id
          LEFT JOIN projects p ON p.id = t.project_id
          LEFT JOIN companies c ON c.id = p.company_id
          WHERE t.id = ${biz.transaction_id}`)[0]
      : null;
    title = `基金交易变更 · ${biz.action === 'delete' ? '删除' : '修改'}`;
    detail = tx ? `${tx.fund_name || ''} / ${tx.project_short || tx.project_name || ''} / ${tx.trade_type || ''} / ¥${Math.abs(Number(tx.amount || 0)).toLocaleString('zh-CN')}` : '原交易记录已不存在';
  } else if (type === 'general_approval') {
    title = biz.title || '通用审批';
    const raw = biz.form_data;
    const isLegacySnapshot = Array.isArray(raw);
    const snapshot = isLegacySnapshot
      ? raw
      : (raw && Array.isArray(raw.__snapshot) ? raw.__snapshot : []);
    if (Array.isArray(biz.form_fields) && biz.form_fields.length) {
      formFields = biz.form_fields;
      formData = isLegacySnapshot ? {} : (raw && typeof raw === 'object' ? { ...raw } : {});
      if (isLegacySnapshot) {
        formFields.forEach((f, i) => {
          const hit = snapshot[i];
          formData[f.id] = hit ? (hit.display == null ? hit.value : hit.display) : '';
        });
      }
    } else {
      formFields = snapshot.map((x, i) => ({ id: `__general_${i}`, label: x.label || `字段 ${i + 1}`, type: 'text' }));
      formData = {};
      snapshot.forEach((x, i) => { formData[`__general_${i}`] = x.display == null ? (x.value == null ? '' : x.value) : x.display; });
    }
    detail = snapshot.filter((x) => x && x.display).slice(0, 4).map((x) => `${x.label || ''}：${x.display}`).join(' · ');
  }
  return {
    title,
    detail,
    attachments: approvalAttachments(biz.attachments),
    form_fields: formFields,
    form_data: formData,
    project_id: projectId,
    project_name: projectName,
    project_stage: projectStage,
    fund_id: fundId,
    fund_name: fundName,
    fund_stage: fundStage,
    meta,
  };
}

async function approvalRecordsFor(type, id) {
  const rows = await sql`SELECT * FROM approval_records
    WHERE business_type = ${type} AND business_id = ${id} ORDER BY step_order`;
  const ids = rows.map((r) => r.approver_user_id || r.approver_id).filter(Boolean);
  const userMap = new Map();
  if (ids.length) {
    const users = await sql`SELECT id, full_name FROM oa_users WHERE id IN ${sql(ids)}`;
    users.forEach((u) => userMap.set(u.id, u.full_name));
  }
  const now = new Date().toISOString();
  return rows.map((r, idx) => {
    const prev = idx > 0 ? rows[idx - 1] : null;
    const effectiveArrived = r.status === 'cancelled'
      ? null
      : (r.arrived_at || (idx === 0 ? r.created_at : (prev && (prev.status === 'approved' || prev.status === 'rejected') ? prev.decided_at : null)));
    const roleName = ROLE_LABELS[r.approver_role] || r.step_name || '审批人';
    const approverName = r.approver_name
      || (r.approver_user_id ? userMap.get(r.approver_user_id) : '')
      || (r.approver_id ? userMap.get(r.approver_id) : '')
      || (r.approver_role ? '待认领' : '待处理');
    const duration = (r.status === 'approved' || r.status === 'rejected')
      ? msBetween(effectiveArrived, r.decided_at)
      : (r.status === 'pending' ? msBetween(effectiveArrived, now) : null);
    return {
      ...r,
      arrived_at: effectiveArrived,
      approver_display: approverName,
      approver_identity: roleName,
      duration_ms: duration,
      wait_ms: r.status === 'pending' ? msBetween(effectiveArrived, now) : null,
      is_current: false,
      can_decide: false,
    };
  });
}

async function approvalOwner(biz) {
  if (!biz.user_id) return { id: null, full_name: '' };
  const rows = await sql`SELECT id, full_name FROM oa_users WHERE id = ${biz.user_id}`;
  return rows.length ? rows[0] : { id: biz.user_id, full_name: '' };
}

async function buildApprovalItem(type, biz, user = null) {
  const nodes = await approvalRecordsFor(type, biz.id);
  const current = nodes.find((n) => n.status === 'pending') || null;
  if (current) current.is_current = true;
  const hasPending = Boolean(current);
  const ended = APPROVAL_ENDED_STATUSES.has(biz.status) || !hasPending;
  const owner = await approvalOwner(biz);
  const info = await approvalBusinessInfo(type, biz);
  const now = Date.now();
  const createdAt = biz.created_at;
  const lastAt = nodes.reduce((latest, n) => {
    if (!n.decided_at) return latest;
    return !latest || new Date(n.decided_at) > new Date(latest) ? n.decided_at : latest;
  }, null) || createdAt;
  nodes.forEach((n) => {
    n.can_decide = n.is_current && n.status === 'pending' && Boolean(user) && stepMatchesUser(n, user);
  });
  if (current && user && stepMatchesUser(current, user)) {
    current.approver_display = user.full_name;
  }
  const myRecord = user ? nodes.find((n) => n.approver_id === user.id) : null;
  const flowLabel = String((info.meta && info.meta.flow_name) || (current && current.flow_name) || (nodes[0] && nodes[0].flow_name) || '').trim();
  return {
    type,
    type_label: flowLabel || APPROVABLE[type]?.label || type,
    id: biz.id,
    owner_id: owner.id,
    owner_name: owner.full_name,
    title: info.title,
    detail: info.detail,
    attachments: info.attachments,
    form_fields: info.form_fields || [],
    form_data: info.form_data || {},
    meta: info.meta || {},
    project_id: info.project_id || null,
    project_name: info.project_name || '',
    project_stage: info.project_stage || '',
    fund_id: info.fund_id || null,
    fund_name: info.fund_name || '',
    fund_stage: info.fund_stage || '',
    created_at: createdAt,
    updated_at: lastAt,
    status: biz.status,
    status_label: APPROVAL_STATUS_LABELS[biz.status] || biz.status,
    ended,
    nodes,
    current_step: current,
    total_steps: nodes.length,
    total_wait_ms: msBetween(createdAt, ended ? lastAt : now),
    my_wait_ms: current && user && stepMatchesUser(current, user) ? msBetween(current.arrived_at, now) : null,
    my_decision: myRecord ? myRecord.status : null,
    my_decided_at: myRecord ? myRecord.decided_at : null,
    can_withdraw: Boolean(user && owner.id === user.id && biz.status === 'pending' && hasPending),
    can_decide: Boolean(current && biz.status === 'pending' && user && stepMatchesUser(current, user)),
    can_edit: Boolean(user && owner.id === user.id && biz.status === 'pending' && hasPending
      && !nodes.some((n) => n.status === 'approved' || n.status === 'rejected')),
  };
}

async function listInitiatedApprovals(user, history) {
  const out = [];
  for (const type of Object.keys(APPROVABLE)) {
    const conf = APPROVABLE[type];
    const ids = await sql`SELECT DISTINCT business_id FROM approval_records WHERE business_type = ${type}`;
    for (const row of ids) {
      const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${row.business_id}`;
      if (!rows.length || rows[0].user_id !== user.id) continue;
      const item = await buildApprovalItem(type, rows[0], user);
      if (item.ended !== Boolean(history)) continue;
      out.push(item);
    }
  }
  out.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  return out;
}

async function listHandledHistory(user) {
  const pairs = await sql`SELECT business_type, business_id, max(decided_at) AS last_mine
    FROM approval_records WHERE approver_id = ${user.id}
    GROUP BY business_type, business_id`;
  const out = [];
  for (const p of pairs) {
    const conf = APPROVABLE[p.business_type];
    if (!conf) continue;
    const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${p.business_id}`;
    if (!rows.length) continue;
    const item = await buildApprovalItem(p.business_type, rows[0], user);
    if (!item.ended) continue;
    const mine = item.nodes.filter((n) => n.approver_id === user.id).sort((a, b) => b.step_order - a.step_order)[0];
    out.push({ ...item, my_step: mine || null });
  }
  out.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  return out;
}

// 审批详情（只读；处理入口在列表和详情底部，详情内不提供编辑）
app.get('/api/approvals/:type/:id/detail', auth, wrap(async (req, res) => {
  const conf = APPROVABLE[req.params.type];
  if (!conf) return res.status(400).json({ error: '业务类型无效' });
  const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '单据不存在' });
  const item = await buildApprovalItem(req.params.type, rows[0], req.user);
  const isOwner = item.owner_id === req.user.id;
  const isApprover = item.nodes.some((n) => n.approver_id === req.user.id);
  const isSuperAdmin = req.user.role === 'super_admin';
  const canViewAllApprovals = canSetting(req.user, 'approval.view_all');
  const canViewSubordinateApproval = Boolean(canSetting(req.user, 'approval.view_subordinates')
    && item.owner_id
    && (await sql`SELECT 1 FROM oa_users WHERE id = ${item.owner_id} AND supervisor_id = ${req.user.id} LIMIT 1`).length);
  const canHandleNow = item.can_decide;
  // 行政人事经理可在「考勤 → 补卡审批」查看全部补卡单据
  const canAuditMakeup = req.params.type === 'makeup' && can(req.user, 'account_admin');
  // 用印页展示全部申请，具备用印权限的用户可查看任一用印申请详情
  const canViewSeal = req.params.type === 'seal' && can(req.user, 'seal');
  // 请假记录页超级管理员可查看全部记录，详情跟随列表可见范围
  const canViewLeave = ['leave', 'leave_proof'].includes(req.params.type) && req.user.role === 'super_admin';
  // 消息中心分享：收到或发出该审批分享消息的账号可查看详情
  const shared = (await sql`
    SELECT 1 FROM oa_chat_messages
    WHERE kind = 'chat' AND link_type = ${req.params.type}
      AND link_id = ${req.params.id}
      AND (recipient_id = ${req.user.id} OR sender_id = ${req.user.id})
    LIMIT 1`).length > 0;
  if (!isOwner && !isApprover && !isSuperAdmin && !canHandleNow && !canAuditMakeup && !canViewSeal && !canViewLeave && !canViewAllApprovals && !canViewSubordinateApproval && !shared) {
    return res.status(403).json({ error: '无权查看该审批详情' });
  }
  res.json({ data: item });
}));

// 证明材料类请假：申请人在“本人补交证明”节点补传附件
app.post('/api/approvals/:type/:id/attachments', auth, wrap(async (req, res) => {
  const conf = APPROVABLE[req.params.type];
  if (!conf || !['leave', 'leave_proof'].includes(req.params.type)) return res.status(400).json({ error: '该审批类型不支持补交材料' });
  const files = Array.isArray(req.body?.attachments) ? req.body.attachments.filter((f) => f && f.file_url) : [];
  if (!files.length) return res.status(400).json({ error: '请先选择要上传的证明材料' });
  const bizRows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${req.params.id}`;
  if (!bizRows.length) return res.status(404).json({ error: '单据不存在' });
  const biz = bizRows[0];
  if (biz.status !== 'pending') return res.status(400).json({ error: '该单据已处理完毕，不能再补交材料' });
  if (biz.user_id !== req.user.id) return res.status(403).json({ error: '只有请假者本人可以补交证明材料' });
  const pending = await sql`SELECT * FROM approval_records
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'
    ORDER BY step_order LIMIT 1`;
  const step = pending[0];
  if (!step) return res.status(400).json({ error: '该单据没有待处理节点' });
  const isApplicantStep = step.approver_role === 'applicant'
    || (step.approver_user_id === biz.user_id && /申请人|本人|证明/.test(step.step_name || ''));
  if (!isApplicantStep) return res.status(400).json({ error: '当前不在本人补交证明节点，不能修改材料' });
  const merged = [...approvalAttachments(biz.attachments), ...files];
  await sql`UPDATE ${sql(conf.table)} SET attachments = ${sql.json(merged)} WHERE id = ${req.params.id}`;
  res.json({ data: { attachments: merged } });
}));

// 审批：按节点顺序逐级流转
app.post('/api/approvals/:type/:id/decision', auth, wrap(async (req, res) => {
  const conf = APPROVABLE[req.params.type];
  if (!conf) return res.status(400).json({ error: '业务类型无效' });
  const { decision, remark } = req.body || {};
  if (!['approve', 'reject'].includes(decision)) return res.status(400).json({ error: '审批结果无效' });
  if (decision === 'reject' && !String(remark || '').trim()) {
    return res.status(400).json({ error: '拒绝时必须填写拒绝理由' });
  }

  const biz = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${req.params.id}`;
  if (!biz.length) return res.status(404).json({ error: '单据不存在' });
  if (biz[0].status !== 'pending') return res.status(400).json({ error: '该单据已处理完毕' });

  const pending = await sql`SELECT * FROM approval_records
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'
    ORDER BY step_order`;
  if (!pending.length) return res.status(400).json({ error: '该单据没有待审批节点' });

  const step = pending[0];
  if (!stepMatchesUser(step, req.user)) {
    return res.status(403).json({ error: `当前是第 ${step.step_order} 级审批（${ROLE_LABELS[step.approver_role] || '指定审批人'}），不由你处理` });
  }
  if (step.requires_attachment && !approvalAttachments(biz[0].attachments).length) {
    return res.status(400).json({ error: '该节点要求核对证明材料，请先上传证明材料再通过' });
  }

  const attachCount = approvalAttachments(biz[0].attachments).length;
  await sql`UPDATE approval_records SET decision = ${decision}, remark = ${String(remark || '').trim() || null},
    approver_id = ${req.user.id}, approver_name = ${req.user.full_name}, status = ${decision === 'approve' ? 'approved' : 'rejected'},
    attachment_submitted = ${attachCount}, arrived_at = COALESCE(arrived_at, now()), decided_at = now() WHERE id = ${step.id}`;

  if (decision === 'reject') {
    const flowId = step.flow_id || (await sql`SELECT flow_id FROM approval_records
      WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND flow_id IS NOT NULL
      ORDER BY step_order LIMIT 1`)[0]?.flow_id;
    if (flowId) {
      const flow = decorateFlow((await sql`SELECT * FROM approval_flows WHERE id = ${flowId}`)[0]);
      if (flow) await clearLinkedRecordMark(req.params.type, req.params.id, flow);
    }
    await sql`UPDATE approval_records SET status = 'cancelled' WHERE business_type = ${req.params.type}
      AND business_id = ${req.params.id} AND status = 'pending'`;
    await sql`UPDATE ${sql(conf.table)} SET status = 'rejected', approver_id = ${req.user.id},
      approval_remark = ${String(remark || '').trim()}, approved_at = now() WHERE id = ${req.params.id}`;
    if (req.params.type === 'general_approval') {
      await refundGeneralApprovalDeductions(req.params.id, '审批驳回返还');
    }
    if (req.params.type === 'leave' || req.params.type === 'leave_proof') {
      await refundLeaveQuotaDeductions(req.params.id, '审批驳回返还');
    }
    return res.json({ status: 'rejected', step: step.step_order });
  }

  // 同一审批人已通过、且其后没有新增附件：后续再次到达其节点时自动通过
  let autoPassed = 0;
  for (let guard = 0; guard < 50; guard += 1) {
    const remain = await sql`SELECT * FROM approval_records
      WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'
      ORDER BY step_order LIMIT 1`;
    if (!remain.length) {
      await sql`UPDATE ${sql(conf.table)} SET status = 'approved', approver_id = ${req.user.id},
        approval_remark = ${String(remark || '').trim() || null}, approved_at = now() WHERE id = ${req.params.id}`;
      try {
        await syncApprovedRequestToCalendar(req.params.type, req.params.id);
      } catch (e) {
        console.error('[calendar] 审批通过后同步日程失败', req.params.type, req.params.id, e);
      }
      if (req.params.type === 'fund_transaction_change') {
        await applyFundTransactionChange(sql, req.params.id, req.user.id);
      }
      return res.json({ status: 'approved', step: step.step_order, auto_passed: autoPassed });
    }
    const next = remain[0];
    if (next.approver_user_id) {
      const prior = await sql`SELECT 1 FROM approval_records
        WHERE business_type = ${req.params.type} AND business_id = ${req.params.id}
          AND approver_user_id = ${next.approver_user_id} AND status = 'approved'
          AND attachment_submitted = ${attachCount} AND id <> ${next.id}
        ORDER BY decided_at DESC LIMIT 1`;
      if (prior.length) {
        await sql`UPDATE approval_records SET decision = 'approve', remark = '同一审批人已通过，无新增附件，自动通过',
          approver_id = ${next.approver_user_id}, approver_name = (SELECT full_name FROM oa_users WHERE id = ${next.approver_user_id}),
          attachment_submitted = ${attachCount}, status = 'approved',
          arrived_at = COALESCE(arrived_at, now()), decided_at = now() WHERE id = ${next.id}`;
        autoPassed += 1;
        continue;
      }
    }
    await sql`UPDATE approval_records SET arrived_at = COALESCE(arrived_at, now()) WHERE id = ${next.id}`;
    const remaining = await sql`SELECT count(*)::int AS c FROM approval_records
      WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'`;
    return res.json({ status: 'pending', step: step.step_order, remaining: remaining[0].c, auto_passed: autoPassed });
  }
  return res.status(500).json({ error: '审批节点流转异常，请联系管理员' });
}));

// 发起人撤回：只允许进行中的审批；拒绝或全部通过后不可撤回
app.post('/api/approvals/:type/:id/withdraw', auth, wrap(async (req, res) => {
  const conf = APPROVABLE[req.params.type];
  if (!conf) return res.status(400).json({ error: '业务类型无效' });
  const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '单据不存在' });
  const biz = rows[0];
  if (biz.user_id !== req.user.id) return res.status(403).json({ error: '只有发起人可以撤回' });
  if (biz.status !== 'pending') return res.status(400).json({ error: '审批已结束，无法撤回' });
  const pending = await sql`SELECT id FROM approval_records
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'`;
  if (!pending.length) return res.status(400).json({ error: '审批已结束，无法撤回' });
  const flowId = (await sql`SELECT flow_id FROM approval_records
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND flow_id IS NOT NULL
    ORDER BY step_order LIMIT 1`)[0]?.flow_id;
  if (flowId) {
    const flow = decorateFlow((await sql`SELECT * FROM approval_flows WHERE id = ${flowId}`)[0]);
    if (flow) await clearLinkedRecordMark(req.params.type, req.params.id, flow);
  }
  await sql`UPDATE approval_records SET status = 'cancelled', remark = '发起人撤回', decided_at = now()
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} AND status = 'pending'`;
  await sql`UPDATE ${sql(conf.table)} SET status = 'cancelled', approval_remark = '发起人撤回', approved_at = now()
    WHERE id = ${req.params.id}`;
  if (req.params.type === 'general_approval') {
    await refundGeneralApprovalDeductions(req.params.id, '发起人撤回返还');
  }
  if (req.params.type === 'leave' || req.params.type === 'leave_proof') {
    await refundLeaveQuotaDeductions(req.params.id, '发起人撤回返还');
  }
  res.json({ status: 'cancelled' });
}));

async function listScopedApprovals(user, scope) {
  let ownerIds = null;
  if (scope === 'subordinates') {
    const subs = await sql`SELECT id FROM oa_users WHERE status = 'active' AND supervisor_id = ${user.id}`;
    ownerIds = new Set(subs.map((r) => r.id));
    if (!ownerIds.size) return [];
  }
  const out = [];
  for (const type of Object.keys(APPROVABLE)) {
    const conf = APPROVABLE[type];
    const ids = await sql`SELECT DISTINCT business_id FROM approval_records WHERE business_type = ${type}`;
    for (const row of ids) {
      const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${row.business_id}`;
      if (!rows.length) continue;
      if (ownerIds && !ownerIds.has(rows[0].user_id)) continue;
      out.push(await buildApprovalItem(type, rows[0], user));
    }
  }
  out.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  return out;
}

// 全量 / 直属下级审批流（仅查看，不授予处理权限）
app.get('/api/approvals/all', auth, wrap(async (req, res) => {
  const scope = String(req.query.scope || 'all') === 'subordinates' ? 'subordinates' : 'all';
  const allowed = scope === 'subordinates'
    ? canSetting(req.user, 'approval.view_subordinates')
    : canSetting(req.user, 'approval.view_all');
  if (!allowed) return res.status(403).json({ error: '当前角色没有查看该审批范围的权限' });
  const data = await listScopedApprovals(req.user, scope);
  res.json({ data });
}));

// 我发起的：默认进行中；history=1 查看已结束
app.get('/api/approvals/initiated', auth, wrap(async (req, res) => {
  const history = String(req.query.history || '') === '1';
  const data = await listInitiatedApprovals(req.user, history);
  res.json({ data });
}));

// 待我审批历史：只返回已经结束、且本人实际处理过节点的单据
app.get('/api/approvals/handled', auth, wrap(async (req, res) => {
  const data = await listHandledHistory(req.user);
  res.json({ data });
}));

// 待我审批：只返回当前轮到我处理、且已到达的节点
app.get('/api/approvals/pending', auth, wrap(async (req, res) => {
  const recs = await sql`SELECT * FROM approval_records WHERE status = 'pending'
      AND (approver_user_id = ${req.user.id} OR approver_user_id IS NULL)`;
  const mine = recs.filter((r) => stepMatchesUser(r, req.user));
  const out = [];

  for (const r of mine) {
    const conf = APPROVABLE[r.business_type];
    if (!conf) continue;
    const minStep = await sql`SELECT min(step_order)::int AS m
      FROM approval_records WHERE business_type = ${r.business_type} AND business_id = ${r.business_id} AND status = 'pending'`;
    if (Number(minStep[0].m) !== r.step_order) continue;

    const rows = await sql`SELECT * FROM ${sql(conf.table)} WHERE id = ${r.business_id}`;
    if (!rows.length || rows[0].status !== 'pending') continue;
    const item = await buildApprovalItem(r.business_type, rows[0], req.user);
    if (!item.current_step || item.current_step.step_order !== r.step_order) continue;

    const step = item.current_step;
    out.push({
      type: item.type, type_label: item.type_label, id: item.id,
      full_name: item.owner_name, title: item.title, detail: item.detail,
      meta: item.meta || {},
      created_at: item.created_at, updated_at: item.updated_at,
      step_order: step.step_order, total_steps: item.total_steps,
      step_name: step.step_name || null,
      step_approver_name: step.approver_user_id ? step.approver_display : req.user.full_name,
      step_approver_role: step.approver_identity,
      total_wait_ms: item.total_wait_ms, my_wait_ms: item.my_wait_ms,
      requires_attachment: step.requires_attachment, requires_remark: step.requires_remark,
      attachments: item.attachments,
    });
  }
  out.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  res.json({ data: out });
}));

// 单据审批轨迹（提交人/审批人查看流转到哪一级）
app.get('/api/approvals/:type/:id/timeline', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT step_order, step_name, approver_role, approver_name, decision,
    remark, status, decided_at FROM approval_records
    WHERE business_type = ${req.params.type} AND business_id = ${req.params.id} ORDER BY step_order`;
  res.json({ data: rows });
}));


// ---------------------------------------------------------------- 审批流配置
app.get('/api/approval-candidates', auth, perm('flow_admin'), wrap(async (req, res) => {
  const rows = await sql`SELECT id, full_name, role FROM oa_users
    WHERE status = 'active' AND role <> 'intern' ORDER BY role, created_at`;
  res.json({ data: rows });
}));

// 发起业务单据前，按流程类型返回"当前账号可见且已绑定"的流程
app.get('/api/approval-flow-options', auth, wrap(async (req, res) => {
  const raw = String(req.query.process || '');
  const process = FLOW_PROCESS_BY_BIZ[raw] || raw;
  if (!FLOW_PROCESS_TYPES.includes(process)) return res.status(400).json({ error: '流程类型无效' });
  // 行政人事经理为员工代发起补卡时，按目标员工所属用户组匹配流程
  const targetId = req.query.user_id ? String(req.query.user_id) : req.user.id;
  if (targetId !== req.user.id && !can(req.user, 'account_admin')) {
    return res.status(403).json({ error: '仅行政人事经理可查看他人的可用流程' });
  }
  const flows = await sql`SELECT id, name, description, business_type, user_group_id,
      link_config, leave_type_codes, business_subtype, allow_agent_start,
      (SELECT name FROM user_groups WHERE id = approval_flows.user_group_id) AS user_group_name,
      form_fields
    FROM approval_flows WHERE status = 'active' AND business_type = ${process}
    ORDER BY created_at, name`;
  const leaveType = String(req.query.leave_type || '').trim();
  const subtype = String(req.query.subtype || '').trim();
  const groups = new Set((await sql`SELECT group_id FROM user_group_members WHERE user_id = ${targetId}`).map((r) => r.group_id));
  const allVisible = req.user.role === 'super_admin';
  res.json({
    data: flows.filter((f) => allVisible || !f.user_group_id || groups.has(f.user_group_id))
      .filter((f) => !leaveType || !f.leave_type_codes || !f.leave_type_codes.length || f.leave_type_codes.includes(leaveType))
      .filter((f) => !subtype || !f.business_subtype || f.business_subtype === subtype)
      .map((raw) => {
        const f = decorateFlow(raw);
        return {
          ...f,
          process_label: FLOW_PROCESS_LABELS[f.business_type] || f.business_type,
          link_flow_label: f.link_flow_type ? (FLOW_RECORD_LABELS[f.link_flow_type] || f.link_flow_type) : null,
          link_record_type: f.link_flow_type,
          link_record_label: f.link_flow_type ? (FLOW_RECORD_LABELS[f.link_flow_type] || f.link_flow_type) : null,
          link_entity_label: f.link_entity_type ? (FLOW_ENTITY_LABELS[f.link_entity_type] || f.link_entity_type) : null,
          link_record_filters: f.link_record_filters || [],
        };
      }),
  });
}));

// ---------------------------------------------------------------- 通用审批发起
app.get('/api/general-approvals/flows', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT id, name, description, form_fields, user_group_id
    FROM approval_flows
    WHERE status = 'active' AND business_type = 'general_approval'
    ORDER BY created_at, name`;
  const groups = new Set((await sql`SELECT group_id FROM user_group_members WHERE user_id = ${req.user.id}`).map((r) => r.group_id));
  const allVisible = req.user.role === 'super_admin';
  res.json({
    data: rows.filter((f) => allVisible || !f.user_group_id || groups.has(f.user_group_id)).map((f) => ({
      ...f,
      form_fields: Array.isArray(f.form_fields) ? f.form_fields : [],
    })),
  });
}));

app.get('/api/general-approvals/balance', auth, wrap(async (req, res) => {
  const flowId = String(req.query.flow_id || '').trim();
  if (!flowId) return res.status(400).json({ error: '请选择通用审批流' });
  const cfg = await loadGeneralFlowForUser(flowId, req.user);
  if (cfg.error) return res.status(400).json({ error: cfg.error });
  const fields = Array.isArray(cfg.flow.form_fields) ? cfg.flow.form_fields : [];
  const data = [];
  for (const field of fields.filter((f) => f.balance_deduct
    && ['number', 'date', 'date_range_halfday', 'date_range'].includes(f.type))) {
    const resolved = await resolveBalanceRules(field, req.user);
    const isDate = field.type === 'date' || field.type === 'date_range_halfday' || field.type === 'date_range';
    data.push({
      field_id: field.id,
      label: field.label,
      type: field.type,
      unit: isDate ? ' 天' : flowNumberScaleMeta(flowNumberScaleKey(field.number_scale, field.number_percent, field.unit)).unit,
      ...(resolved.ok
        ? {
          available: resolved.available,
          sources: resolved.sources.map((source) => ({
            order: source.order,
            available: source.available,
            record_label: source.record_label,
            field_label: (FLOW_RECORD_FILTER_FIELDS[source.record_type] || []).find((x) => x.key === source.field_key)?.label || source.field_key,
            unit: isDate ? ' 天' : flowNumberScaleMeta(flowNumberScaleKey(field.number_scale, field.number_percent, field.unit)).unit,
          })),
        }
        : { error: resolved.error }),
    });
  }
  res.json({ data });
}));

app.get('/api/general-approvals', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT g.*, u.full_name, af.name AS flow_name
    FROM general_approval_requests g
    JOIN oa_users u ON u.id = g.user_id
    LEFT JOIN approval_flows af ON af.id = g.flow_id
    ORDER BY g.created_at DESC`;
  const data = [];
  for (const row of rows) {
    const item = await buildApprovalItem('general_approval', row, req.user);
    data.push({
      ...row,
      owner_id: item.owner_id,
      owner_name: item.owner_name,
      title: item.title,
      detail: item.detail,
      status_label: item.status_label,
      current_step: item.current_step,
      total_steps: item.total_steps,
      can_decide: item.can_decide,
      can_edit: item.can_edit,
      can_withdraw: item.can_withdraw,
    });
  }
  res.json({ data });
}));

app.post('/api/general-approvals', auth, wrap(async (req, res) => {
  const flowId = String(req.body?.flow_id || '').trim();
  if (!flowId) return res.status(400).json({ error: '请选择通用审批流' });
  const cfg = await loadGeneralFlowForUser(flowId, req.user);
  if (cfg.error) return res.status(400).json({ error: cfg.error });
  const fields = Array.isArray(cfg.flow.form_fields) ? cfg.flow.form_fields : [];
  const parsed = normalizeGeneralForm(fields, req.body?.form_data || {});
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const balanceRules = fields.filter((f) => f.balance_deduct
    && ['number', 'date', 'date_range_halfday', 'date_range'].includes(f.type));
  const deductions = [];
  for (const rule of balanceRules) {
    const amount = generalDeductionAmount(rule, parsed.values[rule.id]);
    const unit = generalDeductionUnit(rule);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: `“${rule.label}”申请值必须大于 0` });
    }
    const resolved = await resolveBalanceRules(rule, req.user);
    if (!resolved.ok) return res.status(400).json({ error: `“${rule.label}”${resolved.error}` });
    const allocation = allocateGeneralDeductions(amount, resolved.sources);
    if (allocation.remaining > 1e-9) {
      const maxText = Number(resolved.available.toFixed(6)).toLocaleString('zh-CN');
      return res.status(400).json({
        error: `“${rule.label}”余额不足，可申请的最大值为 ${maxText}${unit}`,
        max: resolved.available,
        field_id: rule.id,
      });
    }
    deductions.push({ rule, amount, allocations: allocation.allocations });
  }

  const firstText = parsed.snapshot.find((x) => ['text', 'textarea'].includes(x.type) && x.display);
  const title = firstText?.display || cfg.flow.name || '通用审批';
  const savedForm = { ...parsed.values, __snapshot: parsed.snapshot };
  const requestRow = await sql`INSERT INTO general_approval_requests
      (user_id, flow_id, title, form_data, form_fields, attachments, status)
    VALUES (${req.user.id}, ${cfg.flow.id}, ${title}, ${sql.json(savedForm)}, ${sql.json(fields)},
      ${sql.json(parsed.attachments)}, 'pending') RETURNING *`;
  const request = requestRow[0];

  const started = await startApproval('general_approval', request.id, parsed.attachments, req.user.id, cfg.flow.id);
  if (!started.ok) {
    await sql`DELETE FROM approval_records WHERE business_type = 'general_approval' AND business_id = ${request.id}`;
    await sql`DELETE FROM general_approval_requests WHERE id = ${request.id}`;
    return res.status(400).json({ error: started.error });
  }

  if (deductions.length) {
    try {
      await sql.begin(async (tx) => {
        for (const item of deductions) {
          for (const allocation of item.allocations) {
            const source = allocation.source;
            const table = LINKED_RECORD_TABLES[source.record_type];
            const column = source.field_key;
            const amount = allocation.amount;
            const updated = await tx`UPDATE ${tx(table)}
              SET ${tx(column)} = COALESCE(${tx(column)}, 0) - ${amount}
              WHERE id = ${source.record.id}
                AND COALESCE(${tx(column)}, 0) >= ${amount}
              RETURNING id`;
            if (!updated.length) throw new Error(`“${item.rule.label}”余额不足或记录已发生变化`);
            await tx`INSERT INTO general_approval_deductions
                (request_id, form_field_id, field_label, record_type, record_id, record_label,
                 value_field, amount, status)
              VALUES (${request.id}, ${item.rule.id}, ${item.rule.label}, ${source.record_type},
                ${source.record.id}, ${source.record_label}, ${column}, ${amount}, 'deducted')`;
          }
        }
      });
    } catch (err) {
      await sql`DELETE FROM approval_records WHERE business_type = 'general_approval' AND business_id = ${request.id}`;
      await sql`DELETE FROM general_approval_requests WHERE id = ${request.id}`;
      return res.status(409).json({ error: `余额扣减失败：${err.message}` });
    }
  }

  res.json({
    data: {
      id: request.id,
      title,
      status: 'pending',
      deducted: deductions.map((d) => ({
        field_id: d.rule.id,
        label: d.rule.label,
        amount: d.amount,
        sources: d.allocations.map((a) => ({
          amount: a.amount,
          record_label: a.source.record_label,
          field_key: a.source.field_key,
        })),
      })),
    },
  });
}));

app.get('/api/approval-flows', auth, perm('flow_admin'), wrap(async (req, res) => {
  const flows = await sql`SELECT * FROM approval_flows ORDER BY created_at DESC`;
  const flowSteps = (flow) => {
    const configured = Array.isArray(flow.step_config) ? flow.step_config.filter(Boolean) : [];
    return configured
      .map((s, i) => ({ ...s, step_order: Number(s.step_order) || i + 1 }))
      .sort((a, b) => a.step_order - b.step_order)
      .map((s) => ({ ...s, order: s.step_order }));
  };
  const groups = await sql`SELECT id, name FROM user_groups ORDER BY created_at, name`;
  const funds = await sql`SELECT id, name, short_name FROM funds ORDER BY name`;
  const filterUsers = await sql`SELECT id, full_name, role FROM oa_users
    WHERE status = 'active' ORDER BY role, full_name`;
  const filterProfiles = readUserProfiles();
  const filterUsersOut = filterUsers.map((u) => ({ ...u, profile: filterProfiles[u.id] || {} }));
  res.json({
    groups,
    funds,
    process_types: FLOW_PROCESS_TYPES.map((k) => ({ value: k, label: FLOW_PROCESS_LABELS[k] })),
    record_types: FLOW_RECORD_TYPES.map((k) => ({ value: k, label: FLOW_RECORD_LABELS[k] })),
    balance_record_types: FLOW_BALANCE_RECORD_TYPES.map((k) => ({ value: k, label: FLOW_RECORD_LABELS[k] || k })),
    record_filter_fields: FLOW_RECORD_FILTER_FIELDS,
    entity_filter_fields: FLOW_ENTITY_FILTER_FIELDS,
    filter_ops: FLOW_FILTER_OPS,
    number_filter_ops: FLOW_NUMBER_FILTER_OPS,
    tag_filter_ops: FLOW_TAG_FILTER_OPS,
    text_filter_ops: FLOW_TEXT_FILTER_OPS,
    user_filter_ops: FLOW_USER_FILTER_OPS,
    self_relations: FLOW_SELF_RELATIONS,
    bool_filter_options: FLOW_BOOL_FILTER_OPTIONS,
    form_field_types: FLOW_FORM_FIELD_TYPES,
    number_scales: FLOW_NUMBER_SCALES,
    project_stages: FLOW_PROJECT_STAGES,
    fund_stages: FLOW_FUND_STAGES,
    entity_types: FLOW_ENTITY_TYPES,
    filter_roles: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
    filter_users: filterUsersOut.map((u) => ({ ...u, role_label: ROLE_LABELS[u.role] || u.role })),
    data: flows.map((raw) => {
      const f = decorateFlow(raw);
      return {
        ...f,
        link_record_type: f.link_flow_type,
        link_record_filters: f.link_record_filters || [],
        link_project_stages: f.link_project_stages || [],
        link_fund_stages: f.link_fund_stages || [],
        link_entity_label: FLOW_ENTITY_LABELS[f.link_entity_type] || null,
        steps: flowSteps(f),
      };
    }),
  });
}));

// 校验关联记录的筛选条件：字段必须属于该记录表，最多 10 条
async function normalizeRecordFilters(type, raw, explicitFields = null) {
  if (raw == null) return { data: [] };
  if (!Array.isArray(raw)) return { error: '关联记录筛选条件格式无效' };
  if (raw.length > 10) return { error: '关联记录筛选条件最多 10 条' };
  const fields = explicitFields || FLOW_RECORD_FILTER_FIELDS[type] || [];
  const allowed = Object.fromEntries(fields.map((f) => [f.key, f]));
  const out = [];
  for (const [i, item] of raw.entries()) {
    const no = i + 1;
    const field = String(item?.field || '').trim();
    const op = String(item?.op || 'eq').trim();
    if (!field) return { error: `第 ${no} 条筛选条件未选择字段` };
    const meta = allowed[field];
    if (!meta) return { error: `第 ${no} 条筛选条件的字段无效` };

    // 人员字段：只允许用户组 / 身份 / 指定人员 / 我的（本人、直属上级、最终上级）
    if (meta.type === 'user') {
      if (!FLOW_USER_FILTER_OP_VALUES.includes(op)) {
        return { error: `第 ${no} 条筛选条件：人员字段只能选择用户组、用户身份、指定人或我的` };
      }
      if (op === 'self') {
        const relation = String(item.value == null || item.value === '' ? 'self' : item.value).trim();
        if (!FLOW_SELF_RELATION_VALUES.includes(relation)) {
          return { error: `第 ${no} 条筛选条件：我的关系只能选择本人、直属上级或最终上级` };
        }
        out.push({ field, op, value: relation });
        continue;
      }
      if (op === 'in_group') {
        const groupId = String(item.value == null ? '' : item.value).trim();
        if (!USER_GROUP_UUID_RE.test(groupId)) return { error: `第 ${no} 条筛选条件的用户组无效` };
        if (!(await sql`SELECT 1 FROM user_groups WHERE id = ${groupId}`).length) {
          return { error: `第 ${no} 条筛选条件的用户组不存在` };
        }
        out.push({ field, op, value: groupId });
        continue;
      }
      if (op === 'has_role') {
        const role = String(item.value == null ? '' : item.value).trim();
        if (!ROLE_LABELS[role]) return { error: `第 ${no} 条筛选条件的身份无效` };
        out.push({ field, op, value: role });
        continue;
      }
      if (op === 'in_users') {
        const ids = [...new Set((Array.isArray(item.value) ? item.value : []).map((v) => String(v || '').trim()).filter(Boolean))];
        if (!ids.length) return { error: `第 ${no} 条筛选条件未选择指定人员` };
        if (ids.length > 200) return { error: `第 ${no} 条筛选条件的指定人员不能超过 200 人` };
        if (ids.some((id) => !USER_GROUP_UUID_RE.test(id))) return { error: `第 ${no} 条筛选条件的指定人员无效` };
        const found = await sql`SELECT id FROM oa_users WHERE id IN ${sql(ids)} AND status = 'active'`;
        if (found.length !== ids.length) return { error: `第 ${no} 条筛选条件的指定人员包含无效或停用账号` };
        out.push({ field, op, value: ids });
        continue;
      }
    }

    // 标签字段：包含 / 不包含，值为多选标签
    if (meta.type === 'tag') {
      if (!['in', 'not_in'].includes(op)) {
        return { error: `第 ${no} 条筛选条件：标签字段只能选择包含或不包含` };
      }
      const values = [...new Set((Array.isArray(item.value) ? item.value : []).map((v) => String(v || '').trim()).filter(Boolean))];
      if (!values.length) return { error: `第 ${no} 条筛选条件未选择标签` };
      const optionValues = new Set((meta.options || []).map((o) => String(o.value)));
      if (values.some((v) => !optionValues.has(v))) return { error: `第 ${no} 条筛选条件的标签无效` };
      out.push({ field, op, value: values });
      continue;
    }

    // 文本字段：包含 / 不包含 / 不为空 / 为空
    if (meta.type === 'text') {
      if (!['contains', 'not_contains', 'not_empty', 'empty'].includes(op)) {
        return { error: `第 ${no} 条筛选条件：文本字段只能选择包含、不包含、不为空或为空` };
      }
      if (op === 'empty' || op === 'not_empty') {
        out.push({ field, op, value: '' });
        continue;
      }
      const rawText = Array.isArray(item.value) ? item.value.join(',') : String(item.value == null ? '' : item.value);
      const terms = rawText.split(/[,，]/).map((v) => v.trim()).filter(Boolean);
      if (!terms.length) return { error: `第 ${no} 条筛选条件未填写文本` };
      if (terms.length > 20) return { error: `第 ${no} 条筛选条件的文本关键词不能超过 20 个` };
      if (terms.some((v) => v.length > 100)) return { error: `第 ${no} 条筛选条件的单个关键词不能超过 100 个字` };
      out.push({ field, op, value: terms.join(',') });
      continue;
    }

    // 数值字段：大于 / 大于等于 / 等于 / 小于等于 / 小于 / 不为空 / 为空
    if (meta.type === 'number') {
      if (!FLOW_NUMBER_FILTER_OP_VALUES.includes(op)) {
        return { error: `第 ${no} 条筛选条件：数值字段运算符无效` };
      }
      if (op === 'empty' || op === 'not_empty') {
        out.push({ field, op, value: '' });
        continue;
      }
      const rawNumber = String(item.value == null ? '' : item.value).trim();
      if (!rawNumber) return { error: `第 ${no} 条筛选条件未填写数值` };
      if (!Number.isFinite(Number(rawNumber))) return { error: `第 ${no} 条筛选条件的数值无效` };
      out.push({ field, op, value: rawNumber });
      continue;
    }

    // 布尔字段：是 / 否
    if (meta.type === 'bool') {
      const value = String(item.value == null ? '' : item.value).trim();
      if (!['true', 'false'].includes(value)) return { error: `第 ${no} 条筛选条件的布尔值无效` };
      out.push({ field, op: 'eq', value });
      continue;
    }

    // 日期等普通字段：等于 / 不等于 / 大小比较
    if (!FLOW_FILTER_OPS.includes(op)) return { error: `第 ${no} 条筛选条件的运算符无效` };
    const value = String(item.value == null ? '' : item.value).trim();
    if (!value) return { error: `第 ${no} 条筛选条件未填写筛选值` };
    if (value.length > 200) return { error: `第 ${no} 条筛选条件不能超过 200 个字` };
    out.push({ field, op, value });
  }
  return { data: out };
}

async function normalizeEntityFilters(type, raw) {
  const fields = FLOW_ENTITY_FILTER_FIELDS[type] || [];
  if (!fields.length) return { data: [] };
  return normalizeRecordFilters(type, raw, fields);
}

function tableFormulaTokenize(raw) {
  const src = String(raw == null ? '' : raw).trim();
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if ('+-*/()'.includes(ch)) { tokens.push({ type: ch }); i += 1; continue; }
    if (ch === '{') {
      const end = src.indexOf('}', i + 1);
      if (end < 0) return { error: '公式缺少右花括号' };
      const label = src.slice(i + 1, end).trim();
      if (!label) return { error: '公式中存在空的列引用' };
      tokens.push({ type: 'ref', label });
      i = end + 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      let dot = false;
      while (j < src.length && /[0-9.]/.test(src[j])) {
        if (src[j] === '.') {
          if (dot) return { error: '公式中的数字格式无效' };
          dot = true;
        }
        j += 1;
      }
      const text = src.slice(i, j);
      if (!/^\d*\.?\d+$/.test(text)) return { error: `公式中的数字“${text}”格式无效` };
      const value = Number(text);
      if (!Number.isFinite(value)) return { error: `公式中的数字“${text}”无效` };
      tokens.push({ type: 'num', value });
      i = j;
      continue;
    }
    return { error: `公式包含不支持的字符“${ch}”` };
  }
  return { tokens };
}

function evaluateTableFormula(raw, resolveRef) {
  const parsed = tableFormulaTokenize(raw);
  if (parsed.error) return { error: parsed.error };
  const tokens = parsed.tokens;
  let pos = 0;
  const fail = (reason) => { throw { __tableFormulaError: reason }; };
  const peek = () => tokens[pos];
  const parseFactor = () => {
    const token = peek();
    if (!token) fail('公式不完整');
    if (token.type === '+' || token.type === '-') {
      pos += 1;
      const value = parseFactor();
      return token.type === '-' ? -value : value;
    }
    if (token.type === 'num') { pos += 1; return token.value; }
    if (token.type === 'ref') {
      pos += 1;
      const resolved = resolveRef(token.label);
      if (!resolved || resolved.error) fail(resolved?.error || `公式引用的列“${token.label}”不存在`);
      if (resolved.pending) fail('__TABLE_FORMULA_PENDING__');
      if (resolved.empty) fail('__TABLE_FORMULA_EMPTY__');
      if (!Number.isFinite(resolved.value)) fail(`公式引用的列“${token.label}”不是有效数字`);
      return resolved.value;
    }
    if (token.type === '(') {
      pos += 1;
      const value = parseExpression();
      if (!peek() || peek().type !== ')') fail('公式缺少右括号');
      pos += 1;
      return value;
    }
    fail('公式格式无效');
    return 0;
  };
  const parseTerm = () => {
    let value = parseFactor();
    while (peek() && (peek().type === '*' || peek().type === '/')) {
      const op = peek().type;
      pos += 1;
      const right = parseFactor();
      value = op === '*' ? value * right : value / right;
    }
    return value;
  };
  const parseExpression = () => {
    let value = parseTerm();
    while (peek() && (peek().type === '+' || peek().type === '-')) {
      const op = peek().type;
      pos += 1;
      const right = parseTerm();
      value = op === '+' ? value + right : value - right;
    }
    return value;
  };
  try {
    if (!tokens.length) return { error: '公式不能为空' };
    const value = parseExpression();
    if (pos !== tokens.length) return { error: '公式格式无效' };
    if (!Number.isFinite(value)) return { error: '公式计算结果不是有效数字' };
    return { value };
  } catch (e) {
    if (e && e.__tableFormulaError) {
      if (e.__tableFormulaError === '__TABLE_FORMULA_PENDING__') return { pending: true };
      if (e.__tableFormulaError === '__TABLE_FORMULA_EMPTY__') return { empty: true };
      return { error: e.__tableFormulaError };
    }
    throw e;
  }
}

function tableColumnMaps(columns) {
  const byId = new Map();
  const byLabel = new Map();
  for (const col of columns || []) {
    byId.set(col.id, col);
    byLabel.set(String(col.label || '').trim(), col);
  }
  return { byId, byLabel };
}

function tableColumnDefault(type, value) {
  if (type === 'boolean') {
    return value === true || ['true', '1', '是', 'yes', 'on'].includes(String(value == null ? '' : value).toLowerCase());
  }
  if (type === 'text') return String(value == null ? '' : value).trim();
  if (value === '' || value == null) return '';
  const n = Number(value);
  return Number.isFinite(n) ? n : '';
}

function normalizeTableColumns(rawColumns, fieldNo) {
  if (!Array.isArray(rawColumns) || !rawColumns.length) return { error: `第 ${fieldNo} 个表单控件（表格）至少需要一列` };
  if (rawColumns.length > 12) return { error: `第 ${fieldNo} 个表单控件（表格）最多 12 列` };
  const columns = [];
  const seenIds = new Set();
  const seenLabels = new Set();
  for (const [j, raw] of rawColumns.entries()) {
    const colNo = j + 1;
    const type = String(raw?.type || '').trim();
    if (!FLOW_TABLE_COLUMN_TYPE_VALUES.includes(type)) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列类型无效` };
    const label = String(raw?.label || '').trim();
    if (!label) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列未填写列名` };
    if (label.length > 40) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列名称不能超过 40 个字` };
    if (seenLabels.has(label)) return { error: `第 ${fieldNo} 个表单控件（表格）列名“${label}”重复` };
    seenLabels.add(label);
    let id = String(raw?.id || crypto.randomUUID()).trim().slice(0, 60);
    if (!id) id = crypto.randomUUID();
    if (seenIds.has(id)) id = crypto.randomUUID();
    seenIds.add(id);
    const formula = String(raw?.formula || '').trim();
    if (formula.length > 300) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列公式不能超过 300 个字符` };
    if (formula && !FLOW_TABLE_NUMERIC_TYPES.has(type)) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列只有数值、百分比、货币列可以写公式` };
    const def = tableColumnDefault(type, raw?.default_value);
    if (type === 'text' && def.length > 200) return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列默认值不能超过 200 个字` };
    if (type !== 'text' && type !== 'boolean' && raw?.default_value !== '' && raw?.default_value != null && def === '') {
      return { error: `第 ${fieldNo} 个表单控件（表格）第 ${colNo} 列默认值必须是有效数字` };
    }
    columns.push({
      id,
      label,
      type,
      default_value: formula ? '' : def,
      formula,
    });
  }
  const { byId, byLabel } = tableColumnMaps(columns);
  const formulaDeps = new Map();
  for (const [j, col] of columns.entries()) {
    if (!col.formula) continue;
    const deps = [];
    const probe = evaluateTableFormula(col.formula, (ref) => {
      const target = byId.get(ref) || byLabel.get(String(ref || '').trim());
      if (!target) return { error: `公式引用的列“${ref}”不存在` };
      if (target.id === col.id) return { error: `第 ${j + 1} 列公式不能引用自身` };
      if (target.type === 'text') return { error: `公式不能引用文本列“${target.label}”` };
      if (target.formula) deps.push(target.id);
      return { value: 1 };
    });
    if (probe.error && probe.error !== '公式计算结果不是有效数字') {
      return { error: `第 ${fieldNo} 个表单控件（表格）第 ${j + 1} 列公式无效：${probe.error}` };
    }
    formulaDeps.set(col.id, deps);
  }
  const visiting = new Set();
  const visited = new Set();
  const hasCycle = (id) => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const dep of formulaDeps.get(id) || []) {
      if (hasCycle(dep)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const id of formulaDeps.keys()) {
    if (hasCycle(id)) return { error: `第 ${fieldNo} 个表单控件（表格）的公式存在循环引用` };
  }
  return { data: columns };
}

function normalizeTableSummary(rawSummary, columns, fieldNo) {
  const enabled = Boolean(rawSummary?.enabled);
  if (!enabled) return { data: { enabled: false, column_id: null, label: '' } };
  const columnId = String(rawSummary?.column_id || '').trim();
  const column = (columns || []).find((c) => c.id === columnId);
  if (!column) return { error: `第 ${fieldNo} 个表单控件（表格）汇总列无效` };
  if (!FLOW_TABLE_NUMERIC_TYPES.has(column.type)) return { error: `第 ${fieldNo} 个表单控件（表格）只能对数值、百分比或货币列求和` };
  const label = String(rawSummary?.label || '').trim() || '合计';
  if (label.length > 20) return { error: `第 ${fieldNo} 个表单控件（表格）汇总标签不能超过 20 个字` };
  return { data: { enabled: true, column_id: columnId, label } };
}

function tableRoundNumeric(type, value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  if (type === 'currency') return Math.round((n + Number.EPSILON) * 100) / 100;
  if (type === 'percent') return Math.round((n + Number.EPSILON) * 100) / 100;
  return Math.round((n + Number.EPSILON) * 1e6) / 1e6;
}

function computeTableRow(columns, rawRow) {
  const { byId, byLabel } = tableColumnMaps(columns);
  const values = {};
  const pending = new Set();
  for (const col of columns) {
    if (col.formula) { pending.add(col.id); continue; }
    values[col.id] = normalizeTableCellValue(col, rawRow && rawRow[col.id]);
  }
  for (let pass = 0; pass <= columns.length && pending.size; pass += 1) {
    for (const col of columns) {
      if (!pending.has(col.id)) continue;
      const result = evaluateTableFormula(col.formula, (ref) => {
        const target = byId.get(ref) || byLabel.get(String(ref || '').trim());
        if (!target) return { error: `公式引用的列“${ref}”不存在` };
        if (target.type === 'text') return { error: `公式不能引用文本列“${target.label}”` };
        if (!(target.id in values)) return { pending: true };
        const rawValue = values[target.id];
        if (rawValue === '' || rawValue == null) return { empty: true };
        if (target.type === 'boolean') return { value: rawValue ? 1 : 0 };
        return { value: Number(rawValue) };
      });
      if (result.pending) continue;
      pending.delete(col.id);
      values[col.id] = result.error || result.empty ? '' : tableRoundNumeric(col.type, result.value);
    }
  }
  for (const id of pending) values[id] = '';
  return values;
}

function normalizeTableCellValue(col, raw) {
  if (raw === undefined) raw = col.default_value;
  if (col.type === 'boolean') return tableColumnDefault('boolean', raw);
  if (col.type === 'text') return String(raw == null ? '' : raw).trim().slice(0, 200);
  if (raw === '' || raw == null) return '';
  const n = Number(raw);
  return Number.isFinite(n) ? n : '';
}

function normalizeTableValue(field, raw) {
  const columns = Array.isArray(field?.columns) ? field.columns : [];
  const rawRows = Array.isArray(raw?.rows) ? raw.rows : (Array.isArray(raw) ? raw : []);
  if (rawRows.length > FLOW_TABLE_MAX_ROWS) return { error: `“${field.label}”最多添加 ${FLOW_TABLE_MAX_ROWS} 行` };
  const rows = [];
  for (const [i, rawRow] of rawRows.entries()) {
    const row = rawRow && typeof rawRow === 'object' ? rawRow : {};
    for (const col of columns) {
      if (col.formula) continue;
      const value = row[col.id];
      if (col.type === 'text') {
        if (String(value == null ? '' : value).length > 200) return { error: `“${field.label}”第 ${i + 1} 行“${col.label}”不能超过 200 个字` };
      } else if (FLOW_TABLE_NUMERIC_TYPES.has(col.type) && value !== '' && value != null) {
        if (!Number.isFinite(Number(value))) return { error: `“${field.label}”第 ${i + 1} 行“${col.label}”必须填写有效数字` };
      }
    }
    rows.push(computeTableRow(columns, row));
  }
  let summary = null;
  const summaryCfg = field?.summary;
  if (summaryCfg?.enabled) {
    const column = columns.find((c) => c.id === summaryCfg.column_id);
    if (column) {
      const total = rows.reduce((sum, row) => {
        const n = Number(row[column.id]);
        return Number.isFinite(n) ? sum + n : sum;
      }, 0);
      summary = { column_id: column.id, value: tableRoundNumeric(column.type, total) };
    }
  }
  return { data: { rows, summary } };
}

function tableValueEmpty(field, value) {
  const columns = Array.isArray(field?.columns) ? field.columns : [];
  const rows = Array.isArray(value?.rows) ? value.rows : [];
  return !rows.some((row) => columns.some((col) => {
    const v = row?.[col.id];
    if (col.type === 'boolean') return v === true;
    if (FLOW_TABLE_NUMERIC_TYPES.has(col.type)) return v !== '' && v != null && Number.isFinite(Number(v));
    return String(v == null ? '' : v).trim() !== '';
  }));
}

async function normalizeFormFields(raw) {
  if (raw == null) return { data: [] };
  if (!Array.isArray(raw)) return { error: '表单控件格式无效' };
  if (raw.length > 50) return { error: '表单控件最多 50 项' };
  const out = [];
  for (const [i, item] of raw.entries()) {
    const no = i + 1;
    const rawType = String(item?.type || '').trim();
    // 旧的“日期范围选择器”统一并入半天日期范围选择器。
    const type = rawType === 'date_range' ? 'date_range_halfday' : rawType;
    if (!FLOW_FORM_FIELD_TYPE_VALUES.includes(type)) return { error: `第 ${no} 个表单控件的类型无效` };
    const label = String(item?.label || '').trim();
    if (!label) return { error: `第 ${no} 个表单控件未填写标签` };
    if (label.length > 60) return { error: `第 ${no} 个表单控件的标签不能超过 60 个字` };
    const placeholderTypes = ['text', 'textarea', 'select', 'multiselect', 'number'];
    const placeholder = placeholderTypes.includes(type) ? String(item?.placeholder || '').trim() : '';
    if (placeholder.length > 120) return { error: `第 ${no} 个表单控件的空值提示词不能超过 120 个字` };
    const rawDefault = Array.isArray(item?.default_value)
      ? (item.default_value.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).join('、'))
      : (item?.default_value ?? '');
    const defaultValue = type === 'number' ? String(rawDefault).trim() : '';
    if (defaultValue.length > 200) return { error: `第 ${no} 个表单控件的默认值不能超过 200 个字` };
    let options = [];
    if (type === 'select' || type === 'multiselect') {
      const rawOptions = Array.isArray(item.options) ? item.options : String(item.options || '').split(/\r?\n/);
      options = [...new Set(rawOptions.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 100);
      if (!options.length) return { error: `第 ${no} 个表单控件至少需要一个选项` };
      if (options.some((x) => x.length > 60)) return { error: `第 ${no} 个表单控件的单个选项不能超过 60 个字` };
    }
    const scale = type === 'number'
      ? flowNumberScaleKey(item.number_scale, Boolean(item.number_percent), item.unit)
      : '1';
    const scaleMeta = flowNumberScaleMeta(scale);
    const percent = type === 'number' && Boolean(scaleMeta.percent);
    const unit = type === 'number' ? String(scaleMeta.unit || '') : '';
    const numberValidate = type === 'number'
      && (item.number_validate === true
        || (item.number_validate === undefined && Array.isArray(item.number_validations) && item.number_validations.length > 0));
    const numberValidations = type === 'number'
      ? normalizeFlowNumberValidations(item.number_validations, numberValidate)
      : { data: [] };
    if (numberValidations.error) return { error: `第 ${no} 个表单控件：${numberValidations.error}` };
    const notBeforeSubmit = ['date', 'date_range', 'date_range_halfday'].includes(type)
      && Boolean(item.not_before_submit);

    let tableColumns = [];
    let tableSummary = { enabled: false, column_id: null, label: '' };
    if (type === 'table') {
      const normalizedColumns = normalizeTableColumns(item.columns, no);
      if (normalizedColumns.error) return { error: normalizedColumns.error };
      tableColumns = normalizedColumns.data;
      const normalizedSummary = normalizeTableSummary(item.summary, tableColumns, no);
      if (normalizedSummary.error) return { error: normalizedSummary.error };
      tableSummary = normalizedSummary.data;
    }

    let balanceDeduct = false;
    let balanceRules = [];
    if (['number', 'date', 'date_range_halfday', 'date_range'].includes(type) && Boolean(item.balance_deduct)) {
      balanceDeduct = true;
      const rawRules = Array.isArray(item.balance_rules) && item.balance_rules.length
        ? item.balance_rules
        : (item.balance_record_type
          ? [{ record_type: item.balance_record_type, record_filters: item.balance_record_filters, field: item.balance_field }]
          : []);
      if (!rawRules.length) return { error: `第 ${no} 个表单控件开启余额扣减时至少需要一个扣减项` };
      if (rawRules.length > 10) return { error: `第 ${no} 个表单控件的扣减项不能超过 10 个` };
      for (const [ri, rawRule] of rawRules.entries()) {
        const seq = ri + 1;
        const recordType = String(rawRule?.record_type || '').trim();
        if (!FLOW_BALANCE_RECORD_TYPES.includes(recordType)) {
          return { error: `第 ${no} 个表单控件第 ${seq} 个扣减项的记录表无效` };
        }
        const rawBalanceFilters = rawRule?.record_filters;
        if (!Array.isArray(rawBalanceFilters) || !rawBalanceFilters.length) {
          return { error: `第 ${no} 个表单控件第 ${seq} 个扣减项至少需要一条筛选条件` };
        }
        const normalizedFilters = await normalizeRecordFilters(recordType, rawBalanceFilters);
        if (normalizedFilters.error) return { error: `第 ${no} 个表单控件第 ${seq} 个扣减项：${normalizedFilters.error}` };
        const numericFields = (FLOW_RECORD_FILTER_FIELDS[recordType] || []).filter((f) => f.type === 'number');
        const fieldKey = String(rawRule?.field || '').trim();
        if (!numericFields.some((f) => f.key === fieldKey)) {
          return { error: `第 ${no} 个表单控件第 ${seq} 个扣减项的数值字段无效` };
        }
        balanceRules.push({ record_type: recordType, record_filters: normalizedFilters.data, field: fieldKey });
      }
    }
    const firstBalance = balanceRules[0] || {};

    out.push({
      id: String(item.id || crypto.randomUUID()).trim().slice(0, 60),
      type,
      label,
      placeholder,
      default_value: defaultValue,
      required: Boolean(item.required),
      options,
      number_scale: scale,
      unit,
      number_percent: percent,
      number_validate: numberValidate,
      number_validations: numberValidations.data,
      columns: tableColumns,
      summary: tableSummary,
      excel_import: type === 'table' && Boolean(item.excel_import),
      excel_export: type === 'table' && Boolean(item.excel_export),
      not_before_submit: notBeforeSubmit,
      balance_deduct: balanceDeduct,
      balance_rules: balanceRules,
      balance_record_type: firstBalance.record_type || null,
      balance_record_filters: firstBalance.record_filters || [],
      balance_field: firstBalance.field || null,
    });
  }
  return { data: out };
}

function normalizeFlowSteps(steps) {
  if (!Array.isArray(steps) || !steps.length) return { error: '请至少配置一个审批节点' };
  const allowedRoles = new Set([...FLOW_SPECIAL_APPROVERS, ...APPROVER_ROLES]);
  const out = [];
  for (const [i, s] of steps.entries()) {
    if (!s) continue;
    const no = i + 1;
    const approverRole = s.approver_role ? String(s.approver_role).trim() : null;
    const approverUserId = s.approver_user_id ? String(s.approver_user_id).trim() : null;
    if (!approverRole && !approverUserId) return { error: `第 ${no} 个节点未选择审批人` };
    if (approverRole && !allowedRoles.has(approverRole)) {
      return { error: `第 ${no} 个节点的审批角色无效` };
    }
    if (approverRole && approverUserId) return { error: `第 ${no} 个节点只能选择一种审批方式` };
    if (approverUserId && !USER_GROUP_UUID_RE.test(approverUserId)) {
      return { error: `第 ${no} 个节点的指定人员无效` };
    }
    const requiresAttachment = Boolean(s.requires_attachment);
    const attachmentLabel = requiresAttachment ? String(s.attachment_label || '').trim() : '';
    if (requiresAttachment && !attachmentLabel) return { error: `第 ${no} 个节点需填写附件名称` };
    if (attachmentLabel.length > 80) return { error: `第 ${no} 个节点的附件名称不能超过 80 个字` };
    const rawTimeout = s.timeout_days == null || s.timeout_days === '' ? null : Number(s.timeout_days);
    if (rawTimeout !== null && (!Number.isInteger(rawTimeout) || rawTimeout < 1 || rawTimeout > 3650)) {
      return { error: `第 ${no} 个节点审批超时天数需为 1 到 3650 的整数` };
    }
    out.push({
      step_name: String(s.step_name || '').trim() || `第 ${no} 级审批`,
      approver_role: approverRole,
      approver_user_id: approverUserId,
      requires_attachment: requiresAttachment,
      attachment_label: attachmentLabel || null,
      requires_remark: Boolean(s.requires_remark),
      allow_agent_approve: Boolean(s.allow_agent_approve),
      allow_transfer: Boolean(s.allow_transfer),
      timeout_days: rawTimeout,
    });
  }
  if (!out.length) return { error: '请至少配置一个审批节点' };
  return { steps: out };
}

async function normalizeFlowPayload(b, cur, flowId) {
  const processType = String(b.business_type !== undefined ? (b.business_type || '') : (cur?.business_type || '')).trim();
  if (!FLOW_PROCESS_TYPES.includes(processType)) return { error: '请选择绑定流程' };
  const name = String(b.name !== undefined ? (b.name || '') : (cur?.name || '')).trim();
  if (!name) return { error: '请填写审批流名称' };
  if (name.length > 60) return { error: '审批流名称不能超过 60 个字' };
  const groupId = String(b.user_group_id !== undefined ? (b.user_group_id || '') : (cur?.user_group_id || '')).trim();
  if (groupId && !USER_GROUP_UUID_RE.test(groupId)) return { error: '用户组无效' };
  if (!groupId) return { error: '请选择适用用户组' };
  if (!(await sql`SELECT 1 FROM user_groups WHERE id = ${groupId}`).length) return { error: '用户组不存在' };

  const linkFlowEnabled = Boolean(b.link_flow_enabled !== undefined ? b.link_flow_enabled : cur?.link_flow_enabled);
  const linkFlowType = linkFlowEnabled
    ? String(
      b.link_record_type !== undefined ? (b.link_record_type || '')
        : b.link_flow_type !== undefined ? (b.link_flow_type || '') : (cur?.link_flow_type || ''),
    ).trim()
    : '';
  if (linkFlowEnabled && !FLOW_RECORD_TYPES.includes(linkFlowType)) return { error: '请选择关联记录类型' };
  const rawRecordFilters = b.link_record_filters !== undefined ? b.link_record_filters : (cur?.link_record_filters || []);
  const recordFilters = await normalizeRecordFilters(linkFlowType, linkFlowEnabled ? rawRecordFilters : []);
  if (recordFilters.error) return { error: recordFilters.error };
  const linkFlowUnique = linkFlowEnabled && Boolean(b.link_flow_unique !== undefined ? b.link_flow_unique : cur?.link_flow_unique);

  const linkProjectEnabled = Boolean(b.link_project_enabled !== undefined ? b.link_project_enabled : cur?.link_project_enabled);
  const rawProjectStages = linkProjectEnabled
    ? (b.link_project_stages !== undefined ? b.link_project_stages : (cur?.link_project_stages || []))
    : [];
  const projectStages = Array.isArray(rawProjectStages)
    ? [...new Set(rawProjectStages.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, FLOW_PROJECT_STAGES.length)
    : [];
  if (projectStages.some((s) => !FLOW_PROJECT_STAGES.includes(s))) return { error: '项目阶段无效' };
  const projectPipeline = linkProjectEnabled
    ? String(b.link_project_pipeline !== undefined ? (b.link_project_pipeline || '') : (cur?.link_project_pipeline || '')).trim()
    : '';
  if (projectPipeline && !['pre', 'post', 'dropped'].includes(projectPipeline)) return { error: '项目管线无效' };

  const linkFundEnabled = Boolean(b.link_fund_enabled !== undefined ? b.link_fund_enabled : cur?.link_fund_enabled);
  const rawFundStages = linkFundEnabled
    ? (b.link_fund_stages !== undefined ? b.link_fund_stages : (cur?.link_fund_stages || []))
    : [];
  const fundStages = Array.isArray(rawFundStages)
    ? [...new Set(rawFundStages.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, FLOW_FUND_STAGES.length)
    : [];
  if (fundStages.some((s) => !FLOW_FUND_STAGES.includes(s))) return { error: '基金阶段无效' };
  const fundId = linkFundEnabled
    ? String(b.link_fund_id !== undefined ? (b.link_fund_id || '') : (cur?.link_fund_id || '')).trim()
    : '';
  if (fundId) {
    if (!USER_GROUP_UUID_RE.test(fundId)) return { error: '关联基金无效' };
    if (!(await sql`SELECT 1 FROM funds WHERE id = ${fundId}`).length) return { error: '关联基金不存在' };
  }

  const linkEntityEnabled = Boolean(b.link_entity_enabled !== undefined ? b.link_entity_enabled : cur?.link_entity_enabled);
  const linkEntityType = linkEntityEnabled
    ? String(
      b.link_entity_type !== undefined ? (b.link_entity_type || '') : (cur?.link_entity_type || ''),
    ).trim()
    : '';
  if (linkEntityEnabled && !FLOW_ENTITY_TYPE_VALUES.includes(linkEntityType)) {
    return { error: '请选择关联主体类型' };
  }
  const rawEntityFilters = b.link_entity_filters !== undefined ? b.link_entity_filters : (cur?.link_entity_filters || []);
  const entityFilters = linkEntityEnabled
    ? await normalizeEntityFilters(linkEntityType, rawEntityFilters)
    : { data: [] };
  if (entityFilters.error) return { error: entityFilters.error };

  const rawSubtype = String(b.business_subtype !== undefined ? (b.business_subtype || '') : (cur?.business_subtype || '')).trim();
  if (rawSubtype && !['travel', 'general', 'nda_ts', 'investment_agreement'].includes(rawSubtype)) return { error: '业务子类型无效' };
  const businessSubtype = ['expense', 'seal'].includes(processType) ? (rawSubtype || null) : null;

  let leaveCodes = null;
  if (b.leave_type_codes !== undefined) {
    leaveCodes = Array.isArray(b.leave_type_codes)
      ? [...new Set(b.leave_type_codes.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 30) : [];
  } else if (cur?.leave_type_codes) leaveCodes = cur.leave_type_codes;

  const stepsRaw = b.steps !== undefined ? b.steps : (cur?.steps || []);
  const normalized = normalizeFlowSteps(stepsRaw);
  if (normalized.error) return { error: normalized.error };

  const formFieldsRaw = b.form_fields !== undefined ? b.form_fields : (cur?.form_fields || []);
  const formFields = await normalizeFormFields(formFieldsRaw);
  if (formFields.error) return { error: formFields.error };

  if (linkFlowEnabled && linkFlowUnique) {
    // 唯一关联在单据发起时校验；配置层允许多个地区的同类流程并存
  }

  return {
    data: {
      business_type: processType,
      name,
      description: b.description !== undefined ? (b.description || null) : (cur?.description || null),
      user_group_id: groupId,
      status: b.status || cur?.status || 'active',
      allow_agent_start: Boolean(b.allow_agent_start !== undefined ? b.allow_agent_start : cur?.allow_agent_start),
      link_flow_enabled: linkFlowEnabled,
      link_flow_type: linkFlowType || null,
      link_record_filters: recordFilters.data,
      link_flow_unique: linkFlowUnique,
      link_project_enabled: linkProjectEnabled,
      link_project_pipeline: projectPipeline || null,
      link_project_stages: projectStages,
      link_fund_enabled: linkFundEnabled,
      link_fund_id: fundId || null,
      link_fund_stages: fundStages,
      link_entity_enabled: linkEntityEnabled,
      link_entity_type: linkEntityType || null,
      link_entity_filters: entityFilters.data,
      leave_type_codes: leaveCodes && leaveCodes.length ? leaveCodes : null,
      business_subtype: businessSubtype,
      form_fields: formFields.data,
      steps: normalized.steps,
    },
  };
}

app.post('/api/approval-flows', auth, perm('flow_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const normalized = await normalizeFlowPayload(b, null, null);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  const d = normalized.data;
  const linkConfig = buildFlowLinkConfig(d);
  const stepConfig = buildFlowStepConfig(d.steps);
  const flow = (await sql`INSERT INTO approval_flows
    (business_type, name, description, user_group_id, status, allow_agent_start,
     leave_type_codes, business_subtype, form_fields, link_config, step_config)
    VALUES (${d.business_type}, ${d.name}, ${d.description}, ${d.user_group_id}, ${d.status || 'active'}, ${d.allow_agent_start},
      ${d.leave_type_codes}, ${d.business_subtype},
      ${sql.json(d.form_fields)}, ${sql.json(linkConfig)}, ${sql.json(stepConfig)})
    RETURNING *`)[0];
  const out = decorateFlow(flow);
  out.steps = await loadFlowSteps(out);
  res.status(201).json({ data: out });
}));
app.patch('/api/approval-flows/:id', auth, perm('flow_admin'), wrap(async (req, res) => {
  const b = req.body || {};
  const cur = decorateFlow((await sql`SELECT * FROM approval_flows WHERE id = ${req.params.id}`)[0]);
  if (!cur) return res.status(404).json({ error: '审批流不存在' });
  cur.steps = await loadFlowSteps(cur);
  const normalized = await normalizeFlowPayload(b, cur, cur.id);
  if (normalized.error) return res.status(400).json({ error: normalized.error });
  const d = normalized.data;
  await sql`UPDATE approval_flows SET
    business_type = ${d.business_type}, name = ${d.name}, description = ${d.description},
    user_group_id = ${d.user_group_id}, status = ${d.status || cur.status}, allow_agent_start = ${d.allow_agent_start},
    leave_type_codes = ${d.leave_type_codes},
    business_subtype = ${d.business_subtype}, form_fields = ${sql.json(d.form_fields)},
    link_config = ${sql.json(buildFlowLinkConfig(d))}, step_config = ${sql.json(buildFlowStepConfig(d.steps))}
    WHERE id = ${cur.id}`;
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- 行业赛道 / 公司库 / 项目管线
const L2U = (v) => (v && String(v).trim() ? String(v).trim() : null);

async function userRoleOk(user) {
  return ['super_admin', 'hr_admin', 'partner', 'investment_manager'].includes(user.role);
}

app.get('/api/industry-tracks', auth, wrap(async (req, res) => {
  res.json({ data: await sql`SELECT id, level, parent_id, name, sort FROM industry_tracks ORDER BY level, sort, name` });
}));
app.post('/api/industry-tracks', auth, perm('account_admin'), wrap(async (req, res) => {
  const { level, parent_id, name } = req.body || {};
  const lv = Number(level);
  if (![1, 2, 3].includes(lv)) return res.status(400).json({ error: '层级无效' });
  if (!name || !String(name).trim()) return res.status(400).json({ error: '赛道名称必填' });
  if (lv > 1 && !parent_id) return res.status(400).json({ error: '请选择上级赛道' });
  const sibs = lv === 1
    ? await sql`SELECT COALESCE(MAX(sort), 0) AS mx FROM industry_tracks WHERE level = 1`
    : await sql`SELECT COALESCE(MAX(sort), 0) AS mx FROM industry_tracks WHERE level = ${lv} AND parent_id = ${parent_id}`;
  const nextSort = Number(sibs[0].mx) + 1;
  const row = (await sql`INSERT INTO industry_tracks (level, parent_id, name, sort)
    VALUES (${lv}, ${lv === 1 ? null : parent_id}, ${String(name).trim()}, ${nextSort}) RETURNING *`)[0];
  res.status(201).json({ data: row });
}));
app.patch('/api/industry-tracks/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ error: '赛道名称必填' });
  await sql`UPDATE industry_tracks SET name = ${name} WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));
app.delete('/api/industry-tracks/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const child = await sql`SELECT 1 FROM industry_tracks WHERE parent_id = ${req.params.id}`;
  if (child.length) return res.status(400).json({ error: '请先删除下级赛道' });
  await sql`DELETE FROM industry_tracks WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));
// 同级赛道排序（拖拽后提交该组全部 id）
app.put('/api/industry-tracks/order', auth, perm('account_admin'), wrap(async (req, res) => {
  const ids = (req.body || {}).ids;
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: '排序数据为空' });
  const rows = await sql`SELECT id, level, parent_id FROM industry_tracks WHERE id IN ${sql(ids)}`;
  if (rows.length !== ids.length) return res.status(400).json({ error: '包含不存在的赛道' });
  const first = rows[0];
  if (rows.some((r) => r.level !== first.level || String(r.parent_id || '') !== String(first.parent_id || ''))) {
    return res.status(400).json({ error: '只能在同一层级、同一上级下排序' });
  }
  for (const [i, id] of ids.entries()) {
    await sql`UPDATE industry_tracks SET sort = ${i + 1} WHERE id = ${id}`;
  }
  res.json({ ok: true });
}));

app.get('/api/org-users', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT id, username, full_name, role FROM oa_users WHERE status = 'active' ORDER BY role, created_at`;
  const profiles = readUserProfiles();
  res.json({ data: rows.map((u) => ({ ...u, avatar: String((profiles[u.id] || {}).avatar || '') })) });
}));

const withFundMetrics = async (rows) => {
  const list = (Array.isArray(rows) ? rows : [rows]).filter(Boolean);
  if (!list.length) return Array.isArray(rows) ? [] : null;
  const metrics = await computeFundMetrics(sql, list.map((r) => r.id));
  const out = list.map((r) => decorateFund(applyFundMetrics(r, metrics)));
  return Array.isArray(rows) ? out : out[0];
};

app.get('/api/funds', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM funds WHERE status = 'active' ORDER BY establishment_date DESC NULLS LAST, created_at`;
  res.json({ data: await withFundMetrics(rows) });
}));

app.get('/api/funds/overview', auth, wrap(async (req, res) => {
  res.json({ data: await buildFundOverview(sql) });
}));

const FUND_TEXT_FIELDS = [
  'logo_url',
  'short_name', 'fund_type', 'legal_form', 'currency', 'manager_name', 'manager_reg_no', 'gp_name',
  'filing_code', 'lifecycle_stage', 'registered_address', 'office_address', 'management_fee',
  'management_fee_mode',
  'carried_interest', 'investment_stage', 'focus_tracks', 'investment_region', 'strategy',
  'custodian_name', 'fundraising_supervisor', 'fund_lead', 'contact_person', 'contact_phone', 'notes',
];
const FUND_DATE_FIELDS = ['establishment_date', 'filing_date'];
const FUND_NUM_FIELDS = [
  'committed_size', 'paid_in_size', 'investment_period_years', 'exit_period_years',
  'portfolio_count', 'invested_amount', 'dpi', 'tvpi', 'irr',
  'management_fee_rate', 'carried_interest_rate', 'hurdle_rate',
];
const cleanFundInvestors = (value) => (Array.isArray(value) ? value : []).map((x) => ({
  name: String((x && x.name) || '').trim(),
  type: x && x.type === 'GP' ? 'GP' : 'LP',
  committed_amount: Number((x && x.committed_amount) || 0),
  share: Number((x && x.share) || 0),
  paid_in_amount: Number((x && x.paid_in_amount) || 0),
})).filter((x) => x.name);
const decorateFund = (row) => {
  if (!row) return row;
  const profiles = readUserProfiles();
  const committee = (Array.isArray(row.committee) ? row.committee : []).map((m) => ({
    ...m,
    avatar: String((profiles[m.user_id] || {}).avatar || ''),
  }));
  return {
    ...row,
    committee,
    committee_count: committee.length,
    committee_issue: committeeIssue(committee),
  };
};

const pickFundFields = (body) => {
  const out = {};
  if (body.name !== undefined) out.name = String(body.name || '').trim();
  FUND_TEXT_FIELDS.forEach((k) => {
    if (body[k] !== undefined) out[k] = body[k] == null ? null : String(body[k]).trim();
  });
  FUND_DATE_FIELDS.forEach((k) => { if (body[k] !== undefined) out[k] = body[k] || null; });
  FUND_NUM_FIELDS.forEach((k) => {
    if (body[k] !== undefined) out[k] = body[k] === '' || body[k] == null ? null : Number(body[k]);
  });
  return out;
};
const FUND_EDIT_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin'];

app.get('/api/funds/:id', auth, wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM funds WHERE id = ${req.params.id} AND status = 'active'`)[0];
  if (!row) return res.status(404).json({ error: '基金不存在' });
  const data = await withFundMetrics(row);
  data.portfolio = await computeFundPortfolio(sql, row.id);
  res.json({ data });
}));

app.post('/api/funds', auth, wrap(async (req, res) => {
  if (!FUND_EDIT_ROLES.includes(req.user.role)) return res.status(403).json({ error: '仅合伙人、投资经理可创建基金' });
  const body = req.body || {};
  if (!String(body.name || '').trim()) return res.status(400).json({ error: '基金全称必填' });
  for (const k of FUND_NUM_FIELDS) {
    if (body[k] !== undefined && body[k] !== '' && body[k] != null && !Number.isFinite(Number(body[k]))) {
      return res.status(400).json({ error: `字段 ${k} 必须是数字` });
    }
  }
  let committee;
  try {
    committee = await validateFundCommittee(sql, body.committee);
  } catch (e) {
    if (e.statusCode) return res.status(e.statusCode).json({ error: e.message });
    throw e;
  }
  const payload = {
    fund_type: '创业投资基金', legal_form: '有限合伙', currency: 'CNY',
    lifecycle_stage: '募集期', portfolio_count: 0, invested_amount: 0, status: 'active',
    ...pickFundFields(body),
  };
  try {
    const investors = cleanFundInvestors(body.investors);
    const row = (await sql`INSERT INTO funds ${sql(payload)} RETURNING *`)[0];
    const creatorRole = { partner: '合伙人', investment_manager: '投资经理', risk_manager: '风控经理', operation_manager: '运营经理' }[req.user.role] || '投资经理';
    await sql`INSERT INTO fund_collab_members (fund_id, user_id, role)
      VALUES (${row.id}, ${req.user.id}, ${creatorRole}) ON CONFLICT (fund_id, user_id) DO NOTHING`;
    const updated = (await sql`UPDATE funds SET investors = ${sql.json(investors)},
      committee = ${sql.json(committee)} WHERE id = ${row.id} RETURNING *`)[0];
    res.status(201).json({ data: await withFundMetrics(updated) });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '基金全称已存在' });
    throw e;
  }
}));

app.patch('/api/funds/:id', auth, wrap(async (req, res) => {
  if (!FUND_EDIT_ROLES.includes(req.user.role)) return res.status(403).json({ error: '仅合伙人、投资经理可编辑基金' });
  const body = req.body || {};
  if (body.name !== undefined && !String(body.name).trim()) return res.status(400).json({ error: '基金全称必填' });
  for (const k of FUND_NUM_FIELDS) {
    if (body[k] !== undefined && body[k] !== '' && body[k] != null && !Number.isFinite(Number(body[k]))) {
      return res.status(400).json({ error: `字段 ${k} 必须是数字` });
    }
  }
  const patch = pickFundFields(body);
  const hasInvestors = body.investors !== undefined;
  const hasCommittee = body.committee !== undefined;
  if (!Object.keys(patch).length && !hasInvestors && !hasCommittee) return res.status(400).json({ error: '没有可更新字段' });
  let committee;
  if (hasCommittee) {
    try {
      committee = await validateFundCommittee(sql, body.committee);
    } catch (e) {
      if (e.statusCode) return res.status(e.statusCode).json({ error: e.message });
      throw e;
    }
  }
  try {
    let row;
    if (Object.keys(patch).length) {
      patch.updated_at = new Date().toISOString();
      row = (await sql`UPDATE funds SET ${sql(patch)} WHERE id = ${req.params.id} RETURNING *`)[0];
    } else {
      row = (await sql`SELECT * FROM funds WHERE id = ${req.params.id}`)[0];
    }
    if (!row) return res.status(404).json({ error: '基金不存在' });
    if (hasInvestors || hasCommittee) {
      const nextInvestors = hasInvestors ? cleanFundInvestors(body.investors) : row.investors;
      const nextCommittee = hasCommittee ? committee : row.committee;
      row = (await sql`UPDATE funds SET investors = ${sql.json(Array.isArray(nextInvestors) ? nextInvestors : [])},
        committee = ${sql.json(Array.isArray(nextCommittee) ? nextCommittee : [])}, updated_at = now()
        WHERE id = ${req.params.id} RETURNING *`)[0];
    }
    res.json({ data: await withFundMetrics(row) });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: '基金全称已存在' });
    throw e;
  }
}));

app.delete('/api/funds/:id', auth, wrap(async (req, res) => {
  if (!FUND_EDIT_ROLES.includes(req.user.role)) return res.status(403).json({ error: '仅合伙人、投资经理可删除基金' });
  const cur = (await sql`SELECT id, name FROM funds WHERE id = ${req.params.id}`)[0];
  if (!cur) return res.status(404).json({ error: '基金不存在' });
  const [p] = await sql`SELECT count(*)::int AS n FROM projects WHERE fund_id = ${req.params.id}`;
  const [t] = await sql`SELECT count(*)::int AS n FROM fund_transactions WHERE fund_id = ${req.params.id}`;
  const [pos] = await sql`SELECT count(*)::int AS n FROM fund_investor_positions WHERE fund_id = ${req.params.id}`;
  const [f] = await sql`SELECT count(*)::int AS n FROM investor_cashflows WHERE fund_id = ${req.params.id}`;
  if (p.n || t.n || pos.n || f.n) {
    return res.status(400).json({ error: `该基金已有 ${p.n} 个关联项目、${t.n} 笔交易、${pos.n} 条投资人认缴、${f.n} 条资金流水，不能删除` });
  }
  await sql`DELETE FROM funds WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));

// 首页关系图谱：账号 → 推进中项目
app.get('/api/org-graph', auth, wrap(async (req, res) => {
  const users = await sql`SELECT id, username, full_name, role, status FROM oa_users ORDER BY created_at`;
  const preProjects = await sql`
    SELECT p.id, p.name, p.stage, p.pipeline, p.entry_by, c.full_name AS company_name
    FROM projects p JOIN companies c ON c.id = p.company_id
    WHERE p.stage IN ('储备', '尽调', '协议')
    ORDER BY p.created_at`;
  const postProjects = await sql`
    SELECT p.id, p.name, p.stage, p.pipeline, p.entry_by, c.full_name AS company_name
    FROM projects p JOIN companies c ON c.id = p.company_id
    WHERE p.stage = '投后'
    ORDER BY p.created_at`;
  const funds = await sql`
    SELECT id, name, short_name, fund_type, manager_name, invested_amount, status
    FROM funds WHERE status = 'active' ORDER BY created_at`;
  const members = await sql`SELECT project_id, user_id, role FROM project_members`;
  const memberMap = new Map();
  for (const m of members) {
    if (!memberMap.has(m.project_id)) memberMap.set(m.project_id, []);
    memberMap.get(m.project_id).push(m);
  }
  const memberLinks = (projects) => {
    const links = [];
    const seen = new Set();
    const addLink = (source, target, kind, label, amount) => {
      const key = `${source}|${target}`;
      if (seen.has(key)) return;
      seen.add(key);
      links.push({ source, target, kind, label: label || '', amount: amount || 0 });
    };
    for (const p of projects) {
      const list = memberMap.get(p.id) || [];
      for (const m of list) addLink(m.user_id, p.id, 'member', m.role || '项目成员');
      if (p.entry_by && !list.some((m) => String(m.user_id) === String(p.entry_by))) {
        addLink(p.entry_by, p.id, 'owner', '项目负责人');
      }
    }
    return links;
  };

  const postIds = postProjects.map((p) => p.id);
  const fundRows = postIds.length ? await sql`
    SELECT t.fund_id, t.project_id, SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END)::float8 AS amount
    FROM fund_transactions t
    JOIN projects p ON p.id = t.project_id
    WHERE p.stage = '投后' AND t.amount < 0
    GROUP BY t.fund_id, t.project_id
    HAVING SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END) > 0` : [];
  const fundIds = new Set(funds.map((f) => f.id));
  const postIdSet = new Set(postIds);
  const fundLinks = fundRows
    .filter((r) => fundIds.has(r.fund_id) && postIdSet.has(r.project_id))
    .map((r) => ({ source: r.fund_id, target: r.project_id, kind: 'fund', label: '基金出资', amount: Number(r.amount) || 0 }));

  res.json({
    data: {
      users,
      modes: {
        pre: { projects: preProjects, links: memberLinks(preProjects) },
        post: { projects: postProjects, links: memberLinks(postProjects) },
        fund: { funds, projects: postProjects, links: fundLinks },
      },
    },
  });
}));

/* ---------------------------------------------------------------- 公共知识库（数据库存储） */
registerKb(app, { sql, auth, wrap, dataDir, uploadDir, extractDocx, extractXlsx, extractPptx });
registerKbLibs(app, { sql, auth, wrap, dataDir, extractDocx, extractXlsx, extractPptx });

/* ---------------------------------------------------------------- AI 管理 */
const AI_TABLES = { models: 'ai_models', mcp: 'ai_mcp_servers', skills: 'ai_skills', agents: 'ai_agents', tools: 'ai_tools', a2a: 'ai_a2a_agents', harnesses: 'ai_harness_connections' };

const AGENT_ARRAY_FIELDS = ['skill_ids', 'tool_ids', 'cli_ids'];
const AGENT_WRITABLE_FIELDS = ['name', 'role', 'avatar', 'status', 'note', 'harness_id', 'model_id', ...AGENT_ARRAY_FIELDS];

function agentUuid(value) {
  const text = String(value || '').trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text) ? text : null;
}

function agentIdArray(value) {
  let list = value;
  if (typeof list === 'string') {
    const text = list.trim();
    if (!text) return [];
    if (text.startsWith('[')) {
      try { list = JSON.parse(text); } catch { list = text.split(','); }
    } else {
      list = text.split(',');
    }
  }
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(agentUuid).filter(Boolean))];
}

async function loadAgentRefMaps() {
  const [models, skills, tools, cli, harnesses] = await Promise.all([
    sql`SELECT id, name, vendor, model_id, status FROM ai_models ORDER BY sort, created_at`,
    sql`SELECT id, name, category, status FROM ai_skills ORDER BY category, name`,
    sql`SELECT id, code, name, kind, module, provider, status, builtin FROM ai_tools ORDER BY module, name`,
    sql`SELECT id, name, scope, status, runtime, command FROM ai_cli_connections ORDER BY scope, name`,
    sql`SELECT id, name, harness, model, status FROM ai_harness_connections ORDER BY created_at`,
  ]);
  const map = (rows) => new Map(rows.map((r) => [String(r.id), r]));
  return { models: map(models), skills: map(skills), tools: map(tools), cli: map(cli), harnesses: map(harnesses) };
}

function agentView(row, refs) {
  if (!row) return row;
  const skillIds = agentIdArray(row.skill_ids);
  const toolIds = agentIdArray(row.tool_ids);
  const cliIds = agentIdArray(row.cli_ids);
  const model = row.model_id ? refs.models.get(String(row.model_id)) : null;
  const harness = row.harness_id ? refs.harnesses.get(String(row.harness_id)) : null;
  const skills = skillIds.map((id) => refs.skills.get(id)).filter(Boolean);
  const tools = toolIds.map((id) => refs.tools.get(id)).filter(Boolean);
  const cli = cliIds.map((id) => refs.cli.get(id)).filter(Boolean);
  const selectedSkills = new Set(skills.map((s) => String(s.name || '').trim()));
  const selectedTools = new Set(tools.map((t) => String(t.code || '').trim()));
  const oldSkills = String(row.skills || '').split('/').map((s) => s.trim()).filter((s) => s && s !== '—')
    .map((s) => (s === '前端资讯摘要' ? '前沿资讯摘要' : s));
  const oldTools = String(row.tools || '').split(',').map((s) => s.trim()).filter((s) => s && s !== '—');
  return {
    ...row,
    model_id: harness ? null : (model ? model.id : null),
    model_name: harness ? '跟随 Harness' : (model ? model.name : (row.model || '')),
    harness_name: harness ? harness.name : '',
    skill_ids: skillIds,
    skill_names: skills.map((s) => s.name),
    tool_ids: toolIds,
    tool_names: tools.map((t) => t.name),
    tool_codes: tools.map((t) => t.code),
    cli_ids: cliIds,
    cli_names: cli.map((c) => c.name),
    skill_count: skillIds.length,
    tool_count: toolIds.length,
    cli_count: cliIds.length,
    unmatched_skills: oldSkills.filter((name) => !selectedSkills.has(name)),
    unmatched_tools: oldTools.filter((code) => !selectedTools.has(code)),
    memory_managed_by_user: String(row.name || '') === '个人助理',
  };
}

async function agentViews(rows) {
  const refs = await loadAgentRefMaps();
  return rows.map((row) => agentView(row, refs));
}

async function assertAgentRefs(table, ids, label) {
  if (!ids.length) return [];
  const rows = await sql`SELECT id, name, status FROM ${sql(table)} WHERE id = ANY(${ids}::uuid[])`;
  const found = new Map(rows.map((r) => [String(r.id), r]));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) {
    const error = new Error(`${label}不存在或已删除，请刷新后重试`);
    error.status = 400;
    throw error;
  }
  const disabled = rows.filter((r) => String(r.status || '') === 'off');
  if (disabled.length) {
    const error = new Error(`${label}已停用：${disabled.map((r) => r.name).join('、')}`);
    error.status = 400;
    throw error;
  }
  return rows;
}

async function prepareAgentBody(input, existing = null, isCreate = false) {
  const raw = input || {};
  const body = {};
  if (isCreate) body.is_system = false;
  for (const key of AGENT_WRITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) body[key] = raw[key];
  }
  if (isCreate && !String(body.name || '').trim()) {
    const error = new Error('请填写智能体名称');
    error.status = 400;
    throw error;
  }
  if (existing && existing.is_system) {
    for (const key of ['name', 'role']) {
      if (Object.prototype.hasOwnProperty.call(raw, key)
        && String(raw[key] || '').trim() !== String(existing[key] || '').trim()) {
        const error = new Error(`系统默认智能体的${key === 'name' ? '名称' : '角色定位'}不可修改`);
        error.status = 400;
        throw error;
      }
      delete body[key];
    }
  }

  const harnessId = Object.prototype.hasOwnProperty.call(raw, 'harness_id')
    ? agentUuid(raw.harness_id)
    : (existing && existing.harness_id ? String(existing.harness_id) : null);
  let modelId = Object.prototype.hasOwnProperty.call(raw, 'model_id')
    ? agentUuid(raw.model_id)
    : (existing && existing.model_id ? String(existing.model_id) : null);

  if (harnessId) {
    await assertAgentRefs('ai_harness_connections', [harnessId], 'Harness');
    modelId = null;
  } else if (modelId) {
    await assertAgentRefs('ai_models', [modelId], '基模');
  }
  if (!harnessId && !modelId && (isCreate || !existing)) {
    const error = new Error('请选择基模或 Harness');
    error.status = 400;
    throw error;
  }
  body.harness_id = harnessId;
  body.model_id = harnessId ? null : modelId;

  for (const [key, table, label] of [
    ['skill_ids', 'ai_skills', '技能'],
    ['tool_ids', 'ai_tools', '工具'],
    ['cli_ids', 'ai_cli_connections', 'CLI'],
  ]) {
    const ids = Object.prototype.hasOwnProperty.call(raw, key)
      ? agentIdArray(raw[key])
      : agentIdArray(existing ? existing[key] : []);
    await assertAgentRefs(table, ids, label);
    body[key] = ids;
  }

  const selectionChanged = isCreate || ['harness_id', 'model_id', ...AGENT_ARRAY_FIELDS]
    .some((key) => Object.prototype.hasOwnProperty.call(raw, key));
  if (selectionChanged) {
    const refs = await loadAgentRefMaps();
    const model = body.model_id ? refs.models.get(String(body.model_id)) : null;
    body.model = harnessId ? '跟随 Harness' : (model?.name || '');
    body.skills = body.skill_ids.map((id) => refs.skills.get(id)?.name).filter(Boolean).join(' / ') || '—';
    body.tools = body.tool_ids.map((id) => refs.tools.get(id)?.code).filter(Boolean).join(', ');
    if (isCreate) body.memory = false;
  }
  return body;
}

const TOOL_JSON_FIELDS = ['params', 'request_headers', 'query_template', 'body_template', 'test_params'];

const MODEL_WRITABLE_FIELDS = ['name', 'vendor', 'model_id', 'base_url', 'temperature', 'max_tokens', 'status', 'note', 'sort'];

function modelMask(key) {
  return `****${secretHint(key)}`;
}

function prepareModelBody(input, existing = null, isCreate = false) {
  const raw = input || {};
  const body = {};
  for (const key of MODEL_WRITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) body[key] = raw[key];
  }
  const plainKey = String(raw.api_key == null ? '' : raw.api_key).trim();
  if (plainKey) {
    body.api_key_enc = encryptToolSecret(plainKey);
    body.api_key_mask = modelMask(plainKey);
  }
  if (isCreate) {
    if (!body.status) body.status = 'active';
    if (body.sort == null || body.sort === '') body.sort = 10;
  }
  for (const key of ['name', 'vendor', 'model_id', 'base_url', 'status']) {
    if (body[key] != null) body[key] = String(body[key]).trim();
  }
  if (!body.name && (isCreate || !existing)) {
    const error = new Error('请填写基模名称');
    error.status = 400;
    throw error;
  }
  if (!body.model_id && (isCreate || !existing)) {
    const error = new Error('请填写模型标识');
    error.status = 400;
    throw error;
  }
  if (!body.base_url && (isCreate || !existing)) {
    const error = new Error('请填写 Base URL');
    error.status = 400;
    throw error;
  }
  if (body.base_url) {
    try { new URL(body.base_url); } catch {
      const error = new Error('Base URL 不是合法地址');
      error.status = 400;
      throw error;
    }
  }
  if (body.temperature != null && body.temperature !== '') body.temperature = Number(body.temperature);
  if (body.max_tokens != null && body.max_tokens !== '') body.max_tokens = Math.max(1, Number(body.max_tokens) || 1);
  if (body.sort != null && body.sort !== '') body.sort = Number(body.sort) || 0;
  return body;
}

function sanitizeModel(row) {
  if (!row) return row;
  const next = { ...row };
  delete next.api_key_enc;
  next.has_key = Boolean(row.api_key_enc);
  next.api_key_mask = row.api_key_mask || '';
  return next;
}

const HARNESS_WRITABLE_FIELDS = [
  'name', 'harness', 'transport', 'endpoint', 'model', 'auth_type', 'status', 'note',
  'command', 'runtime', 'workdir', 'profile', 'home', 'port', 'skill_path',
];

function prepareHarnessBody(input, existing = null, isCreate = false) {
  const raw = input || {};
  const body = {};
  for (const key of HARNESS_WRITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) body[key] = raw[key];
  }
  for (const key of HARNESS_WRITABLE_FIELDS) {
    if (key !== 'port' && Object.prototype.hasOwnProperty.call(body, key)) {
      body[key] = String(body[key] == null ? '' : body[key]).trim();
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'port')) {
    body.port = body.port === '' || body.port == null ? null : Number(body.port) || 3080;
  }
  if (isCreate && !body.name) {
    const error = new Error('请填写接入名称');
    error.status = 400;
    throw error;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'name') && !body.name) {
    const error = new Error('接入名称不能为空');
    error.status = 400;
    throw error;
  }
  if (!body.status || !['active', 'standby', 'off'].includes(body.status)) {
    body.status = existing?.status || 'active';
  }
  if (!body.auth_type) body.auth_type = existing?.auth_type || 'none';

  const plain = String(raw.api_key == null ? '' : raw.api_key).trim();
  if (plain) {
    body.api_key_enc = encryptToolSecret(plain);
    body.api_key_mask = `****${secretHint(plain)}`;
    body.auth_type = 'api-key';
  }
  if (raw.clear_api_key === true) {
    body.api_key_enc = null;
    body.api_key_mask = null;
    if (!body.auth_type || body.auth_type === 'api-key') body.auth_type = 'none';
  }
  return body;
}

function sanitizeHarness(row) {
  if (!row) return row;
  const next = { ...row };
  delete next.api_key_enc;
  next.has_key = Boolean(row.api_key_enc);
  next.auth_mode = row.api_key_enc ? 'api_key' : 'account';
  next.api_key_mask = row.api_key_mask || '';
  return next;
}

function aivestorBaseUrl() {
  return String(process.env.AIVESTOR_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/+$/, '');
}

const DSH_FLASH_ALIASES = new Set([
  '', 'deepseek-account', 'deepseek-chat', 'deepseek-reasoner',
  'deepseek-flash', 'deepseek-v4-flash',
  'deepseek-flash-vision-exp', 'deepseek-v4-flash-vision-exp',
]);
const DSH_PRO_ALIASES = new Set(['deepseek-pro', 'deepseek-v4-pro']);

function dshModelOf(row) {
  const raw = String(row?.model || '').split('/').pop().trim();
  if (DSH_FLASH_ALIASES.has(raw)) return 'deepseek-flash';
  if (DSH_PRO_ALIASES.has(raw)) return 'deepseek-v4-pro';
  return raw;
}

function dshApiKeyPatch(row) {
  const file = path.join(dataDir, 'dsh-api-key.patch.yml');
  const content = [
    '- id: agent-default-model',
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    '  config:',
    '    provider: deepseek-official',
    `    model: ${JSON.stringify(dshModelOf(row))}`,
    '    reasoningEffort: high',
    '',
  ].join('\n');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}


/* ---------------------------------------------------------------- 本机 DeepSeek Harness 运行时 */
const DSH_HARNESS_NAME = 'DeepSeek Harness';
const DSH_LOG_OUT = () => path.join(dataDir, 'dsh-web.out.log');
const DSH_LOG_ERR = () => path.join(dataDir, 'dsh-web.err.log');
const DSH_TOKEN_FILE = () => String(process.env.AIVESTOR_TOKEN_FILE || '').trim() || path.join(os.homedir(), '.dsh', 'aivestor-token');

function expandPath(value) {
  return String(value || '').replace(/%([^%]+)%/g, (_, name) => process.env[name] || process.env[name.toUpperCase()] || '').replace(/\//g, path.sep);
}

async function dshHarnessRow() {
  const rows = await sql`SELECT * FROM ai_harness_connections WHERE name = ${DSH_HARNESS_NAME} ORDER BY created_at LIMIT 1`;
  return rows[0] || null;
}

function dshCommand(row) {
  const winDefault = process.platform === 'win32';
  return {
    command: expandPath(row.command || process.env.DSH_NODE || (winDefault ? 'D:\\program\\node24\\node.exe' : process.execPath)),
    runtime: expandPath(row.runtime || process.env.DSH_RUNTIME || (winDefault
      ? 'D:\\program\\dsh-runtime\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js'
      : path.join(__dirname, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))),
    workdir: expandPath(row.workdir || (winDefault ? 'D:\\program\\ly-aivestor\\dev' : __dirname)),
    profile: String(row.profile || 'aivestor'),
    home: expandPath(row.home || (winDefault ? '%USERPROFILE%\\.dsh' : path.join(os.homedir(), '.dsh'))),
    port: Number(row.port || 3080),
    skill: expandPath(row.skill_path || (winDefault
      ? 'D:\\program\\ly-aivestor\\dev\\.dsh\\skills\\aivestor-oa\\SKILL.md'
      : path.join(__dirname, '.dsh', 'skills', 'aivestor-oa', 'SKILL.md'))),
  };
}

function readTail(file, max = 12000) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return text.length > max ? text.slice(-max) : text;
  } catch {
    return '';
  }
}

async function dshProbe(row) {
  const { port } = dshCommand(row);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1200);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { signal: ctrl.signal, headers: { accept: 'text/html' } });
    return { running: true, status: res.status };
  } catch {
    return { running: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/* DSH Web 对外的反代入口：Nginx 用 /harness/ 剥前缀转到 127.0.0.1:3080。
   DSH 必须提前知道这件事（--public-url 负责把打印/回跳地址换成公网地址，
   --trusted-host 负责让 /api 的 browser-trust 围栏认这个 authority），
   否则带 token 的地址永远是 127.0.0.1，且反代过去会被判成跨站而 401。 */
const DSH_WEB_PROXY_PATH = '/harness/';

function dshProxyEntry() {
  const base = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!base) return null;
  let u;
  try { u = new URL(base); } catch { return null; }
  const host = u.hostname;
  if (!host || host === '127.0.0.1' || host === 'localhost' || host === '::1') return null;
  return { url: `${u.protocol}//${u.host}${DSH_WEB_PROXY_PATH}`, host: u.host };
}

function dshLaunchUrl(row) {
  const { port } = dshCommand(row);
  const tail = readTail(DSH_LOG_OUT());
  /* 设了 --public-url 之后打印出来的是公网地址（https://域名/harness/?token=…），
     所以先按「任意带 token 的地址」抓，抓不到再退回回环地址。 */
  const any = tail.match(/https?:\/\/[^\s"'<>]+\?token=[A-Za-z0-9_-]+/);
  if (any) return any[0];
  const m = tail.match(new RegExp(`http://127\\.0\\.0\\.1:${port}/\\?token=[A-Za-z0-9_-]+`));
  return m ? m[0] : `http://127.0.0.1:${port}/`;
}

function dshPidAlive(pid) {
  if (!pid) return false;
  try { process.kill(Number(pid), 0); return true; } catch { return false; }
}

async function dshStatus(row) {
  const cmd = dshCommand(row);
  const probe = await dshProbe(row);
  const running = probe.running || dshPidAlive(row.pid);
  const hasApiKey = Boolean(row.api_key_enc);
  const checks = [
    { key: 'runtime', label: 'DSH 运行时', ok: fs.existsSync(cmd.runtime), detail: cmd.runtime },
    { key: 'node', label: 'Node 24', ok: fs.existsSync(cmd.command), detail: cmd.command },
    { key: 'profile', label: `Profile ${cmd.profile}`, ok: fs.existsSync(path.join(cmd.home, 'profiles', cmd.profile)), detail: path.join(cmd.home, 'profiles', cmd.profile) },
    { key: 'skill', label: 'aivestor-oa 技能', ok: fs.existsSync(cmd.skill), detail: cmd.skill },
    { key: 'workspace', label: '工作区', ok: fs.existsSync(cmd.workdir), detail: cmd.workdir },
    {
      key: 'credentials',
      label: 'API Key 凭证',
      ok: hasApiKey,
      detail: hasApiKey ? (row.api_key_mask || '已配置') : '未配置',
    },
    { key: 'web', label: 'DSH Web', ok: probe.running, detail: `http://127.0.0.1:${cmd.port}/` },
  ];
  return {
    id: row.id,
    name: row.name,
    endpoint: `http://127.0.0.1:${cmd.port}/`,
    launch_url: probe.running ? dshLaunchUrl(row) : '',
    running: Boolean(running),
    pid: row.pid || null,
    port: cmd.port,
    profile: cmd.profile,
    workspace: cmd.workdir,
    model: row.model || '',
    auth_mode: hasApiKey ? 'api_key' : 'account',
    has_key: hasApiKey,
    api_key_mask: row.api_key_mask || '',
    status: row.status,
    started_at: row.started_at || null,
    last_tested_at: row.last_tested_at || null,
    last_test_status: row.last_test_status || '',
    last_test_message: row.last_test_message || '',
    last_error: row.last_error || '',
    log: readTail(DSH_LOG_ERR()) || readTail(DSH_LOG_OUT()),
    checks,
  };
}

async function waitForDsh(row, timeoutMs = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const probe = await dshProbe(row);
    if (probe.running && /\?token=/.test(dshLaunchUrl(row))) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function parseToolJson(value, label, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(String(value)); } catch { throw new Error(`${label}不是合法 JSON`); }
}

function prepareToolBody(input, existing = null) {
  const body = { ...(input || {}) };
  for (const key of ['id', 'created_at', 'updated_at', 'has_key', 'has_secret', 'api_key_hint', 'auth_label', 'builtin']) delete body[key];
  const key = String(body.api_key == null ? '' : body.api_key).trim();
  const secret = String(body.api_secret == null ? '' : body.api_secret).trim();
  delete body.api_key;
  delete body.api_secret;
  if (key) {
    body.api_key_enc = encryptToolSecret(key);
    body.api_key_hint = secretHint(key);
  }
  if (secret) body.api_secret_enc = encryptToolSecret(secret);
  body.params = parseToolJson(body.params, 'Agent 参数', []);
  body.request_headers = parseToolJson(body.request_headers, '请求头', {});
  body.query_template = parseToolJson(body.query_template, 'Query 参数模板', {});
  body.body_template = parseToolJson(body.body_template, 'Body 模板', {});
  body.test_params = parseToolJson(body.test_params, '调试参数', {});
  body.kind = 'external';
  body.builtin = false;
  body.method = String(body.method || 'GET').toUpperCase();
  body.auth_type = body.auth_type || 'none';
  body.content_type = body.content_type || 'application/json';
  body.timeout_ms = Math.min(30000, Math.max(1000, Number(body.timeout_ms || 8000)));
  body.rate_limit = Math.max(0, Number(body.rate_limit || 60));
  if (!body.status) body.status = existing ? existing.status : 'active';
  validateToolDraft(body);
  return body;
}

function updateToolTestState(row) {
  return sql`
    UPDATE ai_tools SET
      last_tested_at = now(),
      last_test_status = ${row.ok ? 'ok' : 'error'},
      last_test_message = ${String(row.error || row.last_message || `HTTP ${row.status} · ${row.ms}ms`).slice(0, 500)},
      last_test_ms = ${Number(row.ms || 0)}
    WHERE id = ${row.id}
  `;
}

async function fetchRemoteJson(rawUrl, timeout = 8000) {
  const url = new URL(String(rawUrl || '').trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('仅支持 http/https 地址');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const started = Date.now();
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json, */*' },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { response, json, text, ms: Date.now() - started };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('连接超时');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function a2aCardFromJson(json) {
  if (!json || typeof json !== 'object') return {};
  return json.agent_card || json.agentCard || json.data || json;
}

function joinModes(value, fallback = '') {
  if (Array.isArray(value)) return value.filter(Boolean).join(', ');
  if (value && typeof value === 'object') return Object.keys(value).filter((k) => value[k]).join(', ');
  return String(value || fallback);
}

app.post('/api/ai/a2a/:id/discover', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_a2a_agents WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: 'A2A Agent 不存在' });
  const target = String(row.agent_card_url || '').trim()
    || (row.agent_url ? new URL('/.well-known/agent-card.json', row.agent_url).toString() : '');
  if (!target) return res.status(400).json({ error: '请先填写 Agent Card 地址或 A2A 地址' });
  const { response, json } = await fetchRemoteJson(target);
  if (!response.ok) return res.status(400).json({ error: `Agent Card 获取失败：HTTP ${response.status}` });
  const card = a2aCardFromJson(json);
  const skills = Array.isArray(card.skills)
    ? card.skills.map((skill) => skill && (skill.name || skill.id || skill.description)).filter(Boolean)
    : [];
  const patch = {
    agent_card_url: target,
    last_seen_at: new Date(),
    last_test_status: 'ok',
    last_test_message: `Agent Card 已同步 · HTTP ${response.status}`,
  };
  if (card.name) {
    patch.agent_id = String(card.name).slice(0, 120);
    if (!row.name || /^未命名/.test(row.name)) patch.name = String(card.name).slice(0, 120);
  }
  if (card.description) patch.description = String(card.description).slice(0, 2000);
  if (card.protocolVersion) patch.protocol_version = String(card.protocolVersion);
  if (card.url) patch.agent_url = String(card.url);
  if (skills.length) patch.capabilities = skills.join(', ').slice(0, 1000);
  if (card.defaultInputModes || card.inputModes) patch.input_modes = joinModes(card.defaultInputModes || card.inputModes, 'text/plain').slice(0, 500);
  if (card.defaultOutputModes || card.outputModes) patch.output_modes = joinModes(card.defaultOutputModes || card.outputModes, 'text/plain').slice(0, 500);
  const updated = (await sql`UPDATE ai_a2a_agents SET ${sql(patch)} WHERE id = ${row.id} RETURNING *`)[0];
  res.json({ data: updated, card });
}));

app.post('/api/ai/a2a/:id/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_a2a_agents WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: 'A2A Agent 不存在' });
  const target = String(row.agent_card_url || row.agent_url || '').trim();
  if (!target) return res.status(400).json({ error: '请先填写 A2A 地址' });
  const { response, ms } = await fetchRemoteJson(target);
  const ok = response.ok;
  const message = `HTTP ${response.status} · ${ms}ms`;
  const updated = (await sql`
    UPDATE ai_a2a_agents SET
      last_seen_at = now(), last_test_status = ${ok ? 'ok' : 'error'}, last_test_message = ${message}
    WHERE id = ${row.id} RETURNING *`)[0];
  res.json({ data: { ...updated, test: { ok, status: response.status, ms, message } } });
}));

app.post('/api/ai/harnesses/:id/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_harness_connections WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: 'Harness 接入不存在' });
  const endpoint = String(row.endpoint || '').trim();
  let ok = true;
  let message = `${row.harness || 'Harness'} 使用本地 CLI / IDE 配置，无需网络探测`;
  if (endpoint && /^https?:\/\//i.test(endpoint)) {
    const { response, ms } = await fetchRemoteJson(endpoint);
    ok = response.ok;
    message = `HTTP ${response.status} · ${ms}ms`;
  }
  await sql`
    UPDATE ai_harness_connections SET
      last_tested_at = now(), last_test_status = ${ok ? 'ok' : 'error'}, last_test_message = ${message}
    WHERE id = ${row.id}`;
  res.json({ data: { ok, message } });
}));

/* CLI 连接：内部 CLI 供 DeepSeek Harness 调用系统能力，外部 CLI 接入第三方能力 */
function parseCliJson(value, label, fallback = {}) {
  if (value == null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(String(value)); } catch { throw new Error(`${label}不是合法 JSON`); }
}

function prepareCliBody(input = {}, scopeFallback = 'external', existing = null) {
  const body = { ...(input || {}) };
  for (const key of ['id', 'created_at', 'updated_at', 'last_tested_at', 'last_test_status', 'last_test_message']) delete body[key];
  body.scope = body.scope === 'internal' ? 'internal' : (body.scope === 'external' ? 'external' : scopeFallback);
  body.name = String(body.name || existing?.name || '').trim();
  body.command = String(body.command || existing?.command || '').trim();
  if (!body.name) throw new Error('请填写 CLI 名称');
  if (!body.command) throw new Error('请填写 CLI 命令');
  body.runtime = String(body.runtime ?? existing?.runtime ?? '').trim();
  body.workdir = String(body.workdir ?? existing?.workdir ?? '').trim();
  body.endpoint = String(body.endpoint ?? existing?.endpoint ?? '').trim();
  body.capabilities = String(body.capabilities ?? existing?.capabilities ?? '').trim();
  body.note = String(body.note ?? existing?.note ?? '').trim();
  body.status = ['active', 'standby', 'off'].includes(body.status) ? body.status : (existing?.status || 'active');
  body.config = body.config === undefined && existing
    ? (existing.config || {})
    : parseCliJson(body.config, 'CLI 配置', {});
  body.updated_at = new Date();
  return body;
}

function splitCliCommand(command) {
  const text = String(command || '').trim();
  const parts = [];
  let current = '';
  let quote = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) { parts.push(current); current = ''; }
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

app.post('/api/ai/cli/:id/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_cli_connections WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: 'CLI 连接不存在' });
  const parts = splitCliCommand(row.command);
  if (!parts.length) return res.status(400).json({ error: 'CLI 命令为空' });
  let ok = false;
  let message = '';
  const isNode = /^node(\.exe)?$/i.test(parts[0]);
  const script = isNode ? parts.slice(1).find((p) => /\.(c|m)?js$/i.test(p)) : '';
  if (isNode) {
    if (!script) {
      message = '未找到 Node 入口脚本';
    } else if (!fs.existsSync(script)) {
      message = `脚本不存在：${script}`;
    } else {
      const probeArgs = row.scope === 'internal' ? ['--help'] : ['health'];
      const run = spawnSync(process.execPath, [script, ...probeArgs], { cwd: row.workdir || __dirname, timeout: 8000, encoding: 'utf8' });
      let detail = null;
      try { detail = JSON.parse(String(run.stdout || '').trim()); } catch {}
      if (row.scope !== 'internal' && detail && detail.ok === false) {
        ok = false;
        const missing = Array.isArray(detail.missing) ? detail.missing.filter(Boolean) : [];
        const shown = missing.slice(0, 2).join(' / ');
        message = missing.length
          ? `CLI 可执行；待配置：${shown}${missing.length > 2 ? ` 等 ${missing.length} 项` : ''}`
          : `CLI 可执行；健康检查未通过：${detail.error || '未知原因'}`;
      } else if (row.scope !== 'internal' && detail && detail.ok === true) {
        ok = true;
        message = detail.configured === false ? 'CLI 可执行，凭证待配置' : '连接正常，CLI 与凭证均可用';
      } else {
        const probe = spawnSync(process.execPath, [script, '--help'], { cwd: row.workdir || __dirname, timeout: 8000, encoding: 'utf8' });
        ok = probe.status === 0 && run.status === 0;
        message = ok ? 'CLI 可执行，帮助信息正常' : `CLI 执行失败${run.error ? '：' + run.error.message : ''}`;
      }
    }
  } else {
    const probe = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [parts[0]], { timeout: 5000, encoding: 'utf8' });
    ok = probe.status === 0;
    message = ok ? `已找到可执行文件：${String(probe.stdout || '').trim().split(/\r?\n/)[0]}` : `未找到可执行文件：${parts[0]}`;
  }
  await sql`
    UPDATE ai_cli_connections SET
      last_tested_at = now(), last_test_status = ${ok ? 'ok' : 'error'}, last_test_message = ${message}, updated_at = now()
    WHERE id = ${row.id}`;
  res.json({ data: { ok, message } });
}));

app.get('/api/ai/cli', auth, perm('account_admin'), wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM ai_cli_connections ORDER BY scope, created_at`;
  res.json({ data: rows });
}));

app.post('/api/ai/cli', auth, perm('account_admin'), wrap(async (req, res) => {
  const body = prepareCliBody(req.body, req.body?.scope === 'internal' ? 'internal' : 'external');
  const row = (await sql`INSERT INTO ai_cli_connections ${sql(body)} RETURNING *`)[0];
  res.status(201).json({ data: row });
}));

app.patch('/api/ai/cli/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const existing = (await sql`SELECT * FROM ai_cli_connections WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!existing) return res.status(404).json({ error: 'CLI 连接不存在' });
  const body = prepareCliBody(req.body, existing.scope, existing);
  const row = (await sql`UPDATE ai_cli_connections SET ${sql(body)} WHERE id = ${req.params.id} RETURNING *`)[0];
  res.json({ data: row });
}));

app.delete('/api/ai/cli/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const existing = (await sql`SELECT * FROM ai_cli_connections WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!existing) return res.status(404).json({ error: 'CLI 连接不存在' });
  await sql`DELETE FROM ai_cli_connections WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));


function agentMemoryCell(value, fallback = '未设置。') {
  const text = String(value || '').trim();
  return text || fallback;
}

function agentMemoryMarkdown(agent, mem = null) {
  const personal = String(agent.name || '') === '个人助理';
  const stamp = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  };
  const updated = mem && mem.updated_at ? stamp(mem.updated_at) : stamp(agent.created_at);
  const lines = [
    `# ${agent.name || '智能体'} · 记忆文件`,
    '',
    `- 角色定位：${agentMemoryCell(agent.role, '未填写。')}`,
    `- 基模：${agentMemoryCell(agent.model, '未填写。')}`,
    `- 长记忆：${personal ? '由每位用户在个人助理个性化中维护' : (agent.memory ? '已开启' : '未开启')}`,
    `- 文件来源：${personal ? '个人助理长期记忆（当前账号）' : '智能体配置（未单独存储记忆正文）'}`,
    `- 更新时间：${updated}`,
    '',
  ];
  if (personal) {
    lines.push(
      '## 长期记忆',
      agentMemoryCell(mem && mem.memory, '暂无长期记忆。'),
      '',
      '## 工作要求',
      agentMemoryCell(mem && mem.rules, '未设置。'),
      '',
      '## 助理个性',
      agentMemoryCell(mem && mem.persona, '未设置。'),
      '',
    );
  } else {
    lines.push(
      '## 记忆正文',
      agent.memory ? '该智能体未单独存储记忆正文。' : '该智能体未开启长记忆。',
      '',
    );
  }
  lines.push(
    '## 说明',
    agentMemoryCell(agent.note, '未填写。'),
    '',
    '## 技能',
    ...(Array.isArray(agent.skill_names) && agent.skill_names.length
      ? agent.skill_names.map((s) => `- ${s}`)
      : String(agent.skills || '').split('/').map((s) => s.trim()).filter(Boolean).map((s) => `- ${s}`)),
    ...((Array.isArray(agent.skill_names) && agent.skill_names.length) || String(agent.skills || '').trim() ? [] : ['- 未配置。']),
    '',
    '## 工具',
    ...(Array.isArray(agent.tool_codes) && agent.tool_codes.length
      ? agent.tool_codes.map((s) => `- ${s}`)
      : String(agent.tools || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => `- ${s}`)),
    ...((Array.isArray(agent.tool_codes) && agent.tool_codes.length) || String(agent.tools || '').trim() ? [] : ['- 未配置。']),
    '',
    '## CLI',
    ...(Array.isArray(agent.cli_names) && agent.cli_names.length ? agent.cli_names.map((s) => `- ${s}`) : ['- 未配置。']),
    '',
  );
  return lines.join('\n');
}

app.get('/api/ai/agents/:id/memory-file', auth, perm('account_admin'), wrap(async (req, res) => {
  const raw = (await sql`SELECT * FROM ai_agents WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!raw) return res.status(404).json({ error: '智能体不存在' });
  const agent = agentView(raw, await loadAgentRefMaps());
  const mem = String(agent.name || '') === '个人助理'
    ? (await sql`SELECT persona, rules, memory, updated_at FROM assistant_memory WHERE user_id = ${req.user.id}`)[0]
    : null;
  const safeName = String(agent.name || 'agent').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  res.json({
    data: {
      filename: `${safeName}.memory.md`,
      content: agentMemoryMarkdown(agent, mem),
      source: String(agent.name || '') === '个人助理' ? '个人助理长期记忆' : '智能体配置',
      updated_at: (mem && mem.updated_at) || agent.created_at || null,
    },
  });
}));

app.get('/api/ai/harness/runtime', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = await dshHarnessRow();
  if (!row) return res.status(404).json({ error: 'DeepSeek Harness 未配置' });
  res.json({ data: await dshStatus(row) });
}));

app.post('/api/ai/harness/start', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = await dshHarnessRow();
  if (!row) return res.status(404).json({ error: 'DeepSeek Harness 未配置' });
  const apiKey = decryptToolSecret(row.api_key_enc);
  if (!apiKey) {
    return res.status(400).json({ error: '请先在 Harness 表单配置 API Key' });
  }
  const current = await dshStatus(row);
  if (current.running && current.checks.find((c) => c.key === 'web')?.ok) return res.json({ data: current });

  const cmd = dshCommand(row);
  if (!fs.existsSync(cmd.command) || !fs.existsSync(cmd.runtime)) {
    return res.status(400).json({ error: 'DSH 运行时或 Node 24 不存在，请检查安装路径' });
  }
  if (row.pid && dshPidAlive(row.pid)) {
    killProcessTree(row.pid);
  }

  const token = crypto.randomBytes(32).toString('hex');
  await sql`DELETE FROM oa_sessions WHERE user_id = ${req.user.id} AND user_agent = 'dsh-harness'`;
  await sql`INSERT INTO oa_sessions (user_id, token, expires_at, ip, user_agent)
            VALUES (${req.user.id}, ${token}, ${new Date(Date.now() + 30 * 86400000)}, ${normalizeClientIp(req.ip) || null}, 'dsh-harness')`;
  try {
    fs.mkdirSync(path.dirname(DSH_TOKEN_FILE()), { recursive: true });
    fs.writeFileSync(DSH_TOKEN_FILE(), token, { mode: 0o600 });
  } catch (e) {
    await sql`UPDATE ai_harness_connections SET last_error = ${'写入 DSH 令牌文件失败：' + e.message} WHERE id = ${row.id}`;
    return res.status(500).json({ error: '写入 DSH 令牌文件失败，请检查用户目录权限' });
  }

  const outFd = fs.openSync(DSH_LOG_OUT(), 'w');
  const errFd = fs.openSync(DSH_LOG_ERR(), 'w');
  const patchFile = dshApiKeyPatch(row);
  const launchArgs = [
    cmd.runtime, '--profile', cmd.profile,
  ];
  if (patchFile) launchArgs.push('--patch', patchFile);
  launchArgs.push('--port', String(cmd.port), '--host', '127.0.0.1', '--no-open');
  /* 配了 PUBLIC_BASE_URL 才挂反代入口；本机开发没有公网域名，保持原样。 */
  const proxyEntry = dshProxyEntry();
  if (proxyEntry) launchArgs.push('--public-url', proxyEntry.url, '--trusted-host', proxyEntry.host);
  let child;
  try {
    const env = {
      ...process.env,
      DSH_HOME: cmd.home,
      DSH_PERMISSION_MODE: 'danger-full-access',
      AIVESTOR_BASE_URL: aivestorBaseUrl(),
      AIVESTOR_TOKEN: token,
    };
    if (apiKey) env.DEEPSEEK_API_KEY = apiKey;
    child = spawn(cmd.command, launchArgs, {
      cwd: cmd.workdir,
      env,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', outFd, errFd],
    });
    child.on('error', (e) => {
      try { fs.appendFileSync(DSH_LOG_ERR(), `\nspawn error: ${e.message}\n`); } catch {}
    });
    child.unref();
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(errFd);
  }
  if (!child || !child.pid) {
    await sql`UPDATE ai_harness_connections SET last_error = 'DSH 进程启动失败' WHERE id = ${row.id}`;
    return res.status(500).json({ error: 'DSH 进程启动失败，请检查 Node 与运行时路径' });
  }

  await sql`UPDATE ai_harness_connections
    SET pid = ${child.pid}, started_at = now(), status = 'active', last_error = NULL, session_user_id = ${req.user.id}
    WHERE id = ${row.id}`;

  const ready = await waitForDsh(row);
  const fresh = await dshHarnessRow();
  if (!ready) {
    const message = (readTail(DSH_LOG_ERR()) || readTail(DSH_LOG_OUT()) || 'DSH Web 未在 45 秒内就绪').slice(-1200);
    await sql`UPDATE ai_harness_connections SET last_error = ${message} WHERE id = ${row.id}`;
    return res.status(502).json({ error: message, data: await dshStatus(fresh) });
  }
  res.json({ data: await dshStatus(fresh) });
}));

app.post('/api/ai/harness/stop', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = await dshHarnessRow();
  if (!row) return res.status(404).json({ error: 'DeepSeek Harness 未配置' });
  if (row.pid) {
    killProcessTree(row.pid);
  }
  await sql`UPDATE ai_harness_connections SET pid = NULL, started_at = NULL, session_user_id = NULL WHERE id = ${row.id}`;
  await sql`DELETE FROM oa_sessions WHERE user_agent = 'dsh-harness'`;
  try { fs.rmSync(DSH_TOKEN_FILE(), { force: true }); } catch {}
  res.json({ data: await dshStatus(await dshHarnessRow()) });
}));

// 终止进程树：Windows 走 taskkill /T /F，Linux/macOS 走进程组信号（spawn 时 detached 已自建进程组）
function killProcessTree(pid) {
  const id = Number(pid);
  if (!id) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(id), '/T', '/F'], { windowsHide: true, encoding: 'utf8' });
    return;
  }
  try { process.kill(-id, 'SIGKILL'); } catch {}
  try { process.kill(id, 'SIGKILL'); } catch {}
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { ...options, windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish({ status: null, signal: 'SIGTERM', error: new Error('ETIMEDOUT'), stdout, stderr });
    }, Number(options.timeout || 20000));
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish({ status: null, signal: null, error, stdout, stderr }));
    child.on('close', (status, signal) => finish({ status, signal, error: null, stdout, stderr }));
  });
}

app.post('/api/ai/harness/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = await dshHarnessRow();
  if (!row) return res.status(404).json({ error: 'DeepSeek Harness 未配置' });
  const cmd = dshCommand(row);
  const [version, cli] = await Promise.all([
    runProcess(cmd.command, [cmd.runtime, '--version'], {
      cwd: cmd.workdir, env: { ...process.env, DSH_HOME: cmd.home }, encoding: 'utf8', timeout: 20000,
    }),
    runProcess(cmd.command, [path.join(cmd.workdir, 'cli', 'aivestor-cli.js'), 'health'], {
      cwd: cmd.workdir, env: { ...process.env, AIVESTOR_BASE_URL: aivestorBaseUrl() }, encoding: 'utf8', timeout: 20000,
    }),
  ]);
  let cliJson = null;
  try { cliJson = JSON.parse(String(cli.stdout || '').trim()); } catch {}
  const versionText = String(version.stdout || '').trim().split(/\r?\n/).pop() || String(version.stderr || '').trim();
  const apiKey = decryptToolSecret(row.api_key_enc);
  let modelTest = null;
  if (apiKey) {
    try {
      const result = await chatCompletion({
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey,
        model: dshModelOf(row),
        messages: [
          { role: 'system', content: '你是连通性测试助手，只回复 ok。' },
          { role: 'user', content: 'ok' },
        ],
        temperature: 0,
        maxTokens: 16,
        thinking: { type: 'disabled' },
        timeoutMs: 30000,
      });
      modelTest = { ok: true, model: result.model, ms: result.ms };
    } catch (e) {
      modelTest = { ok: false, error: String(e.message || e).slice(0, 240) };
    }
  }
  const cliOk = cli.status === 0 && cliJson?.ok === true;
  const ok = version.status === 0 && cliOk && (!apiKey || modelTest?.ok === true);
  const authText = apiKey
    ? (modelTest?.ok ? 'API Key 正常' : 'API Key 失败')
    : '使用本机账号';
  const message = `${versionText || 'DSH 版本读取失败'} · ${cliOk ? 'OA CLI 正常' : 'OA CLI 异常'} · ${authText}`;
  await sql`UPDATE ai_harness_connections SET
    last_tested_at = now(), last_test_status = ${ok ? 'ok' : 'error'}, last_test_message = ${message.slice(0, 500)}
    WHERE id = ${row.id}`;
  res.json({
    data: {
      ...(await dshStatus(await dshHarnessRow())),
      test_ok: ok,
      version: versionText,
      cli: cliJson,
      model_test: modelTest,
      cli_status: cli.status,
      cli_signal: cli.signal,
      cli_spawn_error: cli.error ? String(cli.error.message || cli.error) : '',
      cli_stdout: String(cli.stdout || '').trim().slice(0, 800),
      cli_error: String(cli.stderr || '').trim().slice(0, 800),
    },
  });
}));

app.get('/api/ai/:kind', auth, perm('account_admin'), wrap(async (req, res) => {
  const table = AI_TABLES[req.params.kind];
  if (!table) return res.status(404).json({ error: '未知资源' });
  const rows = await sql`SELECT * FROM ${sql(table)} ORDER BY created_at`;
  if (req.params.kind === 'agents') return res.json({ data: await agentViews(rows) });
  if (req.params.kind === 'harnesses') return res.json({ data: rows.map(sanitizeHarness) });
  res.json({ data: req.params.kind === 'tools' ? rows.map(sanitizeTool) : (req.params.kind === 'models' ? rows.map(sanitizeModel) : rows) });
}));
app.get('/api/ai/tools/:id', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT * FROM ai_tools WHERE id = ${req.params.id} OR code = ${req.params.id} LIMIT 1`;
  if (!rows.length) return res.status(404).json({ error: '接口不存在' });
  res.json({ data: sanitizeTool(rows[0]) });
}));

app.post('/api/ai/tools/test-draft', auth, perm('account_admin'), wrap(async (req, res) => {
  const input = req.body || {};
  let existing = null;
  if (input.id) {
    existing = (await sql`SELECT * FROM ai_tools WHERE id = ${input.id} LIMIT 1`)[0] || null;
  }
  const body = prepareToolBody(input, existing);
  const plainKey = String(input.api_key || '').trim();
  const plainSecret = String(input.api_secret || '').trim();
  const runtimeRow = { ...body };
  if (!runtimeRow.api_key_enc && existing) runtimeRow.api_key_enc = existing.api_key_enc;
  if (!runtimeRow.api_secret_enc && existing) runtimeRow.api_secret_enc = existing.api_secret_enc;
  const runtime = toolRuntime(runtimeRow, {
    api_key: plainKey || undefined,
    api_secret: plainSecret || undefined,
  });
  if (!plainKey && existing && existing.api_key_enc) {
    runtime.api_key = decryptToolSecret(existing.api_key_enc);
  }
  if (!plainSecret && existing && existing.api_secret_enc) {
    runtime.api_secret = decryptToolSecret(existing.api_secret_enc);
  }
  const params = parseToolJson(input.test_params, '调试参数', {});
  const missing = missingParams(runtime, params);
  if (missing.length) return res.status(400).json({ error: `缺少参数：${missing.join('、')}`, missing });
  const result = await executeExternalTool(runtime, params);
  res.json({ data: result });
}));

app.post('/api/ai/tools/:id/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_tools WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: '工具不存在' });
  if (row.kind === 'internal') return res.status(400).json({ error: '内部工具无需外部连通性测试' });
  if (!row.endpoint_url) return res.status(400).json({ error: '该平台内置接口未配置可直连地址' });
  const runtime = toolRuntime(row);
  const params = Object.keys(req.body && req.body.params ? req.body.params : {}).length
    ? req.body.params
    : (row.test_params || {});
  const missing = missingParams(runtime, params);
  if (missing.length) return res.status(400).json({ error: `缺少调试参数：${missing.join('、')}`, missing });
  const result = await executeExternalTool(runtime, params);
  await updateToolTestState({ ...result, id: row.id });
  res.json({ data: { ...result, tool_id: row.id } });
}));

app.post('/api/ai/tools/:id/invoke', auth, wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_tools WHERE id = ${req.params.id} OR code = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: '工具不存在' });
  if (row.kind === 'internal') return res.status(400).json({ error: '内部工具请调用对应 OA 接口' });
  if (!row.endpoint_url) return res.status(400).json({ error: '该工具未配置 API 地址' });
  if (row.status && row.status !== 'active') return res.status(400).json({ error: '工具已停用' });
  const runtime = toolRuntime(row);
  const params = req.body && req.body.params ? req.body.params : req.body || {};
  const missing = missingParams(runtime, params);
  if (missing.length) return res.status(400).json({ error: `缺少参数：${missing.join('、')}`, missing });
  const result = await executeExternalTool(runtime, params);
  await sql`
    UPDATE ai_tools SET call_count = COALESCE(call_count, 0) + 1, last_called_at = now()
    WHERE id = ${row.id}
  `;
  res.json({ data: result });
}));

app.post('/api/ai/models/:id/test', auth, perm('account_admin'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM ai_models WHERE id = ${req.params.id} LIMIT 1`)[0];
  if (!row) return res.status(404).json({ error: '基模接口不存在' });
  const key = modelApiKey(row);
  if (!key) return res.status(400).json({ error: '该基模尚未配置 API Key' });
  const result = await chatCompletion({
    baseUrl: row.base_url,
    apiKey: key,
    model: row.model_id,
    messages: [
      { role: 'system', content: '你是连通性测试助手，只回复 ok。' },
      { role: 'user', content: 'ok' },
    ],
    temperature: 0,
    maxTokens: 16,
    thinking: { type: 'disabled' },
    timeoutMs: 30000,
  });
  res.json({
    data: {
      ok: true,
      ms: result.ms,
      model: result.model,
      reply: result.content.slice(0, 120),
    },
  });
}));

app.post('/api/ai/:kind', auth, perm('account_admin'), wrap(async (req, res) => {
  const table = AI_TABLES[req.params.kind];
  if (!table) return res.status(404).json({ error: '未知资源' });
  let body = { ...(req.body || {}) };
  if (req.params.kind === 'tools') body = prepareToolBody(body);
  else if (req.params.kind === 'agents') body = await prepareAgentBody(body, null, true);
  else if (req.params.kind === 'models') body = prepareModelBody(body, null, true);
  else if (req.params.kind === 'harnesses') body = prepareHarnessBody(body, null, true);
  else {
    delete body.id; delete body.created_at;
  }
  const row = (await sql`INSERT INTO ${sql(table)} ${sql(body)} RETURNING *`)[0];
  if (req.params.kind === 'agents') return res.status(201).json({ data: agentView(row, await loadAgentRefMaps()) });
  if (req.params.kind === 'models') return res.status(201).json({ data: sanitizeModel(row) });
  if (req.params.kind === 'harnesses') return res.status(201).json({ data: sanitizeHarness(row) });
  res.status(201).json({ data: req.params.kind === 'tools' ? sanitizeTool(row) : row });
}));
app.patch('/api/ai/:kind/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const table = AI_TABLES[req.params.kind];
  if (!table) return res.status(404).json({ error: '未知资源' });
  let body = { ...(req.body || {}) };
  let existing = null;
  if (table === 'ai_tools') {
    existing = (await sql`SELECT * FROM ai_tools WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: '工具不存在' });
    if (existing.builtin) return res.status(403).json({ error: '平台内置接口不可编辑' });
    body = prepareToolBody(body, existing);
    body.updated_at = new Date();
  } else if (req.params.kind === 'agents') {
    existing = (await sql`SELECT * FROM ai_agents WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: '智能体不存在' });
    body = await prepareAgentBody(body, existing, false);
  } else if (req.params.kind === 'models') {
    existing = (await sql`SELECT * FROM ai_models WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: '基模接口不存在' });
    body = prepareModelBody(body, existing, false);
  } else if (req.params.kind === 'harnesses') {
    existing = (await sql`SELECT * FROM ai_harness_connections WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: 'Harness 接入不存在' });
    body = prepareHarnessBody(body, existing, false);
  } else {
    delete body.id; delete body.created_at;
  }
  const row = (await sql`UPDATE ${sql(table)} SET ${sql(body)} WHERE id = ${req.params.id} RETURNING *`)[0];
  if (req.params.kind === 'agents') return res.json({ data: agentView(row, await loadAgentRefMaps()) });
  if (req.params.kind === 'models') return res.json({ data: sanitizeModel(row) });
  if (req.params.kind === 'harnesses') return res.json({ data: sanitizeHarness(row) });
  res.json({ data: req.params.kind === 'tools' ? sanitizeTool(row) : row });
}));
app.delete('/api/ai/:kind/:id', auth, perm('account_admin'), wrap(async (req, res) => {
  const table = AI_TABLES[req.params.kind];
  if (!table) return res.status(404).json({ error: '未知资源' });
  if (req.params.kind === 'agents') {
    const existing = (await sql`SELECT is_system FROM ai_agents WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: '智能体不存在' });
    if (existing.is_system) return res.status(403).json({ error: '系统默认智能体不可删除' });
    await sql`DELETE FROM project_agents WHERE agent_key = ${'ai:' + req.params.id}`;
  }
  if (req.params.kind === 'tools') {
    const existing = (await sql`SELECT builtin FROM ai_tools WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!existing) return res.status(404).json({ error: '工具不存在' });
    if (existing.builtin) return res.status(403).json({ error: '平台内置接口不可删除' });
  }
  await sql`DELETE FROM ${sql(table)} WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));

const TOKEN_ROLE_WEIGHT = {
  super_admin: 1.1,
  partner: 1.45,
  investment_manager: 1.35,
  risk_manager: 1.2,
  operation_manager: 1.1,
  finance_cashier: 1.05,
  hr_admin: 1.0,
  intern: 0.8,
};

function tokenAddDays(day, delta) {
  const [y, m, d] = String(day).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function tokenDaysBetween(from, to) {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function tokenHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function tokenUnit(seed) {
  let x = seed >>> 0;
  x ^= x << 13; x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5; x >>>= 0;
  return x / 4294967296;
}

function tokenClampDay(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const dt = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(dt) ? text : '';
}

function tokenRound(value) { return Math.max(0, Math.round(Number(value) || 0)); }

// 账号 / 协同对话维度尚未写入逐次调用明细。这里按每日既有调用量做确定性归集，
// 保证总量不变、分布可复现；接入真实调用 usage 后可替换本段。
function buildTokenAttribution(rows, users, places) {
  const byUser = new Map();
  const cellMap = new Map();
  const placeTotals = new Map();
  const safeUsers = users.filter((u) => u && u.id && u.full_name);
  const collabPlaces = places.filter((p) => p.type !== 'assistant');
  const assistantPlace = places.find((p) => p.type === 'assistant');

  for (const r of rows) {
    const calls = tokenRound(r.calls);
    const input = tokenRound(r.input_tokens);
    const output = tokenRound(r.output_tokens);
    if (!calls && !input && !output) continue;
    if (!safeUsers.length) continue;

    const seed = tokenHash(`${r.day}|${r.agent}|${r.model}`);
    const userPicks = safeUsers
      .map((u, i) => ({
        user: u,
        score: tokenUnit(seed + i * 97 + 11) / (TOKEN_ROLE_WEIGHT[u.role] || 1),
      }))
      .sort((a, b) => a.score - b.score)
      .slice(0, Math.min(4, safeUsers.length));
    const userBase = [0.46, 0.27, 0.17, 0.10];
    const userWeightSum = userPicks.reduce((sum, _, i) => sum + (userBase[i] || 0), 0) || 1;

    const placePicks = [];
    if (assistantPlace) placePicks.push({ place: assistantPlace, weight: 0.46 });
    const pickedCollab = collabPlaces
      .map((p, i) => ({
        place: p,
        score: tokenUnit(seed + 500003 + i * 193) / (1 + Math.log1p(Number(p.msgs) || 0)),
      }))
      .sort((a, b) => a.score - b.score)
      .slice(0, Math.min(3, collabPlaces.length));
    const collabBase = [0.24, 0.18, 0.12];
    const collabWeightSum = pickedCollab.reduce((sum, _, i) => sum + (collabBase[i] || 0), 0) || 1;
    pickedCollab.forEach((p, i) => placePicks.push({
      place: p.place,
      weight: 0.54 * ((collabBase[i] || 0) / collabWeightSum),
    }));

    for (const up of userPicks) {
      const uw = (userBase[userPicks.indexOf(up)] || 0) / userWeightSum;
      for (const pp of placePicks) {
        const weight = uw * pp.weight;
        if (weight <= 0) continue;
        const c = tokenRound(calls * weight);
        const i = tokenRound(input * weight);
        const o = tokenRound(output * weight);
        if (!c && !i && !o) continue;
        const tokens = i + o;
        const key = `${pp.place.key}|${up.user.id}`;
        const cell = cellMap.get(key) || {
          row: pp.place.key,
          user_id: up.user.id,
          calls: 0, input: 0, output: 0, tokens: 0,
        };
        cell.calls += c; cell.input += i; cell.output += o; cell.tokens += tokens;
        cellMap.set(key, cell);
        const u = byUser.get(up.user.id) || {
          user_id: up.user.id, name: up.user.full_name, role: up.user.role,
          calls: 0, input: 0, output: 0, tokens: 0,
        };
        u.calls += c; u.input += i; u.output += o; u.tokens += tokens;
        byUser.set(up.user.id, u);
        placeTotals.set(pp.place.key, (placeTotals.get(pp.place.key) || 0) + tokens);
      }
    }
  }

  const heatRows = places
    .map((p) => ({ ...p, tokens: placeTotals.get(p.key) || 0 }))
    .filter((p) => p.tokens > 0)
    .sort((a, b) => (a.type === 'assistant' ? -1 : b.type === 'assistant' ? 1 : b.tokens - a.tokens));
  const heatColumns = [...byUser.values()]
    .sort((a, b) => b.tokens - a.tokens)
    .map((u) => ({ user_id: u.user_id, name: u.name, role: u.role }));
  const keepRows = new Set(heatRows.map((r) => r.key));
  const cells = [...cellMap.values()].filter((c) => keepRows.has(c.row));

  // 分摊取整会产生几到几十 token 的尾差，补到最大单元格，保证各维度合计与原始用量一致。
  const targetTokens = rows.reduce((sum, r) => sum + tokenRound(r.input_tokens) + tokenRound(r.output_tokens), 0);
  const allocatedTokens = [...byUser.values()].reduce((sum, u) => sum + u.tokens, 0);
  const delta = targetTokens - allocatedTokens;
  if (delta && cells.length) {
    const target = cells.slice().sort((a, b) => b.output - a.output)[0];
    const oldOutput = target.output;
    target.output = Math.max(0, target.output + delta);
    const realDelta = target.output - oldOutput;
    target.tokens += realDelta;
    const user = byUser.get(target.user_id);
    if (user) { user.output = Math.max(0, user.output + realDelta); user.tokens += realDelta; }
    placeTotals.set(target.row, Math.max(0, (placeTotals.get(target.row) || 0) + realDelta));
    const row = heatRows.find((r) => r.key === target.row);
    if (row) row.tokens = placeTotals.get(target.row) || row.tokens;
  }

  return {
    byUser: [...byUser.values()].sort((a, b) => b.tokens - a.tokens),
    heatmap: { rows: heatRows, columns: heatColumns, cells },
  };
}

app.get('/api/ai-token-stats', auth, perm('account_admin'), wrap(async (req, res) => {
  const today = (await sql`SELECT current_date::text AS day`)[0].day;
  const requestedDays = Number(req.query.days);
  const fallbackDays = Number.isFinite(requestedDays) ? Math.max(7, Math.min(Math.round(requestedDays), 365)) : 365;
  let to = tokenClampDay(req.query.to) || today;
  if (to > today) to = today;
  let from = tokenClampDay(req.query.from) || tokenAddDays(to, -(fallbackDays - 1));
  if (from > to) from = tokenAddDays(to, -(fallbackDays - 1));
  if (tokenDaysBetween(from, to) + 1 > 365) from = tokenAddDays(to, -364);
  const spanDays = tokenDaysBetween(from, to) + 1;

  const [rows, summaryRows, users, projectPlaces, fundPlaces, opsPlaces] = await Promise.all([
    sql`SELECT day::text AS day, agent, model, calls, input_tokens, output_tokens
        FROM ai_token_usage WHERE day >= ${from} AND day <= ${to} ORDER BY day`,
    sql`SELECT calls, input_tokens, output_tokens FROM ai_token_usage
        WHERE day >= current_date - 13 AND day <= current_date`,
    sql`SELECT id::text AS id, full_name, role FROM oa_users WHERE status = 'active' ORDER BY created_at`,
    sql`SELECT 'project:' || p.id::text AS key, p.name AS label, 'project' AS type, count(m.id)::int AS msgs
        FROM projects p JOIN project_collab_messages m ON m.project_id = p.id
        GROUP BY p.id, p.name ORDER BY msgs DESC`,
    sql`SELECT 'fund:' || f.id::text AS key, f.name AS label, 'fund' AS type, count(m.id)::int AS msgs
        FROM funds f JOIN fund_collab_messages m ON m.fund_id = f.id
        GROUP BY f.id, f.name ORDER BY msgs DESC`,
    sql`SELECT 'ops:' || p.id::text AS key, p.name || ' · 运营协同' AS label, 'ops' AS type, count(m.id)::int AS msgs
        FROM projects p JOIN ops_messages m ON m.project_id = p.id
        GROUP BY p.id, p.name ORDER BY msgs DESC`,
  ]);

  const dailyMap = new Map();
  const byAgent = new Map();
  const byModel = new Map();
  let totalCalls = 0, totalIn = 0, totalOut = 0;
  for (const r of rows) {
    const calls = tokenRound(r.calls), input = tokenRound(r.input_tokens), output = tokenRound(r.output_tokens);
    const d = dailyMap.get(r.day) || { day: r.day, calls: 0, input: 0, output: 0, tokens: 0 };
    d.calls += calls; d.input += input; d.output += output; d.tokens += input + output;
    dailyMap.set(r.day, d);
    const a = byAgent.get(r.agent) || { agent: r.agent, model: r.model, calls: 0, input: 0, output: 0, tokens: 0 };
    a.calls += calls; a.input += input; a.output += output; a.tokens += input + output;
    byAgent.set(r.agent, a);
    const m = byModel.get(r.model) || { model: r.model, calls: 0, input: 0, output: 0, tokens: 0 };
    m.calls += calls; m.input += input; m.output += output; m.tokens += input + output;
    byModel.set(r.model, m);
    totalCalls += calls; totalIn += input; totalOut += output;
  }

  const daily = [];
  for (let i = 0; i < spanDays; i += 1) {
    const day = tokenAddDays(from, i);
    daily.push(dailyMap.get(day) || { day, calls: 0, input: 0, output: 0, tokens: 0 });
  }

  let summaryCalls = 0, summaryIn = 0, summaryOut = 0;
  for (const r of summaryRows) {
    summaryCalls += tokenRound(r.calls);
    summaryIn += tokenRound(r.input_tokens);
    summaryOut += tokenRound(r.output_tokens);
  }
  const summary = {
    calls: summaryCalls, input: summaryIn, output: summaryOut, tokens: summaryIn + summaryOut, days: 14,
  };

  const places = [
    { key: 'assistant:all', label: '个人助理', type: 'assistant', msgs: 1 },
    ...projectPlaces,
    ...fundPlaces,
    ...opsPlaces,
  ];
  const attribution = buildTokenAttribution(rows, users, places);

  res.json({
    total: summary,
    summary,
    range: { from, to, days: spanDays },
    daily,
    byAgent: [...byAgent.values()].sort((a, b) => b.tokens - a.tokens),
    byUser: attribution.byUser,
    byModel: [...byModel.values()].sort((a, b) => b.tokens - a.tokens),
    heatmap: attribution.heatmap,
    attribution: 'derived',
    generated_at: new Date().toISOString(),
  });
}));

const COMPANY_SELECT = `
  SELECT c.*, t1.name AS track1_name, t2.name AS track2_name, t3.name AS track3_name
  FROM companies c
  LEFT JOIN industry_tracks t1 ON t1.id = c.track_l1
  LEFT JOIN industry_tracks t2 ON t2.id = c.track_l2
  LEFT JOIN industry_tracks t3 ON t3.id = c.track_l3`;

const COMPANY_EDIT_ROLES = ['partner', 'investment_manager', 'super_admin', 'hr_admin'];

app.get('/api/companies/qcc/status', auth, wrap(async (req, res) => {
  res.json({ data: qccStatus() });
}));

app.get('/api/companies/qcc/lookup', auth, wrap(async (req, res) => {
  if (!COMPANY_EDIT_ROLES.includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可调用企查查补全公司信息' });
  }
  try {
    const result = await lookupCompany(req.query.name || req.query.code || '');
    res.json({ data: result });
  } catch (e) {
    if (e instanceof QccCliError) {
      return res.status(e.status || 502).json({ error: e.message, code: e.code, detail: e.detail || undefined });
    }
    throw e;
  }
}));

app.get('/api/companies', auth, wrap(async (req, res) => {
  res.json({ data: await sql`${sql.unsafe(COMPANY_SELECT)} ORDER BY c.created_at DESC` });
}));
app.get('/api/companies/:id', auth, wrap(async (req, res) => {
  const rows = await sql`${sql.unsafe(COMPANY_SELECT)} WHERE c.id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '公司不存在' });
  const projects = await sql`SELECT id, name, pipeline, stage FROM projects WHERE company_id = ${req.params.id} ORDER BY created_at DESC`;
  res.json({ data: { ...rows[0], projects } });
}));
app.post('/api/companies', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可创建公司' });
  }
  const b = req.body || {};
  if (!String(b.full_name || '').trim()) return res.status(400).json({ error: '公司全称必填' });
  const row = (await sql`INSERT INTO companies
    (full_name, short_name, track_l1, track_l2, track_l3, founded_at, registered_capital, location, logo_url, main_business,
     credit_code, legal_representative, company_type, registration_status, registered_address, business_scope,
     paid_in_capital, registration_authority, approved_at, qcc_synced_at)
    VALUES (${String(b.full_name).trim()}, ${L2U(b.short_name)}, ${L2U(b.track_l1)}, ${L2U(b.track_l2)}, ${L2U(b.track_l3)},
      ${b.founded_at || null}, ${b.registered_capital || null}, ${L2U(b.location)},
      ${L2U(b.logo_url)}, ${L2U(b.main_business)},
      ${L2U(b.credit_code)}, ${L2U(b.legal_representative)}, ${L2U(b.company_type)}, ${L2U(b.registration_status)},
      ${L2U(b.registered_address)}, ${L2U(b.business_scope)}, ${b.paid_in_capital || null},
      ${L2U(b.registration_authority)}, ${b.approved_at || null}, ${b.qcc_synced_at || null}) RETURNING *`)[0];
  res.status(201).json({ data: row });
}));
app.patch('/api/companies/:id', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可编辑公司' });
  }
  const b = req.body || {};
  if (b.full_name !== undefined && !String(b.full_name).trim()) return res.status(400).json({ error: '公司全称必填' });
  const patch = {};
  if (b.full_name !== undefined) patch.full_name = String(b.full_name).trim();
  if (b.short_name !== undefined) patch.short_name = L2U(b.short_name);
  if (b.track_l1 !== undefined) patch.track_l1 = L2U(b.track_l1);
  if (b.track_l2 !== undefined) patch.track_l2 = L2U(b.track_l2);
  if (b.track_l3 !== undefined) patch.track_l3 = L2U(b.track_l3);
  if (b.founded_at !== undefined) patch.founded_at = b.founded_at || null;
  if (b.registered_capital !== undefined) patch.registered_capital = b.registered_capital || null;
  if (b.location !== undefined) patch.location = L2U(b.location);
  if (b.logo_url !== undefined) patch.logo_url = L2U(b.logo_url);
  if (b.main_business !== undefined) patch.main_business = L2U(b.main_business);
  if (b.credit_code !== undefined) patch.credit_code = L2U(b.credit_code);
  if (b.legal_representative !== undefined) patch.legal_representative = L2U(b.legal_representative);
  if (b.company_type !== undefined) patch.company_type = L2U(b.company_type);
  if (b.registration_status !== undefined) patch.registration_status = L2U(b.registration_status);
  if (b.registered_address !== undefined) patch.registered_address = L2U(b.registered_address);
  if (b.business_scope !== undefined) patch.business_scope = L2U(b.business_scope);
  if (b.paid_in_capital !== undefined) patch.paid_in_capital = b.paid_in_capital || null;
  if (b.registration_authority !== undefined) patch.registration_authority = L2U(b.registration_authority);
  if (b.approved_at !== undefined) patch.approved_at = b.approved_at || null;
  if (b.qcc_synced_at !== undefined) patch.qcc_synced_at = b.qcc_synced_at || null;
  if (!Object.keys(patch).length) return res.status(400).json({ error: '没有可更新字段' });
  patch.updated_at = new Date().toISOString();
  const row = (await sql`UPDATE companies SET ${sql(patch)} WHERE id = ${req.params.id} RETURNING *`)[0];
  if (!row) return res.status(404).json({ error: '公司不存在' });
  res.json({ data: row });
}));

app.delete('/api/companies/:id', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可删除公司' });
  }
  const cur = (await sql`SELECT id, full_name FROM companies WHERE id = ${req.params.id}`)[0];
  if (!cur) return res.status(404).json({ error: '公司不存在' });
  const [used] = await sql`SELECT count(*)::int AS n FROM projects WHERE company_id = ${req.params.id}`;
  if (used.n) return res.status(400).json({ error: `该公司下仍有 ${used.n} 个项目，请先删除项目后再删除公司` });
  await sql`DELETE FROM companies WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));

const PROJECT_COLUMNS = `
  p.id, p.company_id, p.name, p.pipeline, p.stage, p.first_invest_date, p.invested_amount, p.avg_cost,
  p.latest_price, p.moic, p.irr, p.entry_at, p.entry_by, p.dropped_at, p.drop_reason, p.created_at, p.updated_at,
  p.fund_id, p.total_shares, p.exited_at, p.exit_reason,
  p.round, p.pre_money_valuation, p.financing_amount, p.stage_timeline,
  p.track_l1, p.track_l2, p.track_l3,
  c.full_name AS company_name, c.short_name AS company_short,
  eu.full_name AS entry_by_name,
  t1.name AS track1_name, t2.name AS track2_name, t3.name AS track3_name`;

app.get('/api/projects', auth, wrap(async (req, res) => {
  const pipeline = req.query.pipeline;
  const where = pipeline ? sql`WHERE p.pipeline = ${pipeline}` : sql``;
  const rows = await sql`SELECT ${sql.unsafe(PROJECT_COLUMNS)}
    FROM projects p JOIN companies c ON c.id = p.company_id LEFT JOIN oa_users eu ON eu.id = p.entry_by
    LEFT JOIN industry_tracks t1 ON t1.id = p.track_l1
    LEFT JOIN industry_tracks t2 ON t2.id = p.track_l2
    LEFT JOIN industry_tracks t3 ON t3.id = p.track_l3
    ${where} ORDER BY p.created_at DESC`;
  const ids = rows.map((r) => r.id);
  const members = ids.length ? await sql`SELECT pm.project_id, pm.user_id, pm.role, u.full_name FROM project_members pm
    JOIN oa_users u ON u.id = pm.user_id WHERE pm.project_id IN ${sql(ids)}` : [];
  const profiles = readUserProfiles();
  const membersWithAvatar = members.map((m) => ({ ...m, avatar: String((profiles[m.user_id] || {}).avatar || '') }));
  const voteRows = ids.length ? await sql`SELECT DISTINCT project_id, vote_type FROM project_votes
    WHERE project_id IN ${sql(ids)}` : [];
  res.json({ data: rows.map((r) => ({
    ...r,
    members: membersWithAvatar.filter((m) => m.project_id === r.id),
    vote_types: [...new Set(voteRows.filter((v) => v.project_id === r.id).map((v) => v.vote_type))],
  })) });
}));
app.get('/api/projects/:id', auth, wrap(async (req, res) => {
  const rows = await sql`SELECT ${sql.unsafe(PROJECT_COLUMNS)}
    FROM projects p JOIN companies c ON c.id = p.company_id LEFT JOIN oa_users eu ON eu.id = p.entry_by
    LEFT JOIN industry_tracks t1 ON t1.id = p.track_l1
    LEFT JOIN industry_tracks t2 ON t2.id = p.track_l2
    LEFT JOIN industry_tracks t3 ON t3.id = p.track_l3
    WHERE p.id = ${req.params.id}`;
  if (!rows.length) return res.status(404).json({ error: '项目不存在' });
  const members = await sql`SELECT pm.user_id, pm.role, u.full_name FROM project_members pm JOIN oa_users u ON u.id = pm.user_id WHERE pm.project_id = ${req.params.id}`;
  const attachments = await sql`SELECT * FROM project_attachments WHERE project_id = ${req.params.id} ORDER BY created_at DESC`;
  const votes = await sql`SELECT * FROM project_votes WHERE project_id = ${req.params.id} ORDER BY created_at DESC`;
  res.json({ data: { ...rows[0], members, attachments, votes } });
}));
app.post('/api/projects', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'operation_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理、运营经理可以创建项目' });
  }
  const b = req.body || {};
  if (!b.company_id) return res.status(400).json({ error: '请选择关联公司' });
  if (!String(b.name || '').trim()) return res.status(400).json({ error: '项目名称必填' });
  if (!b.fund_id) return res.status(400).json({ error: '请选择关联基金，新建项目必须匹配一只已创建的基金' });
  const company = (await sql`SELECT * FROM companies WHERE id = ${b.company_id}`)[0];
  if (!company) return res.status(404).json({ error: '关联公司不存在' });
  const fund = (await sql`SELECT id, name FROM funds WHERE id = ${b.fund_id} AND status = 'active'`)[0];
  if (!fund) return res.status(404).json({ error: '关联基金不存在或已停用' });
  const pipeline = ['pre', 'post', 'reserve', 'dropped'].includes(b.pipeline) ? b.pipeline : 'pre';
  const row = (await sql`INSERT INTO projects
    (company_id, name, fund_id, track_l1, track_l2, track_l3, pipeline, stage, first_invest_date, invested_amount, avg_cost,
     latest_price, moic, irr, entry_at, entry_by, dropped_at, drop_reason,
     round, pre_money_valuation, financing_amount, stage_timeline)
    VALUES (${b.company_id}, ${String(b.name).trim()}, ${b.fund_id},
      ${L2U(b.track_l1) || company.track_l1}, ${L2U(b.track_l2) || company.track_l2}, ${L2U(b.track_l3) || company.track_l3},
      ${pipeline}, ${b.stage || '储备'}, ${b.first_invest_date || null}, ${b.invested_amount || null}, ${b.avg_cost || null},
      ${b.latest_price || null}, ${b.moic || null}, ${b.irr || null},
      ${pipeline === 'post' ? (b.first_invest_date || null) : (b.entry_at || null)},
      ${req.user.id},
      ${pipeline === 'dropped' ? (b.dropped_at || todayDate()) : null}, ${L2U(b.drop_reason)},
      ${L2U(b.round)}, ${b.pre_money_valuation || null}, ${b.financing_amount || null},
      jsonb_build_object('reserve_at', now())) RETURNING *`)[0];
  await saveProjectMembers(row.id, b.members);
  let weeklyReport = null;
  let weeklyStart = null;
  if (app.locals.collabAutoWeekly && pipeline === 'pre') {
    const slot = await app.locals.collabAutoWeekly.nextWeeklySlot();
    weeklyReport = await app.locals.collabAutoWeekly.addAutoWeeklyReport(sql, row, req.user.id, 'intake', slot);
    weeklyStart = slot.week_start;
  }
  res.status(201).json({ data: { ...row, weekly_report: weeklyReport, weekly_start: weeklyStart } });
}));
app.patch('/api/projects/:id', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可编辑项目' });
  }
  const b = req.body || {};
  const patch = {};
  const fields = ['name', 'pipeline', 'stage', 'fund_id', 'track_l1', 'track_l2', 'track_l3', 'first_invest_date', 'invested_amount',
    'avg_cost', 'latest_price', 'moic', 'irr', 'entry_at', 'dropped_at', 'drop_reason', 'exited_at', 'exit_reason',
    'round', 'pre_money_valuation', 'financing_amount'];
  for (const k of fields) if (b[k] !== undefined) patch[k] = k.startsWith('track') ? L2U(b[k]) : (b[k] === '' ? null : b[k]);
  if (b.name !== undefined && !String(b.name).trim()) return res.status(400).json({ error: '项目名称必填' });
  if (b.stage !== undefined && b.stage !== '') {
    const current = (await sql`SELECT id, stage FROM projects WHERE id = ${req.params.id}`)[0];
    if (!current) return res.status(404).json({ error: '项目不存在' });
    if (String(b.stage) !== String(current.stage)) {
      const requiredVote = b.stage === '尽调' ? '立项投票' : b.stage === '协议' ? '投决投票' : null;
      if (requiredVote) {
        const passed = (await sql`SELECT 1 FROM project_votes
          WHERE project_id = ${req.params.id} AND vote_type = ${requiredVote} AND status = 'passed'
          ORDER BY created_at DESC LIMIT 1`)[0];
        if (!passed) return res.status(400).json({ error: `项目进入「${b.stage}」前必须先通过${requiredVote}，不能直接修改阶段` });
      }
    }
  }
  if (Object.keys(patch).length) {
    patch.updated_at = new Date().toISOString();
    await sql`UPDATE projects SET ${sql(patch)} WHERE id = ${req.params.id}`;
  }
  if (Array.isArray(b.members)) await saveProjectMembers(req.params.id, b.members);
  res.json({ ok: true });
}));

app.delete('/api/projects/:id', auth, wrap(async (req, res) => {
  if (!['partner', 'investment_manager', 'super_admin', 'hr_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅合伙人、投资经理可删除项目' });
  }
  const cur = (await sql`SELECT id, name, pipeline FROM projects WHERE id = ${req.params.id}`)[0];
  if (!cur) return res.status(404).json({ error: '项目不存在' });
  if (cur.pipeline === 'post' || cur.pipeline === 'exit') {
    return res.status(400).json({ error: '投后 / 退出项目已产生投资记录，不能删除' });
  }
  const [tx] = await sql`SELECT count(*)::int AS n FROM fund_transactions WHERE project_id = ${req.params.id}`;
  const [v] = await sql`SELECT count(*)::int AS n FROM project_votes WHERE project_id = ${req.params.id}`;
  if (tx.n || v.n) {
    return res.status(400).json({ error: `该项目已有 ${tx.n} 笔基金交易、${v.n} 条投票记录，不能删除` });
  }
  await sql`DELETE FROM projects WHERE id = ${req.params.id}`;
  res.json({ ok: true });
}));

async function saveProjectMembers(projectId, members) {
  if (!Array.isArray(members)) return;
  await sql`DELETE FROM project_members WHERE project_id = ${projectId}`;
  for (const m of members) {
    if (!m || !m.user_id) continue;
    await sql`INSERT INTO project_members (project_id, user_id, role) VALUES (${projectId}, ${m.user_id}, ${m.role || '投资经理'})
      ON CONFLICT DO NOTHING`;
  }
}
function todayDate() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

app.post('/api/projects/:id/attachments', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const cats = ['BP', '立项报告', '投资建议书', '尽调报告', '访谈纪要'];
  if (!cats.includes(b.category)) return res.status(400).json({ error: '附件类型无效' });
  if (!b.file_name || !b.file_url) return res.status(400).json({ error: '文件信息不完整' });
  const row = (await sql`INSERT INTO project_attachments (project_id, category, file_name, file_url, file_size, uploaded_by)
    VALUES (${req.params.id}, ${b.category}, ${b.file_name}, ${b.file_url}, ${b.file_size || null}, ${req.user.id}) RETURNING *`)[0];
  /* 附件同时镜像一份到协同资源池的「上传文档」层。
     原因：协同里 Agent 回复只吃 project_resources，看不到 project_attachments，
     于是用户在详情页上传的 BP / 尽调报告 / 访谈纪要，Agent 一个字都读不到。
     镜像后走正常核准流程（pending → 核准 → project 层），不改变 attachments 自身的语义。 */
  try {
    const existed = await sql`SELECT 1 FROM project_resources
      WHERE project_id = ${req.params.id} AND file_url = ${b.file_url}
        AND layer IN ('upload', 'project') LIMIT 1`;
    if (!existed.length) {
      await sql`INSERT INTO project_resources
        (project_id, layer, title, file_name, file_url, file_size, status, uploaded_by, uploaded_by_name, note)
        VALUES (${req.params.id}, 'upload', ${String(b.file_name).slice(0, 200)}, ${String(b.file_name)},
          ${String(b.file_url)}, ${Number(b.file_size || 0)}, 'pending', ${req.user.id},
          ${req.user.full_name || ''}, ${'项目详情页附件（' + b.category + '）同步，待核准'})`;
    }
  } catch (e) {
    /* 镜像失败不能让附件上传失败：附件本身已经落库，记一条日志即可 */
    console.error('[attachments] 镜像到资源池失败:', e && e.message);
  }
  res.status(201).json({ data: row });
}));
app.delete('/api/project-attachments/:id', auth, wrap(async (req, res) => {
  const row = one(await sql`SELECT project_id, file_url FROM project_attachments WHERE id = ${req.params.id}`);
  await sql`DELETE FROM project_attachments WHERE id = ${req.params.id}`;
  /* 连带清掉镜像过去的资源池副本，避免留下指向已删文件的僵尸行 */
  if (row && row.file_url) {
    await sql`DELETE FROM project_resources
      WHERE project_id = ${row.project_id} AND file_url = ${row.file_url}
        AND coalesce(note, '') LIKE '项目详情页附件%'`;
  }
  res.json({ ok: true });
}));

app.post('/api/projects/:id/votes', auth, (req, res) => {
  res.status(400).json({ error: '请在投票页发起投票，投票需关联基金并带出投委名单' });
});
app.patch('/api/project-votes/:id', auth, (req, res) => {
  res.status(400).json({ error: '投票结果由基金投委表决自动汇总，不能手动修改' });
});

// ---------------------------------------------------------------- 投资管线
app.get('/api/pipelines', auth, wrap(async (req, res) => {
  res.json({ data: await sql`SELECT * FROM investment_pipelines WHERE status = 'active' ORDER BY name` });
}));

// ---------------------------------------------------------------- 周会 / 周报
function weekStart(d = new Date()) {
  const cn = new Date(`${cnParts(d).date}T00:00:00+08:00`);
  const dow = cn.getUTCDay(); // 0=Sun
  const offset = dow === 0 ? -6 : 1 - dow;
  cn.setUTCDate(cn.getUTCDate() + offset);
  return cn.toISOString().slice(0, 10);
}
function addDaysStr(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function firstWorkdayOfWeek(ws, overrides) {
  for (let i = 0; i < 7; i += 1) {
    const date = addDaysStr(ws, i);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    let workday = dow >= 1 && dow <= 5;
    const ov = overrides.get(date);
    if (ov === 'holiday') workday = false;
    if (ov === 'workday' || ov === 'makeup_workday') workday = true;
    if (workday) return date;
  }
  return ws;
}
async function ensureMeeting(ws) {
  const overrides = await sql`SELECT the_date::text AS the_date, day_type FROM calendar_overrides
    WHERE the_date >= ${ws} AND the_date < ${addDaysStr(ws, 7)}`;
  const overrideMap = new Map(overrides.map((x) => [x.the_date.slice(0, 10), x.day_type]));
  const first = firstWorkdayOfWeek(ws, overrideMap);
  const desiredStart = new Date(`${first}T09:00:00+08:00`);
  const desiredEnd = new Date(`${first}T12:00:00+08:00`);
  const autoNote = first !== ws ? `本周首个工作日为节假日或调休，周会顺延至 ${first}` : null;
  const exists = await sql`SELECT * FROM weekly_meetings WHERE week_start = ${ws}`;
  if (exists.length) {
    const row = exists[0];
    if (row.is_manual) return row;
    if (cnParts(new Date(row.start_time)).date !== first
      || new Date(row.start_time).getTime() !== desiredStart.getTime()
      || new Date(row.end_time).getTime() !== desiredEnd.getTime()) {
      const updated = await sql`UPDATE weekly_meetings SET start_time = ${desiredStart}, end_time = ${desiredEnd},
        note = ${autoNote} WHERE id = ${row.id} RETURNING *`;
      return updated[0];
    }
    return row;
  }
  const rows = await sql`INSERT INTO weekly_meetings (week_start, start_time, end_time, location, note)
    VALUES (${ws}, ${desiredStart}, ${desiredEnd}, '会议室', ${autoNote})
    ON CONFLICT (week_start) DO NOTHING
    RETURNING *`;
  if (rows.length) return rows[0];
  const fallback = await sql`SELECT * FROM weekly_meetings WHERE week_start = ${ws}`;
  return fallback[0];
}
// 服务启动时预排未来 4 周周会；后续访问任意周会也会自动补齐
(async () => {
  try {
    let ws = weekStart();
    for (let i = 0; i < 4; i += 1) {
      await ensureMeeting(ws);
      ws = addDaysStr(ws, 7);
    }
  } catch (e) {
    console.error('[weekly] 预生成周会失败：', e.message);
  }
})();
async function activeMeetingWeek(base = weekStart()) {
  let ws = base;
  for (let i = 0; i < 8; i += 1) {
    const meeting = await ensureMeeting(ws);
    if (meeting && meeting.status !== 'ended') return ws;
    ws = addDaysStr(ws, 7);
  }
  return ws;
}
function isoWeekOf(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil((((d - yearStart) / 86400000) + 1) / 7) };
}
app.get('/api/weekly/overview', auth, wrap(async (req, res) => {
  const ws = req.query.week_start || await activeMeetingWeek();
  const meeting = await ensureMeeting(ws);
  const [reportRows, userRows, projectRows, voteRows] = await Promise.all([
    sql`SELECT user_id FROM weekly_reports WHERE week_start = ${ws}`,
    sql`SELECT id, role FROM oa_users WHERE status = 'active'`,
    sql`SELECT id, stage, pipeline FROM projects`,
    sql`SELECT DISTINCT project_id, vote_type FROM project_votes WHERE status = 'passed'`,
  ]);
  const eligible = userRows.filter((u) => can(u, 'weekly_report'));
  const eligibleIds = new Set(eligible.map((u) => u.id));
  const receivedIds = new Set(reportRows.filter((r) => eligibleIds.has(r.user_id)).map((r) => r.user_id));
  const votesByProject = new Map();
  for (const v of voteRows) {
    if (!votesByProject.has(v.project_id)) votesByProject.set(v.project_id, new Set());
    votesByProject.get(v.project_id).add(v.vote_type);
  }
  let pre = 0, initiated = 0, decided = 0;
  for (const p of projectRows) {
    if (p.pipeline === 'dropped' || p.stage === '放弃') continue;
    const votes = votesByProject.get(p.id) || new Set();
    if (p.pipeline === 'post' || p.stage === '投后' || votes.has('投决投票')) decided += 1;
    else if (p.stage === '尽调' || p.stage === '协议' || votes.has('立项投票')) initiated += 1;
    else if (p.stage === '储备') pre += 1;
  }
  const iso = isoWeekOf(ws);
  res.json({ data: {
    meeting,
    week_start: ws,
    year: iso.year,
    week_no: iso.week,
    week_label: `${iso.year} 年第 ${iso.week} 周`,
    reports: { received: receivedIds.size, total: eligible.length, missing: Math.max(0, eligible.length - receivedIds.size) },
    projects: { pre, initiated, decided },
  } });
}));
app.get('/api/weekly/meetings', auth, perm('weekly_meeting'), wrap(async (req, res) => {
  const ws = req.query.week_start || await activeMeetingWeek();
  const meeting = await ensureMeeting(ws);
  const reports = await sql`SELECT r.*, u.full_name, p.name AS pipeline_name,
      pj.name AS project_name, pj.pipeline AS project_pipeline, pj.stage AS project_stage,
      f.name AS fund_name
    FROM weekly_reports r
    JOIN oa_users u ON u.id = r.user_id
    LEFT JOIN investment_pipelines p ON p.id = r.pipeline_id
    LEFT JOIN projects pj ON pj.id = r.project_id
    LEFT JOIN funds f ON f.id = r.fund_id
    WHERE r.week_start = ${ws} ORDER BY r.sort_order, r.created_at`;
  const projectIds = [...new Set(reports.map((r) => r.project_id).filter(Boolean))];
  const [attachments, passedVotes] = projectIds.length
    ? await Promise.all([
      sql`SELECT id, project_id, category, file_name, file_url, file_size
        FROM project_attachments WHERE project_id IN ${sql(projectIds)}
        ORDER BY created_at DESC`,
      sql`SELECT project_id, vote_type FROM project_votes
        WHERE status = 'passed' AND project_id IN ${sql(projectIds)}`,
    ])
    : [[], []];
  const attachmentsByProject = new Map();
  for (const a of attachments) {
    if (!attachmentsByProject.has(a.project_id)) attachmentsByProject.set(a.project_id, []);
    attachmentsByProject.get(a.project_id).push(a);
  }
  const votesByProject = new Map();
  for (const v of passedVotes) {
    if (!votesByProject.has(v.project_id)) votesByProject.set(v.project_id, []);
    votesByProject.get(v.project_id).push(v.vote_type);
  }
  res.json({ data: {
    meeting,
    reports: reports.map((r) => ({
      ...r,
      attachments: attachmentsByProject.get(r.project_id) || [],
      vote_types: votesByProject.get(r.project_id) || [],
    })),
  } });
}));
app.post('/api/weekly/meetings/:id/start', auth, perm('weekly_meeting'), wrap(async (req, res) => {
  const rows = await sql`UPDATE weekly_meetings SET status = 'ongoing'
    WHERE id = ${req.params.id} AND status <> 'ended' RETURNING *`;
  if (!rows.length) return res.status(409).json({ error: '该周会已结束' });
  await sql`UPDATE weekly_reports r
    SET submitted_at = COALESCE(r.submitted_at, now()), meeting_id = m.id
    FROM weekly_meetings m
    WHERE m.id = ${rows[0].id} AND r.week_start = m.week_start`;
  res.json({ data: rows[0], notify: '本周周报已自动提交，可在周会中直接汇报' });
}));
app.post('/api/weekly/meetings/:id/end', auth, perm('weekly_meeting'), wrap(async (req, res) => {
  const rows = await sql`UPDATE weekly_meetings SET status = 'ended'
    WHERE id = ${req.params.id} AND status <> 'ended' RETURNING *`;
  if (!rows.length) return res.status(409).json({ error: '该周会已结束' });
  res.json({ data: rows[0], notify: '周会已结束，首页已切换至下一次周会' });
}));
app.patch('/api/weekly/meetings/:id', auth, perm('weekly_meeting'), wrap(async (req, res) => {
  if (!['hr_admin', 'super_admin'].includes(req.user.role)) {
    return res.status(403).json({ error: '仅行政人事经理可调整周会时间' });
  }
  const { start_time, end_time, location, note } = req.body || {};
  const start = start_time ? new Date(start_time) : null;
  const end = end_time ? new Date(end_time) : null;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) return res.status(400).json({ error: '会议时间格式不正确' });
  if (start && end && end <= start) return res.status(400).json({ error: '结束时间需晚于开始时间' });
  const rmRaw = req.body && req.body.reminder_minutes;
  const reminder = rmRaw === undefined || rmRaw === null || rmRaw === '' ? null : Number(rmRaw);
  if (reminder !== null && (!Number.isFinite(reminder) || reminder < 0 || reminder > 120)) {
    return res.status(400).json({ error: '提醒时间需在 0–120 分钟之间' });
  }
  const rows = await sql`UPDATE weekly_meetings SET
    start_time = coalesce(${start}, start_time),
    end_time = coalesce(${end}, end_time),
    location = coalesce(${location || null}, location),
    note = coalesce(${note || null}, note),
    reminder_minutes = coalesce(${reminder}, reminder_minutes),
    is_manual = true
    WHERE id = ${req.params.id} RETURNING *`;
  if (!rows.length) return res.status(404).json({ error: '周会记录不存在' });
  res.json({ data: rows[0], notify: '会议时间已变更，全体人员日程已自动同步' });
}));
app.get('/api/weekly/reports', auth, perm('weekly_report'), wrap(async (req, res) => {
  const ws = req.query.week_start || weekStart();
  const mine = req.query.mine === '1' || !can(req.user, 'weekly_meeting');
  const all = req.query.all === '1';
  const base = sql`SELECT r.*, u.full_name, p.name AS pipeline_name,
      pj.name AS project_name, f.name AS fund_name
    FROM weekly_reports r
    JOIN oa_users u ON u.id = r.user_id
    LEFT JOIN investment_pipelines p ON p.id = r.pipeline_id
    LEFT JOIN projects pj ON pj.id = r.project_id
    LEFT JOIN funds f ON f.id = r.fund_id`;
  if (all) {
    res.json({ data: mine
      ? await sql`${base} WHERE r.user_id = ${req.user.id} ORDER BY r.week_start DESC, r.sort_order, r.created_at LIMIT 200`
      : await sql`${base} ORDER BY r.week_start DESC, r.sort_order, r.created_at LIMIT 200` });
  } else {
    res.json({ data: mine
      ? await sql`${base} WHERE r.week_start = ${ws} AND r.user_id = ${req.user.id} ORDER BY r.sort_order, r.created_at`
      : await sql`${base} WHERE r.week_start = ${ws} ORDER BY r.sort_order, r.created_at` });
  }
}));
app.post('/api/weekly/reports', auth, perm('weekly_report'), wrap(async (req, res) => {
  const { title, content, category, pipeline_id, week_start } = req.body || {};
  if (!title || !content) return res.status(400).json({ error: '周报标题与内容必填' });
  const ws = week_start || weekStart();
  const meeting = await sql`SELECT id FROM weekly_meetings WHERE week_start = ${ws}`;
  const rows = await sql`INSERT INTO weekly_reports (user_id, meeting_id, week_start, category, pipeline_id, title, content)
    VALUES (${req.user.id}, ${meeting.length ? meeting[0].id : null}, ${ws}, ${category || 'general'},
      ${pipeline_id || null}, ${title}, ${content}) RETURNING *`;
  res.status(201).json({ data: rows[0] });
}));
app.post('/api/weekly/reports/batch', auth, perm('weekly_report'), wrap(async (req, res) => {
  const input = Array.isArray(req.body && req.body.entries) ? req.body.entries : [];
  if (!input.length) return res.status(400).json({ error: '至少填写一条周报' });
  if (input.length > 20) return res.status(400).json({ error: '单次最多提交 20 条周报' });

  const ws = req.body.week_start || weekStart();
  const projectIds = [...new Set(input.map((e) => e.project_id).filter(Boolean))];
  const fundIds = [...new Set(input.map((e) => e.fund_id).filter(Boolean))];
  const projectMap = new Map((projectIds.length
    ? await sql`SELECT id, name, pipeline FROM projects WHERE id IN ${sql(projectIds)}`
    : []).map((p) => [p.id, p]));
  const fundMap = new Map((fundIds.length
    ? await sql`SELECT id, name FROM funds WHERE id IN ${sql(fundIds)} AND status = 'active'`
    : []).map((f) => [f.id, f]));

  const users = await sql`SELECT id, full_name FROM oa_users WHERE status = 'active'`;
  const userMap = new Map(users.map((u) => [u.id, u.full_name]));

  const prepared = [];
  for (let i = 0; i < input.length; i++) {
    const e = input[i];
    const projectId = e.project_id || null;
    const fundId = e.fund_id || null;
    if (projectId && fundId) return res.status(400).json({ error: `第 ${i + 1} 条只能关联一个项目或一个基金` });
    if (projectId && !projectMap.has(projectId)) return res.status(400).json({ error: `第 ${i + 1} 条关联的项目不存在` });
    if (fundId && !fundMap.has(fundId)) return res.status(400).json({ error: `第 ${i + 1} 条关联的基金不存在` });
    const lastWeekWork = String(e.last_week_work || '').trim();
    const nextWeekPlan = String(e.next_week_plan || '').trim();
    if (!lastWeekWork && !nextWeekPlan) return res.status(400).json({ error: `第 ${i + 1} 条需填写上周工作或下周计划` });
    const mentionIds = [...new Set(Array.isArray(e.mentions) ? e.mentions : [])];
    const mentions = [];
    for (const id of mentionIds) {
      if (userMap.has(id)) mentions.push({ id, full_name: userMap.get(id) });
    }
    let title = '未关联项目 / 基金';
    let category = 'general';
    if (projectId) {
      const p = projectMap.get(projectId);
      title = p.name;
      category = p.pipeline === 'post' ? 'post_invest' : 'pre_invest';
    } else if (fundId) {
      title = fundMap.get(fundId).name;
      category = 'fundraising';
    }
    prepared.push({ projectId, fundId, lastWeekWork, nextWeekPlan, mentions, title, category,
      sortOrder: Number.isFinite(Number(e.sort_order)) ? Number(e.sort_order) : i + 1 });
  }

  const meeting = await sql`SELECT id FROM weekly_meetings WHERE week_start = ${ws}`;
  const meetingId = meeting.length ? meeting[0].id : null;
  const rows = await sql.begin(async (tx) => {
    const out = [];
    for (const p of prepared) {
      const content = [
        p.lastWeekWork ? `上周工作：${p.lastWeekWork}` : '',
        p.nextWeekPlan ? `下周计划：${p.nextWeekPlan}` : '',
      ].filter(Boolean).join('\n\n');
      const row = (await tx`INSERT INTO weekly_reports
        (user_id, meeting_id, week_start, category, project_id, fund_id, title, content, last_week_work, next_week_plan, mentions, sort_order)
        VALUES (${req.user.id}, ${meetingId}, ${ws}, ${p.category}, ${p.projectId}, ${p.fundId},
          ${p.title}, ${content}, ${p.lastWeekWork}, ${p.nextWeekPlan}, ${tx.json(p.mentions)}, ${p.sortOrder})
        RETURNING *`)[0];
      out.push(row);
    }
    return out;
  });
  res.status(201).json({ data: rows });
}));
app.patch('/api/weekly/reports/:id', auth, perm('weekly_report'), wrap(async (req, res) => {
  const row = (await sql`SELECT * FROM weekly_reports WHERE id = ${req.params.id} AND user_id = ${req.user.id}`)[0];
  if (!row) return res.status(404).json({ error: '周报条目不存在，或不属于当前账号' });
  const projectId = req.body.project_id || null;
  const fundId = req.body.fund_id || null;
  if (projectId && fundId) return res.status(400).json({ error: '只能关联一个项目或一个基金' });
  let title = '未关联项目 / 基金';
  let category = 'general';
  if (projectId) {
    const p = (await sql`SELECT id, name, pipeline FROM projects WHERE id = ${projectId}`)[0];
    if (!p) return res.status(400).json({ error: '关联的项目不存在' });
    title = p.name;
    category = p.pipeline === 'post' ? 'post_invest' : 'pre_invest';
  } else if (fundId) {
    const f = (await sql`SELECT id, name FROM funds WHERE id = ${fundId} AND status = 'active'`)[0];
    if (!f) return res.status(400).json({ error: '关联的基金不存在' });
    title = f.name;
    category = 'fundraising';
  }
  const lastWeekWork = String(req.body.last_week_work || '').trim();
  const nextWeekPlan = String(req.body.next_week_plan || '').trim();
  if (!lastWeekWork && !nextWeekPlan) return res.status(400).json({ error: '需填写上周工作或本周计划' });
  const mentionIds = [...new Set(Array.isArray(req.body.mentions) ? req.body.mentions : [])];
  const users = mentionIds.length
    ? await sql`SELECT id, full_name FROM oa_users WHERE id IN ${sql(mentionIds)} AND status = 'active'`
    : [];
  const mentions = users.map((u) => ({ id: u.id, full_name: u.full_name }));
  const sortOrder = Number.isFinite(Number(req.body.sort_order)) ? Number(req.body.sort_order) : row.sort_order;
  const content = [
    lastWeekWork ? `上周工作：${lastWeekWork}` : '',
    nextWeekPlan ? `下周计划：${nextWeekPlan}` : '',
  ].filter(Boolean).join('\n\n');
  const updated = (await sql`UPDATE weekly_reports SET
    category = ${category}, project_id = ${projectId}, fund_id = ${fundId},
    title = ${title}, content = ${content}, last_week_work = ${lastWeekWork},
    next_week_plan = ${nextWeekPlan}, mentions = ${sql.json(mentions)}, sort_order = ${sortOrder}
    WHERE id = ${row.id} RETURNING *`)[0];
  res.json({ data: updated });
}));
app.post('/api/weekly/reports/reorder', auth, perm('weekly_report'), wrap(async (req, res) => {
  const weekStartValue = String(req.body.week_start || '').slice(0, 10);
  const ids = [...new Set(Array.isArray(req.body.ids) ? req.body.ids.filter(Boolean) : [])];
  if (!weekStartValue || !ids.length) return res.status(400).json({ error: '缺少周次或周报条目' });
  if (ids.length > 50) return res.status(400).json({ error: '单周最多 50 条周报' });
  const own = await sql`SELECT id FROM weekly_reports
    WHERE user_id = ${req.user.id} AND week_start = ${weekStartValue} AND id IN ${sql(ids)}`;
  if (own.length !== ids.length) return res.status(400).json({ error: '包含不属于当前账号或本周的条目' });
  await sql.begin(async (tx) => {
    for (let i = 0; i < ids.length; i += 1) {
      await tx`UPDATE weekly_reports SET sort_order = ${i + 1} WHERE id = ${ids[i]}`;
    }
  });
  res.json({ ok: true, data: { week_start: weekStartValue, order: ids } });
}));
app.delete('/api/weekly/reports/:id', auth, wrap(async (req, res) => {
  await sql`DELETE FROM weekly_reports WHERE id = ${req.params.id} AND user_id = ${req.user.id}`;
  res.json({ ok: true });
}));
app.post('/api/weekly/reports/:id/defer', auth, perm('weekly_report'), wrap(async (req, res) => {
  const row = (await sql`SELECT *, week_start::text AS week_start_text FROM weekly_reports
    WHERE id = ${req.params.id} AND user_id = ${req.user.id}`)[0];
  if (!row) return res.status(404).json({ error: '周报不存在，或不属于当前账号' });
  if (!['initiation', 'decision'].includes(row.auto_kind)) {
    return res.status(400).json({ error: '只有自动发起的立项 / 投决排期可以推迟' });
  }
  const nextWeek = addDaysStr(String(row.week_start_text).slice(0, 10), 7);
  const meeting = await ensureMeeting(nextWeek);
  const updated = (await sql`UPDATE weekly_reports
    SET week_start = ${nextWeek}, meeting_id = ${meeting.id}
    WHERE id = ${row.id} RETURNING *`)[0];
  res.json({ data: { ...updated, week_start: nextWeek }, notify: '已推迟到下一周周会' });
}));
app.patch('/api/weekly/reports/:id/discussion', auth, perm('weekly_meeting'), wrap(async (req, res) => {
  const discussed = Boolean(req.body && req.body.discussed);
  const rows = await sql`UPDATE weekly_reports
    SET discussed_at = ${discussed ? new Date() : null}
    WHERE id = ${req.params.id} RETURNING id, discussed_at`;
  if (!rows.length) return res.status(404).json({ error: '周报条目不存在' });
  res.json({ data: rows[0] });
}));

// ---------------------------------------------------------------- 提醒（站内 / 可扩展到企业微信）
app.get('/api/reminders', auth, perm('attendance'), wrap(async (req, res) => {
  const { date, minutes } = cnParts();
  const rules = await sql`SELECT * FROM attendance_rules WHERE status = 'active'`;
  const cin = rules.find((r) => r.punch_type === 'check_in');
  const cout = rules.find((r) => r.punch_type === 'check_out');
  const items = [];
  if (cin?.punch_end_time || cin?.work_deadline_time) {
    const t = parseHM(cin.punch_end_time || cin.work_deadline_time) - 5;
    if (minutes >= t && minutes <= t + 30) items.push({ kind: 'check_in_remind', text: `距离上班打卡截止还有 ${5 - Math.max(0, minutes - t)} 分钟`, date });
  }
  if (cout?.punch_start_time || cout?.off_work_start_time) {
    const t = parseHM(cout.punch_start_time || cout.off_work_start_time);
    if (minutes >= t - 10 && minutes <= t + 30) items.push({ kind: 'check_out_remind', text: '下班打卡时间已到，请及时打卡', date });
  }
  res.json({ data: items });
}));

// ---------------------------------------------------------------- 邮箱模块
const mailApi = registerMail(app, { sql, auth, wrap, dataDir, uploadDir, startApproval });

// ---------------------------------------------------------------- 差旅订单与发票匹配
registerTravel(app, { sql, auth, wrap, dataDir, uploadDir });
registerTravelSettlement(app, { sql, auth, wrap, dataDir, uploadDir });

// ---------------------------------------------------------------- 消息中心
registerMessages(app, { sql, auth, wrap, readUserProfiles });

// ---------------------------------------------------------------- 个人助理
registerAssistant(app, { sql, auth, wrap, dataDir });

// ---------------------------------------------------------------- 协同 Agent 引擎（三类协同空间统一生效）
registerCollabEngine(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 系统管理员 Agent（问题台账 + 记忆 + 迭代日志）
registerSysadmin(app, { sql, auth, wrap });
// ---------------------------------------------------------------- 系统管理员 P2：提案（Agent 出 diff，人批准才合并）
registerProposals(app, { sql, auth, wrap });
// 乔云业务系统：确认卡片、经营台账、看板、知识卡（lib/qy）
registerQiaoyun(app, { sql, auth, wrap, scheduleSnapshots: process.env.QY_SNAPSHOTS !== '0' });
// ---------------------------------------------------------------- 系统管理员 P2：发布（只发 main）
registerPublish(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 投资项目团队协同
registerCollab(app, { sql, auth, wrap, uploadDir, dataDir, extractDocx, extractXlsx, extractPptx, ensureMeeting, activeMeetingWeek, readUserProfiles });
registerVotes(app, { sql, auth, wrap });
// ---------------------------------------------------------------- 基金协同
registerFundCollab(app, { sql, auth, wrap, uploadDir, dataDir, extractDocx, extractXlsx, extractPptx, readUserProfiles });
// ---------------------------------------------------------------- 运营协同
registerOpsCollab(app, { sql, auth, wrap, uploadDir, readUserProfiles });

// ---------------------------------------------------------------- 日程表与线上会议
registerCalendar(app, { sql, auth, wrap, ensureMeeting, weekStart, can });

// ---------------------------------------------------------------- 团队协同 · 投票
registerTeamPolls(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 基金交易记录与变更审批
registerFundTransactions(app, { sql, auth, wrap, startApproval });

// ---------------------------------------------------------------- 投资人管理（LP 档案 / 出资 / 分配）
registerInvestors(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 前沿跟踪与每日 05:00 扫描
const frontierScanner = registerFrontier(app, { sql, auth, wrap, manageScheduler: false });

// ---------------------------------------------------------------- 全站外观标准
registerAppearance(app, { sql, auth, wrap });
registerPermissions(app, { sql, auth, wrap });

// ---------------------------------------------------------------- 科学家画像与每周一 06:30 追踪
const scientistScanner = registerScientists(app, { sql, auth, wrap, manageScheduler: false });

// 定期同步：每 10 分钟检查一次，到期的自动同步
setInterval(async () => {
  try {
    const due = await sql`SELECT * FROM mail_accounts WHERE auto_sync = true AND status <> 'disabled'
      AND (last_sync_at IS NULL OR last_sync_at < now() - (sync_interval_min || ' minutes')::interval) LIMIT 5`;
    for (const acc of due) {
      let saved = 0;
      try {
        saved = await mailApi.doSync(acc, 30);
      } catch (e) {
        console.error('mail sync', acc.email, '收信阶段:', e.message);
        continue;                    /* 收信都失败了，重建差旅没意义 */
      }
      try {
        await mailApi.rebuildTrips(acc.user_id);
      } catch (e) {
        console.error('mail sync', acc.email, '差旅重建阶段:', e.message);
      }
      if (saved) console.log('mail sync', acc.email, '新收', saved, '封');
    }
  } catch (e) { console.error('mail scheduler', e.message); }
}, 600000);

// ---------------------------------------------------------------- 健康检查 / 静态资源
const backupService = registerSystemBackup(app, { sql, auth, wrap, appRoot: __dirname, dataDir, uploadDir, dbUrl: DB_URL, manageScheduler: false });

// ---------------------------------------------------------------- 任务设置（统一调度程序 / 智能体任务）
registerTasks(app, {
  sql, auth, wrap, appRoot: __dirname, port: Number(process.env.PORT || 3000),
  actions: {
    frontierScan: () => frontierScanner.runScan('schedule'),
    scientistScan: () => scientistScanner.runScan('schedule'),
    createBackup: () => backupService.createBackup('auto'),
    attendanceMonthly: (month) => rebuildMonth(month),
    leaveQuotaMonthly: () => runLeaveQuotaAutomation({ trigger: 'schedule' }),
  },
});

app.get('/api/health', wrap(async (req, res) => {
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM oa_users`;
  res.json({
    ok: true,
    edition: process.env.AIVESTOR_EDITION || 'dev',
    users: count,
    time: new Date().toISOString(),
  });
}));

app.use(express.static(path.join(__dirname, 'public'), {
  index: 'index.html',
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  },
}));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.use((err, req, res, next) => {
  if (!(err.status || err.statusCode) || (err.status || err.statusCode) >= 500) console.error(err);
  res.status(err.status || err.statusCode || 500).json({ error: err.message || '服务器内部错误' });
});

// 每小时自动汇总上月数据
setInterval(() => {
  const now = cnParts();
  const d = new Date();
  d.setDate(1);
  d.setDate(0);
  rebuildMonth(cnParts(d).date.slice(0, 7)).catch((e) => console.error('summary job', e));
}, 3600000);

const port = Number(process.env.PORT || 3000);
// BIND 默认 0.0.0.0；反代部署时可设为 127.0.0.1，只允许本机 Nginx 访问
const bindHost = process.env.BIND || '0.0.0.0';
app.listen(port, bindHost, () => {
  console.log(`OA server listening on ${bindHost}:${port}`);
  backfillDisabledAt().catch(() => {});
  runLeaveQuotaAutomation({ trigger: 'startup', onlyIfDue: true })
    .then((r) => { if (!r.skipped) console.log('leave quota startup catch-up', r); })
    .catch((e) => console.error('leave quota startup', e.message));
});
