-- 技能完整内容（开源 Agent Skill 目录格式）
ALTER TABLE ai_skills
  ADD COLUMN IF NOT EXISTS entry_file text NOT NULL DEFAULT 'SKILL.md',
  ADD COLUMN IF NOT EXISTS content_md text,
  ADD COLUMN IF NOT EXISTS skill_files jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN ai_skills.entry_file IS '入口文件，默认 SKILL.md';
COMMENT ON COLUMN ai_skills.content_md IS 'SKILL.md 完整 Markdown（可含 YAML frontmatter）';
COMMENT ON COLUMN ai_skills.skill_files IS '附件文件：[{path,kind,language,content}]';
