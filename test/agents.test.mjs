// 乔天 Agent 层定义（ADR-23）
import test from 'node:test';
import assert from 'node:assert/strict';
import { QY_AGENTS, QY_AGENT_BY_KEY, SYSADMIN_AGENT, defaultAgentKeys } from '../lib/qy/agents.js';

test('Agent 层 = 交付域 6 个 + 售前顾问、经营助理、知识管家 + 系统管理员', () => {
  const delivery = QY_AGENTS.filter((a) => a.domain === '交付').map((a) => a.name);
  assert.deepEqual(delivery, ['诊断专家', '蓝图架构师', '实施顾问', '质量稽核', '整改督办', '通用助手']);
  assert.deepEqual(QY_AGENTS.filter((a) => a.domain !== '交付').map((a) => a.name), ['售前顾问', '经营助理', '知识管家']);
  assert.equal(SYSADMIN_AGENT.name, '系统管理员');
  assert.equal(new Set(QY_AGENTS.map((a) => a.key)).size, QY_AGENTS.length);
  assert.ok(QY_AGENTS.every((a) => a.focus && a.desc && a.offline && a.commands.length));
  assert.ok(!QY_AGENTS.some((a) => /投研|尽调|法务/.test(a.name)));
});

test('新项目默认 Agent：合同前偏售前，进行中偏交付，都有知识管家', () => {
  for (const st of ['合同前', '进行中', undefined]) {
    const keys = defaultAgentKeys(st);
    assert.ok(keys.includes('kb'));
    assert.ok(keys.every((k) => QY_AGENT_BY_KEY[k]));
  }
  assert.ok(defaultAgentKeys('合同前').includes('presales'));
  assert.ok(defaultAgentKeys('进行中').includes('diagnose'));
});
