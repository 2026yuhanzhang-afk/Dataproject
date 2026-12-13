// 团队知识库目录（v114）：旧文档按标题归位规则
import test from 'node:test';
import assert from 'node:assert/strict';
import { placeByTitle } from '../lib/kb-libs.js';

test('旧文档按标题归入默认知识库，未命中进知识中转站', () => {
  assert.equal(placeByTitle('项目启动会PPT模板'), '02 标准模板库');
  assert.equal(placeByTitle('任意标题', '09'), '02 标准模板库');
  assert.equal(placeByTitle('00_总则_交付阶段规范'), '01 交付方法论');
  assert.equal(placeByTitle('某项目复盘总结'), '05 复盘经验库');
  assert.equal(placeByTitle('数据质量管理规范'), '数据治理');
  assert.equal(placeByTitle('管报数据演示demo'), '04 典型案例库');
  assert.equal(placeByTitle('随便一份'), '知识中转站');
});
