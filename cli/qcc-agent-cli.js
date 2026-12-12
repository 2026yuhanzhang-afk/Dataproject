#!/usr/bin/env node
/**
 * 企查查官方 qcc-agent-cli 的投行适配入口。
 * - health：输出 JSON，供平台 CLI 连接自检；不触发网络请求。
 * - 其他命令：原样转发给 qcc-agent-cli，保留其退出码与 stdout/stderr。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(__dirname, '..', 'node_modules', 'qcc-agent-cli', 'bin', 'index.js');
const CONFIG = path.join(os.homedir(), '.qcc', 'config.json');

function health() {
  let configured = false;
  let baseUrl = '';
  let error = '';
  try {
    if (fs.existsSync(CONFIG)) {
      const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
      baseUrl = String(config?.mcp?.baseUrl || '');
      configured = Boolean(baseUrl && config?.mcp?.authorization);
      if (!config?.mcp?.authorization) error = '缺少 mcp.authorization';
    } else {
      error = '尚未初始化 qcc 配置';
    }
  } catch (e) {
    error = e.message;
  }
  console.log(JSON.stringify({
    ok: fs.existsSync(CLI),
    runtime: 'Qichacha',
    cli: 'qcc-agent-cli',
    version: '1.0.11',
    configured,
    base_url: baseUrl,
    missing: configured ? [] : ['QCC_API_KEY'],
    error: !fs.existsSync(CLI) ? 'qcc-agent-cli 未安装' : (error || undefined),
  }));
}

if (String(process.argv[2] || '').toLowerCase() === 'health') {
  health();
} else if (!fs.existsSync(CLI)) {
  console.error('qcc-agent-cli 未安装');
  process.exit(1);
} else {
  const child = spawn(process.execPath, [CLI, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, NO_UPDATE_NOTIFIER: '1' },
  });
  child.on('exit', (code) => process.exit(code == null ? 1 : code));
  child.on('error', (e) => { console.error(e.message); process.exit(1); });
}
