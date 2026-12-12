# 投行 AI 投资云 · B/S 版改造与部署手册 v1.0

> 目标形态：Linux 服务器 + Docker Compose（Node + PostgreSQL 16 + Nginx），用户全部用浏览器访问，不再分发任何 Windows 客户端。
> 本手册对应当前代码库（`server.js` + `lib/` + `public/`），改造采用「叠加式」补丁：Windows 便携版原有能力全部保留，行为不变。

---

## 1. 改造结论

这套系统**本身就是 B/S 架构**，只是被 Windows 外壳包住了：`server.js` 是 Express 单体，监听 `0.0.0.0:3000`，`public/` 是无需构建的原生 JS 单页应用（29 个 JS + 26 个 CSS）。三个 `.exe` 是 C# WinForms + WebView2 的浏览器外壳，`AivestorServer.exe` 只是「初始化数据库 + 拉起 node.exe」的启动器。

因此改造范围是**去外壳 + 换运行时 + 平台兼容**，业务代码（约 8,900 行入口 + 17,000 行模块 + 20,500 行前端）零重写。

## 2. 已完成的代码改动

| 文件 | 改动 | 目的 |
|---|---|---|
| `server.js` | 新增 `killProcessTree()`，替换两处 `taskkill /PID /T /F` | Linux 用进程组信号杀 DSH/CLI 子进程树 |
| `server.js` | `cors` 支持 `CORS_ORIGINS` 白名单；新增 `trust proxy` | 反代后取真实 IP，跨域可控 |
| `lib/system-backup.js` | `pg_dump`/`pg_restore` 按 `PGBIN` → `.toolchain` → 系统路径解析；`logs` 目录预建；回滚分支 Windows 走 PowerShell、Linux 走 `sh scripts/restore-backup.sh` | 系统备份/回滚功能在 Linux 可用 |
| `lib/harness.js` | Node 与 DSH 运行时默认路径改为 `DSH_NODE` / `DSH_RUNTIME` 环境变量，Windows 仍回落 `D:\program\...` | DeepSeek Harness 在 Linux 可启动 |
| `lib/ctrip.js` | 携程临时目录默认 `os.tmpdir()` | 去掉 `D:\program\temp` 硬编码 |
| 新增 `scripts/restore-backup.sh` | Linux 版备份回滚脚本 | 替代 `restore-backup.ps1` |

前端**未做任何改动**：会议录音/录屏在本地连接器（`127.0.0.1:17890`）不可达时会自动降级为浏览器下载（`public/calendar-page.js` 已有兜底），其余功能全部走 HTTP 接口。

## 3. 新增部署文件

```text
deploy/bs/
├─ Dockerfile                  镜像：node 24 + pg16 客户端 + python3/pymupdf
├─ docker-compose.yml          db / app / web 三服务
├─ entrypoint.sh               等库 → 首启导入 schema-clean.sql → 启动 Node
├─ nginx.conf                  HTTP 入口（反代、上传 64MB、长连接）
├─ nginx.https.conf.example    HTTPS 入口模板（含 80→443 跳转）
├─ env.example                 环境变量样例
└─ volumes/                    运行期数据（pgdata/data/uploads/backups/logs）
.dockerignore                  构建排除 node.exe / .toolchain / clients 等 Windows 资产
scripts/restore-backup.sh      Linux 回滚脚本
```

## 4. 快速开始

在 Linux 服务器（已装 Docker 与 Compose 插件）上：

```bash
# 1. 把 aivestor-public 目录上传到服务器，例如 /opt/aivestor-public
cd /opt/aivestor-public/deploy/bs

# 2. 准备变量
cp env.example .env
vi .env                 # 至少改掉 POSTGRES_PASSWORD

# 3. 构建并启动（首次会拉镜像 + npm ci，约 3-5 分钟）
docker compose up -d --build

# 4. 看首启日志，确认已导入 116 张表
docker compose logs -f app
```

看到 `[entrypoint] 建库完成` 与 `OA server listening on 3000` 后，浏览器访问：

```text
http://服务器IP/          初始账号 admin / 123456（登录后立即改密）
```

健康检查：

```bash
curl -s http://服务器IP/api/health
# {"ok":true,"edition":"bs","users":1,...}
```

## 5. 切 HTTPS（必须做）

浏览器在**非 localhost** 下强制要求 HTTPS 才允许打卡定位（geolocation）与会议录音（getUserMedia）。公网/内网域名部署都要切。

```bash
cd /opt/aivestor-public/deploy/bs
mkdir -p certs
cp /path/to/fullchain.pem certs/fullchain.pem
cp /path/to/privkey.pem  certs/privkey.pem
cp nginx.https.conf.example nginx.conf
vi nginx.conf                    # 把 aivestor.example.com 改成真实域名
docker compose restart web
```

## 6. 数据、备份与回滚

| 项目 | 位置（宿主机） |
|---|---|
| 数据库文件 | `deploy/bs/volumes/pgdata` |
| 上传附件 | `deploy/bs/volumes/uploads` |
| 运行数据（知识库/任务/日志） | `deploy/bs/volumes/data` |
| 系统备份包 | `deploy/bs/volumes/backups` |

- **系统内备份**：「系统 → 备份」按周期生成 `backup_*` 包（库 dump + 文件 tar），回滚走 `scripts/restore-backup.sh`。
- **整机冷备**：`docker compose stop && tar -czf aivestor-$(date +%F).tar.gz deploy/bs/volumes && docker compose start`
- **库热备**：`docker compose exec db pg_dump -U postgres -Fc oa > oa-$(date +%F).dump`

## 7. 从 Windows 便携版迁移存量数据

