import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const QCC_CLI_PATH = process.env.QCC_CLI_PATH || path.join(__dirname, '..', 'node_modules', 'qcc-agent-cli', 'bin', 'index.js');
export const QCC_CONFIG_PATH = process.env.QCC_CONFIG_PATH || path.join(os.homedir(), '.qcc', 'config.json');

const MAX_OUTPUT = 8 * 1024 * 1024;

export class QccCliError extends Error {
  constructor(message, code = 'QCC_ERROR', status = 502, detail = '') {
    super(message);
    this.name = 'QccCliError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

function stripAnsi(text) {
  return String(text || '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
}

function redact(text) {
  return String(text || '')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***')
    .replace(/(authorization["'\s:]+)[^"'\s,}]+/gi, '$1***');
}

export function qccStatus() {
  const status = {
    cli_path: QCC_CLI_PATH,
    cli_installed: fs.existsSync(QCC_CLI_PATH),
    config_path: QCC_CONFIG_PATH,
    config_exists: false,
    configured: false,
    base_url: '',
    version: '',
    error: '',
  };
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'qcc-agent-cli', 'package.json'), 'utf8'));
    status.version = pkg.version || '';
  } catch { /* ignore */ }
  try {
    if (fs.existsSync(QCC_CONFIG_PATH)) {
      status.config_exists = true;
      const config = JSON.parse(fs.readFileSync(QCC_CONFIG_PATH, 'utf8'));
      status.base_url = String(config?.mcp?.baseUrl || '');
      status.configured = Boolean(status.cli_installed && config?.mcp?.baseUrl && config?.mcp?.authorization);
      if (!config?.mcp?.authorization) status.error = '配置文件缺少 mcp.authorization';
    } else {
      status.error = '尚未初始化企查查 CLI';
    }
  } catch (e) {
    status.error = `配置文件无法读取：${e.message}`;
  }
  return status;
}

function runCli(args, timeout = 60000) {
  if (!fs.existsSync(QCC_CLI_PATH)) {
    return Promise.reject(new QccCliError('企查查 CLI 未安装，请先安装 qcc-agent-cli', 'QCC_CLI_MISSING', 503));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [QCC_CLI_PATH, ...args], {
      cwd: path.dirname(QCC_CLI_PATH),
      windowsHide: true,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1', FORCE_COLOR: '0' },
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new QccCliError('企查查查询超时，请稍后重试', 'QCC_TIMEOUT', 504));
    }, timeout);
    child.stdout.on('data', (buf) => {
      stdout += buf.toString('utf8');
      if (stdout.length > MAX_OUTPUT) {
        child.kill();
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new QccCliError('企查查返回内容过大', 'QCC_RESPONSE_TOO_LARGE', 502));
        }
      }
    });
    child.stderr.on('data', (buf) => {
      stderr += buf.toString('utf8');
      if (stderr.length > MAX_OUTPUT) stderr = stderr.slice(-MAX_OUTPUT);
    });
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new QccCliError(`无法启动企查查 CLI：${e.message}`, 'QCC_CLI_MISSING', 503));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout: stripAnsi(stdout), stderr: stripAnsi(stderr) });
    });
  });
}

function parseJsonOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* continue */ }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { /* continue */ }
  }
  return null;
}

function normalizeKey(key) {
  return String(key || '').toLowerCase().replace(/[\s_\-()（）:：]/g, '');
}

function* walk(value, depth = 0) {
  if (depth > 10 || value == null) return;
  if (Array.isArray(value)) {
    for (const item of value) yield* walk(item, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [key, val] of Object.entries(value)) {
      if (val && typeof val === 'object') {
        if (typeof val.text === 'string' && val.text.trim().startsWith('{')) {
          try { yield* walk(JSON.parse(val.text), depth + 1); } catch { /* ignore */ }
        }
        yield* walk(val, depth + 1);
      } else {
        if (typeof val === 'string' && val.trim().startsWith('{')) {
          try { yield* walk(JSON.parse(val), depth + 1); } catch { /* ignore */ }
        }
        yield [key, val];
      }
    }
  }
}

function findField(payload, aliases) {
  const wanted = new Set(aliases.map(normalizeKey));
  for (const [key, value] of walk(payload)) {
    if (wanted.has(normalizeKey(key)) && value !== '' && value !== null && value !== undefined) {
      return value;
    }
  }
  return undefined;
}

function cleanText(value, max = 2000) {
  if (value === null || value === undefined) return '';
  const text = String(value).replace(/\r\n/g, '\n').trim();
  return text.length > max ? text.slice(0, max) : text;
}

