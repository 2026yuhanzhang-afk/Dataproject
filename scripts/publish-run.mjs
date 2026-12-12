#!/usr/bin/env node
/* 发布执行器 —— 独立进程跑，不寄生在 Web 服务里。

   为什么必须独立：发布最后一步是 `pm2 reload aivestor`，而如果发布逻辑写在
   aivestor 进程里，reload 会把这个进程连同它正在处理的 HTTP 请求一起干掉，
   于是「探活 → 失败回滚 → 写部署标记 → 写迭代日志」全部丢失，前端只会看到
   连接被重置（curl 000）。第一次真实发布就是这么断的。

   现在的分工：
     - Web 侧 POST /api/sysadmin/publish 只负责 spawn 本脚本并立刻返回；
     - 本脚本写 /opt/aivestor/data/publish-last.json，前端轮询读它；
     - cron 夜间发布可以直接跑本脚本，完全不依赖 Web 服务是否活着。

   用法：
     node scripts/publish-run.mjs [--skip-if-unchanged] [--trigger=manual|cron] */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SRC_DIR = String(process.env.AIVESTOR_SRC_DIR || '/opt/aivestor-src');
const APP_DIR = String(process.env.AIVESTOR_APP_DIR || '/opt/aivestor');
const PM2_NAME = String(process.env.AIVESTOR_PM2_NAME || 'aivestor');
const PORT = Number(process.env.PORT || 3001);
const STATE_FILE = path.join(APP_DIR, 'data', 'publish-last.json');

const argv = process.argv.slice(2);
const SKIP_IF_UNCHANGED = argv.includes('--skip-if-unchanged');
const TRIGGER = (argv.find((a) => a.startsWith('--trigger=')) || '--trigger=manual').split('=')[1];
const DRY = argv.includes('--dry-run');

/* 只属于服务器、不能从源码仓库覆盖过来的路径 */
const KEEP = [
  'node_modules/', 'data/', '.env', '.env.*', '.git/', '.dsh/',
  'public/uploads/', 'public/vendor/', 'logs/', '*.log',
];

const startedAt = Date.now();
const state = { ok: null, pid: process.pid, trigger: TRIGGER, sha: '', skipped: false, rolledBack: false, error: '', log: [], startedAt: new Date().toISOString() };

/* 兜底：万一还是被当成应用子进程（PM2 的 treekill 会先 SIGTERM 再 SIGKILL），
   忽略 SIGTERM/SIGHUP 至少能撑过收尾，把状态与回滚跑完。 */
for (const sig of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
  try { process.on(sig, () => console.log(`收到 ${sig}，忽略并继续收尾`)); } catch { /* 平台不支持就算了 */ }
}

/* 每次状态变化都原子落盘：先写临时文件再 rename，读的一侧永远看不到半个 JSON */
function save() {
  state.runtimeMs = Date.now() - startedAt;
  state.updatedAt = new Date().toISOString();
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) {
    console.error('写状态文件失败', e.message);
  }
}

const note = (msg) => {
  /* 日志时间用服务器本地时区。原来用 toISOString() 取的是 UTC，
     服务器是 Asia/Shanghai，于是 10:17 的操作会记成 02:17，排查时对不上。
     startedAt/updatedAt 仍保留 ISO（机器读），只有给人看的这行用本地时间。 */
  const now = new Date();
  const hhmmss = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  const line = `[${hhmmss}] ${msg}`;
  state.log.push(line);
  console.log(line);
  save();
};

async function sh(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { maxBuffer: 32 * 1024 * 1024, timeout: 180000, ...opts });
    return { ok: true, out: String(stdout || ''), err: String(stderr || '') };
  } catch (e) {
    return { ok: false, out: String(e.stdout || ''), err: String(e.stderr || e.message || '') };
  }
}

const git = (args) => sh('git', args, { cwd: SRC_DIR });

async function health(tries = 25, gap = 1200) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body && body.ok) return { ok: true, tries: i };
      }
    } catch { /* 还在重启 */ }
    await new Promise((r) => setTimeout(r, gap));
  }
  return { ok: false };
}

