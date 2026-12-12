import crypto from 'node:crypto';

const CATEGORIES = ['startup', 'funding', 'ipo', 'breakthrough', 'policy'];
const CATEGORY_LABELS = {
  startup: '新创业项目',
  funding: '融资事件',
  ipo: 'IPO / 上市',
  breakthrough: '前沿突破',
  policy: '政策与行业',
};
const SOURCE_TYPES = ['website', 'wechat', 'rss'];
const REQUEST_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 FrontierTracker/1.0',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.7',
};
const MAX_PER_SOURCE = 28;
const MAX_ITEMS = 140;
const NOISE_TITLE = /^(首页|登录|注册|下载|更多|查看更多|查看更多融资消息|查看更多上市企业|查看全部|关于我们|联系我们|广告|客户端|English|搜索|全部|资讯|快讯|视频|直播|专题|活动|榜单|招聘|隐私|条款|评论|分享|收藏|返回|上一页|下一页|阅读原文|查看详情|立即下载|APP下载|打开APP|路演笔记|未上市公司路演笔记)$/;
const MARKET_NOISE = /涨停|跌停|涨逾|涨超|走高|走低|大涨|上涨|下跌|涨幅|跌幅|领涨|领跌|收涨|收跌|收盘|开盘|盘中|行情|成交额|成交量|指数|概念股|板块|个股|股价|市值|券商|研报|评级|目标价|净流入|北向资金|龙虎榜|反弹|回落|冲高|跳水|下调/i;
const STRONG_TECH = /突破|首次|首创|研发|发布|推出|问世|开源|实验|临床试验|获批|攻克|刷新|量产|交付|部署|合成|制备|上线|开测/i;
const TECH_ACTION = /突破|首次|首创|研发|发布|推出|亮相|问世|开源|实现|验证|攻克|刷新|合成|制备|发现|观测|实验|临床试验|获批|上线|量产|交付|部署|落地|投用|启用|开测|打造|顶班|上岗|走上|引入|支撑|完成.{0,8}(测试|试验|验证|开发|研发)/i;
const INDUSTRY_ANALYSIS = /这一年|下半场|复盘|观察|解读|深度|前瞻|趋势|格局|背后|真相|逻辑|机遇|边界|思考|盘点|展望|意味着|如何看|算细账|成色几何|快评|远未到|回来了|还没缓过来|详解|重磅报告|收费信号|女首富|押注|投资人|董事长|邮件|交期|短缺|将出现|分化|是否|何去|怎么看|报告/i;

function cleanText(value) {
  let s = String(value == null ? '' : value);
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/gi, ' ');
  s = s.replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&apos;/gi, "'");
  s = s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function tagValue(block, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? cleanText(m[1]) : '';
}

