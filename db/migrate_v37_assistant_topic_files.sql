BEGIN;

-- 对话文档夹：文件必须归属某个话题；删除话题时文件记录随话题级联删除。
ALTER TABLE assistant_files ALTER COLUMN topic_id SET NOT NULL;
ALTER TABLE assistant_files DROP CONSTRAINT IF EXISTS assistant_files_topic_id_fkey;
ALTER TABLE assistant_files ADD CONSTRAINT assistant_files_topic_id_fkey
  FOREIGN KEY (topic_id) REFERENCES assistant_topics(id) ON DELETE CASCADE;

COMMIT;
