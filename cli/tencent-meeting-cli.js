#!/usr/bin/env node
/**
 * 腾讯会议 CLI 适配器
 *
 * 远端能力由腾讯会议官方 tmeet CLI 提供（OAuth2 设备码授权，不需要账号密码），
 * 本地能力由本适配器调用 Windows 腾讯会议客户端完成。
 *
 * 命令：
 *   health
 *   auth:login | auth:status | auth:logout
 *   meeting:create --subject <主题> --start <ISO8601> --end <ISO8601> [选项]
 *   meeting:get --code <会议号> | --meeting-id <会议ID>
 *   meeting:list [--compact]
 *   meeting:list-ended --start <ISO8601> --end <ISO8601>
 *   meeting:search --query <关键词> [--meeting-code <会议号>]
 *   meeting:minutes --code <会议号> [--start <ISO8601>] [--end <ISO8601>]
 *   record:list --code <会议号> [--start <ISO8601>] [--end <ISO8601>]
 *   join --code <会议号>
 *   close
 *   client:status
 *
 * 兼容旧命令：
 *   meetings:list
 *   meetings:create --body '<JSON>'
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMEET = process.env.TMEET_BIN || path.join(__dirname, 'vendor', 'tmeet.exe');
const CLIENT_EXE = process.env.TENCENT_MEETING_CLIENT || 'D:\\App\\TencentMeeting\\WeMeet\\wemeetapp.exe';
const CLIENT_PROCESS = 'wemeetapp.exe';

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function has(name) { return process.argv.includes(name); }
function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }
function clean(text) { return String(text || '').replace(/\u001b\[[0-9;]*m/g, '').trim(); }

function parseJsonLoose(text) {
  const raw = clean(text);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { /* continue */ }
  const starts = [raw.indexOf('{'), raw.indexOf('[')].filter((n) => n >= 0);
  if (!starts.length) return null;
  const start = Math.min(...starts);
  for (let end = raw.length; end > start; end -= 1) {
    const candidate = raw.slice(start, end).trim();
    if (!candidate) continue;
    try { return JSON.parse(candidate); } catch { /* continue */ }
  }
  return null;
}

function runTmeet(args, { inherit = false, timeout = 120000 } = {}) {
  if (!fs.existsSync(TMEET)) {
    return { ok: false, code: -1, stdout: '', stderr: `找不到 tmeet：${TMEET}`, data: null };
  }
  const result = spawnSync(TMEET, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  });
  const stdout = clean(result.stdout);
  const stderr = clean(result.stderr);
  const data = parseJsonLoose(stdout);
  return {
    ok: result.status === 0,
    code: result.status,
    stdout,
    stderr,
    data: data ?? (stdout ? { raw: stdout } : null),
  };
}