1. Windows 侧：`AivestorServer.exe` 点「停止服务」。
2. Windows 侧导出：`.\.toolchain\pg\pgsql\bin\pg_dump.exe -h 127.0.0.1 -U postgres -Fc -d oa -f oa.dump`
3. 上传 `oa.dump` 与 `uploads/`、`data/知识库/` 到服务器。
4. 服务器侧先让容器空跑一次完成建库，然后清空重建：
   ```bash
   cd /opt/aivestor-public/deploy/bs
   docker compose exec -T db psql -U postgres -c "DROP DATABASE oa;" -c "CREATE DATABASE oa;"
   docker compose exec -T db pg_restore --clean --if-exists --no-owner --no-privileges -U postgres -d oa < oa.dump
   docker compose restart app
   ```
5. 文件按原目录结构放回 `volumes/uploads`、`volumes/data`。

## 8. 已知降级与待办

| 能力 | B/S 下的状态 | 建议 |
|---|---|---|
| 会议录音/录屏落本地盘 | 连接器不可达 → 自动改为浏览器下载 | 如要落服务器：新增上传接口存 `data/recordings` |
| 腾讯会议本地桥（`tmeet.exe` + PowerShell 安装脚本） | Windows 专有，不可用 | 改为云端 API / 或单独一台 Windows 桥机 |
| 外部 CLI 连接（天眼查/企查查/12306 等） | 依赖服务器上装的 CLI 与 Node，可在容器内配置 | 需要哪个就在镜像里装哪个 |
| DeepSeek Harness | 需容器内额外安装 `@deepseek-ai/dsh` 运行时 | 用 `DSH_NODE` / `DSH_RUNTIME` 指向容器内路径 |
| PDF 预览 | 依赖已装的 `python3 + pymupdf`，镜像内已含 | 已解决 |
| 「个人 → 本地路径」面板 | 会提示「连接器未连接」 | 可后续在 B/S 模式下隐藏该卡片 |
| 子路径部署（如 `https://域名/oa/`） | 不支持，前端用绝对路径 `/api/...` | 必须部署在域名根路径 |

## 9. 上线验收清单

- [ ] `curl /api/health` 返回 `ok:true` 且 `users` 数量正确
- [ ] 浏览器能登录，登录后改掉 `admin/123456`
- [ ] 建 2 个普通账号并验证页面/动作权限隔离
- [ ] 上传一个 10MB 附件并预览成功（验证 nginx 64MB 与 20MB 应用限制）
- [ ] 触发一次「系统备份」，能看到 `backup_*` 包；执行一次回滚
- [ ] 手机浏览器访问同一域名，页面布局正常（`mobile.css`）
- [ ] 打卡定位与会议录音在 HTTPS 下能取到权限
- [ ] `docker compose restart` 后数据不丢
- [ ] 配置一个 AI 基模 API Key，跑通一次对话

## 10. 常见问题

**镜像构建失败在 `npm ci`**：`package-lock.json` 与 `package.json` 不一致时改为 `npm install --omit=dev`（Dockerfile 已带兜底）。

**首启没有建表**：`docker compose logs app | grep entrypoint`，确认 `DATABASE_URL` 中的密码与 `db` 服务一致；密码含 `@`、`#` 等字符需 URL 编码。

**反代后 IP 全是容器地址**：`TRUST_PROXY` 已默认开启；若前端还有一层 CDN，把它设为 2。

**上传大文件报 413**：同时调 `nginx.conf` 的 `client_max_body_size` 与 `server.js` 中 multer 的 `fileSize`。

**时间差 8 小时**：三个服务都设置了 `TZ=Asia/Shanghai`，若仍偏差检查宿主机 `/etc/timezone`。

---

## 附录 A：fdtennis.cn 服务器实际部署记录（2026-12-08）

服务器内存仅 1.9G 且已装 Nginx/MySQL/PaddleLabel，故**未采用 Docker**，改为原生部署（与既有站点一致，省掉 Docker 守护进程开销）。

| 项目 | 值 |
|---|---|
| 应用目录 | `/opt/aivestor` |
| 运行时 | 系统 Node.js v20.20.2（代码无 Node 22+ 依赖，无需另装 24） |
| 数据库 | PostgreSQL 16.16，库 `oa`，仅监听 `127.0.0.1:5432` |
| 数据库密码 | `/root/.aivestor-dbpass`（勿放进 `/opt/aivestor`，避免 rsync --delete 覆盖） |
| 进程管理 | PM2 `aivestor`，`--max-old-space-size=384`，`max_memory_restart 520M`，已 `pm2 save` + `systemctl` 开机自启 |
| 监听地址 | `127.0.0.1:3001`（`BIND=127.0.0.1`，公网不可直连，只经 Nginx） |
| Nginx 站点 | `/etc/nginx/sites-available/aivestor` → `server_name aivestor.fdtennis.cn` |
| PDF 预览 | `/opt/aivestor-venv`（python3.12 + PyMuPDF），`.env` 中 `PYTHON=` 指向该解释器 |
| 每日备份 | 03:10 `/usr/local/bin/aivestor-backup.sh` → `/var/backups/aivestor`，保留 14 天 |
| 日志 | `/opt/aivestor/logs/pm2-*.log`，pm2-logrotate 单文件 10M、保留 5 份 |

内存实测：Node 约 85MB、PostgreSQL 约 40MB，整机可用内存仍约 950MB。

### 切换命令

```bash
pm2 restart aivestor --update-env          # 改 .env 后重启
pm2 logs aivestor --lines 50               # 看日志
tail -f /opt/aivestor/logs/pm2-error.log
/usr/local/bin/aivestor-backup.sh          # 手动备份
```

### DNS 与 HTTPS（已完成）

