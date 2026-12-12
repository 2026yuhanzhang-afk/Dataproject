# 投行 CLI 连接

全部 CLI 均为 Node.js 单文件脚本，无第三方依赖，使用 Node 内置 `fetch` / `crypto`。

## 1. 内部 CLI：投行系统

命令：

```powershell
node <项目根目录>\cli\aivestor-cli.js help
node <项目根目录>\cli\aivestor-cli.js health
node <项目根目录>\cli\aivestor-cli.js whoami
node <项目根目录>\cli\aivestor-cli.js projects
node <项目根目录>\cli\aivestor-cli.js funds
node <项目根目录>\cli\aivestor-cli.js approvals
node <项目根目录>\cli\aivestor-cli.js flows
node <项目根目录>\cli\aivestor-cli.js travel --scope current
node <项目根目录>\cli\aivestor-cli.js travel --scope all --all 1
node <项目根目录>\cli\aivestor-cli.js travel-match --all 1
```

环境变量：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `AIVESTOR_BASE_URL` | 否 | 默认 `http://127.0.0.1:3000` |
| `AIVESTOR_TOKEN` | 二选一 | 已有登录令牌 |
| `AIVESTOR_USERNAME` / `AIVESTOR_PASSWORD` | 二选一 | 用户名密码换令牌 |

## 2. 腾讯会议 CLI

远端能力使用腾讯会议官方 `tmeet` CLI（已内置在 `cli/vendor/tmeet.exe`），采用 OAuth2 设备码授权，**不需要腾讯会议账号密码**。首次使用只需在浏览器完成一次授权，凭证由官方 CLI 加密保存在本机。

```powershell
# 首次授权：打开浏览器扫码/登录确认
node <项目根目录>\cli\tencent-meeting-cli.js auth:login

# 检查授权与本地客户端
node <项目根目录>\cli\tencent-meeting-cli.js health

# 创建/预约会议，返回 meeting_code（会议号）、meeting_id、join_url
node <项目根目录>\cli\tencent-meeting-cli.js meeting:create --subject "项目周会" --start "2026-12-05T14:00+08:00" --end "2026-12-05T15:00+08:00" --password 123456

# 按会议号查询会议
node <项目根目录>\cli\tencent-meeting-cli.js meeting:get --code 123456789

# 按会议号获取智能纪要 / 逐字稿（默认查最近 30 天回顾）
node <项目根目录>\cli\tencent-meeting-cli.js meeting:minutes --code 123456789

# 按会议号唤起本地腾讯会议客户端入会
node <项目根目录>\cli\tencent-meeting-cli.js join --code 123456789

# 关闭本地腾讯会议客户端
node <项目根目录>\cli\tencent-meeting-cli.js close
```

常用辅助命令：

```powershell
node <项目根目录>\cli\tencent-meeting-cli.js meeting:list
node <项目根目录>\cli\tencent-meeting-cli.js meeting:list-ended --start "2026-12-01T00:00+08:00" --end "2026-12-04T23:59+08:00"
node <项目根目录>\cli\tencent-meeting-cli.js meeting:search --query "周会"
node <项目根目录>\cli\tencent-meeting-cli.js record:list --code 123456789
node <项目根目录>\cli\tencent-meeting-cli.js client:status
```

说明：

- 远端创建、查询、纪要依赖本机已授权，以及账号本身具备云录制/回顾/逐字稿权限；没有录制或逐字稿的会议无法凭空生成纪要。
- `join` 使用 `wemeet://page/inmeeting?meeting_code=<会议号>` 唤起已安装的桌面客户端；客户端需已登录，会议若设密码会由客户端弹窗要求输入。
- `close` 会强制结束 `wemeetapp.exe` 及其子进程；如正在会中请先确认再执行。
- 可用环境变量覆盖默认路径：`TMEET_BIN`、`TENCENT_MEETING_CLIENT`。

## 3. 天眼查 CLI

```powershell
node <项目根目录>\cli\tianyancha-cli.js health
node <项目根目录>\cli\tianyancha-cli.js company --name 北京百度网讯科技有限公司
node <项目根目录>\cli\tianyancha-cli.js search --name 人工智能 --limit 10
```

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `TIANYANCHA_TOKEN` | 是 | 天眼查开放平台 Token |
| `TIANYANCHA_BASE_URL` | 否 | 默认 `https://open.api.tianyancha.com` |

## 4. 企查查 CLI

使用企查查官方 `qcc-agent-cli`，平台通过 `cli/qcc-agent-cli.js` 适配健康检查与命令转发。

```powershell
npm install --prefix <项目根目录> qcc-agent-cli@1.0.11
node <项目根目录>\cli\qcc-agent-cli.js health
qcc init --authorization "Bearer YOUR_API_KEY"
node <项目根目录>\cli\qcc-agent-cli.js company get_company_registration_info --searchKey "企查查科技股份有限公司" --json
```

