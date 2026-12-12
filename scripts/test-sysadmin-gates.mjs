import fs from 'node:fs';

const BASE = 'http://127.0.0.1:3001/api';
const token = fs.readFileSync('/root/.dsh/aivestor-token', 'utf8').trim();
const H = { 'content-type': 'application/json', authorization: 'Bearer ' + token };

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(BASE + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 200) }; }
  return { status: res.status, json };
}
const log = (k, v) => console.log(`${k}: ${v}`);

const ov = await call('/sysadmin/overview');
const mem = (ov.json?.data?.memory || [])[0];
if (!mem) { console.log('no memory rows'); process.exit(0); }
log('memory-before', `${mem.status} | ${mem.content.slice(0, 50)}`);

const up = await call(`/sysadmin/memory/${mem.id}`, { method: 'PATCH', body: { status: 'active' } });
log('adopt', `status=${up.status} -> ${up.json?.data?.status}`);
const back = await call(`/sysadmin/memory/${mem.id}`, { method: 'PATCH', body: { status: 'pending' } });
log('back-to-pending', `status=${back.status} -> ${back.json?.data?.status}`);

const tmp = await call('/sysadmin/issues', { method: 'POST', body: { title: '[临时] 删除链路测试', detail: '', severity: 'low' } });
log('tmp-create', `status=${tmp.status} id=${tmp.json?.data?.id || '-'}`);
const del = await call(`/sysadmin/issues/${tmp.json.data.id}`, { method: 'DELETE' });
log('tmp-delete', `status=${del.status} id=${del.json?.data?.id || '-'}`);
const gone = await call(`/sysadmin/issues/${tmp.json.data.id}`);
log('tmp-after', `expect 404 -> ${gone.status}`);

const iters = await call('/sysadmin/iterations');
log('iterations', `${iters.status} n=${iters.json?.data?.length}`);
if (iters.json?.data?.[0]) {
  const i = iters.json.data[0];
  log('iter-first', `trigger=${i.trigger} status=${i.status} engine=${i.engine} ms=${i.runtime_ms} summary=${String(i.summary).slice(0, 60)}`);
}
