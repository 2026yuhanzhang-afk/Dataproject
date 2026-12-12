# AI Coding 继续开发说明

适用目录：`aivestor-public` 清洁版  
更新时间：2026-12-08  
读者：后续接手本项目的 AI Coding Agent / 工程师

## 1. 先读什么

按顺序读：

1. `README.md`：启动、账号、目录、数据边界；
2. `PRD-投行AI投资云.md`：产品模块、角色、关键流程；
3. 本文件：技术架构、开发命令、改造规范；
4. `docs/弹窗设计铁律.md`：弹窗和全站 UI 的强制规范；
5. `db/schema-clean.sql`：当前数据库结构的唯一基线。

不要把 `db/schema.sql` 当作当前完整结构。它是早期基础结构，缺少后续 AI、协同、审批、差旅等模块；当前完整结构以 `db/schema-clean.sql` 为准。

## 2. 技术栈与运行方式

| 层 | 技术 |
|---|---|
| 后端 | Node.js 24 + Express 4，单进程单体服务 |
| 数据库 | PostgreSQL 16，库名 `oa` |
| 前端 | 原生 JavaScript 单页应用，无打包器 |
| 桌面端 | C# WinForms + WebView2，.NET Framework 4.x 编译 |
| 移动端源码 | Android 原生（Java/Kotlin + WebView），本包只保留源码，不包含构建链 |
| AI | OpenAI 兼容 Chat Completions；DeepSeek / 豆包 / Qwen 等 |
| 文件 | 上传附件落 `uploads`；知识库正文入库；运行数据在 `data` |

本包已内置：

- `node.exe`（无需安装 Node）；
- `node_modules`（生产依赖）；
- `.toolchain/pg/pgsql`（精简 PostgreSQL 运行库）；
- `AivestorServer.exe`（自动初始化数据库 + 启动 Node）。

开发时也可以直接使用系统 Node/PostgreSQL；只要 `.env` 的 `DATABASE_URL` 和 `PORT` 正确即可。

## 3. 目录与关键文件

```text
server.js                     Express 入口、路由、鉴权、静态资源、启动
lib/                          后端业务模块（按领域拆分）
  assistant.js                个人助理、话题、消息、附件、工具调用
  agent-runtime.js            Agent 单轮执行：Harness 或基模
  harness.js                  DeepSeek Harness 连接、凭据、dshModelOf 映射
  llm.js                      OpenAI 兼容模型调用、thinking/reasoning_effort
  tasks.js                    任务调度、运行日志、Python/JS 执行
  travel.js / didi.js         差旅、滴滴、结算
  ...
public/                       前端
  index.html                  页面骨架、脚本版本号
  app.js                      主应用、页面路由、大部分业务页面
  *-page.js                   按模块拆分（基金、项目、协同、日程等）
  appearance-settings.js      外观设置与全站 ICON/主题注入
  style.css / ui-standard.css / collab.css
  vendor/                     前端第三方库（本地化）
cli/                          OA CLI 与第三方 CLI
db/                           当前结构 + 历史迁移
  schema-clean.sql            清洁版唯一建库基线（115 张当前表）
  migrate_*.sql               历史迁移记录
scripts/                      维护脚本（建库、迁移、备份）
data/                         运行数据：pgdata、logs、run、知识库、附件缓存
uploads/                      上传附件
.toolchain/pg/pgsql/          精简 PostgreSQL（bin/lib/share）
clients/                      三个 Windows 客户端
desktop/AivestorClient.cs     三客户端共用源码
desktop/AivestorServer.cs     便携服务端启动器源码（与根目录 exe 对应）
.dsh/skills/aivestor-oa/      Harness/Agent 的 OA CLI 使用规范
```

### 3.1 后端入口

`server.js` 是单体入口，包含：

- `auth` / `perm` / `currentUser`：Bearer Token + Cookie 会话；
- 业务路由：项目、基金、投资人、公司、审批、知识库、协同、任务、AI 等；
- `register*` 模块注册：`registerKb`、`registerTravel`、`registerAuditLog` 等；
- 静态资源：`public/`、`uploads/`、`data/`；
- 健康检查：`GET /api/health`。

新增后端能力时，优先在 `lib/` 新建领域模块，通过 `registerXxx(app, { sql, auth, wrap, ... })` 挂载，避免继续把逻辑堆进 `server.js`。