凭证由 CLI 自身写入 `~/.qcc/config.json`，与企查查 MCP 共用同一个 API Key，不写入本文件、数据库 `config` 字段或前端。

| 项目 | 说明 |
| --- | --- |
| `~/.qcc/config.json` | 企查查 CLI 配置，保存 `mcp.baseUrl` 与 `mcp.authorization` |
| `QCC_CLI_PATH` | 可选，覆盖官方 CLI 入口路径，默认 `<项目根目录>\node_modules\qcc-agent-cli\bin\index.js` |
| `QCC_CONFIG_PATH` | 可选，覆盖配置文件路径，默认 `~/.qcc/config.json` |

## 5. 携程商旅 / 铁路12306 CLI

外部 CLI 列表已注册两条差旅连接，命令入口：

```powershell
node <项目根目录>\cli\ctrip-cli.js health
node <项目根目录>\cli\ctrip-cli.js flight search --from 上海 --to 北京 --date 2026-12-15
node <项目根目录>\cli\ctrip-cli.js flight book --from 上海 --to 北京 --date 2026-12-15 --option 0 --user lt666
node <项目根目录>\cli\ctrip-cli.js hotel search --city 北京 --checkin 2026-12-15 --checkout 2026-12-18
node <项目根目录>\cli\ctrip-cli.js hotel book --city 北京 --checkin 2026-12-15 --checkout 2026-12-18 --option 0 --user lt666
node <项目根目录>\cli\rail12306-cli.js train search --from 北京 --to 上海 --date 2026-12-18
node <项目根目录>\cli\rail12306-cli.js train book --from 北京 --to 上海 --date 2026-12-18 --option 1 --user lt666
node <项目根目录>\cli\rail12306-cli.js invoice --order TR20261218123456
```

说明：

- 当前为本地差旅适配器（`mode: sandbox`），查询、下订、开票、发票匹配完整可用；正式对接时替换为企业携程与 12306 的接口凭证和请求适配层。
- 订单写入 `travel_orders`；开票写入 `mail_invoices` 并回写 `travel_orders.invoice_id / invoice_no`。
- 内部 CLI `travel` 返回订单类别、日期、金额与发票状态；`travel-match` 按类别、金额、日期自动匹配发票。

## 6. 滴滴打车 CLI

```powershell
node <项目根目录>\cli\didi-cli.js health
node <项目根目录>\cli\didi-cli.js ride estimate --from "上海虹桥站" --to "陆家嘴" --phone 13800000000
node <项目根目录>\cli\didi-cli.js ride call --user lt666 --from "上海虹桥站" --to "陆家嘴" --phone 13800000000 --option 0 --auto-invoice 1
node <项目根目录>\cli\didi-cli.js ride status --order DD20261207123456
node <项目根目录>\cli\didi-cli.js ride watch --order DD20261207123456 --interval 15 --timeout 3600
node <项目根目录>\cli\didi-cli.js invoice --order DD20261207123456 --email you@company.com
```

说明：

- 正式叫车需在 `<项目根目录>\.env` 配置滴滴企业开放平台的 `DIDI_CLIENT_ID`、`DIDI_CLIENT_SECRET`、`DIDI_SIGN_KEY`、`DIDI_PHONE`、`DIDI_COMPANY_ID`，并设置 `DIDI_MODE=live`。
- 未配置凭证时自动进入 `sandbox`：只生成本地模拟行程与模拟票据，不会向滴滴发单，也不会替代正式发票。
- 真实模式会依次调用授权、价格预估、获取 order_id、发单、订单详情、按行程开票、电子票据查询；开票后下载 PDF 并复用系统邮箱发送到乘车人邮箱。
- 服务端每 5 分钟自动同步一次已开启 `auto_invoice` 的滴滴订单，完成后自动开票并发邮件；可用 `DIDI_AUTO_SYNC=0` 关闭。
- `DIDI_INVOICE_TITLE`、`DIDI_TAX_NO` 为默认发票抬头和税号，可在命令中用 `--title` / `--tax-no` 覆盖。

## 凭证放置

把变量写入 `<项目根目录>\.env`，重启 Node 服务后生效；CLI 子进程会继承服务进程环境变量。

```dotenv
TENCENT_MEETING_APP_ID=
TENCENT_MEETING_SDK_ID=
TENCENT_MEETING_SECRET_ID=
TENCENT_MEETING_SECRET_KEY=
TIANYANCHA_TOKEN=
DIDI_CLIENT_ID=
DIDI_CLIENT_SECRET=
DIDI_SIGN_KEY=
DIDI_PHONE=
DIDI_COMPANY_ID=
DIDI_INVOICE_TITLE=
DIDI_TAX_NO=
DIDI_MODE=sandbox
```

企查查不再使用 `QCC_APP_KEY / QCC_SECRET_KEY`，改为执行 `qcc init` 写入 `~/.qcc/config.json`。

不要把真实密钥写入前端、数据库 `config` 字段或本文件。
