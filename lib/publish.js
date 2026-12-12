/* 「系统管理员」P2 —— 发布（把 main 的已批准变更发到生产）。

   语义定死一句话：**发布只发 main，nightly 永远不会被自动发布碰到。**
   于是「夜间自动发布」和「早上看 diff 再合并」不冲突 —— 凌晨 3:40 跑的是
   「main 有新提交就发」，而 nightly 要往前走必须有人点批准并手动合并进 main。

   为什么真正的发布逻辑不在这里：发布最后一步是 `pm2 reload aivestor`，
   而这个 Web 服务本身就叫 aivestor。同步执行的话，reload 会把正在处理请求的
   进程一起杀掉，响应断在半路（curl 000），reload 之后的探活、回滚、写标记、
   写迭代日志全部丢失。第一次真实发布就是这么断的。

   所以这里只做三件事：
     1. 起一个独立进程跑 scripts/publish-run.mjs（detached，自成进程组）；
     2. 立刻返回，前端轮询 /publish/status；
     3. 状态读 /opt/aivestor/data/publish-last.json（脚本原子写入）。 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const SRC_DIR = () => String(process.env.AIVESTOR_SRC_DIR || '/opt/aivestor-src').trim();
const APP_DIR = () => String(process.env.AIVESTOR_APP_DIR || '/opt/aivestor').trim();
const STATE_FILE = () => path.join(APP_DIR(), 'data', 'publish-last.json');
const SCRIPT = () => path.join(APP_DIR(), 'scripts', 'publish-run.mjs');
const RUNNING_WINDOW_MS = 15 * 60 * 1000;

/* 判「是否在跑」不能只看时间窗口：执行器被 treekill 掉之后，状态文件会永久停在
   ok:null，于是 15 分钟内所有发布请求都被 409 挡住。有 pid 就按 pid 存活判断，
   没有 pid（老状态文件）才退回时间窗口。 */
function alive(pid) {
  const n = Number(pid);
  if (!Number.isFinite(n) || n <= 0) return false;
  try { process.kill(n, 0); return true; } catch { return false; }
}

function readState() {
  try {
    const st = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'));
    const running = st.ok === null && (st.pid ? alive(st.pid) : (Date.now() - new Date(st.startedAt || 0).getTime()) < RUNNING_WINDOW_MS);
    return { ...st, running };
  } catch {
    return { ok: null, running: false, log: [], sha: '', skipped: false, rolledBack: false, error: '' };
  }
}

