-- v73 消息中心：真人一对一对话 + 系统通知
BEGIN;

CREATE TABLE IF NOT EXISTS oa_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid REFERENCES oa_users(id) ON DELETE SET NULL,
  recipient_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'system')),
  body text NOT NULL,
  link_type text,
  link_id text,
  link_title text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_oa_chat_messages_recipient
  ON oa_chat_messages (recipient_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_oa_chat_messages_sender
  ON oa_chat_messages (sender_id, created_at DESC);

-- 每个活跃账号初始化一条系统通知，保证「系统通知」会话始终可见。
INSERT INTO oa_chat_messages (recipient_id, kind, body)
SELECT u.id, 'system',
  '欢迎使用消息中心。审批分享会出现在与同事的对话中，点击消息里的审批卡片即可直接查看详情；系统自动提醒会集中显示在这里。'
FROM oa_users u
WHERE u.status = 'active'
  AND NOT EXISTS (
    SELECT 1 FROM oa_chat_messages m
    WHERE m.recipient_id = u.id AND m.kind = 'system'
  );

COMMIT;
