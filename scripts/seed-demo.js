#!/usr/bin/env node
/**
 * 投行 AI 办公平台 · 演示数据生成脚本
 * ------------------------------------------------------------
 * 覆盖九域：HOM 首页 / DIS 发现 / PER 个人 / TEA 团队 / PIPE 管线
 *          KB 知识 / FLOW 流程 / AI 智能 / SYS 系统
 *
 * 用法：
 *   DATABASE_URL=postgres://... node scripts/seed-demo.js          # 写入演示数据（默认先清空业务表）
 *   node scripts/seed-demo.js --keep-admin                          # 同上（默认行为，保留 admin 账号）
 *   node scripts/seed-demo.js --no-reset                            # 只追加，不清理（可能产生重复）
 *
 * 账号口令统一为 DEMO_PASSWORD（默认 Demo@2026）
 * 所有金额单位：元；股份数单位：万股；交易价格单位：元/股
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readDbUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) {
    const line = fs.readFileSync(envFile, 'utf8').split('\n').find((l) => l.startsWith('DATABASE_URL='));
    if (line) return line.slice('DATABASE_URL='.length).trim();
  }
  throw new Error('未找到 DATABASE_URL');
}

const DB_URL = readDbUrl();
const sql = postgres(DB_URL, { max: 2, onnotice: () => {} });
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo@2026';
const RESET = !process.argv.includes('--no-reset');

const uuid = () => crypto.randomUUID();
// jsonb 参数必须用 sql.json() 传入；直接传 JSON 字符串会被二次编码成标量
const J = (v) => sql.json(v);
const now = new Date();
const iso = (d) => new Date(d).toISOString();
const day = (s) => s; // 'YYYY-MM-DD'
const yuan = (wan) => wan * 10000; // 万元 → 元
const yi = (n) => n; // 元

let counts = {};
const bump = (k, n = 1) => { counts[k] = (counts[k] || 0) + n; };

async function ins(table, obj) {
  const cols = Object.keys(obj);
  const rows = await sql`INSERT INTO ${sql(table)} ${sql(obj, ...cols)} RETURNING *`;
  bump(table);
  return rows[0];
}
async function insAll(table, list) {
  const out = [];
  for (const row of list) out.push(await ins(table, row));
  return out;
}

// ============================================================ 0. 清理
/** 清空业务表，但保留 admin 账号原文（含原密码哈希）与外观/权限设置 */
async function resetAll(preservedAdmin) {
  const keep = new Set(['appearance_settings', 'permission_settings']);
  const rows = await sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const targets = rows.map((r) => r.tablename).filter((t) => !keep.has(t));
  if (!targets.length) return;
  const list = targets.map((t) => `"${t}"`).join(', ');
  await sql.unsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  console.log(`已清空 ${targets.length} 张业务表（保留外观/权限设置）`);
}

// ============================================================ 1. 账号（9 类角色）
const ADMIN = {
  id: uuid(), username: 'admin', full_name: '超级管理员', role: 'super_admin',
  department: '管理部', email: 'admin@ly-capital.cn', phone: '13800000000',
  hire_date: '2018-01-08', status: 'active',
};

const USERS = [
  { key: 'chenli', username: 'chenli', full_name: '陈立', role: 'partner', department: '投资决策委员会', phone: '13801000001', email: 'chenli@ly-capital.cn', hire_date: '2018-04-16', city: '上海' },
  { key: 'lihong', username: 'lihong', full_name: '李宏', role: 'partner', department: '投资决策委员会', phone: '13801000002', email: 'lihong@ly-capital.cn', hire_date: '2018-06-01', city: '上海' },
  { key: 'wangtao', username: 'wangtao', full_name: '王涛', role: 'investment_manager', department: '投资一部', phone: '13801000003', email: 'wangtao@ly-capital.cn', hire_date: '2020-03-02', city: '上海', sup: 'chenli' },
  { key: 'zhoumin', username: 'zhoumin', full_name: '周敏', role: 'investment_manager', department: '投资二部', phone: '13801000004', email: 'zhoumin@ly-capital.cn', hire_date: '2020-09-14', city: '北京', sup: 'lihong' },
  { key: 'sunbo', username: 'sunbo', full_name: '孙博', role: 'investment_manager', department: '投资一部', phone: '13801000005', email: 'sunbo@ly-capital.cn', hire_date: '2021-07-05', city: '上海', sup: 'chenli' },
  { key: 'zhaolei', username: 'zhaolei', full_name: '赵磊', role: 'risk_manager', department: '风控合规部', phone: '13801000006', email: 'zhaolei@ly-capital.cn', hire_date: '2019-11-11', city: '上海', sup: 'chenli' },
  { key: 'linjing', username: 'linjing', full_name: '林静', role: 'operation_manager', department: '运营部', phone: '13801000007', email: 'linjing@ly-capital.cn', hire_date: '2019-05-20', city: '上海', sup: 'lihong' },
  { key: 'hewen', username: 'hewen', full_name: '何雯', role: 'hr_admin', department: '人力行政部', phone: '13801000008', email: 'hewen@ly-capital.cn', hire_date: '2019-02-25', city: '上海', sup: 'admin' },
  { key: 'wuqian', username: 'wuqian', full_name: '吴倩', role: 'analyst', department: '研究部', phone: '13801000009', email: 'wuqian@ly-capital.cn', hire_date: '2022-08-15', city: '上海', sup: 'wangtao' },
  { key: 'zhengkai', username: 'zhengkai', full_name: '郑凯', role: 'analyst', department: '研究部', phone: '13801000010', email: 'zhengkai@ly-capital.cn', hire_date: '2023-03-06', city: '北京', sup: 'zhoumin' },
  { key: 'xulei', username: 'xulei', full_name: '徐蕾', role: 'finance_cashier', department: '财务部', phone: '13801000011', email: 'xulei@ly-capital.cn', hire_date: '2020-01-13', city: '上海', sup: 'lihong' },
  { key: 'jiangyu', username: 'jiangyu', full_name: '蒋宇', role: 'intern', department: '投资一部', phone: '13801000012', email: 'jiangyu@ly-capital.cn', hire_date: '2026-09-01', city: '上海', sup: 'sunbo' },
];

const GROUPS = [
  { key: 'g_invest1', name: '投资一部', notes: 'AI 与智能硬件方向' },
  { key: 'g_invest2', name: '投资二部', notes: '半导体与新能源方向' },
  { key: 'g_ic', name: '投资决策委员会', notes: '立项/投决审批人' },
  { key: 'g_func', name: '职能中心', notes: '人力、财务、运营' },
  { key: 'g_all', name: '全体员工', notes: '全员通知与通用审批' },
];

const GROUP_MEMBERS = {
  g_invest1: ['wangtao', 'sunbo', 'wuqian', 'jiangyu'],
  g_invest2: ['zhoumin', 'zhengkai'],
  g_ic: ['chenli', 'lihong', 'zhaolei'],
  g_func: ['hewen', 'xulei', 'linjing'],
  g_all: USERS.map((u) => u.key),
};

// ============================================================ 2. 三级赛道
const TRACK_TREE = [
  { name: '人工智能', children: [
    { name: '基础模型与基础设施', children: [{ name: '大模型训练' }, { name: '推理优化与算力' }] },
    { name: '具身智能与机器人', children: [{ name: '人形机器人' }, { name: '工业机器人' }] },
    { name: 'AI 应用与智能体', children: [{ name: '企业级智能体' }, { name: 'AI 医疗影像' }] },
  ] },
  { name: '半导体与集成电路', children: [
    { name: '芯片设计', children: [{ name: 'GPU 与加速卡' }, { name: '车规级 MCU' }] },
    { name: '半导体设备与材料', children: [{ name: '光刻配套' }, { name: '第三代半导体材料' }] },
  ] },
  { name: '生物医药与器械', children: [
    { name: '创新药', children: [{ name: '肿瘤免疫' }, { name: '自身免疫' }] },
    { name: '医疗器械', children: [{ name: '手术机器人' }, { name: 'IVD 体外诊断' }] },
  ] },
  { name: '新能源与碳中和', children: [
    { name: '储能', children: [{ name: '电化学储能' }, { name: '长时储能' }] },
    { name: '光伏与氢能', children: [{ name: '钙钛矿光伏' }, { name: '电解水制氢' }] },
  ] },
  { name: '企业服务与软件', children: [
    { name: '工业软件', children: [{ name: 'CAE 仿真' }, { name: 'MES 制造执行' }] },
    { name: '数据与安全', children: [{ name: '数据治理' }, { name: '隐私计算' }] },
  ] },
  { name: '高端装备与新材料', children: [
    { name: '航空航天', children: [{ name: '商业航天' }, { name: '无人机' }] },
    { name: '新材料', children: [{ name: '碳纤维复合材料' }, { name: '电子陶瓷' }] },
  ] },
];

// ============================================================ 3. 公司
const COMPANIES = [
  { key: 'co_zy', full_name: '北京智源深算科技有限公司', short_name: '智源深算', track: ['人工智能', '基础模型与基础设施', '大模型训练'], founded_at: '2020-04-15', capital: yuan(5000), location: '北京市海淀区', business: '大模型训练与推理基础设施', legal: '周启明' },
  { key: 'co_lz', full_name: '上海澜舟智能科技有限公司', short_name: '澜舟智能', track: ['人工智能', 'AI 应用与智能体', '企业级智能体'], founded_at: '2022-03-16', capital: yuan(2000), location: '上海市徐汇区', business: '企业级智能体平台与流程自动化', legal: '沈澜' },
  { key: 'co_xc', full_name: '深圳曦智芯片有限公司', short_name: '曦智芯片', track: ['半导体与集成电路', '芯片设计', 'GPU 与加速卡'], founded_at: '2019-11-20', capital: yuan(8000), location: '深圳市南山区', business: '通用 GPU 与 AI 加速卡设计', legal: '高维' },
  { key: 'co_nw', full_name: '苏州纳微半导体材料有限公司', short_name: '纳微材料', track: ['半导体与集成电路', '半导体设备与材料', '第三代半导体材料'], founded_at: '2018-05-09', capital: yuan(6000), location: '苏州工业园区', business: '碳化硅衬底与外延片', legal: '吴新宇' },
  { key: 'co_kn', full_name: '杭州康诺生物医药有限公司', short_name: '康诺生物', track: ['生物医药与器械', '创新药', '肿瘤免疫'], founded_at: '2017-09-14', capital: yuan(12000), location: '杭州市滨江区', business: '肿瘤免疫双抗药物研发', legal: '陈宏博' },
  { key: 'co_jf', full_name: '北京精锋医疗机器人有限公司', short_name: '精锋医疗', track: ['生物医药与器械', '医疗器械', '手术机器人'], founded_at: '2016-03-28', capital: yuan(9000), location: '北京市大兴区', business: '腔镜手术机器人整机与耗材', legal: '刘志远' },
  { key: 'co_zk', full_name: '常州中科储能科技有限公司', short_name: '中科储能', track: ['新能源与碳中和', '储能', '电化学储能'], founded_at: '2020-08-06', capital: yuan(7000), location: '常州市武进区', business: '工商业储能系统集成', legal: '钱一鸣' },
  { key: 'co_yn', full_name: '合肥曜能光伏科技有限公司', short_name: '曜能光伏', track: ['新能源与碳中和', '光伏与氢能', '钙钛矿光伏'], founded_at: '2021-02-25', capital: yuan(4000), location: '合肥市高新区', business: '钙钛矿叠层组件量产', legal: '许昌' },
  { key: 'co_zysoft', full_name: '南京铸远工业软件有限公司', short_name: '铸远软件', track: ['企业服务与软件', '工业软件', 'CAE 仿真'], founded_at: '2015-06-18', capital: yuan(3500), location: '南京市江宁区', business: '国产 CAE 仿真求解器', legal: '章立' },
  { key: 'co_sa', full_name: '北京数安智联科技有限公司', short_name: '数安智联', track: ['企业服务与软件', '数据与安全', '隐私计算'], founded_at: '2019-04-03', capital: yuan(5000), location: '北京市朝阳区', business: '隐私计算平台与数据合规服务', legal: '林至' },
  { key: 'co_xc_aero', full_name: '西安星驰宇航科技有限公司', short_name: '星驰宇航', track: ['高端装备与新材料', '航空航天', '商业航天'], founded_at: '2018-12-11', capital: yuan(10000), location: '西安市航天基地', business: '中小型运载火箭与卫星平台', legal: '杜衡' },
  { key: 'co_hf', full_name: '宁波华复新材料有限公司', short_name: '华复新材', track: ['高端装备与新材料', '新材料', '碳纤维复合材料'], founded_at: '2014-07-22', capital: yuan(15000), location: '宁波市北仑区', business: '航空级碳纤维复合材料构件', legal: '罗建平' },
  { key: 'co_sf', full_name: '广州赛福诊断科技有限公司', short_name: '赛福诊断', track: ['生物医药与器械', '医疗器械', 'IVD 体外诊断'], founded_at: '2013-10-30', capital: yuan(8000), location: '广州市黄埔区', business: '化学发光免疫诊断试剂与仪器', legal: '黄钰' },
  { key: 'co_rs', full_name: '深圳锐思微电子有限公司', short_name: '锐思微电子', track: ['半导体与集成电路', '芯片设计', '车规级 MCU'], founded_at: '2015-02-09', capital: yuan(6000), location: '深圳市福田区', business: '车规级 MCU 与 BMS 芯片', legal: '邓峰' },
  { key: 'co_zs', full_name: '北京智数云图科技有限公司', short_name: '智数云图', track: ['企业服务与软件', '数据与安全', '数据治理'], founded_at: '2016-08-19', capital: yuan(3000), location: '北京市海淀区', business: '企业数据治理与主数据平台', legal: '孙哲' },
  { key: 'co_sw', full_name: '上海昇维算力科技有限公司', short_name: '昇维算力', track: ['人工智能', '基础模型与基础设施', '推理优化与算力'], founded_at: '2021-05-27', capital: yuan(4500), location: '上海市浦东新区', business: '推理加速卡与算力调度平台', legal: '顾维' },
  { key: 'co_hj', full_name: '上海幻境科技有限公司', short_name: '幻境科技', track: ['人工智能', 'AI 应用与智能体', '企业级智能体'], founded_at: '2021-10-08', capital: yuan(1500), location: '上海市杨浦区', business: '虚拟空间内容生成', legal: '蒋文' },
  { key: 'co_lh', full_name: '杭州邻好科技有限公司', short_name: '邻好科技', track: ['企业服务与软件', '数据与安全', '数据治理'], founded_at: '2020-02-14', capital: yuan(1000), location: '杭州市余杭区', business: '社区零售数字化', legal: '叶青' },
  { key: 'co_xl', full_name: '成都芯联智感科技有限公司', short_name: '芯联智感', track: ['高端装备与新材料', '航空航天', '无人机'], founded_at: '2021-07-30', capital: yuan(2500), location: '成都市高新区', business: '工业级无人机与飞控系统', legal: '罗宇' },
  { key: 'co_ls', full_name: '上海灵枢机器人有限公司', short_name: '灵枢机器人', track: ['人工智能', '具身智能与机器人', '人形机器人'], founded_at: '2021-07-02', capital: yuan(3000), location: '上海市浦东新区', business: '通用人形机器人与关节模组', legal: '顾承' },
];

