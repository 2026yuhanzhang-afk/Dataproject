-- v31：智能体归属与系统默认标记
ALTER TABLE ai_agents ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false;

-- 平台内置、由系统负责运行的智能体，禁止删除，也不能加入项目协同
UPDATE ai_agents SET is_system = true
WHERE name IN (
  '个人助理',
  '审批助手',
  '归档助手',
  '投研助手',
  '行政人事助手',
  '知识库管理员',
  '前沿追踪Agent',
  '科学家画像Agent'
)
AND is_system = false;
