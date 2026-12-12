// 演示数据（全部为虚构的“示例”客户），用于本地开发与演示彩排。走与简道云导入相同的通道，可重复执行。
// 用法：node scripts/qy-seed-demo.mjs
import 'dotenv/config';
import postgres from 'postgres';
import { importJdy } from '../lib/qy/jdy-import.js';

const P = (id, name, company, stage, industry, progress, start, end) => ({ 数据ID: id, 项目名称: name, 客户名称: company, 项目阶段: stage, 所属行业: industry, 进度: progress, 计划开始: start, 计划结束: end });
const C = (id, no, title, company, project, amount, date) => ({ 数据ID: id, 合同编号: no, 合同名称: title, 客户名称: company, 项目名称: project, 合同金额: amount, 签订日期: date });
const R = (id, no, inst, amount, date, payer) => ({ 数据ID: id, 合同编号: no, 期次: inst, 回款金额: amount, 到账日期: date, 付款方: payer });
const I = (id, no, inst, amount, date) => ({ 数据ID: id, 合同编号: no, 期次: inst, 开票金额: amount, 开票日期: date, 发票号: `FP${id}` });
const K = (id, project, amount, date) => ({ 数据ID: id, 项目名称: project, 成本类别: '人工', 金额: amount, 日期: date });
const y = new Date().getFullYear();

const sheets = {
  projects: [
    P('demo-p1', '示例能源集团数据治理一期', '示例能源集团', '进行中', '能源', 60, `${y}-03-01`, `${y + 1}-02-28`),
    P('demo-p2', '示例制造主数据治理', '示例制造股份', '进行中', '制造', 35, `${y}-09-01`, `${y + 1}-04-30`),
    P('demo-p3', '示例城投 DCMM 贯标诊断', '示例城投集团', '合同前', '城投', 15, `${y}-11-01`, `${y + 1}-01-31`),
    P('demo-p4', '示例银行数据标准运营', '示例农商银行', '进行中', '金融', 90, `${y - 1}-06-01`, `${y}-12-31`),
  ],
  contracts: [
    C('demo-c1', 'QY-DEMO-001', '示例能源数据治理一期合同', '示例能源集团', '示例能源集团数据治理一期', 1800000, `${y}-02-20`),
    C('demo-c2', 'QY-DEMO-002', '示例制造主数据治理合同', '示例制造股份', '示例制造主数据治理', 960000, `${y}-08-25`),
    C('demo-c3', 'QY-DEMO-003', '示例城投 DCMM 诊断合同', '示例城投集团', '示例城投 DCMM 贯标诊断', 380000, `${y}-10-28`),
    C('demo-c4', 'QY-DEMO-004', '示例银行数据标准运营合同', '示例农商银行', '示例银行数据标准运营', 650000, `${y - 1}-05-20`),
  ],
  invoices: [
    I('demo-i1', 'QY-DEMO-001', 1, 540000, `${y}-03-05`), I('demo-i2', 'QY-DEMO-001', 2, 540000, `${y}-08-10`),
    I('demo-i3', 'QY-DEMO-002', 1, 288000, `${y}-09-05`), I('demo-i4', 'QY-DEMO-004', 3, 195000, `${y}-06-15`),
  ],
  receipts: [
    R('demo-r1', 'QY-DEMO-001', 1, 540000, `${y}-03-20`, '示例能源集团'), R('demo-r2', 'QY-DEMO-001', 2, 540000, `${y}-09-01`, '示例能源集团'),
    R('demo-r3', 'QY-DEMO-002', 1, 288000, `${y}-09-20`, '示例制造股份'), R('demo-r4', 'QY-DEMO-004', 3, 195000, `${y}-07-02`, '示例农商银行'),
  ],
  costs: [
    K('demo-k1', '示例能源集团数据治理一期', 820000, `${y}-11-30`), K('demo-k2', '示例制造主数据治理', 300000, `${y}-11-30`),
    K('demo-k3', '示例城投 DCMM 贯标诊断', 60000, `${y}-11-30`), K('demo-k4', '示例银行数据标准运营', 410000, `${y}-11-30`),
  ],
};

const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
try {
  const r = await importJdy(sql, sheets, { actor: 'qy-seed-demo' });
  console.log(JSON.stringify(r));
  await sql`UPDATE companies SET short_name = regexp_replace(full_name, '(集团|股份|农商银行)$', '') WHERE full_name LIKE '示例%' AND short_name IS NULL`;
} finally {
  await sql.end();
}