// ============================================================ 4. 基金
const FUNDS = [
  {
    key: 'f1', name: '投行创投一期基金', short_name: '一期基金', lifecycle_stage: '投资期',
    committed: yi(500000000), fund_type: '创业投资基金', legal_form: '有限合伙',
    manager_name: '上海投行投资管理有限公司', gp_name: '投行资本管理有限公司',
    establishment_date: '2021-06-18', filing_date: '2021-07-12', filing_code: 'SJZ231', 
    registered_address: '上海市浦东新区世纪大道 100 号', office_address: '上海市浦东新区世纪大道 100 号 32 层',
    investment_period_years: 4, exit_period_years: 4,
    management_fee: '2% / 年', carried_interest: '20%', investment_stage: '成长期',
    focus_tracks: '半导体、智能硬件、企业服务', investment_region: '长三角、珠三角',
    strategy: '聚焦国产替代与智能制造，单笔 3000 万—1.5 亿元，持股 5%—15%，重点布局可量产、有明确客户验证的成长期项目。',
    custodian_name: '招商银行上海分行', fund_lead: '陈立', contact_person: '林静', contact_phone: '021-6888 1001',
    breakdown: [
      { name: '投行资本管理有限公司', type: 'GP', committed: yi(25000000), share: 5, paid: yi(15000000), date: '2021-07-05' },
      { name: '国投创合国家新兴产业创业投资引导基金', type: 'LP', committed: yi(200000000), share: 40, paid: yi(120000000), date: '2021-07-20' },
      { name: '苏州工业园区产业投资基金', type: 'LP', committed: yi(150000000), share: 30, paid: yi(90000000), date: '2021-08-03' },
      { name: '上海国资国企产业升级基金', type: 'LP', committed: yi(100000000), share: 20, paid: yi(60000000), date: '2021-08-18' },
      { name: '前海母基金', type: 'LP', committed: yi(25000000), share: 5, paid: yi(15000000), date: '2021-09-01' },
    ],
    distributions: [{ date: '2025-12-10', amount: yi(45000000), note: '2025 年度预分配（本金 + 收益）' }],
  },
  {
    key: 'f2', name: '投行科创二期基金', short_name: '二期基金', lifecycle_stage: '投资期',
    committed: yi(800000000), fund_type: '创业投资基金', legal_form: '有限合伙',
    manager_name: '上海投行投资管理有限公司', gp_name: '投行资本管理有限公司',
    establishment_date: '2023-03-10', filing_date: '2023-04-06', filing_code: 'SJZ518',
    registered_address: '上海市浦东新区世纪大道 100 号', office_address: '上海市浦东新区世纪大道 100 号 32 层',
    investment_period_years: 5, exit_period_years: 5,
    management_fee: '2% / 年', carried_interest: '20%', investment_stage: '早期至成长期',
    focus_tracks: '人工智能、具身智能、储能', investment_region: '全国',
    strategy: '围绕大模型产业链与具身智能本体，偏好有真实订单与自研壁垒的团队，单笔 2000 万—1 亿元。',
    custodian_name: '招商银行上海分行', fund_lead: '李宏', contact_person: '林静', contact_phone: '021-6888 1002',
    breakdown: [
      { name: '投行资本管理有限公司', type: 'GP', committed: yi(40000000), share: 5, paid: yi(10000000), date: '2023-04-20' },
      { name: '国投创合国家新兴产业创业投资引导基金', type: 'LP', committed: yi(320000000), share: 40, paid: yi(80000000), date: '2023-05-08' },
      { name: '上海国资国企产业升级基金', type: 'LP', committed: yi(240000000), share: 30, paid: yi(60000000), date: '2023-05-22' },
      { name: '恒瑞家族办公室', type: 'LP', committed: yi(120000000), share: 15, paid: yi(30000000), date: '2023-06-05' },
      { name: '清华校友创业基金', type: 'LP', committed: yi(80000000), share: 10, paid: yi(20000000), date: '2023-06-19' },
    ],
    distributions: [],
  },
  {
    key: 'f3', name: '投行医疗健康专项基金', short_name: '医疗基金', lifecycle_stage: '募集期',
    committed: yi(300000000), fund_type: '创业投资基金', legal_form: '有限合伙',
    manager_name: '上海投行投资管理有限公司', gp_name: '投行资本管理有限公司',
    establishment_date: '2025-05-20', filing_date: '2025-06-18', filing_code: 'SJZ902',
    registered_address: '上海市浦东新区世纪大道 100 号', office_address: '上海市浦东新区世纪大道 100 号 32 层',
    investment_period_years: 5, exit_period_years: 5,
    management_fee: '2% / 年', carried_interest: '20%', investment_stage: '成长期',
    focus_tracks: '创新药、医疗器械、IVD', investment_region: '长三角、大湾区',
    strategy: '以临床价值与注册路径为核心判断标准，偏好已进入临床 II 期以后或已拿证的产品型公司。',
    custodian_name: '招商银行上海分行', fund_lead: '陈立', contact_person: '林静', contact_phone: '021-6888 1003',
    breakdown: [
      { name: '投行资本管理有限公司', type: 'GP', committed: yi(15000000), share: 5, paid: yi(6000000), date: '2025-06-10' },
      { name: '国投创合国家新兴产业创业投资引导基金', type: 'LP', committed: yi(120000000), share: 40, paid: yi(50000000), date: '2025-06-24' },
      { name: '恒瑞家族办公室', type: 'LP', committed: yi(105000000), share: 35, paid: yi(40000000), date: '2025-07-08' },
      { name: '宁波市天使投资引导基金', type: 'LP', committed: yi(60000000), share: 20, paid: yi(24000000), date: '2025-07-22' },
    ],
    distributions: [],
  },
  {
    key: 'f4', name: '投行智能硬件基金', short_name: '硬件基金', lifecycle_stage: '退出期',
    committed: yi(200000000), fund_type: '创业投资基金', legal_form: '有限合伙',
    manager_name: '上海投行投资管理有限公司', gp_name: '投行资本管理有限公司',
    establishment_date: '2018-09-05', filing_date: '2018-10-16', filing_code: 'SJZ107',
    registered_address: '上海市浦东新区世纪大道 100 号', office_address: '上海市浦东新区世纪大道 100 号 32 层',
    investment_period_years: 3, exit_period_years: 4,
    management_fee: '2% / 年', carried_interest: '20%', investment_stage: '成长期',
    focus_tracks: '智能硬件、新材料、数据服务', investment_region: '长三角',
    strategy: '已进入退出期，存量项目以回购、老股转让为主，不再新开项目。',
    custodian_name: '招商银行上海分行', fund_lead: '李宏', contact_person: '徐蕾', contact_phone: '021-6888 1004',
    breakdown: [
      { name: '投行资本管理有限公司', type: 'GP', committed: yi(10000000), share: 5, paid: yi(10000000), date: '2018-10-08' },
      { name: '上海国资国企产业升级基金', type: 'LP', committed: yi(80000000), share: 40, paid: yi(80000000), date: '2018-10-22' },
      { name: '前海母基金', type: 'LP', committed: yi(60000000), share: 30, paid: yi(60000000), date: '2018-11-05' },
      { name: '员工跟投平台（投行同心）', type: 'LP', committed: yi(50000000), share: 25, paid: yi(50000000), date: '2018-11-19' },
    ],
    distributions: [{ date: '2024-12-20', amount: yi(60000000), note: '智数云图退出回款分配（本金 + 收益）' }],
  },
];

// ============================================================ 5. 项目
// pipeline: pre(投前) / post(投后) / exit(退出) / dropped(放弃)
const PROJECTS = [
  // 投前 · 储备
  { key: 'p1', company: 'co_zy', fund: 'f2', name: '智源深算 A 轮', pipeline: 'pre', stage: '储备', round: 'A 轮', preMoney: yi(800000000), financing: yi(150000000), entry: '2026-11-20', members: [['wangtao', '项目负责人'], ['wuqian', '分析师'], ['jiangyu', '分析师']], agents: ['research', 'finance'], timeline: { reserve_at: '2026-11-20' } },
  { key: 'p2', company: 'co_lz', fund: 'f2', name: '澜舟智能 天使轮', pipeline: 'pre', stage: '储备', round: '天使轮', preMoney: yi(150000000), financing: yi(30000000), entry: '2026-11-28', members: [['zhoumin', '项目负责人'], ['zhengkai', '分析师']], agents: ['research'], timeline: { reserve_at: '2026-11-28' } },
  { key: 'p3', company: 'co_xc_aero', fund: 'f1', name: '星驰宇航 B 轮', pipeline: 'pre', stage: '储备', round: 'B 轮', preMoney: yi(1200000000), financing: yi(300000000), entry: '2026-12-01', members: [['sunbo', '项目负责人'], ['wuqian', '分析师']], agents: ['research', 'legal'], timeline: { reserve_at: '2026-12-01' } },
  { key: 'p4', company: 'co_xl', fund: 'f2', name: '芯联智感 Pre-A 轮', pipeline: 'pre', stage: '储备', round: 'Pre-A 轮', preMoney: yi(300000000), financing: yi(60000000), entry: '2026-12-04', members: [['wangtao', '项目负责人'], ['jiangyu', '分析师']], agents: ['research'], timeline: { reserve_at: '2026-12-04' } },
  // 投前 · 尽调（立项投票已通过）
  { key: 'p5', company: 'co_ls', fund: 'f2', name: '灵枢机器人 A+ 轮', pipeline: 'pre', stage: '尽调', round: 'A+ 轮', preMoney: yi(600000000), financing: yi(120000000), entry: '2026-10-12', members: [['wangtao', '项目负责人'], ['wuqian', '分析师'], ['zhaolei', '风控经理']], agents: ['research', 'finance', 'legal'], timeline: { reserve_at: '2026-10-12', dd_at: '2026-11-05' }, voted: ['立项投票'] },
  { key: 'p6', company: 'co_jf', fund: 'f1', name: '精锋医疗 D 轮', pipeline: 'pre', stage: '尽调', round: 'D 轮', preMoney: yi(2500000000), financing: yi(300000000), entry: '2026-09-18', members: [['sunbo', '项目负责人'], ['zhengkai', '分析师'], ['zhaolei', '风控经理']], agents: ['research', 'finance'], timeline: { reserve_at: '2026-09-18', dd_at: '2026-10-20' }, voted: ['立项投票'] },
  { key: 'p7', company: 'co_zk', fund: 'f2', name: '中科储能 B 轮', pipeline: 'pre', stage: '尽调', round: 'B 轮', preMoney: yi(900000000), financing: yi(200000000), entry: '2026-10-28', members: [['zhoumin', '项目负责人'], ['wuqian', '分析师']], agents: ['finance'], timeline: { reserve_at: '2026-10-28', dd_at: '2026-11-24' }, voted: ['立项投票'] },
  // 投前 · 协议（立项 + 投决均已通过）
  { key: 'p8', company: 'co_xc', fund: 'f1', name: '曦智芯片 C 轮', pipeline: 'pre', stage: '协议', round: 'C 轮', preMoney: yi(3000000000), financing: yi(600000000), entry: '2026-08-06', members: [['wangtao', '项目负责人'], ['wuqian', '分析师'], ['zhaolei', '风控经理'], ['chenli', '合伙人']], agents: ['research', 'finance', 'legal'], timeline: { reserve_at: '2026-08-06', dd_at: '2026-09-10', agreement_at: '2026-11-18' }, voted: ['立项投票', '投决投票'] },
  { key: 'p9', company: 'co_kn', fund: 'f3', name: '康诺生物 C 轮', pipeline: 'pre', stage: '协议', round: 'C 轮', preMoney: yi(2200000000), financing: yi(400000000), entry: '2026-07-22', members: [['zhoumin', '项目负责人'], ['zhengkai', '分析师'], ['zhaolei', '风控经理'], ['lihong', '合伙人']], agents: ['research', 'finance', 'legal'], timeline: { reserve_at: '2026-07-22', dd_at: '2026-08-30', agreement_at: '2026-11-02' }, voted: ['立项投票', '投决投票'] },
  // 投后
  { key: 'p10', company: 'co_nw', fund: 'f1', name: '纳微材料 B 轮', pipeline: 'post', stage: '投后', round: 'B 轮', preMoney: yi(1500000000), financing: yi(300000000), firstInvest: '2022-04-12', amount: yi(60000000), price: 12.5, shares: 480, latest: 18.4, members: [['sunbo', '项目负责人'], ['wuqian', '分析师']], agents: ['research'], timeline: { reserve_at: '2021-12-20', dd_at: '2022-02-15', agreement_at: '2022-03-20', post_at: '2022-04-12' } },
  { key: 'p11', company: 'co_yn', fund: 'f1', name: '曜能光伏 A 轮', pipeline: 'post', stage: '投后', round: 'A 轮', preMoney: yi(600000000), financing: yi(150000000), firstInvest: '2023-02-20', amount: yi(45000000), price: 9, shares: 500, latest: 7.2, members: [['zhoumin', '项目负责人'], ['zhengkai', '分析师']], agents: ['finance'], timeline: { reserve_at: '2022-09-12', dd_at: '2022-12-08', agreement_at: '2023-01-20', post_at: '2023-02-20' } },
  { key: 'p12', company: 'co_zysoft', fund: 'f1', name: '铸远软件 A 轮', pipeline: 'post', stage: '投后', round: 'A 轮', preMoney: yi(700000000), financing: yi(100000000), firstInvest: '2022-08-30', amount: yi(35000000), price: 14, shares: 250, latest: 22, members: [['wangtao', '项目负责人'], ['wuqian', '分析师']], agents: ['research', 'finance'], timeline: { reserve_at: '2022-04-06', dd_at: '2022-06-22', agreement_at: '2022-08-05', post_at: '2022-08-30' } },
  { key: 'p13', company: 'co_sa', fund: 'f1', name: '数安智联 Pre-A 轮', pipeline: 'post', stage: '投后', round: 'Pre-A 轮', preMoney: yi(400000000), financing: yi(60000000), firstInvest: '2023-06-15', amount: yi(25000000), price: 6.25, shares: 400, latest: 11, members: [['sunbo', '项目负责人'], ['jiangyu', '分析师']], agents: ['research'], timeline: { reserve_at: '2023-02-14', dd_at: '2023-04-20', agreement_at: '2023-05-30', post_at: '2023-06-15' } },
  { key: 'p14', company: 'co_sw', fund: 'f2', name: '昇维算力 A 轮', pipeline: 'post', stage: '投后', round: 'A 轮', preMoney: yi(1000000000), financing: yi(200000000), firstInvest: '2024-05-18', amount: yi(40000000), price: 20, shares: 200, latest: 28, members: [['wangtao', '项目负责人'], ['zhengkai', '分析师']], agents: ['research', 'finance'], timeline: { reserve_at: '2023-12-11', dd_at: '2024-02-28', agreement_at: '2024-04-22', post_at: '2024-05-18' } },
  { key: 'p15', company: 'co_sf', fund: 'f3', name: '赛福诊断 B 轮', pipeline: 'post', stage: '投后', round: 'B 轮', preMoney: yi(1600000000), financing: yi(300000000), firstInvest: '2025-08-22', amount: yi(40000000), price: 20, shares: 200, latest: 26, members: [['zhoumin', '项目负责人'], ['wuqian', '分析师']], agents: ['finance'], timeline: { reserve_at: '2025-02-18', dd_at: '2025-04-30', agreement_at: '2025-07-15', post_at: '2025-08-22' } },
  { key: 'p16', company: 'co_hf', fund: 'f4', name: '华复新材 C 轮', pipeline: 'post', stage: '投后', round: 'C 轮', preMoney: yi(3000000000), financing: yi(500000000), firstInvest: '2019-06-12', amount: yi(100000000), price: 25, shares: 400, latest: 32, members: [['sunbo', '项目负责人'], ['zhaolei', '风控经理']], agents: ['finance'], timeline: { reserve_at: '2019-01-15', dd_at: '2019-03-22', agreement_at: '2019-05-10', post_at: '2019-06-12' } },
  // 退出
  { key: 'p17', company: 'co_rs', fund: 'f1', name: '锐思微电子 B 轮', pipeline: 'exit', stage: '退出', round: 'B 轮', preMoney: yi(800000000), firstInvest: '2021-11-08', amount: yi(30000000), price: 15, shares: 200, latest: 24, exitDate: '2024-09-30', exitReason: '触发回购条款，原股东按年化 8% 回购全部股份', members: [['sunbo', '项目负责人'], ['zhaolei', '风控经理']], agents: ['legal'], timeline: { reserve_at: '2021-06-08', post_at: '2021-11-08', exit_at: '2024-09-30' } },
  { key: 'p18', company: 'co_zs', fund: 'f4', name: '智数云图 A 轮', pipeline: 'exit', stage: '退出', round: 'A 轮', preMoney: yi(300000000), firstInvest: '2019-03-20', amount: yi(20000000), price: 10, shares: 200, latest: 8, exitDate: '2023-06-20', exitReason: '老股转让给产业方，估值回调后退出', members: [['zhoumin', '项目负责人'], ['chenli', '合伙人']], agents: ['legal'], timeline: { reserve_at: '2018-11-12', post_at: '2019-03-20', exit_at: '2023-06-20' } },
  // 放弃
  { key: 'p19', company: 'co_hj', fund: 'f2', name: '幻境科技 天使轮', pipeline: 'dropped', stage: '放弃', round: '天使轮', preMoney: yi(200000000), entry: '2026-09-05', dropDate: '2026-11-02', dropReason: '商业化路径不清晰，客户集中于单一展馆场景，无法验证规模化复制能力', members: [['zhoumin', '项目负责人'], ['zhengkai', '分析师']], agents: ['research'], timeline: { reserve_at: '2026-09-05' } },
  { key: 'p20', company: 'co_lh', fund: 'f2', name: '邻好科技 A 轮', pipeline: 'dropped', stage: '放弃', round: 'A 轮', preMoney: yi(400000000), entry: '2026-08-14', dropDate: '2026-10-15', dropReason: '社区零售赛道整体收缩，头部平台补贴退坡后单店模型转负', members: [['wangtao', '项目负责人'], ['jiangyu', '分析师']], agents: ['research'], timeline: { reserve_at: '2026-08-14' } },
];

