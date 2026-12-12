// 知识卡（K2）：起草 → 提交评审 → 专家采纳/驳回。只有已采纳的卡参与问答检索。
// 问答铁律：每条回答必须带出处（知识卡编号 / 文档编号）；检索不到就明确说“未找到依据”。

const REVIEW_ROLES = ['expert', 'management', 'super_admin'];

function httpError(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export function canReview(user) {
  return Boolean(user && REVIEW_ROLES.includes(user.role));
}

function normSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources
    .filter((s) => s && (s.id || s.title))
    .map((s) => ({ type: String(s.type || 'kb_document'), id: s.id ? String(s.id) : '', title: String(s.title || ''), page: s.page ? String(s.page) : '' }));
}

export async function createCard(sql, user, body, { agent = '' } = {}) {
  const title = String(body.title || '').trim();
  const practice = String(body.practice || '').trim();
  if (!title) throw httpError('标题为必填项');
  if (!practice) throw httpError('做法为必填项');
  const status = body.submit ? 'review' : 'draft';
  const tags = Array.isArray(body.tags) ? body.tags.map(String) : [];
  const [c] = await sql`INSERT INTO knowledge_cards
      (title, question, practice, applicable, counter_example, industry, tags, sources, status, origin, drafted_by, drafted_by_agent)
    VALUES (${title}, ${String(body.question || '')}, ${practice}, ${String(body.applicable || '')},
            ${String(body.counter_example || '')}, ${String(body.industry || '')}, ${sql.json(tags)},
            ${sql.json(normSources(body.sources))}, ${status}, ${String(body.origin || 'manual')},
            ${user?.id || null}, ${agent})
    RETURNING *`;
  return c;
}

export async function updateCard(sql, user, id, body) {
  const [c] = await sql`SELECT * FROM knowledge_cards WHERE id = ${id}`;
  if (!c) throw httpError('知识卡不存在', 404);
  if (c.status === 'adopted' && !canReview(user)) throw httpError('已采纳的知识卡只能由专家修改', 403);
  if (c.drafted_by !== user.id && !canReview(user)) throw httpError('只能修改自己起草的知识卡', 403);
  const pick = (k) => (body[k] === undefined ? c[k] : String(body[k]));
  const [u] = await sql`UPDATE knowledge_cards SET
      title = ${pick('title')}, question = ${pick('question')}, practice = ${pick('practice')},
      applicable = ${pick('applicable')}, counter_example = ${pick('counter_example')}, industry = ${pick('industry')},
      tags = ${sql.json(Array.isArray(body.tags) ? body.tags.map(String) : c.tags)},
      sources = ${sql.json(body.sources === undefined ? c.sources : normSources(body.sources))},
      status = ${body.submit && c.status === 'draft' ? 'review' : c.status},
      updated_at = now()
    WHERE id = ${id} RETURNING *`;
  return u;
}