- DNS：`aivestor.fdtennis.cn` A → `101.43.9.49`（DNS 控制台添加，TXT 52 / TTL 600）
- 证书：Let's Encrypt（ECDSA），`certbot --nginx -d aivestor.fdtennis.cn --redirect`，2026-12-08 签发，2027-03-08 到期，`certbot.timer` 每日自动检查续期
- 验收：`https://aivestor.fdtennis.cn` 首页 200、`/api/health` ok、登录 200、HTTP 自动 301 跳 HTTPS

> **为什么不用主域根路径**：`fdtennis.cn` 的 `location /api` 已代理到国机重装 Java 后端（8080），而 AIVestor 全部接口也在 `/api/*` 下，两者会直接冲突；根路径首页也已被占用。故 AIVestor 独占子域，互不干扰。

---

## 附录 B：演示数据（2026-12-08）

用于评审与对外演示的模拟数据，覆盖九域各模块。详见 `演示数据说明.md`。

- 脚本：`scripts/seed-demo.js`（幂等，默认先清空 114 张业务表，保留 admin 与外观/权限设置）
- 账号：13 个，覆盖 9 类角色；演示口令统一 `Demo@2026`，`admin` 保持原强口令不被覆盖
- 规模：公司 20 / 项目 20 / 基金 4 / 投资人 9 / 交易 12 / 审批流 10 / 周报 7 / 知识库文档 14 / 前沿 10 / 科学家 5 / 打卡记录 119
- 写入前备份：`/var/backups/aivestor/pre-demo-20261208-2010.dump`
- 重跑：`ssh ... 'cd /opt/aivestor && node scripts/seed-demo.js'`

---

## 附录 C：DeepSeek Harness（dsh）接入（2026-12-08）

OA 的 Agent 绑定 Harness 时，由服务端以 headless 方式调起 `dsh` 进程执行单轮对话，因此**服务器上必须装 dsh 运行时**（本包默认不含）。

### 已装组件

| 组件 | 路径 / 版本 |
|---|---|
| Node 24 | `/opt/node24`（v24.11.1，dsh 要求 `>=24.9.0`；系统 Node 20 不够） |
| dsh | `/opt/node24/lib/node_modules/@deepseek-ai/dsh`（0.2.2-rc.5，`dsh --version` 可验证） |
| DSH_HOME | `/opt/dsh-home`（与项目目录分离，避免 `rsync --delete` 清除） |
| profile `aivestor` | 复制自 `web` 模板，用于「智能 → Harness → 启动」打开 DSH Web（127.0.0.1:3080） |
| profile `aivestor-headless` | 复制自 `headless` 模板，Agent 单轮执行用（`lib/harness.js` 会优先找 `<profile>-headless`） |
| 一键安装 | `scripts/setup-harness-linux.sh`（可重复执行，幂等） |

### Harness 连接（`ai_harness_connections`）

| 字段 | 值 |
|---|---|
| Harness | DeepSeek Harness |
| 传输方式 | Local CLI |
| 使用模型 | `deepseek-flash`（DeepSeek-V4.1-Flash，1M 上下文）／可选 `deepseek-v4-pro` |
| Node | `/opt/node24/bin/node` |
| 运行时 | `/opt/node24/lib/node_modules/@deepseek-ai/dsh/lib/bin.js` |
| 工作区 | `/opt/aivestor` |
| Profile | `aivestor` |
| DSH_HOME | `/opt/dsh-home` |
| 技能 | `/opt/aivestor/.dsh/skills/aivestor-oa/SKILL.md` |

### 五个必须注意的点

1. **不要在项目 `.env` 里写任何 `DSH_*` 变量**。`dsh` 会加载工作区 `.env`，遇到 `DSH_NODE` / `DSH_HOME` 之类的启动器变量会直接报错退出（`which only the launching environment may set`），只能放在 PM2/systemd 环境或数据库连接字段里。
2. **模型 id 只有两个**：`GET https://api.deepseek.com/models` 实测返回 `deepseek-flash`（DeepSeek-V4.1-Flash）与 `deepseek-v4-pro`。`deepseek-chat` / `deepseek-reasoner` / `deepseek-v4-flash` 都是历史别名，`dshModelOf()` 会统一归一到上面两个，填错会 404。改模型时 `lib/harness.js` 与 `server.js` 两处一起改。
3. **API Key 必须是 `sk-` 开头的完整密钥，不是平台上的 key 名称**。DeepSeek 平台把密钥存在「API keys」列表里，`名称 / Tracking ID / Key` 是三列；列表页 Key 列是掩码（`sk-85f18****80e8`），**完整值只在创建时可见**。把名称（如 `oa`、`aivestor`）填进 OA 的表单会显示「API Key 失败」。Tracking ID 是账号/租户标识，不参与 `Bearer` 鉴权，仅记在连接备注里。写入方式：`node scripts/update-harness-key.mjs <admin密码> <sk-密钥>`（内部走 OA 自己的 PATCH 接口，密文与掩码都由服务端生成）。
4. **dsh 的 shell 会过滤环境变量**：`AIVESTOR_TOKEN` / `AIVESTOR_TOKEN_FILE` 传不进 Agent 执行 CLI 的子进程，且 `AIVESTOR_BASE_URL` 会被替换成旧默认值 `3000`。因此 `runHarnessHeadless()` 会把当前操作人的令牌写到 CLI 默认令牌文件 `~/.dsh/aivestor-token`（600 权限，执行完立即删除/还原），CLI 侧则优先读项目 `.env` 的 `AIVESTOR_BASE_URL` / `PORT` 来确定监听地址。两处配合后 CLI 才能拿到正确身份与端口。
5. **并发提醒**：令牌文件是全局路径，同一时刻多个用户各自触发 Harness 会互相覆盖身份；演示环境可接受，多用户生产场景应改为按会话切换到独立 `DSH_HOME`。

