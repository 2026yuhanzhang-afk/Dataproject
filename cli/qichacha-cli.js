#!/usr/bin/env node
/**
 * 企查查 CLI
 * 环境变量：QCC_APP_KEY、QCC_SECRET_KEY
 *           QCC_BASE_URL（可选，默认 https://api.qichacha.com）
 */
import crypto from 'node:crypto';
import process from 'node:process';

const BASE = String(process.env.QCC_BASE_URL || 'https://api.qichacha.com').replace(/\/+$/, '');
const APP_KEY = String(process.env.QCC_APP_KEY || '').trim();
const SECRET_KEY = String(process.env.QCC_SECRET_KEY || '').trim();

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

async function get(path, query = {}) {
  if (!APP_KEY || !SECRET_KEY) throw new Error('缺少 QCC_APP_KEY / QCC_SECRET_KEY');
  const timespan = String(Math.floor(Date.now() / 1000));
  const token = crypto.createHash('md5').update(APP_KEY + timespan + SECRET_KEY).digest('hex').toUpperCase();
  const url = new URL(BASE + path);
  url.searchParams.set('key', APP_KEY);
  Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v)); });
  const res = await fetch(url, { headers: { accept: 'application/json', Token: token, Timespan: timespan } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.Status != null && String(data.Status) !== '200')) {
    throw new Error(data.Message || data.message || `HTTP ${res.status}`);
  }
  return data;
}

async function main() {
  const command = String(process.argv[2] || 'help').toLowerCase();
  if (['help', '--help', '-h'].includes(command)) {
    return print({
      ok: true, name: 'qcc-cli', runtime: 'Qichacha', configured: Boolean(APP_KEY && SECRET_KEY),
      commands: { health: '检查 AppKey / SecretKey', company: '企业工商信息' },
      examples: ['node cli/qichacha-cli.js health', 'node cli/qichacha-cli.js company --name 企查查科技股份有限公司'],
    });
  }
  if (command === 'health') {
    return print({
      ok: Boolean(APP_KEY && SECRET_KEY), runtime: 'Qichacha', base_url: BASE,
      configured: Boolean(APP_KEY && SECRET_KEY),
      missing: ['QCC_APP_KEY', 'QCC_SECRET_KEY'].filter((name) => !process.env[name]),
    });
  }
  if (command === 'company') {
    const keyword = arg('--name') || arg('--keyword');
    if (!keyword) throw new Error('company 需要 --name');
    return print({ ok: true, data: await get('/ECIV4/GetBasicDetailsByName', { keyword }) });
  }
  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((e) => { print({ ok: false, error: String(e && e.message ? e.message : e) }); process.exitCode = 1; });
