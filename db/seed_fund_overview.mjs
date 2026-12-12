// 基金总览演示数据：三级赛道、投后项目、项目估值与基金交易现金流
import postgres from 'postgres';

const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1, onnotice: () => {} });
const GLY = '3ec8cd1e-f1b7-4dc7-b038-8764458f5761';

async function ensureL2(l1Name, name, sort) {
  const l1 = (await sql`SELECT id FROM industry_tracks WHERE level = 1 AND name = ${l1Name}`)[0];
  if (!l1) throw new Error(`缺少一级赛道 ${l1Name}`);
  const found = (await sql`SELECT id FROM industry_tracks WHERE level = 2 AND parent_id = ${l1.id} AND name = ${name}`)[0];
  if (found) return found.id;
  return (await sql`INSERT INTO industry_tracks (level, parent_id, name, sort)
    VALUES (2, ${l1.id}, ${name}, ${sort}) RETURNING id`)[0].id;
}

async function ensureL3(l2Id, name, sort) {
  const found = (await sql`SELECT id FROM industry_tracks WHERE level = 3 AND parent_id = ${l2Id} AND name = ${name}`)[0];
  if (found) return found.id;
  return (await sql`INSERT INTO industry_tracks (level, parent_id, name, sort)
    VALUES (3, ${l2Id}, ${name}, ${sort}) RETURNING id`)[0].id;
}

const extensions = [
  ['人工智能', '大模型与算法', ['多模态大模型', 'AI Infra', '智能体']],
  ['人工智能', '医疗AI', ['手术规划', '影像辅助']],
  ['人工智能', 'AI+行业', ['智能制造', '工业质检']],
  ['量子科技', '超导量子', ['超导量子芯片', '量子测控']],
  ['量子科技', '离子阱', ['离子阱芯片', '激光控制']],
  ['量子科技', '光量子', ['光量子计算', '量子通信']],
  ['量子科技', '量子软件', ['量子算法', '量子云平台']],
  ['量子科技', '子系统', ['稀释制冷机', '低温微波']],
  ['量子科技', '量子精密测量', ['原子钟', '重力仪']],
  ['新材料', '先进金属材料', ['高温合金', '轻量化合金']],
  ['新材料', '电子信息材料', ['半导体材料', '显示材料']],
  ['新材料', '新能源材料', ['正极材料', '固态电解质']],
  ['新材料', '生物医用材料', ['植入材料', '可降解材料']],
  ['光电半导体', '算力芯片', ['GPU', 'NPU', '存算一体']],
  ['光电半导体', '光通信', ['光模块', '硅光芯片']],
  ['光电半导体', '激光器件', ['高功率激光器', '光纤激光器']],
  ['光电半导体', '半导体设备', ['刻蚀设备', '薄膜沉积']],
  ['光电半导体', '功率半导体', ['SiC器件', 'IGBT']],
  ['新能源', '储能', ['电化学储能', '压缩空气储能', '飞轮储能']],
  ['新能源', '光伏', ['钙钛矿电池', 'HJT电池']],
  ['新能源', '氢能', ['电解槽', '质子交换膜']],
  ['新能源', '智能电网', ['虚拟电厂', '电力电子']],
  ['脑机接口', '侵入式', ['柔性电极', '神经芯片']],
  ['脑机接口', '非侵入式', ['脑电采集', '神经调控']],
  ['生物医药', '创新药', ['抗体药', '细胞治疗', '小分子']],
  ['生物医药', '医疗器械', ['影像设备', '手术机器人']],
  ['生物医药', '合成生物', ['酶催化', '生物基材料']],
  ['航空航天', '可回收火箭', ['液氧甲烷发动机', '箭体回收']],
  ['航空航天', '超低轨卫星', ['卫星平台', '星载载荷']],
  ['航空航天', '卫星应用', ['卫星通信', '遥感数据']],
];

const trackIds = new Map();
for (const [l1, l2, l3s] of extensions) {
  const l2Id = await ensureL2(l1, l2, 10);
  for (const [i, l3] of l3s.entries()) {
    const key = `${l1}/${l2}/${l3}`;
    trackIds.set(key, { l1, l2, l3, l1Id: (await sql`SELECT id FROM industry_tracks WHERE level=1 AND name=${l1}`)[0].id, l2Id, l3Id: await ensureL3(l2Id, l3, i + 1) });
  }
}

async function getTrack(l1, l2, l3) {
  const l1Row = (await sql`SELECT id FROM industry_tracks WHERE level=1 AND name=${l1}`)[0];
  const l2Row = (await sql`SELECT id FROM industry_tracks WHERE level=2 AND parent_id=${l1Row.id} AND name=${l2}`)[0];
  const l3Row = (await sql`SELECT id FROM industry_tracks WHERE level=3 AND parent_id=${l2Row.id} AND name=${l3}`)[0];
  return { l1Id: l1Row.id, l2Id: l2Row.id, l3Id: l3Row.id };
}

