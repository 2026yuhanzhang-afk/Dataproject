-- v76 差旅订单、外部 CLI 与发票匹配
CREATE TABLE IF NOT EXISTS travel_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  vendor text NOT NULL,
  category text NOT NULL CHECK (category IN ('flight', 'train', 'hotel')),
  status text NOT NULL DEFAULT 'booked',
  title text NOT NULL,
  traveler_name text,
  route_from text,
  route_to text,
  depart_at timestamptz,
  arrive_at timestamptz,
  checkin_date date,
  checkout_date date,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  amount numeric(12, 2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'CNY',
  invoice_status text NOT NULL DEFAULT 'none',
  invoice_id uuid REFERENCES mail_invoices(id) ON DELETE SET NULL,
  invoice_no text,
  invoice_issued_at timestamptz,
  business_trip_id uuid REFERENCES business_trips(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'cli',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_travel_orders_user_date ON travel_orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_orders_category ON travel_orders (category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_orders_invoice ON travel_orders (invoice_id);

ALTER TABLE mail_invoices ADD COLUMN IF NOT EXISTS travel_order_id uuid REFERENCES travel_orders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_mail_invoices_travel_order ON mail_invoices (travel_order_id);

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
SELECT 'external', '携程商旅 CLI', 'Ctrip Corporate', 'node D:\program\ly-aivestor\dev\cli\ctrip-cli.js',
       'D:\program\ly-aivestor\dev', 'local://ly-aivestor/travel',
       '{"vendor":"携程商旅","builtin":true,"transport":"stdio","mode":"sandbox","args":[],"env":{},"capabilities":["航班查询","机票预订","酒店查询","酒店预订","开具发票"]}'::jsonb,
       '航班查询 / 机票预订 / 酒店查询 / 酒店预订 / 开具发票', 'active',
       '本地差旅适配器；替换为携程商旅正式凭证后可直接对接企业差旅接口。'
WHERE NOT EXISTS (
  SELECT 1 FROM ai_cli_connections WHERE scope = 'external' AND name = '携程商旅 CLI'
);

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
SELECT 'external', '铁路12306 CLI', 'Railway 12306', 'node D:\program\ly-aivestor\dev\cli\rail12306-cli.js',
       'D:\program\ly-aivestor\dev', 'local://ly-aivestor/travel',
       '{"vendor":"铁路12306","builtin":true,"transport":"stdio","mode":"sandbox","args":[],"env":{},"capabilities":["高铁票查询","高铁票预订","开具发票"]}'::jsonb,
       '高铁票查询 / 高铁票预订 / 开具发票', 'active',
       '本地差旅适配器；替换为铁路12306正式凭证后可直接对接购票接口。'
WHERE NOT EXISTS (
  SELECT 1 FROM ai_cli_connections WHERE scope = 'external' AND name = '铁路12306 CLI'
);

UPDATE ai_cli_connections
SET capabilities = '项目信息读取 / 项目创建 / 流程发起 / 流程审批 / 基金信息读取 / 公司信息读取 / 知识库检索 / 知识库资料归档建索引 / 差旅订单查询 / 发票匹配',
    updated_at = now()
WHERE scope = 'internal';
