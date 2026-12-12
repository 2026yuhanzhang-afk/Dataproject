#!/bin/sh
# 投行 AI 投资云 · B/S 版备份回滚脚本（对应 Windows 版 restore-backup.ps1）
# 由 lib/system-backup.js 以子进程方式调用，参数：
#   --backup-path <备份目录> --app-root <应用根> --server-pid <Node 进程号>
#   --pg-restore <pg_restore 路径> --db-url <连接串> --log-file <日志文件>
set -u

BACKUP_PATH=""
APP_ROOT=""
SERVER_PID=""
PG_RESTORE="pg_restore"
DB_URL=""
LOG_FILE=""

while [ $# -gt 0 ]; do
  case "$1" in
    --backup-path) BACKUP_PATH="${2:-}"; shift 2 ;;
    --app-root)    APP_ROOT="${2:-}";    shift 2 ;;
    --server-pid)  SERVER_PID="${2:-}";  shift 2 ;;
    --pg-restore)  PG_RESTORE="${2:-}";  shift 2 ;;
    --db-url)      DB_URL="${2:-}";      shift 2 ;;
    --log-file)    LOG_FILE="${2:-}";    shift 2 ;;
    *) shift ;;
  esac
done

if [ -n "$LOG_FILE" ]; then
  mkdir -p "$(dirname "$LOG_FILE")"
  exec >>"$LOG_FILE" 2>&1
fi

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

fail() {
  log "回滚失败：$*"
  if [ -n "$SERVER_PID" ]; then
    kill -CONT "$SERVER_PID" 2>/dev/null || true
  fi
  exit 1
}

log "开始回滚：backup=$BACKUP_PATH"

[ -n "$BACKUP_PATH" ] || fail "缺少 --backup-path"
[ -n "$APP_ROOT" ] || fail "缺少 --app-root"
[ -n "$DB_URL" ] || fail "缺少 --db-url"
[ -f "$BACKUP_PATH/db.dump" ] || fail "备份包缺少 db.dump"

# 1. 断开其它数据库连接，避免 pg_restore 被占用阻塞
psql "$DB_URL" -tAc "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()" >/dev/null 2>&1 || true

# 2. 冻结应用进程，回滚期间不接受写入
if [ -n "$SERVER_PID" ] && kill -STOP "$SERVER_PID" 2>/dev/null; then
  log "已挂起应用进程 $SERVER_PID"
else
  log "未能挂起应用进程，继续回滚"
fi

# 3. 恢复数据库
log "恢复数据库 ..."
"$PG_RESTORE" --clean --if-exists --no-owner --no-privileges --dbname="$DB_URL" "$BACKUP_PATH/db.dump" || fail "pg_restore 执行失败"

# 4. 恢复文件（uploads / data / logs）
if [ -f "$BACKUP_PATH/files.tar.gz" ]; then
  log "恢复文件包 ..."
  tar -xzf "$BACKUP_PATH/files.tar.gz" -C "$APP_ROOT" || fail "解包失败"
fi

log "回滚完成，重启应用进程"

# 5. 结束应用进程 → 由容器 restart 策略拉起新进程
if [ -n "$SERVER_PID" ]; then
  kill -TERM "$SERVER_PID" 2>/dev/null || true
  sleep 2
  kill -KILL "$SERVER_PID" 2>/dev/null || true
fi
exit 0
