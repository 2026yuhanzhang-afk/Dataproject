// 腾讯会议 CLI 服务端适配：只负责调用本机 CLI，不保存任何腾讯会议密码或令牌。
import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = process.env.TENCENT_MEETING_CLI || path.join(HERE, '..', 'cli', 'tencent-meeting-cli.js');

function runCli(args, timeout = 120000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: path.dirname(CLI),
      windowsHide: true,
      env: { ...process.env, PATH: `${path.dirname(CLI)}${path.delimiter}${process.env.PATH || ''}` },
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, error: `腾讯会议 CLI 执行超时（${Math.round(timeout / 1000)}s）`, stdout, stderr });
    }, timeout);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish({ ok: false, error: error.message, stdout, stderr }));
    child.on('close', (code) => {
      let data = null;
      try { data = JSON.parse(String(stdout || '').trim()); } catch { /* plain text */ }
      finish({
        ok: code === 0 && (!data || data.ok !== false),
        code,
        data,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        error: code === 0 ? undefined : (String(stderr || stdout || '').trim() || `退出码 ${code}`),
      });
    });
  });
}

function first(value, keys) {
  if (!value || typeof value !== 'object') return null;
  for (const key of keys) {
    if (value[key] !== undefined && value[key] !== null && value[key] !== '') return value[key];
  }
  return null;
}

export function createTencentMeetingService() {
  return {
    status: () => runCli(['health'], 30000),
    clientStatus: () => runCli(['client:status'], 30000),
    create: (options) => {
      const args = ['meeting:create'];
      const pairs = [
        ['--subject', options.subject],
        ['--start', options.start],
        ['--end', options.end],
        ['--password', options.password],
        ['--timezone', options.timezone || 'Asia/Shanghai'],
        ['--waiting-room', options.waitingRoom ? '--waiting-room' : ''],
        ['--auto-record-type', options.autoRecordType],
      ];
      for (const [flag, value] of pairs) {
        if (!value) continue;
        if (flag === '--waiting-room') args.push(flag);
        else args.push(flag, String(value));
      }
      return runCli(args, 60000).then((result) => {
        const meeting = result.data || {};
        return {
          ...result,
          meeting_code: first(meeting, ['meeting_code', 'meetingCode']) || null,
          meeting_id: first(meeting, ['meeting_id', 'meetingId']) || null,
          join_url: first(meeting, ['join_url', 'joinUrl']) || null,
          password: first(meeting, ['password']) || options.password || null,
        };
      });
    },
    get: (code) => runCli(['meeting:get', '--code', String(code)], 30000),
    minutes: (code, start, end) => {
      const args = ['meeting:minutes', '--code', String(code)];
      if (start) args.push('--start', start);
      if (end) args.push('--end', end);
      return runCli(args, 180000);
    },
    join: (code) => runCli(['join', '--code', String(code)], 30000),
    close: () => runCli(['close'], 30000),
  };
}
