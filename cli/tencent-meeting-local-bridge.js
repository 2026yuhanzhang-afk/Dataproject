#!/usr/bin/env node
/**
 * 本地腾讯会议连接器
 *
 * 运行在用户电脑上，只监听 127.0.0.1，供云端页面调用：
 *   GET  /health   检查本地 CLI 授权与腾讯会议客户端
 *   POST /join     按会议号唤起本机腾讯会议
 *   POST /close    关闭本机腾讯会议
 *
 * 安全：只绑定 loopback；浏览器请求必须带允许的 Origin（AIVESTOR_APP_ORIGIN）。
 */
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = process.env.TENCENT_MEETING_CLI || path.join(__dirname, 'tencent-meeting-cli.js');
const PORT = Number(process.env.AIVESTOR_LOCAL_BRIDGE_PORT || 17890);
const HOST = '127.0.0.1';
const DEFAULT_SUPPORT_DIR = process.env.AIVESTOR_LOCAL_SUPPORT_DIR || 'D:\\ly-aivestor-local-surport';
const DEFAULT_SAVE_DIR = process.env.AIVESTOR_LOCAL_SAVE_DIR || 'D:\\ly-aivestor-local-save';
const CONFIG_FILE = path.join(DEFAULT_SUPPORT_DIR, 'bridge-config.json');
const allowedOrigins = String(process.env.AIVESTOR_APP_ORIGIN || 'http://127.0.0.1:3000,http://localhost:3000')
  .split(',').map((x) => x.trim()).filter(Boolean);

let config = {};
try { config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { /* 首次运行没有配置 */ }
let supportDir = config.support_dir || DEFAULT_SUPPORT_DIR;
let saveDir = config.save_dir || DEFAULT_SAVE_DIR;

function isSafeDir(value) {
  const dir = String(value || '').trim();
  if (!dir || !path.isAbsolute(dir)) return false;
  const parsed = path.parse(dir);
  return Boolean(parsed.root) && path.normalize(dir) !== path.normalize(parsed.root);
}

function persistConfig() {
  fs.mkdirSync(supportDir, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ support_dir: supportDir, save_dir: saveDir, updated_at: new Date().toISOString() }, null, 2));
}

function runCli(args, timeout = 30000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: path.dirname(CLI),
      windowsHide: true,
      env: { ...process.env },
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const done = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      child.kill();
      done({ ok: false, error: `本地 CLI 执行超时（${Math.round(timeout / 1000)}s）` });
    }, timeout);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => done({ ok: false, error: error.message }));
    child.on('close', (code) => {
      let data = null;
      try { data = JSON.parse(String(stdout || '').trim()); } catch { /* ignore */ }
      done({
        ok: code === 0 && (!data || data.ok !== false),
        code,
        data,
        error: data && data.error ? data.error : (code === 0 ? '' : (String(stderr || stdout || '').trim() || `退出码 ${code}`)),
      });
    });
  });
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

function cors(req, res, origin) {
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true;
  }
  return false;
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > limit) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { reject(new Error('请求体不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const origin = String(req.headers.origin || '');
  const allowed = !origin || allowedOrigins.includes(origin);
  if (!allowed) {
    json(res, 403, { ok: false, error: 'Origin 不在本地连接器允许列表' });
    return;
  }
  if (cors(req, res, origin)) return;
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      const result = await runCli(['health'], 30000);
      json(res, result.ok ? 200 : 503, {
        ok: Boolean(result.ok && result.data && result.data.authorized && result.data.client && result.data.client.installed),
        bridge: true,
        platform: process.platform,
        support_dir: supportDir,
        save_dir: saveDir,
        cli: result.data || null,
        error: result.error || '',
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/config') {
      json(res, 200, { ok: true, support_dir: supportDir, save_dir: saveDir });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/config') {
      const body = await readBody(req, 64 * 1024);
      if (body.support_dir !== undefined) {
        if (!isSafeDir(body.support_dir)) {
          json(res, 400, { ok: false, error: '本地安装目录必须是绝对路径，且不能是磁盘根目录' });
          return;
        }
        supportDir = path.normalize(String(body.support_dir).trim());
      }
      if (body.save_dir !== undefined) {
        if (!isSafeDir(body.save_dir)) {
          json(res, 400, { ok: false, error: '录制保存目录必须是绝对路径，且不能是磁盘根目录' });
          return;
        }
        saveDir = path.normalize(String(body.save_dir).trim());
      }
      fs.mkdirSync(saveDir, { recursive: true });
      persistConfig();
      json(res, 200, { ok: true, support_dir: supportDir, save_dir: saveDir });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/recording') {
      const rawName = String(url.searchParams.get('name') || '').trim();
      const name = path.basename(rawName).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 180)
        || `meeting-${Date.now()}.webm`;
      const length = Number(req.headers['content-length'] || 0);
      if (length > 4 * 1024 * 1024 * 1024) {
        json(res, 413, { ok: false, error: '录制文件超过 4GB 上限' });
        return;
      }
      fs.mkdirSync(saveDir, { recursive: true });
      const dest = path.join(saveDir, name);
      if (!dest.startsWith(saveDir + path.sep)) {
        json(res, 400, { ok: false, error: '文件名不合法' });
        return;
      }
      let bytes = 0;
      let failed = false;
      const out = fs.createWriteStream(dest);
      req.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > 4 * 1024 * 1024 * 1024 && !failed) {
          failed = true;
          out.destroy(new Error('录制文件超过 4GB 上限'));
        }
      });
      req.pipe(out);
      out.on('finish', () => {
        if (!failed) json(res, 200, { ok: true, path: dest, bytes });
      });
      out.on('error', (error) => {
        if (!failed) json(res, 500, { ok: false, error: error.message || '写入录制文件失败' });
      });
      req.on('error', () => out.destroy());
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/join' || url.pathname === '/open')) {
      const body = await readBody(req);
      const code = String(body.code || '').replace(/\s|-/g, '');
      if (!/^\d{9,12}$/.test(code)) {
        json(res, 400, { ok: false, error: '会议号格式不正确' });
        return;
      }
      const result = await runCli(['join', '--code', code], 30000);
      json(res, result.ok ? 200 : 502, { ok: result.ok, code, data: result.data || null, error: result.error || '' });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/close') {
      const result = await runCli(['close'], 30000);
      json(res, result.ok ? 200 : 502, { ok: result.ok, data: result.data || null, error: result.error || '' });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      json(res, 200, { ok: true, name: 'aivestor-tencent-meeting-local-bridge', port: PORT });
      return;
    }
    json(res, 404, { ok: false, error: 'Not found' });
  } catch (error) {
    json(res, 400, { ok: false, error: error.message || '请求失败' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[tencent-meeting-local-bridge] http://${HOST}:${PORT}`);
  console.log(`[tencent-meeting-local-bridge] allowed origins: ${allowedOrigins.join(', ')}`);
});

server.on('error', (error) => {
  console.error('[tencent-meeting-local-bridge] 启动失败', error.message);
  process.exit(1);
});
