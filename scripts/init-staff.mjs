// 初始化员工账号。可重复执行：已有账号不重建、不改口令；只给新建账号生成随机初始口令。
// 用法：node scripts/init-staff.mjs --roles <角色清单.json> --out <口令文件> [--default 实施顾问] [--dry-run]
//   角色清单（只放服务器，切勿提交仓库）：{"系统管理员":["姓名",...],"项目经理":[...],"人力资源":[...],"行政":[...]}
//   未列出的员工按 --default（默认 实施顾问）建账号。口令文件权限 600，只记新建账号的初始口令。
import 'dotenv/config';
import fs from 'node:fs';
import postgres from 'postgres';
import { initStaff, parseRoleSpec, ROLE_BY_LABEL } from '../lib/qy/staff-init.js';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const rolesFile = arg('--roles');
const outFile = arg('--out');
const dryRun = process.argv.includes('--dry-run');
const def = arg('--default') || '实施顾问';
if (!rolesFile || (!outFile && !dryRun)) {
  console.error('用法：node scripts/init-staff.mjs --roles <角色清单.json> --out <口令文件> [--default 实施顾问] [--dry-run]');
  process.exit(1);
}
const LABEL = Object.fromEntries(Object.entries(ROLE_BY_LABEL).reverse().map(([k, v]) => [v, k]));
const sql = postgres(process.env.DATABASE_URL, { max: 2, onnotice: () => {} });
try {
  const roles = parseRoleSpec(JSON.parse(fs.readFileSync(rolesFile, 'utf8')));
  const r = await initStaff(sql, { roles, defaultRole: ROLE_BY_LABEL[def] || def, dryRun });
  if (!dryRun && r.created.length) {
    const lines = ['姓名\t账号\t角色\t初始口令', ...r.created.map((c) => `${c.name}\t${c.username}\t${LABEL[c.role]}\t${c.password}`)];
    fs.writeFileSync(outFile, `${lines.join('\n')}\n`, { mode: 0o600, flag: 'a' });
    fs.chmodSync(outFile, 0o600);
  }
  console.log(dryRun ? '【试运行，未写库】' : '【已写库】');
  for (const c of r.created) console.log(`新建\t${c.name}\t${c.username}\t${LABEL[c.role]}`);
  for (const c of r.updated) console.log(`改角色\t${c.name}\t${c.username}\t${LABEL[c.from] || c.from} → ${LABEL[c.role]}`);
  for (const c of r.unchanged) console.log(`已存在\t${c.name}\t${c.username}\t${LABEL[c.role] || c.role}`);
  if (r.notInData.length) console.log(`清单里有、数据里没出现：${r.notInData.join('、')}`);
  console.log(`新建 ${r.created.length}，改角色 ${r.updated.length}，已存在 ${r.unchanged.length}；关联项目负责人 ${r.pmLinked} 个项目，新增协同成员 ${r.members} 条`);
  if (!dryRun && r.created.length) console.log(`初始口令已写入 ${outFile}（权限 600，不在此打印）`);
} catch (e) {
  console.error('初始化失败，已整体回滚：', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
