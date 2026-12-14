// 从 DeepSeek Harness（DSH）会话日志读取真实 token 用量（v115）。
// DSH 每次运行写一个会话：<DSH_HOME>/sessions/<cwd 编码>/session-<uuid>/session.vN.jsonl[.zstd]，
// 文件是多帧追加的 zstd（或纯 JSONL）。每条 assistant/message 事件的 data.usage 是一次模型请求的用量
// （inputTokens 不含缓存命中，cacheReadTokens 另计；totalTokens = input + output + cacheRead）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SESSION_FILE = /^session(\.v\d+)?\.jsonl(\.zstd)?$/;

function decompress(file) {
  const buf = fs.readFileSync(file);
  if (!file.endsWith('.zstd')) return buf.toString('utf8');
  // 文件是多帧追加写入的 zstd，只解第一帧会少算用量，所以只用系统 zstd 命令（一次解完全部帧），不用 zlib
  void buf;
  const r = spawnSync('zstd', ['-dcq', file], { maxBuffer: 256 * 1024 * 1024 });
  if (r.status === 0 && r.stdout) return r.stdout.toString('utf8');
  throw new Error(r.error ? '服务器缺少 zstd 命令，读不了 DSH 会话用量' : `zstd 解压失败：${String(r.stderr || '').slice(0, 200)}`);
}

// 一个会话文件的用量汇总
export function readSessionUsage(file) {
  const text = decompress(file);
  const out = { file, id: '', createdAt: null, firstTime: null, lastTime: null, model: '', requests: 0, turns: 0, completed: 0,
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }, hasUsage: false };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'session') {
      out.id = o.id || o.data?.id || '';
      out.createdAt = o.createdAt || o.data?.createdAt || null;
      continue;
    }
    const t = Number(o.time);
    if (Number.isFinite(t)) {
      if (out.firstTime == null || t < out.firstTime) out.firstTime = t;
      if (out.lastTime == null || t > out.lastTime) out.lastTime = t;
    }
    if (o.type === 'turn/start') out.turns += 1;
    if (o.type === 'turn/end' && o.data?.reason?.kind === 'completed') out.completed += 1;
    if (o.type === 'assistant/message') {
      out.requests += 1;
      const m = o.data?.message?.source?.model;
      if (m) out.model = m;
      const u = o.data?.usage;
      if (u && typeof u === 'object') {
        out.hasUsage = true;
        for (const k of Object.keys(out.usage)) out.usage[k] += Number(u[k]) || 0;
      }
    }
  }
  if (out.createdAt == null && out.firstTime != null) out.createdAt = out.firstTime;
  return out;
}

// 列出 DSH_HOME 下全部会话文件（每个会话目录取版本号最高的那个文件）
export function listSessionFiles(home) {
  const root = path.join(home, 'sessions');
  const files = [];
  let projects = [];
  try { projects = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return files; }
  for (const p of projects) {
    let sessions = [];
    try { sessions = fs.readdirSync(path.join(root, p.name), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const s of sessions) {
      const dir = path.join(root, p.name, s.name);
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => SESSION_FILE.test(n)); } catch { continue; }
      if (!names.length) continue;
      const ver = (n) => Number((n.match(/\.v(\d+)\./) || [0, 0])[1]);
      names.sort((a, b) => ver(b) - ver(a));
      const file = path.join(dir, names[0]);
      try { files.push({ file, mtime: fs.statSync(file).mtimeMs }); } catch { /* 文件刚被替换 */ }
    }
  }
  return files.sort((a, b) => a.mtime - b.mtime);
}

// 一次 Harness 运行结束后，找它写的会话：开始时间之后修改过、且还没被认领的会话里最早创建的那个
const claimed = new Set();
export function findRunSession(home, startedAt) {
  const cands = [];
  for (const f of listSessionFiles(home)) {
    if (f.mtime < startedAt - 2000 || claimed.has(f.file)) continue;
    try {
      const u = readSessionUsage(f.file);
      const created = typeof u.createdAt === 'string' ? Date.parse(u.createdAt) : Number(u.createdAt);
      if (Number.isFinite(created) && created < startedAt - 5000) continue;
      cands.push({ ...u, created: Number.isFinite(created) ? created : f.mtime });
    } catch { /* 读不了的会话跳过 */ }
  }
  cands.sort((a, b) => a.created - b.created);
  const hit = cands[0] || null;
  if (hit) {
    claimed.add(hit.file);
    if (claimed.size > 5000) claimed.clear();
  }
  return hit;
}