### 验证与排查

```bash
DSH_HOME=/opt/dsh-home /opt/node24/bin/dsh --version        # 0.2.2-rc.5
DSH_HOME=/opt/dsh-home /opt/node24/bin/dsh --profile aivestor-headless --help
tail -f /opt/aivestor/data/dsh-web.err.log                  # DSH Web 启动失败时看这里
node scripts/harness-deep-test.mjs <admin密码>              # 真实调用模型 + OA CLI + 7 项运行时检查
node scripts/test-agent-e2e.mjs <admin密码> 智源深算         # 把「投研助手」挂到项目里 @ 一次，看真实回复
PGPASSWORD=... node scripts/diag-headless.mjs               # 诊断 headless 里的 env / whoami / 令牌文件
```

OA 内「智能 → Harness → 检测」会同时校验：dsh 版本、OA CLI 健康、API Key 模型连通。三项全绿才算配好。
实测（2026-12-08）：`test_ok = true`，版本 `0.2.2-rc.5`，模型连通 `deepseek-flash 1.5s`，OA CLI 正常；7 项运行时检查中 web 项按需启动，其余全绿。

### 端到端效果（实测记录）

在「智源深算 A 轮」项目里 `@投研助手` 问「尽调阶段项目有几个、硬科技二期的规模与储备项目数」，返回内容全部来自 `projects --limit 100` 与 `funds --limit 50` 的真实数据：列出 3 个尽调项目（中科储能 B 轮 / 精锋医疗 D 轮 / 灵枢机器人 A+ 轮）的估值、融资额、负责人与进入尽调日期，指出基金接口没有「储备项目数」字段而改用 `stage` 统计（二期基金储备 3 个），并在口径不明时主动反问「硬科技二期」是否即「投行科创二期基金」。整轮约 12 秒。

### 项目群里的四个内置 Agent 也已接入 Harness（2026-12-08 晚）

**问题**：`lib/collab.js` 的 `agentReply()` 对内置 Agent（`kb` 知识库 / `research` 投研分析 / `finance` 财务尽调 / `legal` 法务合规）原本直接返回几段固定话术，`@` 它们问任何具体问题都只会得到同一句模板，看起来「听不懂人话」。

**改法**：新增 `builtinLiveReply()`——先按角色生成 system prompt（项目现状 + 知识库清单 + 项目记忆铁律 + 「事实必须用 CLI 只读取数、拿不到就说拿不到、写操作先确认」），再走 Harness；Harness 未启用或调用失败时才回退原模板。`ai:<id>` 绑定的智能体（如投研助手）逻辑不变。

**实测**：「灵枢机器人 A+ 轮」里 `@财务尽调 Agent` 问「什么阶段、pre-money 和融资额多少、该先验哪三项」，返回：阶段 `尽调（pipeline=pre）`、pre-money 6 亿、融资 1.2 亿，反推 post-money 7.2 亿，给出我方出资 2000/4000/6000 万对应 2.78%/5.56%/8.33% 的持股表与 3 档 P/S 敏感性，列出三项优先验证及通过标准，并明确说明「OA 只读命令不返回财务数据，不用估算值替代」。整轮约 40 秒。

**代价**：每 `@` 一次内置 Agent 会起一轮 headless（30–60 秒，内存约 250MB）；一条消息里 `@` 两个 Agent 是串行两轮。Nginx 的 `proxy_read_timeout` 已设 600s，前端 `api()` 未设请求超时，因此不会中途断开；演示时耐心等回复即可。

### 内存

DSH Web 常驻约 390MB，Agent 单轮 headless 约 250MB。1.9G 机器上建议**按需启动 DSH Web**（用完点「停止」），否则叠加 PM2 主进程 + PostgreSQL 会逼近上限。

### Harness Web 的公网入口：`https://aivestor.fdtennis.cn/harness/`（2026-12-12 补）

**为什么不是直接开 3080**：`dsh web` 只绑 `127.0.0.1:3080`，且必须带启动时打印的一次性 token，否则 401。直接在浏览器点 `http://127.0.0.1:3080/` 打到的是用户自己的电脑，必然「无法访问」。原来只能靠 SSH 隧道，每换一个人就要教一遍。

**做法**：Nginx 在 `/harness/` 剥前缀反代到 `127.0.0.1:3080/`，叠一层 HTTP 基础认证；DSH 侧用 `--public-url` / `--trusted-host` 承认这个入口。结果是**三道闸门**：基础认证 → DSH token → DSH 会话 cookie。

**dsh 启动参数**（`server.js` 的 `POST /api/ai/harness/start` 里拼，读 `PUBLIC_BASE_URL` 决定是否加）：

```bash
--port 3080 --host 127.0.0.1 --no-open \
--public-url https://aivestor.fdtennis.cn/harness/ \
--trusted-host aivestor.fdtennis.cn
```

`--public-url` 管两件事：把启动日志里打印的地址换成公网地址（前端「打开 Harness」直接可用），并让下发 cookie 的 `authority` 记为域名而不是 `127.0.0.1:3080`。`--trusted-host` 管 `/api` 的 browser-trust 围栏——**少这一个，页面能开但所有 API 调用被拒**。

**Nginx**（`/etc/nginx/sites-available/aivestor`，加在 `location /` 之前）：

```nginx
location = /harness { return 301 /harness/; }

location /harness/ {
    auth_basic           "AIVestor Harness";
    auth_basic_user_file /etc/nginx/.htpasswd-harness;

    proxy_pass http://127.0.0.1:3080/;   # 末尾的 / 就是剥前缀
    proxy_http_version 1.1;
    proxy_set_header Host              $host;   # 必须是域名，不能改写成 127.0.0.1
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade           $http_upgrade;
    proxy_set_header Connection        $connection_upgrade;
    proxy_cookie_path        / /harness/;
    proxy_buffering          off;
    proxy_request_buffering  off;
    proxy_read_timeout       1800s;
    proxy_send_timeout       1800s;
}
```