function authStatus() {
  const result = runTmeet(['auth', 'status', '--format', 'json'], { timeout: 30000 });
  const text = `${result.stdout}\n${result.stderr}`;
  const authorized = result.ok && !/not logged in|未登录|please use ['"]?tmeet auth login/i.test(text);
  return {
    authorized,
    logged_in: authorized,
    exit_code: result.code,
    message: text.trim(),
    data: result.data,
  };
}

function findClient() {
  const candidates = [
    CLIENT_EXE,
    path.join(process.env.LOCALAPPDATA || '', 'Tencent', 'WeMeet', 'wemeetapp.exe'),
    path.join(process.env.ProgramFiles || '', 'Tencent', 'WeMeet', 'wemeetapp.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Tencent', 'WeMeet', 'wemeetapp.exe'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const reg = spawnSync('reg', ['query', 'HKEY_CLASSES_ROOT\\wemeet\\shell\\open\\command', '/ve'], { encoding: 'utf8', windowsHide: true });
    const match = String(reg.stdout || '').match(/"([^"]*wemeetapp\.exe)"/i);
    if (match && fs.existsSync(match[1])) return match[1];
  } catch { /* ignore */ }
  return '';
}

function clientRunning() {
  try {
    const result = spawnSync('tasklist', ['/FI', `IMAGENAME eq ${CLIENT_PROCESS}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    return String(result.stdout || '').toLowerCase().includes(CLIENT_PROCESS);
  } catch {
    return false;
  }
}

function clientStatus() {
  const exe = findClient();
  return {
    installed: Boolean(exe),
    path: exe || null,
    process: CLIENT_PROCESS,
    running: clientRunning(),
  };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function findFirstKey(value, keys, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return undefined;
  seen.add(value);
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(value, key) && value[key] !== undefined && value[key] !== null && value[key] !== '') {
      return value[key];
    }
  }
  for (const child of Object.values(value)) {
    const found = findFirstKey(child, keys, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}

function normalizeMeeting(result) {
  const data = result.data;
  return {
    ok: result.ok,
    meeting_id: findFirstKey(data, ['meeting_id', 'meetingId']) ?? null,
    meeting_code: findFirstKey(data, ['meeting_code', 'meetingCode', 'meeting_no']) ?? null,
    password: findFirstKey(data, ['password']) ?? null,
    join_url: findFirstKey(data, ['join_url', 'joinUrl']) ?? null,
    subject: findFirstKey(data, ['subject']) ?? null,
    start_time: findFirstKey(data, ['start_time', 'startTime']) ?? null,
    end_time: findFirstKey(data, ['end_time', 'endTime']) ?? null,
    data,
    ...(result.ok ? {} : { error: result.stderr || result.stdout || '腾讯会议接口调用失败' }),
  };
}

function addFlag(args, flag, value) {
  if (value !== undefined && value !== null && String(value) !== '') args.push(flag, String(value));
}
function addSwitch(args, flag) { if (has(flag)) args.push(flag); }

function isoFromEpoch(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return String(value || '');
  return new Date(n * 1000).toISOString();
}

function createMeeting() {
  const body = arg('--body');
  let payload = null;
  if (body) {
    try { payload = JSON.parse(body); } catch { throw new Error('--body 必须是合法 JSON'); }
  }
  const args = ['meeting', 'create', '--format', 'json'];
  const subject = arg('--subject') || payload?.subject;
  const start = arg('--start') || (payload?.start_time ? isoFromEpoch(payload.start_time) : '');
  const end = arg('--end') || (payload?.end_time ? isoFromEpoch(payload.end_time) : '');
  if (!subject || !start || !end) throw new Error('创建会议需要 --subject、--start、--end（ISO 8601，例如 2026-12-05T14:00+08:00）');
  addFlag(args, '--subject', subject);
  addFlag(args, '--start', start);
  addFlag(args, '--end', end);
  addFlag(args, '--password', arg('--password') || payload?.password);
  addFlag(args, '--timezone', arg('--timezone'));
  addFlag(args, '--description', arg('--description'));
  addFlag(args, '--meeting-type', arg('--meeting-type') || payload?.type);
  addFlag(args, '--recurring-type', arg('--recurring-type'));
  addFlag(args, '--until-count', arg('--until-count'));
  addFlag(args, '--until-date', arg('--until-date'));
  addFlag(args, '--until-type', arg('--until-type'));
  addFlag(args, '--join-type', arg('--join-type'));
  addFlag(args, '--auto-record-type', arg('--auto-record-type'));
  addFlag(args, '--water-mark-type', arg('--water-mark-type'));
  addFlag(args, '--invitees', arg('--invitees'));
  addSwitch(args, '--waiting-room');
  addSwitch(args, '--audio-watermark');
  addSwitch(args, '--auto-asr');
  addFlag(args, '--allow-after-meeting-view', arg('--allow-after-meeting-view'));
  return normalizeMeeting(runTmeet(args));
}

function recordFilesForMeeting(code, start, end) {
  const args = ['record', 'search', '--format', 'json', '--meeting-code', code];
  addFlag(args, '--start', start);
  addFlag(args, '--end', end);
  const result = runTmeet(args);
  if (!result.ok) return { result, files: [], meetingIds: [] };
  const files = [];
  const meetingIds = [];
  const seen = new Set();
  const seenMeetings = new Set();
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    const id = value.record_file_id || value.recordFileId;
    if (id && !seen.has(String(id))) {
      seen.add(String(id));
      files.push({
        record_file_id: String(id),
        meeting_id: value.meeting_id || value.meetingId || null,
        record_type: value.record_type ?? value.recordType ?? null,
        file_type: value.file_type ?? value.fileType ?? null,
        record_start_time: value.record_start_time ?? value.recordStartTime ?? null,
        record_end_time: value.record_end_time ?? value.recordEndTime ?? null,
      });
    }
    const mid = value.meeting_id || value.meetingId;
    if (mid && !seenMeetings.has(String(mid))) { seenMeetings.add(String(mid)); meetingIds.push(String(mid)); }
    Object.values(value).forEach(walk);
  }
  walk(result.data);
  return { result, files, meetingIds };
}

async function minutesForMeeting() {
  const code = String(arg('--code') || arg('--meeting-code')).replace(/\s|-/g, '');
  if (!/^\d{9,12}$/.test(code)) throw new Error('--code 需要 9-12 位数字会议号');
  const start = arg('--start');
  const end = arg('--end');
  const directRecordFileId = arg('--record-file-id');
  const { result: searchResult, files, meetingIds } = directRecordFileId
    ? { result: { ok: true, data: null }, files: [{ record_file_id: directRecordFileId }], meetingIds: [] }
    : recordFilesForMeeting(code, start, end);

  const minutes = [];
  const transcripts = [];
  const limit = Math.max(1, Math.min(10, Number(arg('--limit')) || 1));
  for (const file of files.slice(0, limit)) {
    const m = runTmeet(['record', 'content', '--action', 'minutes', '--record-file-id', file.record_file_id, '--format', 'json']);
    minutes.push({ record_file_id: file.record_file_id, ok: m.ok, data: m.data, error: m.ok ? undefined : (m.stderr || m.stdout || '获取智能纪要失败') });
    if (!m.ok) {
      const t = runTmeet(['record', 'content', '--action', 'transcript', '--record-file-id', file.record_file_id, '--format', 'json']);
      transcripts.push({ record_file_id: file.record_file_id, ok: t.ok, data: t.data, error: t.ok ? undefined : (t.stderr || t.stdout || '获取逐字稿失败') });
    }
  }
  const yuanbao = [];
  for (const meetingId of meetingIds.slice(0, 3)) {
    const m = runTmeet(['minutes', 'get', '--meeting-id', meetingId, '--format', 'json']);
    if (m.ok) yuanbao.push({ meeting_id: meetingId, data: m.data });
  }
  return {
    ok: searchResult.ok,
    meeting_code: code,
    found: files.length > 0 || yuanbao.length > 0,
    records: files,
    minutes,
    transcripts,
    yuanbao_minutes: yuanbao,
    search: searchResult.data,
    ...(searchResult.ok ? {} : { error: searchResult.stderr || searchResult.stdout || '查询回顾列表失败' }),
  };
}

function joinMeeting() {
  const code = String(arg('--code') || arg('--meeting-code')).replace(/\s|-/g, '');
  if (!/^\d{9,12}$/.test(code)) throw new Error('--code 需要 9-12 位数字会议号');
  const client = clientStatus();
  if (!client.installed) throw new Error(`未找到腾讯会议客户端：${CLIENT_EXE}`);
  const uri = `wemeet://page/inmeeting?meeting_code=${code}`;
  const result = spawnSync('cmd.exe', ['/c', 'start', '', uri], { windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`唤起腾讯会议失败：${clean(result.stderr) || `exit ${result.status}`}`);
  return { ok: true, action: 'join', meeting_code: code, uri, client };
}

async function closeMeeting() {
  const before = clientRunning();
  if (!before) return { ok: true, action: 'close', already_closed: true, running: false };
  const result = spawnSync('taskkill', ['/IM', CLIENT_PROCESS, '/F', '/T'], { encoding: 'utf8', windowsHide: true });
  await sleep(800);
  return {
    ok: result.status === 0,
    action: 'close',
    already_closed: false,
    running: clientRunning(),
    exit_code: result.status,
    message: clean(`${result.stdout || ''}\n${result.stderr || ''}`),
  };
}

function help() {
  return print({
    ok: true,
    name: 'tencent-meeting-cli',
    version: '2.0.0',
    auth: 'OAuth2 设备码授权，不需要腾讯会议账号密码；首次使用执行 auth:login',
    commands: {
      health: '检查授权状态与本地客户端',
      'auth:login': '打开浏览器完成腾讯会议授权',
      'auth:status': '查看授权状态',
      'auth:logout': '退出授权并清除本地凭证',
      'meeting:create': '创建/预约会议并返回会议号',
      'meeting:get': '按会议号或会议 ID 查询会议',
      'meeting:list': '查询进行中/即将开始的会议',
      'meeting:list-ended': '查询已结束会议',
      'meeting:search': '搜索会议',
      'meeting:minutes': '按会议号获取智能纪要/逐字稿',
      'record:list': '按会议号查询回顾文件',
      join: '按会议号唤起本地腾讯会议客户端入会',
      close: '关闭本地腾讯会议客户端',
      'client:status': '查看本地客户端安装与运行状态',
    },
    examples: [
      'node cli/tencent-meeting-cli.js auth:login',
      'node cli/tencent-meeting-cli.js meeting:create --subject "项目周会" --start "2026-12-05T14:00+08:00" --end "2026-12-05T15:00+08:00"',
      'node cli/tencent-meeting-cli.js meeting:get --code 123456789',
      'node cli/tencent-meeting-cli.js meeting:minutes --code 123456789',
      'node cli/tencent-meeting-cli.js join --code 123456789',
      'node cli/tencent-meeting-cli.js close',
    ],
  });
}

async function main() {
  const command = String(process.argv[2] || 'help').toLowerCase();
  if (['help', '--help', '-h'].includes(command)) return help();

  if (command === 'health') {
    const auth = authStatus();
    const localClient = process.platform === 'win32' || process.env.TENCENT_MEETING_CLIENT_REQUIRED === '1';
    const client = localClient ? clientStatus() : { installed: true, path: null, process: null, running: false, remote: true };
    return print({
      ok: auth.authorized && (!localClient || client.installed),
      runtime: 'Tencent Meeting',
      version: runTmeet(['-V'], { timeout: 10000 }).stdout || null,
      configured: auth.authorized,
      authorized: auth.authorized,
      auth: auth.message,
      client,
      missing: auth.authorized ? [] : ['腾讯会议 OAuth 授权（执行 auth:login）'],
    });
  }

  if (command === 'auth:login') {
    const result = runTmeet(['auth', 'login'], { inherit: true, timeout: 360000 });
    return print({ ok: result.ok, action: 'auth:login', exit_code: result.code });
  }
  if (command === 'auth:status') return print({ ok: true, ...authStatus() });
  if (command === 'auth:logout') {
    const result = runTmeet(['auth', 'logout'], { timeout: 60000 });
    return print({ ok: result.ok, action: 'auth:logout', exit_code: result.code, message: result.stdout || result.stderr });
  }

  if (['meeting:create', 'meetings:create', 'create'].includes(command)) return print(createMeeting());

  if (['meeting:get', 'meeting:query', 'meetings:get'].includes(command)) {
    const code = arg('--code') || arg('--meeting-code');
    const meetingId = arg('--meeting-id') || arg('--id');
    if (!code && !meetingId) throw new Error('meeting:get 需要 --code 或 --meeting-id');
    const args = ['meeting', 'get', '--format', 'json'];
    if (meetingId) addFlag(args, '--meeting-id', meetingId);
    else addFlag(args, '--meeting-code', String(code).replace(/\s|-/g, ''));
    return print(normalizeMeeting(runTmeet(args)));
  }

  if (['meeting:list', 'meetings:list'].includes(command)) {
    const args = ['meeting', 'list', '--format', 'json'];
    addSwitch(args, '--compact');
    const result = runTmeet(args);
    return print({ ok: result.ok, data: result.data, ...(result.ok ? {} : { error: result.stderr || result.stdout }) });
  }

  if (command === 'meeting:list-ended') {
    const args = ['meeting', 'list-ended', '--format', 'json'];
    addFlag(args, '--start', arg('--start'));
    addFlag(args, '--end', arg('--end'));
    addSwitch(args, '--compact');
    const result = runTmeet(args);
    return print({ ok: result.ok, data: result.data, ...(result.ok ? {} : { error: result.stderr || result.stdout }) });
  }

  if (command === 'meeting:search') {
    const args = ['meeting', 'search', '--format', 'json'];
    addFlag(args, '--query', arg('--query'));
    addFlag(args, '--meeting-code', arg('--meeting-code') || arg('--code'));
    addFlag(args, '--start', arg('--start'));
    addFlag(args, '--end', arg('--end'));
    addSwitch(args, '--compact');
    const result = runTmeet(args);
    return print({ ok: result.ok, data: result.data, ...(result.ok ? {} : { error: result.stderr || result.stdout }) });
  }

  if (['meeting:minutes', 'minutes:get', 'record:minutes'].includes(command)) {
    return print(await minutesForMeeting());
  }

  if (['record:list', 'meeting:records'].includes(command)) {
    const code = String(arg('--code') || arg('--meeting-code')).replace(/\s|-/g, '');
    if (!/^\d{9,12}$/.test(code)) throw new Error('record:list 需要 9-12 位数字 --code');
    const { result, files } = recordFilesForMeeting(code, arg('--start'), arg('--end'));
    return print({ ok: result.ok, meeting_code: code, records: files, data: result.data, ...(result.ok ? {} : { error: result.stderr || result.stdout }) });
  }

  if (['join', 'meeting:join'].includes(command)) return print(joinMeeting());
  if (['close', 'meeting:close', 'client:close'].includes(command)) return print(await closeMeeting());
  if (['client:status', 'client'].includes(command)) return print({ ok: true, ...clientStatus() });

  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((error) => {
  print({ ok: false, error: String(error && error.message ? error.message : error) });
  process.exitCode = 1;
});
