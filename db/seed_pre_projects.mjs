// 造一批推进中的储备/尽调/协议项目，并各配 1 名合伙人、投资经理、风控经理
import postgres from 'postgres';

const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1, onnotice: () => {} });

async function getTrack(l1, l2, l3) {
  const a = (await sql`SELECT id FROM industry_tracks WHERE level=1 AND name=${l1}`)[0];
  const b = (await sql`SELECT id FROM industry_tracks WHERE level=2 AND parent_id=${a.id} AND name=${l2}`)[0];
  if (!a || !b) throw new Error(`缺少赛道 ${l1}/${l2}`);
  const c = (await sql`SELECT id FROM industry_tracks WHERE level=3 AND parent_id=${b.id} AND name=${l3}`)[0];
  if (!c) throw new Error(`缺少赛道 ${l1}/${l2}/${l3}`);
  return { l1: a.id, l2: b.id, l3: c.id };
}

async function ensureCompany(company, track) {
  const found = (await sql`SELECT id FROM companies WHERE full_name=${company.full_name}`)[0];
  if (found) {
    await sql`UPDATE companies SET short_name=${company.short_name}, track_l1=${track.l1}, track_l2=${track.l2},
      track_l3=${track.l3}, location=${company.location || null}, updated_at=now() WHERE id=${found.id}`;
    return found.id;
  }
  const row = (await sql`INSERT INTO companies (full_name, short_name, track_l1, track_l2, track_l3, location)
    VALUES (${company.full_name}, ${company.short_name}, ${track.l1}, ${track.l2}, ${track.l3}, ${company.location || null})
    RETURNING id`)[0];
  return row.id;
}

function hash(s) {
  let x = 0;
  for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) % 2147483647;
  return x;
}
function pick(pool, seed, salt) {
  return pool[hash(`${seed}|${salt}`) % pool.length];
}

const users = await sql`SELECT id, username, full_name, role FROM oa_users WHERE status='active' ORDER BY username`;
const partners = users.filter((u) => u.role === 'partner');
const managers = users.filter((u) => u.role === 'investment_manager');
const risks = users.filter((u) => u.role === 'risk_manager');
if (!partners.length || !managers.length || !risks.length) throw new Error('缺少合伙人/投资经理/风控经理账号');

