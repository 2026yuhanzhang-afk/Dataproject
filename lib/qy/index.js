// 乔云业务系统新增能力的路由入口：/api/qy/*
// 挂载方式与基线一致：registerQiaoyun(app, { sql, auth, wrap })
import { createProposal, confirmProposal, rejectProposal, undoProposal, getProposal, listProposals, complianceReport, loadSchema } from './proposals.js';
import { parseIntent } from './intent.js';
import { extractionPrompt } from './form-schema.js';
import { dashboard, metricDetail, snapshotMetrics } from './metrics.js';
import { createCard, updateCard, reviewCard, listCards, searchKnowledge, composeAnswer } from './knowledge.js';

export const QY_ROLES = {
  management: '管理层', sales: '销售', consultant: '顾问', pm: '项目经理', finance: '财务', expert: '专家',
};

export default function registerQiaoyun(app, { sql, auth, wrap, scheduleSnapshots = true }) {
  // ---------------- 表单定义
  app.get('/api/qy/forms', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT code, title, risk_level, fields, confirm_roles, intent_hints FROM form_schemas WHERE enabled = true ORDER BY code`;
    res.json({ data: rows });
  }));
  app.get('/api/qy/forms/:code/prompt', auth, wrap(async (req, res) => {
    const s = await loadSchema(sql, req.params.code);
    res.json({ data: { prompt: extractionPrompt(s) } });
  }));

  // ---------------- 对话登记：一句话 → 提案（L1 自动执行，L2 生成待确认卡片）
  app.post('/api/qy/chat', auth, wrap(async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: '请输入内容' });
    const intent = await parseIntent(sql, text);
    if (!intent.form_code) {
      return res.json({ data: { kind: 'none', message: '没有识别出登记意图。目前支持：回款登记、合同登记、项目阶段推进。' } });
    }
    const schema = await loadSchema(sql, intent.form_code);
    const required = schema.fields.filter((f) => f.required).map((f) => f.key);
    const missing = required.filter((k) => intent.payload[k] == null || intent.payload[k] === '');
    if (missing.length) {
      // 缺字段时不落提案，返回草稿卡片让人补全后走 POST /api/qy/proposals
      return res.json({ data: { kind: 'draft', form: schema, payload: intent.payload, display: intent.display, candidates: intent.candidates, missing } });
    }
    const p = await createProposal(sql, {
      formCode: intent.form_code, payload: intent.payload, user: req.user,
      agent: req.body?.agent || '经营助理', sourceText: text, sourceKind: req.body?.source_kind || 'chat', sourceRef: req.body?.source_ref || '',
    });
    res.json({ data: { kind: 'proposal', proposal: p, display: intent.display, candidates: intent.candidates } });
  }));

  // ---------------- 提案 / 确认中心
  app.get('/api/qy/proposals', auth, wrap(async (req, res) => {
    res.json({ data: await listProposals(sql, req.user, { scope: req.query.scope, status: req.query.status || '', limit: req.query.limit }) });
  }));
  app.post('/api/qy/proposals', auth, wrap(async (req, res) => {
    const p = await createProposal(sql, {
      formCode: req.body?.form_code, payload: req.body?.payload || {}, user: req.user,
      agent: req.body?.agent || '', sourceText: req.body?.source_text || '', sourceKind: req.body?.source_kind || 'manual',
    });
    res.json({ data: p });
  }));
  app.get('/api/qy/proposals/:id', auth, wrap(async (req, res) => {
    res.json({ data: await getProposal(sql, req.params.id) });
  }));
  app.post('/api/qy/proposals/:id/confirm', auth, wrap(async (req, res) => {
    res.json({ data: await confirmProposal(sql, req.params.id, req.user, req.body?.edits || null) });
  }));
  app.post('/api/qy/proposals/:id/reject', auth, wrap(async (req, res) => {
    res.json({ data: await rejectProposal(sql, req.params.id, req.user, req.body?.reason || '') });
  }));
  app.post('/api/qy/proposals/:id/undo', auth, wrap(async (req, res) => {
    res.json({ data: await undoProposal(sql, req.params.id, req.user) });
  }));
  app.get('/api/qy/compliance', auth, wrap(async (req, res) => {
    res.json({ data: await complianceReport(sql) });
  }));

  // ---------------- 台账（只读；写入一律走提案）
  app.get('/api/qy/contracts', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT c.id, c.contract_no, c.title, c.amount, c.signed_date, c.status,
        co.full_name AS company_name, p.name AS project_name,
        COALESCE((SELECT SUM(amount) FROM receipts r WHERE r.contract_id = c.id),0) AS received,
        COALESCE((SELECT SUM(amount) FROM invoices i WHERE i.contract_id = c.id),0) AS invoiced
      FROM contracts c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN projects p ON p.id = c.project_id
      ORDER BY c.signed_date DESC NULLS LAST LIMIT 500`;
    res.json({ data: rows });
  }));
  app.get('/api/qy/receipts', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT r.id, r.received_date, r.installment, r.amount, r.payer, r.proposal_id,
        c.contract_no, c.title AS contract_title, co.full_name AS company_name
      FROM receipts r JOIN contracts c ON c.id = r.contract_id LEFT JOIN companies co ON co.id = c.company_id
      ORDER BY r.received_date DESC LIMIT 500`;
    res.json({ data: rows });
  }));
  app.get('/api/qy/projects', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT p.id, p.name, p.stage, p.progress, p.industry, p.planned_start, p.planned_end,
        p.stage_timeline, co.full_name AS company_name, u.full_name AS pm_name
      FROM projects p LEFT JOIN companies co ON co.id = p.company_id LEFT JOIN oa_users u ON u.id = p.pm_user_id
      WHERE p.biz_line = 'dg' ORDER BY p.updated_at DESC NULLS LAST LIMIT 500`;
    res.json({ data: rows });
  }));
  // 卡片里的引用字段选择器
  app.get('/api/qy/refs/:kind', auth, wrap(async (req, res) => {
    const like = `%${String(req.query.q || '')}%`;
    let rows = [];
    if (req.params.kind === 'contract') rows = await sql`SELECT id, contract_no || ' ' || title AS label FROM contracts WHERE contract_no ILIKE ${like} OR title ILIKE ${like} ORDER BY signed_date DESC NULLS LAST LIMIT 20`;
    else if (req.params.kind === 'company') rows = await sql`SELECT id, full_name AS label FROM companies WHERE full_name ILIKE ${like} OR short_name ILIKE ${like} ORDER BY full_name LIMIT 20`;
    else if (req.params.kind === 'project') rows = await sql`SELECT id, name AS label FROM projects WHERE biz_line = 'dg' AND name ILIKE ${like} ORDER BY name LIMIT 20`;
    else return res.status(400).json({ error: '未知引用类型' });
    res.json({ data: rows });
  }));

  // ---------------- 看板
  app.get('/api/qy/dashboard', auth, wrap(async (req, res) => {
    res.json({ data: await dashboard(sql, req.user) });
  }));
  app.get('/api/qy/metrics/:code/detail', auth, wrap(async (req, res) => {
    res.json({ data: await metricDetail(sql, req.user, req.params.code) });
  }));
  app.post('/api/qy/metrics/snapshot', auth, wrap(async (req, res) => {
    if (req.user.role !== 'super_admin') return res.status(403).json({ error: '仅超级管理员可手动快照' });
    res.json({ data: { count: await snapshotMetrics(sql) } });
  }));

  // ---------------- 知识
  app.get('/api/qy/knowledge/cards', auth, wrap(async (req, res) => {
    res.json({ data: await listCards(sql, { status: req.query.status || '', q: req.query.q || '' }) });
  }));
  app.post('/api/qy/knowledge/cards', auth, wrap(async (req, res) => {
    res.json({ data: await createCard(sql, req.user, req.body || {}) });
  }));
  app.put('/api/qy/knowledge/cards/:id', auth, wrap(async (req, res) => {
    res.json({ data: await updateCard(sql, req.user, req.params.id, req.body || {}) });
  }));
  app.post('/api/qy/knowledge/cards/:id/review', auth, wrap(async (req, res) => {
    res.json({ data: await reviewCard(sql, req.user, req.params.id, req.body || {}) });
  }));
  app.post('/api/qy/knowledge/ask', auth, wrap(async (req, res) => {
    const q = String(req.body?.question || '').trim();
    if (!q) return res.status(400).json({ error: '请输入问题' });
    const result = await searchKnowledge(sql, q);
    res.json({ data: { ...composeAnswer(result), keywords: result.keywords } });
  }));

  // ---------------- 每日快照（启动后 1 分钟一次，此后每 6 小时；同日覆盖，幂等）
  if (scheduleSnapshots) {
    const run = () => snapshotMetrics(sql).catch((e) => console.error('qy snapshot', e.message));
    setTimeout(run, 60_000).unref?.();
    setInterval(run, 6 * 3600_000).unref?.();
  }
}
