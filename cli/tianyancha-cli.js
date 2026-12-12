#!/usr/bin/env node
/**
 * 天眼查 CLI
 * 环境变量：TIANYANCHA_TOKEN（开放平台 Token）
 *           TIANYANCHA_BASE_URL（可选，默认 https://open.api.tianyancha.com）
 */
import process from 'node:process';

const BASE = String(process.env.TIANYANCHA_BASE_URL || 'https://open.api.tianyancha.com').replace(/\/+$/, '');
const TOKEN = String(process.env.TIANYANCHA_TOKEN || '').trim();

function arg(name, fallback = '') {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
function print(value) { process.stdout.write(JSON.stringify(value, null, 2) + '\n'); }

async function get(path, query = {}) {
  if (!TOKEN) throw new Error('缺少 TIANYANCHA_TOKEN');
  const url = new URL(BASE + path);
  Object.entries(query).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v)); });
  const res = await fetch(url, { headers: { accept: 'application/json', Authorization: TOKEN } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || (data.error_code && data.error_code !== 0)) {
    throw new Error(data.reason || data.message || `HTTP ${res.status}`);
  }
  return data;
}

async function main() {
  const command = String(process.argv[2] || 'help').toLowerCase();
  if (['help', '--help', '-h'].includes(command)) {
    return print({
      ok: true, name: 'tianyancha-cli', runtime: 'Tianyancha', configured: Boolean(TOKEN),
      commands: { health: '检查 Token', company: '企业工商信息', search: '企业搜索' },
      examples: ['node cli/tianyancha-cli.js health', 'node cli/tianyancha-cli.js company --name 北京百度网讯科技有限公司'],
    });
  }
  if (command === 'health') {
    return print({ ok: Boolean(TOKEN), runtime: 'Tianyancha', base_url: BASE, configured: Boolean(TOKEN), missing: TOKEN ? [] : ['TIANYANCHA_TOKEN'] });
  }
  if (command === 'company') {
    const keyword = arg('--name') || arg('--keyword');
    if (!keyword) throw new Error('company 需要 --name');
    return print({ ok: true, data: await get('/services/open/ic/baseinfoV2/2.0', { keyword }) });
  }
  if (command === 'search') {
    const keyword = arg('--name') || arg('--keyword');
    if (!keyword) throw new Error('search 需要 --name');
    return print({ ok: true, data: await get('/services/open/search/2.0', { word: keyword, pageSize: arg('--limit', '10'), pageNum: '1' }) });
  }
  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((e) => { print({ ok: false, error: String(e && e.message ? e.message : e) }); process.exitCode = 1; });