async function ensureCompany(company, track) {
  const found = (await sql`SELECT id FROM companies WHERE full_name = ${company.full_name}`)[0];
  if (found) {
    await sql`UPDATE companies SET short_name=${company.short_name}, track_l1=${track.l1Id}, track_l2=${track.l2Id},
      track_l3=${track.l3Id}, updated_at=now() WHERE id=${found.id}`;
    return found.id;
  }
  return (await sql`INSERT INTO companies (full_name, short_name, track_l1, track_l2, track_l3, location)
    VALUES (${company.full_name}, ${company.short_name}, ${track.l1Id}, ${track.l2Id}, ${track.l3Id}, ${company.location || null})
    RETURNING id`)[0].id;
}

async function ensureProject(def, companyId, track) {
  const found = (await sql`SELECT id FROM projects WHERE name = ${def.name}`)[0];
  if (found) {
    await sql`UPDATE projects SET company_id=${companyId}, track_l1=${track.l1Id}, track_l2=${track.l2Id}, track_l3=${track.l3Id},
      pipeline='post', stage='投后', first_invest_date=${def.first}, invested_amount=${def.invested},
      latest_price=${def.latestPrice}, total_shares=${def.totalShares}, entry_at=${def.first}, entry_by=${GLY},
      updated_at=now() WHERE id=${found.id}`;
    return found.id;
  }
  return (await sql`INSERT INTO projects
    (company_id, name, track_l1, track_l2, track_l3, pipeline, stage, first_invest_date, invested_amount,
     latest_price, total_shares, entry_at, entry_by)
    VALUES (${companyId}, ${def.name}, ${track.l1Id}, ${track.l2Id}, ${track.l3Id}, 'post', '投后',
      ${def.first}, ${def.invested}, ${def.latestPrice}, ${def.totalShares}, ${def.first}, ${GLY})
    RETURNING id`)[0].id;
}

