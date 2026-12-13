-- v114：团队知识库按目录管理。一级目录 = 知识库（卡片展示），下面可无限级建子文件夹、上传文件。
-- 默认 7 个库：01 交付方法论 … 05 复盘经验库、数据治理、知识中转站；已有知识文档由应用按规则归入（未命中的进知识中转站）。
CREATE TABLE IF NOT EXISTS kb_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES kb_folders(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  icon text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  sort integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kb_folders_uniq_name
  ON kb_folders (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);
CREATE INDEX IF NOT EXISTS kb_folders_parent ON kb_folders (parent_id);
COMMENT ON TABLE kb_folders IS '团队知识库目录：parent_id 为空的是一级知识库（卡片），其余为子文件夹';

ALTER TABLE kb_entries ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES kb_folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS kb_entries_folder ON kb_entries (folder_id);

INSERT INTO kb_folders (name, icon, color, description, sort, is_default) VALUES
  ('01 交付方法论', 'method', 'green', '交付阶段规范、方法论、培训材料', 1, true),
  ('02 标准模板库', 'template', 'violet', '启动会、需求、设计、验收、运维等标准模板', 2, true),
  ('03 业务线资产库', 'asset', 'blue', '各业务线可复用的产品、指南、模型与接口资产', 3, true),
  ('04 典型案例库', 'case', 'amber', '典型项目案例、行业方案与演示', 4, true),
  ('05 复盘经验库', 'review', 'orange', '项目复盘、经验总结、工具使用手册', 5, true),
  ('数据治理', 'dg', 'sky', '数据治理体系、标准、质量、安全、元数据', 6, true),
  ('知识中转站', 'inbox', 'purple', '暂未归类的知识，整理后移入对应知识库', 7, true)
ON CONFLICT DO NOTHING;

-- 基线自带的投资云“公共知识库使用说明”示例文档不再需要（应用也不再自动生成）
DELETE FROM kb_entries WHERE title = '公共知识库使用说明' AND owner_name = '系统';
