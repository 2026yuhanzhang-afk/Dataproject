#!/usr/bin/env bash
# 乔云业务系统每日备份：qiaoyun 库 + 上传附件，保留 14 天。不涉及投资云的 oa 库。
set -euo pipefail
DIR=/var/backups/qiaoyun
mkdir -p "$DIR"
TS=$(date +%Y%m%d-%H%M%S)
PGPASSWORD=$(cat /root/.qiaoyun-dbpass) pg_dump -h 127.0.0.1 -U qiaoyun -d qiaoyun -Fc -f "$DIR/qiaoyun-$TS.dump"
tar -czf "$DIR/uploads-$TS.tgz" -C /opt/qiaoyun uploads 2>/dev/null || true
find "$DIR" -type f -mtime +14 -delete
echo "$TS ok"