const fundByShort = new Map((await sql`SELECT id, short_name FROM funds`).map((f) => [f.short_name, f.id]));
const postProjects = [
  {
    id: '0509feec-2de1-49cd-9fea-bc0e7dd88414',
    name: '深蓝机器人 B 轮', company: { full_name: '深蓝机器人（深圳）有限公司', short_name: '深蓝机器人', location: '深圳' },
    track: ['人工智能', '具身智能', 'VLA'], first: '2025-06-18', invested: 30000000, latestPrice: 15, totalShares: 1000,
  },
  {
    name: '曦智算芯 A 轮', company: { full_name: '曦智算芯（上海）科技有限公司', short_name: '曦智算芯', location: '上海' },
    track: ['光电半导体', '算力芯片', '存算一体'], first: '2022-11-30', invested: 80000000, latestPrice: 400, totalShares: 500,
  },
  {
    name: '澜海新材 A 轮', company: { full_name: '澜海新材料（宁波）有限公司', short_name: '澜海新材', location: '宁波' },
    track: ['新材料', '电子信息材料', '半导体材料'], first: '2023-03-15', invested: 40000000, latestPrice: 50, totalShares: 800,
  },
  {
    name: '星桥量子 B 轮', company: { full_name: '星桥量子科技（合肥）有限公司', short_name: '星桥量子', location: '合肥' },
    track: ['量子科技', '超导量子', '超导量子芯片'], first: '2023-09-20', invested: 60000000, latestPrice: 250, totalShares: 600,
  },
  {
    name: '沐光医疗 B 轮', company: { full_name: '沐光医疗科技（苏州）有限公司', short_name: '沐光医疗', location: '苏州' },
    track: ['生物医药', '医疗器械', '手术机器人'], first: '2022-06-28', invested: 90000000, latestPrice: 90, totalShares: 1000,
  },
  {
    name: '云轴储能 A 轮', company: { full_name: '云轴储能科技（常州）有限公司', short_name: '云轴储能', location: '常州' },
    track: ['新能源', '储能', '电化学储能'], first: '2024-10-15', invested: 50000000, latestPrice: 100, totalShares: 800,
  },
  {
    name: '翼航航天 A 轮', company: { full_name: '翼航航天科技（北京）有限公司', short_name: '翼航航天', location: '北京' },
    track: ['航空航天', '可回收火箭', '液氧甲烷发动机'], first: '2024-05-22', invested: 55000000, latestPrice: 100, totalShares: 750,
  },
  {
    name: '灵犀脑科 A 轮', company: { full_name: '灵犀脑科科技（上海）有限公司', short_name: '灵犀脑科', location: '上海' },
    track: ['脑机接口', '侵入式', '柔性电极'], first: '2024-08-12', invested: 35000000, latestPrice: 71.4286, totalShares: 700,
  },
  {
    name: '智诊医疗AI A 轮', company: { full_name: '智诊医疗科技（上海）有限公司', short_name: '智诊医疗AI', location: '上海' },
    track: ['人工智能', '医疗AI', '手术规划'], first: '2023-12-05', invested: 30000000, latestPrice: 30, totalShares: 500,
  },
  {
    name: '洛书量子 A 轮', company: { full_name: '洛书量子科技（杭州）有限公司', short_name: '洛书量子', location: '杭州' },
    track: ['量子科技', '光量子', '光量子计算'], first: '2024-03-18', invested: 45000000, latestPrice: 200, totalShares: 450,
  },
  {
    name: '光屿硅光 A 轮', company: { full_name: '光屿硅光科技（苏州）有限公司', short_name: '光屿硅光', location: '苏州' },
    track: ['光电半导体', '光通信', '硅光芯片'], first: '2023-06-12', invested: 60000000, latestPrice: 120, totalShares: 500,
  },
  {
    name: '曜阳钙钛矿 A 轮', company: { full_name: '曜阳钙钛矿科技（嘉兴）有限公司', short_name: '曜阳钙钛矿', location: '嘉兴' },
    track: ['新能源', '光伏', '钙钛矿电池'], first: '2024-12-03', invested: 30000000, latestPrice: 75, totalShares: 400,
  },
  {
    name: '澄源生物 B 轮', company: { full_name: '澄源生物科技（南京）有限公司', short_name: '澄源生物', location: '南京' },
    track: ['生物医药', '创新药', '细胞治疗'], first: '2023-08-22', invested: 40000000, latestPrice: 80, totalShares: 500,
  },
  {
    name: '西岭合金 A 轮', company: { full_name: '西岭先进材料（西安）有限公司', short_name: '西岭合金', location: '西安' },
    track: ['新材料', '先进金属材料', '高温合金'], first: '2024-01-16', invested: 25000000, latestPrice: 50, totalShares: 500,
  },
  {
    name: '穹枢卫星 A 轮', company: { full_name: '穹枢卫星科技（北京）有限公司', short_name: '穹枢卫星', location: '北京' },
    track: ['航空航天', '超低轨卫星', '卫星平台'], first: '2025-03-11', invested: 35000000, latestPrice: 70, totalShares: 500,
  },
  {
    name: '静谧脑科 A 轮', company: { full_name: '静谧脑机科技（深圳）有限公司', short_name: '静谧脑科', location: '深圳' },
    track: ['脑机接口', '非侵入式', '脑电采集'], first: '2025-09-09', invested: 20000000, latestPrice: 50, totalShares: 400,
  },
];

const projectIds = new Map();
for (const def of postProjects) {
  const track = await getTrack(...def.track);
  const companyId = await ensureCompany(def.company, track);
  const projectId = await ensureProject(def, companyId, track);
  projectIds.set(def.name, projectId);
  await sql`UPDATE companies SET track_l1=${track.l1Id}, track_l2=${track.l2Id}, track_l3=${track.l3Id} WHERE id=${companyId}`;
}

// 完善已有项目与公司的赛道归属
const existingTrackMap = [
  ['星环量子 A 轮', ['量子科技', '超导量子', '超导量子芯片']],
  ['澜芯微电子 Pre-A 轮', ['光电半导体', '功率半导体', 'SiC器件']],
  ['曦望材料 A+ 轮', ['新材料', '电子信息材料', '显示材料']],
  ['极瞳光电 天使轮', ['光电半导体', '激光器件', '高功率激光器']],
  ['沐曦储能 A 轮', ['新能源', '储能', '电化学储能']],
  ['知微软件 Pre-A 轮', ['人工智能', '大模型与算法', 'AI Infra']],
  ['云脉生物 A 轮', ['生物医药', '创新药', '细胞治疗']],
];
for (const [projectName, path] of existingTrackMap) {
  const track = await getTrack(...path);
  const p = (await sql`SELECT id, company_id FROM projects WHERE name=${projectName}`)[0];
  if (!p) continue;
  await sql`UPDATE projects SET track_l1=${track.l1Id}, track_l2=${track.l2Id}, track_l3=${track.l3Id} WHERE id=${p.id}`;
  await sql`UPDATE companies SET track_l1=${track.l1Id}, track_l2=${track.l2Id}, track_l3=${track.l3Id} WHERE id=${p.company_id}`;
}