export async function reviewCard(sql, user, id, { decision, note = '' }) {
  if (!canReview(user)) throw httpError('只有专家或管理层可以评审知识卡', 403);
  const [c] = await sql`SELECT * FROM knowledge_cards WHERE id = ${id}`;
  if (!c) throw httpError('知识卡不存在', 404);
  if (!['draft', 'review'].includes(c.status)) throw httpError(`知识卡状态为 ${c.status}，不能评审`, 409);
  if (!['adopt', 'reject'].includes(decision)) throw httpError('评审结论须为 adopt 或 reject');
  if (decision === 'adopt' && !(c.sources || []).length) throw httpError('采纳前至少需要一条出处');
  const [u] = await sql`UPDATE knowledge_cards SET status = ${decision === 'adopt' ? 'adopted' : 'rejected'},
      expert_id = ${user.id}, reviewed_at = now(), review_note = ${String(note)}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  return u;
}

export async function listCards(sql, { status = '', q = '' } = {}) {
  const like = `%${q}%`;
  return sql`SELECT k.*, d.full_name AS drafted_by_name, e.full_name AS expert_name FROM knowledge_cards k
    LEFT JOIN oa_users d ON d.id = k.drafted_by LEFT JOIN oa_users e ON e.id = k.expert_id
    WHERE (${status} = '' OR k.status = ${status})
      AND (${q} = '' OR k.title ILIKE ${like} OR k.question ILIKE ${like} OR k.practice ILIKE ${like} OR k.tags::text ILIKE ${like})
    ORDER BY k.updated_at DESC LIMIT 200`;
}

// 关键词切分：中文按 2 字滑窗 + 原词，英文数字按词
export function keywords(q) {
  const s = String(q || '').replace(/[？?。，,！!、：:；;“”"'（）()\s]+/g, ' ').trim();
  const stop = new Set(['之前', '怎么', '如何', '什么', '哪些', '是否', '我们', '一下', '的是', '是怎', '么划', '请问']);
  const words = new Set();
  for (const part of s.split(' ').filter(Boolean)) {
    if (/^[\x00-\x7f]+$/.test(part)) { if (part.length >= 2) words.add(part.toLowerCase()); continue; }
    if (part.length <= 4) words.add(part);
    for (let i = 0; i + 2 <= part.length; i += 1) {
      const w = part.slice(i, i + 2);
      if (!stop.has(w) && !/^[的了是在和与及]/.test(w)) words.add(w);
    }
  }
  return [...words].slice(0, 24);
}

// 检索已采纳知识卡 + 文档库标题，按命中词数排序；返回带出处的结果
export async function searchKnowledge(sql, q, { limit = 5 } = {}) {
  const kws = keywords(q);
  if (!kws.length) return { query: q, keywords: [], hits: [], answerable: false };
  const cards = await sql`SELECT id, seq, title, question, practice, applicable, industry, tags, sources FROM knowledge_cards WHERE status = 'adopted'`;
  const patterns = kws.map((k) => `%${k}%`);
  const docs = await sql`SELECT id, title, category, tags FROM kb_documents WHERE COALESCE(status,'active') = 'active'
    AND title ILIKE ANY(${sql.array(patterns)}::text[]) LIMIT 200`;
  const score = (text) => kws.reduce((n, k) => n + (text.toLowerCase().includes(k.toLowerCase()) ? k.length : 0), 0);
  const hits = [
    ...cards.map((c) => ({
      kind: 'card', ref: `K-${c.seq}`, id: c.id, title: c.title, snippet: c.practice.slice(0, 280), sources: c.sources,
      score: score(`${c.title} ${c.question} ${c.practice} ${c.applicable} ${c.industry} ${(c.tags || []).join(' ')}`) * 2,
    })),
    ...docs.map((d) => ({
      kind: 'document', ref: `D-${String(d.id).slice(0, 8)}`, id: d.id, title: d.title, snippet: d.category || '', sources: [],
      score: score(`${d.title} ${(d.tags || []).join(' ')}`),
    })),
  ].filter((h) => h.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
  return { query: q, keywords: kws, hits, answerable: hits.length > 0 };
}

// 雏形期的答案组装：不调用模型时，直接给出命中的知识卡要点与出处；接入模型后，模型只能基于 hits 作答。
export function composeAnswer(result) {
  if (!result.answerable) return { text: '未找到依据：已采纳知识卡和文档库中没有相关内容。可以起草一张知识卡交专家评审。', citations: [] };
  const top = result.hits.filter((h) => h.kind === 'card').slice(0, 3);
  const lines = top.map((h) => `【${h.ref}】${h.title}：${h.snippet}`);
  const docs = result.hits.filter((h) => h.kind === 'document').slice(0, 3).map((h) => `【${h.ref}】${h.title}`);
  const text = [lines.length ? lines.join('\n') : '', docs.length ? `相关文档：${docs.join('、')}` : ''].filter(Boolean).join('\n');
  return { text, citations: result.hits.map((h) => ({ ref: h.ref, kind: h.kind, id: h.id, title: h.title, sources: h.sources })) };
}
