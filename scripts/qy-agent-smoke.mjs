#!/usr/bin/env node
// Agent 层冒烟：按 lib/qy/agents.js 的定义拼提示词，经协同引擎（Harness 优先、回落基模）真实问一句，不写任何业务表、不发群消息。
// 用法：在本系统目录下 node scripts/qy-agent-smoke.mjs [agentKey ...]，默认 ops diagnose kb
//       带附件：node scripts/qy-agent-smoke.mjs --file <文件路径> [--ask "问题"] [agentKey]（模拟在群里发附件并 @Agent）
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
const { QY_AGENT_BY_KEY, agentCommandsText } = await import('../lib/qy/agents.js');
const { buildCollabSystem, liveAgentReply } = await import('../lib/collab-agent.js');
const { extractFileText } = await import('../lib/file-text.js');
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
const [project] = await sql`SELECT p.id, p.name, p.stage, p.pm_name, co.full_name AS company_name FROM projects p
  LEFT JOIN companies co ON co.id = p.company_id WHERE p.biz_line = 'dg' AND p.stage = '进行中' ORDER BY p.updated_at DESC NULLS LAST LIMIT 1`;
// 以超级管理员身份调用，Harness 才会拿到令牌去读台账（和真实用户在群里 @ Agent 一样）
const [admin] = await sql`SELECT id FROM oa_users WHERE role = 'super_admin' AND status = 'active' ORDER BY created_at LIMIT 1`;
const QUESTIONS = {
  ops: '这个项目合同额多少、已经回款多少、还能回多少？',
  diagnose: '这个项目做现状诊断，第一周应该先做哪几件事？',
  kb: '你能帮这个项目做什么？',
  presales: '一个 80 万左右的主数据治理项目，报价和人天大概怎么估？',
};
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); if (i < 0) return ''; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const file = opt('--file');
const ask = opt('--ask');
let fileBlock = '';
if (file) {
  const t0 = Date.now();
  const r = await extractFileText(file, path.basename(file), { maxChars: 12000 });
  console.log(`附件解析：${path.basename(file)} ${r.ok ? `成功，全文 ${r.chars} 字${r.pages ? `，${r.pages} 页` : ''}` : `失败：${r.error}`}（${Date.now() - t0}ms）`);
  if (r.ok) fileBlock = `\n\n以下是用户在对话中上传的附件内容，请基于附件回答，并在引用时注明出自哪个附件、第几页或哪个工作表：\n\n【附件（本条消息）：${path.basename(file)}】\n${r.text}`;
}
const keys = argv.length ? argv : (file ? ['general'] : ['ops', 'diagnose', 'kb']);
for (const key of keys) {
  const def = QY_AGENT_BY_KEY[key];
  if (!def) { console.log(`未知 Agent：${key}`); continue; }
  const system = buildCollabSystem({
    agentName: def.name, agentRole: def.role, focus: def.focus,
    scopeLine: `当前项目：${project?.name || '—'}；客户：${project?.company_name || '—'}；阶段：${project?.stage || '—'}；负责人：${project?.pm_name || '—'}。`,
    contextLines: [`你的职责：${def.desc}。`, agentCommandsText(def) ? `需要真实数据时优先用这些只读命令：${agentCommandsText(def)}。` : ''],
  });
  const text = (file ? (ask || '请概括这份附件的要点，列出 3 个关键数字或结论') : (QUESTIONS[key] || '你是谁，能帮我做什么？')) + fileBlock;
  const t0 = Date.now();
  const r = await liveAgentReply({ sql, userId: admin?.id || null, system, history: [], text, timeoutMs: 180000 });
  console.log(`\n【${def.name}】问：${text.slice(0, 80)}  ${Date.now() - t0}ms  引擎：${r.engine?.label || '—'}${r.degraded ? '（降级）' : ''}`);
  console.log(r.content ? r.content.slice(0, 700) : `失败：${r.error}`);
}
await sql.end();
