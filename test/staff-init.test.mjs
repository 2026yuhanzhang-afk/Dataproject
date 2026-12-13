// 员工账号初始化（v114）：按数据里的姓名建账号、角色清单覆盖默认角色、可重复执行、挂项目协同成员
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { freshDatabase, seedBasics } from './helpers.mjs';
import { initStaff, parseRoleSpec, usernameOf, randomPassword } from '../lib/qy/staff-init.js';
import { normalizeConfig } from '../lib/permissions.js';

let sql; let ids;
before(async () => {
  sql = await freshDatabase('qy_staff_test');
  ids = await seedBasics(sql);
  await sql`UPDATE projects SET pm_name = '甲经理' WHERE id = ${ids.projectId}`;
  await sql`INSERT INTO person_man_days (year, person_name, man_days) VALUES (2026, '乙顾问', 10), (2026, '丙行政', 1)`.catch(async () => {
    await sql`INSERT INTO person_man_days (year, person_name) VALUES (2026, '乙顾问'), (2026, '丙行政')`;
  });
  await sql`INSERT INTO person_project_shares (year, person_name, project_id, m_ratio, c_ratio) VALUES (2026, '乙顾问', ${ids.projectId}, 0, 0.5)`;
});
after(async () => { await sql?.end(); });

test('角色清单解析与账号名', () => {
  const m = parseRoleSpec({ 项目经理: ['甲经理'], 行政: ['丙行政'], 丁管理: '系统管理员' });
  assert.equal(m.get('甲经理'), 'pm');
  assert.equal(m.get('丙行政'), 'admin_staff');
  assert.equal(m.get('丁管理'), 'super_admin');
  assert.throws(() => parseRoleSpec({ 不存在的角色: ['甲经理'] }), /未知角色/);
  assert.equal(usernameOf('张文'), 'zhangwen');
  const pw = randomPassword();
  assert.match(pw, /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d)[A-Za-z\d]{12}$/);
});

test('建账号、默认实施顾问、挂协同成员，重复执行不重建', async () => {
  const roles = parseRoleSpec({ 项目经理: ['甲经理'], 行政: ['丙行政'], 系统管理员: ['丁管理'] });
  const dry = await initStaff(sql, { roles, dryRun: true });
  assert.equal(dry.created.length, 4);
  assert.equal((await sql`SELECT count(*)::int n FROM oa_users WHERE full_name = '甲经理'`)[0].n, 0, '试运行不写库');

  const r = await initStaff(sql, { roles });
  const by = Object.fromEntries(r.created.map((c) => [c.name, c]));
  assert.equal(by['甲经理'].role, 'pm');
  assert.equal(by['乙顾问'].role, 'consultant');
  assert.equal(by['丙行政'].role, 'admin_staff');
  assert.equal(by['丁管理'].role, 'super_admin');
  assert.deepEqual(r.notInData, ['丁管理']);
  const [u] = await sql`SELECT password_hash FROM oa_users WHERE full_name = '乙顾问'`;
  assert.ok(await bcrypt.compare(by['乙顾问'].password, u.password_hash));
  const [p] = await sql`SELECT pm_user_id FROM projects WHERE id = ${ids.projectId}`;
  const [pmu] = await sql`SELECT id FROM oa_users WHERE full_name = '甲经理'`;
  assert.equal(p.pm_user_id, pmu.id);
  const mem = await sql`SELECT u.full_name, m.role FROM project_members m JOIN oa_users u ON u.id = m.user_id WHERE m.project_id = ${ids.projectId} ORDER BY m.role`;
  assert.deepEqual(mem.map((x) => `${x.full_name}/${x.role}`).sort(), ['乙顾问/实施顾问', '甲经理/项目经理']);

  const again = await initStaff(sql, { roles: parseRoleSpec({ 项目经理: ['甲经理', '乙顾问'] }) });
  assert.equal(again.created.length, 0);
  assert.equal(again.updated.length, 1);
  assert.equal(again.updated[0].name, '乙顾问');
  assert.equal(again.members, 0);
});

test('乔天角色有默认导航和协同权限', () => {
  const cfg = normalizeConfig({});
  for (const role of ['pm', 'consultant', 'admin_staff', 'management', 'hr_admin']) {
    assert.equal(cfg[role]['nav.home'], true, role);
    assert.equal(cfg[role]['collab_project.view'], true, role);
  }
  assert.equal(cfg.pm['collab_project.manage_members'], true);
  assert.equal(cfg.consultant['collab_project.manage_members'], false);
  assert.equal(cfg.management['collab_project.view_unjoined'], true);
});
