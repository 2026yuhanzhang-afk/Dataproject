#!/usr/bin/env bash
# 投行 AI 投资云 · Linux 服务器安装 DeepSeek Harness（dsh）运行时
# 用法：sudo bash scripts/setup-harness-linux.sh
# 作用：装 Node 24 + @deepseek-ai/dsh，创建 DSH_HOME 与 aivestor / aivestor-headless 两个 profile。
set -euo pipefail

NODE_VERSION="${NODE_VERSION:-v24.11.1}"
NODE_DIR="${NODE_DIR:-/opt/node24}"
DSH_HOME_DIR="${DSH_HOME_DIR:-/opt/dsh-home}"
DSH_VERSION="${DSH_VERSION:-0.2.2-rc.5}"
NODE_MIRROR="${NODE_MIRROR:-https://registry.npmmirror.com/-/binary/node}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"

echo "== 1/4 Node 24 =="
if [ ! -x "$NODE_DIR/bin/node" ]; then
  tmp=$(mktemp -d)
  curl -fsSL --retry 3 -o "$tmp/node.tar.xz" "$NODE_MIRROR/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz"
  mkdir -p "$NODE_DIR"
  tar -xJf "$tmp/node.tar.xz" -C "$NODE_DIR" --strip-components=1
  rm -rf "$tmp"
fi
export PATH="$NODE_DIR/bin:$PATH"
node -v
npm -v

echo "== 2/4 dsh =="
if [ ! -f "$NODE_DIR/lib/node_modules/@deepseek-ai/dsh/lib/bin.js" ]; then
  npm install -g "@deepseek-ai/dsh@$DSH_VERSION" --registry="$NPM_REGISTRY" --no-audit --no-fund
fi
dsh --version

echo "== 3/4 DSH_HOME 与 profile =="
export DSH_HOME="$DSH_HOME_DIR"
mkdir -p "$DSH_HOME/profiles"
# 首次运行会从内置模板初始化 headless / web 两个 profile
[ -d "$DSH_HOME/profiles/headless" ] || dsh --profile headless --help >/dev/null 2>&1 || true
[ -d "$DSH_HOME/profiles/web" ] || dsh --profile web --help >/dev/null 2>&1 || true

# aivestor：OA 里「启动」DSH Web 用的 profile（web 应用）
if [ ! -d "$DSH_HOME/profiles/aivestor" ]; then
  cp -r "$DSH_HOME/profiles/web" "$DSH_HOME/profiles/aivestor"
  node -e '
    const fs=require("fs");const p=process.argv[1];
    const d=JSON.parse(fs.readFileSync(p,"utf8"));d.name="dsh-profile-aivestor";
    fs.writeFileSync(p,JSON.stringify(d,null,2));' "$DSH_HOME/profiles/aivestor/package.json"
fi

# aivestor-headless：Agent 单轮执行用的 profile（headless 应用）
if [ ! -d "$DSH_HOME/profiles/aivestor-headless" ]; then
  cp -r "$DSH_HOME/profiles/headless" "$DSH_HOME/profiles/aivestor-headless"
  node -e '
    const fs=require("fs");const p=process.argv[1];
    const d=JSON.parse(fs.readFileSync(p,"utf8"));d.name="dsh-profile-aivestor-headless";
    fs.writeFileSync(p,JSON.stringify(d,null,2));' "$DSH_HOME/profiles/aivestor-headless/package.json"
fi
ls "$DSH_HOME/profiles"

echo "== 4/4 自检 =="
cd "$(dirname "$0")/.."
echo "工作区：$(pwd)"
echo "运行：DSH_HOME=$DSH_HOME $NODE_DIR/bin/dsh --profile aivestor-headless --patch <patch> \"提示词\""
echo "下一步：在 OA「智能 → Harness」新建连接，字段如下"
cat <<CONF
  Harness        DeepSeek Harness
  传输方式        Local CLI
  使用模型        deepseek-v4-flash
  Node            $NODE_DIR/bin/node
  运行时          $NODE_DIR/lib/node_modules/@deepseek-ai/dsh/lib/bin.js
  工作区          $(pwd)
  Profile         aivestor
  DSH_HOME        $DSH_HOME
  技能            $(pwd)/.dsh/skills/aivestor-oa/SKILL.md
CONF

echo "注意：不要在项目 .env 里写 DSH_* 变量（dsh 启动时会报错），只放在 PM2 / systemd 环境或数据库连接配置里。"