// 交易记录（金额：投资为负，退出为正）
const TRANSACTIONS = [
  { fund: 'f1', project: 'p10', type: '原始股', amount: -60000000, price: 12.5, shares: 480, date: '2022-04-12', note: 'B 轮领投，占股 8%' },
  { fund: 'f1', project: 'p11', type: '增资', amount: -45000000, price: 9, shares: 500, date: '2023-02-20', note: 'A 轮跟投' },
  { fund: 'f1', project: 'p12', type: '原始股', amount: -35000000, price: 14, shares: 250, date: '2022-08-30', note: 'A 轮独家投资' },
  { fund: 'f1', project: 'p13', type: '增资', amount: -25000000, price: 6.25, shares: 400, date: '2023-06-15', note: 'Pre-A 轮领投' },
  { fund: 'f1', project: 'p17', type: '原始股', amount: -30000000, price: 15, shares: 200, date: '2021-11-08', note: 'B 轮跟投' },
  { fund: 'f1', project: 'p17', type: '回购', amount: 48000000, price: 24, shares: 200, date: '2024-09-30', note: '原股东全额回购' },
  { fund: 'f1', project: 'p10', type: '转让老股', amount: 18400000, price: 18.4, shares: 100, date: '2025-09-12', note: '部分退出，转让 100 万股' },
  { fund: 'f2', project: 'p14', type: '增资', amount: -40000000, price: 20, shares: 200, date: '2024-05-18', note: 'A 轮领投' },
  { fund: 'f3', project: 'p15', type: '增资', amount: -40000000, price: 20, shares: 200, date: '2025-08-22', note: 'B 轮跟投' },
  { fund: 'f4', project: 'p16', type: '受让老股', amount: -100000000, price: 25, shares: 400, date: '2019-06-12', note: '受让老股东部分股份' },
  { fund: 'f4', project: 'p18', type: '原始股', amount: -20000000, price: 10, shares: 200, date: '2019-03-20', note: 'A 轮投资' },
  { fund: 'f4', project: 'p18', type: '转让老股', amount: 16000000, price: 8, shares: 200, date: '2023-06-20', note: '全部转让给产业方' },
];

