const OPENALEX = 'https://api.openalex.org';
const AUTHOR_SELECT = 'id,display_name,cited_by_count,works_count,last_known_institutions,topics,summary_stats';
const AGENT_NAME = '科学家画像Agent';

const TRACK_SEEDS = {
  '人工智能': [
    { name: 'Geoffrey Hinton', search: 'Geoffrey Hinton', institution: 'University of Toronto / Vector Institute', type: 'university', country: 'CA', focus: '深度学习、神经网络、表征学习' },
    { name: 'Yann LeCun', search: 'Yann LeCun', institution: 'New York University / Meta AI', type: 'university', country: 'US', focus: '自监督学习、卷积神经网络、世界模型' },
    { name: 'Fei-Fei Li', search: 'Fei-Fei Li', institution: 'Stanford University', type: 'university', country: 'US', focus: '计算机视觉、具身智能、空间智能' },
  ],
  '量子科技': [
    { name: '潘建伟', search: 'Jian-Wei Pan', institution: '中国科学技术大学', type: 'university', country: 'CN', focus: '量子通信、量子计算、量子卫星' },
    { name: 'John M. Martinis', search: 'John Martinis', institution: 'University of California, Santa Barbara', type: 'university', country: 'US', focus: '超导量子计算、量子器件' },
    { name: 'Ignacio Cirac', search: 'J. I. Cirac', institution: 'Max Planck Institute of Quantum Optics', type: 'research', country: 'DE', focus: '量子信息理论、离子阱、量子网络' },
  ],
  '新材料': [
    { name: 'Yi Cui', search: 'Yi Cui', institution: 'Stanford University', type: 'university', country: 'US', focus: '纳米材料、电池、储能、水处理' },
    { name: 'Zhong Lin Wang', search: 'Zhong Lin Wang', institution: 'Georgia Institute of Technology', type: 'university', country: 'US', focus: '纳米发电机、压电电子学、能源材料' },
    { name: 'Hongjie Dai', search: 'Hongjie Dai', institution: 'Stanford University', type: 'university', country: 'US', focus: '碳纳米管、石墨烯、纳米生物技术' },
  ],
  '光电半导体': [
    { name: 'Shuji Nakamura', search: 'Shuji Nakamura', institution: 'University of California, Santa Barbara', type: 'university', country: 'US', focus: 'GaN、蓝光 LED、功率器件' },
    { name: 'Michal Lipson', search: 'Michal Lipson', institution: 'Columbia University', type: 'university', country: 'US', focus: '硅光子学、集成光子、光互连' },
    { name: 'John Bowers', search: 'John Bowers', institution: 'University of California, Santa Barbara', type: 'university', country: 'US', focus: '硅光芯片、光通信、光子集成' },
  ],
  '新能源': [
    { name: 'Henry Snaith', search: 'Henry Snaith', institution: 'University of Oxford', type: 'university', country: 'GB', focus: '钙钛矿光伏、光电材料' },
    { name: 'Yang Shao-Horn', search: 'Yang Shao-Horn', institution: 'Massachusetts Institute of Technology', type: 'university', country: 'US', focus: '锂电池、催化、能源材料' },
    { name: 'Martin Green', search: 'Martin Green', institution: 'University of New South Wales', type: 'university', country: 'AU', focus: '光伏电池、硅太阳能、可再生能源' },
  ],
  '脑机接口': [
    { name: 'Niels Birbaumer', search: 'Niels Birbaumer', institution: 'University of Tübingen', type: 'university', country: 'DE', focus: '脑机接口、神经反馈、EEG' },
    { name: 'Bin He', search: 'Bin He', institution: 'Carnegie Mellon University', type: 'university', country: 'US', focus: '无创脑机接口、神经工程、脑成像' },
    { name: 'Florian Solzbacher', search: 'Florian Solzbacher', institution: 'University of Utah', type: 'university', country: 'US', focus: '神经接口、MEMS、植入式器件' },
  ],
  '生物医药': [
    { name: 'Feng Zhang', search: 'Feng Zhang', institution: 'Broad Institute of MIT and Harvard', type: 'research', country: 'US', focus: 'CRISPR、基因编辑、mRNA' },
    { name: 'Jennifer Doudna', search: 'Jennifer Doudna', institution: 'University of California, Berkeley', type: 'university', country: 'US', focus: 'CRISPR、RNA、基因编辑' },
    { name: 'Robert Langer', search: 'Robert Langer', institution: 'Massachusetts Institute of Technology', type: 'university', country: 'US', focus: '药物递送、组织工程、生物材料' },
  ],
  '航空航天': [
    { name: 'Randal W. Beard', search: 'Randal Beard', institution: 'Brigham Young University', type: 'university', country: 'US', focus: '无人机、飞行控制、多智能体' },
    { name: 'Davide Scaramuzza', search: 'Davide Scaramuzza', institution: 'University of Zurich', type: 'university', country: 'CH', focus: '无人机视觉、自主导航、事件相机' },
    { name: 'Raffaello D’Andrea', search: 'Raffaello D Andrea', institution: 'ETH Zurich', type: 'university', country: 'CH', focus: '无人机、自主系统、机器人' },
  ],
};