function parseDate(value) {
  const raw = cleanText(value);
  if (!raw) return new Date();
  const normalized = raw.replace(/(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s+(\+\d{4})/, '$1T$2$3');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function safeUrl(value, base) {
  try {
    const u = new URL(String(value || '').trim(), base || undefined);
    if (!/^https?:/i.test(u.protocol)) return '';
    u.hash = '';
    return u.href;
  } catch {
    return '';
  }
}

function looksLikeArticleUrl(url) {
  if (!url || /\.(jpg|jpeg|png|gif|svg|webp|pdf|zip|rar|docx?|xlsx?|pptx?)(\?|$)/i.test(url)) return false;
  if (/\/login|\/search|\/user|\/account|javascript:|mailto:|tel:/i.test(url)) return false;
  return true;
}

function parseFeed(xml, source) {
  const out = [];
  let blocks = [...String(xml).matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/gi)].map((m) => m[0]);
  if (!blocks.length) blocks = [...String(xml).matchAll(/<entry\b[^>]*>[\s\S]*?<\/entry>/gi)].map((m) => m[0]);
  for (const block of blocks.slice(0, MAX_PER_SOURCE * 2)) {
    const title = tagValue(block, 'title');
    let link = tagValue(block, 'link');
    if (!link) {
      const attr = block.match(/<link\b[^>]*href=["']([^"']+)["']/i);
      if (attr) link = attr[1];
    }
    if (!title || !link) continue;
    const summary = cleanText(tagValue(block, 'description') || tagValue(block, 'summary') || '').slice(0, 260);
    const published = parseDate(tagValue(block, 'pubDate') || tagValue(block, 'published') || tagValue(block, 'updated'));
    out.push({ title, url: safeUrl(link, source.url), summary, published_at: published, source });
  }
  return out;
}

function parseHtml(html, source) {
  const out = [];
  const text = String(html || '');
  const re = /<a\b([^>]+)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(text)) && out.length < MAX_PER_SOURCE * 3) {
    const attrs = m[1] || '';
    const inner = cleanText(m[2]);
    const attrTitle = (attrs.match(/title=["']([^"']+)["']/i) || [])[1] || '';
    const href = (attrs.match(/href=["']([^"']+)["']/i) || [])[1] || '';
    const title = cleanText(inner || attrTitle);
    if (!title || !href) continue;
    if (title.length < 8 || title.length > 160) continue;
    if (NOISE_TITLE.test(title)) continue;
    if (/^(登录|注册|下载|首页|更多|查看|搜索)$/.test(title)) continue;
    const url = safeUrl(href, source.url);
    if (!looksLikeArticleUrl(url)) continue;
    out.push({ title, url, summary: '', published_at: new Date(), source });
  }
  return out;
}