`$connection_upgrade` 需要 `map $http_upgrade $connection_upgrade`，本机已放在 `/etc/nginx/conf.d/upgrade-map.conf`（无 Upgrade 头时取空串，避免把 `Connection: upgrade` 硬写给所有请求）。

**密码文件**：`openssl passwd -apr1` 生成，Nginx 支持 apr1。改密码：

```bash
printf 'harness:%s\n' "$(openssl passwd -apr1 '新密码')" > /etc/nginx/.htpasswd-harness
chmod 640 /etc/nginx/.htpasswd-harness && systemctl reload nginx
```

**四个坑**：

1. **`--public-url` 改动后必须重启 dsh 进程**，改 nginx 没用——token 与 cookie 的 authority 都是启动时定的。
2. **`proxy_set_header Host` 不能写成 `127.0.0.1:3080`**。看着能让 cookie 校验通过，但 `--trusted-host` 就白配了，且 DSH 生成的跳转/资源地址会跟着变成回环地址。
3. **子路径能成立纯属侥幸**——DSH 前端的资源引用是 `./assets/…`、`./favicon.svg` 全相对，没有 `/assets/` 这种绝对路径。升级 dsh 版本后要重新确认，一旦改成绝对路径，`/harness/` 会整片 404。
4. **cookie 必须收敛路径**。DSH 默认下发 `Path=/`，放到整个域名下意味着主应用的每个请求都拖着它。`proxy_cookie_path / /harness/` 解决，不影响鉴权（校验看 authority，不看 path）。

**验证**（三道闸门逐层过）：

```bash
B=https://aivestor.fdtennis.cn/harness/
curl -s -o /dev/null -w '%{http_code}\n' "$B"                 # 401 + WWW-Authenticate
curl -s -u harness:密码 -o /dev/null -w '%{http_code}\n' "$B"  # 401（DSH 要 token）
curl -s -u harness:密码 -c /tmp/j -o /dev/null -w '%{http_code}\n' "${B}?token=…"  # 303
curl -s -u harness:密码 -b /tmp/j "$B" | head -c 100          # 200 + DeepSeek Harness
curl -s -u harness:密码 -b /tmp/j -o /dev/null -w '%{http_code}\n' "${B}assets/index-*.js"  # 200
```

实测（2026-12-12）：无凭据 401；凭据齐但无 token 401（`dsh web authentication required`）；带 token 303 → 200 / 41184B；主包 `index-Ciz7DZxv.js` 1.09MB 200；`/api/file?path=…` 经反代与直连 127.0.0.1 行为一致（都是 400 `absolute path required`，说明 trust 围栏已放行），带绝对路径时 302 → 200 取到真实文件内容。

**风险提示**：这个入口等于把 Harness Web（可读写工作区、可跑 CLI）暴露到公网，只剩一层密码。密码泄露即等于服务器操作权。不需要时直接停掉 dsh web 进程，或注释掉 nginx 里这段 location。


### 基金协同 / 运营协同的 Agent 也接入 Harness（2026-12-09 补）

**问题**：只有项目协同的 `lib/collab.js` 改过；`lib/fund-collab.js` 与 `lib/ops-collab.js` 里的四个内置 Agent 仍是 `agentReply()` 直接 `return` 固定话术，基金群、运营群里 `@` 它们只会得到同一句模板。

**改法**：抽出 `lib/collab-agent.js`，三个协同模块共用：

- `resolveCollabEngine(sql)`：**优先**取状态为「启用」且已配 Key 的 `DeepSeek Harness`；否则回落到「智能 → API → 基模接口」里状态为「应用」、已配 Key、`sort` 最小的基模；两者都没有就返回空，由调用方回退模板。
- `buildCollabSystem()`：统一 system prompt 骨架（角色 + 空间上下文 + 知识库清单 + 该空间的相关记忆铁律 + 四条硬约束）。
- `liveAgentReply()`：跑一轮 `runAgentTurn`，失败把错误原样带回，回退话术里会写明「模型暂时不可用（原因）」，不会再冒充「听懂了但答得敷衍」。

**实测**：

| 空间 | 提问 | 耗时 | 结果 |
|---|---|---|---|
| 基金协同 · 投行科创二期基金 | `@财务尽调 Agent` 认缴规模/实缴/已投项目数/DPI/TVPI | 约 75s | 认缴 8 亿、实缴 2 亿（25%）、已投 1 个（昇维算力 4000 万）、DPI 0.00、TVPI 1.08、IRR 2.19%，并指出「TVPI 分母用实缴会做高倍数」与「二期名下 8 条项目记录里已投 1 / 放弃 2 / 尽调 2 / 储备 3」的口径差异 |
| 运营协同 · 二期基金 LP 年会筹备 | `@运营协同 Agent` 成员名单 + 本周未关闭待办 | 约 115s | 4 名成员（林静/何雯/徐蕾/陈立）、空间内无结构化待办，改按 `approvals` 口径列出全公司 7 项 pending 并标出与年会相关的那 1 项（伴手礼预算 1.8 万，停在李宏节点） |

**前端**：`fund-collab-page.js` / `ops-collab-page.js` 与项目协同一致——发出后立即回显自己的消息，尾部挂「正在读基金/运营台账并思考」占位气泡，按钮变「Agent 思考中…」；`index.html` 版本号 `fund v=28→29`、`ops v=31→32`。

