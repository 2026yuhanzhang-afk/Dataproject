# 乔云业务系统（暂定名）· 新一代数据治理业务系统

本仓库以 aivestor-public@7438c15 为基线（首个提交），改造为乔云科技“售前 → 交付 → 经营 → 知识”四线一体、对话驱动的业务系统，数据治理交付（DG）为其中的交付域。

- 需求与设计文档：[docs/新系统/](docs/新系统/README.md)
- 本地启动：`npm ci && npm run db:setup && npm run seed:demo && npm start`，详见 [07 开发与运维规范](docs/新系统/07-开发与运维规范补充.md)
- 测试：`npm test`

以下为基线系统原说明，仍然有效。

---

# 投行 AI 投资云（Aivestor-ly）· 清洁版

版本：2.0.0  
打包日期：2026-12-08  
运行平台：Windows 10/11 x64

> **B/S 部署形态**：本包已附带 Linux + Docker Compose 的浏览器版部署骨架（`deploy/bs/`），用户无需安装客户端，浏览器直接访问。改造清单、部署步骤、迁移与验收口径见 `BS部署手册-v1.0.md`。

## 1. 这是什么

投行 AI 投资云是面向早期硬科技投资机构的投研与办公一体化系统，覆盖投资管线、基金与投资人、项目协同、知识库、OA 审批、考勤、报销、周会投票、AI 智能体与系统管理。

本包是**可离线运行的清洁版**：

- 已内置 Node.js 运行时、PostgreSQL 16 运行库和全部生产依赖，不需要另外安装 Node.js 或 PostgreSQL。
- 数据库结构来自当前版本的 `public` schema，共 115 张当前业务表；已移除历史备份 schema、旧版废弃库和演示数据。
- 所有业务数据表为空；知识库文档、上传附件、对话记录、邮件账户、CLI 连接、API Key、模型调用记录均已清空。
- 仅保留一个超级管理员账号：

| 项目 | 值 |
|---|---|
| 账号 | `admin` |
| 初始密码 | `123456` |
| 角色 | 超级管理员 |

> 首次登录后请立即在“账号设置 / 个人资料”中修改密码。初始密码只用于首次进入系统。

## 2. 目录内容

```text
aivestor-public/
├─ AivestorServer.exe              # 一键启动/停止服务（自动初始化数据库）
├─ node.exe                        # 内置 Node.js 运行时
├─ server.js                       # 应用服务入口
├─ lib/                            # 后端业务模块
├─ public/                         # Web 前端（原生 JS 单页应用）
├─ cli/                            # OA CLI 与第三方 CLI
├─ db/                             # 当前结构、迁移与清洁库 SQL
├─ scripts/                        # 维护脚本
├─ node_modules/                   # 生产依赖
├─ .toolchain/pg/pgsql/            # 精简 PostgreSQL 运行库
├─ data/                           # 运行数据目录（首次启动后生成 pgdata/logs）
├─ uploads/                        # 上传附件目录（初始为空）
├─ clients/
│  ├─ 本机/AivestorLY-本机.exe
│  ├─ 局域网/AivestorLY-局域网.exe
│  └─ 公网/AivestorLY-公网.exe
├─ README.md                       # 本文件
├─ PRD-投行AI投资云.md              # 功能模块 PRD
└─ AI-CODING-GUIDE.md              # 给 AI Coding / 后续开发者的继续开发说明
```

## 3. 第一次启动

1. 将整个 `aivestor-public` 目录解压到本机磁盘，例如 `D:\aivestor-public`。路径中可以包含空格，但不要只解压 exe。
2. 双击根目录的 `AivestorServer.exe`。
3. 首次启动会自动完成：
   - 在 `data\pgdata` 初始化 PostgreSQL 数据目录；
   - 创建 `oa` 数据库；
   - 导入 `db\schema-clean.sql`；
   - 写入唯一账号 `admin / 123456`；
   - 启动 `server.js`，监听 `3000` 端口。
4. 看到“平台已就绪”后，点击“打开平台”，或浏览器访问：

```text
http://127.0.0.1:3000
```

5. 使用 `admin / 123456` 登录，并立即修改密码。

首次初始化通常需要 10–30 秒；如果杀毒软件首次扫描 PostgreSQL 文件，可能稍慢。服务端窗口中的“停止服务”会同时停止 Node 和数据库。

## 4. 三个客户端

三个客户端连接同一套后端，区别只是默认服务器地址和首次配置方式。客户端不启动数据库，也不依赖本机安装 Node.js。

| 客户端 | 文件 | 默认服务器 | 适用场景 |
|---|---|---|---|
| 本机版 | `clients\本机\AivestorLY-本机.exe` | `http://127.0.0.1:3000` | 在运行服务端的同一台电脑使用 |
| 局域网版 | `clients\局域网\AivestorLY-局域网.exe` | `http://192.168.5.58:3000` | 同一局域网内的其他电脑 |
| 公网版 | `clients\公网\AivestorLY-公网.exe` | 首次运行填写 | 通过公网 HTTPS 域名访问 |