const defs = [
  {
    name: '云帆智能 A 轮', stage: '储备', date: '2026-09-05',
    company: { full_name: '云帆智能科技（北京）有限公司', short_name: '云帆智能', location: '北京' },
    track: ['人工智能', '大模型与算法', '智能体'],
  },
  {
    name: '辰光量子 A 轮', stage: '储备', date: '2026-09-18',
    company: { full_name: '辰光量子科技（合肥）有限公司', short_name: '辰光量子', location: '合肥' },
    track: ['量子科技', '离子阱', '离子阱芯片'],
  },
  {
    name: '芯澜半导体设备 A 轮', stage: '储备', date: '2026-10-10',
    company: { full_name: '芯澜半导体设备（上海）有限公司', short_name: '芯澜半导体', location: '上海' },
    track: ['光电半导体', '半导体设备', '刻蚀设备'],
  },
  {
    name: '绿洲新材 Pre-A 轮', stage: '储备', date: '2026-10-28',
    company: { full_name: '绿洲新材科技（常州）有限公司', short_name: '绿洲新材', location: '常州' },
    track: ['新材料', '新能源材料', '固态电解质'],
  },
  {
    name: '瀚海氢能 A 轮', stage: '尽调', date: '2026-07-08',
    company: { full_name: '瀚海氢能科技（张家港）有限公司', short_name: '瀚海氢能', location: '张家港' },
    track: ['新能源', '氢能', '电解槽'],
  },
  {
    name: '瑞视医疗 B 轮', stage: '尽调', date: '2026-08-12',
    company: { full_name: '瑞视医疗影像（苏州）有限公司', short_name: '瑞视医疗', location: '苏州' },
    track: ['生物医药', '医疗器械', '影像设备'],
  },
  {
    name: '天穹卫星 A 轮', stage: '尽调', date: '2026-08-26',
    company: { full_name: '天穹卫星通信（北京）有限公司', short_name: '天穹卫星', location: '北京' },
    track: ['航空航天', '卫星应用', '卫星通信'],
  },
  {
    name: '灵枢脑机 A 轮', stage: '尽调', date: '2026-09-22',
    company: { full_name: '灵枢脑机科技（杭州）有限公司', short_name: '灵枢脑机', location: '杭州' },
    track: ['脑机接口', '非侵入式', '神经调控'],
  },
  {
    name: '星澈生物 A 轮', stage: '协议', date: '2026-06-16',
    company: { full_name: '星澈生物科技（上海）有限公司', short_name: '星澈生物', location: '上海' },
    track: ['生物医药', '合成生物', '酶催化'],
  },
  {
    name: '芯桥光联 B 轮', stage: '协议', date: '2026-07-21',
    company: { full_name: '芯桥光联科技（武汉）有限公司', short_name: '芯桥光联', location: '武汉' },
    track: ['光电半导体', '光通信', '光模块'],
  },
  {
    name: '元界脑智 A 轮', stage: '协议', date: '2026-08-05',
    company: { full_name: '元界脑智科技（深圳）有限公司', short_name: '元界脑智', location: '深圳' },
    track: ['脑机接口', '侵入式', '神经芯片'],
  },
  {
    name: '远山航空 A 轮', stage: '协议', date: '2026-10-15',
    company: { full_name: '远山航空航天（西安）有限公司', short_name: '远山航空', location: '西安' },
    track: ['航空航天', '可回收火箭', '箭体回收'],
  },
];

const created = [];
for (const d of defs) {
  const track = await getTrack(...d.track);
  const companyId = await ensureCompany(d.company, track);
  const partner = pick(partners, d.name, 'partner');
  const manager = pick(managers, d.name, 'manager');
  const risk = pick(risks, d.name, 'risk');
  const entryAt = new Date(`${d.date}T09:30:00+08:00`);
  const activeAt = new Date(`${d.date}T18:00:00+08:00`);
  const existing = (await sql`SELECT id FROM projects WHERE name=${d.name}`)[0];
  let projectId;
  if (existing) {
    projectId = existing.id;
    await sql`UPDATE projects SET company_id=${companyId}, track_l1=${track.l1}, track_l2=${track.l2}, track_l3=${track.l3},
      pipeline='pre', stage=${d.stage}, entry_at=${d.date}, entry_by=${manager.id}, invested_amount=null,
      first_invest_date=null, latest_price=null, total_shares=null, updated_at=now(), last_active_at=${activeAt}
      WHERE id=${projectId}`;
  } else {
    projectId = (await sql`INSERT INTO projects
      (company_id, name, track_l1, track_l2, track_l3, pipeline, stage, entry_at, entry_by, created_at, updated_at, last_active_at)
      VALUES (${companyId}, ${d.name}, ${track.l1}, ${track.l2}, ${track.l3}, 'pre', ${d.stage},
        ${d.date}, ${manager.id}, ${entryAt}, now(), ${activeAt})
      RETURNING id`)[0].id;
  }
  await sql`DELETE FROM project_members WHERE project_id=${projectId} AND role IN ('合伙人','投资经理','风控经理')`;
  await sql`INSERT INTO project_members (project_id, user_id, role) VALUES
    (${projectId}, ${partner.id}, '合伙人'),
    (${projectId}, ${manager.id}, '投资经理'),
    (${projectId}, ${risk.id}, '风控经理')`;
  created.push({ name: d.name, stage: d.stage, partner: partner.full_name, manager: manager.full_name, risk: risk.full_name });
}

console.log(JSON.stringify(created, null, 2));
console.log(`pre projects seeded: ${created.length}`);
await sql.end();