async function snapshot() {
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const file = path.join(path.dirname(APP_DIR), `aivestor-code-${stamp}.tar.gz`);
  const r = await sh('tar', ['-czf', file, '--exclude=node_modules', '--exclude=data', '--exclude=.git', '-C', APP_DIR, '.']);
  return r.ok ? file : '';
}

async function main() {
  save();
  note(`发布开始（触发：${TRIGGER}${SKIP_IF_UNCHANGED ? '，无新提交则跳过' : ''}${DRY ? '，演练' : ''}）`);

  const fetch = await git(['fetch', 'origin', '--prune']);
  if (!fetch.ok) throw new Error(`拉取远端失败：${fetch.err.slice(0, 400)}`);

  const target = (await git(['rev-parse', 'origin/main'])).out.trim();
  if (!target) throw new Error('拿不到 origin/main');
  note(`目标提交 ${target.slice(0, 7)}`);

  const marker = path.join(APP_DIR, 'data', 'deployed-commit.txt');
  let deployed = '';
  try { deployed = fs.readFileSync(marker, 'utf8').trim(); } catch { deployed = ''; }
  if (SKIP_IF_UNCHANGED && deployed === target) {
    state.ok = true; state.skipped = true; state.sha = target;
    note('线上已经是这个提交，跳过');
    return;
  }

  const cur = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim();
  if (cur !== 'main') {
    const co = await git(['checkout', 'main']);
    if (!co.ok) throw new Error(`切到 main 失败：${co.err.slice(0, 300)}`);
  }
  const pull = await git(['merge', '--ff-only', 'origin/main']);
  if (!pull.ok) throw new Error(`main 快进失败（本地 main 有分叉，需人工处理）：${pull.err.slice(0, 300)}`);

  if (DRY) {
    const dry = await sh('rsync', ['-a', '--dry-run', '--itemize-changes',
      ...KEEP.flatMap((p) => ['--exclude', p]), `${SRC_DIR}/`, `${APP_DIR}/`]);
    state.ok = true; state.sha = target;
    note(`演练完成，变更条目 ${String(dry.out).trim().split('\n').filter(Boolean).length} 条`);
    return;
  }

  const backup = await snapshot();
  note(backup ? `代码快照 ${path.basename(backup)}` : '⚠️ 快照失败，本次不具备自动回滚能力');

  const rsync = await sh('rsync', ['-a', '--itemize-changes', ...KEEP.flatMap((p) => ['--exclude', p]), `${SRC_DIR}/`, `${APP_DIR}/`]);
  if (!rsync.ok) throw new Error(`同步失败：${rsync.err.slice(0, 400)}`);
  const changed = String(rsync.out || '').split('\n').filter((l) => /^[<>ch]/.test(l.trim())).length;
  note(`同步完成，${changed} 个条目有变化`);

  const reload = await sh('pm2', ['reload', PM2_NAME, '--update-env'], { cwd: APP_DIR });
  if (!reload.ok) note(`⚠️ pm2 reload 返回非零：${reload.err.slice(0, 300)}`);
  note('pm2 reload 已下发，开始探活');

  const h = await health();
  if (!h.ok) {
    note('❌ 探活失败，开始回滚');
    if (backup) {
      await sh('tar', ['-xzf', backup, '-C', APP_DIR]);
      await sh('pm2', ['reload', PM2_NAME, '--update-env'], { cwd: APP_DIR });
      const again = await health();
      state.rolledBack = true;
      note(again.ok ? '已回滚，服务恢复' : '回滚后仍未探活成功，需人工介入');
    }
    throw new Error('reload 后探活失败');
  }
  note(`探活通过（第 ${h.tries + 1} 次，约 ${Math.round((h.tries * 1.2) * 10) / 10}s）`);

  try {
    fs.writeFileSync(marker, `${target}\n`, 'utf8');
    note('部署标记已更新');
  } catch { note('⚠️ 写部署标记失败'); }

  state.ok = true;
  state.sha = target;
  note('发布成功');
}

main()
  .catch((e) => {
    state.ok = false;
    state.error = String(e.message || e).slice(0, 800);
    note(`发布失败：${state.error}`);
  })
  .finally(() => {
    state.finishedAt = new Date().toISOString();
    save();
  });