### 模型怎么换（配置项 vs 代码）

- **基模直连**：`ai_models` 表的 `base_url` / `model_id` / `api_key_enc` / `temperature` / `max_tokens` / `status` 全部来自「智能 → API → 基模接口」页面，代码里只读配置，无硬编码。改完即时生效，不用重启。
- **Harness**：模型来自 `ai_harness_connections.model`（页面上的「使用模型」），由 `writeDshApiKeyPatch()` 写进 `data/dsh-api-key-*.patch.yml` 的 `provider: deepseek-official` + `model`。provider 写死在 dsh 补丁里，所以只能填 `deepseek-flash` 或 `deepseek-v4-pro`。
- **谁用哪个**：每个智能体单独绑定——`ai_agents.harness_id` 优先，绑了 Harness 就忽略 `model_id`（界面提示「已绑定 Harness，基模由 Harness 决定」）。目前：投研助手、尽调助手走 Harness；个人助理、知识库管理 Agent、行业研究助手、会议纪要助手走 DeepSeek-V4.1-Flash。
- **协同里的 12 个内置 Agent**（3 个空间 × 4 个角色）不在 `ai_agents` 表里，引擎由「系统 → 协同引擎」统一指定（`lib/collab-engine.js`，存 `collab_engine_settings` 单行表）：`auto` Harness 优先、不可用回落「应用」中的基模；`harness` 只用指定 Harness，不可用直接报错；`model` 只用指定基模。保存后三类协同空间立即生效，不用重启，也不用给 12 个 Agent 逐个改绑定。
- **注意**：基模直连没有 CLI 工具能力，只能基于 prompt 里的上下文回答，查不了 OA 真实台账。为了让它在协同里仍能答对基本口径，prompt 里会带上台账快照——项目带 pre-money / 融资额 / 已投 / MOIC / IRR，基金带认缴 / 实缴 / 已投项目数 / DPI / TVPI / IRR / NAV（实缴与业绩由 `computeFundMetrics()` 按出资流水实时算出，因为 `funds` 这几个列常为空）。即便如此，要查明细和新增数据仍必须走 Harness。

### 协同引擎设置（2026-12-09 补）

入口：**系统 → 协同引擎**（仅超级管理员）。三选一：

| 模式 | 行为 | 适用 |
|---|---|---|
| 自动（默认） | Harness 启用且已配 Key → Harness；否则回落「应用」中的基模 | 日常 |
| 仅 Harness | 只用指定 Harness；停用 / 未配 Key 时直接提示原因，不悄悄换引擎 | 演示、需要留痕 |
| 指定基模 | 只用选定的基模接口（需状态「应用」且已配 Key） | 只想快速回答、不在乎台账精度 |

- 存储：`collab_engine_settings(id=1, mode, harness_id, model_id, updated_at, updated_by)`，迁移 `db/migrate_v84_collab_engine.sql`；代码里也有 `ensureCollabEngineTable()` 懒建表，漏跑迁移不会报错。
- 接口：`GET /api/collab-engine`（登录可见，返回候选与当前实际生效）、`PUT /api/collab-engine`（仅 `super_admin`，校验 Harness / 基模存在且已配 Key）。
- 实测（2026-12-08 23:30）：同一问题「基金的认缴 / 实缴 / 已投项目数 / DPI / TVPI」——`model` 模式 4.1s 返回、来源标注「依据当前空间上下文」；`auto` 模式 13s 返回、标注执行了 `funds` 与 `projects` 两条 CLI 并交叉核对。两种模式的数字一致（8 亿 / 2 亿 / 1 个 / 0.00x / 1.08x）。
- 诚实性约束：`liveAgentReply()` 会按引擎在 system prompt 末尾追加一段「引擎说明」——基模模式下明确禁止声称执行过 CLI / 接口 / 查台账，避免编造数据来源（这是切换测试时发现的真实问题，已修）。

## 附录 D：系统管理员的「提案 → 批准 → 发布」链路（2026-12-12）

### 目录与分支

| 路径 | 角色 | 谁能改 |
|---|---|---|
| `/opt/aivestor` | **部署目录**（PM2 跑的就是它） | 只有发布脚本 rsync 覆盖 |
| `/opt/aivestor-src` | **源码仓库**（`git clone` 自 gitee，当前在 `nightly` 分支） | 系统管理员 Agent 改这里 |

部署目录有 `data/`、`.env`、`node_modules/`、`.dsh/` 这些只存在于服务器的东西，所以**发布不能用 `--delete` 同步**，只能覆盖。代价：git 里删掉的文件不会跟着消失。

分支模型：`main` = 已批准；`nightly` = 待审。Agent 的提案一律落在 `nightly`，`main` 只接受人工合并。

### 提案机制（改了代码但还没生效）

入口：问题详情页「让他改代码」→ 右栏「提案」tab。

1. **出提案**：Agent 在 `/opt/aivestor-src` 里改文件（`runHarnessHeadless` 的 `workdir` 覆盖参数）。服务端 `git status` 收改动清单、`git diff --cached` 收补丁，存进 `sys_proposals`，**随后 `reset --hard` + `clean -fd` 把工作区恢复干净**。
   - 干净是有意的：多份提案可以并存，各自对着同一个 base，批准时重新 apply，互不干扰。
2. **审查**：页面弹层逐行上色（`+` 绿 / `-` 红 / `@@` 蓝），带风险等级、自检说明、文件与行数统计。看的是 diff，不是 Agent 的自述。
3. **批准**：`git apply --index --3way` 重放补丁 → `commit` → `push origin nightly`。
   - 为什么重放而不是沿用 Agent 改过的现场：保证进仓库的内容与当初审的那份**逐字节一致**。
   - `--3way` 让 base 之后 nightly 前进过也能合；合不了就明确报冲突并把提案标 `failed`，不会留下半个补丁。

