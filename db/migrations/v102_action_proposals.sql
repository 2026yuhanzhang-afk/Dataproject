-- v102 确认卡片机制：表单定义 + 提案（写操作三段式：提案 → 确认 → 执行，L1 可撤销）

CREATE TABLE IF NOT EXISTS form_schemas (
  code text PRIMARY KEY,
  title text NOT NULL,
  risk_level text NOT NULL CHECK (risk_level IN ('L0','L1','L2','L3')),
  executor text NOT NULL,
  fields jsonb NOT NULL,
  confirm_roles jsonb DEFAULT '["super_admin"]'::jsonb NOT NULL,
  intent_hints jsonb DEFAULT '[]'::jsonb NOT NULL,
  enabled boolean DEFAULT true NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE form_schemas IS '一份定义三处使用：卡片渲染、Agent 抽取提示词、服务端校验';
COMMENT ON COLUMN form_schemas.executor IS '白名单执行器名，见 lib/qy/executors.js';

CREATE TABLE IF NOT EXISTS action_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq bigserial UNIQUE,
  form_code text NOT NULL REFERENCES form_schemas(code),
  risk_level text NOT NULL CHECK (risk_level IN ('L0','L1','L2','L3')),
  status text DEFAULT 'pending' NOT NULL
    CHECK (status IN ('pending','executed','rejected','failed','undone','cancelled')),
  payload jsonb NOT NULL,
  source_text text DEFAULT '' NOT NULL,
  source_kind text DEFAULT 'manual' NOT NULL,
  source_ref text DEFAULT '' NOT NULL,
  proposed_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  proposed_by_agent text DEFAULT '' NOT NULL,
  confirmed_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  confirmed_at timestamp with time zone,
  executed_at timestamp with time zone,
  undo_deadline timestamp with time zone,
  undone_by uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  undone_at timestamp with time zone,
  reject_reason text DEFAULT '' NOT NULL,
  snapshot jsonb,
  result jsonb,
  error text DEFAULT '' NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS action_proposals_status_idx ON action_proposals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS action_proposals_form_idx ON action_proposals(form_code);
COMMENT ON COLUMN action_proposals.snapshot IS '执行前快照，L1 撤销用';
COMMENT ON COLUMN action_proposals.confirmed_by IS 'L2+ 必填；L1 自动执行时为空';

CREATE TABLE IF NOT EXISTS action_proposal_events (
  id bigserial PRIMARY KEY,
  proposal_id uuid NOT NULL REFERENCES action_proposals(id) ON DELETE CASCADE,
  event text NOT NULL,
  actor_id uuid,
  actor_name text DEFAULT '' NOT NULL,
  detail jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS action_proposal_events_pid_idx ON action_proposal_events(proposal_id, id);

-- 雏形期 3 类登记
INSERT INTO form_schemas (code, title, risk_level, executor, fields, confirm_roles, intent_hints) VALUES
('receipt.register', '回款登记', 'L2', 'receipt.create',
 '[{"key":"contract_id","label":"合同","type":"ref:contract","required":true},
   {"key":"installment","label":"期次","type":"integer","min":1},
   {"key":"amount","label":"金额（元）","type":"money","required":true,"min":0.01},
   {"key":"received_date","label":"到账日期","type":"date","required":true},
   {"key":"payer","label":"付款方","type":"text"},
   {"key":"note","label":"备注","type":"text"}]',
 '["finance","management","super_admin"]',
 '["回款","到账","打款","收款"]'),
('contract.register', '合同登记', 'L2', 'contract.create',
 '[{"key":"contract_no","label":"合同编号","type":"text","required":true,"pattern":"^[A-Za-z0-9\\-_]{3,40}$"},
   {"key":"title","label":"合同名称","type":"text","required":true},
   {"key":"company_id","label":"客户","type":"ref:company","required":true},
   {"key":"project_id","label":"项目","type":"ref:project"},
   {"key":"amount","label":"合同金额（元）","type":"money","required":true,"min":0},
   {"key":"signed_date","label":"签订日期","type":"date","required":true},
   {"key":"payment_plan","label":"付款期次","type":"json"},
   {"key":"note","label":"备注","type":"text"}]',
 '["pm","finance","management","super_admin"]',
 '["签约","签合同","合同签了","合同登记"]'),
('project.advance', '项目阶段推进', 'L1', 'project.stage',
 '[{"key":"project_id","label":"项目","type":"ref:project","required":true},
   {"key":"stage","label":"目标阶段","type":"enum","required":true,
    "options":["商机","诊断","蓝图","实施","验收","运营","已结项"]},
   {"key":"progress","label":"进度（%）","type":"integer","min":0,"max":100},
   {"key":"note","label":"说明","type":"text"}]',
 '["pm","management","super_admin"]',
 '["进入","推进到","阶段","完成了"]')
ON CONFLICT (code) DO NOTHING;