使用说明：

- 本机版和局域网版优先读取 exe 同目录的 `server.txt`；修改该文件即可切换服务器地址，不需要重新编译。
- 公网版首次运行会弹出“请输入服务器地址”，填写已部署的公网地址，例如 `https://aivestor.yourcompany.com`；也可以手动创建同目录 `server.txt`。
- 客户端菜单包含“刷新 / 在浏览器打开 / 服务器设置 / 清除登录状态”。
- 需要 Windows WebView2 Runtime。Windows 10/11 通常已自带；缺失时客户端会改用系统默认浏览器打开。
- 局域网访问需要在服务端电脑放行 TCP `3000` 端口。公网访问还需要在反向代理/网关配置 HTTPS，并把 `3000` 只暴露给反向代理，不建议直接把数据库端口暴露到公网。

## 5. 数据、端口与停止

| 项目 | 默认值 |
|---|---|
| Web 服务端口 | `3000` |
| PostgreSQL 端口 | `5432` |
| 数据库名 | `oa` |
| 数据库用户 | `postgres`（本地 trust，仅监听本机） |
| 数据目录 | `data\pgdata` |
| 日志目录 | `data\logs` |
| 上传目录 | `uploads` |

停止服务：在 `AivestorServer.exe` 窗口点击“停止服务”。如果窗口已关闭，可在任务管理器结束 `node.exe`，并使用 PostgreSQL 的 `pg_ctl` 停止 `data\pgdata`；不要直接删除 `data\pgdata`。

备份：停止服务后复制 `data\pgdata`、`uploads` 和 `.env` 即可完成冷备份。恢复时保持目录结构一致。

## 6. 清洁版的数据边界

本包初始状态如下：

- `oa_users`：仅 `admin` 一个账号；
- `oa_sessions`、`assistant_topics`、`assistant_messages`：空；
- `kb_documents`、`kb_categories`、`kb_entries`、`kb_entry_files`：空；
- `ai_models`、`ai_agents`、`ai_skills`、`ai_tools`、`ai_cli_connections`、`ai_harness_connections`、`ai_mcp_servers`：空；
- `mail_accounts`、`mail_messages`、`mail_attachments`：空；
- `projects`、`funds`、`investors`、`companies`、`approval_flows`、`approval_records` 等业务表：空；
- `data\知识库`、`uploads`、`data\assistant-files`、`data\kb-files`、`data\mail-attach`：空目录；
- `.env` 不含任何 API Key、邮箱密码、CLI 凭据或第三方 Token。

因此首次进入后，需要由管理员按实际业务配置：账号与权限、行业赛道、审批流、考勤规则、AI 基模与 API Key、邮箱账户、CLI 连接等。没有配置的功能会显示为空列表或给出配置提示，这是清洁版的预期行为。

## 7. 环境要求与常见问题

**环境要求**

- Windows 10/11 x64；
- 至少 2 GB 可用内存，建议 4 GB 以上；
- 解压目录需要可写权限（PostgreSQL 数据目录会写入 `data\pgdata`）；
- 首次启动不要放在只读目录、网络盘或受控的 Program Files 下；建议放在 `D:\aivestor-public` 这类普通目录。

**启动失败**

1. 查看 `data\logs\install.log` 和 `data\logs\server.log`。
2. 确认 `5432`、`3000` 没有被其他程序占用。
3. 确认没有把 exe 单独复制出来；`.toolchain`、`node_modules`、`db`、`node.exe` 必须与 exe 同级。
4. 如果数据库目录被破坏，停止服务后备份并移走 `data\pgdata`，重新双击服务端即可重新初始化（会丢失数据）。

**客户端连不上**

- 本机版：先确认 `AivestorServer.exe` 已显示“平台已就绪”。
- 局域网版：确认服务器 IP、防火墙和 `server.txt`；浏览器先访问 `http://服务器IP:3000/api/health`。
- 公网版：确认 HTTPS 反向代理已把请求转发到 `127.0.0.1:3000`，并且没有拦截 WebSocket/长连接。

## 8. 开发与继续迭代

- 项目结构、数据库、接口约定、前端改造规范、打包命令：见 `AI-CODING-GUIDE.md`。
- 功能模块、角色权限、关键业务流程：见 `PRD-投行AI投资云.md`。
- 数据库当前结构以 `db/schema-clean.sql` 为准；`db/migrate_*.sql` 是历史迁移记录，新增变更请新建迁移文件，不要直接改清洁库结构后不回写迁移。

## 9. 安全提醒

- 初始密码 `123456` 只用于首次登录，必须修改。
- `.env`、`data`、`uploads` 和数据库目录不要提交到 Git，也不要直接发给外部人员。
- API Key、邮箱密码、CLI Token 只通过系统设置写入数据库，不要写进代码、README 或 `server.txt`。
- 公网部署必须使用 HTTPS，并限制数据库端口只监听本机。