**路径黑名单**（命中即整份作废，不是过滤几行）：`node_modules/`、`.git/`、`data/`、`.dsh/`、`deploy/`、`db/backup*`、`package-lock.json`、`.env*`、`*.pem`、`*.key`、`*.p12`、`*.pfx`。理由：这些进了 diff 就等于把凭据写进 git 历史，删都删不掉。

其它闸门：单次最多 12 个文件、diff 上限 240KB、Agent 超时 300s。任一超出就整份不存，只在迭代日志里留一条 `proposal/failed`。

### 发布机制（把 main 发到生产）

**语义定死一句话：发布只发 `main`，`nightly` 永远不会被自动发布碰到。** 于是「夜间自动发布」与「早上看 diff 再合并」不冲突——凌晨 3:40 跑的是「main 有新提交就发」，而 nightly 要往前走必须有人点批准并手动合并进 main。

流程：`git fetch` → `checkout main` + `merge --ff-only origin/main` → `tar` 代码快照 → `rsync -a`（排除 `node_modules` / `data` / `.env*` / `.git` / `.dsh` / `public/vendor` / `*.log`）→ `pm2 reload aivestor --update-env` → 轮询 `/api/health`（22 次 × 1.2s）→ 失败则从快照 `tar -xzf` 回滚并再探活一次。

- 部署标记：`/opt/aivestor/data/deployed-commit.txt`。夜间任务靠它判断「线上是否已经是这个 sha」，是就跳过，不白 reload 一次。
- 两个入口同一个执行函数：
  - `POST /api/sysadmin/publish` —— 登录态 + 超管校验，页面「立即发布生产」；
  - `POST /api/sysadmin/publish/nightly` —— `x-nightly-token` 对 `AIVESTOR_NIGHTLY_TOKEN`，cron 调用。
- 预检：`GET /api/sysadmin/publish/preview` 返回 origin/main、origin/nightly、线上 sha、待变更文件、**服务器本地改动数**（部署目录与 git 的偏差，dev 时常见，发布前值得看一眼）。
- 定时：`40 3 * * *`（避开 3:10 的备份）。`pm2 reload` 是平滑重启，有 1–2 秒连接中断，凌晨无影响。

### 实测（2026-12-12）

```
repo:      branch=nightly head=ec62f72 dirty=0
提案:      http=200 wall=11.3s files=1(+1/-1) risk=low
diff:      public/sysadmin-page.js 单行文案，index 1369ace..8b2ab3c
批准:      status=merged commit=d3602b6 pushOk=true branch=nightly
远端:      refs/heads/nightly → d3602b6（首次创建）
事后:      工作区 0 个残留改动
```

### nightly → main 一键合并（2026-12-12 补）

页面上发布条新增「nightly 待合并 N 个提交」与「合并 nightly → main」按钮，对应 `POST /api/sysadmin/merge-nightly`：

1. `git fetch` → `checkout main` → `merge --ff-only origin/main`（先把 main 对齐远端，否则合进来的是旧 main）
2. `merge --no-ff nightly`，冲突则 `merge --abort` 并回报冲突文件清单，**不留半个合并**
3. `push origin main`，写 `sys_iterations(trigger='merge')`

**只合并、不发布**。这是有意拆开的：合并出问题不影响线上；合并完还可以等 3:40 的夜间发布，不用立刻 reload 一次。

### 发布链路上踩过的五个坑（都是真跑才暴露的）

1. **接口自己重启自己**：`POST /publish` 同步执行时，最后一步 `pm2 reload` 会把承载该请求的进程杀掉，curl 收到 `000`，reload 之后的探活/回滚/写标记/写日志全丢。→ 执行逻辑抽成独立进程。
2. **独立进程仍然死**：PM2 reload 用 **treekill** 收整棵子进程树。→ 必须 `sh -c 'setsid nohup node script &'`，让 sh 立刻退出、node 被 init 收养（PPID=1）。
3. **假运行状态**：执行器被 treekill 后状态文件永久停在 `ok:null`，15 分钟内所有发布请求被 409 挡住。→ 判「是否在跑」看 `pid` 存活，不看时间窗口。
4. **改文件没升版本号**：`app.js` 内容变了但 `index.html` 的 `?v=` 没变，浏览器吃缓存，现象是「修了但看不出来」。→ 每次发布前核对受影响资源的版本号。
5. **日志时区**：起初用 `toISOString()` 记日志，服务器是 `Asia/Shanghai`，10:17 的动作记成 `02:17`。→ 给人看的日志用本地时间，机器读的字段保留 ISO。

### 已知未做

- 发布仍未做「多实例滚动」：`pm2 reload` 在 fork 模式下有 1–2 秒中断，凌晨可接受。
- 回滚依赖 `/opt/aivestor-code-*.tar.gz` 快照，快照目前不自动清理，需要定期删旧的。

## 附录 E：个人助理里的 `@系统管理员`（2026-12-12）

### 为什么做

原来提问题的唯一入口是「系统 → 系统管理员」页面上的表单：要重新写一遍标题、描述、选严重程度。可用户发现系统出问题时，通常正开着个人助理在说别的事——让他停下来换个页面把同样的话再说一次，等于把已经说清楚的事重复一遍。现在他在助理输入框里打 `@`，选中「系统管理员」，把话原样打出来就行。

### 交互

