/**
 * 系统-结算：供应商结算配置、差旅台账、对账导出与发票申请。
 * 账单先汇总本地差旅订单；供应商账单接口开通后再切换为接口回传。
 */
import { getTravelOrder, requestTravelInvoice, requestDidiInvoice } from './travel.js';

const VENDORS = {
  ctrip: { name: '携程商旅', modes: ['unconfigured', 'monthly', 'prepaid'], mode_labels: { unconfigured: '未接入', monthly: '月结', prepaid: '预存' } },
  didi: { name: '滴滴企业版', modes: ['unconfigured', 'enterprise', 'monthly'], mode_labels: { unconfigured: '未接入', enterprise: '企业支付', monthly: '月结' } },
};

function can(user, key) {
  return Boolean(user && (user.role === 'super_admin' || (user.permissions && user.permissions[key] === true)));
}

function deny(res, key) {
  return res.status(403).json({ error: `缺少权限：${key}` });
}

function todayYmd(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
}

function numeric(value) { return Number(Number(value || 0).toFixed(2)); }

function publicConfig(row) {
  const meta = VENDORS[row.vendor] || { name: row.vendor, modes: [], mode_labels: {} };
  return {
    vendor: row.vendor,
    vendor_name: meta.name,
    enabled: Boolean(row.enabled),
    settlement_mode: row.settlement_mode || 'unconfigured',
    settlement_mode_label: meta.mode_labels?.[row.settlement_mode] || row.settlement_mode || '未接入',
    account_name: row.account_name || '',
    account_no: row.account_no || '',
    billing_cycle: row.billing_cycle || '',
    invoice_title: row.invoice_title || '',
    tax_no: row.tax_no || '',
    invoice_email: row.invoice_email || '',
    status: row.status || 'unconfigured',
    status_label: row.status === 'active' ? '已启用' : row.status === 'pending' ? '待开通' : '未接入',
    note: row.note || '',
    updated_by: row.updated_by || '',
    updated_at: row.updated_at,
    modes: (meta.modes || []).map((value) => ({ value, label: meta.mode_labels?.[value] || value })),
  };
}

async function loadLedger(sql, query = {}) {
  const from = String(query.from || '').slice(0, 10) || (() => { const d = new Date(); d.setDate(d.getDate() - 90); return todayYmd(d); })();
  const to = String(query.to || '').slice(0, 10) || todayYmd();
  const vendor = String(query.vendor || '').trim();
  const q = String(query.q || '').trim();
  const invoiceStatus = String(query.invoice_status || '').trim();
  const rows = await sql`
    SELECT t.*, u.username, u.full_name
    FROM travel_orders t LEFT JOIN oa_users u ON u.id = t.user_id
    WHERE t.created_at >= ${from}::date AND t.created_at < (${to}::date + interval '1 day')
      ${vendor ? sql`AND t.vendor = ${vendor}` : sql``}
      ${invoiceStatus ? sql`AND COALESCE(t.invoice_status, 'none') = ${invoiceStatus}` : sql``}
      ${q ? sql`AND (t.order_no ILIKE ${'%' + q + '%'} OR t.title ILIKE ${'%' + q + '%'} OR COALESCE(t.traveler_name,'') ILIKE ${'%' + q + '%'})` : sql``}
    ORDER BY t.created_at DESC
    LIMIT 1000`;
  const summary = {
    count: rows.length,
    amount: numeric(rows.reduce((n, x) => n + Number(x.amount || 0), 0)),
    invoice_issued: numeric(rows.filter((x) => x.invoice_status === 'issued').reduce((n, x) => n + Number(x.amount || 0), 0)),
    payment_pending: numeric(rows.filter((x) => x.payment_status === 'pending').reduce((n, x) => n + Number(x.amount || 0), 0)),
    by_vendor: {}, by_category: {}, by_invoice_status: {},
  };
  for (const row of rows) {
    const vendorKey = row.vendor || 'unknown';
    summary.by_vendor[vendorKey] ||= { count: 0, amount: 0 };
    summary.by_vendor[vendorKey].count += 1;
    summary.by_vendor[vendorKey].amount = numeric(summary.by_vendor[vendorKey].amount + Number(row.amount || 0));
    const catKey = row.category || 'unknown';
    summary.by_category[catKey] ||= { count: 0, amount: 0 };
    summary.by_category[catKey].count += 1;
    summary.by_category[catKey].amount = numeric(summary.by_category[catKey].amount + Number(row.amount || 0));
    const invKey = row.invoice_status || 'none';
    summary.by_invoice_status[invKey] ||= { count: 0, amount: 0 };
    summary.by_invoice_status[invKey].count += 1;
    summary.by_invoice_status[invKey].amount = numeric(summary.by_invoice_status[invKey].amount + Number(row.amount || 0));
  }
  return {
    from, to, count: rows.length, summary,
    items: rows.map((row) => ({
      id: row.id, order_no: row.order_no, vendor: row.vendor, vendor_name: VENDORS[row.vendor]?.name || row.vendor,
      category: row.category, title: row.title, traveler_name: row.traveler_name || row.full_name || '',
      route_from: row.route_from || '', route_to: row.route_to || '',
      depart_at: row.depart_at, amount: Number(row.amount || 0), currency: row.currency || 'CNY',
      status: row.status, invoice_status: row.invoice_status || 'none',
      invoice_no: row.invoice_no || '', payment_status: row.payment_status || 'none',
      external_order_id: row.external_order_id || '', created_at: row.created_at,
    })),
  };
}