// ============================================================ 主流程
async function main() {
  console.log('连接数据库…');
  await sql`SELECT 1`;

  // 保留原 admin 账号（含原密码哈希），避免重置演示数据时把超管密码改掉
  const [prevAdmin] = await sql`SELECT * FROM oa_users WHERE username = 'admin' LIMIT 1`;
  if (RESET) await resetAll(prevAdmin);

  // ---------- 账号
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const adminHash = (prevAdmin && prevAdmin.password_hash) || hash;
  if (prevAdmin && prevAdmin.id) ADMIN.id = prevAdmin.id;
  await ins('oa_users', {
    id: ADMIN.id, username: ADMIN.username, password_hash: adminHash, full_name: ADMIN.full_name,
    role: ADMIN.role, department: ADMIN.department, email: ADMIN.email, phone: ADMIN.phone,
    hire_date: ADMIN.hire_date, status: 'active', last_login_at: iso(now), last_login_ip: '127.0.0.1',
    last_login_city: '上海', assistant_quota_bytes: 1073741824,
  });
  const U = { admin: ADMIN };
  for (const u of USERS) {
    const row = await ins('oa_users', {
      id: uuid(), username: u.username, password_hash: hash, full_name: u.full_name, role: u.role,
      department: u.department, phone: u.phone, email: u.email, hire_date: u.hire_date, status: 'active',
      last_login_at: iso(new Date(now.getTime() - Math.random() * 3 * 86400000)),
      last_login_ip: '10.20.3.' + (10 + USERS.indexOf(u)),
      last_login_city: u.city || '上海', assistant_quota_bytes: 1073741824,
    });
    U[u.key] = row;
  }
  // 直属上级
  for (const u of USERS) {
    if (!u.sup) continue;
    await sql`UPDATE oa_users SET supervisor_id = ${U[u.sup].id} WHERE id = ${U[u.key].id}`;
  }

  // ---------- 用户组
  const G = {};
  for (const g of GROUPS) {
    const row = await ins('user_groups', { id: uuid(), name: g.name, notes: g.notes });
    G[g.key] = row;
    for (const key of GROUP_MEMBERS[g.key]) {
      await ins('user_group_members', { group_id: row.id, user_id: U[key].id });
    }
  }

  // ---------- 赛道
  const T = { byPath: new Map() };
  for (const [i, l1] of TRACK_TREE.entries()) {
    const r1 = await ins('industry_tracks', { id: uuid(), level: 1, parent_id: null, name: l1.name, sort: i + 1 });
    T.byPath.set(l1.name, r1);
    for (const [j, l2] of (l1.children || []).entries()) {
      const r2 = await ins('industry_tracks', { id: uuid(), level: 2, parent_id: r1.id, name: l2.name, sort: j + 1 });
      T.byPath.set(`${l1.name}/${l2.name}`, r2);
      for (const [k, l3] of (l2.children || []).entries()) {
        const r3 = await ins('industry_tracks', { id: uuid(), level: 3, parent_id: r2.id, name: l3.name, sort: k + 1 });
        T.byPath.set(`${l1.name}/${l2.name}/${l3.name}`, r3);
      }
    }
  }

  // ---------- 公司
  const C = {};
  for (const co of COMPANIES) {
    const path = [co.track[0], co.track[1], co.track[2]];
    const t1 = T.byPath.get(path[0]);
    const t2 = T.byPath.get(`${path[0]}/${path[1]}`);
    const t3 = T.byPath.get(`${path[0]}/${path[1]}/${path[2]}`);
    C[co.key] = await ins('companies', {
      id: uuid(), full_name: co.full_name, short_name: co.short_name,
      track_l1: t1 ? t1.id : null, track_l2: t2 ? t2.id : null, track_l3: t3 ? t3.id : null,
      founded_at: co.founded_at, registered_capital: co.capital, paid_in_capital: co.capital,
      location: co.location, main_business: co.business, legal_representative: co.legal,
      company_type: '有限责任公司', registration_status: '存续',
      credit_code: '91' + String(310000 + COMPANIES.indexOf(co)) + 'MA1FL' + String(1000 + COMPANIES.indexOf(co)),
      registered_address: co.location, business_scope: co.business, registration_authority: '市场监督管理局',
      approved_at: co.founded_at,
    });
  }

  // ---------- 基金
  const F = {};
  for (const f of FUNDS) {
    const committee = [
      { user_id: U.chenli.id, full_name: '陈立', role: '合伙人' },
      { user_id: U.lihong.id, full_name: '李宏', role: '合伙人' },
      { user_id: U.zhaolei.id, full_name: '赵磊', role: '风控经理' },
    ];
    F[f.key] = await ins('funds', {
      id: uuid(), name: f.name, short_name: f.short_name, status: 'active',
      fund_type: f.fund_type, legal_form: f.legal_form, currency: 'CNY',
      manager_name: f.manager_name, manager_reg_no: 'P1067' + String(100 + FUNDS.indexOf(f)),
      gp_name: f.gp_name, establishment_date: f.establishment_date, filing_date: f.filing_date,
      filing_code: f.filing_code, lifecycle_stage: f.lifecycle_stage, registered_address: f.registered_address,
      office_address: f.office_address, committed_size: f.committed, investment_period_years: f.investment_period_years,
      exit_period_years: f.exit_period_years, management_fee: f.management_fee, carried_interest: f.carried_interest,
      management_fee_rate: 2, management_fee_mode: 'annual', carried_interest_rate: 20, hurdle_rate: 8,
      investment_stage: f.investment_stage, focus_tracks: f.focus_tracks, investment_region: f.investment_region,
      strategy: f.strategy, custodian_name: f.custodian_name, fund_lead: f.fund_lead,
      contact_person: f.contact_person, contact_phone: f.contact_phone,
      committee: J(committee), investors: J(f.breakdown.map((b) => ({
        name: b.name, type: b.type, committed_amount: b.committed, share: b.share, paid_in_amount: b.paid,
      }))),
    });

    // 投资人主体 + 持仓 + 现金流
    for (const b of f.breakdown) {
      let inv = (await sql`SELECT * FROM investors WHERE name = ${b.name} LIMIT 1`)[0];
      if (!inv) {
        inv = await ins('investors', {
          id: uuid(), name: b.name, investor_type: b.type === 'GP' ? '产业资本' : '政府引导基金',
          contact_name: b.type === 'GP' ? '陈立' : '机构投资部', region: b.type === 'GP' ? '上海' : '北京',
          status: 'active', notes: b.type === 'GP' ? '基金管理人（GP）' : 'LP 出资人',
        });
      }
      await ins('fund_investor_positions', {
        fund_id: F[f.key].id, investor_id: inv.id, role: b.type, committed_amount: b.committed, share: b.share, status: 'active',
      });
      await ins('investor_cashflows', {
        investor_id: inv.id, fund_id: F[f.key].id, flow_type: 'contribution', amount: b.paid,
        trade_date: b.date, note: '首期实缴出资', distribution_type: null,
      });
    }
    for (const d of f.distributions) {
      const lp = (await sql`SELECT id FROM investors WHERE name = ${f.breakdown[1].name}`)[0];
      await ins('investor_cashflows', {
        investor_id: lp.id, fund_id: F[f.key].id, flow_type: 'distribution', amount: d.amount,
        trade_date: d.date, note: d.note, distribution_type: '本金与收益',
      });
    }
  }

  // ---------- 项目
  const P = {};
  for (const p of PROJECTS) {
    const co = C[p.company];
    if (!co) throw new Error(`公司不存在：${p.company}`);
    const amount = p.amount || null;
    const shares = p.shares || null;
    const price = p.price || null;
    const latest = p.latest || null;
    const moic = amount && latest && shares ? (shares * 10000 * latest) / amount : null;
    const row = await ins('projects', {
      id: uuid(), company_id: co.id, name: p.name, fund_id: F[p.fund].id,
      track_l1: co.track_l1, track_l2: co.track_l2, track_l3: co.track_l3,
      pipeline: p.pipeline, stage: p.stage, round: p.round,
      pre_money_valuation: p.preMoney || null, financing_amount: p.financing || null,
      first_invest_date: p.firstInvest || null, invested_amount: amount,
      avg_cost: price, latest_price: latest, total_shares: shares,
      moic: moic ? Math.round(moic * 10000) / 10000 : null,
      irr: moic ? Math.round((Math.pow(moic, 1 / 3) - 1) * 10000) / 100 : null,
      entry_at: p.firstInvest || p.entry || null,
      entry_by: U[p.key === 'p13' || p.key === 'p4' ? 'wangtao' : 'sunbo'].id,
      dropped_at: p.dropDate || null, drop_reason: p.dropReason || null,
      exited_at: p.exitDate || null, exit_reason: p.exitReason || null,
      stage_timeline: J(p.timeline || {}),
      last_active_at: iso(new Date(now.getTime() - Math.random() * 5 * 86400000)),
    });
    P[p.key] = row;

    for (const [key, role] of p.members || []) {
      await ins('project_members', { id: uuid(), project_id: row.id, user_id: U[key].id, role });
    }
    for (const key of p.agents || []) {
      const nameMap = { kb: '知识库管理 Agent', research: '投研分析 Agent', finance: '财务尽调 Agent', legal: '法务合规 Agent' };
      await ins('project_agents', {
        id: uuid(), project_id: row.id, agent_key: key, name: nameMap[key], role: '协同智能体',
        color: { kb: '#2f7cf6', research: '#7c5cff', finance: '#16a085', legal: '#e08c2b' }[key], avatar: '',
      });
    }
    // 项目附件
    const cats = p.pipeline === 'pre' ? ['BP', '访谈纪要'] : ['BP', '立项报告', '投资建议书', '尽调报告'];
    for (const cat of cats) {
      await ins('project_attachments', {
        id: uuid(), project_id: row.id, category: cat,
        file_name: `${co.short_name}-${cat}.pdf`, file_url: `/uploads/demo/${p.key}-${encodeURIComponent(cat)}.pdf`,
        file_size: 400000 + Math.round(Math.random() * 3000000), uploaded_by: row.entry_by,
      });
    }
    // 资源池
    await ins('project_resources', {
      id: uuid(), project_id: row.id, layer: 'project', title: `${co.short_name} BP 与财务模型`,
      file_name: `${co.short_name}-BP-v2.pdf`, file_url: `/uploads/demo/${p.key}-bp.pdf`, file_size: 2400000,
      status: 'approved', uploaded_by: row.entry_by, uploaded_by_name: '系统演示数据', note: '演示用资源',
    });
    if (p.stage === '投后' || p.stage === '退出') {
      await ins('project_resources', {
        id: uuid(), project_id: row.id, layer: 'artifact', title: `${co.short_name} 投后月度跟踪表`,
        file_name: `${co.short_name}-投后跟踪-2026Q4.xlsx`, file_url: `/uploads/demo/${p.key}-track.xlsx`,
        file_size: 120000, status: 'approved', uploaded_by: U.wuqian.id, uploaded_by_name: '吴倩', note: '演示用资源',
      });
    }
  }

  // ---------- 交易记录
  const TX = [];
  for (const t of TRANSACTIONS) {
    const row = await ins('fund_transactions', {
      id: uuid(), fund_id: F[t.fund].id, project_id: P[t.project].id, trade_type: t.type,
      amount: t.amount, transaction_price: t.price, shares: t.shares, trade_date: t.date,
      note: t.note, created_by: U.xulei.id, updated_by: U.xulei.id,
    });
    TX.push({ ...t, row });
  }
  // 一笔待审批的估值修订（PIPE-11 演示）
  const txChange = TX.find((t) => t.project === 'p11' && t.type === '增资');
  await ins('fund_transaction_requests', {
    id: uuid(), transaction_id: txChange.row.id, action: 'update',
    payload: J({ amount: -45000000, transaction_price: 8.6, shares: 500, trade_date: '2023-02-20', note: '按最新 SPA 修订交易价格（待审批）' }),
    status: 'pending', user_id: U.wangtao.id, remark: 'SPA 补充协议调整每股价格',
  });

  // ---------- 投票（项目阶段链路）
  const VOTE_TYPES = ['立项投票', '投决投票', '退出投票'];
  const projectVotes = [];
  for (const p of PROJECTS) {
    if (!p.voted) continue;
    for (const vt of p.voted) {
      const vote = await ins('project_votes', {
        id: uuid(), project_id: P[p.key].id, vote_type: vt,
        title: `${p.name} · ${vt}`, status: 'passed',
        result_remark: '投委会 3 票赞成、0 票反对，审议通过',
        created_by: U.chenli.id, decided_at: iso(new Date(now.getTime() - 20 * 86400000)),
        fund_id: F[p.fund].id, investment_amount: p.financing || null,
        pre_money_valuation: p.preMoney || null,
      });
      projectVotes.push(vote);
      const voters = [
        { u: U.chenli, role: '合伙人', d: 'agree' },
        { u: U.lihong, role: '合伙人', d: 'agree' },
        { u: U.zhaolei, role: '风控经理', d: 'agree' },
      ];
      for (const [i, v] of voters.entries()) {
        await ins('project_vote_members', {
          vote_id: vote.id, user_id: v.u.id, full_name: v.u.full_name, role: v.role,
          sort_order: i + 1, decision: v.d, voted_at: iso(new Date(now.getTime() - (21 - i) * 86400000)),
        });
      }
    }
  }
  // 一条进行中的立项投票（演示"待我投票"）
  const pendingVote = await ins('project_votes', {
    id: uuid(), project_id: P.p4.id, vote_type: '立项投票', title: '芯联智感 Pre-A 轮 · 立项投票',
    status: 'pending', created_by: U.wangtao.id, fund_id: F.f2.id,
    investment_amount: yi(60000000), pre_money_valuation: yi(300000000),
  });
  for (const [i, v] of [{ u: U.chenli, r: '合伙人' }, { u: U.lihong, r: '合伙人' }, { u: U.zhaolei, r: '风控经理' }].entries()) {
    await ins('project_vote_members', {
      vote_id: pendingVote.id, user_id: v.u.id, full_name: v.u.full_name, role: v.r,
      sort_order: i + 1, decision: i === 1 ? 'agree' : null, voted_at: i === 1 ? iso(now) : null,
    });
  }
  // 历史投票台账
  for (const [i, p] of [P.p10, P.p12, P.p14, P.p16].entries()) {
    await ins('investment_initiation_votes', {
      id: uuid(), project_name: p.name, round: p.round, valuation: p.pre_money_valuation,
      investment_amount: yi(3000 + i * 1000), vote_date: '2024-0' + (i + 3) + '-12',
      agree_voters: J([{ name: '陈立', role: '合伙人' }, { name: '李宏', role: '合伙人' }]),
      oppose_voters: J([]), abstain_voters: J([{ name: '赵磊', role: '风控经理' }]), linked_approval_flow_ids: '',
    });
  }
  await ins('investment_exit_votes', {
    id: uuid(), project_name: P.p17.name, valuation: yi(800000000), shares_to_sell: 200,
    vote_date: '2024-08-20', agree_voters: J([{ name: '陈立' }, { name: '李宏' }, { name: '赵磊' }]),
    oppose_voters: J([]), abstain_voters: J([]), linked_approval_flow_ids: '',
  });

  // ---------- 周会 + 周报
  const weekStart = '2026-12-07';
  const meeting = await ins('weekly_meetings', {
    id: uuid(), week_start: weekStart, start_time: iso('2026-12-07T09:00:00+08:00'),
    end_time: iso('2026-12-07T12:00:00+08:00'), location: '上海总部 32F 大会议室 / 腾讯会议',
    note: '本周议程：4 个预沟通、2 个立项、1 个投决、投后复盘', status: 'scheduled', reminder_minutes: 15,
  });
  const REPORTS = [
    { user: 'wangtao', category: 'pre_invest', title: '智源深算 A 轮：完成首次访谈与管理层沟通', last: '完成 2 位创始团队访谈，梳理算力成本结构与客户结构；核对 2026 年 1—11 月收入确认口径。', next: '本周出一版预沟通材料，安排技术尽调第三方。', auto: 'intake', project: 'p1' },
    { user: 'wangtao', category: 'post_invest', title: '铸远软件：Q3 收入超预算 12%，估值上调', last: 'Q3 收入 4,180 万元，同比增长 47%；新增两家汽车客户。最新每股价格由 18 元上调至 22 元。', next: '安排与创始团队讨论下一轮融资节奏与老股转让窗口。', project: 'p12' },
    { user: 'zhoumin', category: 'pre_invest', title: '康诺生物 C 轮：投决已通过，协议条款谈判中', last: '投决会 3 票通过；反稀释与优先清算条款已完成两轮谈判，回购触发条件仍在争取。', next: '本周完成 SPA 定稿，同步法务做合规复核。', project: 'p9' },
    { user: 'sunbo', category: 'pre_invest', title: '曦智芯片 C 轮：协议阶段，等待工商变更', last: '增资协议已双方签署，等待标的完成股东会决议与工商变更登记。', next: '跟进交割条件，确认出资时点与基金账上资金安排。', project: 'p8' },
    { user: 'wuqian', category: 'general', title: '大模型赛道月度跟踪：推理侧成本下降 40%', last: '完成 12 家大模型公司月度跟踪，推理成本同比下降约 40%，价格战向应用层传导。', next: '输出一页纸赛道结论，供周会讨论是否调整 AI 方向配置。' },
    { user: 'linjing', category: 'general', title: '二期基金 LP 季度报告已发出', last: '二期基金 Q3 季报已发送 5 家 LP，无异常问询；净值较上季 +6.2%。', next: '整理 LP 反馈，更新投资人关系台账。' },
    { user: 'zhaolei', category: 'general', title: '风控：完成 3 个项目投后合规抽查', last: '抽查纳微材料、曜能光伏、数安智联三家的工商、诉讼与知识产权状态，未发现重大风险。', next: '对曜能光伏估值回调做专项说明，提交投委会。' },
  ];
  for (const [i, r] of REPORTS.entries()) {
    await ins('weekly_reports', {
      id: uuid(), user_id: U[r.user].id, meeting_id: meeting.id, week_start: weekStart,
      category: r.category, project_id: r.project ? P[r.project].id : null, fund_id: null,
      title: r.title, content: `${r.last}\n\n下周计划：${r.next}`, last_week_work: r.last, next_week_plan: r.next,
      mentions: J([]), auto_kind: r.auto || null, sort_order: i + 1,
      submitted_at: iso('2026-12-06T18:20:00+08:00'),
    });
  }

  // ---------- 审批流（7 类 + 交易变更）
  const FLOWS = [
    {
      key: 'fl_makeup', business_type: 'makeup', name: '补卡审批（全员）', group: 'g_all',
      description: '忘记打卡后发起，直属上级确认后由行政人事核验。',
      fields: [
        { key: 'punch_date', label: '补卡日期', type: 'date', required: true },
        { key: 'punch_type', label: '补卡类型', type: 'select', required: true, options: [{ value: 'check_in', label: '上班' }, { value: 'check_out', label: '下班' }] },
        { key: 'reason', label: '补卡事由', type: 'textarea', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true },
        { step_name: '行政人事核验', approver_role: 'hr_admin', requires_remark: false },
      ],
    },
    {
      key: 'fl_leave', business_type: 'leave', name: '请假审批（年假/育儿假/事假）', group: 'g_all',
      description: '年假、育儿假、事假统一走此流程，额度自动扣减。',
      fields: [
        { key: 'leave_type', label: '假期类型', type: 'select', required: true, options: [{ value: 'annual', label: '年假' }, { value: 'childcare', label: '育儿假' }, { value: 'personal', label: '事假' }] },
        { key: 'date_range', label: '请假时间', type: 'date_range_halfday', required: true },
        { key: 'reason', label: '请假事由', type: 'textarea', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true },
        { step_name: '行政人事', approver_role: 'hr_admin', requires_remark: false },
      ],
    },
    {
      key: 'fl_proof', business_type: 'leave_proof', name: '病假/婚丧产假审批（需证明）', group: 'g_all',
      description: '病假、婚假、产假、丧假需上传证明材料，行政核验后生效。',
      fields: [
        { key: 'leave_type', label: '假期类型', type: 'select', required: true, options: [{ value: 'sick', label: '病假' }, { value: 'marriage', label: '婚假' }, { value: 'maternity', label: '产假' }, { value: 'bereavement', label: '丧假' }] },
        { key: 'date_range', label: '请假时间', type: 'date_range_halfday', required: true },
        { key: 'proof', label: '证明材料', type: 'attachment', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true },
        { step_name: '行政核验材料', approver_role: 'hr_admin', requires_attachment: true, requires_remark: true },
      ],
    },
    {
      key: 'fl_outside', business_type: 'outside', name: '外出/居家办公审批', group: 'g_all',
      description: '外出或居家办公覆盖打卡时段后免除打卡义务。',
      fields: [
        { key: 'mode', label: '类型', type: 'select', required: true, options: [{ value: 'outside', label: '外出' }, { value: 'home', label: '居家办公' }] },
        { key: 'date_range', label: '起止时间', type: 'date_range_halfday', required: true },
        { key: 'reason', label: '事由', type: 'textarea', required: true },
      ],
      steps: [{ step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true }],
    },
    {
      key: 'fl_trip', business_type: 'business_trip', name: '出差申请', group: 'g_all',
      description: '出差期间免打卡，报销须关联出差单。',
      fields: [
        { key: 'date_range', label: '出差时间', type: 'date_range_halfday', required: true },
        { key: 'destination', label: '目的地', type: 'region', required: true },
        { key: 'reason', label: '出差事由', type: 'textarea', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true },
        { step_name: '行政人事', approver_role: 'hr_admin' },
      ],
    },
    {
      key: 'fl_expense_travel', business_type: 'expense', business_subtype: 'travel', name: '差旅报销', group: 'g_all',
      description: '须关联出差单与行程发票，最终上级审批后财务复核。',
      fields: [
        { key: 'business_trip', label: '关联出差单', type: 'text', required: true },
        { key: 'amount', label: '报销金额', type: 'number', required: true },
        { key: 'attachments', label: '发票附件', type: 'attachment', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor', requires_remark: true },
        { step_name: '行政人事', approver_role: 'hr_admin' },
        { step_name: '财务出纳复核', approver_role: 'finance_cashier', requires_remark: true },
      ],
    },
    {
      key: 'fl_expense_general', business_type: 'expense', business_subtype: 'general', name: '一般报销', group: 'g_all',
      description: '非差旅类费用报销，走直属上级 → 财务。',
      fields: [
        { key: 'amount', label: '报销金额', type: 'number', required: true },
        { key: 'attachments', label: '发票附件', type: 'attachment', required: true },
      ],
      steps: [
        { step_name: '直属上级', approver_role: 'direct_supervisor' },
        { step_name: '财务出纳复核', approver_role: 'finance_cashier', requires_remark: true },
      ],
    },
    {
      key: 'fl_seal', business_type: 'seal', name: '用印审批（合同章/公章）', group: 'g_all',
      description: '所有用印流程共用一张表，以 flow_id + form_data 区分。',
      fields: [
        { key: 'seal_type', label: '用印类型', type: 'select', required: true, options: [{ value: '公章', label: '公章' }, { value: '合同章', label: '合同专用章' }, { value: '财务章', label: '财务专用章' }] },
        { key: 'copies', label: '用印份数', type: 'number', required: true },
        { key: 'material', label: '用印材料说明', type: 'textarea', required: true },
      ],
      steps: [
        { step_name: '风控合规', approver_role: 'risk_manager', requires_remark: true },
        { step_name: '合伙人', approver_role: 'partner', requires_remark: true },
      ],
    },
    {
      key: 'fl_general', business_type: 'general_approval', name: '通用审批', group: 'g_all',
      description: '任意自定义表单，走直属上级。',
      fields: [{ key: 'matter', label: '事项说明', type: 'textarea', required: true }],
      steps: [{ step_name: '直属上级', approver_role: 'direct_supervisor' }],
    },
    {
      key: 'fl_tx_change', business_type: 'fund_transaction_change', name: '基金交易变更审批', group: 'g_ic',
      description: '交易记录的修改/删除需合伙人发起，财务出纳确认后生效。',
      fields: [{ key: 'change', label: '变更内容', type: 'textarea', required: true }],
      steps: [{ step_name: '财务出纳确认', approver_role: 'finance_cashier', requires_remark: true }],
    },
  ];
  const FL = {};
  for (const f of FLOWS) {
    FL[f.key] = await ins('approval_flows', {
      id: uuid(), business_type: f.business_type, business_subtype: f.business_subtype || null,
      name: f.name, status: 'active', description: f.description, condition_desc: f.description,
      user_group_id: G[f.group].id, allow_agent_start: false, start_requires_attachment: false,
      form_fields: J(f.fields), link_config: J({}), step_config: J(f.steps.map((s, i) => ({ ...s, step_order: i + 1 }))),
    });
  }

  // ---------- 假期类型 + 额度
  const LEAVE_TYPES = [
    { name: '年假', code: 'annual', unit: 'day', default_days: 10, requires_proof: false, manual_quota: false, sort: 1 },
    { name: '育儿假', code: 'childcare', unit: 'day', default_days: 10, requires_proof: false, manual_quota: true, sort: 2 },
    { name: '病假', code: 'sick', unit: 'day', default_days: 0, requires_proof: true, manual_quota: false, sort: 3 },
    { name: '事假', code: 'personal', unit: 'day', default_days: 0, requires_proof: false, manual_quota: false, sort: 4 },
    { name: '婚假', code: 'marriage', unit: 'day', default_days: 0, requires_proof: true, manual_quota: false, sort: 5 },
    { name: '产假', code: 'maternity', unit: 'day', default_days: 0, requires_proof: true, manual_quota: false, sort: 6 },
    { name: '丧假', code: 'bereavement', unit: 'day', default_days: 0, requires_proof: true, manual_quota: false, sort: 7 },
  ];
  const LT = {};
  for (const t of LEAVE_TYPES) {
    LT[t.code] = await ins('leave_types', {
      id: uuid(), name: t.name, code: t.code, unit: t.unit, default_days: t.default_days,
      requires_attachment: t.requires_proof, requires_proof: t.requires_proof, manual_quota: t.manual_quota, sort_order: t.sort,
    });
  }
  for (const u of USERS) {
    for (const code of ['annual', 'childcare']) {
      const carry = code === 'annual' ? (u.key === 'wangtao' ? 3 : 2) : 0;
      const total = code === 'annual' ? 10 : (u.key === 'lihong' ? 10 : 0);
      const used = code === 'annual' ? 2 : 0;
      await ins('leave_quota_rules', {
        id: uuid(), user_id: U[u.key].id, leave_type_id: LT[code].id, reset_month: 12,
        grant_month: 1, grant_day: 1, annual_days: total, carry_days: carry, current_days: Math.max(0, total - used),
        last_grant_date: '2026-01-01', last_reset_date: '2026-01-01', pending_reset_days: 0,
        current_year_days: total, next_year: 2027, next_year_days: total, created_by: U.hewen.id,
      });
      await ins('leave_allocations', {
        user_id: U[u.key].id, leave_type_id: LT[code].id, year: 2026, days: total, updated_by: U.hewen.id,
      });
    }
  }

  // ---------- 业务单据
  const leaveRows = [
    { user: 'wangtao', type: 'annual', start: '2026-12-15', end: '2026-12-17', days: 3, reason: '家庭出行', status: 'pending', period: ['am', 'pm'] },
    { user: 'wuqian', type: 'personal', start: '2026-12-09', end: '2026-12-09', days: 0.5, reason: '个人事务（下午半天）', status: 'pending', period: ['pm', 'pm'], approver: 'wangtao' },
    { user: 'sunbo', type: 'annual', start: '2026-11-24', end: '2026-11-25', days: 2, reason: '年假休息', status: 'approved', period: ['am', 'pm'], approver: 'chenli' },
    { user: 'zhengkai', type: 'sick', start: '2026-11-18', end: '2026-11-18', days: 1, reason: '感冒发热，已附门诊病历', status: 'approved', period: ['am', 'pm'], approver: 'zhoumin' },
    { user: 'jiangyu', type: 'personal', start: '2026-12-03', end: '2026-12-03', days: 1, reason: '校内答辩', status: 'rejected', period: ['am', 'pm'], approver: 'sunbo', remark: '周内有投决材料整理任务，建议改期' },
  ];
  for (const l of leaveRows) {
    const row = await ins('leave_requests', {
      id: uuid(), user_id: U[l.user].id, leave_type_id: LT[l.type].id, start_date: l.start, end_date: l.end,
      days: l.days, reason: l.reason, status: l.status, period_start: l.period[0], period_end: l.period[1],
      approver_id: l.approver ? U[l.approver].id : null, approval_remark: l.remark || null,
      approved_at: l.status === 'pending' ? null : iso('2026-11-19T10:00:00+08:00'),
      flow_id: l.status === 'pending' ? FL.fl_leave.id : null,
      form_data: J({ leave_type: l.type, reason: l.reason }), form_fields: J([]),
    });
    if (l.status === 'pending') {
      await ins('approval_records', {
        id: uuid(), business_type: 'leave', business_id: row.id, step_order: 1, approver_id: U[l.approver || 'chenli'].id,
        decision: null, status: 'pending', step_name: '直属上级', approver_role: 'direct_supervisor',
        approver_name: U[l.approver || 'chenli'].full_name, approver_user_id: U[l.approver || 'chenli'].id,
        arrived_at: iso(now), requires_remark: true, flow_id: FL.fl_leave.id, flow_name: FL.fl_leave.name,
      });
    }
  }

  // 出差 + 行程 + 报销
  const trip1 = await ins('business_trips', {
    id: uuid(), user_id: U.wangtao.id, start_date: '2026-11-10', end_date: '2026-11-12',
    destination: '深圳市南山区', reason: '纳微材料、锐思微电子投后回访', status: 'approved',
    approver_id: U.chenli.id, approved_at: iso('2026-11-05T09:30:00+08:00'),
    destinations: J([{ province: '广东省', city: '深圳市', target: '纳微材料华南厂' }]),
    period_start: 'am', period_end: 'pm', form_data: J({ destination: '深圳市南山区', reason: '投后回访' }),
  });
  const trip2 = await ins('business_trips', {
    id: uuid(), user_id: U.zhoumin.id, start_date: '2026-12-16', end_date: '2026-12-18',
    destination: '杭州市滨江区', reason: '康诺生物 C 轮协议签署与尽调收尾', status: 'pending',
    approver_id: U.lihong.id, destinations: J([{ province: '浙江省', city: '杭州市', target: '康诺生物总部' }]),
    period_start: 'am', period_end: 'pm', flow_id: FL.fl_trip.id, form_data: J({ destination: '杭州市滨江区' }),
  });
  await ins('approval_records', {
    id: uuid(), business_type: 'business_trip', business_id: trip2.id, step_order: 1,
    approver_id: U.lihong.id, status: 'pending', step_name: '直属上级', approver_role: 'direct_supervisor',
    approver_name: '李宏', approver_user_id: U.lihong.id, arrived_at: iso(now), requires_remark: true,
    flow_id: FL.fl_trip.id, flow_name: FL.fl_trip.name,
  });

  const orders = [
    { no: 'CT2600110234', user: 'wangtao', vendor: 'ctrip', category: 'flight', title: '上海虹桥 → 深圳宝安 CA1897', from: '上海虹桥', to: '深圳宝安', depart: '2026-11-10T08:20:00+08:00', arrive: '2026-11-10T11:05:00+08:00', amount: 1680, invoice: 'issued', invoice_no: '031002300211' , trip: trip1.id },
    { no: 'CT2600110456', user: 'wangtao', vendor: 'ctrip', category: 'hotel', title: '深圳南山亚朵酒店 2 晚', from: null, to: null, checkin: '2026-11-10', checkout: '2026-11-12', amount: 1456, invoice: 'issued', invoice_no: '031002300212', trip: trip1.id },
    { no: 'DD2600110789', user: 'wangtao', vendor: 'didi', category: 'taxi', title: '深圳宝安机场 → 南山科技园', from: '宝安机场', to: '南山科技园', depart: '2026-11-10T11:30:00+08:00', arrive: '2026-11-10T12:15:00+08:00', amount: 96.5, invoice: 'pending', trip: trip1.id },
    { no: 'TR2600120001', user: 'zhoumin', vendor: '12306', category: 'train', title: '上海虹桥 → 杭州东 G7501', from: '上海虹桥', to: '杭州东', depart: '2026-12-16T07:05:00+08:00', arrive: '2026-12-16T08:02:00+08:00', amount: 73, invoice: 'none', trip: trip2.id },
  ];
  for (const o of orders) {
    await ins('travel_orders', {
      id: uuid(), order_no: o.no, user_id: U[o.user].id, vendor: o.vendor, category: o.category,
      status: 'completed', title: o.title, traveler_name: U[o.user].full_name, route_from: o.from, route_to: o.to,
      depart_at: o.depart || null, arrive_at: o.arrive || null, checkin_date: o.checkin || null, checkout_date: o.checkout || null,
      detail: J({ demo: true }), amount: o.amount, invoice_status: o.invoice, invoice_no: o.invoice_no || null,
      invoice_issued_at: o.invoice === 'issued' ? iso('2026-11-13T10:00:00+08:00') : null,
      business_trip_id: o.trip, source: 'cli', payment_status: 'paid', paid_at: iso('2026-11-09T20:00:00+08:00'),
    });
  }

  const claim1 = await ins('expense_claims', {
    id: uuid(), user_id: U.wangtao.id, category: 'travel', business_trip_id: trip1.id,
    business_trip_ids: J([trip1.id]), claim_type: 'travel', total_amount: 3232.5,
    remark: '深圳投后回访差旅报销（机票 + 酒店 + 打车）', status: 'pending',
    approver_id: U.chenli.id, attachments: J([]), flow_id: FL.fl_expense_travel.id,
    form_data: J({ business_trip: '深圳 11.10—11.12', amount: 3232.5 }), project_id: P.p10.id, fund_id: F.f1.id,
  });
  for (const it of [
    { type: '机票', amount: 1680, date: '2026-11-10', desc: '上海虹桥—深圳宝安 CA1897' },
    { type: '住宿', amount: 1456, date: '2026-11-10', desc: '深圳南山亚朵酒店 2 晚' },
    { type: '打车', amount: 96.5, date: '2026-11-10', desc: '宝安机场—南山科技园' },
  ]) {
    await ins('expense_items', { id: uuid(), claim_id: claim1.id, item_type: it.type, amount: it.amount, item_date: it.date, description: it.desc });
  }
  await ins('approval_records', {
    id: uuid(), business_type: 'expense', business_id: claim1.id, step_order: 2, approver_id: U.hewen.id,
    status: 'pending', step_name: '行政人事', approver_role: 'hr_admin', approver_name: '何雯',
    approver_user_id: U.hewen.id, arrived_at: iso(now), flow_id: FL.fl_expense_travel.id, flow_name: FL.fl_expense_travel.name,
  });
  await ins('approval_records', {
    id: uuid(), business_type: 'expense', business_id: claim1.id, step_order: 1, approver_id: U.chenli.id,
    decision: 'approved', status: 'approved', step_name: '直属上级', approver_role: 'direct_supervisor',
    approver_name: '陈立', approver_user_id: U.chenli.id, decided_at: iso('2026-11-14T09:00:00+08:00'),
    remark: '同意，票据齐全', flow_id: FL.fl_expense_travel.id, flow_name: FL.fl_expense_travel.name,
  });

  const claim2 = await ins('expense_claims', {
    id: uuid(), user_id: U.wuqian.id, category: 'general', claim_type: 'general', total_amount: 1980,
    remark: '行业数据库年度订阅费（万得行业库）', status: 'approved', approver_id: U.wangtao.id,
    approved_at: iso('2026-11-28T15:00:00+08:00'), attachments: J([]), project_id: null, fund_id: null,
    form_data: J({ amount: 1980 }), form_fields: J([]),
  });
  await ins('expense_items', { id: uuid(), claim_id: claim2.id, item_type: '信息服务费', amount: 1980, item_date: '2026-11-25', description: '万得行业数据库年度订阅' });

  // 外出 / 补卡 / 用印 / 通用审批
  await ins('outside_records', {
    id: uuid(), user_id: U.sunbo.id, start_time: iso('2026-12-10T09:00:00+08:00'), end_time: iso('2026-12-10T18:00:00+08:00'),
    reason: '赴曦智芯片深圳办公室跟进交割文件', status: 'pending', mode: 'outside',
    approver_id: U.chenli.id, period_start: 'am', period_end: 'pm', flow_id: FL.fl_outside.id,
    form_data: J({ mode: 'outside' }),
  });
  const makeup = await ins('makeup_requests', {
    id: uuid(), user_id: U.zhengkai.id, punch_date: '2026-12-04', punch_type: 'check_in',
    reason: '当日客户电话会议延后，忘记打卡', status: 'pending', approver_id: U.zhoumin.id,
    created_by: U.zhengkai.id, source: 'self', flow_id: FL.fl_makeup.id, form_data: J({ punch_date: '2026-12-04' }),
  });
  await ins('approval_records', {
    id: uuid(), business_type: 'makeup', business_id: makeup.id, step_order: 1, approver_id: U.zhoumin.id,
    status: 'pending', step_name: '直属上级', approver_role: 'direct_supervisor', approver_name: '周敏',
    approver_user_id: U.zhoumin.id, arrived_at: iso(now), requires_remark: true, flow_id: FL.fl_makeup.id, flow_name: FL.fl_makeup.name,
  });

  const sealType = await ins('seal_types', { id: uuid(), name: '合同专用章', category: '合同', status: 'active' });
  await ins('seal_types', { id: uuid(), name: '公章', category: '行政', status: 'active' });
  const seal = await ins('seal_requests', {
    id: uuid(), user_id: U.sunbo.id, seal_type_id: sealType.id, copies: 4,
    material_text: '曦智芯片 C 轮增资协议（4 份，双方各 2 份）', remark: '已完成法务复核',
    status: 'pending', approver_id: U.zhaolei.id, project_id: P.p8.id, fund_id: F.f1.id,
    attachments: J([]), flow_id: FL.fl_seal.id, form_data: J({ seal_type: '合同章', copies: 4 }),
  });
  await ins('approval_records', {
    id: uuid(), business_type: 'seal', business_id: seal.id, step_order: 1, approver_id: U.zhaolei.id,
    status: 'pending', step_name: '风控合规', approver_role: 'risk_manager', approver_name: '赵磊',
    approver_user_id: U.zhaolei.id, arrived_at: iso(now), requires_remark: true, flow_id: FL.fl_seal.id, flow_name: FL.fl_seal.name,
  });
  const general = await ins('general_approval_requests', {
    id: uuid(), user_id: U.linjing.id, flow_id: FL.fl_general.id, title: '申请采购 LP 年会伴手礼预算',
    form_data: J({ matter: '二期基金 LP 年会拟采购伴手礼 60 份，单价 300 元，合计 18,000 元' }),
    status: 'pending', approver_id: U.lihong.id, form_fields: J([]),
  });
  await ins('approval_records', {
    id: uuid(), business_type: 'general_approval', business_id: general.id, step_order: 1, approver_id: U.lihong.id,
    status: 'pending', step_name: '直属上级', approver_role: 'direct_supervisor', approver_name: '李宏',
    approver_user_id: U.lihong.id, arrived_at: iso(now), flow_id: FL.fl_general.id, flow_name: FL.fl_general.name,
  });

  // ---------- 考勤
  const ruleIn = await ins('attendance_rules', {
    id: uuid(), name: '上海总部 · 上班打卡', punch_type: 'check_in', center_lng: 121.5052, center_lat: 31.2453,
    radius_meters: 500, work_deadline_time: '09:30:00', work_start_before_hours: 3,
    punch_start_time: '07:00:00', punch_end_time: '10:30:00',
    late_start_time: '09:00:00', late_end_time: '10:30:00', center_name: '上海总部 32F',
    center_address: '上海市浦东新区世纪大道 100 号', status: 'active',
  });
  const ruleOut = await ins('attendance_rules', {
    id: uuid(), name: '上海总部 · 下班打卡', punch_type: 'check_out', center_lng: 121.5052, center_lat: 31.2453,
    radius_meters: 500, off_work_start_time: '17:30:00', off_work_end_time: '23:59:00',
    early_start_time: '16:00:00', early_end_time: '17:30:00', center_name: '上海总部 32F',
    center_address: '上海市浦东新区世纪大道 100 号', status: 'active',
  });
  for (const u of USERS) {
    await ins('attendance_rule_members', { rule_id: ruleIn.id, user_id: U[u.key].id, punch_type: 'check_in' });
    await ins('attendance_rule_members', { rule_id: ruleOut.id, user_id: U[u.key].id, punch_type: 'check_out' });
  }
  // 近 10 个工作日打卡记录
  const workdays = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'];
  for (const d of workdays) {
    for (const u of ['wangtao', 'wuqian', 'sunbo', 'zhengkai', 'jiangyu', 'linjing']) {
      const late = (u === 'zhengkai' && d === '2026-12-03') || (u === 'jiangyu' && d === '2026-12-01');
      const missing = u === 'wuqian' && d === '2026-12-02';
      if (missing) {
        await ins('attendance_records', {
          id: uuid(), user_id: U[u].id, rule_id: ruleIn.id, punch_type: 'check_in',
          punch_time: iso(`${d}T09:35:00+08:00`), punch_date: d, status: 'missing', distance_meters: null,
        });
        continue;
      }
      await ins('attendance_records', {
        id: uuid(), user_id: U[u].id, rule_id: ruleIn.id, punch_type: 'check_in',
        punch_time: iso(`${d}T0${late ? 9 : 8}:${late ? '47' : '52'}:00+08:00`), punch_date: d,
        status: late ? 'late' : 'normal', late_minutes: late ? 17 : 0,
        location_lng: 121.5051, location_lat: 31.2452, distance_meters: 38 + Math.round(Math.random() * 90),
      });
      await ins('attendance_records', {
        id: uuid(), user_id: U[u].id, rule_id: ruleOut.id, punch_type: 'check_out',
        punch_time: iso(`${d}T18:${20 + Math.round(Math.random() * 30)}:00+08:00`), punch_date: d,
        status: 'normal', location_lng: 121.5051, location_lat: 31.2452, distance_meters: 42 + Math.round(Math.random() * 70),
      });
    }
  }

  // 月度考勤汇总（11 月全月 + 12 月截至 12-08）
  for (const u of USERS) {
    const lateCount = ['zhengkai', 'jiangyu'].includes(u.key) ? 2 : 0;
    const missingCount = ['wuqian', 'sunbo'].includes(u.key) ? 1 : 0;
    await ins('attendance_monthly_summaries', {
      id: uuid(), user_id: U[u.key].id, month: '2026-11', required_days: 20, actual_days: 20 - missingCount,
      normal_count: 20 - lateCount - missingCount, late_count: lateCount, late_minutes: lateCount * 15,
      early_leave_count: 0, early_leave_minutes: 0, missing_count: missingCount,
      leave_days: u.key === 'sunbo' ? 2 : 0, business_trip_days: u.key === 'wangtao' ? 3 : 0,
      outside_count: u.key === 'zhaolei' ? 2 : 0,
    });
    if (['wangtao', 'wuqian', 'sunbo', 'zhengkai', 'jiangyu', 'linjing'].includes(u.key)) {
      await ins('attendance_monthly_summaries', {
        id: uuid(), user_id: U[u.key].id, month: '2026-12', required_days: 8, actual_days: 7,
        normal_count: u.key === 'zhengkai' ? 1 : (u.key === 'jiangyu' ? 1 : 6),
        late_count: ['zhengkai', 'jiangyu'].includes(u.key) ? 1 : 0, late_minutes: ['zhengkai', 'jiangyu'].includes(u.key) ? 17 : 0,
        early_leave_count: 0, early_leave_minutes: 0, missing_count: u.key === 'wuqian' ? 1 : 0,
        leave_days: 0, business_trip_days: 0, outside_count: 0,
      });
    }
  }

  // ---------- 日程
  const EVENTS = [
    { user: 'chenli', title: '周一经营周会', type: 'weekly_meeting', start: '2026-12-07T09:00:00+08:00', end: '2026-12-07T12:00:00+08:00', loc: '上海总部 32F 大会议室' },
    { user: 'wangtao', title: '智源深算创始人访谈（第二轮）', type: 'schedule', start: '2026-12-09T14:00:00+08:00', end: '2026-12-09T15:30:00+08:00', loc: '腾讯会议', project: 'p1' },
    { user: 'zhoumin', title: '康诺生物 SPA 条款谈判', type: 'schedule', start: '2026-12-10T10:00:00+08:00', end: '2026-12-10T12:00:00+08:00', loc: '线上会议', project: 'p9' },
    { user: 'sunbo', title: '曦智芯片交割文件核对', type: 'schedule', start: '2026-12-11T15:00:00+08:00', end: '2026-12-11T16:00:00+08:00', loc: '上海总部 28F 小会议室', project: 'p8' },
    { user: 'zhaolei', title: '项目投后合规抽查（曜能光伏）', type: 'schedule', start: '2026-12-10T09:30:00+08:00', end: '2026-12-10T11:00:00+08:00', loc: '线上', project: 'p11' },
    { user: 'hewen', title: '12 月新员工入职面谈（3 人）', type: 'schedule', start: '2026-12-09T10:00:00+08:00', end: '2026-12-09T11:30:00+08:00', loc: '上海总部 30F 洽谈室' },
    { user: 'jiangyu', title: '实习生周报辅导', type: 'schedule', start: '2026-12-08T17:00:00+08:00', end: '2026-12-08T17:30:00+08:00', loc: '上海总部 32F' },
    { user: 'linjing', title: 'LP 季度沟通会（二期基金）', type: 'meeting', start: '2026-12-12T14:00:00+08:00', end: '2026-12-12T16:00:00+08:00', loc: '腾讯会议 872-334-119' },
  ];
  for (const e of EVENTS) {
    await ins('calendar_events', {
      id: uuid(), user_id: U[e.user].id, title: e.title, event_type: e.type,
      start_at: iso(e.start), end_at: iso(e.end), all_day: false, location: e.loc,
      project_id: e.project ? P[e.project].id : null, reminder_minutes: 15,
      meeting_provider: e.type === 'meeting' ? 'tencent' : null,
      meeting_url: e.type === 'meeting' ? 'https://meeting.tencent.com/dm/demo' : null,
    });
  }

  // ---------- 知识库
  const folderSuffix = { '01': '人工智能/大模型', '02': '半导体/第三代半导体', '03': '新能源/储能', '04': '生物医药/肿瘤免疫', '05': '人工智能/具身智能', '06': '通用' };
  const DOCS = [
    { cat: '01', title: '2026 年大模型推理成本与竞争格局', folder: '人工智能/大模型', type: 'md', src: '内部', tags: ['人工智能', '大模型', '推理'] },
    { cat: '01', title: '具身智能赛道投资机会与风险清单', folder: '人工智能/具身智能', type: 'md', src: '内部', tags: ['具身智能', '机器人'] },
    { cat: '01', title: '碳化硅衬底国产替代进度复盘（2026Q4）', folder: '半导体/第三代半导体', type: 'md', src: '内部', tags: ['半导体', '碳化硅'] },
    { cat: '02', title: '头部券商：2027 年储能行业深度报告', folder: '新能源/储能', type: 'pdf', src: '券商研报', tags: ['储能', '新能源'] },
    { cat: '02', title: '医疗机器人行业月报（2026 年 11 月）', folder: '生物医药/医疗器械', type: 'pdf', src: '券商研报', tags: ['医疗器械', '手术机器人'] },
    { cat: '03', title: '中国隐私计算产业白皮书 2026', folder: '企业服务/隐私计算', type: 'pdf', src: '第三方机构', tags: ['隐私计算', '数据安全'] },
    { cat: '04', title: '肿瘤免疫双抗机制研究综述', folder: '生物医药/肿瘤免疫', type: 'pdf', src: '学术期刊', tags: ['生物医药', '肿瘤免疫'] },
    { cat: '05', title: '曦智芯片完成 6 亿元 C 轮融资', folder: '半导体/GPU', type: 'md', src: '新闻报道', tags: ['半导体', '融资'] },
    { cat: '06', title: '创业投资引导基金管理办法（2026 修订）', folder: '通用', type: 'pdf', src: '政策法规', tags: ['政策', '合规'] },
    { cat: '07', title: '纳微材料 BP 与财务模型（保密）', folder: '纳微材料', type: 'pdf', src: '项目方', tags: ['项目文档', '保密'] },
    { cat: '07', title: '康诺生物尽调报告与访谈纪要', folder: '康诺生物', type: 'pdf', src: '内部', tags: ['尽调', '项目文档'] },
    { cat: '08', title: '曦智芯片增资协议（签署版）', folder: '曦智芯片', type: 'pdf', src: '项目方', tags: ['协议', '保密'] },
    { cat: '09', title: '投资建议书标准模板 v3', folder: '通用', type: 'md', src: '内部', tags: ['模板'] },
    { cat: '09', title: '周会材料模板与填写说明', folder: '通用', type: 'md', src: '内部', tags: ['模板'] },
  ];
  for (const d of DOCS) {
    await ins('kb_entries', {
      id: uuid(), path: `${d.cat}-${d.folder.replace(/\//g, '-')}/${d.title}.${d.type}`,
      title: d.title, category: d.cat, folder: d.folder, tags: J(d.tags), source: d.src,
      doc_type: d.type, status: 'active', version: 1, owner_id: U.admin.id, owner_name: '超级管理员',
      content: `# ${d.title}\n\n> 演示数据：本文档由演示数据脚本生成，用于验证知识库检索、预览与引用能力。\n\n## 摘要\n\n${d.title}围绕${d.tags.join('、')}展开，覆盖市场规模、竞争格局、关键假设与投资判断。\n\n## 关键结论\n\n1. 赛道处于早期向成长期过渡阶段，头部集中度提升但尚未固化。\n2. 技术壁垒主要体现在工艺 know-how 与客户验证周期，单纯算法团队难以构成护城河。\n3. 估值分化明显：有收入验证的公司溢价 30%—50%，纯概念项目融资难度显著上升。\n\n## 对我们在管基金的含义\n\n- 一期基金存量项目应优先推动客户结构多元化，降低单一大客户依赖。\n- 二期基金在该赛道的新开项目需提高对订单质量的尽调权重。\n`,
      content_text: d.title,
    });
  }

  // ---------- 前沿跟踪
  const FRONTIER = [
    { cat: 'funding', field: '人工智能', title: '智源深算完成 15 亿元 A 轮融资，估值达 80 亿元', src: '36 氪', url: 'https://36kr.com/p/demo-ai-a-round' },
    { cat: 'startup', field: '具身智能', title: '灵枢机器人发布第二代人形机器人，关节自由度提升至 42 个', src: '机器之心', url: 'https://jiqizhixin.com/articles/demo-robot' },
    { cat: 'ipo', field: '半导体', title: '曦智芯片递交科创板上市申请，拟募资 40 亿元', src: '证券时报', url: 'https://stcn.com/article/demo-ipo' },
    { cat: 'breakthrough', field: '新能源', title: '曜能光伏钙钛矿叠层组件效率突破 32.5%，通过 IEC 双标认证', src: '北极星光伏', url: 'https://news.bjx.com.cn/demo-pv' },
    { cat: 'funding', field: '生物医药', title: '康诺生物完成 4 亿元 C 轮，双抗管线进入临床 III 期', src: '医药魔方', url: 'https://pharmcube.com/demo-c' },
    { cat: 'policy', field: '通用', title: '国务院发布创业投资高质量发展若干意见，放宽险资出资比例', src: '中国政府网', url: 'https://gov.cn/demo-vc' },
    { cat: 'breakthrough', field: '半导体', title: '国产 12 英寸碳化硅衬底良率提升至 78%，成本下降 25%', src: '芯智讯', url: 'https://icsmart.cn/demo-sic' },
    { cat: 'startup', field: '企业服务', title: '铸远软件发布云端 CAE 平台，支持 10 万级网格并行求解', src: '工业软件观察', url: 'https://demo-cae.cn' },
    { cat: 'funding', field: '储能', title: '中科储能获 2 亿元 B 轮融资，工商业储能订单排至 2027 年', src: '储能早知道', url: 'https://demo-ess.cn' },
    { cat: 'ipo', field: '医疗器械', title: '精锋医疗通过港交所聆讯，手术机器人第一股或将诞生', src: '香港经济日报', url: 'https://demo-hkex.cn' },
  ];
  for (const [i, f] of FRONTIER.entries()) {
    await ins('frontier_items', {
      id: uuid(), title: f.title, url: f.url, summary: `${f.title}。该消息来自${f.src}，已按关注赛道关键词命中并纳入每日前沿跟踪。`,
      source_name: f.src, category: f.cat, field: f.field, keywords: J([f.field]), rank_score: 100 - i,
      published_at: iso(new Date(now.getTime() - i * 3600 * 1000 * 9)), dedupe_key: `demo-${i}`, title_key: f.title.slice(0, 24),
    });
  }
  for (const kw of ['人工智能', '具身智能', '半导体', '储能', '手术机器人', '隐私计算']) {
    await ins('frontier_keywords', { id: uuid(), field: kw, keyword: kw, weight: 8, enabled: true });
  }

  // ---------- 科学家扫描
  const SCI = [
    { name: '张明远', inst: '清华大学', type: 'university', focus: '大模型训练效率与稀疏化', cited: 12800, works: 210, h: 52, score: 88, path: '人工智能/基础模型与基础设施/大模型训练' },
    { name: '李思远', inst: '上海交通大学', type: 'university', focus: '人形机器人运动控制', cited: 9600, works: 168, h: 44, score: 82, path: '人工智能/具身智能与机器人/人形机器人' },
    { name: '王海峰', inst: '中科院微电子所', type: 'institute', focus: '碳化硅功率器件', cited: 7400, works: 132, h: 38, score: 76, path: '半导体与集成电路/半导体设备与材料/第三代半导体材料' },
    { name: '陈雨薇', inst: '复旦大学', type: 'university', focus: '肿瘤免疫微环境调控', cited: 11200, works: 190, h: 47, score: 85, path: '生物医药与器械/创新药/肿瘤免疫' },
    { name: '刘振宇', inst: '浙江大学', type: 'university', focus: '钙钛矿光伏稳定性', cited: 8800, works: 154, h: 41, score: 79, path: '新能源与碳中和/光伏与氢能/钙钛矿光伏' },
  ];
  for (const s of SCI) {
    const track = T.byPath.get(s.path) || T.byPath.get('人工智能');
    await ins('scientist_profiles', {
      id: uuid(), track_id: track.id, openalex_id: 'A' + (5000000000 + SCI.indexOf(s)), name: s.name,
      institution: s.inst, institution_type: s.type, country_code: 'CN', research_focus: s.focus,
      interests: J(s.focus.split('与')), cited_by_count: s.cited, works_count: s.works, h_index: s.h, score: s.score,
      score_breakdown: J({ citations: 40, recency: 25, industry: 20, collaboration: 15 }),
      rationale: `近三年在高被引期刊发表 ${Math.round(s.works / 6)} 篇相关论文，H 指数 ${s.h}；已有 2 项专利与产业方联合申请，技术转化可能性较高。`,
      signals: J([{ type: 'patent', text: '与产业方联合申请专利 2 项' }, { type: 'startup', text: '担任 1 家早期公司首席科学家' }]),
      source_url: 'https://openalex.org/A' + (5000000000 + SCI.indexOf(s)), week_start: '2026-12-07',
      last_synced_at: iso(now),
    });
  }
  for (const [i, t] of [
    ['大模型训练', '人工智能/基础模型与基础设施/大模型训练'],
    ['人形机器人', '人工智能/具身智能与机器人/人形机器人'],
    ['第三代半导体材料', '半导体与集成电路/半导体设备与材料/第三代半导体材料'],
    ['肿瘤免疫', '生物医药与器械/创新药/肿瘤免疫'],
    ['钙钛矿光伏', '新能源与碳中和/光伏与氢能/钙钛矿光伏'],
  ].entries()) {
    const track = T.byPath.get(t[1]);
    if (!track) continue;
    await ins('scientist_tracks', { id: uuid(), track_id: track.id, query: `${t[0]} 高被引学者`, enabled: true, sort: i + 1 });
  }

  // ---------- AI 域
  const MODEL = await ins('ai_models', {
    id: uuid(), name: 'DeepSeek-V3.2', vendor: 'DeepSeek', model_id: 'deepseek-chat',
    base_url: 'https://api.deepseek.com/v1', api_key_mask: 'sk-****8f2c', temperature: 0.3, max_tokens: 8192,
    status: 'active', note: '演示用：请替换为真实 API Key', sort: 1,
  });
  await ins('ai_models', {
    id: uuid(), name: '通义千问 Max', vendor: '阿里云', model_id: 'qwen-max', base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    api_key_mask: 'sk-****3a71', temperature: 0.2, max_tokens: 4096, status: 'active', note: '演示用：备用模型', sort: 2,
  });
  const SKILLS = [
    { name: '投资备忘录撰写', category: '投研', note: '按内部模板输出立项/投决备忘录', content: '# 投资备忘录撰写\n\n输入项目名称与已知信息，输出符合内部模板的备忘录。\n\n## 结构\n1. 公司与团队\n2. 产品与技术\n3. 市场与竞争\n4. 财务与估值\n5. 风险与建议条款\n' },
    { name: '财务模型检查', category: '尽调', note: '检查收入确认口径、单位经济与估值假设', content: '# 财务模型检查\n\n逐项核对：收入确认、毛利率、获客成本、留存、估值假设与可比公司。\n' },
    { name: '协议条款风险清单', category: '法务', note: '输出 SPA/增资协议的关键条款风险', content: '# 协议条款风险清单\n\n覆盖：优先清算、反稀释、回购触发、对赌、领售权、信息权。\n' },
  ];
  const SK = [];
  for (const s of SKILLS) {
    SK.push(await ins('ai_skills', {
      id: uuid(), name: s.name, category: s.category, source: '内部', version: '1.0.0',
      status: 'active', note: s.note, entry_file: 'SKILL.md', content_md: s.content, skill_files: J([]),
    }));
  }
  await ins('ai_mcp_servers', {
    id: uuid(), name: '企查查工商信息', transport: 'sse', endpoint: 'https://mcp.qcc.com/sse',
    tools_count: 8, status: 'active', note: '企业/风险/知产/经营/历史/高管/法规/案件 8 个域（演示配置，未接真实凭证）',
  });
  await ins('ai_mcp_servers', {
    id: uuid(), name: '腾讯会议', transport: 'sse', endpoint: 'https://mcp.meeting.tencent.com/sse',
    tools_count: 6, status: 'active', note: '会议预约与纪要拉取',
  });
  await ins('ai_mcp_servers', {
    id: uuid(), name: '高德地图', transport: 'sse', endpoint: 'https://mcp.amap.com/sse',
    tools_count: 4, status: 'active', note: '打卡地址定位与距离计算',
  });
  const AGENTS = [
    { name: '个人助理', role: '全能办公助理', system: true, note: '系统默认智能体，负责日常事务', avatar: '/uploads/avatars/agent-assistant.jpg' },
    { name: '知识库管理 Agent', role: '文档归档与检索', system: true, note: '系统默认智能体，负责知识库归档', avatar: '/uploads/avatars/agent-kb.jpg' },
    { name: '行业研究助手', role: '赛道与公司研究', system: false, note: '输出行业格局、竞品对比与投资逻辑', avatar: '' },
    { name: '尽调助手', role: '财务与法务尽调', system: false, note: '核对财务模型、梳理风险清单', avatar: '' },
    { name: '会议纪要助手', role: '访谈与会议纪要', system: false, note: '将录音/逐字稿整理为结构化纪要', avatar: '' },
  ];
  let personalAgentId = null;
  for (const a of AGENTS) {
    const row = await ins('ai_agents', {
      id: uuid(), name: a.name, role: a.role, model: 'deepseek-chat', skills: null, tools: null,
      memory: true, status: 'active', note: a.note, is_system: a.system, avatar: a.avatar,
      model_id: MODEL.id, skill_ids: J(a.system ? [] : SK.map((s) => s.id)), tool_ids: J([]), cli_ids: J([]),
    });
    if (a.name === '个人助理') personalAgentId = row.id;
  }
  // Token 用量：近 14 天
  const agentNames = ['个人助理', '行业研究助手', '尽调助手', '会议纪要助手'];
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
    for (const [j, an] of agentNames.entries()) {
      const calls = 8 + Math.round(Math.random() * 30) + (j === 0 ? 20 : 0);
      await ins('ai_token_usage', {
        id: uuid(), day: d, agent: an, model: 'deepseek-chat', calls,
        input_tokens: calls * (900 + Math.round(Math.random() * 600)),
        output_tokens: calls * (300 + Math.round(Math.random() * 300)),
      });
    }
  }

  // ---------- 个人助理话题
  const topics = [
    { title: '这周投决会要准备哪些材料？', source: 'assistant', msgs: [
      ['user', '这周投决会要准备哪些材料？帮我看下曦智芯片和康诺生物两个项目。'],
      ['assistant', '两个项目的投决材料清单如下：\n\n**曦智芯片 C 轮**\n- 投资建议书（已归档至 07 项目文档）\n- 投决投票记录（3 票通过，2026-11-18）\n- 增资协议定稿（待用印审批）\n- 财务模型与估值敏感性分析\n\n**康诺生物 C 轮**\n- 尽调报告与 5 份专家访谈纪要\n- 双抗管线临床进度与注册路径说明\n- SPA 条款对照表（反稀释/优先清算仍在谈判）\n\n需要我按周会模板生成一页纸汇报材料吗？'],
    ] },
    { title: '纳微材料估值上调的依据', source: 'assistant', msgs: [
      ['user', '纳微材料最新估值为什么从 12.5 调到 18.4？依据是什么？'],
      ['assistant', '依据来自三个方面：\n\n1. **业绩**：2026 年前三季度收入 3.2 亿元，同比 +58%，毛利率由 31% 提升至 38%。\n2. **产能**：12 英寸碳化硅衬底良率由 71% 提升至 78%，二期产能 2027Q1 投产。\n3. **可比交易**：同期一级市场同类标的 ps 倍数由 12x 提升至 16x。\n\n按 2026 年预计收入 4.5 亿元、14x PS 测算，对应估值约 63 亿元，摊薄后每股 18.4 元；相较投资成本 12.5 元，账面 MOIC 1.47。'],
    ] },
    { title: '整理本周待办', source: 'tasks', msgs: [
      ['user', '帮我整理本周待办，按优先级排序。'],
      ['assistant', '本周待办（按优先级）：\n\n1. **P0** 曦智芯片交割条件核对（12-11 前）\n2. **P0** 智源深算第二轮访谈与预沟通材料（12-09）\n3. **P1** 康诺生物 SPA 条款定稿\n4. **P1** 纳微材料部分退出回款确认函\n5. **P2** 曜能光伏估值回调专项说明（风控发起）\n\n要我把 P0 两项直接排进日程吗？'],
    ] },
  ];
  for (const t of topics) {
    const topic = await ins('assistant_topics', {
      id: uuid(), user_id: U.wangtao.id, title: t.title, source: t.source,
    });
    for (const [role, content] of t.msgs) {
      await ins('assistant_messages', { id: uuid(), topic_id: topic.id, user_id: U.wangtao.id, role, content });
    }
  }

  // ---------- 运营协同
  const OPS = [
    { name: '二期基金 LP 年会筹备', desc: '2027 年 1 月 LP 年会，含议程、伴手礼、场地与直播', creator: 'linjing', members: ['linjing', 'hewen', 'xulei', 'chenli'] },
    { name: '知识库归档规范落地（第一期）', desc: '统一 10 个目录的命名与归档标准，清理历史重复文档', creator: 'wuqian', members: ['wuqian', 'zhengkai', 'jiangyu'] },
    { name: '投后数据月度盘点机制', desc: '建立投后项目月度数据回收与估值更新流程', creator: 'zhaolei', members: ['zhaolei', 'sunbo', 'xulei'] },
  ];
  for (const o of OPS) {
    const row = await ins('ops_projects', {
      id: uuid(), name: o.name, description: o.desc, status: 'active',
      created_by: U[o.creator].id, created_by_name: U[o.creator].full_name,
    });
    for (const m of o.members) {
      await ins('ops_members', { project_id: row.id, user_id: U[m].id, role: m === o.creator ? '发起人' : '成员' });
    }
    await ins('ops_messages', {
      id: uuid(), project_id: row.id, sender_type: 'user', sender_user_id: U[o.creator].id,
      sender_name: U[o.creator].full_name, sender_role: '发起人', content: `${o.name}：已建协同，请各位把本周进展直接发在这里。`,
      mentions: J([]),
    });
    await ins('ops_messages', {
      id: uuid(), project_id: row.id, sender_type: 'agent', agent_key: 'kb',
      sender_name: '知识库管理 Agent', sender_role: '文档检索与归档',
      content: `已从知识库检索到相关材料：《${o.name} 相关模板》《上期同类事项复盘》，需要我整理成一页纸清单吗？`,
      mentions: J([]),
    });
  }

  // ---------- 项目协同对话
  for (const [key, lines] of [
    ['p8', [
      ['user', 'wangtao', '协议已双方签署，工商变更材料今天寄出，预计 12-18 完成变更。'],
      ['agent', null, '【财务尽调 Agent】按交割条件复核：①股东会决议 ②工商变更受理回执 ③出资账户确认函，三项齐备后建议放款。'],
      ['user', 'zhaolei', '反稀释条款已确认按加权平均法，回购触发条件保持了「创始团队重大违约」这一限定，风控无异议。'],
    ]],
    ['p9', [
      ['user', 'zhoumin', '康诺生物投决已通过，SPA 第三轮谈判完成，优先清算倍数从 1.5x 谈到 1.2x。'],
      ['agent', null, '【法务合规 Agent】提示：优先清算倍数下调对我们不利，建议同步争取「董事席位 + 信息权每月一次」作为对价。'],
    ]],
    ['p10', [
      ['user', 'sunbo', '纳微材料 Q3 收入 3.2 亿，同比 +58%，良率 78%。建议将最新每股价格由 15 元上调至 18.4 元。'],
      ['user', 'wuqian', '补充：可比交易 PS 已到 16x，我们的估值假设仍偏保守，可以再上修 5%—8%。'],
    ]],
  ]) {
    let idx = 0;
    for (const [kind, who, content] of lines) {
      idx += 1;
      await ins('project_collab_messages', {
        id: uuid(), project_id: P[key].id, sender_type: kind === 'agent' ? 'agent' : 'user',
        sender_user_id: who ? U[who].id : null,
        sender_name: who ? U[who].full_name : 'AI 协同智能体',
        sender_role: kind === 'agent' ? '尽调/法务' : null,
        agent_key: kind === 'agent' ? 'finance' : null, content, mentions: J([]),
      });
    }
  }

  // ---------- 团队投票
  const poll1 = await ins('team_polls', {
    id: uuid(), title: '2027 年团队建设活动地点', description: '请在三个方案中选择一个，得票最高者执行。',
    mode: 'single', status: 'active', closes_at: iso('2026-12-15T18:00:00+08:00'), created_by: U.hewen.id,
  });
  const opts = [];
  for (const [i, label] of ['莫干山徒步 + 民宿（2 天）', '崇明岛骑行 + 农场（1 天）', '市内团建 + 年会彩排（1 天）'].entries()) {
    opts.push(await ins('team_poll_options', { id: uuid(), poll_id: poll1.id, label, sort_order: i + 1 }));
  }
  for (const [i, u] of ['wangtao', 'wuqian', 'sunbo', 'linjing'].entries()) {
    await ins('team_poll_votes', { id: uuid(), poll_id: poll1.id, option_id: opts[i % 2 === 0 ? 0 : 1].id, user_id: U[u].id });
  }

  // ---------- 报销主体 / 结算 / 备份设置
  await ins('company_entities', {
    id: uuid(), name: '上海投行投资管理有限公司', code: 'LY-SH', status: 'active',
    tax_no: '91310115MA1K3XYZ01', invoice_address: '上海市浦东新区世纪大道 100 号 32 层',
    invoice_phone: '021-6888 1000', bank_name: '招商银行上海分行营业部', bank_account: '1219 0688 9010 901',
    invoice_email: 'invoice@ly-capital.cn', invoice_type: '增值税专用发票',
  });
  await ins('company_entities', {
    id: uuid(), name: '投行资本管理有限公司', code: 'LY-GP', status: 'active',
    tax_no: '91310115MA1K3XYZ02', invoice_address: '上海市浦东新区世纪大道 100 号 32 层',
    invoice_phone: '021-6888 1000', bank_name: '招商银行上海分行营业部', bank_account: '1219 0688 9010 902',
    invoice_email: 'invoice@ly-capital.cn', invoice_type: '增值税专用发票',
  });
  for (const v of [
    { vendor: 'ctrip', mode: 'monthly', name: '上海投行投资管理有限公司', no: 'CT-8842-01', cycle: '月结 30 天', title: '上海投行投资管理有限公司', email: 'invoice@ly-capital.cn' },
    { vendor: 'didi', mode: 'monthly', name: '上海投行投资管理有限公司', no: 'DD-5521-09', cycle: '月结 30 天', title: '上海投行投资管理有限公司', email: 'invoice@ly-capital.cn' },
  ]) {
    await ins('travel_settlement_configs', {
      vendor: v.vendor, enabled: true, settlement_mode: v.mode, account_name: v.name, account_no: v.no,
      billing_cycle: v.cycle, invoice_title: v.title, tax_no: '91310115MA1K3XYZ01',
      invoice_email: v.email, status: 'configured', note: '演示配置，未接真实企业账户', updated_by: '徐蕾',
    });
  }
  await ins('system_backup_settings', { id: 1, cycle_days: 7, max_packages: 3 });

  // ---------- 操作日志
  const ACTIONS = [
    ['陈立', 'chenli', '登录系统', 'auth', '127.0.0.1'],
    ['王涛', 'wangtao', '新建项目：智源深算 A 轮', 'project', '10.20.3.12'],
    ['周敏', 'zhoumin', '提交周报', 'weekly_report', '10.20.3.13'],
    ['赵磊', 'zhaolei', '审批通过：出差申请（孙博）', 'approval', '10.20.3.16'],
    ['徐蕾', 'xulei', '登记交易记录：纳微材料 部分退出', 'fund_transaction', '10.20.3.18'],
    ['何雯', 'hewen', '发放年假额度（12 人）', 'leave_quota', '10.20.3.15'],
    ['林静', 'linjing', '创建运营协同：二期基金 LP 年会筹备', 'ops', '10.20.3.14'],
    ['吴倩', 'wuqian', '归档知识库文档：大模型推理成本', 'kb', '10.20.3.11'],
    ['系统', 'system', '执行定时任务：前沿跟踪扫描', 'scheduled_task', '127.0.0.1'],
    ['超级管理员', 'admin', '备份数据库（全量）', 'backup', '127.0.0.1'],
  ];
  for (const [i, a] of ACTIONS.entries()) {
    await ins('operation_logs', {
      id: i + 1,
      actor_type: a[1] === 'system' ? 'system' : 'user', actor_id: a[1] === 'system' ? null : a[1],
      actor_name: a[0], username: a[1], action: a[2], resource: a[3],
      detail: a[2], ip: a[4], status_code: 200, duration_ms: 30 + i * 7,
    });
  }
  await sql`SELECT setval('operation_logs_id_seq', ${ACTIONS.length + 1}, false)`;

  // ---------- 定时任务
  const TASKS = [
    { key: 'frontier_scan', name: '前沿跟踪扫描', desc: '每日 05:00 扫描关注赛道的最新项目/融资/IPO/技术突破', hour: 5, minute: 0 },
    { key: 'scientist_scan', name: '科学家扫描', desc: '每周一 06:00 追踪关注赛道高被引学者', hour: 6, minute: 0 },
    { key: 'data_backup', name: '数据备份', desc: '每 7 天全量备份一次，保留 3 个包', hour: 2, minute: 0 },
    { key: 'monthly_attendance', name: '月度考勤表生成', desc: '每月 1 日 01:00 生成上月考勤汇总', hour: 1, minute: 0 },
    { key: 'clean_history', name: '清理历史对话', desc: '每季度压缩超过半年的助理记忆', hour: 3, minute: 0 },
  ];
  for (const t of TASKS) {
    await ins('scheduled_tasks', {
      id: uuid(), builtin_key: t.key, name: t.name, description: t.desc, enabled: true, mode: 'program',
      frequency: t.key === 'scientist_scan' ? 'week' : (t.key === 'data_backup' ? 'day' : t.key === 'monthly_attendance' ? 'month' : 'day'),
      weekday: t.key === 'scientist_scan' ? 1 : null, day: t.key === 'monthly_attendance' ? 1 : null,
      hour: t.hour, minute: t.minute, scope: 'system', program_code: `builtin.${t.key}`,
      next_run_at: iso(new Date(now.getTime() + 86400000)),
      last_run_at: iso(new Date(now.getTime() - 6 * 3600 * 1000)), last_status: 'ok',
      last_output: '扫描完成，新增 10 条前沿动态，去重后入库', created_at: iso('2026-09-01T00:00:00+08:00'),
    });
  }

  // ---------- 基金协同（TEA-07）
  const FUND_COLLAB = [
    { fund: 'f1', members: [['chenli', '合伙人'], ['sunbo', '投资经理'], ['zhaolei', '风控经理'], ['linjing', '运营经理']], msgs: [
      ['user', 'chenli', '一期基金进入投资期第四年，剩余可投额度约 1.05 亿，本周过一遍存量项目退出预案。'],
      ['user', 'zhaolei', '锐思微电子已按回购条款退出；纳微材料部分退出 100 万股，回款 1,840 万元已到账。'],
      ['user', 'linjing', 'LP 季报口径已按最新净值更新，DPI 0.15、TVPI 1.25，本周五发出。'],
    ] },
    { fund: 'f2', members: [['lihong', '合伙人'], ['wangtao', '投资经理'], ['zhoumin', '投资经理'], ['linjing', '运营经理']], msgs: [
      ['user', 'lihong', '二期基金今年目标是完成 3 个项目出资，目前只落地昇维算力，进度偏慢。'],
      ['user', 'wangtao', '曦智芯片预计 12-18 完成工商变更，出资后即可计入。'],
      ['user', 'zhoumin', '康诺生物在医疗基金出资，不占二期额度；二期还差 1—2 个项目。'],
    ] },
  ];
  for (const fc of FUND_COLLAB) {
    for (const [key, role] of fc.members) {
      await ins('fund_collab_members', { fund_id: F[fc.fund].id, user_id: U[key].id, role });
    }
    await ins('fund_collab_agents', {
      fund_id: F[fc.fund].id, agent_key: 'finance', name: '财务尽调 Agent', role: '财务与模型分析', color: '#16a085', avatar: '',
    });
    await ins('fund_collab_resources', {
      id: uuid(), fund_id: F[fc.fund].id, layer: 'project', title: `${FUNDS.find((x) => x.key === fc.fund).name} LP 季度报告（2026Q3）`,
      file_name: `${fc.fund}-LP-2026Q3.pdf`, file_url: `/uploads/demo/${fc.fund}-lp-q3.pdf`, file_size: 860000,
      status: 'approved', uploaded_by: U.linjing.id, uploaded_by_name: '林静', note: '演示用资源',
    });
    for (const [kind, who, content] of fc.msgs) {
      await ins('fund_collab_messages', {
        id: uuid(), fund_id: F[fc.fund].id, sender_type: 'user', sender_user_id: U[who].id,
        sender_name: U[who].full_name, sender_role: fc.members.find((m) => m[0] === who)?.[1] || '成员',
        content, mentions: J([]),
      });
    }
  }

  // ---------- 消息中心（PER-14）
  const [topic0] = await sql`SELECT id FROM assistant_topics WHERE user_id = ${U.wangtao.id} ORDER BY created_at DESC LIMIT 1`;
  const CHATS = [
    { from: 'chenli', to: 'wangtao', body: '智源深算的材料明天上午给我一版，投决会前我要先看。', read: true },
    { from: 'wangtao', to: 'chenli', body: '收到，今晚出预沟通版，明早 9 点前发您审阅。', read: true },
    { from: 'zhaolei', to: 'wangtao', body: '曦智芯片的用印审批我这边今天处理，把协议终稿同步一份给我。', read: false },
    { from: 'linjing', to: 'wangtao', body: '二期基金 LP 季报里昇维算力的估值口径要和你确认下。', read: false },
  ];
  for (const c of CHATS) {
    await ins('oa_chat_messages', {
      id: uuid(), sender_id: U[c.from].id, recipient_id: U[c.to].id, kind: 'chat', body: c.body,
      read_at: c.read ? iso(new Date(now.getTime() - 3600000)) : null,
    });
  }
  // 审批分享卡片（系统通知）
  await ins('oa_chat_messages', {
    id: uuid(), sender_id: U.chenli.id, recipient_id: U.wangtao.id, kind: 'system',
    body: '陈立 与你分享了《王涛 · 年假申请》，请查看详情。',
    link_type: 'leave', link_id: 'demo-share-1', link_title: '王涛 · 年假申请（12-15 至 12-17）',
  });

  // ---------- 云文档（PER-05）
  if (topic0) {
    for (const f of [
      { name: '智源深算-预沟通材料-v1.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1840000 },
      { name: '曦智芯片-估值敏感性分析.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 640000 },
      { name: '康诺生物-专家访谈纪要-20261120.pdf', mime: 'application/pdf', size: 980000 },
      { name: '二期基金-LP季报-2026Q3.pdf', mime: 'application/pdf', size: 860000 },
    ]) {
      await ins('assistant_files', {
        id: uuid(), user_id: U.wangtao.id, topic_id: topic0.id, name: f.name,
        stored_name: `demo-${crypto.randomBytes(6).toString('hex')}-${f.name}`, mime: f.mime, size: f.size,
      });
    }
  }

  // ---------- 个人任务（PER-10）
  await ins('scheduled_tasks', {
    id: uuid(), name: '每日跟踪在管项目舆情', description: '每天早上 7:30 抓取在管 7 个项目的负面舆情与工商变更，汇总后推到消息中心。',
    enabled: true, mode: 'agent', frequency: 'day', hour: 7, minute: 30, scope: 'personal', owner_id: U.wangtao.id,
    agent_id: personalAgentId, program_code: null, next_run_at: iso(new Date(now.getTime() + 6 * 3600000)),
    last_run_at: iso(new Date(now.getTime() - 12 * 3600 * 1000)), last_status: 'ok',
    last_output: '扫描 7 个项目，命中 1 条（曜能光伏专利无效宣告请求），已推送消息中心。',
    created_at: iso('2026-11-02T09:00:00+08:00'), created_by: U.wangtao.id,
  });
  await ins('scheduled_tasks', {
    id: uuid(), name: '每周五整理周报草稿', description: '每周五 16:00 汇总本周项目进展，生成周报草稿待本人确认。',
    enabled: false, mode: 'agent', frequency: 'week', weekday: 5, hour: 16, minute: 0, scope: 'personal',
    owner_id: U.wangtao.id, agent_id: personalAgentId, last_run_at: iso('2026-12-04T16:00:00+08:00'), last_status: 'ok',
    last_output: '已生成本周 2 条周报草稿，等待确认。', created_at: iso('2026-11-02T09:10:00+08:00'), created_by: U.wangtao.id,
  });

  // ---------- 总结
  console.log('\n=== 演示数据写入完成 ===');
  const order = ['oa_users', 'user_groups', 'industry_tracks', 'companies', 'funds', 'investors', 'projects', 'fund_transactions',
    'project_votes', 'weekly_reports', 'approval_flows', 'leave_requests', 'business_trips', 'travel_orders',
    'expense_claims', 'attendance_records', 'calendar_events', 'kb_entries', 'frontier_items', 'scientist_profiles',
    'ai_agents', 'ai_token_usage', 'assistant_messages', 'ops_projects', 'team_polls', 'operation_logs'];
  for (const k of order) if (counts[k]) console.log(`  ${k.padEnd(24)} ${counts[k]}`);
  const [u] = await sql`SELECT count(*)::int AS n FROM oa_users`;
  console.log(`\n账号总数：${u.n}（口令统一 ${PASSWORD}）`);
  await sql.end();
}

main().catch(async (err) => {
  console.error('演示数据写入失败：', err);
  try { await sql.end(); } catch {}
  process.exit(1);
});