async function fetchSource(source) {
  if (source.type === 'wechat' && !source.url) {
    return { skipped: true, reason: '公众号未配置可抓取链接，等待授权接入' };
  }
  const res = await fetch(source.url, {
    headers: REQUEST_HEADERS,
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.text();
  if (!body || body.length < 200) throw new Error('返回内容为空');
  const isFeed = /<(rss|feed|rdf:RDF)\b/i.test(body.slice(0, 2000));
  return { skipped: false, items: isFeed ? parseFeed(body, source) : parseHtml(body, source) };
}

function classify(title, summary, matched) {
  const text = `${title} ${summary || ''}`;
  if (/(?:^|[^A-Za-z])IPO(?:$|[^A-Za-z])|招股|过会|挂牌|港交所|纳斯达克|北交所|科创板|冲击上市|拟上市|排队上市|上市辅导|上市申请|登陆A股|登陆港股|首发上市|并购上市|上市了|已上市/.test(text)) return 'ipo';
  if (/政策|监管|规划|指导意见|试点|补贴|工信部|发改委|科技部|证监会|国务院|政府|部委|印发|实施方案|若干措施|条例|办法|八部门|多部门|国标|国家标准|融资成本|投融资机构/i.test(text)) return 'policy';
  if (/完成.{0,10}(融资|亿元|万元)|获.{0,6}(融资|投资|投)|融资|天使轮|种子轮|Pre-A|A轮|B轮|C轮|D轮|战略投资|战投|领投|跟投|募资|轮融资/i.test(text)) return 'funding';
  if (/首家|新公司|初创公司|创业公司|创业团队|公司成立|成立公司|创立公司|创办公司|孵化项目|创业(?!板)|单飞|分拆|独立创业|离职创业|新品牌/i.test(text)) return 'startup';
  if (STRONG_TECH.test(text)) return 'breakthrough';
  if (INDUSTRY_ANALYSIS.test(text)) return 'policy';
  if (TECH_ACTION.test(text)) return 'breakthrough';
  if (matched.some((x) => x.field !== '资本市场')) return 'policy';
  return '';
}

function matchKeywords(text, keywords) {
  const lower = text.toLowerCase();
  return keywords
    .map((k) => {
      const kw = String(k.keyword || '').trim();
      if (!kw) return null;
      return lower.includes(kw.toLowerCase()) ? { ...k, keyword: kw, weight: Number(k.weight || 5) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.weight - a.weight);
}

function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[\s\u3000]/g, '')
    .replace(/[，。！？、；：“”‘’（）()《》【】\[\]·—\-_/\\|,.!?;:'"]/g, '');
}

function dedupeKey(title, url) {
  try {
    const u = new URL(url);
    u.hash = '';
    u.searchParams.delete('f');
    u.searchParams.delete('from');
    return crypto.createHash('sha1').update(u.href).digest('hex');
  } catch {
    return crypto.createHash('sha1').update(normalizeTitle(title)).digest('hex');
  }
}

function titleKey(title) {
  return crypto.createHash('sha1').update(normalizeTitle(title).slice(0, 100)).digest('hex');
}

function pickField(matches) {
  const real = matches.find((x) => x.field && x.field !== '资本市场');
  return real ? real.field : null;
}

function buildCandidate(raw, keywords) {
  const title = cleanText(raw.title)
    .replace(/^\d{1,2}:\d{2}\s+/, '')
    .replace(/^融资\s*[丨|｜]\s*/, '')
    .replace(/^首发\s*[|｜]\s*/, '')
    .slice(0, 180);
  const summary = cleanText(raw.summary || '').slice(0, 260);
  if (!title || !raw.url) return null;
  if (title.length > 110) return null;
  if (NOISE_TITLE.test(title) || /^①|①[\s\S]*②/.test(title) || /查看更多|24h\|/.test(title)) return null;
  if (/(大会|年会|峰会|论坛|颁奖|榜单|沙龙|路演|举行|开幕|举办|落幕|召开)/.test(title)) return null;
  if (MARKET_NOISE.test(title)) return null;
  if (/^【[^】]*(晨报|周报|日报|晚报|早报|午报|快讯|专题)】/.test(title)) return null;
  if (/Going Global|消研所周报|钛晨报|数智周报|周报$|月报$|晚报$|早报$/.test(title)) return null;
  if (/^这是|^从.+到.+，|^\d{4}-\d{4}年/.test(title)) return null;
  if (title.length > 60 && /；/.test(title)) return null;
  const matches = matchKeywords(title, keywords);
  const strongMarket = /IPO|上市|融资|天使轮|Pre-A|A轮|B轮|C轮|并购|退出|估值/i.test(title);
  if (!matches.length && !strongMarket) return null;
  const category = classify(title, summary, matches);
  if (!category || !CATEGORIES.includes(category)) return null;
  const score = matches.reduce((n, x) => n + x.weight, 0) + (strongMarket ? 4 : 0);
  return {
    title,
    url: raw.url,
    summary,
    source_name: raw.source.name,
    source_id: raw.source.id,
    category,
    field: pickField(matches),
    keywords: matches.map((x) => x.keyword),
    rank_score: score,
    published_at: raw.published_at || new Date(),
  };
}

function nextDailyDelay(timeText = '05:00') {
  const [hh, mm] = String(timeText || '05:00').split(':').map((x) => Number(x));
  const now = new Date();
  const target = new Date(now);
  target.setHours(Number.isFinite(hh) ? hh : 5, Number.isFinite(mm) ? mm : 0, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return { delay: target.getTime() - now.getTime(), target };
}

export function createFrontierScanner(sql) {
  let inFlight = null;

  async function runScan(triggerType = 'manual') {
    if (inFlight) return { busy: true, run_id: inFlight.runId };
    const runIdHolder = { runId: null };
    inFlight = runIdHolder;
    const startedAt = new Date();
    const run = (await sql`
      INSERT INTO frontier_scan_runs (trigger_type, status, started_at)
      VALUES (${triggerType}, 'running', ${startedAt})
      RETURNING id
    `)[0];
    runIdHolder.runId = run.id;

    let fetchedCount = 0;
    let newCount = 0;
    let skippedCount = 0;
    let sourceCount = 0;
    const errors = [];
    try {
      const sources = await sql`
        SELECT * FROM frontier_sources WHERE enabled = true
        ORDER BY priority DESC, created_at ASC
      `;
      const keywords = await sql`SELECT * FROM frontier_keywords WHERE enabled = true ORDER BY weight DESC`;
      sourceCount = sources.length;
      for (const source of sources) {
        try {
          const parsed = await fetchSource(source);
          if (parsed.skipped) {
            skippedCount += 1;
            await sql`
              UPDATE frontier_sources SET last_status = 'pending_auth', last_error = ${parsed.reason},
                last_scan_at = now(), updated_at = now() WHERE id = ${source.id}
            `;
            continue;
          }
          const rawItems = parsed.items || [];
          fetchedCount += rawItems.length;
          let candidates = [];
          for (const raw of rawItems) {
            const candidate = buildCandidate(raw, keywords);
            if (candidate) candidates.push(candidate);
          }
          candidates.sort((a, b) => b.rank_score - a.rank_score || (b.published_at - a.published_at));
          candidates = candidates.slice(0, MAX_PER_SOURCE);
          for (const c of candidates) {
            if (newCount >= MAX_ITEMS) { skippedCount += 1; continue; }
            const key = dedupeKey(c.title, c.url);
            const tkey = titleKey(c.title);
            const inserted = await sql`
              INSERT INTO frontier_items
                (title, url, summary, source_name, source_id, category, field, keywords, rank_score, published_at, scan_run_id, dedupe_key, title_key)
              VALUES
                (${c.title}, ${c.url}, ${c.summary}, ${c.source_name}, ${c.source_id}, ${c.category}, ${c.field},
                 ${JSON.stringify(c.keywords)}::jsonb, ${c.rank_score}, ${c.published_at}, ${run.id}, ${key}, ${tkey})
              ON CONFLICT DO NOTHING
              RETURNING id
            `;
            if (inserted.length) newCount += 1;
            else skippedCount += 1;
          }
          await sql`
            UPDATE frontier_sources SET last_status = 'ok', last_error = NULL, last_scan_at = now(), updated_at = now()
            WHERE id = ${source.id}
          `;
        } catch (err) {
          const msg = String(err?.message || err).slice(0, 300);
          errors.push(`${source.name}: ${msg}`);
          await sql`
            UPDATE frontier_sources SET last_status = 'error', last_error = ${msg}, last_scan_at = now(), updated_at = now()
            WHERE id = ${source.id}
          `;
        }
      }
      await sql`
        UPDATE frontier_scan_runs
        SET status = ${errors.length && fetchedCount === 0 ? 'failed' : 'success'},
          source_count = ${sourceCount}, fetched_count = ${fetchedCount}, new_count = ${newCount},
          skipped_count = ${skippedCount}, error = ${errors.length ? errors.join(' | ').slice(0, 800) : null},
          finished_at = now()
        WHERE id = ${run.id}
      `;
      return { busy: false, run_id: run.id, new_count: newCount, fetched_count: fetchedCount, skipped_count: skippedCount, source_count: sourceCount, errors };
    } catch (err) {
      const msg = String(err?.message || err).slice(0, 800);
      await sql`
        UPDATE frontier_scan_runs SET status = 'failed', error = ${msg}, finished_at = now()
        WHERE id = ${run.id}
      `;
      throw err;
    } finally {
      inFlight = null;
    }
  }

  async function scheduledScan() {
    try {
      const config = (await sql`SELECT * FROM frontier_config WHERE id = 1 LIMIT 1`)[0] || { agent_enabled: true, schedule_time: '05:00' };
      if (!config.agent_enabled) return;
      await runScan('schedule');
    } catch (err) {
      console.error('frontier scheduled scan', err);
    }
  }

  async function startScheduler() {
    try {
      const config = (await sql`SELECT * FROM frontier_config WHERE id = 1 LIMIT 1`)[0] || { schedule_time: '05:00' };
      const now = new Date();
      const todayAt = new Date(now);
      const [hh, mm] = String(config.schedule_time || '05:00').split(':').map(Number);
      todayAt.setHours(Number.isFinite(hh) ? hh : 5, Number.isFinite(mm) ? mm : 0, 0, 0);
      if (now >= todayAt) {
        const done = await sql`
          SELECT 1 FROM frontier_scan_runs
          WHERE trigger_type = 'schedule' AND started_at >= ${todayAt}
          ORDER BY started_at DESC LIMIT 1
        `;
        if (!done.length) setTimeout(scheduledScan, 20000);
      }
      const arm = () => {
        const next = nextDailyDelay(config.schedule_time || '05:00');
        const timer = setTimeout(async () => {
          await scheduledScan();
          arm();
        }, Math.max(1000, next.delay));
        timer.unref?.();
      };
      arm();
    } catch (err) {
      console.error('frontier scheduler init', err);
    }
  }

  return { runScan, startScheduler, isScanning: () => Boolean(inFlight) };
}

function superOnly(wrap) {
  return wrap(async (req, res, next) => {
    if (!req.user || req.user.role !== 'super_admin') {
      return res.status(403).json({ error: '仅超级管理员可维护关注设置' });
    }
    next();
  });
}

function normalizeSourceBody(body = {}) {
  const b = { ...body };
  const type = SOURCE_TYPES.includes(b.type) ? b.type : 'website';
  const out = {
    name: String(b.name || '').trim(),
    type,
    url: b.url ? String(b.url).trim() : null,
    account_name: b.account_name ? String(b.account_name).trim() : null,
    priority: Math.max(1, Math.min(100, Number(b.priority || 50))),
    enabled: b.enabled !== false,
    note: b.note ? String(b.note).trim() : null,
    updated_at: new Date(),
  };
  if (!out.name) throw new Error('请填写来源名称');
  if (type !== 'wechat' && !out.url) throw new Error('请填写可访问的网站或 RSS 地址');
  if (out.url && !/^https?:\/\//i.test(out.url)) throw new Error('地址需以 http:// 或 https:// 开头');
  return out;
}

export default function registerFrontier(app, { sql, auth, wrap, manageScheduler = true }) {
  const scanner = createFrontierScanner(sql);
  const admin = superOnly(wrap);
  if (manageScheduler) scanner.startScheduler();

  app.get('/api/frontier/overview', auth, wrap(async (req, res) => {
    const days = Math.max(1, Math.min(30, Number(req.query.days || 14)));
    const q = String(req.query.q || '').trim().slice(0, 60);
    const field = String(req.query.field || '').trim().slice(0, 30);
    const items = await sql`
      SELECT id, title, url, summary, source_name, category, field, keywords, published_at, fetched_at
      FROM frontier_items
      WHERE published_at >= now() - make_interval(days => ${days})
        AND (${q} = '' OR title ILIKE ${'%' + q + '%'} OR summary ILIKE ${'%' + q + '%'})
        AND (${field} = '' OR field = ${field})
      ORDER BY published_at DESC, rank_score DESC
      LIMIT ${MAX_ITEMS}
    `;
    const [sourceRows, keywordRows, lastRun, counts, config] = await Promise.all([
      sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE enabled)::int AS enabled FROM frontier_sources`,
      sql`SELECT count(*)::int AS total, count(*) FILTER (WHERE enabled)::int AS enabled FROM frontier_keywords`,
      sql`SELECT * FROM frontier_scan_runs ORDER BY started_at DESC LIMIT 1`,
      sql`SELECT count(*) FILTER (WHERE fetched_at >= current_date)::int AS today, count(*)::int AS total FROM frontier_items`,
      sql`SELECT * FROM frontier_config WHERE id = 1 LIMIT 1`,
    ]);
    const groups = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
    for (const item of items) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    }
    const fields = [...new Set(items.map((x) => x.field).filter(Boolean))];
    res.json({
      data: {
        items,
        groups,
        categories: CATEGORIES.map((key) => ({ key, label: CATEGORY_LABELS[key], count: (groups[key] || []).length })),
        fields,
        stats: {
          today: counts[0]?.today || 0,
          total: counts[0]?.total || 0,
          sources: sourceRows[0]?.total || 0,
          active_sources: sourceRows[0]?.enabled || 0,
          keywords: keywordRows[0]?.total || 0,
        },
        last_run: lastRun[0] || null,
        config: config[0] || { schedule_time: '05:00', agent_enabled: true },
      },
    });
  }));

  app.get('/api/frontier/settings', auth, admin, wrap(async (req, res) => {
    const [sources, keywords, runs, agent, config] = await Promise.all([
      sql`SELECT * FROM frontier_sources ORDER BY priority DESC, created_at ASC`,
      sql`SELECT * FROM frontier_keywords ORDER BY field, weight DESC, keyword`,
      sql`SELECT * FROM frontier_scan_runs ORDER BY started_at DESC LIMIT 15`,
      sql`SELECT id, name, role, model, skills, tools, status, note FROM ai_agents WHERE name = '前沿追踪Agent' LIMIT 1`,
      sql`SELECT * FROM frontier_config WHERE id = 1 LIMIT 1`,
    ]);
    res.json({
      data: {
        sources,
        keywords,
        runs,
        agent: agent[0] || null,
        config: config[0] || { schedule_time: '05:00', agent_enabled: true },
        fields: [...new Set(keywords.map((x) => x.field))],
        categories: CATEGORIES.map((key) => ({ key, label: CATEGORY_LABELS[key] })),
      },
    });
  }));

  app.post('/api/frontier/sources', auth, admin, wrap(async (req, res) => {
    const body = normalizeSourceBody(req.body || {});
    const row = (await sql`INSERT INTO frontier_sources ${sql(body)} RETURNING *`)[0];
    res.status(201).json({ data: row });
  }));

  app.patch('/api/frontier/sources/:id', auth, admin, wrap(async (req, res) => {
    const cur = (await sql`SELECT * FROM frontier_sources WHERE id = ${req.params.id} LIMIT 1`)[0];
    if (!cur) return res.status(404).json({ error: '扫描源不存在' });
    const body = normalizeSourceBody({ ...cur, ...(req.body || {}) });
    const row = (await sql`UPDATE frontier_sources SET ${sql(body)} WHERE id = ${req.params.id} RETURNING *`)[0];
    res.json({ data: row });
  }));

  app.delete('/api/frontier/sources/:id', auth, admin, wrap(async (req, res) => {
    await sql`DELETE FROM frontier_sources WHERE id = ${req.params.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/frontier/keywords', auth, admin, wrap(async (req, res) => {
    const field = String(req.body?.field || '').trim();
    const keyword = String(req.body?.keyword || '').trim();
    const weight = Math.max(1, Math.min(20, Number(req.body?.weight || 5)));
    if (!field || !keyword) return res.status(400).json({ error: '请填写领域和关键词' });
    try {
      const row = (await sql`
        INSERT INTO frontier_keywords (field, keyword, weight, enabled)
        VALUES (${field}, ${keyword}, ${weight}, true)
        ON CONFLICT (field, keyword) DO NOTHING
        RETURNING *
      `)[0];
      if (!row) return res.status(409).json({ error: '该关键词已存在' });
      res.status(201).json({ data: row });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: '该关键词已存在' });
      throw err;
    }
  }));

  app.patch('/api/frontier/keywords/:id', auth, admin, wrap(async (req, res) => {
    const body = { ...(req.body || {}) };
    delete body.id; delete body.created_at;
    if (body.weight != null) body.weight = Math.max(1, Math.min(20, Number(body.weight)));
    const row = (await sql`UPDATE frontier_keywords SET ${sql(body)} WHERE id = ${req.params.id} RETURNING *`)[0];
    if (!row) return res.status(404).json({ error: '关键词不存在' });
    res.json({ data: row });
  }));

  app.delete('/api/frontier/keywords/:id', auth, admin, wrap(async (req, res) => {
    await sql`DELETE FROM frontier_keywords WHERE id = ${req.params.id}`;
    res.json({ ok: true });
  }));

  app.post('/api/frontier/scan', auth, admin, wrap(async (req, res) => {
    if (scanner.isScanning()) return res.status(409).json({ error: '扫描正在进行中，请稍后再试' });
    const result = await scanner.runScan('manual');
    res.json({ data: result });
  }));

  app.get('/api/frontier/runs', auth, admin, wrap(async (req, res) => {
    const rows = await sql`SELECT * FROM frontier_scan_runs ORDER BY started_at DESC LIMIT 30`;
    res.json({ data: rows });
  }));

  return scanner;
}
