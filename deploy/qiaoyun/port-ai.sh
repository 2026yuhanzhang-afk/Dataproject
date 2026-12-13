#!/usr/bin/env bash
# 把同机投资云已调通的「基模 + Harness」移植到乔天平台（只读投资云，不改投资云任何文件、进程、数据库）。
# 用法（root）：bash /opt/qiaoyun/deploy/qiaoyun/port-ai.sh
# 可用环境变量覆盖：SRC_APP（默认 /opt/aivestor）、SRC_DATABASE_URL、SRC_OA_TOOL_SECRET、SRC_DSH_HOME（默认 /opt/dsh-home）
set -euo pipefail
APP=${APP:-/opt/qiaoyun}
PORT=${PORT:-3002}
SRC_APP=${SRC_APP:-/opt/aivestor}
SRC_DSH_HOME=${SRC_DSH_HOME:-/opt/dsh-home}
QY_DSH_HOME=${QY_DSH_HOME:-/opt/dsh-home-qiaoyun}
QY_DSH_PORT=${QY_DSH_PORT:-3082}

envval() { # envval KEY FILE —— 只读取，不回显
  [ -f "$2" ] || return 0
  { grep -E "^[[:space:]]*$1[[:space:]]*=" "$2" || true; } | tail -1 | sed -E 's/^[^=]+=[[:space:]]*//; s/^["'"'"']//; s/["'"'"'][[:space:]]*$//' || true
}

echo "== 1. 本系统配置（.env 只追加缺失项）"
ENVF="$APP/.env"
add_env() { grep -qE "^[[:space:]]*$1=" "$ENVF" || { echo "$1=$2" >> "$ENVF"; echo "  追加 $1"; }; }
add_env AIVESTOR_TOKEN_FILE "$APP/data/dsh-token"
add_env AIVESTOR_BASE_URL "http://127.0.0.1:${PORT}"
add_env OA_TOOL_SECRET "$(openssl rand -hex 32)"
chmod 600 "$ENVF"
mkdir -p "$APP/data"

echo "== 2. 读取投资云配置（只读）"
SRC_DATABASE_URL=${SRC_DATABASE_URL:-$(envval DATABASE_URL "$SRC_APP/.env")}
if [ -z "$SRC_DATABASE_URL" ] && [ -f /root/.aivestor-dbpass ]; then
  P=$(node -e 'process.stdout.write(encodeURIComponent(require("fs").readFileSync("/root/.aivestor-dbpass","utf8").trim()))')
  SRC_DATABASE_URL="postgres://postgres:${P}@127.0.0.1:5432/oa"
fi
[ -n "$SRC_DATABASE_URL" ] || { echo "!! 找不到投资云数据库连接，已中止"; exit 1; }
SRC_OA_TOOL_SECRET=${SRC_OA_TOOL_SECRET:-$(envval OA_TOOL_SECRET "$SRC_APP/.env")}
echo "  投资云 OA_TOOL_SECRET：$([ -n "$SRC_OA_TOOL_SECRET" ] && echo 已从 .env 读取 || echo 未设置，按默认密钥解密)"

echo "== 3. 独立的 DSH_HOME（从投资云复制一份，只改副本）"
if [ -d "$SRC_DSH_HOME" ] && [ ! -d "$QY_DSH_HOME" ]; then
  cp -a "$SRC_DSH_HOME" "$QY_DSH_HOME"
  # 副本里的会话、日志、令牌不带过来
  rm -rf "$QY_DSH_HOME"/sessions "$QY_DSH_HOME"/logs "$QY_DSH_HOME"/aivestor-token 2>/dev/null || true
  grep -rlE "/opt/aivestor|127\.0\.0\.1:3001|localhost:3001" "$QY_DSH_HOME" --include='*.yml' --include='*.yaml' --include='*.json' 2>/dev/null \
    | while read -r f; do sed -i "s#/opt/aivestor-src#/opt/qiaoyun-src#g; s#/opt/aivestor#${APP}#g; s#127\.0\.0\.1:3001#127.0.0.1:${PORT}#g; s#localhost:3001#localhost:${PORT}#g" "$f"; echo "  改写 $f"; done
  echo "  已创建 $QY_DSH_HOME"
else
  echo "  $QY_DSH_HOME 已存在或源目录缺失，跳过复制"
fi

echo "== 4. 移植基模与 Harness（源库只读事务）"
cd "$APP"
SRC_DATABASE_URL="$SRC_DATABASE_URL" SRC_OA_TOOL_SECRET="$SRC_OA_TOOL_SECRET" \
  QY_WORKDIR="$APP" QY_DSH_HOME="$QY_DSH_HOME" QY_DSH_PORT="$QY_DSH_PORT" node scripts/port-ai-config.mjs

echo "== 5. 重载乔天平台"
pm2 reload qiaoyun --update-env >/dev/null
for i in $(seq 1 30); do curl -sf "http://127.0.0.1:${PORT}/api/health" >/dev/null && break; sleep 1; done
curl -s -o /dev/null -w "  qiaoyun health: %{http_code}\n" "http://127.0.0.1:${PORT}/api/health"

echo "== 6. Agent 冒烟（真实调用一次）"
node scripts/qy-ai-smoke.mjs || true

echo "== 7. 投资云自检"
curl -s -o /dev/null -w "  aivestor 3001: %{http_code}\n" http://127.0.0.1:3001/api/health
