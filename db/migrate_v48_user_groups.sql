-- v48: 用户组与按用户组免打卡
CREATE TABLE IF NOT EXISTS user_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_group_members (
  group_id uuid NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES oa_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_group_members_user ON user_group_members(user_id);

-- 被设为免打卡的用户组；组内活跃账号自动免打卡
CREATE TABLE IF NOT EXISTS attendance_exempt_groups (
  group_id uuid PRIMARY KEY REFERENCES user_groups(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 账号停用后自动移出所有用户组
CREATE OR REPLACE FUNCTION remove_user_from_groups_on_disable()
RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'active' AND OLD.status = 'active' THEN
    DELETE FROM user_group_members WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_remove_user_from_groups_on_disable ON oa_users;
CREATE TRIGGER trg_remove_user_from_groups_on_disable
AFTER UPDATE OF status ON oa_users
FOR EACH ROW
EXECUTE FUNCTION remove_user_from_groups_on_disable();

-- 兼容旧数据：原按人配置的免打卡人员自动收进一个用户组
DO $$
DECLARE
  gid uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM attendance_exempt_users e
    JOIN oa_users u ON u.id = e.user_id
    WHERE u.status = 'active'
  ) THEN
    SELECT id INTO gid FROM user_groups WHERE name = '原免打卡人员';
    IF gid IS NULL THEN
      INSERT INTO user_groups (name, notes)
      VALUES ('原免打卡人员', '由原免打卡人员自动迁移，可改名或删除')
      RETURNING id INTO gid;
    END IF;
    INSERT INTO user_group_members (group_id, user_id)
    SELECT gid, e.user_id
    FROM attendance_exempt_users e
    JOIN oa_users u ON u.id = e.user_id
    WHERE u.status = 'active'
    ON CONFLICT DO NOTHING;
    INSERT INTO attendance_exempt_groups (group_id)
    VALUES (gid)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
