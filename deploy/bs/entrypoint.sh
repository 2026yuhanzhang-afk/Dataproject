#!/bin/sh
# B/S 服务端启动脚本：等数据库就绪 → 首启建库 → 启动 Node
set -eu

: "${DATABASE_URL:?必须设置 DATABASE_URL，例如 postgres://postgres:pass@db:5432/oa}"

echo "[entrypoint] 等待 PostgreSQL 就绪 ..."
i=0
until pg_isready -q -d "${DATABASE_URL}"; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    echo "[entrypoint] 数据库 60 次探测未就绪，退出" >&2
    exit 1
  fi
  sleep 2
done
echo "[entrypoint] 数据库已就绪"

# 用 oa_users 是否存在判断是否首次启动，避免重复导入
need_init="$(psql "${DATABASE_URL}" -tAc "SELECT to_regclass('public.oa_users') IS NULL" 2>/dev/null || echo t)"
if [ "$need_init" = "t" ]; then
  echo "[entrypoint] 首次启动：导入 db/schema-clean.sql ..."
  psql "${DATABASE_URL}" -v ON_ERROR_STOP=1 -q -f /app/db/schema-clean.sql
  echo "[entrypoint] 建库完成：初始账号 admin / 123456，登录后请立即改密"
else
  echo "[entrypoint] 数据库结构已存在，跳过初始化"
fi

mkdir -p /app/data /app/uploads /app/backups /app/logs

echo "[entrypoint] 启动服务：$*"
exec "$@"
