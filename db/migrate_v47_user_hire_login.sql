-- v47：账号入职日期与最近登录 IP/城市
ALTER TABLE oa_users ADD COLUMN IF NOT EXISTS hire_date date;
ALTER TABLE oa_users ADD COLUMN IF NOT EXISTS last_login_ip text;
ALTER TABLE oa_users ADD COLUMN IF NOT EXISTS last_login_city text;

-- 老账号以注册日期作为入职日期初始值，后续可在账号详情中修改
UPDATE oa_users SET hire_date = created_at::date WHERE hire_date IS NULL;

-- 尽量回填最近一次会话 IP；当前部署以公司所在地上海作为内网/本机城市
UPDATE oa_users u
SET last_login_ip = COALESCE(u.last_login_ip, s.ip),
    last_login_city = COALESCE(NULLIF(u.last_login_city, ''), '上海')
FROM (
  SELECT DISTINCT ON (user_id) user_id, ip
  FROM oa_sessions
  WHERE ip IS NOT NULL AND ip <> ''
  ORDER BY user_id, expires_at DESC
) s
WHERE s.user_id = u.id
  AND u.last_login_ip IS NULL;
