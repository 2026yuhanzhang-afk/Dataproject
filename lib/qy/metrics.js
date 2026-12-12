// 看板指标：metric_defs 是唯一口径来源。指标 SQL 一律在只读事务里执行，并限制执行时长。
const MAX_DETAIL_ROWS = 500;

function httpError(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export function canSeeMetric(user, def) {
  const roles = def.visible_roles || [];
  if (!roles.length) return true;
  return Boolean(user && (user.role === 'super_admin' || roles.includes(user.role)));
}

async function readOnly(sql, fn) {
  return sql.begin('read only', async (tx) => {
    await tx`SET LOCAL statement_timeout = '5s'`;
    return fn(tx);
  });
}

export async function listMetricDefs(sql) {
  return sql`SELECT code, title, unit, definition, owner, visible_roles, sort, value_sql, detail_sql
    FROM metric_defs WHERE enabled = true ORDER BY sort, code`;
}

export async function computeMetric(sql, def) {
  const rows = await readOnly(sql, (tx) => tx.unsafe(def.value_sql));
  const v = rows[0]?.value;
  return v == null ? 0 : Number(v);
}

export async function dashboard(sql, user) {
  const defs = (await listMetricDefs(sql)).filter((d) => canSeeMetric(user, d));
  const out = [];
  for (const d of defs) {
    let value = null;
    let error = '';
    try { value = await computeMetric(sql, d); } catch (e) { error = e.message; }
    const trend = await sql`SELECT snap_date, value FROM metric_snapshots WHERE metric_code = ${d.code}
      AND snap_date >= CURRENT_DATE - 30 ORDER BY snap_date`;
    out.push({ code: d.code, title: d.title, unit: d.unit, definition: d.definition, owner: d.owner, value, error,
      trend: trend.map((t) => ({ date: t.snap_date, value: Number(t.value) })) });
  }
  return out;
}

export async function metricDetail(sql, user, code) {
  const [def] = await sql`SELECT * FROM metric_defs WHERE code = ${code} AND enabled = true`;
  if (!def) throw httpError('指标不存在', 404);
  if (!canSeeMetric(user, def)) throw httpError('当前角色无权查看该指标', 403);
  const rows = await readOnly(sql, (tx) => tx.unsafe(`SELECT * FROM (${def.detail_sql}) d LIMIT ${MAX_DETAIL_ROWS + 1}`));
  const columns = rows.columns ? rows.columns.map((c) => c.name) : Object.keys(rows[0] || {});
  return {
    code: def.code, title: def.title, unit: def.unit, definition: def.definition,
    value: await computeMetric(sql, def),
    columns, rows: rows.slice(0, MAX_DETAIL_ROWS).map((r) => ({ ...r })), truncated: rows.length > MAX_DETAIL_ROWS,
  };
}

// 每日快照：同一天重复执行覆盖当天值（幂等）
export async function snapshotMetrics(sql, date = null) {
  const defs = await listMetricDefs(sql);
  let n = 0;
  for (const d of defs) {
    try {
      const value = await computeMetric(sql, d);
      await sql`INSERT INTO metric_snapshots (metric_code, snap_date, value)
        VALUES (${d.code}, COALESCE(${date}::date, CURRENT_DATE), ${value})
        ON CONFLICT (metric_code, snap_date) DO UPDATE SET value = EXCLUDED.value, created_at = now()`;
      n += 1;
    } catch (e) {
      console.error('metric snapshot', d.code, e.message);
    }
  }
  return n;
}