export default function registerTravelSettlement(app, { sql, auth, wrap, dataDir, uploadDir } = {}) {
  const ctx = { sql, dataDir, uploadDir };

  app.get('/api/settlement/travel/configs', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.settlement.view')) return deny(res, 'travel.settlement.view');
    const rows = await sql`SELECT * FROM travel_settlement_configs ORDER BY vendor`;
    res.json({ data: rows.map(publicConfig), vendors: VENDORS });
  }));

  app.put('/api/settlement/travel/configs/:vendor', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.settlement.manage')) return deny(res, 'travel.settlement.manage');
    const vendor = String(req.params.vendor || '');
    const meta = VENDORS[vendor];
    if (!meta) return res.status(400).json({ error: '不支持的供应商' });
    const body = req.body || {};
    const mode = String(body.settlement_mode || 'unconfigured');
    if (!meta.modes.includes(mode)) return res.status(400).json({ error: '不支持的结算方式' });
    const enabled = Boolean(body.enabled) && mode !== 'unconfigured';
    const status = enabled ? 'active' : mode === 'unconfigured' ? 'unconfigured' : 'pending';
    const rows = await sql`
      UPDATE travel_settlement_configs SET
        enabled = ${enabled}, settlement_mode = ${mode},
        account_name = ${String(body.account_name || '')}, account_no = ${String(body.account_no || '')},
        billing_cycle = ${String(body.billing_cycle || '')},
        invoice_title = ${String(body.invoice_title || '')}, tax_no = ${String(body.tax_no || '')},
        invoice_email = ${String(body.invoice_email || '')}, status = ${status},
        note = ${String(body.note || '')}, updated_by = ${String(req.user.username || req.user.full_name || '')},
        updated_at = now()
      WHERE vendor = ${vendor} RETURNING *`;
    if (!rows[0]) return res.status(404).json({ error: '结算配置不存在' });
    res.json({ data: publicConfig(rows[0]) });
  }));

  app.get('/api/settlement/travel/ledger', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.settlement.view')) return deny(res, 'travel.settlement.view');
    res.json({ data: await loadLedger(sql, req.query || {}) });
  }));

  app.get('/api/settlement/travel/ledger/export', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.reconcile.export')) return deny(res, 'travel.reconcile.export');
    const data = await loadLedger(sql, req.query || {});
    const header = ['订单号', '供应商', '类型', '标题', '出行人', '金额', '币种', '状态', '发票状态', '支付状态', '外部订单号', '创建时间'];
    const lines = [header.join(',')].concat(data.items.map((x) => [
      x.order_no, x.vendor_name, x.category, x.title, x.traveler_name, x.amount, x.currency,
      x.status, x.invoice_status, x.payment_status, x.external_order_id,
      x.created_at ? new Date(x.created_at).toISOString() : '',
    ].map((v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="travel-reconcile-${data.from}-${data.to}.csv"`);
    res.send('\uFEFF' + lines.join('\r\n'));
  }));

  app.get('/api/settlement/travel/invoices', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.settlement.view')) return deny(res, 'travel.settlement.view');
    const rows = await sql`
      SELECT i.*, t.order_no, t.vendor, t.category, t.title
      FROM mail_invoices i LEFT JOIN travel_orders t ON t.id = i.travel_order_id
      ORDER BY i.created_at DESC LIMIT 300`;
    res.json({ data: rows });
  }));

  app.post('/api/settlement/travel/invoices/apply', auth, wrap(async (req, res) => {
    if (!can(req.user, 'travel.invoice.apply')) return deny(res, 'travel.invoice.apply');
    const body = req.body || {};
    const ids = Array.isArray(body.order_ids) ? body.order_ids.map(String).filter(Boolean) : [];
    if (!ids.length) return res.status(400).json({ error: '请选择订单' });
    const results = [];
    for (const id of ids.slice(0, 100)) {
      try {
        const order = await getTravelOrder(sql, id);
        if (!order) { results.push({ id, ok: false, error: '订单不存在' }); continue; }
        const data = order.vendor === 'didi'
          ? await requestDidiInvoice(sql, ctx, order.id, { title: body.invoice_title || body.title || '', email: body.invoice_email || body.email || '' })
          : await requestTravelInvoice(sql, order.id, { title: body.invoice_title || body.title || '', email: body.invoice_email || body.email || '' });
        results.push({ id, order_no: order.order_no, ok: true, data });
      } catch (error) {
        results.push({ id, ok: false, error: String(error.message || error) });
      }
    }
    res.json({ data: results });
  }));
}
