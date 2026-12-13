#!/usr/bin/env node
// 对话登记问答冒烟：用真实库和基模跑几段问答，只走到“预填表单”，不提交、不写业务表，结束后删除本次会话。
// 用法：在本系统目录下 node scripts/qy-guide-smoke.mjs ["一句话" ...]
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

const envFile = path.join(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
process.env.QY_GUIDE_DEBUG ||= '1';
const { guideTurn } = await import('../lib/qy/guide.js');
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const [user] = await sql`SELECT id, username, full_name, role FROM oa_users WHERE role = 'super_admin' AND status = 'active' ORDER BY created_at LIMIT 1`;
const openers = process.argv.slice(2).length ? process.argv.slice(2) : [
  '帮我新添加一个项目的合同',
  '登记一个新项目，项目名叫冒烟测试主数据治理，负责人张三，已经签了合同，合同金额 80 万',
  '有一笔回款到账了，30 万，今天到的',
  '把驾驶舱项目改成已完成',
];
const ids = [];
for (const text of openers) {
  const t0 = Date.now();
  const r = await guideTurn(sql, user, { text });
  ids.push(r.session_id);
  console.log(`\n【${text}】 ${Date.now() - t0}ms`);
  console.log(`  场景：${r.scene?.title || '—'}  状态：${r.status}  追问：${r.ask || '—'}`);
  console.log(`  回复：${r.reply}`);
  if (r.filled?.length) console.log(`  已填：${r.filled.map((f) => `${f.label}=${f.value}`).join('；')}`);
  if (r.chips?.length) console.log(`  选项：${r.chips.map((c) => c.label).slice(0, 6).join(' | ')}`);
}
await sql`DELETE FROM qy_chat_sessions WHERE id = ANY(${ids})`;
await sql.end();
