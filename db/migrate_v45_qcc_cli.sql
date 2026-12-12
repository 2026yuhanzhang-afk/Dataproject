-- 将企查查连接切换到官方 qcc-agent-cli，凭证由 ~/.qcc/config.json 管理
UPDATE ai_cli_connections
SET runtime = 'qcc-agent-cli 1.0.11',
    command = 'node D:\program\cli\qcc-agent-cli.js',
    endpoint = 'https://agent.qcc.com/mcp',
    config = '{"builtin":true,"vendor":"企查查","transport":"stdio","args":["D:\\program\\cli\\qcc-agent-cli.js"],"env":{"NO_UPDATE_NOTIFIER":"1"},"auth":"qcc init --authorization Bearer <API_KEY>","config_path":"~/.qcc/config.json"}'::jsonb,
    capabilities = '企业工商信息 / 股东结构 / 主要人员 / 变更记录 / 风险扫描 / 招投标',
    status = CASE WHEN status = 'active' THEN 'active' ELSE 'standby' END,
    note = '企查查官方 qcc-agent-cli；与 MCP 共用同一个 API Key，执行 qcc init 后启用。'
WHERE name = '企查查 CLI';

