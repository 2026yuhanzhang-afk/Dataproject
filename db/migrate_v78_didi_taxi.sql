-- v78 差旅新增滴滴打车
ALTER TABLE travel_orders DROP CONSTRAINT IF EXISTS travel_orders_category_check;
ALTER TABLE travel_orders ADD CONSTRAINT travel_orders_category_check
  CHECK (category IN ('flight', 'train', 'hotel', 'taxi'));

ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS external_order_id text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS external_status text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS auto_invoice boolean NOT NULL DEFAULT false;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS invoice_email text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS invoice_file_name text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS invoice_file_url text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS invoice_message text;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS invoice_email_sent_at timestamptz;
ALTER TABLE travel_orders ADD COLUMN IF NOT EXISTS last_sync_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_travel_orders_external ON travel_orders (vendor, external_order_id);
CREATE INDEX IF NOT EXISTS idx_travel_orders_auto_invoice ON travel_orders (auto_invoice, status);

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
SELECT 'external', '滴滴打车 CLI', 'Didi Corporate', 'node D:\program\ly-aivestor\dev\cli\didi-cli.js',
       'D:\program\ly-aivestor\dev', 'https://api.es.xiaojukeji.com',
       '{"vendor":"滴滴出行","builtin":true,"transport":"stdio","mode":"sandbox","args":[],"env":{"DIDI_CLIENT_ID":"","DIDI_CLIENT_SECRET":"","DIDI_SIGN_KEY":"","DIDI_PHONE":"","DIDI_COMPANY_ID":"","DIDI_INVOICE_TITLE":"","DIDI_TAX_NO":"","DIDI_MODE":"sandbox"},"capabilities":["价格预估","手机号叫车","行程状态","自动开票","发票邮件"]}'::jsonb,
       '价格预估 / 手机号叫车 / 行程状态 / 自动开票 / 发票邮件', 'active',
       '未配置滴滴企业开放平台凭证时为 sandbox；写入 DIDI_CLIENT_ID、DIDI_CLIENT_SECRET、DIDI_SIGN_KEY、DIDI_PHONE、DIDI_COMPANY_ID 并设为 live 后真实发单。'
WHERE NOT EXISTS (
  SELECT 1 FROM ai_cli_connections WHERE scope = 'external' AND name = '滴滴打车 CLI'
);

UPDATE ai_cli_connections
SET capabilities = '项目信息读取 / 项目创建 / 流程发起 / 流程审批 / 基金信息读取 / 公司信息读取 / 知识库检索 / 知识库资料归档建索引 / 差旅订单查询 / 发票匹配 / 滴滴打车',
    updated_at = now()
WHERE scope = 'internal';
