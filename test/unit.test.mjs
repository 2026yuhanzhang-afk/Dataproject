// 纯函数单元测试：不需要数据库
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePayload, extractionPrompt } from '../lib/qy/form-schema.js';
import { cnToNumber, extractAmount, extractDate, extractInstallment, detectIntent, normalizeStage } from '../lib/qy/intent.js';
import { keywords } from '../lib/qy/knowledge.js';
import { listMigrations } from '../lib/qy/migrator.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const fields = [
  { key: 'contract_id', label: '合同', type: 'ref:contract', required: true },
  { key: 'amount', label: '金额', type: 'money', required: true, min: 0.01 },
  { key: 'received_date', label: '到账日期', type: 'date', required: true },
  { key: 'installment', label: '期次', type: 'integer', min: 1 },
  { key: 'stage', label: '阶段', type: 'enum', options: ['诊断', '蓝图'] },
];

test('表单校验：合法输入归一化，多余字段被丢弃', () => {
  const { values, errors } = validatePayload(fields, {
    contract_id: '7d0e8a52-1f2b-4c3d-9e8f-0a1b2c3d4e5f', amount: '300,000.456', received_date: '2026-12-12', installment: '2', evil: 'DROP TABLE',
  });
  assert.deepEqual(errors, []);
  assert.equal(values.amount, 300000.46);
  assert.equal(values.installment, 2);
  assert.equal(values.stage, null);
  assert.equal('evil' in values, false);
});

test('表单校验：必填、日期、枚举、下限', () => {
  const { errors } = validatePayload(fields, { amount: 0, received_date: '2026-02-30', stage: '运营' });
  const keys = errors.map((e) => e.key).sort();
  assert.deepEqual(keys, ['amount', 'contract_id', 'received_date', 'stage']);
});

test('抽取提示词由同一份字段定义生成', () => {
  const p = extractionPrompt({ title: '回款登记', risk_level: 'L2', fields });
  assert.match(p, /回款登记/);
  assert.match(p, /amount（金额，money，必填）/);
  assert.match(p, /可选：诊断\/蓝图/);
});

test('中文数字与金额抽取', () => {
  assert.equal(cnToNumber('三十'), 30);
  assert.equal(cnToNumber('三十五万'), 350000);
  assert.equal(cnToNumber('一百二十万五千'), 1205000);
  assert.equal(extractAmount('第二笔回款 30 万今天到账了'), 300000);
  assert.equal(extractAmount('回款三十万到了'), 300000);
  assert.equal(extractAmount('到账 1,200,000 元'), 1200000);
  assert.equal(extractAmount('合同额 12.5万'), 125000);
});

test('日期与期次抽取', () => {
  const now = new Date(2026, 11, 12);
  assert.equal(extractDate('今天到账', now), '2026-12-12');
  assert.equal(extractDate('昨天到账', now), '2026-12-11');
  assert.equal(extractDate('12月3日到账', now), '2026-12-03');
  assert.equal(extractDate('2026-11-30 到账', now), '2026-11-30');
  assert.equal(extractInstallment('第二笔回款'), 2);
  assert.equal(extractInstallment('第3期'), 3);
});

test('意图识别', () => {
  assert.equal(detectIntent('A 客户第二笔回款 30 万今天到账了'), 'receipt.register');
  assert.equal(detectIntent('和华东能源签约了，合同额 100 万'), 'contract.register');
  assert.equal(detectIntent('华东能源数据治理一期进入蓝图阶段'), 'project.advance');
  assert.equal(detectIntent('华东能源数据治理一期项目已完成'), 'project.advance');
  assert.equal(detectIntent('今天天气不错'), null);
  assert.equal(normalizeStage('验收通过了'), '已完成');
  assert.equal(normalizeStage('已经开始实施'), '进行中');
});

test('知识检索关键词切分', () => {
  const k = keywords('之前能源行业的主题域是怎么划分的');
  assert.ok(k.includes('能源'));
  assert.ok(k.includes('主题'));
  assert.ok(!k.includes('之前'));
});

test('迁移执行器拒绝重复版本号与不合规文件名', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
  fs.writeFileSync(path.join(dir, 'v100_a.sql'), 'select 1;');
  fs.writeFileSync(path.join(dir, 'v100_b.sql'), 'select 2;');
  assert.throws(() => listMigrations(dir), /版本号重复/);
  fs.rmSync(path.join(dir, 'v100_b.sql'));
  fs.writeFileSync(path.join(dir, 'V101-Bad.sql'), 'select 3;');
  assert.throws(() => listMigrations(dir), /文件名不合规/);
});

test('仓库内迁移文件全部合规且无重号', () => {
  const list = listMigrations(path.join(import.meta.dirname, '..', 'db', 'migrations'));
  assert.ok(list.length >= 6);
  assert.equal(list[0].version, 100);
});
