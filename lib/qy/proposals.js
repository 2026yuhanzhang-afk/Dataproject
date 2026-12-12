// 确认卡片机制（写操作三段式）：提案 → 确认 → 执行 → 留痕；L1 自动执行且 24 小时内可撤销。
// 安全要点：
//   1. 执行只认提案编号：执行的永远是提案表里那一份 payload（人确认时看到的那一份）；
//   2. 只有 executors.js 白名单里的执行器能写业务表；
//   3. L2+ 无确认人不执行，数据库 CHECK 约束兜底（见 v105），合规自检口径 = L2+ 未确认执行次数 = 0；
//   4. L3（改代码 / 改权限 / 删数据）不走本机制，走 sysadmin → proposal → publish 链路。
import { validatePayload } from './form-schema.js';
import { getExecutor } from './executors.js';
import { writeOperationLog } from '../audit-log.js';

export const UNDO_WINDOW_HOURS = 24;

function httpError(message, status = 400, extra) {
  const e = new Error(message);
  e.status = status;
  if (extra) Object.assign(e, extra);
  return e;
}

export async function loadSchema(sql, code) {
  const [s] = await sql`SELECT * FROM form_schemas WHERE code = ${code} AND enabled = true`;
  if (!s) throw httpError(`表单不存在或已停用：${code}`, 404);
  return s;
}

export function canConfirm(user, schema) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  return (schema.confirm_roles || []).includes(user.role);
}

async function addEvent(sql, proposalId, event, user, detail = {}) {
  await sql`INSERT INTO action_proposal_events (proposal_id, event, actor_id, actor_name, detail)
    VALUES (${proposalId}, ${event}, ${user?.id || null}, ${user?.full_name || user?.username || ''}, ${sql.json(detail)})`;
}

function logOp(sql, user, action, p) {
  return writeOperationLog(sql, {
    actor_type: p.proposed_by_agent && action === '提案' ? 'agent' : 'user',
    actor_id: user?.id, actor_name: user?.full_name, username: user?.username,
    action: `确认卡片·${action}`, resource: `action_proposals/${p.seq}`,
    detail: `${p.form_code} ${p.risk_level}`, status_code: 200,
  });
}

// 创建提案。L1 立即自动执行；L2 进入待确认；L3 拒绝。
export async function createProposal(sql, { formCode, payload, user, agent = '', sourceText = '', sourceKind = 'manual', sourceRef = '' }) {
  const schema = await loadSchema(sql, formCode);
  if (schema.risk_level === 'L3') throw httpError('L3 操作（改代码、改权限、删数据）须走系统管理员提案链路', 400);
  const { values, errors } = validatePayload(schema.fields, payload);
  if (errors.length) throw httpError(errors[0].message, 400, { errors });
  const [p] = await sql`INSERT INTO action_proposals
      (form_code, risk_level, payload, source_text, source_kind, source_ref, proposed_by, proposed_by_agent)
    VALUES (${schema.code}, ${schema.risk_level}, ${sql.json(values)}, ${sourceText}, ${sourceKind}, ${sourceRef},
            ${user?.id || null}, ${agent})
    RETURNING *`;
  await addEvent(sql, p.id, 'proposed', user, { agent, payload: values });
  logOp(sql, user, '提案', p);
  if (schema.risk_level === 'L0' || schema.risk_level === 'L1') {
    return executeProposal(sql, p.id, user, { auto: true });
  }
  return getProposal(sql, p.id);
}

async function executeProposal(sql, id, user, { auto = false } = {}) {
  try {
    await sql.begin(async (tx) => {
      const [p] = await tx`SELECT * FROM action_proposals WHERE id = ${id} FOR UPDATE`;
      if (!p) throw httpError('提案不存在', 404);
      if (p.status !== 'pending') throw httpError(`提案状态为 ${p.status}，不能执行`, 409);
      const needsConfirm = p.risk_level === 'L2' || p.risk_level === 'L3';
      if (needsConfirm && auto) throw httpError('L2 及以上必须人工确认', 403);
      const schema = await loadSchema(tx, p.form_code);
      const ex = getExecutor(schema.executor);
      const { values, errors } = validatePayload(schema.fields, p.payload);
      if (errors.length) throw httpError(errors[0].message, 400, { errors });
      await ex.check(tx, values);
      const snapshot = await ex.snapshot(tx, values);
      const result = await ex.apply(tx, values, { proposalId: p.id, actorId: user?.id || null, actorName: user?.full_name || '' });
      const undoable = p.risk_level === 'L1' && typeof ex.undo === 'function';
      await tx`UPDATE action_proposals SET
          status = 'executed', executed_at = now(), updated_at = now(),
          confirmed_by = ${needsConfirm ? user.id : null},
          confirmed_at = ${needsConfirm ? tx`now()` : null},
          undo_deadline = ${undoable ? tx`now() + make_interval(hours => ${UNDO_WINDOW_HOURS})` : null},
          snapshot = ${snapshot == null ? null : tx.json(snapshot)},
          result = ${tx.json(result)}
        WHERE id = ${id}`;
      await addEvent(tx, id, auto ? 'auto_executed' : 'confirmed_executed', user, { result });
    });
  } catch (e) {
    const msg = e.message || '执行失败';
    if (auto) {
      await sql`UPDATE action_proposals SET status = 'failed', error = ${msg}, updated_at = now() WHERE id = ${id} AND status = 'pending'`;
      await addEvent(sql, id, 'failed', user, { error: msg });
    } else {
      await addEvent(sql, id, 'execute_error', user, { error: msg });
    }
    throw e;
  }
  const p = await getProposal(sql, id);
  logOp(sql, user, auto ? '自动执行' : '确认执行', p);
  return p;
}

