// form_schemas 字段校验与归一化：一份定义同时驱动卡片渲染、Agent 抽取、服务端校验。
// 字段类型：text / integer / money / date / enum / json / ref:contract / ref:company / ref:project

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isEmpty(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function validDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 返回 { values, errors }；values 只包含 schema 中声明的字段（多余字段丢弃，防止注入列名）
export function validatePayload(fields, payload = {}) {
  const values = {};
  const errors = [];
  for (const f of fields) {
    const raw = payload[f.key];
    if (isEmpty(raw)) {
      if (f.required) errors.push({ key: f.key, message: `${f.label}为必填项` });
      else values[f.key] = null;
      continue;
    }
    const type = String(f.type || 'text');
    let v = raw;
    if (type === 'text') {
      v = String(raw).trim();
      if (f.pattern && !new RegExp(f.pattern).test(v)) errors.push({ key: f.key, message: `${f.label}格式不正确` });
      if (v.length > (f.maxLength || 2000)) errors.push({ key: f.key, message: `${f.label}过长` });
    } else if (type === 'integer') {
      v = Number(raw);
      if (!Number.isInteger(v)) { errors.push({ key: f.key, message: `${f.label}须为整数` }); continue; }
    } else if (type === 'money') {
      v = Number(String(raw).replace(/[,，\s]/g, ''));
      if (!Number.isFinite(v)) { errors.push({ key: f.key, message: `${f.label}须为数字` }); continue; }
      v = Math.round(v * 100) / 100;
    } else if (type === 'date') {
      v = String(raw).trim();
      if (!validDate(v)) { errors.push({ key: f.key, message: `${f.label}须为 YYYY-MM-DD` }); continue; }
    } else if (type === 'enum') {
      v = String(raw).trim();
      if (!(f.options || []).includes(v)) { errors.push({ key: f.key, message: `${f.label}须为：${(f.options || []).join('/')}` }); continue; }
    } else if (type === 'json') {
      if (typeof raw === 'string') {
        try { v = JSON.parse(raw); } catch { errors.push({ key: f.key, message: `${f.label}须为 JSON` }); continue; }
      }
    } else if (type.startsWith('ref:')) {
      v = String(raw).trim();
      if (!UUID_RE.test(v)) { errors.push({ key: f.key, message: `${f.label}未匹配到有效记录` }); continue; }
    } else {
      errors.push({ key: f.key, message: `${f.label}字段类型未知：${type}` });
      continue;
    }
    if ((type === 'integer' || type === 'money') && f.min !== undefined && v < f.min) errors.push({ key: f.key, message: `${f.label}不能小于 ${f.min}` });
    if ((type === 'integer' || type === 'money') && f.max !== undefined && v > f.max) errors.push({ key: f.key, message: `${f.label}不能大于 ${f.max}` });
    values[f.key] = v;
  }
  return { values, errors };
}

// 生成给 Agent 的抽取提示片段（同一份定义驱动 Agent）
export function extractionPrompt(schema) {
  const lines = schema.fields.map((f) => {
    const extra = f.type === 'enum' ? `，可选：${f.options.join('/')}` : '';
    return `- ${f.key}（${f.label}，${f.type}${f.required ? '，必填' : ''}${extra}）`;
  });
  return `表单「${schema.title}」（风险级别 ${schema.risk_level}）。请从用户发言中抽取以下字段，无法确定的留空，不要猜测：\n${lines.join('\n')}`;
}