const txSeed = [
  { fund: '智能科技基金', project: '曦智算芯 A 轮', type: '原始股', date: '2022-11-30', amount: -80000000, price: 80, shares: 100 },
  { fund: '智能科技基金', project: '曦智算芯 A 轮', type: '转让老股', date: '2025-06-20', amount: 60000000, price: 300, shares: 20 },
  { fund: '医疗健康基金', project: '沐光医疗 B 轮', type: '原始股', date: '2022-06-28', amount: -90000000, price: 30, shares: 300 },
  { fund: '医疗健康基金', project: '灵犀脑科 A 轮', type: '增资', date: '2024-08-12', amount: -35000000, price: 25, shares: 140 },
  { fund: '新材料基金', project: '澜海新材 A 轮', type: '原始股', date: '2023-03-15', amount: -40000000, price: 20, shares: 200 },
  { fund: '硬科技二期', project: '星桥量子 B 轮', type: '原始股', date: '2023-09-20', amount: -60000000, price: 50, shares: 120 },
  { fund: '硬科技二期', project: '翼航航天 A 轮', type: '原始股', date: '2024-05-22', amount: -55000000, price: 33.3333, shares: 165 },
  { fund: '启航一期', project: '深蓝机器人 B 轮', type: '受让老股', date: '2025-06-18', amount: -30000000, price: 10, shares: 300 },
  { fund: '启航一期', project: '云轴储能 A 轮', type: '原始股', date: '2024-10-15', amount: -50000000, price: 25, shares: 200 },
  { fund: '医疗健康基金', project: '智诊医疗AI A 轮', type: '增资', date: '2023-12-05', amount: -30000000, price: 30, shares: 100 },
  { fund: '硬科技二期', project: '洛书量子 A 轮', type: '原始股', date: '2024-03-18', amount: -45000000, price: 50, shares: 90 },
  { fund: '智能科技基金', project: '光屿硅光 A 轮', type: '受让老股', date: '2023-06-12', amount: -60000000, price: 60, shares: 100 },
  { fund: '新材料基金', project: '曜阳钙钛矿 A 轮', type: '原始股', date: '2024-12-03', amount: -30000000, price: 60, shares: 50 },
  { fund: '医疗健康基金', project: '澄源生物 B 轮', type: '增资', date: '2023-08-22', amount: -40000000, price: 40, shares: 100 },
  { fund: '新材料基金', project: '西岭合金 A 轮', type: '原始股', date: '2024-01-16', amount: -25000000, price: 25, shares: 100 },
  { fund: '硬科技二期', project: '穹枢卫星 A 轮', type: '原始股', date: '2025-03-11', amount: -35000000, price: 35, shares: 100 },
  { fund: '医疗健康基金', project: '静谧脑科 A 轮', type: '受让老股', date: '2025-09-09', amount: -20000000, price: 40, shares: 50 },
];

const existingTx = async (fundId, projectId, type, date, amount) => {
  const rows = await sql`SELECT id FROM fund_transactions WHERE fund_id=${fundId} AND project_id=${projectId}
    AND trade_type=${type} AND trade_date=${date} AND amount=${amount}`;
  return rows[0];
};
for (const t of txSeed) {
  const fundId = fundByShort.get(t.fund);
  const projectId = projectIds.get(t.project) || (await sql`SELECT id FROM projects WHERE name=${t.project}`)[0].id;
  if (!fundId || !projectId) throw new Error(`交易数据缺少基金或项目: ${t.fund} / ${t.project}`);
  if (await existingTx(fundId, projectId, t.type, t.date, t.amount)) continue;
  const createdAt = new Date(`${t.date}T10:00:00+08:00`);
  await sql`INSERT INTO fund_transactions
    (fund_id, project_id, trade_type, amount, transaction_price, shares, trade_date, note, created_by, updated_by, created_at, updated_at)
    VALUES (${fundId}, ${projectId}, ${t.type}, ${t.amount}, ${t.price}, ${t.shares}, ${t.date}, '基金总览演示数据',
      ${GLY}, ${GLY}, ${createdAt}, ${createdAt})`;
}

await sql`UPDATE funds f SET
  invested_amount = coalesce((SELECT sum(-t.amount) FROM fund_transactions t WHERE t.fund_id=f.id AND t.amount<0), 0),
  portfolio_count = coalesce((SELECT count(DISTINCT t.project_id) FROM fund_transactions t WHERE t.fund_id=f.id), 0),
  updated_at = now()`;

const summary = await sql`SELECT count(*)::int AS transactions FROM fund_transactions`;
console.log(`seed complete: ${summary[0].transactions} fund transactions`);
await sql.end();
