/* 「系统管理员」P2 —— 提案机制（Agent 出 diff，人点一次批准才合并）。

   为什么不让 Agent 直接改生产代码：它能跑 shell、能被提示注入，改错了没有第二双眼睛。
   所以流程拆成三段，中间有一个人工闸门：

     ① 提案：Agent 在**源码仓库**里改文件（不是部署目录 /opt/aivestor），
        服务端用 git 采集 diff 存进 sys_proposals，然后把工作区**恢复干净**。
        —— 干净是有意的：这样同时可以有几份待审提案，各自对着同一个 base，
           批准时重新 apply，互不干扰。
     ② 审查：人看 diff，点「批准」或「驳回」。diff 是唯一真相，不是 Agent 的自述。
     ③ 合并：批准后才 git apply + commit 到 nightly 分支并 push。
        生产不会被碰到 —— 合并 nightly → main 与发布生产都是后面的事。

   显式拒绝的路径（命中即整份作废，不是过滤掉几行）：
     node_modules / .git / data / .dsh / deploy / .env* / *.pem / *.key / package-lock.json
   理由：这些要么是依赖与产物，要么是凭据与数据，进了 diff 就等于把密码写进 git 历史。 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { loadHarness, DSH_HARNESS_NAME } from './harness.js';
import { runAgentTurn } from './agent-runtime.js';
import { loadMemoryContext } from './sysadmin.js';

const execFileAsync = promisify(execFile);

const MAX_FILES = 12;
const MAX_DIFF_BYTES = 240 * 1024;
const PROPOSAL_TIMEOUT_MS = 300000;
const PROPOSAL_STATUSES = ['pending', 'merged', 'rejected', 'failed'];

/* 命中任意一条就整份作废。用「前缀/后缀」判断而不是通配，避免 node_modulesx 这种误伤。 */
const DENY_PATTERNS = [
  { test: (p) => p.startsWith('node_modules/'), why: '依赖目录' },
  { test: (p) => p.startsWith('.git/'), why: 'git 内部文件' },
  { test: (p) => p.startsWith('data/'), why: '运行时数据与日志' },
  { test: (p) => p.startsWith('.dsh/'), why: 'Harness 技能与配置' },
  { test: (p) => p.startsWith('deploy/'), why: '部署配置' },
  { test: (p) => p.startsWith('db/backup'), why: '数据库备份' },
  { test: (p) => p === 'package-lock.json', why: '锁文件（改依赖要单独走）' },
  { test: (p) => p.split('/').pop().startsWith('.env'), why: '环境变量/凭据' },
  { test: (p) => /\.(pem|key|p12|pfx)$/i.test(p), why: '证书或私钥' },
];

const srcDir = () => String(process.env.AIVESTOR_SRC_DIR || '/opt/aivestor-src').trim();
const nightlyBranch = () => String(process.env.AIVESTOR_NIGHTLY_BRANCH || 'nightly').trim();

let tableEnsured = false;

