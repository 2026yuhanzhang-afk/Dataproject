import fs from 'node:fs';

const BASE = 'http://127.0.0.1:3001/api';
const token = fs.readFileSync('/root/.dsh/aivestor-token', 'utf8').trim();
const H = { 'content-type': 'application/json', authorization: 'Bearer ' + token };

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { status: res.status, json };
}

const out = [];
const log = (k, v) => { out.push(`${k}: ${v}`); console.log(`${k}: ${v}`); };

const t0 = Date.now();
const ov = await call('/sysadmin/overview');
log('overview', `status=${ov.status} isAdmin=${ov.json?.data?.isAdmin} issues=${ov.json?.data?.issues?.length} memory=${ov.json?.data?.memory?.length}`);

const created = await call('/sysadmin/issues', {
  method: 'POST',
  body: {
    title: '[自测] 系统管理员 P1 链路验证',
    detail: '这是一条自动化自测数据：验证问题台账、Harness 诊断、记忆沉淀、迭代日志四个环节是否连通。',
    severity: 'low',
    page: 'sysadmin',
    context: { from: 'test-sysadmin.mjs' },
  },
});
log('create', `status=${created.status} id=${created.json?.data?.id || '-'}`);
const id = created.json?.data?.id;
if (!id) { console.log(out.join('\n')); process.exit(1); }

const t1 = Date.now();
const reply = await call(`/sysadmin/issues/${id}/reply`, { method: 'POST', body: { text: '' } });
log('reply', `status=${reply.status} engine=${reply.json?.data?.message?.engine} runtime=${reply.json?.data?.message?.runtimeMs}ms wall=${Date.now() - t1}ms memoriesAdded=${reply.json?.data?.memoriesAdded}`);
const content = String(reply.json?.data?.message?.content || '');
log('reply-head', content.replace(/\s+/g, ' ').slice(0, 220));

const detail = await call(`/sysadmin/issues/${id}`);
log('messages', `${detail.json?.data?.messages?.length} 条, 状态=${detail.json?.data?.issue?.status}`);

const ov2 = await call('/sysadmin/overview');
log('after', `memory=${ov2.json?.data?.memory?.length} iterations=${ov2.json?.data?.iterations?.length}`);
const mem = (ov2.json?.data?.memory || [])[0];
if (mem) log('memory-first', `${mem.kind}/${mem.status}: ${mem.content.slice(0, 120)}`);

console.log('\nTEST_ISSUE_ID=' + id);
console.log('TOTAL_MS=' + (Date.now() - t0));
