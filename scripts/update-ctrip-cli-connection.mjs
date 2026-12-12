import postgres from 'postgres';
const sql = postgres('postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1 });
try {
  const rows = await sql`SELECT id, name, config FROM ai_cli_connections WHERE name ILIKE '%携程%' OR runtime ILIKE '%Ctrip%'`;
  for (const row of rows) {
    const config = row.config && typeof row.config === 'object' ? row.config : {};
    await sql`UPDATE ai_cli_connections SET
      capabilities = ${'航班查询/高铁查询/酒店查询/行程规划/机票预订/高铁预订/酒店预订/扫码支付/订单查询/开票'},
      note = ${'携程商旅 AI 开放平台 MCP；配置 CTRIP_MCP_URL/TOKEN 后为真实库存，未配置时仅本地联调。'},
      config = ${sql.json({ ...config, mode: config.mode || 'unconfigured', mcp_env: ['CTRIP_MCP_URL', 'CTRIP_MCP_TOKEN'], payment: 'user_scan_qr' })},
      updated_at = now()
      WHERE id = ${row.id}`;
    console.log(JSON.stringify({ ok: true, id: row.id, name: row.name }));
  }
} finally {
  await sql.end({ timeout: 2 }).catch(() => {});
}
