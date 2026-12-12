---
name: aivestor-oa
description: 查询和操作投行 OA（Aivestor）。当用户问到项目、基金、审批待办、审批流、差旅订单、差旅规划、结算、日程/日历/会议安排或系统状态时使用。通过本机 aivestor-cli.js 读取 OA 数据，禁止直接改数据库。
whenToUse: 用户提到“投行”“OA”“我的项目”“基金”“待我审批”“出差”“差旅”“订票”“结算”“日程”“日历”“安排会议”“帮我记一下”“加到日程”，或要求查看系统里某条业务记录、往日程里写一条安排时。
---

# 投行 OA

投行 OA 跑在本机，地址取环境变量 `AIVESTOR_BASE_URL`（未设置时默认 `http://127.0.0.1:3000`；本服务器 PM2 实例监听 `127.0.0.1:3001`，Harness 启动时会自动注入正确地址）。所有业务读写统一走项目自带 CLI，不要直接连 PostgreSQL，也不要凭空编造业务数据。

## 运行目录与命令

- 项目根目录：`/opt/aivestor`（Windows 部署时为解压后的项目根目录）
- CLI：`cli/aivestor-cli.js`
- Linux / macOS 在项目根目录执行：

```bash
node cli/aivestor-cli.js health
```

- Windows 在项目根目录执行：

```powershell
& ".\node.exe" ".\cli\aivestor-cli.js" health
```

CLI 输出统一为 JSON，字段 `ok` 为 `true` 才算成功；失败时先读 `error`，不要猜测结果。

## 身份

- CLI 自动按顺序读取身份：环境变量 `AIVESTOR_TOKEN`，其次当前用户目录下的 `~/.dsh/aivestor-token`（由投行 OA 启动 DSH 时写入，代表当前操作人）。
- 不要手动读取、回显或复制 token 文件；CLI 已自动处理。
- 只有在没有上述 token 时，才使用 `AIVESTOR_USERNAME` / `AIVESTOR_PASSWORD`。
- 不得把 token、密码、Cookie 或完整请求头写进回答、文件或日志。

## 只读命令

| 目的 | 命令 |
|---|---|
| 服务和登录状态 | `node cli/aivestor-cli.js health` |
| 当前操作人 | `node cli/aivestor-cli.js whoami` |
| 项目列表 | `node cli/aivestor-cli.js projects --limit 20` |
| 基金列表 | `node cli/aivestor-cli.js funds --limit 20` |
| 待我审批 | `node cli/aivestor-cli.js approvals --limit 20` |
| 审批流配置 | `node cli/aivestor-cli.js flows` |
| 差旅订单 | `node cli/aivestor-cli.js travel --scope current` |
| 差旅行程规划 | `node cli/aivestor-cli.js travel-plan --from 上海 --to 北京 --date 2026-12-10` |
| 差旅订单与发票匹配 | `node cli/aivestor-cli.js travel-match --all 1` |
| 结算配置与台账 | `node cli/aivestor-cli.js settlement --ledger 1` |
| 今日日程 | `node cli/aivestor-cli.js calendar --range today` |
| 本周日程 | `node cli/aivestor-cli.js calendar --range week` |
| 任意区间日程 | `node cli/aivestor-cli.js calendar --from 2026-12-10 --to 2026-12-20` |

## 日程（写入）

用户说“安排 / 加到日程 / 记一下 / 约个会”时，直接调 `calendar:create`，不要回答“没有写入接口”。

```bash
node cli/aivestor-cli.js calendar:create --title "与幻码跃迁创始团队复盘" --start "明天 14:00" --duration 60 --location "3 号会议室" --confirm 1
```

- `--start` 接受 `2026-12-10`、`2026-12-10 14:30`、`明天 14:00`、`后天 10:00`（今天/明天/后天由 CLI 换算，不要自己算日期）。
- 结束时间三选一：`--end "2026-12-10 15:30"`、`--duration 60`（分钟，默认 60）、只给日期则视为全天。
- 可选：`--type schedule|meeting`（默认 schedule）、`--location`、`--note`、`--reminder`（0–120 分钟，默认 15）、`--project "项目名"`。
- `--type meeting` 必须带 `--meeting-url`（http/https 开头），否则 CLI 直接报错。
- **请假、外出、出差不能写日程**，它们走 OA 审批流；CLI 会报错并说明。遇到这类请求，告诉用户需要走对应的审批申请。
- 返回里的 `conflicts` 是同一时段的已有日程。有冲突不要当作失败——日程已写入，只需在回复里提醒用户时间撞了。
- 改时间用 `calendar:update --id <id> --start "..." --duration 60 --confirm 1`；只移动开始时间不给时长会被拒（避免结束时间留在原地）。删用 `calendar:delete --id <id> --confirm 1`。
- 返回里的 `editable: false` 表示周会或审批生成的日程，日程接口改不了，不要尝试 `calendar:update`。

## 写操作

以下命令会改变业务数据，必须先向用户复述“对象、动作、金额/日期、影响”，得到明确确认后才能执行：

- `travel-book --confirm 1`：真实预订，只有用户明确说“确认预订”时才可用。
- `calendar:create` / `calendar:update` / `calendar:delete`：写日程。用户已把安排说清楚（标题 + 时间）时可以直接执行；时间或对象含糊（“下午那个会”）时先问清再写。
- `travel-ctrip` 下的 `book` 子命令：同上。
- `projects:create --confirm 1`：创建公司档案与投资项目。必须已经明确公司全称、基金、项目名称；公司不存在时加 `--create-company 1`。执行前先向用户复述并得到明确确认。命令会先校验基金，再查公司；同公司、同基金、同名项目已存在时返回 `skipped: true`，不要重复创建。
  - 示例：`node cli/aivestor-cli.js projects:create --company "跃维盛域（北京）量子科技有限公司" --fund "硬科技二期" --name "跃维盛域" --create-company 1 --confirm 1`
  - 项目组：`--owner "王晓伟"` 设项目负责人；`--members "朱赫婷,魏康"` 加入项目成员（默认角色“投资经理”）。姓名必须是 OA 在职用户全名，找不到会直接报错且不创建项目。
  - 可选字段：`--pipeline pre|post|reserve|dropped`、`--stage 储备`、`--round A轮`、`--pre-money-valuation`、`--financing-amount`。
- 任何直接调用 OA `POST/PATCH/DELETE` 接口的操作。

## 投研场景

回答投研类问题时优先用只读命令取真实数据，再给判断：

1. 组合与项目：先 `projects --limit 50` 或 `funds --limit 20` 拿到标的清单，再按需查单个项目详情与阶段。
2. 待办与决策：`approvals --limit 20` 查当前操作人的待审批，说明卡在哪个节点、谁在等。
3. 口径：金额保留两位小数并注明单位（元），日期用 `YYYY-MM-DD`；不要用估算值替代接口返回。

## 回答方式

1. 先给结论，再列关键字段；多条记录用表格或短列表。
2. 金额保留两位小数，日期用 `YYYY-MM-DD`。
3. 查不到时直接说“当前账号没有查到”，并给出用到的命令，不要编造。
4. 只读查询不要反复请求确认；写操作必须确认。
5. 如果 CLI 报 `HTTP 401`，说明当前 token 失效，提示用户在投行 OA 重新打开 Harness 或重新登录；不要尝试用别人的账号。

## 边界

- 不直接改数据库、不绕过 OA 权限、不读取与当前问题无关的个人数据。
- 不把本地资料目录当作 OA 知识库；OA 知识库以接口返回为准。
