-- CLI 连接：内部 CLI 供 DeepSeek Harness 调用投行系统；外部 CLI 接入第三方能力
CREATE TABLE IF NOT EXISTS ai_cli_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL DEFAULT 'external',
  name text NOT NULL,
  runtime text DEFAULT '',
  command text DEFAULT '',
  workdir text DEFAULT '',
  endpoint text DEFAULT '',
  config jsonb DEFAULT '{}'::jsonb,
  capabilities text DEFAULT '',
  status text DEFAULT 'active',
  last_tested_at timestamptz,
  last_test_status text,
  last_test_message text,
  note text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_cli_scope_name ON ai_cli_connections (scope, name);
CREATE INDEX IF NOT EXISTS idx_ai_cli_scope_status ON ai_cli_connections (scope, status);

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
VALUES (
  'internal',
  '投行系统 CLI',
  'DeepSeek Harness',
  'node D:\program\ly-aivestor\dev\cli\aivestor-cli.js',
  'D:\program\ly-aivestor\dev',
  'http://127.0.0.1:3000',
  '{"builtin":true,"transport":"stdio","args":["D:\\program\\ly-aivestor\\dev\\cli\\aivestor-cli.js"],"env":{"AIVESTOR_BASE_URL":"http://127.0.0.1:3000"},"entry":"help"}'::jsonb,
  '项目信息读取 / 项目创建 / 流程发起 / 流程审批 / 基金信息读取 / 公司信息读取 / 知识库检索 / 知识库资料归档建索引',
  'active',
  'DeepSeek Harness 通过系统 CLI 调用投行 OA；服务端按操作人身份注入令牌，Agent 不接触账号密码。'
)
ON CONFLICT (scope, name) DO NOTHING;

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
VALUES (
  'external',
  '腾讯会议 CLI',
  'Tencent Meeting',
  'node D:\program\cli\tencent-meeting-cli.js',
  'D:\program',
  'https://api.meeting.qq.com',
  '{"builtin":true,"vendor":"Tencent Meeting","transport":"stdio","auth":"oauth2","binary":"D:\\program\\cli\\vendor\\tmeet.exe","args":["D:\\program\\cli\\tencent-meeting-cli.js"],"env":{"TENCENT_MEETING_BASE_URL":"https://api.meeting.qq.com"}}'::jsonb,
  '会议预约 / 会议号查询 / 智能纪要 / 逐字稿 / 本地入会 / 关闭客户端',
  'active',
  '腾讯会议官方 tmeet CLI（OAuth2 设备码授权，不需要账号密码）；本地入会通过 wemeet:// 唤起客户端。'
)
ON CONFLICT (scope, name) DO NOTHING;

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
VALUES (
  'external',
  '天眼查 CLI',
  'Tianyancha',
  'node D:\program\cli\tianyancha-cli.js',
  'D:\program',
  'https://open.api.tianyancha.com',
  '{"builtin":true,"vendor":"天眼查","transport":"stdio","args":["D:\\program\\cli\\tianyancha-cli.js"],"env":{"TIANYANCHA_BASE_URL":"https://open.api.tianyancha.com"}}'::jsonb,
  '企业工商信息 / 企业搜索',
  'standby',
  '天眼查 CLI 适配器；在 CLI 环境变量中配置 TIANYANCHA_TOKEN 后启用。'
)
ON CONFLICT (scope, name) DO NOTHING;

INSERT INTO ai_cli_connections (scope, name, runtime, command, workdir, endpoint, config, capabilities, status, note)
VALUES (
  'external',
  '企查查 CLI',
  'Qichacha',
  'node D:\program\cli\qichacha-cli.js',
  'D:\program',
  'https://api.qichacha.com',
  '{"builtin":true,"vendor":"企查查","transport":"stdio","args":["D:\\program\\cli\\qichacha-cli.js"],"env":{"QCC_BASE_URL":"https://api.qichacha.com"}}'::jsonb,
  '企业工商信息',
  'standby',
  '企查查 CLI 适配器；在 CLI 环境变量中配置 QCC_APP_KEY、QCC_SECRET_KEY 后启用。'
)
ON CONFLICT (scope, name) DO NOTHING;

INSERT INTO ai_agents (name, role, model, skills, tools, memory, status, is_system, note, avatar)
SELECT
  'DeepSeek Harness Agent',
  '系统主控 · CLI 编排',
  'DeepSeek Harness',
  '系统 CLI 编排 / 腾讯会议协同 / 工商信息核验',
  'cli.aivestor, cli.tencent_meeting, cli.tianyancha, cli.qcc, approval.timeline, project.query',
  true,
  'active',
  true,
  '基于 DeepSeek Harness 重建：通过内部 CLI 调用投行系统能力，通过外部 CLI 接入腾讯会议、天眼查、企查查。',
  '/uploads/avatars/agent-personal.jpg'
WHERE NOT EXISTS (SELECT 1 FROM ai_agents WHERE name = 'DeepSeek Harness Agent');

UPDATE ai_agents SET
  skills = '系统 CLI 编排 / 腾讯会议协同 / 工商信息核验',
  tools = 'cli.aivestor, cli.tencent_meeting, cli.tianyancha, cli.qcc, approval.timeline, project.query',
  note = '基于 DeepSeek Harness 重建：通过内部 CLI 调用投行系统能力，通过外部 CLI 接入腾讯会议、天眼查、企查查。'
WHERE name = 'DeepSeek Harness Agent';