### 3.2 鉴权与返回格式

- 登录：`POST /api/auth/login`，body `{ username, password }`，返回 `{ token, user }`。
- 受保护接口：`Authorization: Bearer <token>`。
- 成功通常返回 `{ data: ... }`；部分接口直接返回对象/数组，改造时先看现有前端调用。
- 错误：`{ error: "中文提示" }`，HTTP 400/401/403/404/409/500。
- 角色权限在 `server.js` 的 `PERMISSIONS` 与 `buildPermissions`；页面/动作权限还会读 `permission_settings.config`。
- 个人办公接口（`/api/assistant/*`、`/api/mail/*`）有 `personalPrivacyGuard`，禁止跨账号读写。

### 3.3 数据库

- 连接串：`postgres://postgres:postgres@127.0.0.1:5432/oa`。
- 当前结构：`db/schema-clean.sql`，包含 115 张当前 public 表，不含历史 `backup_unified_*` schema。
- 清洁版初始化后只有 `oa_users` 的 `admin` 一行，其余表为空。
- 修改表结构必须新建 `db/migrate_vNN_xxx.sql`，并在测试库验证；不要只改 `schema-clean.sql` 而不留迁移。
- 不要直接改生产库；业务写操作优先走 API 或 `cli/aivestor-cli.js`。

常用命令（在项目根目录）：

```powershell
# 健康检查
Invoke-RestMethod http://127.0.0.1:3000/api/health

# 连接数据库（使用内置 psql）
$env:PGPASSWORD='postgres'
.\.toolchain\pg\pgsql\bin\psql.exe -h 127.0.0.1 -p 5432 -U postgres -d oa

# 语法检查
.\node.exe --check server.js
.\node.exe --check lib\assistant.js

# 导出当前结构（不要把数据带进发布包）
.\.toolchain\pg\pgsql\bin\pg_dump.exe -h 127.0.0.1 -p 5432 -U postgres -d oa --schema-only --schema=public --no-owner --no-privileges --file=db\schema-clean.sql
```

## 4. 前端改造规范

### 4.1 页面与脚本

- 页面入口在 `public/index.html`，脚本通过 `?v=N` 版本号加载。
- 修改任何 `public/*.js` 或 `public/*.css` 后，必须同步提升 `index.html` 中对应文件的 `?v=`，否则浏览器会继续用缓存。
- 主应用 `app.js` 负责页面路由、表格、弹窗、通用交互；新页面优先拆成独立 `*-page.js`，不要无限扩张 `app.js`。
- 前端没有构建步骤，直接改文件、刷新页面即可；交付前用浏览器控制台检查 404/JS 异常。

### 4.2 强制 UI 规范

以下规则来自项目长期约定，必须遵守：

- 操作按钮统一引用“外观设置 → 软件操作 ICON”集；不得在新页面硬编码图标。
- 图标外观可配置；新增按钮先找现有 ICON 组，没有才扩展配置模型。
- 弹窗标题栏固定顶部；编辑/保存/预览按钮贴标题右侧并保留文字；关闭叉固定右上角；底部不再放保存/取消。
- 有未保存修改时关闭弹窗，必须三选：保存退出 / 不保存退出 / 取消；三键都走软件操作 ICON 集并保留文字。
- 标题与标题栏按钮垂直居中，间距取软件操作 ICON 的图标间距。
- 界面文案极简：不写副标题、备注、解释性文字，只留主标题与标签正文；控件提示仅用“请输入/请选择”。
- 表格遵循既有标准：列名、进度条、对齐、金额格式统一；头像列 24px、间距 3px、白边 2px、居中。
- 迭代页面或代码时，不得重置、覆盖用户已经保存的外观设置。
- 表格翻页的“下一页”统一使用 `next` 图标（右箭头）；不要再给 `.fund-page-btn.next svg` 加 `scaleX(-1)`，历史翻转规则已移除。

详细规则和选择器见 `docs/弹窗设计铁律.md`。改 UI 前先读它。

### 4.3 数据表格

- 优先复用现有表格组件/类，不要新造一套。
- 金额统一两位小数；日期 `YYYY-MM-DD`；空值显示 `—` 或空，不显示 `undefined`。
- 列表筛选、排序、分页与后端参数保持一致；新增字段时同时改前端列、表单和后端白名单。