export function parseCapitalToYuan(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const text = String(value).replace(/,/g, '').trim();
  const match = text.match(/(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  let amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  if (/亿/.test(text)) amount *= 100000000;
  else if (/万/.test(text)) amount *= 10000;
  return Math.round(amount * 100) / 100;
}

function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{10,13}$/.test(String(value))) {
    const n = Number(value);
    const ms = String(value).length === 13 ? n : n * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const m = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  const d = new Date(text);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

export function normalizeCompanyPayload(payload, query = '') {
  const company = {
    full_name: cleanText(findField(payload, ['企业名称', '公司名称', 'companyName', 'company_name', 'name', 'entName']), 200) || query,
    credit_code: cleanText(findField(payload, ['统一社会信用代码', '社会信用代码', 'creditCode', 'credit_code', 'unifiedSocialCreditCode', 'socialCreditCode', 'taxNumber']), 40),
    legal_representative: cleanText(findField(payload, ['法定代表人', '法人代表', 'legalPerson', 'legalRepresentative', 'legal_representative', 'operName']), 80),
    company_type: cleanText(findField(payload, ['企业类型', '公司类型', 'companyType', 'company_type', 'companyOrgType', 'entType']), 120),
    registration_status: cleanText(findField(payload, ['登记状态', '经营状态', 'registrationStatus', 'registration_status', 'regStatus', 'status']), 80),
    founded_at: toDate(findField(payload, ['成立日期', '成立时间', 'establishedDate', 'established_date', 'founded_at', 'foundDate', 'startDate', 'estiblishTime'])),
    registered_capital: parseCapitalToYuan(findField(payload, ['注册资本', 'registeredCapital', 'registered_capital', 'regCapital'])),
    paid_in_capital: parseCapitalToYuan(findField(payload, ['实缴资本', '实收资本', 'paidInCapital', 'paid_in_capital', 'realCapital'])),
    registered_address: cleanText(findField(payload, ['注册地址', '企业地址', '地址', 'registeredAddress', 'registered_address', 'regAddress', 'address']), 500),
    business_scope: cleanText(findField(payload, ['经营范围', 'businessScope', 'business_scope', 'scope', 'operatingScope']), 8000),
    registration_authority: cleanText(findField(payload, ['登记机关', '注册机关', 'registrationAuthority', 'registration_authority', 'regAuthority']), 200),
    approved_at: toDate(findField(payload, ['核准日期', '核准时间', 'approvedDate', 'approved_at', 'approvalDate'])),
  };
  if (!company.full_name && !company.credit_code) {
    throw new QccCliError('企查查未返回可识别的企业工商信息', 'QCC_EMPTY', 404);
  }
  return company;
}

export async function lookupCompany(nameOrCode) {
  const keyword = String(nameOrCode || '').trim();
  if (!keyword) throw new QccCliError('请先填写公司全称或统一社会信用代码', 'QCC_NAME_REQUIRED', 400);
  if (keyword.length > 200) throw new QccCliError('公司名称或信用代码过长', 'QCC_NAME_INVALID', 400);
  const status = qccStatus();
  if (!status.configured) {
    throw new QccCliError(
      '企查查 CLI 尚未配置 API Key。请先在服务器执行 qcc init --authorization "Bearer YOUR_API_KEY" 完成授权，再回到这里补全。',
      'QCC_NOT_CONFIGURED',
      409,
      status.error,
    );
  }
  const result = await runCli(['company', 'get_company_registration_info', '--searchKey', keyword, '--json'], 60000);
  if (result.code !== 0) {
    const message = redact(result.stderr || result.stdout || '').trim();
    const lower = message.toLowerCase();
    if (lower.includes('凭证') || lower.includes('auth') || lower.includes('401') || lower.includes('403')) {
      throw new QccCliError('企查查 API Key 无效或已过期，请重新执行 qcc init', 'QCC_AUTH_FAILED', 401, message.slice(-1200));
    }
    throw new QccCliError('企查查查询失败', 'QCC_CALL_FAILED', 502, message.slice(-1200));
  }
  const payload = parseJsonOutput(result.stdout);
  if (!payload) throw new QccCliError('企查查返回内容不是有效 JSON', 'QCC_BAD_RESPONSE', 502);
  const company = normalizeCompanyPayload(payload, keyword);
  return {
    source: 'qcc-agent-cli',
    query: keyword,
    fetched_at: new Date().toISOString(),
    company,
  };
}
