// 员工账号初始化（v114，ADR-26）：从简道云导入的人员数据（人天、业绩、分摊、项目负责人）收集姓名，
// 按角色清单建账号、生成随机初始口令，并把项目负责人 / 参与人挂到对应项目协同。
// 真实姓名只来自数据库和服务器上的角色清单文件，代码与仓库里不出现任何员工姓名。
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pinyin } from 'pinyin-pro';

export const ROLE_BY_LABEL = {
  系统管理员: 'super_admin', 超级管理员: 'super_admin', 管理层: 'management', 项目经理: 'pm',
  实施顾问: 'consultant', 顾问: 'consultant', 人力资源: 'hr_admin', 人事: 'hr_admin', 行政: 'admin_staff',
  财务: 'finance', 销售: 'sales', 专家: 'expert',
};
export const ROLE_KEYS = [...new Set(Object.values(ROLE_BY_LABEL))];
const NAME_RE = /^[一-龥·]{2,6}$/;

// 角色清单：{"系统管理员":["甲","乙"], "项目经理":[...]} 或 {"甲":"系统管理员"}，返回 Map(姓名 → 角色 key)
export function parseRoleSpec(spec) {
  const out = new Map();
  for (const [k, v] of Object.entries(spec || {})) {
    if (Array.isArray(v)) {
      const role = ROLE_BY_LABEL[k] || (ROLE_KEYS.includes(k) ? k : null);
      if (!role) throw new Error(`未知角色：${k}`);
      for (const n of v) out.set(String(n).trim(), role);
    } else {
      const role = ROLE_BY_LABEL[v] || (ROLE_KEYS.includes(v) ? v : null);
      if (!role) throw new Error(`未知角色：${v}`);
      out.set(String(k).trim(), role);
    }
  }
  for (const n of out.keys()) if (!NAME_RE.test(n)) throw new Error(`姓名格式不对：${n}`);
  return out;
}

export function usernameOf(name) {
  return pinyin(name, { toneType: 'none', type: 'array', nonZh: 'removed' }).join('').toLowerCase().replace(/[^a-z]/g, '');
}

export function randomPassword(len = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i += 1) s += chars[bytes[i] % chars.length];
  // 保证同时含大写、小写和数字
  return /[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s) ? s : randomPassword(len);
}

// 数据里出现过的员工姓名（简道云导入的人天、业绩、分摊和项目负责人）
export async function collectNames(sql) {
  const rows = await sql`
    SELECT person_name AS n FROM person_man_days
    UNION SELECT person_name FROM person_performance
    UNION SELECT person_name FROM person_project_shares
    UNION SELECT pm_name FROM projects WHERE coalesce(pm_name, '') <> ''`;
  const names = new Set();
  for (const r of rows) {
    for (const part of String(r.n || '').split(/[、，,/\s]+/)) if (NAME_RE.test(part)) names.add(part);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export async function initStaff(sql, { roles = new Map(), defaultRole = 'consultant', dryRun = false } = {}) {
  if (!ROLE_KEYS.includes(defaultRole)) throw new Error(`未知默认角色：${defaultRole}`);
  const fromData = await collectNames(sql);
  const names = [...new Set([...fromData, ...roles.keys()])].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const report = { created: [], updated: [], unchanged: [], notInData: [...roles.keys()].filter((n) => !fromData.includes(n)), members: 0, pmLinked: 0 };

  await sql.begin(async (tx) => {
    const taken = new Set((await tx`SELECT username FROM oa_users`).map((r) => r.username));
    for (const name of names) {
      const role = roles.get(name) || defaultRole;
      const existing = await tx`SELECT id, username, role FROM oa_users WHERE full_name = ${name} AND status = 'active' ORDER BY created_at LIMIT 2`;
      if (existing.length > 1) throw new Error(`同名在用账号不止一个：${name}，请先在账号管理里处理`);
      if (existing.length) {
        const u = existing[0];
        // 已有账号只在角色清单里明确列出时才改角色；admin 账号不动
        if (roles.has(name) && u.role !== role && u.username !== 'admin') {
          await tx`UPDATE oa_users SET role = ${role}, updated_at = now() WHERE id = ${u.id}`;
          report.updated.push({ name, username: u.username, from: u.role, role });
        } else report.unchanged.push({ name, username: u.username, role: u.role });
        continue;
      }
      const base = usernameOf(name) || `user${crypto.randomInt(1000, 9999)}`;
      let username = base;
      for (let i = 2; taken.has(username); i += 1) username = `${base}${i}`;
      taken.add(username);
      const password = randomPassword();
      const hash = await bcrypt.hash(password, 10);
      await tx`INSERT INTO oa_users (username, password_hash, full_name, role, status, hire_date)
        VALUES (${username}, ${hash}, ${name}, ${role}, 'active', current_date)`;
      report.created.push({ name, username, role, password });
    }

    // 项目负责人 → projects.pm_user_id + 协同成员“项目经理”；分摊参与人 → 协同成员“实施顾问”
    const linked = await tx`UPDATE projects p SET pm_user_id = u.id
      FROM oa_users u WHERE u.full_name = p.pm_name AND u.status = 'active' AND p.pm_user_id IS NULL RETURNING p.id`;
    report.pmLinked = linked.length;
    const m1 = await tx`INSERT INTO project_members (project_id, user_id, role)
      SELECT p.id, u.id, '项目经理' FROM projects p JOIN oa_users u ON u.full_name = p.pm_name AND u.status = 'active'
      WHERE NOT EXISTS (SELECT 1 FROM project_members x WHERE x.project_id = p.id AND x.user_id = u.id)
      ON CONFLICT DO NOTHING RETURNING id`;
    const m2 = await tx`INSERT INTO project_members (project_id, user_id, role)
      SELECT DISTINCT s.project_id, u.id, '实施顾问' FROM person_project_shares s
      JOIN oa_users u ON u.full_name = s.person_name AND u.status = 'active'
      WHERE (s.m_ratio > 0 OR s.c_ratio > 0) AND NOT EXISTS (SELECT 1 FROM project_members x WHERE x.project_id = s.project_id AND x.user_id = u.id)
      ON CONFLICT DO NOTHING RETURNING id`;
    report.members = m1.length + m2.length;
    if (dryRun) throw Object.assign(new Error('dry-run'), { dryRun: true });
  }).catch((e) => { if (!e.dryRun) throw e; });
  return report;
}