## 5. AI / Agent / Harness

### 5.1 基模

- 模型表：`ai_models`；字段含 `vendor`、`model_id`、`base_url`、`api_key_enc`、`temperature`、`max_tokens`、`status`。
- 调用：`lib/llm.js` 的 `chatCompletion`，OpenAI 兼容 `/v1/chat/completions`。
- 支持可选 `thinking: { type: 'disabled' }` 与 `reasoningEffort`；DeepSeek V4 默认思考模式，小 `max_tokens` 测试要关闭思考，避免 content 为空。
- 当前 DeepSeek 命名：
  - `deepseek-flash` = V4.1 Flash（V4.1 系列没有独立的 `deepseek-v4.1` API 名）；
  - `deepseek-v4-pro` = V4 Pro；
  - `deepseek-chat` / `deepseek-reasoner` 已停用，旧名会路由到 Flash 的非思考/思考模式。
- 清洁包不包含任何 API Key；管理员在“智能 → API / 基模”里录入。

### 5.2 Agent

- 表：`ai_agents`；字段含 `model_id`、`harness_id`、`skill_ids`、`tool_ids`、`cli_ids`。
- 执行：`lib/agent-runtime.js` 的 `runAgentTurn`；绑定 Harness 走 `runHarnessHeadless`，否则走基模。
- Agent 表单是下拉/多选，不是自由文本；新增引用字段时同步 `AGENT_ARRAY_FIELDS`、`agentView`、前端表单。
- 系统默认 Agent 的名称和角色锁定；个人助理的记忆由用户管理。

### 5.3 Harness

- 连接表：`ai_harness_connections`；本包为空。
- `lib/harness.js` 的 `dshModelOf` 负责把旧模型名统一到 `deepseek-flash` / `deepseek-v4-pro`；改模型映射时同时检查 `server.js` 和 `lib/harness.js`。
- 本包不包含外部 DSH 运行时（原开发机的 `D:\program\dsh-runtime` 未打包）。需要 Harness 时，先安装/配置 DSH，再在“智能 → Harness”中新建连接。
- `.dsh/skills/aivestor-oa/SKILL.md` 是 Agent 调用 OA CLI 的规范；路径已改为相对项目根目录。

## 6. 客户端与服务端 EXE

### 6.1 服务端

- 源码：`desktop/AivestorServer.cs`。
- 行为：首次启动检查 `data/pgdata`，不存在则 `initdb` → `pg_ctl start` → 建 `oa` → 执行 `db/schema-clean.sql` → 启动 `node.exe server.js`。
- 端口：Web `3000`、PostgreSQL `5432`；数据目录 `data`。
- 启动 PostgreSQL 时使用不重定向输出的 `RunNoCapture`：`pg_ctl` 会拉起 `postgres` 子进程，子进程继承 stdout 管道会让 `WaitForExit` 永久挂起，表现为“数据库已启动但平台一直未就绪”。
- 修改后编译：

```powershell
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' `
  /nologo /target:winexe /platform:x64 `
  /out:AivestorServer.exe `
  /win32icon:assets\icon\aivestor.ico `
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  desktop\AivestorServer.cs
```

### 6.2 三个客户端

- 源码：`desktop/AivestorClient.cs`，用 `/define:LOCAL`、`/define:LAN`、`/define:PUBLIC` 编译出三个版本。
- 默认地址：
  - LOCAL：`http://127.0.0.1:3000`
  - LAN：`http://192.168.5.58:3000`
  - PUBLIC：`https://your-domain.example.com`（首次运行弹窗要求填写真实地址）
- `server.txt` 优先级高于编译默认值；切换服务器不需要重编译。
- WebView2 DLL 以嵌入资源方式打包；编译时必须带 `/resource:` 三个 DLL。

编译示例：

```powershell
$csc='C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$core='desktop\build-libs\Microsoft.Web.WebView2.Core.dll'
$wf='desktop\build-libs\Microsoft.Web.WebView2.WinForms.dll'
$loader='desktop\build-libs\WebView2Loader.dll'
& $csc /nologo /target:winexe /platform:x64 /define:LOCAL /out:AivestorLY-Local.exe `
  /win32icon:assets\icon\aivestor.ico `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  /r:$core /r:$wf `
  "/resource:$core,Microsoft.Web.WebView2.Core.dll" `
  "/resource:$wf,Microsoft.Web.WebView2.WinForms.dll" `
  "/resource:$loader,WebView2Loader.dll" `
  desktop\AivestorClient.cs
```