const INSTITUTION_LABELS = {
  university: '高校',
  research: '研究所',
  company: '企业',
  hospital: '医院',
  government: '政府机构',
  unknown: '其他',
};

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

function localDateString(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function weekStartDate(base = new Date()) {
  const d = new Date(base);
  d.setHours(12, 0, 0, 0);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return localDateString(d);
}

function nextRunAt(config, now = new Date()) {
  const wk = clamp(Number(config?.schedule_weekday ?? 1), 0, 6);
  const [hh, mm] = String(config?.schedule_time || '06:30').split(':').map(Number);
  const target = new Date(now);
  target.setHours(Number.isFinite(hh) ? hh : 6, Number.isFinite(mm) ? mm : 30, 0, 0);
  let delta = (wk - target.getDay() + 7) % 7;
  if (delta === 0 && now >= target) delta = 7;
  target.setDate(target.getDate() + delta);
  return target;
}

function institutionType(name, type) {
  const t = String(type || '').toLowerCase();
  const n = String(name || '').toLowerCase();
  if (t === 'company' || /(inc\.?|ltd\.?|corporation|company|corp\.?|openai|google|meta|microsoft|deepmind|nvidia|ibm)/.test(n)) return 'company';
  if (t === 'education' || /(university|college|school)/.test(n)) return 'university';
  if (t === 'healthcare' || /(hospital|medical center|clinic)/.test(n)) return 'hospital';
  if (t === 'government') return 'government';
  if (t === 'facility' || t === 'nonprofit' || /(institute|laborator|academy|research|max planck|broad institute)/.test(n)) return 'research';
  return 'unknown';
}

function scoreProfile({ cited = 0, works = 0, h = 0, instType = 'unknown', focus = '', topics = [] }) {
  const impact = clamp(Math.round(((Math.log10(Math.max(100, cited)) - 2) / 3) * 30), 0, 30);
  const envMap = { company: 20, research: 16, university: 12, hospital: 10, government: 8, unknown: 8 };
  const env = envMap[instType] ?? 8;
  const text = `${focus} ${Array.isArray(topics) ? topics.join(' ') : ''}`.toLowerCase();
  const strong = /(battery|batteries|photovoltaic|solar|semiconductor|gan|led|laser|photonic|chip|device|sensor|robot|drone|autonomous|brain-computer|neural interface|implant|gene editing|crispr|drug delivery|material|energy|display|manufacturing|imaging|nanogenerator)/i.test(text);
  const moderate = /(machine learning|artificial intelligence|computer vision|deep learning|quantum computing|quantum communication|biomedical|nanotechnology|neural engineering)/i.test(text);
  const applied = strong ? 30 : moderate ? 22 : 10;
  const activity = clamp(Math.round((Math.log10(Math.max(1, works)) / 3) * 20), 0, 20);
  const raw = impact + env + applied + activity;
  const score = clamp(Math.round(8 + raw * 0.85), 20, 95);
  const scale = raw > 0 ? score / raw : 0;
  return {
    score,
    breakdown: {
      impact: Math.round(impact * scale),
      environment: Math.round(env * scale),
      applied: Math.round(applied * scale),
      activity: Math.round(activity * scale),
    },
    appliedBand: strong ? 'strong' : moderate ? 'moderate' : 'basic',
  };
}

function buildRationale({ name, institution, instType, cited, h, works, score, appliedBand }) {
  const instLabel = INSTITUTION_LABELS[instType] || '其他';
  const appText = appliedBand === 'strong'
    ? '研究方向与产业落地距离较近，具备较强的工程化与产品化信号'
    : appliedBand === 'moderate'
      ? '研究方向已有明确应用场景，转化节奏取决于工程团队与产业合作'
      : '研究方向偏基础，转化更依赖长期工程化与外部产业合作';
  return `${name} 总被引 ${Number(cited).toLocaleString('zh-CN')}、h-index ${h}、累计论文 ${Number(works).toLocaleString('zh-CN')}；任职 ${institution || '机构待核实'}（${instLabel}）。${appText}，本周估算技术转化/创业可能性为 ${score}%。`;
}

function normalizeName(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');
}

function nameScore(candidate, target) {
  const a = normalizeName(candidate);
  const b = normalizeName(target);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const tokens = (s) => String(s || '').toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/).filter((x) => x.length > 1);
  const ta = new Set(tokens(candidate));
  const tb = tokens(target);
  const hit = tb.filter((x) => ta.has(x)).length;
  return hit / Math.max(1, tb.length);
}

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function fetchOpenAlex(pathname, tries = 3) {
  const url = OPENALEX + pathname;
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'LingyiScientistAgent/1.0 (mailto:research@lingyi.local)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(25000),
      });
      if (res.status === 429) {
        await sleep(1200 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error(`OpenAlex ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < tries - 1) await sleep(700 * (i + 1));
    }
  }
  throw lastErr || new Error('OpenAlex request failed');
}

async function resolveAuthor(seed) {
  const q = seed.search || seed.name;
  const data = await fetchOpenAlex(`/authors?search=${encodeURIComponent(q)}&per_page=10&select=${encodeURIComponent(AUTHOR_SELECT)}`);
  const rows = Array.isArray(data?.results) ? data.results : [];
  if (!rows.length) return null;
  const ranked = rows
    .map((r) => ({ r, match: nameScore(r.display_name, seed.search || seed.name), cites: Number(r.cited_by_count || 0) }))
    .sort((a, b) => (b.match - a.match) || (b.cites - a.cites));
  const best = ranked[0];
  if (!best || best.match < 0.5) return null;
  return best.r;
}

export default function registerScientists(app, { sql, auth, wrap, manageScheduler = true }) {
  let inFlight = null;
  const adminOnly = (handler) => wrap(async (req, res, next) => {
    if (!req.user || req.user.role !== 'super_admin') return res.status(403).json({ error: '仅超级管理员可执行学者追踪' });
    await handler(req, res, next);
  });

  async function loadConfig() {
    return (await sql`SELECT * FROM scientist_config WHERE id = 1 LIMIT 1`)[0] || {
      enabled: true, schedule_weekday: 1, schedule_time: '06:30', profiles_per_track: 5,
    };
  }

  async function loadFocusTracks() {
    return sql`
      SELECT st.id, st.track_id, st.query, st.topic_id, st.enabled, st.sort,
        t.name, t.level
      FROM scientist_tracks st
      JOIN industry_tracks t ON t.id = st.track_id
      ORDER BY st.sort, t.name
    `;
  }

  async function runScan(trigger = 'manual') {
    if (inFlight) throw Object.assign(new Error('学者追踪正在运行，请稍后再试'), { code: 'BUSY' });
    const config = await loadConfig();
    const week = weekStartDate();
    const run = (await sql`INSERT INTO scientist_scan_runs (trigger_type, week_start, status)
      VALUES (${trigger}, ${week}, 'running') RETURNING *`)[0];
    inFlight = run.id;
    try {
      const tracks = (await loadFocusTracks()).filter((t) => t.enabled);
      let profileCount = 0;
      let newCount = 0;
      const errors = [];
      for (const track of tracks) {
        const seeds = (TRACK_SEEDS[track.name] || []).slice(0, Math.max(1, Number(config.profiles_per_track || 5)));
        for (const seed of seeds) {
          try {
            const author = await resolveAuthor(seed);
            if (!author) { errors.push(`${track.name}/${seed.name}: 未匹配到 OpenAlex 作者`); continue; }
            const openalexId = String(author.id || '').split('/').pop();
            const inst = seed.institution || ((author.last_known_institutions || [])[0] || {}).display_name || '机构待核实';
            const country = seed.country || ((author.last_known_institutions || [])[0] || {}).country_code || null;
            const instType = seed.type || institutionType(inst, ((author.last_known_institutions || [])[0] || {}).type);
            const topics = (author.topics || [])
              .slice()
              .sort((a, b) => Number(b.score || 0) - Number(a.score || 0))
              .map((x) => x.display_name)
              .filter(Boolean)
              .slice(0, 4);
            const focusParts = String(seed.focus || '').split('、').map((x) => x.trim()).filter(Boolean);
            const researchFocus = seed.focus || topics.slice(0, 3).join('、');
            const interests = [...new Set([...focusParts, ...topics])].slice(0, 6);
            const cited = Number(author.cited_by_count || 0);
            const works = Number(author.works_count || 0);
            const h = Number(author.summary_stats?.h_index || 0);
            const scored = scoreProfile({ cited, works, h, instType, focus: researchFocus, topics });
            const rationale = buildRationale({
              name: seed.name, institution: inst, instType, cited, h, works,
              score: scored.score, appliedBand: scored.appliedBand,
            });
            const signals = [
              { label: '总被引', value: Number(cited).toLocaleString('zh-CN') },
              { label: 'h-index', value: String(h) },
              { label: '机构类型', value: INSTITUTION_LABELS[instType] || '其他' },
              { label: '方向', value: scored.appliedBand === 'strong' ? '应用导向' : scored.appliedBand === 'moderate' ? '应用潜力' : '基础研究' },
            ];
            const sourceUrl = author.id ? `https://openalex.org/${openalexId}` : null;
            const existing = (await sql`
              SELECT id, created_at FROM scientist_profiles
              WHERE track_id = ${track.track_id}
                AND (openalex_id = ${openalexId} OR lower(name) = lower(${seed.name}))
              LIMIT 1
            `)[0];
            let profileId;
            if (existing) {
              const rows = await sql`
                UPDATE scientist_profiles SET
                  openalex_id = ${openalexId}, name = ${seed.name},
                  institution = ${inst}, institution_type = ${instType}, country_code = ${country},
                  research_focus = ${researchFocus}, interests = ${sql.json(interests)},
                  cited_by_count = ${cited}, works_count = ${works}, h_index = ${h},
                  score = ${scored.score}, score_breakdown = ${sql.json(scored.breakdown)},
                  rationale = ${rationale}, signals = ${sql.json(signals)}, source_url = ${sourceUrl},
                  institution_locked = true, is_seed = true, week_start = ${week},
                  last_synced_at = now(), updated_at = now()
                WHERE id = ${existing.id} RETURNING id
              `;
              profileId = rows[0].id;
            } else {
              const rows = await sql`
                INSERT INTO scientist_profiles (
                  track_id, openalex_id, name, institution, institution_type, country_code,
                  research_focus, interests, cited_by_count, works_count, h_index,
                  score, score_breakdown, rationale, signals, source_url,
                  institution_locked, is_seed, week_start, last_synced_at
                ) VALUES (
                  ${track.track_id}, ${openalexId}, ${seed.name}, ${inst}, ${instType}, ${country},
                  ${researchFocus}, ${sql.json(interests)}, ${cited}, ${works}, ${h},
                  ${scored.score}, ${sql.json(scored.breakdown)}, ${rationale}, ${sql.json(signals)}, ${sourceUrl},
                  true, true, ${week}, now()
                ) RETURNING id
              `;
              profileId = rows[0].id;
              newCount += 1;
            }
            await sql`
              INSERT INTO scientist_snapshots (profile_id, week_start, cited_by_count, works_count, h_index, score, interests, institution)
              VALUES (${profileId}, ${week}, ${cited}, ${works}, ${h}, ${scored.score}, ${sql.json(interests)}, ${inst})
              ON CONFLICT (profile_id, week_start) DO UPDATE SET
                cited_by_count = EXCLUDED.cited_by_count, works_count = EXCLUDED.works_count,
                h_index = EXCLUDED.h_index, score = EXCLUDED.score,
                interests = EXCLUDED.interests, institution = EXCLUDED.institution
            `;
            profileCount += 1;
          } catch (err) {
            errors.push(`${track.name}/${seed.name}: ${String(err.message || err).slice(0, 160)}`);
          }
          await sleep(180);
        }
      }
      await sql`UPDATE scientist_scan_runs SET status = ${profileCount ? 'success' : 'failed'},
        track_count = ${tracks.length}, profile_count = ${profileCount}, new_count = ${newCount},
        error = ${errors.length ? errors.join(' | ').slice(0, 900) : null}, finished_at = now()
        WHERE id = ${run.id}`;
      await sql`UPDATE scientist_config SET last_run_at = now(), updated_at = now() WHERE id = 1`;
      return { run_id: run.id, week_start: week, track_count: tracks.length, profile_count: profileCount, new_count: newCount, errors };
    } catch (err) {
      await sql`UPDATE scientist_scan_runs SET status = 'failed', error = ${String(err.message || err).slice(0, 900)}, finished_at = now() WHERE id = ${run.id}`;
      throw err;
    } finally {
      inFlight = null;
    }
  }

  async function scheduledScan() {
    try {
      const config = await loadConfig();
      if (!config.enabled) return;
      await runScan('schedule');
    } catch (err) {
      if (err.code !== 'BUSY') console.error('scientist weekly scan', err);
    }
  }

  async function startScheduler() {
    try {
      const config = await loadConfig();
      if (!config.enabled) return;
      const week = weekStartDate();
      const recent = await sql`SELECT 1 FROM scientist_scan_runs WHERE status IN ('success', 'running') AND started_at >= ${week}::date LIMIT 1`;
      const next = nextRunAt(config);
      if (!recent.length) {
        const thisWeekTarget = new Date();
        const [hh, mm] = String(config.schedule_time || '06:30').split(':').map(Number);
        const wk = clamp(Number(config.schedule_weekday ?? 1), 0, 6);
        const delta = (thisWeekTarget.getDay() - wk + 7) % 7;
        thisWeekTarget.setDate(thisWeekTarget.getDate() - delta);
        thisWeekTarget.setHours(Number.isFinite(hh) ? hh : 6, Number.isFinite(mm) ? mm : 30, 0, 0);
        if (new Date() >= thisWeekTarget) setTimeout(scheduledScan, 18000);
      }
      const arm = () => {
        const target = nextRunAt(config);
        const delay = Math.max(1000, target.getTime() - Date.now());
        const timer = setTimeout(async () => {
          await scheduledScan();
          arm();
        }, delay);
        timer.unref?.();
      };
      arm();
    } catch (err) {
      console.error('scientist scheduler init', err);
    }
  }

  app.get('/api/scientists/overview', auth, wrap(async (req, res) => {
    const trackFilter = String(req.query.track || '').trim();
    const q = String(req.query.q || '').trim().slice(0, 60);
    const highOnly = req.query.high === '1';
    const [config, tracks, agent, lastRun] = await Promise.all([
      loadConfig(),
      loadFocusTracks(),
      sql`SELECT id, name, role, model, status, note FROM ai_agents WHERE name = ${AGENT_NAME} LIMIT 1`,
      sql`SELECT * FROM scientist_scan_runs ORDER BY started_at DESC LIMIT 1`,
    ]);
    const maxWeekRows = await sql`SELECT max(week_start)::text AS week FROM scientist_profiles`;
    const week = maxWeekRows[0]?.week || weekStartDate();
    const rows = await sql`
      SELECT sp.*, t.name AS track_name
      FROM scientist_profiles sp
      JOIN industry_tracks t ON t.id = sp.track_id
      JOIN scientist_tracks st ON st.track_id = sp.track_id AND st.enabled
      WHERE sp.week_start = ${week}
        AND (${trackFilter} = '' OR sp.track_id::text = ${trackFilter})
        AND (${q} = '' OR sp.name ILIKE ${'%' + q + '%'} OR sp.institution ILIKE ${'%' + q + '%'} OR sp.research_focus ILIKE ${'%' + q + '%'})
      ORDER BY sp.score DESC, sp.cited_by_count DESC
    `;
    const allSnapshots = await sql`
      SELECT profile_id, week_start, cited_by_count, score
      FROM scientist_snapshots WHERE week_start <= ${week}
      ORDER BY week_start DESC
    `;
    const byProfile = new Map();
    for (const s of allSnapshots) {
      if (!byProfile.has(s.profile_id)) byProfile.set(s.profile_id, []);
      byProfile.get(s.profile_id).push(s);
    }
    const all = rows.map((p) => {
      const snaps = byProfile.get(p.id) || [];
      const prev = snaps.find((s) => String(s.week_start).slice(0, 10) < week);
      return {
        ...p,
        citation_delta: prev ? Number(p.cited_by_count) - Number(prev.cited_by_count) : null,
        score_delta: prev ? Number(p.score) - Number(prev.score) : null,
        first_tracked: !prev,
      };
    });
    const filtered = highOnly ? all.filter((p) => Number(p.score) >= 70) : all;
    const counts = new Map();
    for (const p of all) counts.set(p.track_id, (counts.get(p.track_id) || 0) + 1);
    const trackRows = tracks.map((t) => ({ ...t, count: counts.get(t.track_id) || 0 }));
    res.json({ data: {
      config,
      week_start: week,
      tracks: trackRows,
      profiles: filtered,
      stats: {
        track_count: tracks.filter((t) => t.enabled).length,
        scholar_count: all.length,
        high_potential: all.filter((p) => Number(p.score) >= 70).length,
        new_count: all.filter((p) => p.first_tracked).length,
        avg_score: all.length ? Math.round(all.reduce((a, p) => a + Number(p.score), 0) / all.length) : 0,
      },
      agent: agent[0] || null,
      last_run: lastRun[0] || null,
      next_run_at: nextRunAt(config).toISOString(),
      can_manage: req.user?.role === 'super_admin',
    } });
  }));

  app.get('/api/scientists/profiles/:id', auth, wrap(async (req, res) => {
    const rows = await sql`
      SELECT sp.*, t.name AS track_name
      FROM scientist_profiles sp JOIN industry_tracks t ON t.id = sp.track_id
      WHERE sp.id = ${req.params.id} LIMIT 1
    `;
    if (!rows.length) return res.status(404).json({ error: '学者画像不存在' });
    const snaps = await sql`
      SELECT week_start, cited_by_count, works_count, h_index, score
      FROM scientist_snapshots WHERE profile_id = ${req.params.id}
      ORDER BY week_start ASC LIMIT 12
    `;
    const p = rows[0];
    const week = String(p.week_start).slice(0, 10);
    const prev = snaps.filter((s) => String(s.week_start).slice(0, 10) < week).slice(-1)[0];
    res.json({ data: {
      ...p,
      citation_delta: prev ? Number(p.cited_by_count) - Number(prev.cited_by_count) : null,
      score_delta: prev ? Number(p.score) - Number(prev.score) : null,
      first_tracked: !prev,
      snapshots: snaps,
    } });
  }));

  app.get('/api/scientists/settings', auth, adminOnly(async (req, res) => {
    const [config, tracks, agent, runs] = await Promise.all([
      loadConfig(),
      loadFocusTracks(),
      sql`SELECT * FROM ai_agents WHERE name = ${AGENT_NAME} LIMIT 1`,
      sql`SELECT * FROM scientist_scan_runs ORDER BY started_at DESC LIMIT 20`,
    ]);
    res.json({ data: { config, tracks, agent: agent[0] || null, runs } });
  }));

  app.patch('/api/scientists/tracks/:id', auth, adminOnly(async (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const rows = await sql`UPDATE scientist_tracks SET enabled = ${enabled} WHERE id = ${req.params.id} RETURNING *`;
    if (!rows.length) return res.status(404).json({ error: '关注赛道不存在' });
    res.json({ data: rows[0] });
  }));

  app.post('/api/scientists/scan', auth, adminOnly(async (req, res) => {
    const result = await runScan('manual');
    res.json({ data: result });
  }));

  app.get('/api/scientists/runs', auth, adminOnly(async (req, res) => {
    const rows = await sql`SELECT * FROM scientist_scan_runs ORDER BY started_at DESC LIMIT 30`;
    res.json({ data: rows });
  }));

  if (manageScheduler) startScheduler();
  return { runScan, isScanning: () => Boolean(inFlight) };
}

export { TRACK_SEEDS };
