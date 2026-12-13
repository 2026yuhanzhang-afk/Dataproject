#!/usr/bin/env bash
# 与投资云同机安装/升级乔云业务系统。幂等；任何一步失败立即停止。
# 绝不修改：/opt/aivestor*、PM2 进程 aivestor、库 oa、sites-available/aivestor。
set -euo pipefail
APP=/opt/qiaoyun
SRC=/opt/qiaoyun-src
REPO=${QY_REPO:-https://github.com/2026yuhanzhang-afk/Dataproject.git}
PORT=3002
DOMAIN=${QY_DOMAIN:-data.fdtennis.cn}
NPM_REGISTRY=${QY_NPM_REGISTRY:-https://registry.npmmirror.com}
PASSFILE=/root/.qiaoyun-dbpass

[ "$(id -u)" = 0 ] || { echo "需要 root"; exit 1; }
case "$APP$SRC" in *aivestor*) echo "目录配置错误"; exit 1;; esac

psql_su() { # 以超级用户执行 SQL（优先 peer 认证，不行再用投资云已有的口令文件，只读取不改动）
  if sudo -u postgres psql -v ON_ERROR_STOP=1 -tAc "SELECT 1" >/dev/null 2>&1; then
    sudo -u postgres psql -v ON_ERROR_STOP=1 -tAc "$1"
  else
    PGPASSWORD=$(cat /root/.aivestor-dbpass) psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -tAc "$1"
  fi
}

echo "== 1. 代码"
if [ -d "$SRC/.git" ]; then
  ok=0
  for i in 1 2 3 4; do
    if git -C "$SRC" fetch --depth 50 origin main; then ok=1; break; fi
    echo "  拉取失败，$((i * 5)) 秒后重试"; sleep $((i * 5))
  done
  [ "$ok" = 1 ] || { echo "!! 无法从 GitHub 拉取最新代码，已中止（线上保持原版本）"; exit 1; }
  git -C "$SRC" checkout -q main && git -C "$SRC" reset -q --hard origin/main
else git clone --depth 50 "$REPO" "$SRC" || { echo "!! 克隆失败，已中止"; exit 1; }; fi
mkdir -p "$APP"
rsync -a --delete \
  --exclude node_modules/ --exclude data/ --exclude uploads/ --exclude backups/ --exclude logs/ \
  --exclude .env --exclude .git/ "$SRC"/ "$APP"/
echo "  版本 $(git -C "$SRC" rev-parse --short HEAD)"

echo "== 2. 依赖"
cd "$APP" && npm ci --omit=dev --no-audit --no-fund --registry="$NPM_REGISTRY"

echo "== 3. 数据库（独立角色 + 独立库）"
if [ ! -s "$PASSFILE" ]; then umask 077; openssl rand -hex 18 > "$PASSFILE"; fi
DBPASS=$(cat "$PASSFILE")
if [ -z "$(psql_su "SELECT 1 FROM pg_roles WHERE rolname='qiaoyun'")" ]; then
  psql_su "CREATE ROLE qiaoyun LOGIN PASSWORD '$DBPASS' NOSUPERUSER NOCREATEDB NOCREATEROLE"
fi
if [ -z "$(psql_su "SELECT 1 FROM pg_database WHERE datname='qiaoyun'")" ]; then
  psql_su "CREATE DATABASE qiaoyun OWNER qiaoyun"
fi
# pgcrypto/gen_random_uuid 在 PG13+ 内置，无需扩展

echo "== 4. 配置"
if [ ! -f "$APP/.env" ]; then
  umask 077
  cat > "$APP/.env" <<ENV
DATABASE_URL=postgres://qiaoyun:${DBPASS}@127.0.0.1:5432/qiaoyun
PORT=${PORT}
BIND=127.0.0.1
NODE_ENV=production
TRUST_PROXY=1
SESSION_DAYS=30
AIVESTOR_EDITION=qiaoyun
PUBLIC_BASE_URL=https://${DOMAIN}
AIVESTOR_BASE_URL=http://127.0.0.1:${PORT}
AIVESTOR_SRC_DIR=${SRC}
AIVESTOR_APP_DIR=${APP}
AIVESTOR_PM2_NAME=qiaoyun
AIVESTOR_DSH_CONCURRENCY=1
AIVESTOR_NIGHTLY_TOKEN=$(openssl rand -hex 24)
ENV
fi
chmod 600 "$APP/.env"
mkdir -p "$APP/data" "$APP/uploads" "$APP/logs"

echo "== 5. 迁移"
cd "$APP" && node scripts/db-migrate.mjs init

echo "== 6. 进程"
if pm2 describe qiaoyun >/dev/null 2>&1; then
  pm2 reload qiaoyun --update-env
else
  pm2 start "$APP/server.js" --name qiaoyun --cwd "$APP" \
    --node-args="--max-old-space-size=512" --max-memory-restart 700M \
    --output "$APP/logs/pm2-out.log" --error "$APP/logs/pm2-error.log" --time
fi
pm2 save >/dev/null
for i in $(seq 1 30); do curl -sf "http://127.0.0.1:${PORT}/api/health" >/dev/null && break; sleep 1; done
curl -sf "http://127.0.0.1:${PORT}/api/health" && echo

echo "== 7. Nginx 站点（只新增 qiaoyun 文件）"
SITE=/etc/nginx/sites-available/qiaoyun
if [ ! -f "$SITE" ]; then
  sed "s/__DOMAIN__/${DOMAIN}/g; s/__PORT__/${PORT}/g" "$APP/deploy/qiaoyun/nginx.conf" > "$SITE"
  ln -sf "$SITE" /etc/nginx/sites-enabled/qiaoyun
  if nginx -t; then systemctl reload nginx; else
    echo "nginx -t 失败，撤销新站点，不重载"; rm -f /etc/nginx/sites-enabled/qiaoyun "$SITE"; exit 1; fi
fi

echo "== 8. 备份任务"
install -m 700 "$APP/deploy/qiaoyun/backup.sh" /usr/local/bin/qiaoyun-backup.sh
CRON="40 3 * * * /usr/local/bin/qiaoyun-backup.sh >> /var/log/qiaoyun-backup.log 2>&1"
( crontab -l 2>/dev/null | grep -v qiaoyun-backup; echo "$CRON" ) | crontab -

echo "== 9. 投资云自检"
curl -s -o /dev/null -w "aivestor 3001 health: %{http_code}\n" http://127.0.0.1:3001/api/health
pm2 list
echo "完成。证书：certbot --nginx -d ${DOMAIN}"
