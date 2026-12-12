import postgres from 'postgres';

const sql = postgres(process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:5432/oa', { max: 1 });

try {
  await sql`ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS payment_status text DEFAULT 'none'`;
  await sql`ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS payment_url text`;
  await sql`ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS payment_token text`;
  await sql`ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS payment_expires_at timestamptz`;
  await sql`ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS paid_at timestamptz`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_travel_orders_payment_token ON travel_orders(payment_token) WHERE payment_token IS NOT NULL`;
  await sql`CREATE TABLE IF NOT EXISTS travel_settlement_configs (
    vendor text PRIMARY KEY,
    enabled boolean NOT NULL DEFAULT false,
    settlement_mode text NOT NULL DEFAULT 'unconfigured',
    account_name text NOT NULL DEFAULT '',
    account_no text NOT NULL DEFAULT '',
    billing_cycle text NOT NULL DEFAULT '',
    invoice_title text NOT NULL DEFAULT '',
    tax_no text NOT NULL DEFAULT '',
    invoice_email text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'unconfigured',
    note text NOT NULL DEFAULT '',
    updated_by text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`INSERT INTO travel_settlement_configs (vendor, settlement_mode, status, note)
    VALUES ('ctrip', 'unconfigured', 'unconfigured', '携程商旅月结/预存开通后填写'),
           ('didi', 'unconfigured', 'unconfigured', '滴滴企业支付/月结开通后填写')
    ON CONFLICT (vendor) DO NOTHING`;
  console.log(JSON.stringify({ ok: true, columns: (await sql`SELECT column_name FROM information_schema.columns WHERE table_name='travel_orders' AND column_name LIKE 'payment%' ORDER BY column_name`).map((r) => r.column_name), settlement: (await sql`SELECT vendor,status,settlement_mode FROM travel_settlement_configs ORDER BY vendor`) }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error.message || error) }, null, 2));
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 2 }).catch(() => {});
}
