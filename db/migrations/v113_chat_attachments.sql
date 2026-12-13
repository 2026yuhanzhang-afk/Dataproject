-- v113：项目协同聊天附件。输入框上传的文件作为消息附件发到对话里（不再直接进项目文档），
-- Agent 回复时解析附件文字（PDF/Word/Excel/PPT/文本）并针对内容作答；需要归档时可从消息里“存入项目文档”。
ALTER TABLE project_collab_messages ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN project_collab_messages.attachments IS '聊天附件 [{file_name, file_url, file_size}]';
