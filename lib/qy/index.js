// 乔云业务系统新增能力的路由入口：/api/qy/*
// 挂载方式与基线一致：registerQiaoyun(app, { sql, auth, wrap })
import { workbench, workbenchYears } from './workbench.js';
import { createProposal, confirmProposal, rejectProposal, undoProposal, getProposal, listProposals, complianceReport, loadSchema } from './proposals.js';
import { parseIntent } from './intent.js';
import { guideTurn, guideSubmit, SCENES, listSessions, getSession, deleteSession, sidePanel } from './guide.js';
import { extractionPrompt } from './form-schema.js';
import { dashboard, metricDetail, snapshotMetrics } from './metrics.js';
import { createCard, updateCard, reviewCard, listCards, searchKnowledge, composeAnswer } from './knowledge.js';

export const QY_ROLES = {
  management: '管理层', sales: '销售', consultant: '实施顾问', pm: '项目经理', finance: '财务', expert: '专家', admin_staff: '行政', hr_admin: '人力资源',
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
  // ---------------- 对话登记 · 问答式引导（v109）
  app.get('/api/qy/guide/scenes', auth, (req, res) => res.json({ data: SCENES }));
  app.post('/api/qy/guide', auth, wrap(async (req, res) => {
    res.json({ data: await guideTurn(sql, req.user, req.body || {}) });
  }));
  app.get('/api/qy/guide/sessions', auth, wrap(async (req, res) => {
    res.json({ data: await listSessions(sql, req.user, req.query.limit) });
  }));
  app.get('/api/qy/guide/side/:kind', auth, wrap(async (req, res) => {
    res.json({ data: await sidePanel(sql, req.user, req.params.kind, req.query.q) });
  }));
  app.get('/api/qy/guide/:id', auth, wrap(async (req, res) => {
    res.json({ data: await getSession(sql, req.user, req.params.id) });
  }));
  app.delete('/api/qy/guide/:id', auth, wrap(async (req, res) => {
    await deleteSession(sql, req.user, req.params.id);
    res.json({ data: { ok: true } });
  }));
  app.post('/api/qy/guide/:id/submit', auth, wrap(async (req, res) => {
    res.json({ data: await guideSubmit(sql, req.user, req.params.id, req.body?.payload) });
  }));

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
    const year = Number(req.query.year) || null;
    const rows = await sql`SELECT c.id, c.contract_no, c.title, c.amount, c.signed_date, c.status, c.contract_owner, c.contract_type, c.has_po,
        co.full_name AS company_name, p.name AS project_name, p.project_code, p.pm_name, p.region,
        COALESCE(b.paid, c.paid_imported) AS received, COALESCE(b.receivable, c.receivable_amount) AS receivable,
        COALESCE(b.pending, c.pending_amount) AS pending,
        COALESCE((SELECT SUM(amount) FROM invoices i WHERE i.contract_id = c.id),0) AS invoiced, c.ledger_years
      FROM contracts c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN projects p ON p.id = c.project_id
      LEFT JOIN qy_contract_balance b ON b.contract_id = c.id
      WHERE (${year}::int IS NULL OR ${year}::int = ANY(c.ledger_years) OR cardinality(c.ledger_years) = 0)
      ORDER BY c.amount DESC LIMIT 1000`;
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
    const rows = await sql`SELECT p.id, p.project_code, p.name, p.stage, p.progress, p.industry, p.planned_start, p.planned_end,
        p.region, p.region_owner, p.pm_name, p.members, p.plan_man_days, p.actual_man_days, p.overdue_status, p.overdue_reason,
        p.stage_timeline, co.full_name AS company_name, COALESCE(u.full_name, p.pm_name) AS pm
      FROM projects p LEFT JOIN companies co ON co.id = p.company_id LEFT JOIN oa_users u ON u.id = p.pm_user_id
      WHERE p.biz_line = 'dg'
      ORDER BY CASE p.stage WHEN '进行中' THEN 0 WHEN '合同前' THEN 1 WHEN '已完成' THEN 2 ELSE 3 END, CASE p.overdue_status WHEN '已超期' THEN 0 WHEN '有超期风险' THEN 1 ELSE 2 END, p.planned_end NULLS LAST LIMIT 1000`;
    res.json({ data: rows });
  }));

  // ---------------- 年度维度（工作台口径）
  const FIN_ROLES = ['finance', 'management', 'super_admin'];
  const MGMT_ROLES = ['management', 'super_admin'];
  const needRole = (roles) => (req, res, next) => (roles.includes(req.user?.role) ? next() : res.status(403).json({ error: '当前角色无权查看' }));
  const yearOf = (req) => Number(req.query.year) || new Date().getFullYear();

  // 首页综合运营工作台（实时计算）
  app.get('/api/qy/workbench', auth, wrap(async (req, res) => {
    const years = await workbenchYears(sql);
    const year = Number(req.query.year) || years.find((y) => y <= new Date().getFullYear()) || new Date().getFullYear();
    res.json({ data: { ...(await workbench(sql, req.user, year)), years } });
  }));
  app.get('/api/qy/years', auth, wrap(async (req, res) => {
    const rows = await sql`SELECT DISTINCT year FROM project_financials UNION SELECT year FROM biz_year_summary ORDER BY 1 DESC`;
    res.json({ data: rows.map((r) => r.year) });
  }));
  app.get('/api/qy/pnl', auth, needRole(FIN_ROLES), wrap(async (req, res) => {
    const year = yearOf(req);
    const rows = await sql`SELECT p.project_code, p.name, p.pm_name, p.stage, p.region, co.full_name AS company_name,
        f.revenue, f.cost, CASE WHEN f.cost IS NOT NULL THEN f.revenue - f.cost END AS gross,
        CASE WHEN f.cost IS NOT NULL AND f.revenue > 0 THEN ROUND((f.revenue - f.cost) / f.revenue * 100, 2) END AS gross_rate,
        f.expense, CASE WHEN f.cost IS NOT NULL THEN f.revenue - f.cost - f.expense END AS net, f.man_days, f.priced
      FROM project_financials f JOIN projects p ON p.id = f.project_id LEFT JOIN companies co ON co.id = p.company_id
      WHERE f.year = ${year} AND (f.revenue <> 0 OR f.cost IS NOT NULL OR f.expense <> 0 OR f.man_days <> 0)
      ORDER BY f.revenue DESC`;
    const [summary] = await sql`SELECT targets, kpis, expense_categories, caveats, generated_at FROM biz_year_summary WHERE year = ${year}`;
    res.json({ data: { year, rows, summary: summary || null } });
  }));
  app.get('/api/qy/regions', auth, needRole(FIN_ROLES), wrap(async (req, res) => {
    const year = yearOf(req);
    const rows = await sql`WITH fin AS (
        SELECT COALESCE(NULLIF(p.region,''),'未划分') AS region, max(NULLIF(p.region_owner,'')) AS owner,
          count(DISTINCT p.id)::int AS projects, SUM(f.revenue) AS revenue, SUM(f.cost) AS cost,
          SUM(CASE WHEN f.cost IS NOT NULL THEN f.revenue - f.cost END) AS gross,
          SUM(CASE WHEN f.cost IS NOT NULL THEN f.revenue END) AS priced_revenue, SUM(f.man_days) AS man_days
        FROM project_financials f JOIN projects p ON p.id = f.project_id WHERE f.year = ${year} GROUP BY 1),
      con AS (
        SELECT COALESCE(NULLIF(p.region,''),'未划分') AS region, SUM(c.amount) AS contract, SUM(c.receivable_amount) AS receivable
        FROM contracts c JOIN projects p ON p.id = c.project_id WHERE ${year} = ANY(c.ledger_years) GROUP BY 1)
      SELECT fin.region, fin.owner, fin.projects, fin.revenue, fin.cost, fin.gross,
        CASE WHEN fin.priced_revenue > 0 THEN ROUND(fin.gross / fin.priced_revenue * 100, 2) END AS gross_rate,
        fin.man_days, con.contract, con.receivable
      FROM fin LEFT JOIN con ON con.region = fin.region ORDER BY fin.revenue DESC NULLS LAST`;
    res.json({ data: { year, rows } });
  }));
  app.get('/api/qy/man-days', auth, wrap(async (req, res) => {
    const year = yearOf(req);
    const all = MGMT_ROLES.includes(req.user.role) || req.user.role === 'pm';
    const rows = await sql`SELECT person_name, total, plan, fill_rate, categories, departed FROM person_man_days
      WHERE year = ${year} AND (${all} OR person_name = ${req.user.full_name || ''}) ORDER BY total DESC`;
    res.json({ data: { year, rows, scope: all ? 'all' : 'self' } });
  }));
  app.get('/api/qy/performance', auth, needRole(MGMT_ROLES), wrap(async (req, res) => {
    const year = yearOf(req);
    const rows = await sql`SELECT person_name, seq, salary_weight, target_t1, target_t2, actual, achieve_t1, achieve_t2, score,
        detail->'allocProjects' AS projects, detail->>'consultant' AS consultant, detail->>'excluded' AS excluded
      FROM person_performance WHERE year = ${year} ORDER BY seq NULLS LAST, person_name`;
    const [s] = await sql`SELECT targets FROM biz_year_summary WHERE year = ${year}`;
    res.json({ data: { year, rows, targets: s?.targets || {} } });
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