1. 输入框里打 `@`，光标下方弹出候选（目前只有一项：「系统管理员 · 把这个问题提交到系统管理的问题台账」）。
2. 继续输入可以过滤；`↑ ↓` 选择，`Enter` / `Tab` / `空格` 确认，`Esc` 取消。
3. 选中后落成一个 chip（显示为「提交给 系统管理员」），后面接着打正文。
4. 发送时这条消息不进普通问答，而是**提单到 `sys_issues`**：
   - 标题 = 正文第一行（剥掉提及标记）；
   - 描述 = 用户原话全文；
   - `page` = 用户当时所在的页面（在助理工作台里提交时，取他进助理之前那一页）；
   - `context` = `{ source:'assistant', topicId, sourcePage, refs[] }`，`refs` 是他这一问引用了哪些对象。
5. 回执：助理在同一条对话里回一张卡片，带问题号、状态和「查看问题」按钮，点了直接跳到系统管理员页面并打开那条问题。

### 谁会被自动诊断

- **系统管理员 / 超级管理员**：提单后当场跑一轮 Harness 诊断，结论直接回到助理对话里，省掉再去页面点一次。
- **普通用户**：只落库 + 拿回执。诊断留给管理员（`/issues/:id/reply` 本来就只允许管理员触发）。

### 代码位置

| 文件 | 作用 |
|---|---|
| `public/assistant-sysadmin.js` | `@` 提及组件：候选浮层、chip 落位、`read()` / `clear()`、回执卡 HTML |
| `public/assistant-embed.js` | 全局浮窗接线（`attach` + 发送分支 + 回执卡渲染） |
| `public/app.js` | 助理工作台接线；`AivestorNav.openSysadminIssue(id)` |
| `public/sysadmin-page.js` | `window.SysadminOpenIssue(id)`：页面未渲染时先记下，渲染完补开 |
| `lib/assistant.js` | 两条消息接口的 `target:'sysadmin'` 分支 → `ticketTurn()` |
| `lib/sysadmin.js` | `createIssueRow()` / `replyToIssue()` / `submitAssistantTicket()` / `stripMentionMark()` |

### 三个必须注意的点

1. **`@` 的触发条件不能要求前面是空白**。中文里没人会在 `@` 前打空格（「这个按钮@系统管理员」才是常态），但邮箱 `a@b.com` 又不能误触发。判据是「前一个字符不是邮箱用户名字符」。另外空输入框里 `RefChip` 会先塞一个零宽空格（`\u200b`）占位，它不属于 JS 的 `\s`，不显式放行的话，刚打开输入框就敲 `@` 会一点反应都没有。
2. **监听注册顺序 = 拦截能力**。宿主的「Enter 即发送」是在 `bindEditor` 之后注册的，提及组件的 `keydown` 必须紧跟着 `bindEditor` 注册，并且用 `stopImmediatePropagation()`——否则选候选的那下回车会顺手把消息发出去。
3. **`RefChip.clearText()` 不删 chip**。它只清文字、保留 chip（这是给引用 chip 用的语义）。提单成功后必须显式 `AssistantMention.clear()`，否则下一句还会被当成提单。
4. **`${JSON.stringify(x)}::jsonb` 存进去的不是对象**。postgres.js 下这么写落的是 `jsonb_typeof = 'string'`——一个「装着 JSON 的字符串」，读出来还要再 `JSON.parse` 一次。`sys_issues.context` 从 12-08 起就是这么存的，因为页面上没人读这个字段，一直没暴露；提单功能要靠它记「用户当时在哪一页、引用了什么」才踩出来。改法：用 `sql.json(ctx)`（`assistant_messages.context` 一直是这么写的，读回来就是对象）。历史 4 条已用 `UPDATE sys_issues SET context = (context #>> '{}')::jsonb WHERE jsonb_typeof(context) = 'string' AND left(context #>> '{}', 1) = '{'` 修掉。

### 验收

**① 前端交互（本地 jsdom，15 项全过）**

```
空框敲 @ 弹出候选 / 候选只有系统管理员 / 输入片段后仍可过滤
空格确认被拦下（不插入字面空格）/ 选完落成 chip / chip 类型是「提交给」
选候选的回车没有触发宿主发送 / 第二个提及也能插入
read().hit / read().text 剥掉提及标记 / clear() 清掉全部提及
a@b.com 不触发提及
```

**② 提单落库（假 sql 注入，8 项全过）**：标题与描述都剥掉了提及标记、`context.source='assistant'`、`refs` 随行、普通用户不跑诊断、空内容与过短标题被拒。

**③ 生产库真跑（`/opt/aivestor-src` 里 import 真模块，13 项全过）**

```
PASS 接口返回了问题 id / 落库标题已剥掉提及标记 / 落库描述已剥掉提及标记
PASS 落库记录了来源页面 / 严重程度默认 normal / 初始状态 open / 提单人写进去了
PASS context 存成了 jsonb 对象（不是字符串）/ context.source = assistant / 带上了引用对象
PASS 普通角色不触发诊断 / stripMentionMark 去掉空首行 / 自测记录已清理
```

跑法（在源码仓库里临时软链 `node_modules`，用完立刻删，保证工作区干净）：

```bash
cd /opt/aivestor-src && ln -sfn /opt/aivestor/node_modules node_modules
/opt/node24/bin/node .selftest/st.mjs   # 读 /opt/aivestor/.env 连库，跑完自己删掉那条记录
rm -rf .selftest node_modules && git status --porcelain   # 必须为空
```

**④ 上线记录（2026-12-12）**

```
52eaa79  发布成功：同步 10 个条目，探活第 2 次通过（1.2s）
a8bea35  发布成功：同步  4 个条目，探活第 2 次通过（1.2s）   ← context 修复
线上  index.html → app.js?v=787 / assistant-embed.js?v=14 / assistant-sysadmin.js?v=2
/api/health → 200（users 13）；POST /api/assistant/topics/:id/messages 无鉴权 → 401（路由已注册）
```
