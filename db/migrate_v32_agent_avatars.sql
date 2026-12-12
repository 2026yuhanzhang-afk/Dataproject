-- v32: Agent 头像
-- 所有已有 Agent 使用卡通动物头像；新 Agent 默认使用个人助理头像，可在 Agent 管理界面上传替换。
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';
ALTER TABLE project_agents ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';
ALTER TABLE fund_collab_agents ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';
ALTER TABLE ops_agents ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT '';

UPDATE ai_agents SET avatar = CASE name
  WHEN '个人助理' THEN '/uploads/avatars/agent-personal.jpg'
  WHEN '审批助手' THEN '/uploads/avatars/agent-approval.jpg'
  WHEN '归档助手' THEN '/uploads/avatars/agent-archive.jpg'
  WHEN '投研助手' THEN '/uploads/avatars/agent-research-ai.jpg'
  WHEN '行政人事助手' THEN '/uploads/avatars/agent-hr.jpg'
  WHEN '知识库管理员' THEN '/uploads/avatars/agent-kb.jpg'
  WHEN '前沿追踪Agent' THEN '/uploads/avatars/agent-frontier.jpg'
  WHEN '科学家画像Agent' THEN '/uploads/avatars/agent-scientist.jpg'
  ELSE avatar
END
WHERE name IN ('个人助理','审批助手','归档助手','投研助手','行政人事助手','知识库管理员','前沿追踪Agent','科学家画像Agent');

UPDATE project_agents SET avatar = CASE agent_key
  WHEN 'research' THEN '/uploads/avatars/agent-research.jpg'
  WHEN 'legal' THEN '/uploads/avatars/agent-legal.jpg'
  WHEN 'finance' THEN '/uploads/avatars/agent-finance.jpg'
  WHEN 'kb' THEN '/uploads/avatars/agent-kb.jpg'
  ELSE avatar
END
WHERE agent_key IN ('research','legal','finance','kb');

UPDATE fund_collab_agents SET avatar = CASE agent_key
  WHEN 'research' THEN '/uploads/avatars/agent-research.jpg'
  WHEN 'legal' THEN '/uploads/avatars/agent-legal.jpg'
  WHEN 'finance' THEN '/uploads/avatars/agent-finance.jpg'
  WHEN 'kb' THEN '/uploads/avatars/agent-kb.jpg'
  ELSE avatar
END
WHERE agent_key IN ('research','legal','finance','kb');

UPDATE ops_agents SET avatar = CASE agent_key
  WHEN 'ops' THEN '/uploads/avatars/agent-ops.jpg'
  WHEN 'legal' THEN '/uploads/avatars/agent-legal.jpg'
  WHEN 'finance' THEN '/uploads/avatars/agent-finance.jpg'
  WHEN 'kb' THEN '/uploads/avatars/agent-kb.jpg'
  ELSE avatar
END
WHERE agent_key IN ('ops','legal','finance','kb');
