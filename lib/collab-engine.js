/* 协同 Agent 引擎设置（「系统 → 协同引擎」）。
   项目协同 / 基金协同 / 运营协同里的 12 个内置 Agent 共用这一份设置，一处切换全体生效：

     auto    —— Harness 优先，不可用（停用 / 未配 Key）时回落到「应用」中的基模（历史行为，默认）
     harness —— 只用指定的 Harness 连接；不可用就明确报错，不再悄悄换引擎
     model   —— 只用指定的基模接口（基模直连没有 CLI 工具能力，查不了 OA 真实台账）

   设置存 collab_engine_settings 单行表，首次读写时自动建表，无需手工迁移。 */

import { loadHarness, DSH_HARNESS_NAME } from './harness.js';
import { modelApiKey } from './llm.js';

export const COLLAB_ENGINE_MODES = ['auto', 'harness', 'model'];
const DEFAULT_PREF = { mode: 'auto', harness_id: null, model_id: null };

let ensured = false;

export async function ensureCollabEngineTable(sql) {
  if (ensured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS collab_engine_settings (
      id smallint PRIMARY KEY DEFAULT 1,
      mode text NOT NULL DEFAULT 'auto',
      harness_id uuid,
      model_id uuid,
      updated_at timestamp with time zone DEFAULT now(),
      updated_by text
    )`;
  await sql`ALTER TABLE collab_engine_settings ADD COLUMN IF NOT EXISTS harness_id uuid`;
  ensured = true;
}

export async function readCollabEnginePref(sql) {
  try {
    await ensureCollabEngineTable(sql);
    const rows = await sql`SELECT mode, harness_id, model_id, updated_at, updated_by FROM collab_engine_settings WHERE id = 1 LIMIT 1`;
    const row = rows[0] || {};
    const mode = COLLAB_ENGINE_MODES.includes(String(row.mode || '')) ? String(row.mode) : 'auto';
    return {
      mode,
      harness_id: row.harness_id || null,
      model_id: row.model_id || null,
      updated_at: row.updated_at || null,
      updated_by: row.updated_by || '',
    };
  } catch {
    return { ...DEFAULT_PREF, updated_at: null, updated_by: '' };
  }
}

export async function saveCollabEnginePref(sql, { mode, harness_id, model_id, updatedBy }) {
  await ensureCollabEngineTable(sql);
  const nextMode = COLLAB_ENGINE_MODES.includes(String(mode || '')) ? String(mode) : 'auto';
  const rows = await sql`
    INSERT INTO collab_engine_settings (id, mode, harness_id, model_id, updated_at, updated_by)
    VALUES (1, ${nextMode}, ${nextMode === 'harness' ? (harness_id || null) : null},
            ${nextMode === 'model' ? (model_id || null) : null}, now(), ${updatedBy || ''})
    ON CONFLICT (id) DO UPDATE SET
      mode = EXCLUDED.mode,
      harness_id = EXCLUDED.harness_id,
      model_id = EXCLUDED.model_id,
      updated_at = now(),
      updated_by = EXCLUDED.updated_by
    RETURNING mode, harness_id, model_id, updated_at, updated_by`;
  const row = rows[0] || {};
  return {
    mode: row.mode || 'auto',
    harness_id: row.harness_id || null,
    model_id: row.model_id || null,
    updated_at: row.updated_at || null,
    updated_by: row.updated_by || '',
  };
}

const keyOf = (row) => {
  try { return String(modelApiKey(row) || ''); } catch { return ''; }
};

/* 解析当前协同 Agent 该走哪个引擎。
   返回 { kind: 'harness' | 'model' | 'none', row, label, error } */
export async function resolveCollabEngine(sql) {
  const pref = await readCollabEnginePref(sql);

  if (pref.mode === 'model') {
    if (!pref.model_id) {
      return { kind: 'none', row: null, label: '', error: '协同引擎设为「指定基模」，但还没有选择具体基模（系统 → 协同引擎）' };
    }
    let row = null;
    try { row = (await sql`SELECT * FROM ai_models WHERE id = ${pref.model_id} LIMIT 1`)[0] || null; } catch { row = null; }
    if (!row) {
      return { kind: 'none', row: null, label: '', error: '协同引擎指定的基模已被删除，请到「系统 → 协同引擎」重新选择' };
    }
    if (!keyOf(row)) {
      return { kind: 'none', row: null, label: '', error: `协同引擎指定的基模「${row.name || row.model_id}」未配置 API Key` };
    }
    return { kind: 'model', row, label: row.name || row.model_id, error: '' };
  }

  if (pref.mode === 'harness') {
    let harness = null;
    try { harness = await loadHarness(sql, pref.harness_id || DSH_HARNESS_NAME); } catch { harness = null; }
    if (!harness) {
      return { kind: 'none', row: null, label: '', error: '协同引擎设为「仅 Harness」，但没找到对应的 Harness 连接（系统 → Harness）' };
    }
    if (String(harness.status || '') !== 'active') {
      return { kind: 'none', row: null, label: '', error: `协同引擎要求的 Harness「${harness.name}」状态为 ${harness.status || '未知'}，不是启用` };
    }
    if (!keyOf(harness)) {
      return { kind: 'none', row: null, label: '', error: `Harness「${harness.name}」未配置 API Key` };
    }
    return { kind: 'harness', row: harness, label: harness.name || 'Harness', error: '' };
  }

  /* auto：Harness 优先，回落“应用”中的基模 */
  let harness = null;
  try { harness = await loadHarness(sql, pref.harness_id || DSH_HARNESS_NAME); } catch { harness = null; }
  if (harness && String(harness.status || '') === 'active' && keyOf(harness)) {
    return { kind: 'harness', row: harness, label: harness.name || 'Harness', error: '' };
  }
  let models = [];
  try { models = await sql`SELECT * FROM ai_models WHERE status = 'active' ORDER BY sort, created_at`; } catch { models = []; }
  for (const m of models) {
    if (keyOf(m)) return { kind: 'model', row: m, label: m.name || m.model_id, error: '' };
  }
  return { kind: 'none', row: null, label: '', error: '没有可用的 Harness 或基模（检查 Key 与状态）' };
}

/* 页面用的候选清单 + 当前实际生效情况 */
export async function collabEngineOverview(sql) {
  const pref = await readCollabEnginePref(sql);
  const [hRows, mRows] = await Promise.all([
    sql`SELECT id, name, harness, model, status, api_key_mask, api_key_enc, last_test_status FROM ai_harness_connections ORDER BY created_at`.catch(() => []),
    sql`SELECT id, name, vendor, model_id, status, sort, api_key_mask, api_key_enc FROM ai_models ORDER BY sort, created_at`.catch(() => []),
  ]);
  const harnesses = hRows.map((h) => ({
    id: h.id,
    name: h.name,
    harness: h.harness || '',
    model: h.model || '',
    status: h.status || '',
    has_key: Boolean(keyOf(h)),
    key_mask: h.api_key_mask || '',
    last_test_status: h.last_test_status || '',
  }));
  const models = mRows.map((m) => ({
    id: m.id,
    name: m.name || m.model_id,
    vendor: m.vendor || '',
    model_id: m.model_id || '',
    status: m.status || '',
    has_key: Boolean(keyOf(m)),
    key_mask: m.api_key_mask || '',
  }));
  const effective = await resolveCollabEngine(sql);
  let note = '';
  if (effective.kind === 'harness') note = 'Harness 走 headless 进程，能执行 aivestor-oa 命令查真实台账；单轮 30–120 秒。';
  else if (effective.kind === 'model') note = '基模直连只能凭上下文作答，查不了 OA 台账；速度快但不懂业务数据。';
  else note = effective.error;
  return {
    pref,
    effective: { kind: effective.kind, label: effective.label, note, error: effective.error || '' },
    harnesses,
    models,
  };
}

export default function registerCollabEngine(app, { sql, auth, wrap }) {
  app.get('/api/collab-engine', auth, wrap(async (req, res) => {
    res.json({ data: await collabEngineOverview(sql) });
  }));

  app.put('/api/collab-engine', auth, wrap(async (req, res) => {
    if (!req.user || req.user.role !== 'super_admin') {
      return res.status(403).json({ error: '仅超级管理员可修改协同引擎设置' });
    }
    const mode = String((req.body && req.body.mode) || 'auto');
    if (!COLLAB_ENGINE_MODES.includes(mode)) {
      return res.status(400).json({ error: '引擎模式只能是 auto / harness / model' });
    }
    const harnessId = req.body && req.body.harness_id ? String(req.body.harness_id) : null;
    const modelId = req.body && req.body.model_id ? String(req.body.model_id) : null;

    if (mode === 'harness' && harnessId) {
      const rows = await sql`SELECT id FROM ai_harness_connections WHERE id = ${harnessId} LIMIT 1`;
      if (!rows.length) return res.status(400).json({ error: '所选 Harness 不存在' });
    }
    if (mode === 'model') {
      if (!modelId) return res.status(400).json({ error: '请选择要用作协同引擎的基模' });
      const rows = await sql`SELECT * FROM ai_models WHERE id = ${modelId} LIMIT 1`;
      if (!rows.length) return res.status(400).json({ error: '所选基模不存在' });
      if (!keyOf(rows[0])) return res.status(400).json({ error: '所选基模没有配置 API Key，先到「智能 → API」补齐' });
    }
    if (mode === 'harness' && !harnessId) {
      const rows = await sql`SELECT id FROM ai_harness_connections WHERE name = ${DSH_HARNESS_NAME} LIMIT 1`;
      if (!rows.length) return res.status(400).json({ error: `没有名为 ${DSH_HARNESS_NAME} 的 Harness 连接` });
    }

    await saveCollabEnginePref(sql, {
      mode,
      harness_id: harnessId,
      model_id: modelId,
      updatedBy: req.user.full_name || req.user.username || '',
    });
    res.json({ data: await collabEngineOverview(sql) });
  }));
}