function writeState(st) {
  const file = STATE_FILE();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function launch(argv) {
  const script = SCRIPT();
  if (!fs.existsSync(script)) throw new Error(`发布执行器不存在：${script}（先同步一次代码再来）`);
  const logFile = path.join(APP_DIR(), 'data', 'publish.log');
  /* 必须 setsid + 后台化，不能直接 spawn。
     PM2 在 reload/restart 时用 treekill 收掉被管进程的**整棵子进程树**，
     而执行器要是应用的子进程，就会在它自己触发的 reload 里被杀掉 ——
     实测就卡在「同步完成」之后，reload 之后的探活、回滚、写标记全丢。
     走 `sh -c 'setsid ... &'`：sh 立刻退出，node 被 init 收养（PPID=1），
     不再是应用的子进程，treekill 找不到它。 */
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  const cmd = `setsid nohup ${q(process.execPath)} ${q(script)} ${argv.map(q).join(' ')} >> ${q(logFile)} 2>&1 &`;
  const child = spawn('/bin/sh', ['-c', cmd], {
    cwd: APP_DIR(),
    detached: true,
    stdio: 'ignore',
    env: { ...process.env },
  });
  child.unref();
  return child.pid;
}

export default function registerPublish(app, { sql, auth, wrap }) {
  const adminOnly = (req, res) => {
    const role = String((req.user || {}).role || '');
    if (!['super_admin', 'admin'].includes(role)) {
      res.status(403).json({ error: '只有系统管理员可以发布' });
      return false;
    }
    return true;
  };

  const gitOut = (args, opts = {}) => new Promise((resolve) => {
    execFile('git', args, { maxBuffer: 16 * 1024 * 1024, timeout: 60000, ...opts }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
  });

  /* 发布前看清楚会发生什么：目标 sha、有多少文件会变、服务器本地漂移 */
  app.get('/api/sysadmin/publish/preview', auth, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    await gitOut(['fetch', 'origin'], { cwd: SRC_DIR() });
    const main = (await gitOut(['rev-parse', 'origin/main'], { cwd: SRC_DIR() })).trim();
    const nightly = (await gitOut(['rev-parse', 'origin/nightly'], { cwd: SRC_DIR() })).trim();
    const changed = (await gitOut(['diff', '--name-only', 'main..origin/main'], { cwd: SRC_DIR() })).trim();
    const aheadRaw = (await gitOut(['rev-list', '--count', 'origin/main..origin/nightly'], { cwd: SRC_DIR() })).trim();
    const driftRaw = (await gitOut(['-C', APP_DIR(), 'status', '--porcelain'])).trim();
    const driftLines = driftRaw ? driftRaw.split('\n').filter((l) => !/node_modules|^.. data\//.test(l)) : [];
    let deployed = '';
    try { deployed = fs.readFileSync(path.join(APP_DIR(), 'data', 'deployed-commit.txt'), 'utf8').trim(); } catch { deployed = ''; }
    res.json({
      data: {
        main,
        nightly,
        live: deployed,
        pending: Boolean(main) && main !== deployed,
        nightlyAhead: Number(aheadRaw) || 0,
        changedFiles: changed ? changed.split('\n').filter(Boolean).slice(0, 40) : [],
        serverDrift: { tracked: true, count: driftLines.length, sample: driftLines.slice(0, 15) },
        state: readState(),
      },
    });
  }));

  app.get('/api/sysadmin/publish/status', auth, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const st = readState();
    /* 发布完成且还没记账的，补一条迭代日志。用 recorded 标记保证只记一次。 */
    if (st.ok !== null && !st.recorded && st.finishedAt) {
      try {
        writeState({ ...st, recorded: true });
        await sql`
          INSERT INTO sys_iterations (trigger, status, summary, engine, runtime_ms, files_changed, commit_sha, test_result, detail, finished_at)
          VALUES ('publish', ${st.ok ? (st.skipped ? 'skipped' : 'ok') : 'failed'},
                  ${`${st.trigger === 'cron' ? '夜间发布' : '手动发布'} · ${st.skipped ? '无新提交' : (st.ok ? '成功' : '失败')}`.slice(0, 200)},
                  'publish-run', ${Number(st.runtimeMs) || 0}, 0, ${String(st.sha || '').slice(0, 60)},
                  ${JSON.stringify({ rolledBack: Boolean(st.rolledBack) })}::jsonb,
                  ${((st.error ? `错误：${st.error}\n` : '') + (st.log || []).join('\n')).slice(0, 8000)},
                  now())`;
      } catch { /* 记账失败不影响发布结果 */ }
    }
    res.json({ data: st });
  }));

  const start = async (req, res, argv) => {
    const st = readState();
    if (st.running) return res.status(409).json({ error: '上一次发布还在跑，等它结束', data: st });
    try {
      const pid = launch(argv);
      res.json({ data: { started: true, pid } });
    } catch (e) {
      res.status(500).json({ error: String(e.message || e) });
    }
  };

  /* 手动发布：人在页面上点，走登录态 */
  app.post('/api/sysadmin/publish', auth, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    await start(req, res, ['--trigger=manual']);
  }));

  /* 夜间发布：cron 调用，没有登录态；没有新提交就直接跳过，不白 reload 一次 */
  app.post('/api/sysadmin/publish/nightly', wrap(async (req, res) => {
    const token = String(req.headers['x-nightly-token'] || '');
    const expected = String(process.env.AIVESTOR_NIGHTLY_TOKEN || '');
    if (!expected || !token || token !== expected) {
      return res.status(403).json({ error: '夜间发布令牌不正确' });
    }
    await start(req, res, ['--trigger=cron', '--skip-if-unchanged']);
  }));
}
