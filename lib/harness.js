import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findRunSession } from './dsh-usage.js';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decryptToolSecret } from './external-tools.js';

export const DSH_HARNESS_NAME = 'DeepSeek Harness';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');

export function expandPath(value) {
  return String(value || '')
    .replace(/%([^%]+)%/g, (_, name) => process.env[name] || process.env[name.toUpperCase()] || '')
    .replace(/\//g, path.sep);
}

/* DeepSeek 官方 API 的真实模型 id 只有 deepseek-flash / deepseek-v4-pro，
   历史上填过的别名（deepseek-chat、deepseek-v4-flash 等）统一归一到这里 */
const DSH_FLASH_ALIASES = new Set([
  '', 'deepseek-account', 'deepseek-chat', 'deepseek-reasoner',
  'deepseek-flash', 'deepseek-v4-flash',
  'deepseek-flash-vision-exp', 'deepseek-v4-flash-vision-exp',
]);
const DSH_PRO_ALIASES = new Set(['deepseek-pro', 'deepseek-v4-pro']);

export function dshModelOf(row) {
  const raw = String((row && row.model) || '').split('/').pop().trim();
  if (DSH_FLASH_ALIASES.has(raw)) return 'deepseek-flash';
  if (DSH_PRO_ALIASES.has(raw)) return 'deepseek-v4-pro';
  return raw;
}

export function aivestorBaseUrl() {
  return String(process.env.AIVESTOR_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`).replace(/\/+$/, '');
}

export function dshCommandOf(row) {
  const winDefault = process.platform === 'win32';
  return {
    command: expandPath(row.command || process.env.DSH_NODE || (winDefault ? 'D:\\program\\node24\\node.exe' : process.execPath)),
    runtime: expandPath(row.runtime || process.env.DSH_RUNTIME || (winDefault
      ? 'D:\\program\\dsh-runtime\\node_modules\\@deepseek-ai\\dsh\\lib\\bin.js'
      : path.join(ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))),
    workdir: expandPath(row.workdir || ROOT),
    profile: String(row.profile || 'aivestor'),
    home: expandPath(row.home || path.join(os.homedir(), '.dsh')),
    port: Number(row.port || 3080),
    skill: expandPath(row.skill_path || path.join(ROOT, '.dsh', 'skills', 'aivestor-oa', 'SKILL.md')),
  };
}

export function writeDshApiKeyPatch(row) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const id = String((row && row.id) || 'default').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) || 'default';
  const file = path.join(DATA_DIR, `dsh-api-key-${id}.patch.yml`);
  const content = [
    '- id: agent-default-model',
    '  name: "@deepseek-ai/dsh-agent-default-model"',
    '  config:',
    '    provider: deepseek-official',
    `    model: ${JSON.stringify(dshModelOf(row))}`,
    '    reasoningEffort: high',
    '',
  ].join('\n');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

export async function loadHarness(sql, idOrName = DSH_HARNESS_NAME) {
  const key = String(idOrName || '').trim();
  if (!key) return null;
  const rows = await sql`
    SELECT * FROM ai_harness_connections
    WHERE id::text = ${key} OR name = ${key}
    ORDER BY CASE WHEN id::text = ${key} THEN 0 ELSE 1 END, created_at
    LIMIT 1`;
  return rows[0] || null;
}

function headlessProfileOf(cmd) {
  const candidate = `${cmd.profile}-headless`;
  const candidateFile = path.join(cmd.home, 'profiles', candidate, 'cordis.patch.yml');
  if (fs.existsSync(candidateFile)) return candidate;
  const file = path.join(cmd.home, 'profiles', cmd.profile, 'cordis.patch.yml');
  if (fs.existsSync(file)) return cmd.profile;
  throw new Error(`DSH headless profile 不存在：${candidate}`);
}

function stripAnsi(value) {
  return String(value || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
}

/* 并发闸门：这台机器只有 1.9G 内存，一个 dsh 子进程就要一两百兆，同时起多个会互相
   抢内存（观察到的现象是 swap 被打满、调用变慢直到 150s 超时）。更要紧的是下面那个
   「共享令牌文件」——旧实现每个调用都会覆盖它、结束时再删掉，并发时会把别人刚写的
   令牌删掉，CLI 随即报「未登录或登录已失效」。默认 2 路并发，可用环境变量调。 */
const DSH_MAX_CONCURRENT = Math.max(1, Number(process.env.AIVESTOR_DSH_CONCURRENCY || 2) || 2);
let dshRunning = 0;
const dshWaiters = [];
function dshAcquire() {
  if (dshRunning < DSH_MAX_CONCURRENT) { dshRunning += 1; return Promise.resolve(); }
  return new Promise((resolve) => dshWaiters.push(resolve));
}
function dshRelease() {
  const next = dshWaiters.shift();
  if (next) next();          /* 名额直接转交，计数保持不变 */
  else dshRunning = Math.max(0, dshRunning - 1);
}

function tail(value, max = 1600) {
  const text = stripAnsi(value).trim();
  return text.length > max ? text.slice(-max) : text;
}

/* 超时必须把整棵进程树收掉。
   实测：应用 150s 超时返回后，dsh 进程还能再活 9 分钟、占 323MB —— child.kill()
   只给直接子进程发 SIGTERM，而 dsh 正在等工具调用，会忽略它继续跑。这台机器只有
   1.9G，漏一个进程就把 swap 打进 1G，下一个请求更慢，于是「越超时越超时」。
   做法：spawn 时 detached 让子进程自成进程组，超时先 SIGTERM 整组，3 秒后还在就 SIGKILL。 */
function killProcessTree(child, graceMs = 3000) {
  if (!child || child.pid == null) return;
  const signal = (sig) => {
    try { process.kill(-child.pid, sig); return true; } catch { /* 没有进程组，退回单杀 */ }
    try { child.kill(sig); return true; } catch { return false; }
  };
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  if (exited()) return;
  signal('SIGTERM');
  const timer = setTimeout(() => { if (!exited()) signal('SIGKILL'); }, Math.max(500, graceMs));
  if (timer.unref) timer.unref();
}

/* workdir 可选覆盖：默认用 Harness 连接上配的工作区（生产部署目录），
   系统管理员的「提案」需要在源码仓库 /opt/aivestor-src 里改文件并采 diff，
   那是另一个目录，所以单独放一个参数进来，不去动连接配置本身。 */
export async function runHarnessHeadless({ sql, row, prompt, userId, timeoutMs = 180000, workdir = '' }) {
  if (!row) throw new Error('Harness 不存在');
  if (String(row.status || '') !== 'active') throw new Error(`Harness 未启用：${row.name || row.id}`);
  const apiKey = decryptToolSecret(row.api_key_enc);
  if (!apiKey) throw new Error(`Harness 未配置 API Key：${row.name || row.id}`);

  const cmd = dshCommandOf(row);
  if (workdir) cmd.workdir = expandPath(workdir);
  if (!fs.existsSync(cmd.command)) throw new Error('DSH Node 24 不存在');
  if (!fs.existsSync(cmd.runtime)) throw new Error('DSH 运行时不存在');
  if (!fs.existsSync(cmd.workdir)) throw new Error('DSH 工作区不存在');
  const profile = headlessProfileOf(cmd);
  const patch = writeDshApiKeyPatch(row);

  let token = '';
  if (userId) {
    token = crypto.randomBytes(32).toString('hex');
    await sql`
      INSERT INTO oa_sessions (user_id, token, expires_at, user_agent)
      VALUES (${userId}, ${token}, ${new Date(Date.now() + 3600000)}, 'dsh-agent')`;
  }

  /* 权限模式：默认 workspace-write，不再默认 danger-full-access。
     原因：绑定 Harness 的助理能跑 bash，而全局引用会把邮件正文、附件文字、表格行
     原样喂进提示词——引用内容 + 全权限 shell = 一条提示注入就能在服务器上执行命令。
     workspace-write 只能写工作区内（/opt/aivestor），越权面收窄。
     个别 Agent 确实需要放开时，显式设 AIVESTOR_DSH_PERMISSION_MODE=danger-full-access。 */
  const PERMISSION_MODE = String(process.env.AIVESTOR_DSH_PERMISSION_MODE || 'workspace-write').trim() || 'workspace-write';
  /* workspace-write 下若还需额外可写目录（多个用系统分隔符隔开），通过环境变量追加 */
  const EXTRA_WRITABLE_DIRS = String(process.env.AIVESTOR_DSH_ADD_DIRS || '')
    .split(path.delimiter)
    .map((x) => x.trim())
    .filter(Boolean);

  /* 拿并发名额要在「写共享令牌文件」之前：否则多个调用会先各自覆盖令牌文件，
     再排队执行，令牌仍然互相踩 */
  await dshAcquire();
  const started = Date.now();
  /* 令牌文件路径可由 AIVESTOR_TOKEN_FILE 指定：同机多套系统（如与投资云共用服务器）时
     必须各用各的文件，否则两边并发调用会互相覆盖身份 */
  const tokenFile = String(process.env.AIVESTOR_TOKEN_FILE || '').trim() || path.join(os.homedir(), '.dsh', 'aivestor-token');
  let prevTokenFile = null;
  let wroteTokenFile = false;
  try {
    /* DSH 的 shell 工具不保证把父进程 env 透传给子进程，CLI 可能读不到 AIVESTOR_TOKEN；
       这里同时把令牌落到 CLI 的默认令牌文件，执行结束再恢复，保证 CLI 一定拿到当前操作人身份 */
    if (token) {
      try {
        fs.mkdirSync(path.dirname(tokenFile), { recursive: true });
        try { prevTokenFile = fs.readFileSync(tokenFile, 'utf8'); } catch { prevTokenFile = null; }
        fs.writeFileSync(tokenFile, token, { mode: 0o600 });
        wroteTokenFile = true;
      } catch {
        wroteTokenFile = false;
      }
    }

  /* 应用层参数必须排在 task 位置参数之前，否则会被当成任务文本 */
  const args = [
    cmd.runtime, '--profile', profile, '--patch', patch,
    '--permission-mode', PERMISSION_MODE,
    ...EXTRA_WRITABLE_DIRS.flatMap((dir) => ['--add-dir', dir]),
    String(prompt || ''),
  ];
    const result = await new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const child = spawn(cmd.command, args, {
        cwd: cmd.workdir,
        /* detached：让 dsh 自成进程组，超时时可以按组一起收掉（见 killProcessTree） */
        detached: true,
        env: {
          ...process.env,
          DSH_HOME: cmd.home,
          DSH_PERMISSION_MODE: PERMISSION_MODE,
          AIVESTOR_BASE_URL: aivestorBaseUrl(),
          ...(token ? { AIVESTOR_TOKEN: token, AIVESTOR_TOKEN_FILE: tokenFile } : {}),
          ...(cmd.skill ? { AIVESTOR_SKILL_PATH: cmd.skill } : {}),
          DEEPSEEK_API_KEY: apiKey,
        },
        windowsHide: true,
      });
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(payload);
      };
      const timer = setTimeout(() => {
        killProcessTree(child);
        finish({ code: null, timedOut: true, stdout, stderr });
      }, Math.max(15000, Number(timeoutMs) || 180000));
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.on('error', (error) => finish({ code: null, error, stdout, stderr }));
      child.on('close', (code) => finish({ code, stdout, stderr }));
    });

    if (result.timedOut) throw new Error(`Harness 执行超时（${Math.round(timeoutMs / 1000)} 秒）`);
    if (result.error) throw new Error(`Harness 启动失败：${result.error.message}`);
    const content = stripAnsi(result.stdout).trim();
    if (result.code !== 0) {
      throw new Error(`Harness 执行失败（退出码 ${result.code}）：${tail(result.stderr || result.stdout)}`);
    }
    if (!content) throw new Error(`Harness 没有返回内容：${tail(result.stderr)}`);
    // 真实用量：读这次运行写下的 DSH 会话日志（读不到就只计次数，不估算）
    let sess = null;
    try { sess = findRunSession(cmd.home, started); } catch (e) { console.error('[harness] 读取会话用量失败：', e.message); }
    return {
      content,
      engine: 'harness',
      harness: row.name || row.id,
      model: (sess && sess.model) || dshModelOf(row),
      usage: sess && sess.hasUsage ? sess.usage : null,
      usageRef: sess ? sess.file : null,
      modelRequests: sess ? sess.requests : null,
      ms: Date.now() - started,
      stderr: tail(result.stderr, 4000),
    };
  } finally {
    /* 只有「文件里还是自己写的那份令牌」才恢复/删除：否则说明期间有别的调用写过，
       直接删就会把对方的身份抹掉，CLI 于是报「未登录或登录已失效」 */
    if (wroteTokenFile) {
      try {
        let current = null;
        try { current = fs.readFileSync(tokenFile, 'utf8'); } catch { current = null; }
        if (current === null || current.trim() === token) {
          if (prevTokenFile == null) fs.unlinkSync(tokenFile);
          else fs.writeFileSync(tokenFile, prevTokenFile, { mode: 0o600 });
        }
      } catch {}
    }
    dshRelease();
    if (token) {
      try { await sql`DELETE FROM oa_sessions WHERE token = ${token}`; } catch {}
    }
  }
}