export async function confirmProposal(sql, id, user, edits = null) {
  const [p] = await sql`SELECT * FROM action_proposals WHERE id = ${id}`;
  if (!p) throw httpError('提案不存在', 404);
  if (p.status !== 'pending') throw httpError(`提案状态为 ${p.status}，不能确认`, 409);
  const schema = await loadSchema(sql, p.form_code);
  if (!canConfirm(user, schema)) throw httpError('当前角色无权确认此类卡片', 403);
  if (p.proposed_by === user.id && !p.proposed_by_agent && user.role !== 'super_admin') {
    throw httpError('不能确认自己手工发起的 L2 提案', 403);
  }
  if (edits && typeof edits === 'object' && Object.keys(edits).length) {
    const merged = { ...p.payload, ...edits };
    const { values, errors } = validatePayload(schema.fields, merged);
    if (errors.length) throw httpError(errors[0].message, 400, { errors });
    const changed = Object.keys(values).filter((k) => JSON.stringify(values[k]) !== JSON.stringify(p.payload[k] ?? null));
    if (changed.length) {
      await sql`UPDATE action_proposals SET payload = ${sql.json(values)}, updated_at = now() WHERE id = ${id} AND status = 'pending'`;
      await addEvent(sql, id, 'edited', user, { changed, before: p.payload, after: values });
    }
  }
  return executeProposal(sql, id, user, { auto: false });
}

export async function rejectProposal(sql, id, user, reason = '') {
  const [p] = await sql`SELECT * FROM action_proposals WHERE id = ${id}`;
  if (!p) throw httpError('提案不存在', 404);
  if (p.status !== 'pending') throw httpError(`提案状态为 ${p.status}，不能驳回`, 409);
  const schema = await loadSchema(sql, p.form_code);
  const isOwner = p.proposed_by === user.id;
  if (!canConfirm(user, schema) && !isOwner) throw httpError('当前角色无权处理此类卡片', 403);
  const status = isOwner && !canConfirm(user, schema) ? 'cancelled' : 'rejected';
  await sql`UPDATE action_proposals SET status = ${status}, reject_reason = ${String(reason || '')}, updated_at = now() WHERE id = ${id}`;
  await addEvent(sql, id, status, user, { reason });
  const out = await getProposal(sql, id);
  logOp(sql, user, status === 'rejected' ? '驳回' : '撤回', out);
  return out;
}

export async function undoProposal(sql, id, user) {
  await sql.begin(async (tx) => {
    const [p] = await tx`SELECT * FROM action_proposals WHERE id = ${id} FOR UPDATE`;
    if (!p) throw httpError('提案不存在', 404);
    if (p.status !== 'executed') throw httpError('只有已执行的提案可以撤销', 409);
    if (p.risk_level !== 'L1') throw httpError('只有 L1 操作支持一键撤销', 400);
    if (!p.undo_deadline || new Date(p.undo_deadline) < new Date()) throw httpError(`已超过 ${UNDO_WINDOW_HOURS} 小时撤销期限`, 409);
    const schema = await loadSchema(tx, p.form_code);
    if (p.proposed_by !== user.id && !canConfirm(user, schema)) throw httpError('只有发起人或有权角色可以撤销', 403);
    const ex = getExecutor(schema.executor);
    if (typeof ex.undo !== 'function') throw httpError('该操作不支持撤销', 400);
    await ex.undo(tx, p.snapshot, p.result);
    await tx`UPDATE action_proposals SET status = 'undone', undone_by = ${user.id}, undone_at = now(), updated_at = now() WHERE id = ${id}`;
    await addEvent(tx, id, 'undone', user, {});
  });
  const p = await getProposal(sql, id);
  logOp(sql, user, '撤销', p);
  return p;
}