注意：资源名必须与源码 `GetManifestResourceStream("Microsoft.Web.WebView2.WinForms.dll")` 一致；不要写错。

## 7. 相关记忆（v83）

- 数据表：`public.related_memories`，按 `scope + owner_id + pool` 隔离；`scope` 为 `assistant_topic / project / fund / ops`，`pool` 为 `cloud / kb / project / fund / upload / archive / artifact`。
- 公共后端：`lib/related-memories.js`，提供列表、新增、提取、修改、删除；四类业务模块只负责传入访问权限。
- 前端：`public/related-memories-ui.js` 与 `public/related-memories.css` 共用；个人助理在云文档下方，三类协同在每个资源池分组下方。
- 权限：有查看权的成员可新增、可从对话提取；修改和删除仅项目/基金/运营协同创建者或管理员；个人助理话题所有者可全量操作。
- 个人助理的相关记忆会并入该系统提示；项目协同 Agent 对话也会读取项目相关记忆。
- 提取规则在 `extractRuleLines()`：按换行和中文句号拆句，命中“铁律 / 必须 / 不得 / 禁止 / 一律 / 统一 / 只能 / 务必 / 口径”等关键词后去重入库。

## 8. 清洁发布检查清单

每次交付清洁包前逐项确认：

1. `data/pgdata` 不存在或已删除；
2. `data/知识库`、`uploads`、`data/assistant-files`、`data/kb-files`、`data/mail-attach` 为空；
3. `data/dsh-api-key*.yml`、`data/mail.key`、任何 `.env` 中的真实 Key 已移除；
4. `oa_users` 只有 `admin`；`assistant_topics`、`kb_documents`、`mail_accounts`、`ai_models`、`ai_cli_connections`、`ai_harness_connections` 为空；
5. `db/schema-clean.sql` 不包含 `backup_unified_`、`COPY ` 数据段或 `INSERT INTO` 演示数据；
6. 根目录 exe 与 `desktop` 源码版本一致；
7. `README.md` 的账号密码与实际初始化 SQL 一致；
8. 启动 `AivestorServer.exe`，`/api/health` 返回 `ok:true`，`admin/123456` 能登录；
9. 三个客户端能连接对应地址；
10. 打包后解压到新目录再测一次，确认不是依赖旧路径。

## 9. 已知坑与排查

- 端口冲突：`3000` 或 `5432` 被占用时，先停旧服务；不要同时启动两个 `AivestorServer.exe`。
- `initdb` 失败：检查目录权限、路径是否含特殊字符、是否被杀毒软件拦截。
- `psql` 导入乱码：保持文件 UTF-8；服务端已设置 `PGCLIENTENCODING=UTF8`。
- 客户端白屏：确认 WebView2 Runtime 已安装；否则使用“在浏览器打开”。
- 客户端连不上：先访问 `/api/health`；局域网检查防火墙 3000；公网检查 HTTPS 反代和 WebSocket。
- 前端改了没生效：提升 `index.html` 的 `?v=`；清理 WebView2 缓存或“清除登录状态”。
- 模型测试返回空 content：DeepSeek V4 思考模式可能耗尽小 `max_tokens`；测试时传 `thinking: {type:'disabled'}`，真实对话保留思考。
- 不要直接把 `data`、`uploads`、`.env`、`node_modules` 的临时改动打进发布包；发布前按第 7 节清理。

## 10. 建议的下一步

清洁版没有演示数据，建议按以下顺序初始化：

1. 修改 admin 密码；
2. 建角色/用户组/账号；
3. 配行业赛道、考勤规则、报销设置；
4. 配审批流（请假、补卡、外出、出差、报销、用印、通用审批）；
5. 配 AI 基模/API Key，再建技能、工具、Agent；
6. 建公司、基金、项目、投资人；
7. 最后导入知识库和历史文档。

这样能保证每条业务链路的引用对象都存在，避免空引用和审批流无法匹配。
