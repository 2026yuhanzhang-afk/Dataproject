#!/usr/bin/env node
/**
 * 把同机另一套系统（投资云）已调通的「基模 + Harness」配置移植到本系统。
 *
 * 只读源库：在 READ ONLY 事务里 SELECT，不对源库做任何写操作。
 * 密钥：用源系统的 OA_TOOL_SECRET 解密，再用本系统的 OA_TOOL_SECRET 加密写入；全程不打印明文。
 * Harness 路径：工作区、DSH_HOME、技能文件、端口改成本系统自己的，避免两套系统共用运行目录。
 *
 * 用法（在本系统目录下，本系统 .env 已含 DATABASE_URL / OA_TOOL_SECRET）：
 *   SRC_DATABASE_URL=postgres://...  SRC_OA_TOOL_SECRET=...  \
 *   QY_WORKDIR=/opt/qiaoyun QY_DSH_HOME=/opt/dsh-home-qiaoyun QY_DSH_PORT=3082 \
 *   node scripts/port-ai-config.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import postgres from 'postgres';

function loadEnv() {
  const p = path.join(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const DRY = process.argv.includes('--dry');
const SRC_URL = process.env.SRC_DATABASE_URL;
const DST_URL = process.env.DATABASE_URL;
if (!SRC_URL || !DST_URL) { console.error('需要 SRC_DATABASE_URL 与本系统 DATABASE_URL'); process.exit(2); }
if (SRC_URL === DST_URL) { console.error('源库与目标库相同，已中止'); process.exit(2); }

const keyOf = (secret) => crypto.createHash('sha256').update(secret || 'lingyi-oa-toolbox-v1').digest();
const SRC_KEY = keyOf(process.env.SRC_OA_TOOL_SECRET);
const DST_KEY = keyOf(process.env.OA_TOOL_SECRET);

function decrypt(value, key) {
  if (!value) return '';
  const text = String(value);
  if (!text.startsWith('v1:')) return text;
  const [, iv, tag, data] = text.split(':');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch { return ''; }
}
function encrypt(plain, key) {
  if (!plain) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
}

const WORKDIR = process.env.QY_WORKDIR || process.cwd();
const DSH_HOME = process.env.QY_DSH_HOME || '';
const DSH_PORT = Number(process.env.QY_DSH_PORT || 3082);

const src = postgres(SRC_URL, { max: 1, onnotice: () => {} });
const dst = postgres(DST_URL, { max: 1, onnotice: () => {} });
const report = { models: [], harnesses: [], agents: 0, engine: null, dry: DRY };

try {
  const snap = await src.begin('isolation level repeatable read read only', async (tx) => ({
    models: await tx`SELECT * FROM ai_models ORDER BY sort, created_at`,
    harnesses: await tx`SELECT * FROM ai_harness_connections ORDER BY created_at`,
    agents: await tx`SELECT a.name, a.status, h.name AS harness_name, m.name AS model_name
      FROM ai_agents a LEFT JOIN ai_harness_connections h ON h.id = a.harness_id LEFT JOIN ai_models m ON m.id = a.model_id`,
    engine: (await tx`SELECT to_regclass('public.collab_engine_settings') IS NOT NULL AS ok`)[0].ok
      ? (await tx`SELECT e.mode, h.name AS harness_name, m.name AS model_name FROM collab_engine_settings e
          LEFT JOIN ai_harness_connections h ON h.id = e.harness_id LEFT JOIN ai_models m ON m.id = e.model_id WHERE e.id = 1`)[0] || null
      : null,
  }));

  await dst.begin(async (tx) => {
    const modelId = new Map();
    for (const m of snap.models) {
      const plain = decrypt(m.api_key_enc, SRC_KEY);
      const row = {
        name: m.name, vendor: m.vendor, model_id: m.model_id, base_url: m.base_url, api_key_mask: m.api_key_mask,
        temperature: m.temperature, max_tokens: m.max_tokens, status: m.status, note: m.note, sort: m.sort,
        api_key_enc: encrypt(plain, DST_KEY),
      };
      const [ex] = await tx`SELECT id FROM ai_models WHERE name = ${m.name} ORDER BY created_at LIMIT 1`;
      const [saved] = ex
        ? await tx`UPDATE ai_models SET ${tx(row)} WHERE id = ${ex.id} RETURNING id`
        : await tx`INSERT INTO ai_models ${tx(row)} RETURNING id`;
      modelId.set(m.name, saved.id);
      report.models.push({ name: m.name, model: m.model_id, status: m.status, key: plain ? '已迁移' : '源端无密钥/无法解密' });
    }

    const harnessId = new Map();
    for (const h of snap.harnesses) {
      const plain = decrypt(h.api_key_enc, SRC_KEY);
      const row = {
        name: h.name, harness: h.harness, transport: h.transport, endpoint: h.endpoint, model: h.model, auth_type: h.auth_type,
        api_key_mask: h.api_key_mask, status: h.status, note: h.note,
        command: h.command, runtime: h.runtime, profile: h.profile,
        workdir: WORKDIR,
        home: DSH_HOME || h.home,
        port: h.port ? DSH_PORT : h.port,
        skill_path: path.join(WORKDIR, '.dsh', 'skills', 'aivestor-oa', 'SKILL.md'),
        pid: null, started_at: null, last_error: null, last_output: null, session_user_id: null,
        api_key_enc: encrypt(plain, DST_KEY),
      };
      const [ex] = await tx`SELECT id FROM ai_harness_connections WHERE name = ${h.name} ORDER BY created_at LIMIT 1`;
      const [saved] = ex
        ? await tx`UPDATE ai_harness_connections SET ${tx(row)} WHERE id = ${ex.id} RETURNING id`
        : await tx`INSERT INTO ai_harness_connections ${tx(row)} RETURNING id`;
      harnessId.set(h.name, saved.id);
      report.harnesses.push({ name: h.name, model: h.model, status: h.status, workdir: row.workdir, home: row.home, key: plain ? '已迁移' : '源端无密钥/无法解密' });
    }

    // 同名 Agent 沿用源系统的引擎绑定（本系统里已单独绑定过的不覆盖）
    for (const a of snap.agents) {
      const hid = a.harness_name ? harnessId.get(a.harness_name) || null : null;
      const mid = a.model_name ? modelId.get(a.model_name) || null : null;
      if (!hid && !mid) continue;
      const r = await tx`UPDATE ai_agents SET harness_id = ${hid}, model_id = ${mid}
        WHERE name = ${a.name} AND harness_id IS NULL AND model_id IS NULL`;
      report.agents += r.count;
    }

    if (snap.engine) {
      const e = { mode: snap.engine.mode || 'auto', harness_id: harnessId.get(snap.engine.harness_name) || null, model_id: modelId.get(snap.engine.model_name) || null };
      await tx`INSERT INTO collab_engine_settings (id, mode, harness_id, model_id, updated_at, updated_by)
        VALUES (1, ${e.mode}, ${e.harness_id}, ${e.model_id}, now(), '配置移植')
        ON CONFLICT (id) DO UPDATE SET mode = EXCLUDED.mode, harness_id = EXCLUDED.harness_id, model_id = EXCLUDED.model_id,
          updated_at = now(), updated_by = EXCLUDED.updated_by`;
      report.engine = { mode: e.mode, harness: snap.engine.harness_name || null, model: snap.engine.model_name || null };
    }
    if (DRY) throw Object.assign(new Error('dry'), { dry: true });
  }).catch((e) => { if (!e.dry) throw e; });

  console.log(JSON.stringify(report, null, 2));
} finally {
  await src.end();
  await dst.end();
}