// 引用字段（ref:*）的可读名称，卡片上显示“合同编号 名称”而不是 UUID
const REF_LABEL_SQL = {
  contract: (sql, ids) => sql`SELECT id, contract_no || ' ' || title AS label FROM contracts WHERE id = ANY(${ids}::uuid[])`,
  company: (sql, ids) => sql`SELECT id, full_name AS label FROM companies WHERE id = ANY(${ids}::uuid[])`,
  project: (sql, ids) => sql`SELECT id, name AS label FROM projects WHERE id = ANY(${ids}::uuid[])`,
};

export async function resolveDisplay(sql, rows, formsByCode) {
  const want = {};
  for (const r of rows) {
    for (const f of formsByCode[r.form_code] || []) {
      const kind = String(f.type).startsWith('ref:') ? f.type.slice(4) : null;
      const v = r.payload?.[f.key];
      if (kind && REF_LABEL_SQL[kind] && v) (want[kind] ||= new Set()).add(v);
    }
  }
  const labels = {};
  for (const [kind, set] of Object.entries(want)) {
    for (const x of await REF_LABEL_SQL[kind](sql, [...set])) labels[x.id] = x.label;
  }
  for (const r of rows) {
    r.display = {};
    for (const f of formsByCode[r.form_code] || []) {
      const v = r.payload?.[f.key];
      if (String(f.type).startsWith('ref:') && v) r.display[f.key] = labels[v] || v;
    }
  }
  return rows;
}

export async function getProposal(sql, id) {
  const [p] = await sql`SELECT ap.*, fs.title AS form_title, fs.fields AS form_fields, fs.confirm_roles,
      pu.full_name AS proposed_by_name, cu.full_name AS confirmed_by_name
    FROM action_proposals ap
    JOIN form_schemas fs ON fs.code = ap.form_code
    LEFT JOIN oa_users pu ON pu.id = ap.proposed_by
    LEFT JOIN oa_users cu ON cu.id = ap.confirmed_by
    WHERE ap.id = ${id}`;
  if (!p) throw httpError('提案不存在', 404);
  const events = await sql`SELECT event, actor_name, detail, created_at FROM action_proposal_events WHERE proposal_id = ${id} ORDER BY id`;
  await resolveDisplay(sql, [p], { [p.form_code]: p.form_fields });
  return { ...p, events };
}

// scope: all / todo（我可确认的待办）/ mine（我发起的）
export async function listProposals(sql, user, { scope = 'all', status = '', limit = 100 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const rows = await sql`SELECT ap.id, ap.seq, ap.form_code, fs.title AS form_title, ap.risk_level, ap.status,
      ap.payload, ap.source_text, ap.proposed_by, ap.proposed_by_agent, pu.full_name AS proposed_by_name,
      cu.full_name AS confirmed_by_name, ap.created_at, ap.executed_at, ap.undo_deadline, fs.confirm_roles
    FROM action_proposals ap
    JOIN form_schemas fs ON fs.code = ap.form_code
    LEFT JOIN oa_users pu ON pu.id = ap.proposed_by
    LEFT JOIN oa_users cu ON cu.id = ap.confirmed_by
    WHERE (${status} = '' OR ap.status = ${status})
      AND (${scope} <> 'mine' OR ap.proposed_by = ${user.id})
      AND (${scope} <> 'todo' OR ap.status = 'pending')
    ORDER BY ap.created_at DESC LIMIT ${lim}`;
  const out = rows
    .filter((r) => scope !== 'todo' || canConfirm(user, r))
    .map((r) => ({ ...r, can_confirm: r.status === 'pending' && canConfirm(user, r) }));
  const forms = Object.fromEntries((await sql`SELECT code, fields FROM form_schemas`).map((f) => [f.code, f.fields]));
  return resolveDisplay(sql, out, forms);
}

export async function complianceReport(sql) {
  const [v] = await sql`SELECT count(*)::int AS n FROM action_proposals
    WHERE status IN ('executed','undone') AND risk_level IN ('L2','L3') AND confirmed_at IS NULL`;
  const byLevel = await sql`SELECT risk_level, status, count(*)::int AS n FROM action_proposals GROUP BY 1, 2 ORDER BY 1, 2`;
  return {
    l2_unconfirmed_executions: v.n,
    passed: v.n === 0,
    definition: 'L2 及以上风险级别的提案，未经人工确认即执行的次数，必须为 0',
    breakdown: byLevel,
    checked_at: new Date().toISOString(),
  };
}