export async function ensureProposalTable(sql) {
  if (tableEnsured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS sys_proposals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      issue_id uuid REFERENCES sys_issues(id) ON DELETE SET NULL,
      title text NOT NULL,
      rationale text DEFAULT '' NOT NULL,
      risk text DEFAULT 'medium' NOT NULL,
      branch text DEFAULT '' NOT NULL,
      status text DEFAULT 'pending' NOT NULL,
      base_commit text DEFAULT '' NOT NULL,
      files jsonb DEFAULT '[]'::jsonb NOT NULL,
      diff text DEFAULT '' NOT NULL,
      agent_note text DEFAULT '' NOT NULL,
      test_note text DEFAULT '' NOT NULL,
      created_by text DEFAULT '' NOT NULL,
      approved_by text DEFAULT '' NOT NULL,
      approved_at timestamp with time zone,
      applied_at timestamp with time zone,
      commit_sha text DEFAULT '' NOT NULL,
      error text DEFAULT '' NOT NULL,
      created_at timestamp with time zone DEFAULT now() NOT NULL,
      updated_at timestamp with time zone DEFAULT now() NOT NULL
    )`;
  await sql`CREATE INDEX IF NOT EXISTS sys_proposals_status_idx ON sys_proposals(status, created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS sys_proposals_issue_idx ON sys_proposals(issue_id)`;
  tableEnsured = true;
}

/* ---------------------------------------------------------------- git */

async function git(args, { allowFail = false } = {}) {
  const dir = srcDir();
  if (!fs.existsSync(path.join(dir, '.git'))) throw new Error(`源码仓库不存在：${dir}（需要先 git clone）`);
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd: dir,
      maxBuffer: 64 * 1024 * 1024,
      timeout: 120000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return String(stdout || '');
  } catch (e) {
    if (allowFail) return '';
    const detail = String(e.stderr || e.message || '').trim().slice(0, 600);
    throw new Error(`git ${args[0]} 失败：${detail}`);
  }
}

const cleanWorktree = async () => {
  await git(['reset', '--hard', 'HEAD'], { allowFail: true });
  await git(['clean', '-fdq'], { allowFail: true });
};

async function repoState() {
  const dir = srcDir();
  if (!fs.existsSync(path.join(dir, '.git'))) {
    return { ok: false, reason: `源码仓库不存在：${dir}` };
  }
  const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true })).trim();
  const head = (await git(['rev-parse', 'HEAD'], { allowFail: true })).trim();
  const dirty = (await git(['status', '--porcelain'], { allowFail: true })).trim();
  return { ok: true, branch, head, dirty, dir };
}

/* 改动清单：porcelain 里重命名是 "R  old -> new"，取 new 才对应最终写入的路径 */
function parsePorcelain(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const raw = line.trim();
    if (!raw) continue;
    const body = raw.slice(2).trim();
    const arrow = body.indexOf(' -> ');
    out.push(arrow >= 0 ? body.slice(arrow + 4).replace(/^"|"$/g, '') : body.replace(/^"|"$/g, ''));
  }
  return [...new Set(out)];
}

function deniedPath(files) {
  for (const f of files) {
    const hit = DENY_PATTERNS.find((d) => d.test(f));
    if (hit) return { file: f, why: hit.why };
  }
  return null;
}

/* ---------------------------------------------------------------- prompt */

function buildCoderPrompt({ issue, memories, notes }) {
  const lines = [];
  lines.push('你是「系统管理员」Agent。这一轮你被临时授权**改代码**，工作目录就是项目源码仓库。');
  lines.push('任务：把下面这个问题真正修掉，而不是解释它。');
  lines.push('');
  lines.push('【这里是源码仓库，不是线上部署目录】');
  lines.push('- 改这里的文件不影响线上；只有人看过 diff 并点「批准」，改动才会提交到 nightly 分支。');
  lines.push('- 所以放心改，但每一行都要能站得住 —— 有人会逐行看。');
  lines.push('');
  lines.push('【硬约束，违反则整份提案作废】');
  lines.push('- 不许执行任何 git 命令（commit / push / checkout / stash 都不行）。你只改文件，diff 由系统采集。');
  lines.push('- 不许改：node_modules/、data/、.dsh/、deploy/、db/backup*、package-lock.json、.env*、任何 *.pem / *.key。');
  lines.push('- 不许装依赖、不许动数据库、不许改线上目录。');
  lines.push('- 改动要小：最多 12 个文件，优先单点修复，不要顺手重构、不要顺手改样式。');
  lines.push('- 改完至少自检一次语法（例如 `node --check 文件.js`）。跑不了就说清楚为什么。');
  lines.push('');
  lines.push('【提交说明的格式】');
  lines.push('回复最后单独一行输出：');
  lines.push('`<<PROPOSAL {"title":"一句话说明改了什么","rationale":"为什么这样改，两三句","risk":"low|medium|high","files":["path/a.js"],"test":"你做了哪些自检"}>>`');
  lines.push('risk 的判断标准：只改提示词/文案=low；改逻辑但不碰数据与权限=medium；碰权限、数据写入、删除或迁移=high。');
  lines.push('');
  if (notes) {
    lines.push('【这个问题的历史对话（供参考，别当事实）】');
    lines.push(notes);
    lines.push('');
  }
  lines.push('【当前问题】');
  lines.push(`标题：${String(issue.title || '').slice(0, 200)}`);
  if (issue.detail) lines.push(`描述：${String(issue.detail).slice(0, 1500)}`);
  if (issue.page) lines.push(`用户当时在页面：${String(issue.page).slice(0, 60)}`);
  if (issue.context && Object.keys(issue.context || {}).length) {
    lines.push(`附带上下文：${JSON.stringify(issue.context).slice(0, 800)}`);
  }
  const active = (memories || []).filter((m) => m.status === 'active').slice(0, 12);
  if (active.length) {
    lines.push('');
    lines.push('【系统已知记忆】以下是人确认过的结论，可以直接依赖：');
    active.forEach((m) => lines.push(`- [${m.kind}] ${m.content}`));
  }
  return lines.join('\n');
}

const BLOCK_RE = /<<\s*PROPOSAL\s*(\{[\s\S]*?\})\s*>>/i;

function parseProposalBlock(text) {
  const m = String(text || '').match(BLOCK_RE);
  if (!m) return null;
  try {
    const obj = JSON.parse(m[1]);
    const risk = ['low', 'medium', 'high'].includes(String(obj.risk || '')) ? String(obj.risk) : 'medium';
    return {
      title: String(obj.title || '').slice(0, 200),
      rationale: String(obj.rationale || '').slice(0, 2000),
      risk,
      files: Array.isArray(obj.files) ? obj.files.map((x) => String(x)).slice(0, 40) : [],
      test: String(obj.test || '').slice(0, 800),
    };
  } catch {
    return null;
  }
}

const stripProposalBlock = (text) => String(text || '').replace(BLOCK_RE, '').trim();

/* ---------------------------------------------------------------- 路由 */

export default function registerProposals(app, { sql, auth, wrap }) {
  const ready = wrap(async (req, res, next) => {
    await ensureProposalTable(sql);
    next();
  });

  const adminOnly = (req, res) => {
    const role = String((req.user || {}).role || '');
    if (!['super_admin', 'admin'].includes(role)) {
      res.status(403).json({ error: '只有系统管理员可以处理提案' });
      return false;
    }
    return true;
  };

  const rowOut = (r) => ({
    id: r.id,
    issueId: r.issue_id,
    title: r.title,
    rationale: r.rationale,
    risk: r.risk,
    branch: r.branch,
    status: r.status,
    baseCommit: r.base_commit,
    files: r.files || [],
    agentNote: r.agent_note,
    testNote: r.test_note,
    createdBy: r.created_by,
    approvedBy: r.approved_by,
    approvedAt: r.approved_at,
    appliedAt: r.applied_at,
    commit: r.commit_sha,
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  /* 仓库状态给前端显示：Agent 能不能开工，取决于仓库在不在 nightly、干不干净 */
  app.get('/api/sysadmin/repo', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const state = await repoState();
    res.json({ data: { ...state, branch: state.branch || nightlyBranch(), nightly: nightlyBranch() } });
  }));

  app.get('/api/sysadmin/proposals', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const rows = await sql`
      SELECT id, issue_id, title, rationale, risk, branch, status, base_commit, files,
             agent_note, test_note, created_by, approved_by, approved_at, applied_at,
             commit_sha, error, created_at, updated_at
      FROM sys_proposals ORDER BY created_at DESC LIMIT 60`;
    res.json({ data: rows.map(rowOut) });
  }));

  app.get('/api/sysadmin/proposals/:id', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const rows = await sql`SELECT * FROM sys_proposals WHERE id = ${req.params.id} LIMIT 1`;
    if (!rows.length) return res.status(404).json({ error: '提案不存在' });
    res.json({ data: { ...rowOut(rows[0]), diff: rows[0].diff || '' } });
  }));

  /* 提案：让 Agent 在源码仓库里改，采 diff，然后把工作区恢复干净 */
  app.post('/api/sysadmin/issues/:id/proposal', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const issueRows = await sql`SELECT * FROM sys_issues WHERE id = ${req.params.id} LIMIT 1`;
    const issueRow = issueRows[0];
    if (!issueRow) return res.status(404).json({ error: '问题不存在或已删除' });

    const harness = await loadHarness(sql, DSH_HARNESS_NAME).catch(() => null);
    if (!harness || String(harness.status || '') !== 'active') {
      return res.status(400).json({ error: `Harness 不可用（找不到或未启用 ${DSH_HARNESS_NAME}），无法出提案` });
    }

    const state = await repoState();
    if (!state.ok) return res.status(400).json({ error: state.reason });
    if (state.dirty) {
      return res.status(409).json({
        error: `源码仓库还有 ${state.dirty.split('\n').length} 个文件没归位，先处理掉再出提案`,
        data: { dirty: state.dirty.split('\n').slice(0, 20) },
      });
    }

    const history = await sql`
      SELECT role, content FROM sys_issue_messages
      WHERE issue_id = ${issueRow.id} ORDER BY created_at LIMIT 20`;
    const notes = history.length
      ? history.map((m) => `[${m.role === 'user' ? '人' : '你'}] ${String(m.content || '').slice(0, 700)}`).join('\n')
      : '';
    const memories = await loadMemoryContext(sql).catch(() => []);
    const system = buildCoderPrompt({ issue: issueRow, memories, notes });

    const startedAt = Date.now();
    let agentOut;
    try {
      agentOut = await runAgentTurn({
        sql,
        agent: { id: 'sysadmin-agent', name: '系统管理员', harness_id: harness.id },
        userId: req.user.id,
        system,
        history: [],
        text: '请按前面的说明修复这个问题，改完后输出 PROPOSAL 块。',
        model: null,
        apiKey: '',
        timeoutMs: PROPOSAL_TIMEOUT_MS,
        workdir: srcDir(),
      });
    } catch (e) {
      await cleanWorktree();
      return res.status(502).json({ error: `Agent 这一轮没跑起来：${String(e.message || e).slice(0, 300)}` });
    }

    /* 从这一行开始，任何退出路径都必须先清工作区，否则下一份提案会被脏树挡住。
       numstat 必须在 finally 清场之前取 —— reset 之后 --cached 就空了，行数会全变 0。 */
    let changed = [];
    let diff = '';
    let stat = '';
    let fail = '';
    try {
      changed = parsePorcelain(await git(['status', '--porcelain']));
      if (!changed.length) {
        fail = 'Agent 没有改动任何文件';
      } else if (changed.length > MAX_FILES) {
        fail = `改动面太大：${changed.length} 个文件，上限 ${MAX_FILES} 个`;
      } else {
        const denied = deniedPath(changed);
        if (denied) fail = `改到了不该改的路径：${denied.file}（${denied.why}）`;
      }
      if (!fail) {
        await git(['add', '-A']);
        stat = await git(['diff', '--cached', '--numstat'], { allowFail: true });
        diff = await git(['diff', '--cached', '--no-color', '--src-prefix=a/', '--dst-prefix=b/']);
        if (!diff.trim()) fail = 'git 没有采到 diff';
        else if (Buffer.byteLength(diff, 'utf8') > MAX_DIFF_BYTES) {
          fail = `diff 太大：${Math.round(Buffer.byteLength(diff, 'utf8') / 1024)}KB，上限 ${MAX_DIFF_BYTES / 1024}KB`;
        }
      }
    } finally {
      await cleanWorktree();
    }

    const blocks = parseProposalBlock(agentOut.content);
    const note = stripProposalBlock(agentOut.content) || String(agentOut.content || '').trim();
    const runtimeMs = Date.now() - startedAt;

    if (fail) {
      await sql`
        INSERT INTO sys_iterations (trigger, status, summary, issue_id, engine, runtime_ms, detail, finished_at)
        VALUES ('proposal', 'failed', ${`提案未生成 · ${fail}`.slice(0, 200)}, ${issueRow.id},
                'harness', ${runtimeMs}, ${note.slice(0, 3000)}, now())`;
      return res.status(422).json({ error: fail, data: { agentNote: note.slice(0, 4000), files: changed } });
    }

    const files = changed.map((f) => {
      const line = String(stat || '').split('\n').find((l) => l.endsWith(`\t${f}`)) || '';
      const [add, del] = line.split('\t');
      return { path: f, add: Number(add) || 0, del: Number(del) || 0 };
    });

    const rows = await sql`
      INSERT INTO sys_proposals
        (issue_id, title, rationale, risk, branch, status, base_commit, files, diff,
         agent_note, test_note, created_by)
      VALUES (${issueRow.id},
              ${(blocks && blocks.title) || `修复：${String(issueRow.title || '').slice(0, 120)}`},
              ${(blocks && blocks.rationale) || ''},
              ${(blocks && blocks.risk) || 'medium'},
              ${nightlyBranch()}, 'pending', ${state.head || ''},
              ${JSON.stringify(files)}::jsonb, ${diff},
              ${note.slice(0, 8000)}, ${(blocks && blocks.test) || ''},
              ${String(req.user.full_name || req.user.username || '').slice(0, 60)})
      RETURNING id, created_at`;

    await sql`
      INSERT INTO sys_iterations (trigger, status, summary, issue_id, engine, runtime_ms, files_changed, detail, finished_at)
      VALUES ('proposal', 'ok', ${`提案 · ${files.length} 个文件待审`}, ${issueRow.id},
              'harness', ${runtimeMs}, ${files.length}, ${note.slice(0, 3000)}, now())`;

    res.json({
      data: {
        id: rows[0].id,
        files,
        runtimeMs,
        agentNote: note.slice(0, 4000),
        repoClean: true,
      },
    });
  }));

  /* 批准：把存下来的 diff 重新 apply 到干净工作区，commit 到 nightly 并 push。
     注意这里是「重放 diff」而不是「继续用 Agent 改过的那个工作区」——
     提案生成完工作区就恢复了，重放能保证进仓库的内容与当初审的那份**逐字节一致**。 */
  app.post('/api/sysadmin/proposals/:id/approve', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const rows = await sql`SELECT * FROM sys_proposals WHERE id = ${req.params.id} LIMIT 1`;
    const p = rows[0];
    if (!p) return res.status(404).json({ error: '提案不存在' });
    if (p.status !== 'pending') return res.status(409).json({ error: `当前状态是 ${p.status}，只能批准待审提案` });

    const approver = String(req.user.full_name || req.user.username || '').slice(0, 60);
    const state = await repoState();
    if (!state.ok) return res.status(400).json({ error: state.reason });

    const patchFile = path.join(os.tmpdir(), `aivestor-proposal-${p.id}.patch`);
    let result;
    try {
      await cleanWorktree();
      await git(['fetch', 'origin'], { allowFail: true });
      const branch = p.branch || nightlyBranch();
      const current = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true })).trim();
      if (current !== branch) await git(['checkout', branch], { allowFail: true });

      /* 先把 nightly 对齐到 origin/main。
         原因：main 合并过 nightly 之后还会继续前进（发布修复、版本号这些），
         而提案是在**当前工作区**（通常已经 checkout 到 main）上采的 diff。
         不先对齐，补丁就是在旧代码上重放，上下文对不上或改出旧版本。
         能快进说明 nightly 上没有未合并的东西，安全；不能快进就跳过，
         交给下面的 --3way 去处理。 */
      await git(['merge', '--ff-only', 'origin/main'], { allowFail: true });

      fs.writeFileSync(patchFile, p.diff, 'utf8');
      try {
        /* --3way：base 之后 nightly 可能前进过，能三方合并就合，合不了就明确报冲突 */
        await git(['apply', '--index', '--3way', patchFile]);
      } catch (e) {
        await cleanWorktree();
        result = { status: 'failed', error: `补丁打不上（可能 nightly 已变动）：${String(e.message || e).slice(0, 300)}` };
        await sql`
          UPDATE sys_proposals SET status = 'failed', error = ${result.error}, updated_at = now()
          WHERE id = ${p.id}`;
        return res.status(409).json({ error: result.error });
      }

      await git(['commit', '-m', String(p.title || 'agent: 修复问题').slice(0, 120), '-m',
        `Approved-by: ${approver}\nProposal: ${p.id}\nIssue: ${p.issue_id || '-'}`]);
      const sha = (await git(['rev-parse', 'HEAD'], { allowFail: true })).trim();
      const push = await git(['push', 'origin', branch], { allowFail: true });
      const pushOk = !/rejected|error|fatal/i.test(push);

      await sql`
        UPDATE sys_proposals
        SET status = 'merged', commit_sha = ${sha}, approved_by = ${approver},
            approved_at = now(), applied_at = now(),
            error = ${pushOk ? '' : '本地已提交，但 push 到远端失败，需要手工推一次'},
            updated_at = now()
        WHERE id = ${p.id}`;
      await sql`
        INSERT INTO sys_iterations (trigger, status, summary, issue_id, engine, files_changed, commit_sha, detail, finished_at)
        VALUES ('merge', ${pushOk ? 'ok' : 'failed'}, ${`合并提案 · ${String(p.title || '').slice(0, 120)}`},
                ${p.issue_id}, 'git', ${Array.isArray(p.files) ? p.files.length : 0}, ${sha},
                ${`批准人：${approver}${pushOk ? '' : '；push 失败：' + push.slice(0, 400)}`}, now())`;
      result = { status: 'merged', commit: sha, pushOk, branch };
    } finally {
      try { fs.unlinkSync(patchFile); } catch {}
    }

    res.json({ data: result });
  }));

  app.post('/api/sysadmin/proposals/:id/reject', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const reason = String((req.body || {}).reason || '').slice(0, 500);
    const rows = await sql`
      UPDATE sys_proposals SET status = 'rejected', error = ${reason}, updated_at = now()
      WHERE id = ${req.params.id} AND status = 'pending' RETURNING id`;
    if (!rows.length) return res.status(404).json({ error: '提案不存在或已处理' });
    res.json({ data: { id: rows[0].id, status: 'rejected' } });
  }));

  /* 应急清场：Agent 中途崩了、工作区留下半成品时用 */
  app.post('/api/sysadmin/repo/reset', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    await cleanWorktree();
    res.json({ data: await repoState() });
  }));

  /* 分支概览：nightly 比 main 多几个提交，早上看 diff 先从这看 */
  app.get('/api/sysadmin/branches', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const nightly = nightlyBranch();
    await git(['fetch', 'origin'], { allowFail: true });
    /* 一律比 origin/*：本地 nightly 分支可能长期不更新（源码仓库平时停在 main），
       拿它跟 origin/main 比会永远显示 0，按钮看起来永远没东西可合。 */
    const ahead = (await git(['rev-list', '--count', `origin/main..origin/${nightly}`], { allowFail: true })).trim();
    const log = await git(['log', '--oneline', '--no-decorate', `origin/main..origin/${nightly}`], { allowFail: true });
    res.json({
      data: {
        nightly,
        ahead: Number(ahead) || 0,
        commits: log.trim() ? log.trim().split('\n').slice(0, 30) : [],
      },
    });
  }));

  /* nightly → main：这是「早上看完 diff 再合并」那一步。
     只做合并与推送，**不发布** —— 发布是另一个按钮、另一条路径，
     分开是为了能「先合并、晚上自动发」，也为了合并出问题时不影响线上。 */
  app.post('/api/sysadmin/merge-nightly', auth, ready, wrap(async (req, res) => {
    if (!adminOnly(req, res)) return;
    const branch = nightlyBranch();
    const actor = String(req.user.full_name || req.user.username || '').slice(0, 60);

    if (!fs.existsSync(path.join(srcDir(), '.git'))) {
      return res.status(400).json({ error: `源码仓库不存在：${srcDir()}` });
    }

    await cleanWorktree();
    await git(['fetch', 'origin'], { allowFail: true });

    const aheadOfMain = Number((await git(['rev-list', '--count', `origin/main..origin/${branch}`], { allowFail: true })).trim()) || 0;
    if (!aheadOfMain) {
      return res.json({ data: { merged: false, ahead: 0, reason: 'nightly 上没有待合并的提交' } });
    }
    const commitList = (await git(['log', '--oneline', '--no-decorate', `origin/main..origin/${branch}`], { allowFail: true }))
      .trim().split('\n').filter(Boolean).slice(0, 20);

    /* 先把 main 对齐远端再合，否则合进来的是旧的 main */
    await git(['checkout', 'main'], { allowFail: true });
    const ff = await git(['merge', '--ff-only', 'origin/main'], { allowFail: true });
    if (!ff) {
      return res.status(409).json({ error: '本地 main 与远端分叉，需要人工处理后再合并' });
    }

    const title = `merge: nightly → main（${aheadOfMain} 个提交，${actor} 合并）`;
    const merge = await git(['merge', '--no-ff', `origin/${branch}`, '-m', title]);
    if (!merge) {
      const conflicts = (await git(['diff', '--name-only', '--diff-filter=U'], { allowFail: true }))
        .trim().split('\n').filter(Boolean).slice(0, 20);
      await git(['merge', '--abort'], { allowFail: true });
      await cleanWorktree();
      return res.status(409).json({
        error: conflicts.length
          ? `合并冲突：${conflicts.slice(0, 5).join('、')}${conflicts.length > 5 ? ` 等 ${conflicts.length} 个文件` : ''}。已回退，需要在源码仓库手工解决`
          : '合并失败，已回退',
        data: { conflicts },
      });
    }

    const sha = (await git(['rev-parse', 'HEAD'], { allowFail: true })).trim();
    const push = await git(['push', 'origin', 'main'], { allowFail: true });
    const pushOk = !/rejected|error|fatal/i.test(push);

    await sql`
      INSERT INTO sys_iterations (trigger, status, summary, engine, files_changed, commit_sha, detail, finished_at)
      VALUES ('merge', ${pushOk ? 'ok' : 'failed'}, ${`合并 nightly → main · ${aheadOfMain} 个提交`},
              'git', ${aheadOfMain}, ${sha}, ${`合并人：${actor}\n${commitList.join('\n')}${pushOk ? '' : '\n⚠️ push 失败：' + push.slice(0, 400)}`}, now())`;

    res.json({
      data: {
        merged: true,
        ahead: aheadOfMain,
        sha,
        pushOk,
        commits: commitList,
        error: pushOk ? '' : '本地已合并，但 push 失败，需要手工推一次',
      },
    });
  }));
}

export { PROPOSAL_STATUSES };
