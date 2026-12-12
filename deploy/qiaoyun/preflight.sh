#!/usr/bin/env bash
# 只读预检：确认与投资云共存的条件，不做任何修改。
set -u
ok() { echo "  [OK] $*"; }; warn() { echo "  [!!] $*"; FAIL=1; }
FAIL=0
echo "== 资源"
free -m | sed -n '1,3p'
df -h / | tail -1
nproc
echo "== 投资云现状（只看不动）"
pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{for(const p of JSON.parse(s))console.log("  pm2:",p.name,p.pm2_env.status,Math.round((p.monit.memory||0)/1048576)+"MB")}catch{console.log("  pm2 不可用")}})'
curl -s -o /dev/null -w "  aivestor 3001 health: %{http_code}\n" http://127.0.0.1:3001/api/health
echo "== 端口 3002"
if ss -ltn | grep -q ':3002 '; then warn "3002 已被占用"; else ok "3002 空闲"; fi
echo "== 目录"
[ -e /opt/qiaoyun ] && echo "  /opt/qiaoyun 已存在（升级场景）" || ok "/opt/qiaoyun 不存在"
echo "== Node / PostgreSQL / Nginx / certbot"
node -v; psql --version 2>/dev/null; nginx -v 2>&1; certbot --version 2>&1 | head -1
sudo -u postgres psql -tAc "SELECT 'qiaoyun 库已存在' FROM pg_database WHERE datname='qiaoyun'" 2>/dev/null || echo "  (无法以 postgres 本地身份查询，install.sh 将使用 /root/.aivestor-dbpass)"
nginx -t 2>&1 | tail -1
ls /etc/nginx/sites-enabled/
echo "== DNS"
getent hosts data.fdtennis.cn || warn "data.fdtennis.cn 尚未解析"
echo "== 公网 IP"; curl -s --max-time 5 https://api.ipify.org; echo
[ "$FAIL" = 0 ] && echo "预检通过" || echo "预检有告警，见 [!!]"
