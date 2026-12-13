-- v112：项目文档目录（参考企业微信微盘的项目目录）。“项目文档”和“上传文档”合并成一个按文件夹管理的区，
-- 每个项目自动建 13 个默认目录（01.需求管理 … AD.会议管理），子文件夹可再建下一级、可上传文件。
CREATE TABLE IF NOT EXISTS project_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES project_folders(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  sort integer NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS project_folders_uniq_name
  ON project_folders (project_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);
CREATE INDEX IF NOT EXISTS project_folders_project ON project_folders (project_id, parent_id);
COMMENT ON TABLE project_folders IS '项目文档目录：默认 13 个一级目录 + 用户自建子目录';

ALTER TABLE project_resources ADD COLUMN IF NOT EXISTS folder_id uuid REFERENCES project_folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS project_resources_folder ON project_resources (folder_id);
