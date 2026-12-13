-- v109 对话登记改为问答式引导：新增「项目登记」表单，「项目阶段推进」更名为「项目进度变更」，问答会话表

-- 项目登记：新建项目，已签约的可一并登记合同（涉及金额，L2 确认）
INSERT INTO form_schemas (code, title, risk_level, executor, fields, confirm_roles, intent_hints) VALUES
('project.register', '项目登记', 'L2', 'project.create',
 '[{"key":"name","label":"项目名称","type":"text","required":true,"maxLength":120},
   {"key":"company_name","label":"客户","type":"text","required":true,"maxLength":120},
   {"key":"pm_name","label":"项目负责人","type":"text","required":true,"maxLength":40},
   {"key":"stage","label":"项目阶段","type":"enum","required":true,"options":["合同前","进行中"]},
   {"key":"region","label":"区域","type":"text","maxLength":40},
   {"key":"members","label":"项目成员","type":"text","maxLength":400},
   {"key":"planned_start","label":"计划开始","type":"date"},
   {"key":"planned_end","label":"计划结束","type":"date"},
   {"key":"plan_man_days","label":"计划人天","type":"money","min":0},
   {"key":"contract_no","label":"合同编号","type":"text","pattern":"^[A-Za-z0-9\\-_]{3,40}$"},
   {"key":"contract_amount","label":"合同金额（元）","type":"money","min":0},
   {"key":"signed_date","label":"签订日期","type":"date"},
   {"key":"note","label":"备注","type":"text"}]',
 '["pm","management","super_admin"]',
 '["新建项目","新项目","项目登记","立项","新增项目","添加项目"]')
ON CONFLICT (code) DO NOTHING;

UPDATE form_schemas SET title = '项目进度变更', updated_at = now() WHERE code = 'project.advance';

-- 问答会话：一个会话对应一次登记，记录已收集的字段与对话
CREATE TABLE IF NOT EXISTS qy_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  form_code text REFERENCES form_schemas(code),
  payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  display jsonb DEFAULT '{}'::jsonb NOT NULL,
  skipped jsonb DEFAULT '[]'::jsonb NOT NULL,
  asking text,
  status text DEFAULT 'open' NOT NULL CHECK (status IN ('open', 'ready', 'submitted', 'cancelled')),
  messages jsonb DEFAULT '[]'::jsonb NOT NULL,
  proposal_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS qy_chat_sessions_user_idx ON qy_chat_sessions(user_id, updated_at DESC);
COMMENT ON TABLE qy_chat_sessions IS '对话登记的问答会话：逐项追问收集字段，问完后生成预填表单，提交后落为提案';
